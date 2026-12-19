import { parse as parseYaml } from 'yaml'
import { isSafeId, type Arrow, type Element, type Keyword, type Message, type Participant } from './model.js'

/** Placeholder types, written `{name:type}` in a step pattern. */
const TYPES: Record<string, string> = {
  string: '"([^"]*)"',
  int: '(-?\\d+)',
  float: '(-?(?:\\d+(?:\\.\\d+)?|\\.\\d+))',
  word: '(\\S+)',
}

const PLACEHOLDER = /\{(\w+)(?::(\w+))?\}/g
/** Matched against trimmed text. The `\S` keeps long runs of spaces fast. */
const MESSAGE = /^(\{\w+\}|\w+)\s*(-->>|->>)\s*(\{\w+\}|\w+)\s*:\s*(\S.*)$/
/** As `MESSAGE`, but `*` may stand for a participant. */
const NEAR = /^(\{\w+\}|\w+|\*)\s*(-->>|->>)\s*(\{\w+\}|\w+|\*)\s*:\s*(\S.*)$/

interface MessageTemplate {
  from: string
  to: string
  arrow: Arrow
  text: string
}

/** The side of the message a late check is drawn on. */
export type Where = 'after' | 'before'

export interface Rule {
  /** Used when generating Gherkin. Matching ignores the keyword. */
  keyword: Keyword
  pattern: string
  regex: RegExp
  names: string[]
  /** Placeholder name to its type. */
  types: Record<string, string>
  messages: MessageTemplate[]
  /** Draw the messages beside the last earlier message like `near`. */
  place?: { where: Where; near: MessageTemplate }
}

export interface Config {
  participants: Participant[]
  rules: Rule[]
  plugins: string[]
  /** Draw the scenarios of one `Rule:` as `alt` branches of a single diagram. */
  mergeRules: boolean
}

export class RuleError extends Error {}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function namesIn(template: string): string[] {
  return [...template.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!)
}

export function compileRule(step: string, messages: string[], place?: { where: Where; near: string }): Rule {
  const head = /^(Given|When|Then)\s+(\S.*)$/.exec(step.trim())
  if (!head) throw new RuleError(`Rule step must start with Given, When or Then: "${step}"`)
  const keyword = head[1] as Keyword
  const pattern = head[2]!

  const names: string[] = []
  const types: Record<string, string> = {}
  let source = ''
  let last = 0
  for (const m of pattern.matchAll(PLACEHOLDER)) {
    const [whole, name, type] = m
    if (!type) throw new RuleError(`Placeholder {${name}} needs a type, e.g. {${name}:string}, in "${step}"`)
    const fragment = TYPES[type]
    if (!fragment) {
      throw new RuleError(`Unknown placeholder type "${type}" in "${step}". Use one of: ${Object.keys(TYPES).join(', ')}`)
    }
    if (names.includes(name!)) throw new RuleError(`Placeholder {${name}} is used twice in "${step}"`)
    names.push(name!)
    types[name!] = type
    source += escapeRegex(pattern.slice(last, m.index)) + fragment
    last = m.index + whole.length
  }
  source += escapeRegex(pattern.slice(last))

  if (messages.length === 0) throw new RuleError(`Rule "${step}" has no messages`)
  const templates = messages.map((line): MessageTemplate => {
    const m = MESSAGE.exec(line.trim())
    if (!m) throw new RuleError(`Cannot read message "${line}" in rule "${step}". Expected "From->>To: text" or "From-->>To: text"`)
    for (const id of [m[1]!, m[3]!]) {
      if (!id.startsWith('{') && !isSafeId(id)) {
        throw new RuleError(`"${id}" in rule "${step}" is a reserved Mermaid word and cannot be a participant id`)
      }
    }
    return { from: m[1]!, arrow: m[2] === '-->>' ? 'reply' : 'sync', to: m[3]!, text: m[4]! }
  })

  // A rule must be readable in both directions, so every placeholder has to
  // appear on both sides.
  const used = new Set(templates.flatMap((t) => namesIn(`${t.from} ${t.to} ${t.text}`)))
  for (const name of used) {
    if (!names.includes(name)) throw new RuleError(`Message placeholder {${name}} is not defined in step "${step}"`)
  }
  for (const name of names) {
    if (!used.has(name)) {
      throw new RuleError(`Placeholder {${name}} in "${step}" appears in no message, so the rule cannot be read back from a diagram`)
    }
  }

  let near: MessageTemplate | undefined
  if (place) {
    const m = NEAR.exec(place.near.trim())
    if (!m) throw new RuleError(`Cannot read "${place.where}: ${place.near}" in rule "${step}". Expected "From->>To: text" or "From-->>To: text", where * stands for anything`)
    near = { from: m[1]!, arrow: m[2] === '-->>' ? 'reply' : 'sync', to: m[3]!, text: m[4]! }
    for (const name of namesIn(place.near)) {
      if (!names.includes(name)) throw new RuleError(`"${place.where}" placeholder {${name}} is not defined in step "${step}". Use * for text that can be anything`)
    }
  }

  return { keyword, pattern, regex: new RegExp(`^${source}$`), names, types, messages: templates, ...(place && near ? { place: { where: place.where, near } } : {}) }
}

