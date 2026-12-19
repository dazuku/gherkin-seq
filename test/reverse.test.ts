import { describe, expect, it } from 'vitest'
import { parseConfig, parseMermaid, toFeature } from '../src/index.js'

const diagram = (body: string) => parseMermaid(`sequenceDiagram\n${body}`)

describe('Mermaid parser errors', () => {
  it('names the line of unsupported syntax', () => {
    expect(() => diagram('    A->>B: hi\n    loop every minute\n    end')).toThrow(/Line 3: unsupported Mermaid syntax/)
  })

  it('rejects unbalanced blocks and a missing header', () => {
    expect(() => diagram('    alt ok\n    A->>B: hi')).toThrow(/missing its "end"/)
    expect(() => diagram('    end')).toThrow(/without an open block/)
    expect(() => parseMermaid('flowchart TD\n')).toThrow(/expected "sequenceDiagram"/)
  })

  it('reads a quoted title', () => {
    expect(parseMermaid('---\ntitle: "Pay: by card"\n---\nsequenceDiagram\n').title).toBe('Pay: by card')
  })
})

describe('diagram to Gherkin', () => {
  it('uses generic steps for a hand-drawn diagram with no rules', () => {
    const d = { ...diagram('    User->>Shop: add shoes\n    Shop->>Stock: reserve\n    Stock-->>Shop: ok\n    Shop-->>User: added'), title: 'Add to cart' }
    expect(toFeature([d], undefined, { name: 'Cart' })).toBe(
      [
        'Feature: Cart',
        '',
        '  Scenario: Add to cart',
        '    When User sends "add shoes" to Shop',
        '    And Shop sends "reserve" to Stock',
        '    Then Stock replies "ok" to Shop',
        '    And Shop replies "added" to User',
        '',
      ].join('\n'),
    )
  })

  it('prefers the rule that covers the most messages', () => {
    const config = parseConfig(`
rules:
  - step: 'When the user pays'
    messages: ['User->>Shop: pay']
  - step: 'When the user pays and the bank approves'
    messages: ['User->>Shop: pay', 'Shop->>Bank: authorise']
`)
    const feature = toFeature([diagram('    User->>Shop: pay\n    Shop->>Bank: authorise')], config)
    expect(feature).toContain('When the user pays and the bank approves\n')
    expect(feature).not.toContain('sends')
  })

  it('reports messages that two different steps could describe', () => {
    const config = parseConfig(`
rules:
  - step: 'When the user pays'
    messages: ['User->>Shop: pay']
  - step: 'When the customer checks out'
    messages: ['User->>Shop: pay']
`)
    expect(() => toFeature([diagram('    User->>Shop: pay')], config)).toThrow(/could be either step/)
  })

  it('refuses a message it cannot write as a step that reads back', () => {
    expect(() => toFeature([diagram('    User->>Shop: say "hi"')])).toThrow(/No step can express/)
  })

  it('turns a free-text note into a step under the keyword in force', () => {
    const feature = toFeature([diagram('    User->>Shop: pay\n    Note over User,Shop: card is charged later')])
    expect(feature).toContain('    When User sends "pay" to Shop\n    And card is charged later\n')
  })

  it('writes one scenario per path through nested and three-way branches', () => {
    const d = diagram(
      [
        '    User->>Shop: pay',
        '    alt card',
        '        alt approved',
        '            Shop-->>User: ok',
        '        else declined',
        '            Shop-->>User: retry',
        '        end',
        '    else voucher',
        '        Shop-->>User: redeemed',
        '    else cash',
        '        Shop-->>User: pay at desk',
        '    end',
      ].join('\n'),
    )
    const names = [...toFeature([d]).matchAll(/Scenario: (.*)/g)].map((m) => m[1])
    expect(names).toEqual(['card and approved', 'card and declined', 'voucher', 'cash'])
  })

  it('puts plain scenarios before Rule blocks so they are not captured by a Rule', () => {
    const branching = { ...diagram('    alt a\n    A->>B: x\n    else b\n    A->>B: y\n    end'), title: 'Branching' }
    const plain = { ...diagram('    A->>B: z'), title: 'Plain' }
    const feature = toFeature([branching, plain])
    expect(feature.indexOf('Scenario: Plain')).toBeLessThan(feature.indexOf('Rule: Branching'))
  })
})
