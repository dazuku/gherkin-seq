import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { emptyConfig, parseConfig, parseMermaid, renderMermaid, slug, toDiagrams, toFeature } from '../src/index.js'

const ROOT = join(import.meta.dirname, '..', 'examples')

/** Examples whose feature file is already in the form the library writes. */
const CANONICAL_FEATURES = ['01-zero-config', '02-rules', '04-branches', '06-http-stateful', '07-arguments']

const examples = readdirSync(ROOT)
  .filter((name) => statSync(join(ROOT, name)).isDirectory())
  .map((folder) => {
    const dir = join(ROOT, folder)
    const rulesFile = join(dir, 'rules.yml')
    return {
      folder,
      feature: readFileSync(join(dir, readdirSync(dir).find((f) => f.endsWith('.feature'))!), 'utf8'),
      config: existsSync(rulesFile) ? parseConfig(readFileSync(rulesFile, 'utf8')) : emptyConfig(),
      expected: Object.fromEntries(
        readdirSync(join(dir, 'expected')).map((f) => [f, readFileSync(join(dir, 'expected', f), 'utf8')]),
      ),
    }
  })

describe('Mermaid parser', () => {
  for (const { folder, expected } of examples) {
    it(`${folder}: parse then render gives the same text`, () => {
      for (const text of Object.values(expected)) expect(renderMermaid(parseMermaid(text))).toBe(text)
    })
  }
})

describe('round trip: diagram to Gherkin to diagram', () => {
  for (const { folder, config, expected } of examples) {
    it(folder, () => {
      const feature = toFeature(Object.values(expected).map(parseMermaid), config, { name: 'Round trip' })
      const back = Object.fromEntries(toDiagrams(feature, config).map((d) => [`${slug(d.title)}.mmd`, renderMermaid(d)]))
      expect(back).toEqual(expected)
    })
  }
})

describe('round trip: Gherkin to diagram to Gherkin', () => {
  for (const { folder, feature, config } of examples.filter((e) => CANONICAL_FEATURES.includes(e.folder))) {
    it(folder, () => {
      const name = /^Feature: (.*)$/m.exec(feature)![1]!
      expect(toFeature(toDiagrams(feature, config), config, { name })).toBe(feature)
    })
  }
})
