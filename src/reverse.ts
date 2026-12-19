import { elementsFor } from './convert.js'
import type { ScenarioStep } from './gherkin.js'
import type { Argument, Attachment, Diagram, Element, Keyword, Message, Note, Origin } from './model.js'
import { escapeCell } from './mermaid.js'
import { resolvePlugins, type Vocabulary } from './plugin.js'
import { emptyConfig, matchMessages, RuleError, type Config } from './rules.js'

type Flat = Message | Note | Attachment

interface Path {
  guards: string[]
  elements: (Flat | Origin)[]
}

/** Every route through the diagram: one per combination of `alt` branches. */
function paths(elements: Element[]): Path[] {
  let result: Path[] = [{ guards: [], elements: [] }]
  for (const el of elements) {
    if (el.kind !== 'alt') {
      for (const path of result) path.elements.push(el)
      continue
    }
    const branches = el.branches.flatMap((branch) =>
      paths(branch.elements).map((inner) => ({ guards: [branch.guard, ...inner.guards], elements: inner.elements })),
    )
    result = result.flatMap((path) =>
      branches.map((branch) => ({
        guards: [...path.guards, ...branch.guards],
        elements: [...path.elements, ...branch.elements],
      })),
    )
  }
  return result
}

/**
 * Put messages that were drawn early back where their step was written. If
 * an edit removed the marker, they stay where they are drawn.
 */
function restore(elements: (Flat | Origin)[]): Flat[] {
  const origins = new Set(elements.flatMap((el) => (el.kind === 'origin' ? [el.moved] : [])))
  const plain = (el: Flat): Flat => {
    if (!('moved' in el)) return el
    const { moved: _, ...rest } = el
    return rest
  }
  const movedTo = (el: Flat | Origin) => (el.kind === 'message' || el.kind === 'attachment' ? el.moved : undefined)
  return elements.flatMap((el): Flat[] => {
    if (el.kind === 'origin') {
      if (!origins.delete(el.moved)) return []
      return elements.filter((other): other is Flat => movedTo(other) === el.moved).map(plain)
    }
    const id = movedTo(el)
    return id !== undefined && elements.some((other) => other.kind === 'origin' && other.moved === id) ? [] : [plain(el)]
  })
}

/**
 * Messages and notes to steps, using rules and fallbacks only. Steps are
 * appended to `steps`, so an attachment can join a step already in it.
 */
function plainSteps(elements: Flat[], config: Config, steps: ScenarioStep[] = []): ScenarioStep[] {
  let keyword: Keyword = steps[steps.length - 1]?.keyword ?? 'Given'
  for (let i = 0; i < elements.length; ) {
    const el = elements[i]!
    if (el.kind === 'attachment') {
      const owner = steps[steps.length - 1]
      if (!owner || owner.argument) {
        throw new RuleError('A doc string or table note must directly follow the step it belongs to, and a step can have only one')
      }
      owner.argument = el.argument
      i++
    } else if (el.kind === 'note') {
      // A note written by this library starts with its keyword. Any other
      // note becomes a step under the keyword in force.
      const m = /^(Given|When|Then)\s+(\S.*)?$/.exec(el.text)
      if (m) keyword = m[1] as Keyword
      steps.push({ keyword, text: m ? (m[2] ?? '') : el.text })
      i++
    } else {
      const step = matchMessages(elements, i, config)
      keyword = step.keyword
      steps.push({ keyword, text: step.text })
      i += step.consumed
    }
  }
  return steps
}

interface Written {
  name: string
  tags: string[]
  steps: ScenarioStep[]
}

function scenarioFor(name: string, tags: string[], drawn: (Flat | Origin)[], config: Config, plugins: Vocabulary[]): Written {
  const elements = restore(drawn)
  for (const plugin of plugins) {
    const result = plugin.toSteps({ title: name, tags, elements })
    if (!result) continue

    const steps: ScenarioStep[] = []
    let unclaimed: Flat[] = []
    const flush = () => {
      plainSteps(unclaimed, config, steps)
      unclaimed = []
    }
    for (const item of result.items) {
      if (item.kind === 'step') {
        flush()
        steps.push({ keyword: item.keyword, text: item.text, ...(item.argument ? { argument: item.argument } : {}) })
      } else {
        unclaimed.push(item)
      }
    }
    flush()

    // Keep the plugin's answer only if it reads back into this same sequence.
    const allTags = [...new Set([...tags, ...(result.tags ?? [])])]
    const back = elementsFor({ name, title: name, tags: allTags, steps }, config, plugins)
    if (JSON.stringify(back) === JSON.stringify(elements)) return { name, tags: allTags, steps }
  }
  return { name, tags, steps: plainSteps(elements, config) }
}

