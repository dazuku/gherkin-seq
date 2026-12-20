import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { parseConfig, renderMermaid, renderStateMermaid, toDiagrams, toStateDiagrams } from '../src/index.js'

/** The skill teaches the format by example, so its example has to work. */
const skill = readFileSync(new URL('../skills/plan-with-diagrams/SKILL.md', import.meta.url), 'utf8')
const block = (language: string) => new RegExp(`\`\`\`${language}\\n([\\s\\S]*?)\`\`\``).exec(skill)![1]!

it('the planning skill has an example that draws', () => {
  const config = parseConfig(block('yaml'))
  const [reset, expired] = toDiagrams(block('gherkin'), config).map(renderMermaid)
  expect(reset).toContain('App->>Mail: send a link to ana@example.com')
  expect(expired).not.toContain('->>')

  const [states] = toStateDiagrams(block('gherkin'), config.states)
  expect(renderStateMermaid(states!.diagram)).toContain('waiting --> expired: an hour passes')
  expect(states!.report).toMatchObject({ noWayOut: ['done', 'expired'], skipped: [], unfinished: [], unusedRules: [] })
})
