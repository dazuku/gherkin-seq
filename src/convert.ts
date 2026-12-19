import { parseFeature, type Scenario } from './gherkin.js'
import { isSafeId, type Argument, type Attachment, type Diagram, type Element, type Message, type Note, type Origin, type Participant } from './model.js'
import { resolvePlugins, type Vocabulary } from './plugin.js'
import { emptyConfig, matchRule, type Config, type Match } from './rules.js'

export interface ConvertOptions {
  /** File name used in error messages. */
  uri?: string
  /** Plugins beyond the built-in ones. A rules file enables them by name with `use:`. */
  plugins?: Vocabulary[]
}

type Flat = Message | Note | Attachment

/** What one step became, and where its rule wants it drawn. */
interface Group {
  elements: Flat[]
  place?: Match['place']
}

function stepToElements(step: { keyword: string; text: string; argument?: Argument }, config: Config): Group {
  const match = matchRule(step.text, config)
  const elements: Flat[] = match?.messages ?? [{ kind: 'note', text: `${step.keyword} ${step.text}` }]
  // A doc string or table follows whatever its step became.
  if (step.argument) elements.push({ kind: 'attachment', argument: step.argument })
  return { elements, ...(match?.place ? { place: match.place } : {}) }
}

/**
 * One scenario as a flat run of messages and notes. The first plugin that
 * claims the scenario converts it; steps it hands back, and every step when
 * no plugin claims, go through the rules and then the note fallback.
 */
function groupsFor(scenario: Scenario, config: Config, plugins: Vocabulary[]): Group[] {
  for (const plugin of plugins) {
    const items = plugin.toDiagram(scenario)
    if (!items) continue
    // A plugin that produces an unusable participant id is treated as not
    // having claimed the scenario, so nothing unrenderable is written.
    if (items.some((item) => item.kind === 'message' && !(isSafeId(item.from) && isSafeId(item.to)))) continue
    return items.map((item) => (item.kind === 'step' ? stepToElements(item, config) : { elements: [item] }))
  }
  return scenario.steps.map((step) => stepToElements(step, config))
}

/** The scenario's elements in the order its steps are written. */
export function elementsFor(scenario: Scenario, config: Config, plugins: Vocabulary[]): Flat[] {
  return groupsFor(scenario, config, plugins).flatMap((group) => group.elements)
}

/**
 * Draw steps that check something after the fact where it happened: each
 * goes beside the last earlier message its rule's `after` or `before`
 * matches. Steps that share one keep their order. Without a match a step stays put.
 */
function arrange(groups: Group[]): (Flat | Origin)[] {
  const out: (Flat | Origin)[] = []
  let moved = 0
  for (const { elements, place } of groups) {
    const near = place ? out.findLastIndex((el) => el.kind === 'message' && place.isNear(el)) : -1
    let at = place?.where === 'before' ? near : near + 1
    while (place?.where === 'after' && at < out.length && (out[at]!.kind === 'attachment' || (out[at] as Message).moved !== undefined)) at++
    if (near === -1 || at === out.length) {
      out.push(...elements)
      continue
    }
    moved++
    out.splice(at, 0, ...elements.map((el) => ({ ...el, moved })))
    out.push({ kind: 'origin', moved })
  }
  return out
}

function usedIds(elements: Element[], into: string[] = []): string[] {
  for (const el of elements) {
    if (el.kind === 'message') {
      for (const id of [el.from, el.to]) if (!into.includes(id)) into.push(id)
    } else if (el.kind === 'alt') {
      for (const branch of el.branches) usedIds(branch.elements, into)
    }
  }
  return into
}

/** Declared participants first, in declaration order; then the rest by first use. */
function participantsFor(elements: Element[], config: Config): Participant[] {
  const used = usedIds(elements)
  const declared = config.participants.filter((p) => used.includes(p.id))
  const undeclared = used
    .filter((id) => !declared.some((p) => p.id === id))
    .map((id): Participant => ({ id, kind: 'participant' }))
  return [...declared, ...undeclared]
}

const same = (a: Element | undefined, b: Element | undefined) => JSON.stringify(a) === JSON.stringify(b)

/** Scenarios under one `Rule:` share a diagram: common start, then one branch each. */
function merge(branches: { guard: string; elements: Element[] }[]): Element[] {
  const first = branches[0]!.elements
  let shared = 0
  while (shared < first.length && branches.every((b) => same(b.elements[shared], first[shared]))) shared++
  return [
    ...first.slice(0, shared),
    { kind: 'alt', branches: branches.map((b) => ({ guard: b.guard, elements: b.elements.slice(shared) })) },
  ]
}

/**
 * Gherkin source to one diagram per scenario. With `mergeRules`, scenarios
 * under one `Rule:` share a diagram instead.
 */
export function toDiagrams(featureSource: string, config: Config = emptyConfig(), options: ConvertOptions = {}): Diagram[] {
  const plugins = resolvePlugins(config, options.plugins)

  const groups: { title: string; scenarios: Scenario[] }[] = []
  for (const scenario of parseFeature(featureSource, options.uri)) {
    const group = config.mergeRules && scenario.rule ? groups.find((g) => g.scenarios[0]!.rule === scenario.rule) : undefined
    if (group) group.scenarios.push(scenario)
    else groups.push({ title: (config.mergeRules && scenario.rule) || scenario.title, scenarios: [scenario] })
  }

  return groups.map(({ title, scenarios }): Diagram => {
    const only = scenarios.length === 1 ? scenarios[0]! : undefined
    const elements: Element[] = only
      ? arrange(groupsFor(only, config, plugins))
      : merge(scenarios.map((s) => ({ guard: s.title, elements: arrange(groupsFor(s, config, plugins)) })))
    // A merged diagram keeps only the tags every one of its scenarios has.
    const tags = scenarios[0]!.tags.filter((tag) => scenarios.every((s) => s.tags.includes(tag)))
    const rule = only?.rule
    return { title: only ? only.title : title, tags, ...(rule ? { rule } : {}), participants: participantsFor(elements, config), elements }
  })
}
