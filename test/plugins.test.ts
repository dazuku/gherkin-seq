import { describe, expect, it } from 'vitest'
import {
  assertRoundTrip,
  parseConfig,
  parseMermaid,
  renderMermaid,
  toDiagrams,
  toFeature,
  type Vocabulary,
} from '../src/index.js'

const HTTP = parseConfig('use: [http]\nparticipants:\n  Client: { kind: actor }\n')

const license = (...extra: string[]) => `@sut:Gateway
Feature: Create license

  Scenario: created
    Given I have an HTTP "POST" "/license" request
    And service "Flags" returns response with status code 200
    When I send the request
    Then the response status code should be 201
    And service "Flags" was called with HTTP "GET" "/flags"
${extra.map((s) => `    ${s}\n`).join('')}`

describe('http plugin', () => {
  it('assembles each message from several steps', () => {
    const [diagram] = toDiagrams(license(), HTTP)
    expect(renderMermaid(diagram!)).toBe(
      [
        '---',
        'title: created',
        '---',
        'sequenceDiagram',
        '    %% tags: @sut:Gateway',
        '    actor Client',
        '    participant Gateway',
        '    participant Flags',
        '    Client->>Gateway: POST /license',
        '    Gateway->>Flags: GET /flags',
        '    Flags-->>Gateway: 200',
        '    Gateway-->>Client: 201',
        '',
      ].join('\n'),
    )
  })

  it('reads the feature back exactly, tag included', () => {
    const diagrams = toDiagrams(license(), HTTP).map(renderMermaid).map(parseMermaid)
    expect(toFeature(diagrams, HTTP, { name: 'Create license' })).toBe(license())
  })

  it('finds the service under test in a hand-drawn diagram with no tag', () => {
    const drawn = parseMermaid('sequenceDiagram\n    Client->>Orders: GET /orders/7\n    Orders-->>Client: 404\n')
    expect(toFeature([drawn], HTTP, { name: 'Orders' })).toBe(
      [
        '@sut:Orders',
        'Feature: Orders',
        '',
        '  Scenario: Untitled',
        '    Given I have an HTTP "GET" "/orders/7" request',
        '    When I send the request',
        '    Then the response status code should be 404',
        '',
      ].join('\n'),
    )
  })

  it('turns alt branches into one scenario each, as in the paper, and back', () => {
    const drawn = [
      '---',
      'title: Create license',
      '---',
      'sequenceDiagram',
      '    %% tags: @sut:Gateway',
      '    actor Client',
      '    participant Gateway',
      '    participant Flags',
      '    participant Backend',
      '    Client->>Gateway: POST /license',
      '    Gateway->>Flags: POST /flags',
      '    alt flag enabled',
      '        Flags-->>Gateway: 200',
      '        Gateway->>Backend: POST /licenses',
      '        Backend-->>Gateway: 200',
      '        Gateway-->>Client: 200',
      '    else flag service down',
      '        Flags-->>Gateway: 500',
      '        Gateway-->>Client: 404',
      '    end',
      '',
    ].join('\n')
    const feature = toFeature([parseMermaid(drawn)], HTTP, { name: 'Create license' })
    expect([...feature.matchAll(/Scenario: (.*)/g)].map((m) => m[1])).toEqual(['flag enabled', 'flag service down'])
    expect(feature).toContain('      And service "Backend" returns response with status code 200\n')
    expect(toDiagrams(feature, { ...HTTP, mergeRules: true }).map(renderMermaid)).toEqual([drawn])

    // Drawn the way the paper does, with the shared call repeated inside each
    // branch, it gives the same feature. Coming back, the shared start is
    // drawn once.
    const repeated = drawn
      .replace('    Gateway->>Flags: POST /flags\n', '')
      .replaceAll('        Flags-->>Gateway', '        Gateway->>Flags: POST /flags\n        Flags-->>Gateway')
    expect(repeated).not.toBe(drawn)
    expect(toFeature([parseMermaid(repeated)], HTTP, { name: 'Create license' })).toBe(feature)
  })

  it('passes a step it does not know on to the note fallback', () => {
    const source = license('And an audit entry is written')
    const text = renderMermaid(toDiagrams(source, HTTP)[0]!)
    expect(text).toContain('Note over Client,Flags: Then an audit entry is written\n')
    assertRoundTrip(source, HTTP)
  })

  it('claims nothing when the exchange is incomplete, so steps become notes', () => {
    for (const source of [
      license().replace('@sut:Gateway\n', ''),
      license().replace('    When I send the request\n', ''),
      license().replace('    And service "Flags" was called with HTTP "GET" "/flags"\n', ''),
      license('And service "Flags" returns response with status code 500'),
    ]) {
      const text = renderMermaid(toDiagrams(source, HTTP)[0]!)
      expect(text).not.toContain('->>')
      expect(text).toContain(': Given I have an HTTP "POST" "/license" request\n')
      assertRoundTrip(source, HTTP)
    }
  })

  it('leaves a diagram that is not an HTTP exchange to the generic steps', () => {
    const drawn = parseMermaid('sequenceDiagram\n    User->>Shop: browse\n    Shop-->>User: page\n')
    expect(toFeature([drawn], HTTP)).toContain('When User sends "browse" to Shop\n')
  })
})

