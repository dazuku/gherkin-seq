# Spec by example

Each folder holds a feature file, its `rules.yml` (if any) and the Mermaid
diagrams the library should produce in `expected/`. Read in the other
direction, each of those plus the rules should produce the feature file. State
diagrams are in `expected-states/` and are not read back.

All nine examples pass in the implementation, and every expected diagram here
renders in Mermaid 12.4.

| Folder | What it pins down |
|---|---|
| `01-zero-config` | No rules: built-in generic steps and the note fallback |
| `02-rules` | A rule that expands one step into several messages; a named placeholder |
| `03-background` | `Background`, `And` and `But`; quoted string placeholders |
| `04-branches` | `mergeRules: true`: scenarios under one `Rule:` merged into an `alt` block |
| `05-outline` | `Scenario Outline`: one diagram per example row |
| `06-http-stateful` | The paper's HTTP steps, handled by the built-in `http` plugin because rules cannot express them |
| `07-arguments` | A data table and a doc string, each drawn as a note after its step |
| `08-checked-later` | `after`: requests checked at the end, drawn where they happened |
| `09-states` | `states`: scenarios joined into one state diagram, in `expected-states/` |

## Conventions the examples assume

**Diagram unit.** One diagram per compiled scenario (a Cucumber "pickle"):
Background steps are already prepended and outline rows already substituted.
The scenario name is the diagram title. Outline rows get a ` (n)` suffix.

**Rules.** A rule pairs one step pattern with one or more Mermaid message
lines. Matching ignores the keyword, as Cucumber does. The keyword written in
the rule is the one used when generating Gherkin from a diagram.

**Placeholders.** `{name:type}` in the step, `{name}` in the messages. Types
are Cucumber expression types (`string`, `int`, `word`). Names are an
extension to Cucumber expressions, needed so a value can appear in several
messages. Values are inserted without quotes.

**Built-in generic rules.** These apply when no user rule matches:

| Step | Message |
|---|---|
| `When {a} sends "{text}" to {b}` | `a->>b: text` |
| `Then {a} replies "{text}" to {b}` | `a-->>b: text` |

**Note fallback.** A step that matches nothing becomes
`Note over <first>,<last>: <keyword> <step text>`, spanning all participants.
A note whose text starts with a Gherkin keyword reads back as that step.

**Keywords.** `And` and `But` resolve to the preceding `Given`, `When` or
`Then`. When generating Gherkin, a step with the same keyword as the previous
one is written as `And`. So `But` comes back as `And` (see `03-background`).

**Participants.** Declared in `rules.yml` with an optional `label` and
`kind: actor`. They appear in declaration order, and only if the scenario
uses them. Without a declaration they appear in order of first use.

**Branches.** By default every scenario gets its own diagram, and its `Rule:`
is kept as a `%% rule:` comment so it survives the way back. Many features use
`Rule:` only as a heading, so merging is opt-in. With `mergeRules: true` in
`rules.yml`, scenarios under the same `Rule:` become one diagram titled with
the rule name. Their shared leading steps are drawn once, and the rest of
each scenario becomes an `alt` branch whose guard is the scenario name.

**Plugins.** A vocabulary that rules cannot express is written as plugin
code. In `06-http-stateful`, one message is assembled from several steps: the
mocked reply comes from a `Given`, the method and path from a later `Then`,
and the request is only sent at `When`.

A plugin is a pair of functions, one per direction, enabled with
`use: [name]` in `rules.yml`:

```ts
interface Vocabulary {
  name: string
  // Gherkin -> diagram, for one compiled scenario. Null claims nothing.
  toDiagram(scenario: Scenario): (Message | Note | Step)[] | null
  // Diagram -> Gherkin, for one path through a diagram. Null claims nothing.
  toSteps(sequence: Sequence): { items: (Step | Message | Note)[]; tags?: string[] } | null
}
```

- The first plugin that claims a scenario converts it. Any `Step` it hands
  back (or, in reverse, any `Message` or `Note`) goes on to the user rules,
  the generic rules and the note fallback.
- The library checks every `toSteps` result by converting it forward again.
  A result that does not give the same sequence is ignored, and the rules
  take over.
- A plugin that produces an unusable participant id is treated as not having
  claimed the scenario.
- `http` is built in. Any other plugin is passed in through the JavaScript
  API. A rules file can only name a plugin, never load code, so the CLI runs
  no third-party code.
- `assertRoundTrip(feature, config, { plugins })` is the test helper for
  plugin and rule authors.

The built-in `http` plugin is `src/plugins/http.ts`. It covers the paper's
steps, including bodies. Each body is a doc string, drawn as a note directly
after its message:

| Step | Its body is drawn after |
|---|---|
| `I have an HTTP "M" "/p" request with body` | the request, `Client->>Sut` |
| `service "S" was called with HTTP "M" "/p"` (doc string optional) | the call to the service, `Sut->>S` |
| `service "S" returns 200 for "M" "/p" with body` | the service's reply, `S-->>Sut` |
| `the response body should match` | the final reply, `Sut-->>Client` |

The plugin declines a scenario where one of its steps has a body it should
not have, lacks one it needs, carries a table, or where a mock and its
"was called" step disagree on method or path. The steps then become notes,
so nothing is dropped.

**Tags.** A scenario's tags are written into its diagram as a comment,
`%% tags: @sut:Gateway @smoke`, and read back from it. A diagram merged from
several scenarios keeps only the tags they all share. When writing Gherkin, a
tag every scenario has is written once on the feature.

**Doc strings and data tables.** A step's argument is drawn as its own note,
directly after whatever the step became (its messages, or its fallback note).
Lines are joined with `<br/>`:

- a doc string is fenced with `"""` lines, the first carrying the media type
  if there is one: `"""json<br/>{}<br/>"""`;
- a table keeps its rows, with cells escaped as in Gherkin:
  `| name | role |<br/>| Ada | admin |`.

Reading back, a note of either shape joins the step before it. One with no
step before it, or a second one on the same step, is an error. When writing
Gherkin, table columns are aligned.

In the rendered picture Mermaid centres note text, so a doc string's
indentation and a table's column alignment are not visible. The text itself
is intact, and the indentation is kept in the file as `#32;`.

**Text Mermaid would misread.** In message text, notes, branch guards and
participant labels, the writer escapes `;` as `#59;`, `#` as `#35;` and `<` as
`#60;`, and leading or trailing spaces as `#32;`. The reader undoes any
numeric code of that form.

**Participant ids.** An id must be a single word (letters, digits,
underscore) and must not be a word Mermaid reserves, such as `end`, `note`,
`loop` or `alt`. A rules file that uses one is rejected. A generic step that
names one, for example `When End sends "x" to Shop`, becomes a note instead.
Names that only contain a reserved word, such as `Endpoint`, are fine.

## Reading diagrams back

Implemented, and checked by round-tripping these examples in both directions.

- A plain diagram becomes a `Scenario`. A diagram with `alt` blocks becomes a
  `Rule:` with one scenario per path, named after the guards on that path
  (nested guards are joined with " and ").
- Among user rules, the one that covers the most consecutive messages wins.
  The generic rules are the fallback.
- Every generated step is checked to read back into the same messages. If no
  such step exists the conversion fails rather than write a lossy one. Two
  known cases: message text containing a double quote, and a user rule that
  shadows the generic step.
- A note that does not start with a keyword becomes a step under the keyword
  in force.
- Plain scenarios are written before `Rule:` blocks.

Diagram to Gherkin to diagram is exact for all seven examples. Gherkin to
diagram to Gherkin is exact for 01, 02, 04, 06 and 07. It is not exact for 03 and 05,
because `Background`, `But` and `Scenario Outline` are flattened (open
questions 3 and 4).

The Mermaid reader accepts only what the writer produces: a title,
participants, `->>` and `-->>` messages, `Note over` and `alt`. Other syntax
(`opt`, `loop`, `par`, activations, other arrow types) is reported as an error
with its line number.

## Open questions

1. **Steps a plugin passes on lose their position.** The `http` plugin
   places them before the exchange. That is stable, but a step written
   between `When` and `Then` comes back at the top.
2. **Scenarios with no participants.** If every step is unmapped, the notes
   have nothing to hang on. Invent a single participant named after the
   feature, or skip the diagram?
3. **Background in reverse.** When generating Gherkin, should steps shared by
   every diagram in a feature be lifted into a `Background`? This competes
   with the shared-prefix rule for `alt` branches.
4. **Outlines in reverse.** Diagrams that differ only in values could be
   folded back into a `Scenario Outline`. Probably later.
5. **Which message a body note belongs to** is only shown by its position:
   notes span all participants. Drawing a body beside its receiver instead
   would be clearer, but needs notes to carry a position in the model.
6. **Optional text and alternation** in step patterns (`item(s)`, `a/an`)
   cannot be inverted without picking a canonical form. Disallow in rules?
7. **Nested and three-way branches.** `04-branches` only covers one `alt`
   with two paths.
8. **Generated Gherkin from a hand-drawn diagram** will alternate `When` and
   `Then` many times with the generic rules. Acceptable, or collapse it?
