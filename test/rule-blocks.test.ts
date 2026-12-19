import { describe, expect, it } from 'vitest'
import { assertRoundTrip, fileNames, parseConfig, parseMermaid, renderMermaid, toDiagrams, toFeature } from '../src/index.js'

const SOURCE = `Feature: f

  Scenario: outside
    When A sends "x" to B

  Rule: first

    Scenario: same title
      When A sends "y" to B

    Scenario: other
      When A sends "z" to B

  Rule: second

    Scenario: same title
      When A sends "w" to B
`

describe('Rule blocks', () => {
  it('give one diagram per scenario by default, and the rule survives the round trip', () => {
    const diagrams = toDiagrams(SOURCE)
    expect(diagrams.map((d) => [d.rule, d.title])).toEqual([
      [undefined, 'outside'],
      ['first', 'same title'],
      ['first', 'other'],
      ['second', 'same title'],
    ])
    expect(toFeature(diagrams.map(renderMermaid).map(parseMermaid), undefined, { name: 'f' })).toBe(SOURCE)
  })

  it('merge into alt branches with mergeRules', () => {
    const config = parseConfig('mergeRules: true')
    expect(toDiagrams(SOURCE, config).map((d) => d.title)).toEqual(['outside', 'first', 'same title'])
    expect(() => parseConfig('mergeRules: sometimes')).toThrow(/must be true or false/)
  })

  it('get distinct file names when two rules share a scenario title', () => {
    expect(fileNames(toDiagrams(SOURCE))).toEqual(['outside', 'first-same-title', 'other', 'second-same-title'])
    const [d] = toDiagrams(SOURCE)
    expect(fileNames([d!, d!])).toEqual(['outside', 'outside-2'])
  })
})

describe('file names', () => {
  it('keep letters of any script', () => {
    const title = 'Оплата прошла'
    expect(fileNames(toDiagrams(`Feature: f\n  Scenario: ${title}\n    Given x\n`))).toEqual(['оплата-прошла'])
  })

  it('are short and distinct for long titles', () => {
    for (const word of ['word ', '日本語 ']) {
      const title = word.repeat(80)
      const names = fileNames(toDiagrams(`Feature: f\n  Scenario: ${title}a\n    Given x\n  Scenario: ${title}b\n    Given x\n`))
      expect(new Set(names).size).toBe(2)
      for (const name of names) expect(Buffer.byteLength(`${name}.mmd`)).toBeLessThan(140)
    }
  })
})

describe('overlapping rules', () => {
  // Found on a real suite: both rules can describe "403 x, retryable".
  it('read a message back with the most specific rule', () => {
    const config = parseConfig(`
rules:
  - step: 'Then the API replies {status:int} {code:string}'
    messages: ['API-->>Browser: {status} {code}']
  - step: 'Then the API replies {status:int} {code:string}, retryable'
    messages: ['API-->>Browser: {status} {code}, retryable']
`)
    const source = 'Feature: f\n\n  Scenario: s\n    Then the API replies 403 "no_token", retryable\n    And the API replies 400 "too_long"\n'
    expect(toFeature(toDiagrams(source, config), config, { name: 'f' })).toBe(source)
    assertRoundTrip(source, config)
  })
})
