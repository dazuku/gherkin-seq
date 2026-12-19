import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { emptyConfig, parseConfig, renderMermaid, slug, toDiagrams } from '../src/index.js'

const ROOT = join(import.meta.dirname, '..', 'examples')
const folders = readdirSync(ROOT).filter((name) => statSync(join(ROOT, name)).isDirectory())

describe('spec examples: Gherkin to Mermaid', () => {
  for (const folder of folders) {
    const dir = join(ROOT, folder)
    const feature = readdirSync(dir).find((f) => f.endsWith('.feature'))!
    const rulesFile = join(dir, 'rules.yml')
    const config = existsSync(rulesFile) ? parseConfig(readFileSync(rulesFile, 'utf8')) : emptyConfig()

    it(folder, () => {
      const produced = Object.fromEntries(
        toDiagrams(readFileSync(join(dir, feature), 'utf8'), config).map((d) => [`${slug(d.title)}.mmd`, renderMermaid(d)]),
      )
      const expected = Object.fromEntries(
        readdirSync(join(dir, 'expected')).map((f) => [f, readFileSync(join(dir, 'expected', f), 'utf8')]),
      )
      expect(produced).toEqual(expected)
    })
  }
})
