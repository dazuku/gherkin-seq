import { describe, expect, it } from 'vitest'
import { compileRule, parseConfig, parseMermaid, renderMermaid, toDiagrams, toFeature } from '../src/index.js'

const feature = (...steps: string[]) => `Feature: f\n\n  Scenario: s\n${steps.map((s) => `    ${s}\n`).join('')}`

/** Gherkin to Mermaid text, back through the parser, back to Gherkin. */
function roundTrip(source: string, config = parseConfig('')): { mermaid: string; back: string } {
  const mermaid = toDiagrams(source, config).map(renderMermaid)
  return { mermaid: mermaid.join(''), back: toFeature(mermaid.map(parseMermaid), config, { name: 'f' }) }
}

describe('text Mermaid would misread (each case was rendered with Mermaid 12.4)', () => {
  it('escapes semicolons, hashes and angle brackets, and reads them back', () => {
    const source = feature(
      'Given order #42; the <br/> one',
      'When A sends "first; second #59; <br/> third" to B',
    )
    const { mermaid, back } = roundTrip(source)
    expect(mermaid).toContain('A->>B: first#59; second #35;59#59; #60;br/> third\n')
    expect(mermaid).toContain(': Given order #35;42#59; the #60;br/> one\n')
    expect(back).toBe(source)
  })

  it('keeps leading and trailing spaces and empty text', () => {
    const source = feature('When A sends "  padded  " to B', 'And A sends "" to B')
    expect(roundTrip(source).back).toBe(source)
  })

  it('escapes branch guards and participant labels', () => {
    const source = 'Feature: f\n\n  Rule: r\n\n    Scenario: card; approved #1\n      When A sends "x" to B\n\n    Scenario: declined\n      When A sends "y" to B\n'
    const { mermaid, back } = roundTrip(source, parseConfig('mergeRules: true'))
    expect(mermaid).toContain('alt card#59; approved #35;1\n')
    expect(back).toBe(source)

    const config = parseConfig(`participants:\n  A: { label: 'Auth; v2 #1' }\n`)
    const [diagram] = toDiagrams(feature('When A sends "x" to B'), config)
    const text = renderMermaid(diagram!)
    expect(text).toContain('participant A as Auth#59; v2 #35;1\n')
    expect(parseMermaid(text).participants[0]?.label).toBe('Auth; v2 #1')
  })
})

describe('participant names Mermaid cannot take', () => {
  it('turns a generic step with a reserved or punctuated name into a note', () => {
    for (const name of ['End', 'loop', 'Note', 'Auth-Service', 'A,B']) {
      const source = feature(`When ${name} sends "x" to B`)
      const { mermaid, back } = roundTrip(source)
      expect(mermaid).toContain(`: When ${name} sends "x" to B\n`)
      expect(mermaid).not.toContain('->>')
      expect(back).toBe(source)
    }
  })

  it('still accepts names that only contain a reserved word', () => {
    expect(roundTrip(feature('When Endpoint sends "x" to Android')).mermaid).toContain('Endpoint->>Android: x\n')
  })

  it('rejects reserved ids in a rules file', () => {
    expect(() => parseConfig('participants:\n  End: {}\n')).toThrow(/reserved Mermaid word/)
    expect(() => compileRule('When the user pays', ['User->>Note: pay'])).toThrow(/reserved Mermaid word/)
  })
})
