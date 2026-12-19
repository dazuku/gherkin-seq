import type { Scenario } from '../gherkin.js'
import { isSafeId, type Argument, type Attachment, type Message, type Note } from '../model.js'
import type { Sequence, Step, Vocabulary } from '../plugin.js'

/**
 * HTTP calls around one service under test, after Vainoris and Čeponienė,
 * "Automated Test Generation for Microservices from UML Sequence Diagrams"
 * (IVUS 2026).
 *
 * The steps never name the service under test, so it comes from a
 * `@sut:<Name>` tag. The caller is always the participant `Client`.
 *
 *   Given I have an HTTP "POST" "/license" request            (or "... request with body" + doc string)
 *   And service "Flags" returns response with status code 200
 *   And service "Backend" returns 200 for "POST" "/licenses" with body   + doc string
 *   When I send the request
 *   Then the response status code should be 200
 *   And the response body should match                         + doc string
 *   And service "Flags" was called with HTTP "GET" "/flags"   (optionally + doc string)
 *
 * Each body is drawn as a note directly after its message:
 *
 *   request body              after  Client->>Sut
 *   body sent to a service    after  Sut->>Service   (the doc string on "was called")
 *   mocked response body      after  Service-->>Sut
 *   expected response body    after  Sut-->>Client
 *
 * Services are drawn in the order their mocks are declared, and the
 * "was called" steps are written in that same order.
 */
const REQUEST = /^I have an HTTP "(\w+)" "([^"]+)" request( with body)?$/
const MOCK = /^service "(\w+)" returns response with status code (\d+)$/
const MOCK_BODY = /^service "(\w+)" returns (\d+) for "(\w+)" "([^"]+)" with body$/
const SEND = /^I send the request$/
const STATUS = /^the response status code should be (\d+)$/
const BODY = /^the response body should match$/
const CALLED = /^service "(\w+)" was called with HTTP "(\w+)" "([^"]+)"$/

