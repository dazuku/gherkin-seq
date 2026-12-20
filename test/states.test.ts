import { describe, expect, it } from 'vitest'
import { parseConfig, parseMermaid, renderPage, renderStateMermaid, toDiagrams, toStateDiagrams } from '../src/index.js'

const RULES = `
states:
  Door:
    start: closed
    rules:
      - { step: 'When someone pushes', event: push }
      - { step: 'When someone waits', event: wait }
      - { step: 'When the lock turns', event: lock, state: locked }
      - { step: 'Then the door is {state:word}', state: '{state}' }
      - { step: 'Then nothing happens*', state: same }
      - step: 'When someone kicks it, *'
        path: [{ event: kick, state: shaking }, { event: hinges give }]
`
const config = parseConfig(RULES)
const feature = (...scenarios: string[][]) =>
  `Feature: f\n${scenarios.map((steps, i) => `  Scenario: s${i + 1}\n${steps.map((s) => `    ${s}\n`).join('')}`).join('')}`
const join = (...scenarios: string[][]) => toStateDiagrams(feature(...scenarios), config.states)[0]!
const arrows = (...scenarios: string[][]) => join(...scenarios).diagram.transitions.map((t) => `${t.from} > ${t.to}: ${t.events.join(' | ')}`)

describe('joining scenarios into a state diagram', () => {
  it('draws an arrow when an event is followed by another state', () => {
    expect(arrows(['When someone pushes', 'Then the door is open'])).toEqual(['closed > open: push'])
  })

  it('starts where a Given says, without drawing how it got there', () => {
    expect(arrows(['Given the door is open', 'When someone pushes', 'Then the door is closed'])).toEqual(['open > closed: push'])
  })

  it('takes an event and a state from one step, or several from a path', () => {
    expect(arrows(['When the lock turns'])).toEqual(['closed > locked: lock'])
    expect(arrows(['When someone kicks it, hard', 'Then the door is broken'])).toEqual(['closed > shaking: kick', 'shaking > broken: hinges give'])
  })

  it('draws one line per pair of states, with each event once', () => {
    expect(
      arrows(['When someone pushes', 'Then the door is open'], ['When someone waits', 'Then the door is open'], ['When someone pushes', 'Then the door is open']),
    ).toEqual(['closed > open: push | wait'])
  })

  it('keeps every event that led to a change', () => {
    expect(arrows(['When someone waits', 'And someone waits', 'And someone pushes', 'Then the door is open'])).toEqual(['closed > open: wait (2 times), then push'])
  })

  it('reads only the rules named by "in"', () => {
    const source = 'Feature: f\n  Rule: a\n    Scenario: s\n      When the lock turns\n  Rule: b\n    Scenario: t\n      When someone pushes\n      Then the door is open\n'
    const subjects = parseConfig(RULES.replace('start: closed', 'start: closed\n    in: [b]')).states
    expect(toStateDiagrams(source, subjects)[0]!.diagram.states).toEqual(['closed', 'open'])
  })

  it('leaves out a subject that no step is about, and leaves sequence diagrams alone', () => {
    const source = feature(['When A sends "x" to B'])
    expect(toStateDiagrams(source, config.states)).toEqual([])
    expect(toDiagrams(source, config)).toEqual(toDiagrams(source))
  })

  it('reports an event that changed nothing', () => {
    const { diagram, report } = join(['Given the door is locked', 'When someone pushes', 'Then nothing happens at all'], ['When someone waits', 'Then the door is closed'])
    expect(diagram.transitions).toEqual([])
    expect(report.refused).toEqual([
      { state: 'locked', event: 'push', scenario: 's1' },
      { state: 'closed', event: 'wait', scenario: 's2' },
    ])
  })

  it('reports what the scenarios leave open', () => {
    const { report } = join(
      ['Given the door is open', 'When someone waits', 'Then the light is on'],
      ['Given a strong wind', 'When someone pushes', 'Then the door is broken'],
    )
    expect(report).toEqual({
      scenarios: 2,
      withArrows: 1,
      withoutArrows: [],
      noWayOut: ['open', 'broken'],
      noWayIn: ['open'],
      refused: [],
      unfinished: [{ event: 'wait', scenario: 's1' }],
      skipped: [],
      assumedStart: ['s2'],
      unusedRules: ['When the lock turns', 'Then nothing happens*', 'When someone kicks it, *'],
    })
  })

  it('reports a step without a rule that may be part of the cause', () => {
    const { report } = join(['When the wind blows', 'And someone pushes', 'And a hinge breaks', 'Then the door is open', 'When the sun sets'])
    expect(report.skipped).toEqual([{ step: 'a hinge breaks', event: 'push', scenario: 's1' }])
  })

  it('draws an event and its state in the setup, but not across into new setup', () => {
    expect(arrows(['Given someone pushes', 'And the door is open'])).toEqual(['closed > open: push'])
    const { diagram, report } = join(['When someone pushes', 'Given the door is locked', 'When someone waits', 'Then the door is open'])
    expect(diagram.transitions).toEqual([{ from: 'locked', to: 'open', events: ['wait'] }])
    expect(report.unfinished).toEqual([{ event: 'push', scenario: 's1' }])
  })

  it('tells apart scenarios with the same title', () => {
    const source = 'Feature: f\n  Rule: a\n    Scenario: s\n      When someone pushes\n  Rule: b\n    Scenario: s\n      When it rains\n'
    const { report } = toStateDiagrams(source, config.states)[0]!
    expect([report.withArrows, report.unfinished.length, report.withoutArrows]).toEqual([0, 1, ['s']])
  })

  it('refuses an event or state without a name', () => {
    const subjects = parseConfig(`states: { X: { start: s, rules: [{ step: 'When do {e:string}', event: '{e}' }, { step: 'Then be {s:string}', state: '{s}' }] } }`).states
    expect(() => toStateDiagrams(feature(['When do ""']), subjects)).toThrow(/an event without a name/)
    expect(() => toStateDiagrams(feature(['Then be ""']), subjects)).toThrow(/a state without a name/)
  })

  it('refuses to guess what caused a change', () => {
    expect(() => join(['When the wind blows', 'Then the door is open'])).toThrow(
      /Scenario "s1": "Door" goes from "closed" to "open" at the step "the door is open", but no rule says what caused it/,
    )
  })

  it('refuses a step that two rules match', () => {
    expect(() => toStateDiagrams(feature(['When a b']), parseConfig(`states: { X: { start: s, rules: [{ step: 'When a*', event: e }, { step: 'When *b', event: f }] } }`).states)).toThrow(/matches 2 rules of "X"/)
  })
})

