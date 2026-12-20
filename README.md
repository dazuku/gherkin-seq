# gherkin-seq

Convert between Gherkin feature files and UML sequence diagrams, in both
directions, and join scenarios into state diagrams, without running any tests.

- **Gherkin to diagram:** turn `.feature` files into Mermaid sequence
  diagrams, which GitHub and GitLab render inside Markdown.
- **Diagram to Gherkin:** turn a Mermaid sequence diagram into scenarios.
- **State diagrams:** join the scenarios of a feature into one picture of the
  states a thing goes through. This goes one way, from Gherkin to diagram.
- **Round trip:** a sequence diagram it writes reads back into the same
  diagram, or fails with an error. The wording of steps can still change on
  the way: see [Limits](#limits).

Status: early. The formats may still change.

## Install

```bash
npm install --save-dev gherkin-seq
```

Requires Node.js 22 or later.

## Quick start

With no configuration, steps written as `X sends "..." to Y` and
`X replies "..." to Y` become messages, and every other step becomes a note:

```gherkin
Feature: Product search

  Scenario: Shopper finds a product
    Given the catalogue contains "trail shoes"
    When Shopper sends "search for shoes" to Shop
    Then Shop replies "results page" to Shopper
```

```bash
npx gherkin-seq search.feature
```

```mermaid
---
title: Shopper finds a product
---
sequenceDiagram
    participant Shopper
    participant Shop
    Note over Shopper,Shop: Given the catalogue contains "trail shoes"
    Shopper->>Shop: search for shoes
    Shop-->>Shopper: results page
```

And back:

```bash
npx gherkin-seq shopper-finds-a-product.mmd --name "Product search"
```

## Rules: keep your own wording

A `rules.yml` beside the feature file maps your steps to messages. One step
can expand into several messages.

```yaml
participants:
  User: { kind: actor }
  WebApp: { label: Web App }
  Auth: { label: Auth Service }

rules:
  - step: 'When the user logs in with valid credentials'
    messages:
      - 'User->>WebApp: submit credentials'
      - 'WebApp->>Auth: verify credentials'
      - 'Auth-->>WebApp: session token'

  - step: 'Then the user sees the {page:word}'
    messages:
      - 'WebApp-->>User: show {page}'
```

```gherkin
Feature: Login

  Scenario: Registered user logs in
    Given a registered user
    When the user logs in with valid credentials
    Then the user sees the dashboard
```

```mermaid
---
title: Registered user logs in
---
sequenceDiagram
    actor User
    participant WebApp as Web App
    participant Auth as Auth Service
    Note over User,Auth: Given a registered user
    User->>WebApp: submit credentials
    WebApp->>Auth: verify credentials
    Auth-->>WebApp: session token
    WebApp-->>User: show dashboard
```

Each rule works in both directions, so the same file turns that diagram back
into the feature. To make that possible:

- placeholders are named and typed, `{name:type}`, with the types `string`,
  `int`, `float` and `word`;
- every placeholder must appear on both sides of its rule;
- messages are written as `From->>To: text` (a call) or `From-->>To: text`
  (a reply), and the list must be quoted in YAML.

Rules are worth writing for features about parties talking to each other:
services, APIs, a user and an app. A feature about a calculation or a content
check has no conversation to draw, and its diagrams will be mostly notes.

A file named `rules.yml` applies to every feature beside it and one folder
down. When features use the same wording for different things, give one its own
rules: `checkout.rules.yml` is used for `checkout.feature` instead of
`rules.yml`.

A step is tried against your rules first, then the two built-in generic
steps, and otherwise becomes a note that carries its keyword and text.

### Checks made after the fact

Tests often check a request after its result. Drawn in the written order, the
request would come after its own reply. `after` or `before` draws it beside
another message instead:

```yaml
rules:
  - step: 'When the shopper pays with {card:string}'
    messages: ['Shopper->>Page: pay with {card}']
  - step: 'Then the page shows {text:string}'
    messages: ['Page-->>Shopper: {text}']
  - step: 'Then the page sent the payment API {card:string}'
    messages: ['Page->>API: charge {card}']
    after: 'Shopper->>Page: pay with {card}'
```

- The message is drawn beside the **last earlier** message that matches. If
  none does, the step is drawn where it is written.
- `{name}` is the value from the step, and `*` matches anything:
  `before: 'Page-->>Shopper: *'`.
- Steps beside the same message keep their written order.
- `%% moved` comments in the diagram, invisible in the picture, let the step
  return to its place in the Gherkin.

The library cannot know when the request really happened: the rule says so. If
something can be queued or retried, `before` its result is usually safer than
`after` its cause. [examples/08-checked-later](examples/08-checked-later) is a
complete example.

## State diagrams

Some features are not a conversation. They are about one thing, such as an
order or a chat window, that changes when something happens. Each scenario
shows one or two changes, and joined they show all of them.

A `states:` section in the rules file names the thing and says what your steps
tell about it:

```yaml
states:
  Order:
    start: waiting for payment
    rules:
      - step: 'When the shopper pays with a card the bank {answer:word}'
        path:
          - { event: shopper pays, state: checking the card }
          - { event: 'bank {answer}' }
      - step: 'When the shopper cancels'
        event: shopper cancels
      - step: 'Then the order is {state:string}'
        state: '{state}'
      - step: 'Then the order does not change'
        state: same
```

```gherkin
Feature: Order

  Scenario: Shopper pays
    When the shopper pays with a card the bank accepts
    Then the order is "paid"

  Scenario: Shopper cancels a paid order
    Given the order is "paid"
    When the shopper cancels
    Then the order is "cancelled"
```

```mermaid
---
title: Order
---
stateDiagram-v2
    state "waiting for payment" as waiting_for_payment
    state "checking the card" as checking_the_card
    [*] --> waiting_for_payment
    waiting_for_payment --> checking_the_card: shopper pays
    checking_the_card --> paid: bank accepts
    paid --> cancelled: shopper cancels
```

- `event` says that something happened. `state` says which state the thing is in
  now. An event followed by another state is an arrow.
- Several events before one state share its arrow: `wrong code (3 times), then
  wait`.
- `start` is where a scenario begins. A `Given` step with only a `state`
  changes that for its scenario and draws nothing.
- `path` lists several changes hidden in one step.
- `state: same` says that nothing changed: the event was refused.
- A step takes the same placeholders as other rules, and up to two `*`, each
  for any text.
- `in: [Rule name]` reads only the scenarios of those `Rule:` blocks.
- A step without a rule is ignored. Most steps check something else.

If the state changes and no rule says why, the conversion fails and names the
scenario and the step. It does not guess, because a guess draws a wrong arrow.

The command line also prints a report on stderr: states with no way out, events
that changed nothing, events whose result no step mentions, steps without a rule
between an event and its result, and rules that match no step. A state with no way out may be an end, or a test nobody wrote.

[examples/09-states](examples/09-states) is a complete example.

## How Gherkin maps to a sequence diagram

| Gherkin | Diagram |
|---|---|
| `Scenario` | One diagram, titled with the scenario name |
| `Background` | Its steps start every diagram in the feature |
| `Scenario Outline` | One diagram per example row |
| `Rule:` | One diagram per scenario, with the rule kept as a `%% rule:` comment |
| `Rule:`, with `mergeRules: true` in `rules.yml` | One diagram: the shared start, then an `alt` branch per scenario |
| Doc string or data table | A note directly after its step |
| Tags | A `%% tags:` comment in the diagram |

## Command line

```
gherkin-seq <file.feature | folder>... [-r rules.yml] [-o <dir>]
gherkin-seq <file.feature | folder>... [-r rules.yml] --page <file.html>
gherkin-seq <file.mmd>...              [-r rules.yml] [-n <name>] [-o <file.feature>]
```

The direction follows the file extension. Without `-o` the result is printed.
A folder means every `.feature` file in it and its subfolders, except in
`node_modules` and hidden folders. Without `-r`, each input uses the first of
these that exists: `<name>.rules.yml` beside it, `rules.yml` beside it,
`rules.yml` one folder up.

### One page with every diagram

```bash
npx gherkin-seq features --page diagrams.html --name "Shop tests"
```

The page lists the features, searches scenarios and can show only the diagrams
that have arrows. State diagrams come first in their feature. It loads Mermaid from a CDN (jsDelivr) when opened; the
scenarios themselves stay in the file. To make a page that works offline, put
Mermaid inside it:

```bash
npm install --save-dev mermaid
npx gherkin-seq features --page diagrams.html --mermaid node_modules/mermaid/dist/mermaid.min.js
```

## Plan a feature with Claude Code

This repository is also a [Claude Code](https://claude.com/claude-code) plugin
with one skill, `plan-with-diagrams`. When you plan a feature, Claude writes it
as scenarios, shows you every diagram drawn from them, and starts building only
after you approve.

```
/plugin marketplace add dazuku/gherkin-seq
/plugin install gherkin-seq@gherkin-seq
```

It starts on its own when you ask Claude to plan or build a feature. You can also
call it with `/gherkin-seq:plan-with-diagrams`.

## JavaScript API

```js
import { readFileSync } from 'node:fs'
import { parseConfig, parseMermaid, renderMermaid, renderStateMermaid, toDiagrams, toFeature, toStateDiagrams } from 'gherkin-seq'

const config = parseConfig(readFileSync('rules.yml', 'utf8'))

// Gherkin to Mermaid
const diagrams = toDiagrams(readFileSync('login.feature', 'utf8'), config)
const mermaid = diagrams.map(renderMermaid)

// Mermaid to Gherkin
const feature = toFeature(mermaid.map(parseMermaid), config, { name: 'Login' })

// State diagrams, each with its report
for (const { diagram, report } of toStateDiagrams(readFileSync('order.feature', 'utf8'), config.states)) {
  console.log(renderStateMermaid(diagram), report.noWayOut)
}
```

## Plugins

Some vocabularies cannot be written as rules, because one message is
assembled from several steps. Those are handled by a plugin: a pair of
functions, one per direction.

`http` is built in. It implements the step vocabulary from Vainoris and
Čeponienė, *Automated Test Generation for Microservices from UML Sequence
Diagrams* (IVUS 2026), for HTTP calls around one service under test. Enable
it in `rules.yml` and name the service with a tag:

```yaml
use: [http]
participants:
  Client: { kind: actor }
```

```gherkin
@sut:Gateway
Feature: Create license

  Scenario: feature flag enabled
    Given I have an HTTP "POST" "/license" request
    And service "FeatureFlags" returns response with status code 200
    When I send the request
    Then the response status code should be 200
    And service "FeatureFlags" was called with HTTP "POST" "/feature-flags"
```

```mermaid
---
title: feature flag enabled
---
sequenceDiagram
    %% tags: @sut:Gateway
    actor Client
    participant Gateway
    participant FeatureFlags
    Client->>Gateway: POST /license
    Gateway->>FeatureFlags: POST /feature-flags
    FeatureFlags-->>Gateway: 200
    Gateway-->>Client: 200
```

Request and response bodies are supported as doc strings. This library only
converts; it does not ship step definitions that execute these scenarios.

Your own plugin is passed in through the API. A rules file can name a plugin
but never loads code, so the command line only runs the built-in ones.

```js
import { assertRoundTrip, toDiagrams } from 'gherkin-seq'

const diagrams = toDiagrams(source, config, { plugins: [myVocabulary] })
assertRoundTrip(source, config, { plugins: [myVocabulary] }) // for your tests
```

See the `Vocabulary` type and [examples/README.md](examples/README.md) for
the contract.

## Limits

- **Steps are drawn in the order they are written** unless their rule has
  `after` or `before`. These look only at earlier messages, and always take the
  last match.
- **Mermaid subset.** The reader accepts a title, `participant` and `actor`,
  `->>` and `-->>` messages, `Note over` and `alt`/`else`. Anything else,
  such as `opt`, `loop`, `par` or activations, is reported as an error with
  its line number.
- **Normalised on the way back.** `Background` steps are repeated in each
  scenario, `But` becomes `And`, and an outline becomes one scenario per row.
- **Wording can change on the way back.** A step gets the keyword its rule is
  written with. Two steps become one if another rule covers the messages of
  both. If two rules draw the same message, the diagram is written, and reading
  it back fails. `assertRoundTrip` checks that the diagrams survive, not the
  wording.
- **State diagrams go one way.** They do not say which scenario an arrow came
  from, so they cannot become scenarios again. Scenarios are joined per feature
  file, not across files.
- **Participant ids** are single words and cannot be a word Mermaid reserves,
  such as `end` or `note`. Use `label` for a display name.
- **Message text with a double quote** cannot be expressed by the generic
  steps. Write a rule for it.
- **Diagram layout.** Mermaid centres note text, so the indentation of a doc
  string is kept in the file but not visible in the picture.
- Output is checked against Mermaid 12.4.

## Spec by example

[examples/](examples/) holds feature files, rules and the exact diagrams they
must produce. The test suite runs every one in both directions.
[examples/README.md](examples/README.md) lists the conventions and the open
design questions.

## Development

```bash
npm install
npm test
npm run build
```

To release, set the version in `package.json` and `CHANGELOG.md`, merge, and
publish a GitHub release tagged `v<version>`. The Publish workflow then tests
the package and publishes it to npm.

## Licence

MIT