/** Built-in rules that apply when no user rule matches. */
export const GENERIC_RULES: Rule[] = [
  compileRule('When {from:word} sends {text:string} to {to:word}', ['{from}->>{to}: {text}']),
  compileRule('Then {from:word} replies {text:string} to {to:word}', ['{from}-->>{to}: {text}']),
]

export function emptyConfig(): Config {
  return { participants: [], rules: [], plugins: [], mergeRules: false }
}

export function parseConfig(yamlText: string): Config {
  const raw = (parseYaml(yamlText) ?? {}) as {
    participants?: Record<string, { label?: string; kind?: string } | null>
    rules?: { step?: unknown; messages?: unknown; after?: unknown; before?: unknown }[]
    use?: string[]
    mergeRules?: unknown
  }

  const participants = Object.entries(raw.participants ?? {}).map(([id, p]): Participant => {
    if (!/^\w+$/.test(id)) throw new RuleError(`Participant id "${id}" must be a single word. Use "label" for the display name`)
    if (!isSafeId(id)) throw new RuleError(`Participant id "${id}" is a reserved Mermaid word. Pick another id and use "label" for the display name`)
    if (p?.kind && p.kind !== 'actor' && p.kind !== 'participant') {
      throw new RuleError(`Participant "${id}" has unknown kind "${p.kind}"`)
    }
    return { id, kind: p?.kind === 'actor' ? 'actor' : 'participant', ...(p?.label ? { label: p.label } : {}) }
  })

  const rules = (raw.rules ?? []).map((r, i) => {
    if (typeof r.step !== 'string') throw new RuleError(`Rule ${i + 1} needs a "step" string`)
    if (!Array.isArray(r.messages) || !r.messages.every((m) => typeof m === 'string')) {
      throw new RuleError(`Rule "${r.step}": "messages" must be a list of quoted strings`)
    }
    if (r.after !== undefined && r.before !== undefined) throw new RuleError(`Rule "${r.step}": use either "after" or "before", not both`)
    const where = r.before !== undefined ? 'before' : 'after'
    const near = r[where]
    if (near !== undefined && typeof near !== 'string') throw new RuleError(`Rule "${r.step}": "${where}" must be one quoted message`)
    return compileRule(r.step, r.messages as string[], near === undefined ? undefined : { where, near })
  })

  const seen = new Map<string, string>()
  for (const rule of rules) {
    const shape = rule.pattern.replace(PLACEHOLDER, (_, _name, type) => `{${type}}`)
    const earlier = seen.get(shape)
    if (earlier !== undefined) throw new RuleError(`Two rules match the same steps: "${earlier}" and "${rule.pattern}"`)
    seen.set(shape, rule.pattern)
  }

  if (raw.mergeRules !== undefined && typeof raw.mergeRules !== 'boolean') throw new RuleError('"mergeRules" must be true or false')
  return { participants, rules, plugins: raw.use ?? [], mergeRules: raw.mergeRules ?? false }
}

export interface Match {
  messages: Message[]
  /** Finds the message to draw these beside. */
  place?: { where: Where; isNear: (message: Message) => boolean }
}

function apply(rule: Rule, text: string): Match | null {
  const m = rule.regex.exec(text)
  if (!m) return null
  const values = new Map(rule.names.map((name, i) => [name, m[i + 1]!]))
  const fill = (template: string) => template.replace(/\{(\w+)\}/g, (_, name: string) => values.get(name)!)
  const messages = rule.messages.map((t): Message => ({
    kind: 'message',
    from: fill(t.from),
    to: fill(t.to),
    arrow: t.arrow,
    text: fill(t.text),
  }))
  // A placeholder can put any word where a participant goes. If the result
  // is not a usable participant id, the rule does not apply and the step
  // falls through, in the end to a note, which loses nothing.
  if (!messages.every((m) => isSafeId(m.from) && isSafeId(m.to))) return null
  if (!rule.place) return { messages }

  const { from, to, arrow, text: nearText } = rule.place.near
  const matcher = (template: string) =>
    new RegExp(`^${template.split('*').map((part) => escapeRegex(fill(part))).join('.*')}$`, 's')
  const [fromRe, toRe, textRe] = [matcher(from), matcher(to), matcher(nearText)]
  const isNear = (m: Message) => m.arrow === arrow && fromRe.test(m.from) && toRe.test(m.to) && textRe.test(m.text)
  return { messages, place: { where: rule.place.where, isNear } }
}

/**
 * Turn one step into messages: user rules first, then the generic rules.
 * Returns null when nothing matches, which the caller renders as a note.
 */
