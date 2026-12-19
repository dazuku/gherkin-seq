import { generateMessages } from '@cucumber/gherkin'
import { IdGenerator, SourceMediaType } from '@cucumber/messages'
import type { Argument, Keyword } from './model.js'

export interface ScenarioStep {
  /** `And`, `But` and `*` are resolved to the keyword they continue. */
  keyword: Keyword
  text: string
  /** The step's doc string or data table, if it has one. */
  argument?: Argument
}

/** One compiled scenario: Background prepended, outline row substituted. */
export interface Scenario {
  name: string
  /** The name, plus ` (n)` for the nth row of a Scenario Outline. */
  title: string
  /** Name of the enclosing `Rule:`, if any. */
  rule?: string
  tags: string[]
  steps: ScenarioStep[]
}

const KEYWORDS: Record<string, Keyword> = { Context: 'Given', Action: 'When', Outcome: 'Then' }

export function parseFeature(source: string, uri = 'feature'): Scenario[] {
  const envelopes = generateMessages(source, uri, SourceMediaType.TEXT_X_CUCUMBER_GHERKIN_PLAIN, {
    includeSource: false,
    includeGherkinDocument: true,
    includePickles: true,
    newId: IdGenerator.uuid(),
  })

  const errors = envelopes.flatMap((e) => (e.parseError ? [e.parseError.message] : []))
  if (errors.length > 0) throw new Error(`Cannot parse ${uri}:\n${errors.join('\n')}`)

  const info = new Map<string, { rule?: string; outline: boolean }>()
  const feature = envelopes.find((e) => e.gherkinDocument)?.gherkinDocument?.feature
  for (const child of feature?.children ?? []) {
    if (child.scenario) info.set(child.scenario.id, { outline: child.scenario.examples.length > 0 })
    for (const inner of child.rule?.children ?? []) {
      if (inner.scenario) {
        info.set(inner.scenario.id, { rule: child.rule!.name, outline: inner.scenario.examples.length > 0 })
      }
    }
  }

  const rowCount = new Map<string, number>()
  const scenarios: Scenario[] = []
  for (const { pickle } of envelopes) {
    if (!pickle) continue
    const scenarioId = pickle.astNodeIds[0]!
    const meta = info.get(scenarioId)
    const row = (rowCount.get(scenarioId) ?? 0) + 1
    rowCount.set(scenarioId, row)

    let keyword: Keyword = 'Given'
    const steps = pickle.steps.map((step): ScenarioStep => {
      keyword = KEYWORDS[step.type ?? ''] ?? keyword
      const doc = step.argument?.docString
      const table = step.argument?.dataTable
      const argument: Argument | undefined = doc
        ? { type: 'docString', content: doc.content, ...(doc.mediaType ? { mediaType: doc.mediaType } : {}) }
        : table
          ? { type: 'table', rows: table.rows.map((row) => row.cells.map((cell) => cell.value)) }
          : undefined
      return { keyword, text: step.text, ...(argument ? { argument } : {}) }
    })

    scenarios.push({
      name: pickle.name,
      title: meta?.outline ? `${pickle.name} (${row})` : pickle.name,
      ...(meta?.rule ? { rule: meta.rule } : {}),
      tags: pickle.tags.map((t) => t.name),
      steps,
    })
  }
  return scenarios
}
