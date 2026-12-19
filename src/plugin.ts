import type { Scenario } from './gherkin.js'
import type { Argument, Attachment, Keyword, Message, Note } from './model.js'
import { http } from './plugins/http.js'
import { RuleError, type Config } from './rules.js'

/** A step a plugin hands on to the rules and fallbacks. */
export interface Step {
  kind: 'step'
  keyword: Keyword
  text: string
  argument?: Argument
}

/** One route through a diagram: no branches left, only messages and notes. */
export interface Sequence {
  title: string
  tags: string[]
  elements: (Message | Note | Attachment)[]
}

/**
 * A vocabulary that rules cannot express, because one message is assembled
 * from several steps or the other way round.
 *
 * Either function may return null to claim nothing. Whatever it returns but
 * does not convert (a `Step` going forward, a `Message` or `Note` going
 * back) carries on to the user rules, the generic rules and the note
 * fallback. An `Attachment` handed back joins the step before it.
 *
 * The two functions must agree: steps from `toSteps` have to produce the
 * same sequence again through `toDiagram`. The library checks this on every
 * conversion and ignores a `toSteps` result that fails.
 */
export interface Vocabulary {
  name: string
  toDiagram(scenario: Scenario): (Message | Note | Attachment | Step)[] | null
  toSteps(sequence: Sequence): { items: (Step | Message | Note | Attachment)[]; tags?: string[] } | null
}

export const BUILT_IN: Vocabulary[] = [http]

/** The plugins a rules file asks for with `use:`, in that order. */
export function resolvePlugins(config: Config, extra: Vocabulary[] = []): Vocabulary[] {
  const known = [...extra, ...BUILT_IN]
  return config.plugins.map((name) => {
    const plugin = known.find((p) => p.name === name)
    if (!plugin) {
      throw new RuleError(
        `Unknown plugin "${name}". Built in: ${BUILT_IN.map((p) => p.name).join(', ')}. ` +
          'Any other plugin has to be passed in through the JavaScript API',
      )
    }
    return plugin
  })
}
