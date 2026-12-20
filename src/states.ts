import { parseFeature, type ScenarioStep } from './gherkin.js'
import { compileStep, namesIn, RuleError, type StepPattern } from './pattern.js'

/** Written as `state: same`: the step says that nothing changed. */
const SAME = 'same'

/** What a step tells about the subject: something happened, it is in a state, or both. */
interface Move {
  event?: string
  state?: string
}

export interface StateRule extends StepPattern {
  /** Usually one move. A step that hides several lists them in order. */
  path: Move[]
}

/** One thing to draw a state diagram of, such as a chat panel or an order. */
export interface StateSubject {
  name: string
  /** The state a scenario starts in, unless a `Given` says otherwise. */
  start: string
  /** Read only the scenarios in these `Rule:` blocks. */
  in?: string[]
  rules: StateRule[]
}

export interface Transition {
  from: string
  to: string
  /** Everything that causes this change, in the order first seen. */
  events: string[]
}

export interface StateDiagram {
  title: string
  start: string
  /** In the order first seen, beginning with `start`. */
  states: string[]
  transitions: Transition[]
}

/** What the scenarios leave open, which the picture alone does not show. */
export interface StateReport {
  /** How many scenarios were read. */
  scenarios: number
  /** How many of them gave at least one arrow. */
  withArrows: number
  /** The others, except those named in `refused` or `unfinished`. */
  withoutArrows: string[]
  /** States no scenario leaves. */
  noWayOut: string[]
  /** States a `Given` starts in, but no scenario reaches. */
  noWayIn: string[]
  /** Events after which the state was still the same. */
  refused: { state: string; event: string; scenario: string }[]
  /** Events no later step gives a state for. */
  unfinished: { event: string; scenario: string }[]
  /** `When` steps without a rule that came between an event and the new state, so the arrow may leave out a cause. */
  skipped: { step: string; event: string; scenario: string }[]
  /** Scenarios drawn from `start` although one of their `Given` steps has no rule. */
  assumedStart: string[]
  /** Steps of the rules that matched nothing. */
  unusedRules: string[]
}

export interface StateResult {
  diagram: StateDiagram
  report: StateReport
}

type Raw = Record<string, unknown>

const isMap = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value)

/** A misspelled key would silently change the diagram, so it is an error. */
function onlyKeys(raw: Raw, allowed: string[], where: string): void {
  const unknown = Object.keys(raw).find((key) => !allowed.includes(key))
  if (unknown !== undefined) throw new RuleError(`${where}: unknown key "${unknown}". Use: ${allowed.join(', ')}`)
}

function parseMove(raw: Raw, names: string[], where: string): Move {
  const move: Move = {}
  for (const key of ['event', 'state'] as const) {
    const value = raw[key]
    if (value === undefined) continue
    if (typeof value !== 'string' || value.trim() === '') throw new RuleError(`${where}: "${key}" must be text`)
    for (const name of namesIn(value)) {
      if (!names.includes(name)) throw new RuleError(`${where}: placeholder {${name}} in "${key}" is not defined in the step`)
    }
    move[key] = value.trim()
  }
  if (!move.event && !move.state) throw new RuleError(`${where}: needs an "event", a "state" or both`)
  return move
}

function parseRule(raw: unknown, subject: string): StateRule {
  if (!isMap(raw) || typeof raw.step !== 'string') throw new RuleError(`States "${subject}": every rule needs a "step" string`)
  const where = `States "${subject}", rule "${raw.step}"`
  onlyKeys(raw, ['step', 'event', 'state', 'path'], where)
  const step = compileStep(raw.step, { wildcard: true })
  if (raw.path === undefined) return { ...step, path: [parseMove(raw, step.names, where)] }

  if (raw.event !== undefined || raw.state !== undefined) throw new RuleError(`${where}: put "event" and "state" inside "path", not beside it`)
  if (!Array.isArray(raw.path) || raw.path.length === 0 || !raw.path.every(isMap)) {
    throw new RuleError(`${where}: "path" must be a list such as [{ event: pay, state: checking }, { event: accepted }]`)
  }
  const path = raw.path.map((move) => {
    onlyKeys(move, ['event', 'state'], where)
    return parseMove(move, step.names, where)
  })
  return { ...step, path }
}

/** Read the `states:` section of a rules file. */
export function parseStates(raw: unknown): StateSubject[] {
  if (raw === undefined || raw === null) return []
  if (!isMap(raw)) throw new RuleError('"states" must map a name, such as "Order", to its "start" and "rules"')
  return Object.entries(raw).map(([name, value]): StateSubject => {
    if (!isMap(value)) throw new RuleError(`States "${name}" needs a "start" state and "rules"`)
    onlyKeys(value, ['start', 'in', 'rules'], `States "${name}"`)
    const { start, rules } = value
    if (typeof start !== 'string' || start.trim() === '') throw new RuleError(`States "${name}" needs a "start" state, as text`)
    if (start.trim() === SAME) throw new RuleError(`States "${name}": "${SAME}" cannot be the name of a state`)
    if (!Array.isArray(rules) || rules.length === 0) throw new RuleError(`States "${name}" needs a list of "rules"`)
    const within = value.in
    if (within !== undefined && !(Array.isArray(within) && within.length > 0 && within.every((r) => typeof r === 'string'))) {
      throw new RuleError(`States "${name}": "in" must be a list of Rule names`)
    }
    return { name, start: start.trim(), ...(within ? { in: within as string[] } : {}), rules: rules.map((rule) => parseRule(rule, name)) }
  })
}