function writeScenario(scenario: Written, hoisted: string[], indent: string, out: string[]): void {
  out.push('')
  const tags = scenario.tags.filter((tag) => !hoisted.includes(tag))
  if (tags.length > 0) out.push(`${indent}${tags.join(' ')}`)
  out.push(`${indent}Scenario: ${scenario.name}`)
  let previous: Keyword | undefined
  for (const step of scenario.steps) {
    out.push(`${indent}  ${step.keyword === previous ? 'And' : step.keyword} ${step.text}`)
    if (step.argument) writeArgument(step.argument, `${indent}    `, out)
    previous = step.keyword
  }
}

function writeArgument(argument: Argument, indent: string, out: string[]): void {
  if (argument.type === 'docString') {
    out.push(`${indent}"""${argument.mediaType ?? ''}`)
    if (argument.content !== '') {
      for (const line of argument.content.split('\n')) {
        out.push(line === '' ? '' : indent + line.replace(/"""/g, '\\"\\"\\"'))
      }
    }
    out.push(`${indent}"""`)
    return
  }
  const rows = argument.rows.map((row) => row.map(escapeCell))
  const widths = (rows[0] ?? []).map((_, column) => Math.max(...rows.map((row) => (row[column] ?? '').length)))
  for (const row of rows) {
    out.push(`${indent}| ${row.map((cell, column) => cell.padEnd(widths[column] ?? 0)).join(' | ')} |`)
  }
}

export interface FeatureOptions {
  /** The diagrams do not carry a feature name, so it is supplied here. */
  name?: string
  /** Plugins beyond the built-in ones. A rules file enables them by name with `use:`. */
  plugins?: Vocabulary[]
}

/**
 * Diagrams to Gherkin source. A plain diagram becomes a Scenario. A diagram
 * with `alt` blocks becomes a `Rule:` with one Scenario per path, named after
 * the guards on that path.
 */
export function toFeature(diagrams: Diagram[], config: Config = emptyConfig(), options: FeatureOptions = {}): string {
  const plugins = resolvePlugins(config, options.plugins)
  const branching = (d: Diagram) => d.elements.some((el) => el.kind === 'alt')

  const single = (d: Diagram) => scenarioFor(d.title, d.tags, d.elements as (Flat | Origin)[], config, plugins)

  // Scenarios after a `Rule:` belong to it, so those without a rule go first.
  const plain = diagrams.filter((d) => !branching(d) && !d.rule).map(single)
  const rules: { title: string; scenarios: Written[] }[] = []
  for (const d of diagrams) {
    if (branching(d)) {
      const scenarios = paths(d.elements).map((path) =>
        scenarioFor(path.guards.filter((g) => g !== '').join(' and ') || d.title, d.tags, path.elements, config, plugins),
      )
      rules.push({ title: d.title, scenarios })
    } else if (d.rule) {
      const existing = rules.find((r) => r.title === d.rule)
      if (existing) existing.scenarios.push(single(d))
      else rules.push({ title: d.rule, scenarios: [single(d)] })
    }
  }

  // A tag every scenario carries is written once, on the feature.
  const all = [...plain, ...rules.flatMap((r) => r.scenarios)]
  const hoisted = (all[0]?.tags ?? []).filter((tag) => all.every((s) => s.tags.includes(tag)))

  const out = [...(hoisted.length > 0 ? [hoisted.join(' ')] : []), `Feature: ${options.name ?? 'Untitled'}`]
  for (const scenario of plain) writeScenario(scenario, hoisted, '  ', out)
  for (const rule of rules) {
    out.push('', `  Rule: ${rule.title}`)
    for (const scenario of rule.scenarios) writeScenario(scenario, hoisted, '    ', out)
  }
  return out.join('\n') + '\n'
}