export function matchStep(text: string, config: Config): Message[] | null {
  return matchRule(text, config)?.messages ?? null
}

/** As `matchStep`, with where the rule wants the messages drawn. */
export function matchRule(text: string, config: Config): Match | null {
  const hits = config.rules.flatMap((rule) => {
    const match = apply(rule, text)
    return match ? [{ rule, match }] : []
  })
  if (hits.length > 1) {
    throw new RuleError(`Step "${text}" matches ${hits.length} rules: ${hits.map((h) => `"${h.rule.pattern}"`).join(', ')}`)
  }
  if (hits[0]) return hits[0].match
  for (const rule of GENERIC_RULES) {
    const match = apply(rule, text)
    if (match) return match
  }
  return null
}

// ---- Reading rules right to left: messages back into a step ----

/** How a placeholder value looks inside a message, where strings are unquoted. */
const INVERSE_TYPES: Record<string, string> = {
  string: '(.*?)',
  int: '(-?\\d+)',
  float: '(-?(?:\\d+(?:\\.\\d+)?|\\.\\d+))',
  word: '(\\S+)',
}

function bind(template: string, actual: string, rule: Rule, values: Map<string, string>): boolean {
  const names: string[] = []
  let source = ''
  let last = 0
  for (const m of template.matchAll(/\{(\w+)\}/g)) {
    source += escapeRegex(template.slice(last, m.index)) + INVERSE_TYPES[rule.types[m[1]!]!]
    names.push(m[1]!)
    last = m.index + m[0].length
  }
  source += escapeRegex(template.slice(last))
  const hit = new RegExp(`^${source}$`).exec(actual)
  if (!hit) return false
  for (const [i, name] of names.entries()) {
    const known = values.get(name)
    if (known !== undefined && known !== hit[i + 1]) return false
    values.set(name, hit[i + 1]!)
  }
  return true
}

/** The step text that this rule would need to produce exactly these messages. */
function unapply(rule: Rule, messages: Message[]): string | null {
  if (messages.length < rule.messages.length) return null
  const values = new Map<string, string>()
  for (const [i, t] of rule.messages.entries()) {
    const actual = messages[i]!
    if (actual.arrow !== t.arrow) return null
    if (!bind(t.from, actual.from, rule, values)) return null
    if (!bind(t.to, actual.to, rule, values)) return null
    if (!bind(t.text, actual.text, rule, values)) return null
  }
  return rule.pattern.replace(PLACEHOLDER, (_, name: string, type: string) =>
    type === 'string' ? `"${values.get(name)}"` : values.get(name)!,
  )
}

const sameMessages = (a: Message[] | null, b: Message[]) => JSON.stringify(a) === JSON.stringify(b)

function readsBack(text: string, expected: Message[], config: Config): boolean {
  try {
    return sameMessages(matchStep(text, config), expected)
  } catch {
    return false
  }
}

/** How much of a rule's messages is fixed text: the more, the more specific. */
function literalLength(rule: Rule): number {
  return rule.messages.reduce((n, t) => n + `${t.from}${t.to}${t.text}`.replace(/\{\w+\}/g, '').length, 0)
}

function candidates(rules: Rule[], run: Message[], config: Config) {
  return rules.flatMap((rule) => {
    const text = unapply(rule, run)
    const consumed = rule.messages.length
    // Only offer a step that is known to produce these same messages again.
    return text !== null && readsBack(text, run.slice(0, consumed), config)
      ? [{ keyword: rule.keyword, text, consumed, literal: literalLength(rule) }]
      : []
  })
}

/**
 * Turn the messages starting at `at` into one step. The rule covering the
 * most messages wins, then the one with the most fixed text, so
 * `{status} {code}, retryable` beats `{status} {code}`; the generic rules are
 * the fallback. Every step returned
 * has been checked to read back into the same messages.
 */
export function matchMessages(
  elements: Element[],
  at: number,
  config: Config,
): { keyword: Keyword; text: string; consumed: number } {
  const run: Message[] = []
  for (let i = at; i < elements.length; i++) {
    const el = elements[i]!
    if (el.kind !== 'message') break
    run.push(el)
  }
  const first = run[0]
  if (!first) throw new RuleError('matchMessages needs a message to start from')

  const user = candidates(config.rules, run, config).sort((a, b) => b.consumed - a.consumed || b.literal - a.literal)
  const [best, next] = user
  if (best && next && next.consumed === best.consumed && next.literal === best.literal && next.text !== best.text) {
    throw new RuleError(`Messages starting at "${first.from} to ${first.to}: ${first.text}" could be either step "${best.text}" or "${next.text}"`)
  }
  const chosen = best ?? candidates(GENERIC_RULES, run, config)[0]
  if (!chosen) {
    throw new RuleError(
      `No step can express the message "${first.from} to ${first.to}: ${first.text}". ` +
        'Its text may contain a double quote, or a rule may shadow the generic step for it',
    )
  }
  return chosen
}
