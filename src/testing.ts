import { toDiagrams, type ConvertOptions } from './convert.js'
import { renderMermaid } from './mermaid.js'
import { parseMermaid } from './mermaid-parse.js'
import { toFeature } from './reverse.js'
import { emptyConfig, type Config } from './rules.js'

/**
 * For plugin and rule authors: check that a feature survives the trip to
 * Mermaid text and back. Throws with both versions when the diagrams differ.
 *
 * The comparison is on diagrams, not feature text, because `Background`,
 * `But` and outlines are legitimately rewritten on the way back.
 */
export function assertRoundTrip(featureSource: string, config: Config = emptyConfig(), options: ConvertOptions = {}): void {
  const first = toDiagrams(featureSource, config, options).map(renderMermaid)
  const feature = toFeature(first.map(parseMermaid), config, { name: 'Round trip', plugins: options.plugins })
  const second = toDiagrams(feature, config, options).map(renderMermaid)
  if (first.join('\n') !== second.join('\n')) {
    throw new Error(
      `Round trip changed the diagrams.\n\n--- from the feature ---\n${first.join('\n')}\n--- after going through Gherkin again ---\n${second.join('\n')}\n--- the Gherkin in between ---\n${feature}`,
    )
  }
}
