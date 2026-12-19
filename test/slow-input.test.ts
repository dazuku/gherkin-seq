import { describe, expect, it } from 'vitest'
import { compileRule, escapeText, parseMermaid, slug, toDiagrams, toFeature, type Element } from '../src/index.js'

/**
 * A pattern such as `\s*(.*)$` tries every way to split a run of spaces when
 * the rest of the line does not match, so the time grows with the square of
 * its length. These inputs took seconds before, and take milliseconds now.
 */
const gap = ' '.repeat(50_000)
/** A line separator, which `.` does not match. */
const stop = 'x\u2028y'
const body = (line: string) => `sequenceDiagram\n${line}`
const note = (text: string): Element => ({ kind: 'note', text })

const cases: Record<string, () => unknown> = {
  'a title': () => parseMermaid(`---\ntitle: x${gap}y\n---\n${body('')}`),
  'a participant label': () => parseMermaid(body(`actor a as ${gap}${stop}`)),
  'a message': () => parseMermaid(body(`a->>b:${gap}${stop}`)),
  'a note': () => parseMermaid(body(`Note over a:${gap}${stop}`)),
  'an alt guard': () => parseMermaid(body(`alt ${gap}${stop}`)),
  'an else guard': () => parseMermaid(body(`alt x\nelse ${gap}${stop}`)),
  'a tags comment': () => parseMermaid(body(`%% tags:${gap}${stop}`)),
  'a rule comment': () => parseMermaid(body(`%% rule:${gap}${stop}`)),
  'text to escape': () => escapeText(`x${gap}y`),
  'a file name': () => slug(`x${'-'.repeat(50_000)}y`),
  'a note read back': () => toFeature([{ title: 't', tags: [], participants: [], elements: [note(`When ${gap}${stop}`)] }]),
  'a rule step': () => compileRule(`When ${gap}${stop}`, ['A->>B: x']),
  'a rule message': () => compileRule('When x', [`A->>B: x${gap}y`]),
  'a rule place': () => compileRule('When x', ['A->>B: x'], { where: 'after', near: `A->>B: x${gap}y` }),
  'a decimal number': () => {
    const rule = compileRule('When {n:float} x', ['A->>B: {n}'])
    return toDiagrams(`Feature: f\n  Scenario: s\n    When ${'1'.repeat(50_000)} y\n`, { participants: [], rules: [rule], plugins: [], mergeRules: false })
  },
  // These two grew with the cube of the length, so a short input is enough.
  'a title that does not match': () => parseMermaid(`---\ntitle:${' '.repeat(3000)}${stop}\n---\n${body('')}`),
  'a rule message that does not match': () => compileRule('When x', [`A->>B:${' '.repeat(3000)}${stop}`]),
}

describe('a long run of spaces does not slow down', () => {
  for (const [name, run] of Object.entries(cases)) {
    it(name, () => {
      const start = performance.now()
      try {
        run()
      } catch {
        // Rejecting the input is fine. Taking long to do so is not.
      }
      expect(performance.now() - start).toBeLessThan(500)
    }, 60_000)
  }
})