const CLIENT = 'Client'
const SUT_TAG = /^@sut:(.+)$/
const CALL_TEXT = /^(\w+) ([^"]+)$/

type Body = Extract<Argument, { type: 'docString' }>
type Item = Message | Note | Attachment | Step

const call = (from: string, to: string, text: string): Message => ({ kind: 'message', from, to, arrow: 'sync', text })
const reply = (from: string, to: string, text: string): Message => ({ kind: 'message', from, to, arrow: 'reply', text })
const step = (keyword: Step['keyword'], text: string, argument?: Argument): Step => ({
  kind: 'step',
  keyword,
  text,
  ...(argument ? { argument } : {}),
})
const withBody = (message: Message, body: Body | undefined): (Message | Attachment)[] =>
  body ? [message, { kind: 'attachment', argument: body }] : [message]

function toDiagram(scenario: Scenario): Item[] | null {
  const sut = scenario.tags.map((t) => SUT_TAG.exec(t)?.[1]).find((name) => name !== undefined)
  if (!sut || !isSafeId(sut)) return null

  let request: { method: string; path: string; body?: Body } | undefined
  let status: string | undefined
  let responseBody: Body | undefined
  let sent = false
  const mocks = new Map<string, { status: string; method?: string; path?: string; body?: Body }>()
  const calls = new Map<string, { method: string; path: string; body?: Body }>()
  const others: Step[] = []

  for (const s of scenario.steps) {
    const body = s.argument?.type === 'docString' ? s.argument : undefined
    // `need` says what a step of ours must carry: a doc string, none, or either.
    const ours = (pattern: RegExp, need: 'body' | 'none' | 'either'): RegExpExecArray | null | 'decline' => {
      const m = pattern.exec(s.text)
      if (!m) return null
      const fits = need === 'either' ? !s.argument || !!body : need === 'body' ? !!body : !s.argument
      return fits ? m : 'decline'
    }

    let m: RegExpExecArray | null | 'decline'
    if ((m = REQUEST.exec(s.text))) {
      if (request || (m[3] ? !body : !!s.argument)) return null
      request = { method: m[1]!, path: m[2]!, ...(body ? { body } : {}) }
    } else if ((m = ours(MOCK, 'none'))) {
      if (m === 'decline' || mocks.has(m[1]!)) return null
      mocks.set(m[1]!, { status: m[2]! })
    } else if ((m = ours(MOCK_BODY, 'body'))) {
      if (m === 'decline' || mocks.has(m[1]!)) return null
      mocks.set(m[1]!, { status: m[2]!, method: m[3]!, path: m[4]!, body: body! })
    } else if ((m = ours(SEND, 'none'))) {
      if (m === 'decline' || sent) return null
      sent = true
    } else if ((m = ours(STATUS, 'none'))) {
      if (m === 'decline' || status) return null
      status = m[1]!
    } else if ((m = ours(BODY, 'body'))) {
      if (m === 'decline' || responseBody) return null
      responseBody = body!
    } else if ((m = ours(CALLED, 'either'))) {
      if (m === 'decline' || calls.has(m[1]!)) return null
      calls.set(m[1]!, { method: m[2]!, path: m[3]!, ...(body ? { body } : {}) })
    } else {
      others.push(step(s.keyword, s.text, s.argument))
    }
  }
  // Without all of these there is no complete exchange to draw.
  if (!request || !status || !sent) return null
  // A call to a service that was never mocked has no reply to draw.
  if ([...calls.keys()].some((name) => !mocks.has(name))) return null

  const items: Item[] = [...withBody(call(CLIENT, sut, `${request.method} ${request.path}`), request.body)]
  for (const [service, mock] of mocks) {
    const called = calls.get(service)
    // The method and path come from the "was called" step, or from a mock
    // that states them. If both do, they have to agree.
    const method = called?.method ?? mock.method
    const path = called?.path ?? mock.path
    if (!method || !path) return null
    if (mock.method && (mock.method !== method || mock.path !== path)) return null
    items.push(...withBody(call(sut, service, `${method} ${path}`), called?.body))
    items.push(...withBody(reply(service, sut, mock.status), mock.body))
  }
  items.push(...withBody(reply(sut, CLIENT, status), responseBody))
  // Steps this vocabulary does not know keep their text but not their
  // position: they are placed before the exchange.
  return [...others, ...items]
}

function toSteps(sequence: Sequence): { items: Item[]; tags: string[] } | null {
  // Anything before the first message is not ours and is handed back as is.
  const start = sequence.elements.findIndex((el) => el.kind === 'message')
  if (start === -1) return null
  const before = sequence.elements.slice(0, start)

  // From there on: messages, each optionally followed by one doc string.
  const exchange: { message: Message; body?: Body }[] = []
  for (const el of sequence.elements.slice(start)) {
    if (el.kind === 'message') {
      exchange.push({ message: el })
    } else if (el.kind === 'attachment' && el.argument.type === 'docString') {
      const owner = exchange[exchange.length - 1]!
      if (owner.body) return null
      owner.body = el.argument
    } else {
      return null
    }
  }

  const first = exchange[0]!
  const last = exchange[exchange.length - 1]!
  if (exchange.length < 2 || exchange.length % 2 !== 0) return null
  if (first.message.from !== CLIENT || first.message.arrow !== 'sync') return null
  const sut = first.message.to
  const end = last.message
  if (end.from !== sut || end.to !== CLIENT || end.arrow !== 'reply' || !/^\d+$/.test(end.text)) return null
  const request = CALL_TEXT.exec(first.message.text)
  if (!request) return null

  const mocks: Step[] = []
  const called: Step[] = []
  const services = new Set<string>()
  for (let i = 1; i < exchange.length - 1; i += 2) {
    const out = exchange[i]!
    const back = exchange[i + 1]!
    const service = out.message.to
    const parts = CALL_TEXT.exec(out.message.text)
    if (!parts || out.message.from !== sut || out.message.arrow !== 'sync') return null
    if (back.message.from !== service || back.message.to !== sut || back.message.arrow !== 'reply') return null
    if (!/^\d+$/.test(back.message.text) || services.has(service) || service === CLIENT) return null
    services.add(service)
    mocks.push(
      back.body
        ? step('Given', `service "${service}" returns ${back.message.text} for "${parts[1]}" "${parts[2]}" with body`, back.body)
        : step('Given', `service "${service}" returns response with status code ${back.message.text}`),
    )
    called.push(step('Then', `service "${service}" was called with HTTP "${parts[1]}" "${parts[2]}"`, out.body))
  }

  return {
    items: [
      ...before,
      step('Given', `I have an HTTP "${request[1]}" "${request[2]}" request${first.body ? ' with body' : ''}`, first.body),
      ...mocks,
      step('When', 'I send the request'),
      step('Then', `the response status code should be ${end.text}`),
      ...(last.body ? [step('Then', 'the response body should match', last.body)] : []),
      ...called,
    ],
    tags: [`@sut:${sut}`],
  }
}

export const http: Vocabulary = { name: 'http', toDiagram, toSteps }
