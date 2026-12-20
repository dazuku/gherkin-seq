# Changelog

## Unreleased

- State diagrams: a `states:` section in the rules joins the scenarios of a
  feature into one Mermaid state diagram per subject. They are written by the
  command line, shown first on the page, and available as `toStateDiagrams`
  and `renderStateMermaid` in JavaScript.
- With state diagrams, the command line prints a report on stderr of what the
  scenarios leave open, such as states with no way out.
- The README no longer says that a conversion never loses anything. It lists
  when the wording of steps can change on the way back.

Features without a `states:` section give the same diagrams as before.

## 0.2.2

- Fixed: a diagram or rules file with a very long run of spaces could take
  seconds or minutes to read. The same input now takes milliseconds.
- A rule message with only spaces after the colon is now an error. It used to
  draw an arrow without text.

## 0.2.1

- No code changes. The first version published from GitHub, with provenance.
- The README describes how to release.

## 0.2.0

- Rules can have `after` or `before`, to draw a step that checks something
  after the fact where it happened. It survives the round trip.
- `--page` writes one HTML page with all diagrams, to browse and search.
  `--mermaid` makes it work offline. `renderPage` does the same in JavaScript.
- A folder can be given instead of files.
- `<name>.rules.yml` beside a feature is used before `rules.yml`.
- Errors about a feature, diagram or rules file name the file.
- Fixed: with `-o`, two features with the same scenario title overwrote each
  other's diagram.

In the JavaScript API, `Element` has a new kind, `origin`, and `Message` and
`Attachment` have an optional `moved`.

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
