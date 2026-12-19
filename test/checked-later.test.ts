import { describe, expect, it } from 'vitest'
import { assertRoundTrip, parseConfig, parseMermaid, renderMermaid, toDiagrams, toFeature, type Element } from '../src/index.js'

const RULES = `
rules:
  - step: 'When the user asks {q:string}'
    messages: ['User->>App: ask {q}']
  - step: 'Then the app answers'
    messages: ['App-->>User: answer']
  - step: 'Then the app sent {q:string}'
    messages: ['App->>API: {q}', 'API-->>App: ok']
    after: 'User->>App: * {q}'
  - step: 'Then the app logged {n:int} event'
    messages: ['App->>Log: {n} event']
    after: 'User->>App: *'
  - step: 'Then the app called {name:word}'
    messages: ['App->>{name}: call']
    before: 'App-->>User: *'
`
const config = parseConfig(RULES)
const feature = (steps: string[], name = 's') => `Feature: f\n\n  Scenario: ${name}\n${steps.map((s) => `    ${s}\n`).join('')}`
const draw = (source: string) => toDiagrams(source, config)[0]!
const texts = (elements: Element[]) => elements.flatMap((el) => (el.kind === 'message' || el.kind === 'note' ? [el.text] : []))
const back = (source: string) => toFeature(toDiagrams(source, config).map(renderMermaid).map(parseMermaid), config, { name: 'f' })

describe('a rule with after or before', () => {
  it('draws the messages after the message with the same value, and reads back in the written order', () => {
    const source = feature(['When the user asks "a"', 'Then the app answers', 'When the user asks "b"', 'Then the app answers', 'And the app sent "a"', 'And the app sent "b"'])
    expect(texts(draw(source).elements)).toEqual(['ask a', 'a', 'ok', 'answer', 'ask b', 'b', 'ok', 'answer'])
    expect(back(source)).toBe(source)
  })

  it('uses the last earlier match, and keeps the order of steps that share one', () => {
    const source = feature(['When the user asks "a"', 'And the user asks "a"', 'Then the app answers', 'And the app sent "a"', 'And the app logged 1 event'])
    expect(texts(draw(source).elements)).toEqual(['ask a', 'ask a', 'a', 'ok', '1 event', 'answer'])
    expect(back(source)).toBe(source)
  })

  it('draws before the last earlier match, in the written order', () => {
    const source = feature(['When the user asks "a"', 'Then the app answers', 'When the user waits', 'Then the app answers', 'And the app called X', 'And the app called Y'])
    const { elements } = draw(source)
    expect(elements.flatMap((el) => (el.kind === 'message' ? [el.to] : []))).toEqual(['App', 'User', 'X', 'Y', 'User'])
    expect(back(source)).toBe(source)
    expect(texts(draw(feature(['When the user asks "a"', 'Then the app called X'])).elements)).toEqual(['ask a', 'call'])
  })

  it('leaves the step in place, unmarked, when nothing earlier matches or it already follows the match', () => {
    for (const steps of [['When the user asks "a"', 'Then the app answers', 'And the app sent "z"'], ['When the user asks "a"', 'Then the app sent "a"', 'And the app answers']]) {
      expect(renderMermaid(draw(feature(steps)))).not.toContain('%%')
      expect(back(feature(steps))).toBe(feature(steps))
    }
  })

  it('moves the doc string with its step, and does not separate another step from its own', () => {
    const source = feature(['When the user asks "a"', '  """', '  first', '  """', 'Then the app answers', 'And the app sent "a"', '  """', '  second', '  """'])
    expect(draw(source).elements.map((el) => el.kind)).toEqual(['message', 'attachment', 'message', 'message', 'attachment', 'message', 'origin'])
    expect(back(source)).toBe(source)
  })

  it('works inside alt branches, also when the message is in the shared start', () => {
    const merged = parseConfig(`mergeRules: true\n${RULES}`)
    const source = `Feature: f

  Rule: r

    Scenario: one
      When the user asks "a"
      Then the app answers
      And the app sent "a"

    Scenario: two
      When the user asks "a"
      Then the app answers
      And the app logged 2 event
      And the app sent "a"

    Scenario: three
      When the user asks "a"
      Then the app answers
      And something else
      And the app sent "a"
`
    assertRoundTrip(source, merged)
    expect(toFeature(toDiagrams(source, merged), merged, { name: 'f' })).toBe(source)
    const shared = source.replace('      And the app logged 2 event\n', '      And another thing\n')
    expect(toDiagrams(shared, merged)[0]!.elements.map((el) => el.kind)).toEqual(['message', 'message', 'message', 'message', 'alt'])
    expect(toFeature(toDiagrams(shared, merged), merged, { name: 'f' })).toBe(shared)
  })

  it('treats a moved message as an ordinary one when an edit removed the marker', () => {
    const source = feature(['When the user asks "a"', 'Then the app answers', 'And the app sent "a"'])
    const edited = renderMermaid(draw(source)).replace(/.*moved from here.*\n/, '')
    expect(toFeature([parseMermaid(edited)], config, { name: 'f' })).toBe(
      feature(['When the user asks "a"', 'Then the app sent "a"', 'And the app answers']),
    )
  })

  it('matches special characters in values literally', () => {
    const source = feature(['When the user asks "a.*(b"', 'And the user asks "axx(b"', 'Then the app answers', 'And the app sent "a.*(b"'])
    expect(texts(draw(source).elements)).toEqual(['ask a.*(b', 'a.*(b', 'ok', 'ask axx(b', 'answer'])
  })

  it('reports a bad after', () => {
    const rule = (after: string) => `rules:\n  - step: 'Then x {a:string}'\n    messages: ['A->>B: {a}']\n    after: ${after}`
    expect(() => parseConfig(rule("'A to B'"))).toThrow(/Cannot read "after: A to B"/)
    expect(() => parseConfig(rule("'A->>B: {nope}'"))).toThrow(/\{nope\} is not defined.*Use \*/)
    expect(() => parseConfig(rule("'A->>B: x'\n    before: 'A->>B: x'"))).toThrow(/either "after" or "before"/)
    expect(() => parseConfig(rule('[a]'))).toThrow(/must be one quoted message/)
  })
})