/** The moves a step makes, with the step's values filled in, or null without a rule. */
function movesFor(step: ScenarioStep, subject: StateSubject): { rule: StateRule; moves: Move[] } | null {
  const hits = subject.rules.flatMap((rule) => {
    const match = rule.regex.exec(step.text)
    return match ? [{ rule, match }] : []
  })
  if (hits.length > 1) {
    throw new RuleError(`Step "${step.text}" matches ${hits.length} rules of "${subject.name}": ${hits.map((h) => `"${h.rule.pattern}"`).join(', ')}`)
  }
  const hit = hits[0]
  if (!hit) return null
  const fill = (template: string) => template.replace(/\{(\w+)\}/g, (_, name: string) => hit.match[hit.rule.names.indexOf(name) + 1]!)
  const moves = hit.rule.path.map((move): Move => {
    const state = move.state === undefined ? undefined : fill(move.state).trim()
    if (state === '') throw new RuleError(`Step "${step.text}" gives "${subject.name}" a state without a name`)
    if (state === SAME && move.state !== SAME) {
      throw new RuleError(`Step "${step.text}" gives "${subject.name}" the state "${SAME}", which means that nothing changed`)
    }
    const event = move.event === undefined ? undefined : fill(move.event).trim()
    if (event === '') throw new RuleError(`Step "${step.text}" gives "${subject.name}" an event without a name`)
    return { ...(event === undefined ? {} : { event }), ...(state === undefined ? {} : { state }) }
  })
  return { rule: hit.rule, moves }
}

/** What happened before a state, in order: "wrong code (3 times), then wait". */
function label(events: string[]): string {
  const runs: { event: string; times: number }[] = []
  for (const event of events) {
    const last = runs.at(-1)
    if (last?.event === event) last.times++
    else runs.push({ event, times: 1 })
  }
  return runs.map(({ event, times }) => (times > 1 ? `${event} (${times} times)` : event)).join(', then ')
}

function join(subject: StateSubject, scenarios: ReturnType<typeof parseFeature>): StateResult | null {
  const transitions: Transition[] = []
  const states = [subject.start]
  const used = new Set<StateRule>()
  const report: StateReport = { scenarios: scenarios.length, withArrows: 0, withoutArrows: [], noWayOut: [], noWayIn: [], refused: [], unfinished: [], skipped: [], assumedStart: [], unusedRules: [] }

  for (const scenario of scenarios) {
    let state = subject.start
    let known = false
    let unmappedGiven = false
    let events: string[] = []
    /** Whether the events waiting for a state are part of the setup. */
    let inSetup = false
    let skipped: string[] = []
    let arrows = 0
    let explained = false

    const clear = () => {
      events = []
      skipped = []
    }
    const giveUp = () => {
      if (events.length > 0) {
        report.unfinished.push({ event: label(events), scenario: scenario.title })
        explained = true
      }
      clear()
    }

    for (const step of scenario.steps) {
      const match = movesFor(step, subject)
      if (!match) {
        if (step.keyword === 'Given') unmappedGiven = true
        if (step.keyword === 'When' && events.length > 0) skipped.push(step.text)
        continue
      }
      used.add(match.rule)
      for (const move of match.moves) {
        if (move.event !== undefined) {
          events.push(move.event)
          inSetup = step.keyword === 'Given'
        }
        if (move.state === undefined) continue
        if (move.state !== SAME && !states.includes(move.state)) states.push(move.state)

        // Setup: the scenario says where it starts, not how it got there.
        if (step.keyword === 'Given' && move.event === undefined && match.moves.length === 1 && !(events.length > 0 && inSetup)) {
          giveUp()
          if (move.state !== SAME) state = move.state
          known = true
          continue
        }
        if (move.state === SAME || move.state === state) {
          if (events.length > 0) {
            report.refused.push({ state, event: label(events), scenario: scenario.title })
            explained = true
          }
          clear()
          continue
        }
        if (events.length === 0) {
          throw new RuleError(
            `Scenario "${scenario.title}": "${subject.name}" goes from "${state}" to "${move.state}" at the step "${step.text}", ` +
              'but no rule says what caused it. Add an "event" to a rule for an earlier step, or map the steps in between',
          )
        }
        if (!known && unmappedGiven && arrows === 0) report.assumedStart.push(scenario.title)
        const event = label(events)
        for (const text of skipped) report.skipped.push({ step: text, event, scenario: scenario.title })
        const same = transitions.find((t) => t.from === state && t.to === move.state)
        if (!same) transitions.push({ from: state, to: move.state, events: [event] })
        else if (!same.events.includes(event)) same.events.push(event)
        arrows++
        state = move.state
        clear()
      }
    }
    giveUp()
    if (arrows > 0) report.withArrows++
    else if (!explained) report.withoutArrows.push(scenario.title)
  }

  if (used.size === 0) return null
  report.noWayOut = states.filter((state) => !transitions.some((t) => t.from === state))
  report.noWayIn = states.filter((state) => state !== subject.start && !transitions.some((t) => t.to === state))
  report.unusedRules = subject.rules.filter((rule) => !used.has(rule)).map((rule) => `${rule.keyword} ${rule.pattern}`)
  return { diagram: { title: subject.name, start: subject.start, states, transitions }, report }
}

/**
 * Join the scenarios of a feature into one state diagram per subject in the
 * `states:` section. A subject none of whose rules match is left out. This
 * goes one way: the diagram does not say which scenario an arrow came from.
 */
export function toStateDiagrams(featureSource: string, subjects: StateSubject[] = [], options: { uri?: string } = {}): StateResult[] {
  if (subjects.length === 0) return []
  const scenarios = parseFeature(featureSource, options.uri)
  return subjects.flatMap((subject) => join(subject, subject.in ? scenarios.filter((s) => s.rule !== undefined && subject.in!.includes(s.rule)) : scenarios) ?? [])
}
