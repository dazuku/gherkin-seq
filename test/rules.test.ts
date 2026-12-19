import { describe, expect, it } from 'vitest'
import { compileRule, emptyConfig, matchStep, parseConfig, toDiagrams } from '../src/index.js'

describe('rule validation', () => {
  it('rejects a message placeholder the step does not define', () => {
    expect(() => compileRule('When the user pays', ['User->>Shop: pay {amount}'])).toThrow(/not defined/)
  })

  it('rejects a step placeholder that appears in no message', () => {
    expect(() => compileRule('When the user pays {amount:int}', ['User->>Shop: pay'])).toThrow(/cannot be read back/)
  })

  it('rejects untyped, unknown and repeated placeholders', () => {
    expect(() => compileRule('When {a} pays', ['{a}->>Shop: pay'])).toThrow(/needs a type/)
    expect(() => compileRule('When {a:money} pays', ['{a}->>Shop: pay'])).toThrow(/Unknown placeholder type/)
    expect(() => compileRule('When {a:word} pays {a:word}', ['{a}->>Shop: pay'])).toThrow(/used twice/)
  })

  it('rejects a step without a keyword and a malformed message', () => {
    expect(() => compileRule('the user pays', ['User->>Shop: pay'])).toThrow(/Given, When or Then/)
    expect(() => compileRule('When the user pays', ['User -> Shop pay'])).toThrow(/Cannot read message/)
  })

  it('rejects two rules with the same step shape', () => {
    const yaml = `
rules:
  - step: 'When the user pays {amount:int}'
    messages: ['User->>Shop: pay {amount}']
  - step: 'Then the user pays {total:int}'
    messages: ['User->>Shop: total {total}']
`
    expect(() => parseConfig(yaml)).toThrow(/same steps/)
  })

  it('reports a step that matches more than one rule', () => {
    const config = parseConfig(`
rules:
  - step: 'When the user pays {amount:word}'
    messages: ['User->>Shop: pay {amount}']
  - step: 'When the user pays {amount:int}'
    messages: ['User->>Shop: pay exactly {amount}']
`)
    expect(() => matchStep('the user pays 40', config)).toThrow(/matches 2 rules/)
  })
})

describe('matching', () => {
  it('prefers a user rule over the generic rules', () => {
    const config = parseConfig(`
rules:
  - step: 'When {who:word} sends {text:string} to Shop'
    messages: ['{who}->>Gateway: {text}']
`)
    expect(matchStep('User sends "hi" to Shop', config)?.[0]?.to).toBe('Gateway')
    expect(matchStep('User sends "hi" to Bank', config)?.[0]?.to).toBe('Bank')
  })

  it('returns null for a step nothing matches', () => {
    expect(matchStep('the weather is fine', emptyConfig())).toBeNull()
  })

  it('treats regex characters in a pattern literally', () => {
    const rule = compileRule('Then the total is {n:int} (incl. VAT)', ['Shop-->>User: total {n}'])
    expect(rule.regex.test('the total is 40 (incl. VAT)')).toBe(true)
    expect(rule.regex.test('the total is 40 (inclX VAT)')).toBe(false)
  })
})

describe('conversion edge cases', () => {
  it('draws notes on a placeholder participant when a scenario has no messages', () => {
    const [diagram] = toDiagrams('Feature: f\n  Scenario: s\n    Given nothing is mapped\n')
    expect(diagram?.participants).toEqual([])
    expect(diagram?.elements).toEqual([{ kind: 'note', text: 'Given nothing is mapped' }])
  })

  it('refuses a config that asks for a plugin it does not know', () => {
    expect(() => toDiagrams('Feature: f\n  Scenario: s\n    Given x\n', parseConfig('use: [grpc]'))).toThrow(/Unknown plugin "grpc"/)
  })

  it('reports Gherkin syntax errors', () => {
    expect(() => toDiagrams('Feature: f\n  Scenario: s\n    Given a step\n    stray text after a step\n')).toThrow(/Cannot parse/)
  })
})