describe('plugins passed in through the API', () => {
  // Two steps make one message: something a rule cannot express.
  const greeting: Vocabulary = {
    name: 'greeting',
    toDiagram(scenario) {
      const who = scenario.steps.map((s) => /^(\w+) is here$/.exec(s.text)?.[1]).find(Boolean)
      const what = scenario.steps.map((s) => /^they say "([^"]*)"$/.exec(s.text)?.[1]).find((x) => x !== undefined)
      if (!who || what === undefined) return null
      const rest = scenario.steps.filter((s) => !/ is here$|^they say /.test(s.text))
      return [
        { kind: 'message', from: who, to: 'Room', arrow: 'sync', text: what },
        ...rest.map((s) => ({ kind: 'step' as const, keyword: s.keyword, text: s.text })),
      ]
    },
    toSteps(sequence) {
      const [first, ...rest] = sequence.elements
      if (first?.kind !== 'message' || first.to !== 'Room') return null
      return {
        items: [
          { kind: 'step', keyword: 'Given', text: `${first.from} is here` },
          { kind: 'step', keyword: 'When', text: `they say "${first.text}"` },
          ...rest,
        ],
      }
    },
  }
  const config = parseConfig(`use: [greeting]
rules:
  - step: 'Then the room answers {text:string}'
    messages: ['Room-->>Everyone: {text}']
`)
  const source = 'Feature: Greeting\n\n  Scenario: hello\n    Given Ada is here\n    When they say "hi"\n    Then the room answers "welcome"\n'

  it('runs before the rules and hands the rest on to them', () => {
    const text = renderMermaid(toDiagrams(source, config, { plugins: [greeting] })[0]!)
    expect(text).toContain('Ada->>Room: hi\n    Room-->>Everyone: welcome\n')
  })

  it('round-trips, with rule-made messages handed back to the rules', () => {
    const diagrams = toDiagrams(source, config, { plugins: [greeting] })
    expect(toFeature(diagrams, config, { name: 'Greeting', plugins: [greeting] })).toBe(source)
    assertRoundTrip(source, config, { plugins: [greeting] })
  })

  it('is unknown to a caller that does not pass it in', () => {
    expect(() => toDiagrams(source, config)).toThrow(/Unknown plugin "greeting".*JavaScript API/)
  })

  it('ignores a plugin whose steps would not read back, instead of writing them', () => {
    const lossy: Vocabulary = { ...greeting, toSteps: () => ({ items: [{ kind: 'step', keyword: 'Given', text: 'something else' }] }) }
    const diagrams = toDiagrams(source, config, { plugins: [lossy] })
    const feature = toFeature(diagrams, config, { name: 'Greeting', plugins: [lossy] })
    expect(feature).not.toContain('something else')
    expect(feature).toContain('When Ada sends "hi" to Room\n')
  })

  it('treats a plugin that emits an unusable participant as not claiming', () => {
    const broken: Vocabulary = { ...greeting, toDiagram: () => [{ kind: 'message', from: 'end', to: 'Room', arrow: 'sync', text: 'x' }] }
    const text = renderMermaid(toDiagrams(source, config, { plugins: [broken] })[0]!)
    expect(text).toContain(': Given Ada is here\n')
    expect(text).not.toContain('end->>')
  })
})

describe('tags', () => {
  it('survive a round trip and are hoisted when every scenario has them', () => {
    const source = '@billing\nFeature: f\n\n  @smoke\n  Scenario: a\n    When A sends "x" to B\n\n  Scenario: b\n    When A sends "y" to B\n'
    const diagrams = toDiagrams(source).map(renderMermaid)
    expect(diagrams[0]).toContain('    %% tags: @billing @smoke\n')
    expect(toFeature(diagrams.map(parseMermaid), undefined, { name: 'f' })).toBe(source)
  })
})

describe('assertRoundTrip', () => {
  it('throws with both versions when a round trip changes the diagram', () => {
    const lossyReverse: Vocabulary = {
      name: 'drop',
      // Not stable: every pass wraps the text once more.
      toDiagram: (scenario) => [{ kind: 'note', text: `Given seen ${scenario.steps.map((s) => s.text).join(' and ')}` }],
      toSteps: () => null,
    }
    const source = 'Feature: f\n  Scenario: s\n    Given one\n    And two\n'
    expect(() => assertRoundTrip(source, parseConfig('use: [drop]'), { plugins: [lossyReverse] })).toThrow(/Round trip changed the diagrams/)
  })
})

