import { expect, it } from 'vitest'
import { compileRule } from '../src/index.js'

it('rejects a rule message or place without text', () => {
  expect(() => compileRule('When x', ['A->>B:   '])).toThrow(/Cannot read message/)
  expect(() => compileRule('When x', ['A->>B: x'], { where: 'after', near: 'A->>B:   ' })).toThrow(/Cannot read "after/)
})
