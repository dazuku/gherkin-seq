# Changelog

## 0.1.0

First release.

- Gherkin to Mermaid sequence diagrams, and back.
- Bidirectional rules in `rules.yml`, two built-in generic steps, and a note
  fallback for steps no rule matches.
- `Background`, `Scenario Outline`, `Rule:`, tags, doc strings and data
  tables. `mergeRules: true` draws a `Rule:` as `alt` branches.
- Plugins for vocabularies rules cannot express, with a built-in `http`
  plugin.
- `gherkin-seq` command line and a JavaScript API.