describe('http plugin bodies', () => {
  const doc = (text: string, indent = '      ') => `${indent}"""\n${indent}${text}\n${indent}"""\n`
  const exchange = (parts: { request?: string; mock: string; then?: string; called?: string }) =>
    '@sut:Api\nFeature: f\n\n  Scenario: s\n' +
    (parts.request ?? '    Given I have an HTTP "GET" "/x" request\n') +
    parts.mock +
    '    When I send the request\n    Then the response status code should be 200\n' +
    (parts.then ?? '') +
    (parts.called ?? '    And service "Db" was called with HTTP "GET" "/rows"\n')
  const draw = (source: string) => renderMermaid(toDiagrams(source, HTTP)[0]!)
  const back = (source: string) => toFeature(toDiagrams(source, HTTP).map(renderMermaid).map(parseMermaid), HTTP, { name: 'f' })
  const STATUS_MOCK = '    And service "Db" returns response with status code 200\n'
  const BODY_MOCK = '    And service "Db" returns 200 for "GET" "/rows" with body\n' + doc('rows')

  it('puts each of the four bodies after its own message', () => {
    const source = exchange({
      request: '    Given I have an HTTP "POST" "/x" request with body\n' + doc('sent'),
      mock: BODY_MOCK,
      then: '    And the response body should match\n' + doc('answer'),
      called: '    And service "Db" was called with HTTP "GET" "/rows"\n' + doc('query'),
    })
    expect(draw(source)).toContain(
      [
        '    Client->>Api: POST /x',
        '    Note over Client,Db: """<br/>sent<br/>"""',
        '    Api->>Db: GET /rows',
        '    Note over Client,Db: """<br/>query<br/>"""',
        '    Db-->>Api: 200',
        '    Note over Client,Db: """<br/>rows<br/>"""',
        '    Api-->>Client: 200',
        '    Note over Client,Db: """<br/>answer<br/>"""',
        '',
      ].join('\n'),
    )
    expect(back(source)).toBe(source)
  })

  it('handles each body on its own', () => {
    for (const source of [
      exchange({ request: '    Given I have an HTTP "POST" "/x" request with body\n' + doc('sent'), mock: STATUS_MOCK }),
      exchange({ mock: BODY_MOCK }),
      exchange({ mock: STATUS_MOCK, then: '    And the response body should match\n' + doc('answer') }),
      exchange({ mock: STATUS_MOCK, called: '    And service "Db" was called with HTTP "GET" "/rows"\n' + doc('query') }),
    ]) {
      expect(draw(source)).toContain('->>')
      expect(back(source)).toBe(source)
    }
  })

  it('draws a mock that states its method and path even with no "was called" step, and adds that step coming back', () => {
    const source = exchange({ mock: BODY_MOCK, called: '' })
    expect(draw(source)).toContain('    Api->>Db: GET /rows\n    Db-->>Api: 200\n')
    expect(back(source)).toBe(exchange({ mock: BODY_MOCK }))
    assertRoundTrip(source, HTTP)
  })

  it('declines when a body is missing, misplaced, a table, or the mock and the call disagree', () => {
    for (const source of [
      exchange({ request: '    Given I have an HTTP "POST" "/x" request with body\n', mock: STATUS_MOCK }),
      exchange({ mock: '    And service "Db" returns 200 for "GET" "/rows" with body\n' }),
      exchange({ mock: STATUS_MOCK, then: '    And the response body should match\n' }),
      exchange({ mock: STATUS_MOCK.replace('\n', '\n' + doc('stray')) }),
      exchange({ mock: STATUS_MOCK, then: '    And the response body should match\n      | a |\n' }),
      exchange({ mock: BODY_MOCK, called: '    And service "Db" was called with HTTP "POST" "/rows"\n' }),
    ]) {
      expect(draw(source)).not.toContain('->>')
      assertRoundTrip(source, HTTP)
    }
  })

  it('reads a hand-drawn exchange with bodies, and leaves one with a stray note to the generic steps', () => {
    const drawn = (extra: string) =>
      parseMermaid(`sequenceDiagram\n    Client->>Api: PUT /x\n    Note over Client,Api: """<br/>{}<br/>"""\n${extra}    Api-->>Client: 204\n`)
    expect(toFeature([drawn('')], HTTP, { name: 'f' })).toBe(
      '@sut:Api\nFeature: f\n\n  Scenario: Untitled\n    Given I have an HTTP "PUT" "/x" request with body\n      """\n      {}\n      """\n    When I send the request\n    Then the response status code should be 204\n',
    )
    const stray = toFeature([drawn('    Note over Client,Api: Then something else happens\n')], HTTP, { name: 'f' })
    expect(stray).toContain('When Client sends "PUT /x" to Api\n')
    expect(stray).not.toContain('I have an HTTP')
  })
})
