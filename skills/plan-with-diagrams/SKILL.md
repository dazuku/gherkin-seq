---
name: plan-with-diagrams
description: Plan a feature as Gherkin scenarios, show the user every sequence and state diagram drawn from them, and write code only after the user approves. Use when the user asks to plan, design, spec or build a new feature, or to change how one behaves, and it has several steps, parts talking to each other, or something that changes state. Not for small fixes, refactors, styling or questions.
---

# Plan with diagrams

Agree on what a feature does by looking at pictures of it, before any code
exists. The scenarios are the plan, and
[gherkin-seq](https://github.com/dazuku/gherkin-seq) draws them.

**Write no feature code, migration or test until the user has approved the
diagrams.** Reading the project is fine. Asking for a feature is not approval
of its diagrams, and neither is silence or an answer to another question.

## 1. Understand

Read the code the feature touches, and any `.feature` files and `rules.yml` the
project has. Use its words for its parts. Ask the user only what the project
can't answer and would change a scenario. Note smaller assumptions for step 4.

## 2. Write the scenarios

Work in a new temporary folder outside the project, so a rejected plan leaves
nothing behind. Write `<feature>.feature`:

- One scenario per behaviour: the normal path, then each way it can fail, be
  refused, be repeated or be left halfway.
- Name who acts in each step. Say what happens, not how it is coded.
- Use the same wording for the same thing, so one rule covers it.

Write `<feature>.rules.yml` beside it. `messages` draw sequence diagrams.
`states` join all the scenarios into one state diagram; add it when one thing
moves through states, such as an order, a form or a game.

```gherkin
Feature: Password reset

  Scenario: Visitor resets a forgotten password
    When the visitor asks for a reset link for "ana@example.com"
    Then the mail service sends a link to "ana@example.com"
    And the reset is "waiting"
    When the visitor opens the link and picks a new password
    Then the reset is "done"

  Scenario: A link is too old
    Given the reset is "waiting"
    When an hour passes
    Then the reset is "expired"
```

```yaml
participants:
  Visitor: { kind: actor }
  App: {}
  Mail: { label: Mail service }

rules:
  - step: 'When the visitor asks for a reset link for {email:string}'
    messages: ['Visitor->>App: reset link for {email}']
  - step: 'Then the mail service sends a link to {email:string}'
    messages:
      - 'App->>Mail: send a link to {email}'
      - 'Mail-->>Visitor: email with the link'
  - step: 'When the visitor opens the link and picks a new password'
    messages: ['Visitor->>App: new password']

states:
  Password reset:
    start: none
    rules:
      - { step: 'When the visitor asks for a reset link for {email:string}', event: ask for a link }
      - { step: 'When the visitor opens the link and picks a new password', event: pick a new password }
      - { step: 'When an hour passes', event: an hour passes }
      - { step: 'Then the reset is {state:string}', state: '{state}' }
```

- `->>` is a call and `-->>` is a reply.
- Placeholders are `{name:string}` (quoted text), `{name:int}`, `{name:float}`
  or `{name:word}`. In `messages`, each must appear on both sides.
- `And` and `But` count as the keyword before them.
- A step without a rule is drawn as a note. That is right for a check or a wait.
- `state: same` means the event was refused. `path` lists several changes in
  one step. `after` and `before` move a request that is checked late.

The project's README and `examples/` cover the rest.

## 3. Draw and check

```bash
npx -y gherkin-seq@^0.3.0 <feature>.feature -o diagrams
npx -y gherkin-seq@^0.3.0 <feature>.feature --page diagrams.html --name "<Feature>"
```

The report on stderr lists what the scenarios leave open. Go through it before
the user sees anything:

- **No way out of a state:** is it an ending, or a missing scenario?
- **An event that led nowhere, or a skipped step:** a missing rule.
- **An error naming a step:** add the event that caused the change. Never invent
  one to make the error go away.

Read each `.mmd` file against its scenario. Change the scenarios or the rules,
never the diagram: the picture must come from the text.

If the tool can't run, show the scenarios, say why there are no diagrams, and
ask for approval of those. Don't draw diagrams by hand and present them as
generated.

## 4. Show everything and ask

Show the user, in this order:

1. The state diagram, if there is one, then the sequence diagrams. Show **all**
   of them. Give the page `diagrams.html` in the way this app shows files, and
   put the Mermaid in the message too if the app draws it.
2. Scenarios whose diagram is only notes, as text.
3. Your assumptions, and what the report leaves open, as short questions.
4. What you will build and which files it touches, in a few lines.

End by asking whether to build this or change something. Then **stop and wait**.

If the user wants a change, edit the scenarios, draw again, show the diagrams
that changed, and ask again. If they approve only a part, build only that part.

## 5. Build what was approved

1. Put the `.feature` and `.rules.yml` files where the project keeps its
   features, or in `docs/features/` if it has none. Don't add a Gherkin runner
   or a dependency the user hasn't agreed to.
2. Turn each scenario into a test, with the scenario's name as its title, in the
   project's own test runner. See it fail, then write the code.
3. If the work shows that a scenario is wrong or missing, stop. Change it, draw
   it, and ask again before building that part.
4. At the end, draw the diagrams once more from the files in the project. Tell
   the user which scenarios pass, and anything that differs from the approved
   diagrams.
