import { describe, expect, it } from 'vitest'
import { assertRoundTrip, parseConfig, parseFeature, parseMermaid, renderMermaid, toDiagrams, toFeature } from '../src/index.js'

/** Gherkin to Mermaid text, back through the parser, back to Gherkin. */
function there(source: string, config = parseConfig('')) {
  const mermaid = toDiagrams(source, config).map(renderMermaid)
  return { mermaid: mermaid.join(''), back: toFeature(mermaid.map(parseMermaid), config, { name: 'f' }) }
}

describe('doc strings', () => {
  it('follow a step that became messages, and come back on that step', () => {
    const source = 'Feature: f\n\n  Scenario: s\n    When A sends "save" to B\n      """\n      line one\n\n        indented; with <b> and #1\n      """\n    Then B replies "ok" to A\n'
    const { mermaid, back } = there(source)
    expect(mermaid).toContain(
      '    A->>B: save\n    Note over A,B: """<br/>line one<br/><br/>#32;#32;indented#59; with #60;b> and #35;1<br/>"""\n    B-->>A: ok\n',
    )
    expect(back).toBe(source)
  })

  it('keep their media type, an empty body and a body containing the delimiter', () => {
    const source =
      'Feature: f\n\n  Scenario: s\n    Given a payload\n      """json\n      {}\n      """\n    And an empty one\n      """\n      """\n    And one quoting the fence\n      """\n      say \\"\\"\\" here\n      """\n'
    const steps = parseFeature(source)[0]!.steps
    expect(steps[0]!.argument).toEqual({ type: 'docString', content: '{}', mediaType: 'json' })
    expect(steps[1]!.argument).toEqual({ type: 'docString', content: '' })
    expect(steps[2]!.argument).toEqual({ type: 'docString', content: 'say """ here' })
    expect(there(source).back).toBe(source)
  })
})

describe('data tables', () => {
  it('are written as rows and come back aligned', () => {
    const source = 'Feature: f\n\n  Scenario: s\n    Given these users\n      | name      | role  |\n      | Ada       | admin |\n      | Bartholom |       |\n'
    const { mermaid, back } = there(source)
    expect(mermaid).toContain('Given these users\n    Note over System: | name | role |<br/>| Ada | admin |<br/>| Bartholom |  |\n')
    expect(back).toBe(source)
  })

  it('keep pipes, backslashes, newlines and Mermaid specials inside cells', () => {
    const source = 'Feature: f\n\n  Scenario: s\n    Given odd cells\n      | a \\| b | c \\\\ d | e\\nf | g; h #1 <br/> |\n'
    expect(parseFeature(source)[0]!.steps[0]!.argument).toEqual({ type: 'table', rows: [['a | b', 'c \\ d', 'e\nf', 'g; h #1 <br/>']] })
    expect(there(source).back).toBe(source)
  })

  it('are substituted per row in a Scenario Outline', () => {
    const source = 'Feature: f\n  Scenario Outline: s\n    Given a table\n      | who    |\n      | <name> |\n    Examples:\n      | name |\n      | Ada  |\n      | Bo   |\n'
    expect(toDiagrams(source).map(renderMermaid).map((t) => /\| (\w+) \|\n/.exec(t)?.[1])).toEqual(['Ada', 'Bo'])
    assertRoundTrip(source)
  })
})

describe('arguments and the rest of the pipeline', () => {
  it('stay with their step inside a merged alt diagram', () => {
    const source =
      'Feature: f\n\n  Rule: r\n\n    Scenario: first\n      When A sends "x" to B\n        | k | 1 |\n      Then B replies "one" to A\n\n    Scenario: second\n      When A sends "x" to B\n        | k | 2 |\n      Then B replies "two" to A\n'
    const { mermaid, back } = there(source, parseConfig('mergeRules: true'))
    expect(mermaid).toContain('    A->>B: x\n    alt first\n        Note over A,B: | k | 1 |\n')
    expect(back).toBe(source)
  })

  it('are passed through by the http plugin, which declines bodies on its own steps', () => {
    const config = parseConfig('use: [http]')
    const exchange = (extra: string) =>
      `@sut:Api\nFeature: f\n\n  Scenario: s\n    Given I have an HTTP "GET" "/x" request\n${extra}    When I send the request\n    Then the response status code should be 200\n`

    const passed = exchange('    And the clock reads\n      | time |\n      | noon |\n')
    const drawn = renderMermaid(toDiagrams(passed, config)[0]!)
    expect(drawn).toContain(': Given the clock reads\n    Note over Client,Api: | time |<br/>| noon |\n    Client->>Api: GET /x\n')
    assertRoundTrip(passed, config)

    const withBody = exchange('      """\n      {"a": 1}\n      """\n')
    const declined = renderMermaid(toDiagrams(withBody, config)[0]!)
    expect(declined).not.toContain('->>')
    expect(declined).toContain('"""<br/>{"a": 1}<br/>"""')
    assertRoundTrip(withBody, config)
  })

  it('refuses an argument note with no step before it, or two in a row', () => {
    const orphan = parseMermaid('sequenceDiagram\n    Note over A: | a |\n    A->>B: x\n')
    expect(() => toFeature([orphan])).toThrow(/must directly follow the step/)
    const double = parseMermaid('sequenceDiagram\n    A->>B: x\n    Note over A: | a |\n    Note over A: """<br/>b<br/>"""\n')
    expect(() => toFeature([double])).toThrow(/only one/)
  })

  it('treats a note that merely mentions a pipe or quotes as an ordinary step', () => {
    const drawn = parseMermaid('sequenceDiagram\n    A->>B: x\n    Note over A,B: Then a | b and """ are fine\n')
    expect(toFeature([drawn])).toContain('    Then a | b and """ are fine\n')
  })
})