describe('the states section', () => {
  const bad = (states: string) => () => parseConfig(`states: ${states}`)
  it('says what is wrong with it', () => {
    expect(bad('[a]')).toThrow(/"states" must map a name/)
    expect(bad('{ X: { rules: [{ step: "When a", event: e }] } }')).toThrow(/States "X" needs a "start" state/)
    expect(bad('{ X: { start: s } }')).toThrow(/needs a list of "rules"/)
    expect(bad('{ X: { start: same, rules: [{ step: "When a", event: e }] } }')).toThrow(/"same" cannot be the name of a state/)
    expect(bad('{ X: { start: s, rule: [] } }')).toThrow(/unknown key "rule"/)
    expect(bad('{ X: { start: s, in: a, rules: [{ step: "When a", event: e }] } }')).toThrow(/"in" must be a list/)
    expect(bad('{ X: { start: s, rules: [{ step: "When a" }] } }')).toThrow(/needs an "event", a "state" or both/)
    expect(bad('{ X: { start: s, rules: [{ step: "When a", events: e }] } }')).toThrow(/unknown key "events"/)
    expect(bad('{ X: { start: s, rules: [{ step: "When a", event: "{b}" }] } }')).toThrow(/\{b\} in "event" is not defined/)
    expect(bad('{ X: { start: s, rules: [{ step: "When a", state: t, path: [{ event: e }] }] } }')).toThrow(/inside "path"/)
    expect(bad('{ X: { start: s, rules: [{ step: "When a", path: [] }] } }')).toThrow(/"path" must be a list/)
    expect(bad('{ X: { start: s, rules: [{ step: "When * * * a", event: e }] } }')).toThrow(/at most 2 "\*"/)
    expect(bad('{ X: { start: s, rules: [{ step: "a", event: e }] } }')).toThrow(/must start with Given, When or Then/)
  })

  it('does not take the word "same" from a step as "nothing changed"', () => {
    expect(() => join(['When someone pushes', 'Then the door is same'])).toThrow(/means that nothing changed/)
  })
})

describe('state diagrams as Mermaid', () => {
  const render = (states: string[], transitions: { from: string; to: string; events: string[] }[] = []) =>
    renderStateMermaid({ title: 't', start: states[0]!, states, transitions })

  it('gives each state its own id, and avoids words Mermaid reserves', () => {
    const ids = [...render(['a b', 'a_b', 'a-b', 'note', 'Default', '日本', '1st', '_x', '!', 'root start']).matchAll(/ as (\S+)/g)].map((m) => m[1])
    expect(ids).toEqual(['a_b_2', 'a_b_3', 's_note', 's_Default', 's', 's_1st', 'x', 's_2', 's_root_start'])
  })

  it('escapes what Mermaid would read as markup, and keeps plain text readable', () => {
    const text = render(['load_failed', 'b'], [{ from: 'load_failed', to: 'b', events: ['ask: "why"; <b> #1', 'it\'s 50% _done_ (ok), load_failed?'] }])
    expect(text).toContain(`load_failed --> b: ask#58; #34;why#34;#59; #60;b#62; #35;1<br/>it's 50#37; #95;done#95; (ok), load_failed?\n`)
  })

  it('draws a state that has no arrows', () => {
    expect(render(['a', 'lonely'])).toContain('\n    lonely\n')
  })

  it('names a state with a very long run of underscores quickly', () => {
    const start = performance.now()
    expect(render([`a${'_'.repeat(200_000)}b!`])).toContain(' as a_b\n')
    expect(performance.now() - start).toBeLessThan(1000)
  })

  it('cannot be read back, and says why', () => {
    expect(() => parseMermaid(render(['a']))).toThrow(/Line 4: a state diagram cannot be turned back into Gherkin/)
  })

  it('comes first on the page', () => {
    const source = feature(['When the lock turns'])
    const page = renderPage([{ file: 'a.feature', diagrams: toDiagrams(source, config), states: toStateDiagrams(source, config.states).map((r) => r.diagram) }])
    expect(page.indexOf('stateDiagram-v2')).toBeGreaterThan(0)
    expect(page.indexOf('stateDiagram-v2')).toBeLessThan(page.indexOf('sequenceDiagram'))
    expect(page).toContain('<title>Diagrams</title>')
  })
})
