import type { Keyword } from './model.js'

export class RuleError extends Error {}

/** Placeholder types, written `{name:type}` in a step pattern. */
const TYPES: Record<string, string> = {
  string: '"([^"]*)"',
  int: '(-?\\d+)',
  float: '(-?(?:\\d+(?:\\.\\d+)?|\\.\\d+))',
  word: '(\\S+)',
}

export const PLACEHOLDER = /\{(\w+)(?::(\w+))?\}/g

export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function namesIn(template: string): string[] {
  return [...template.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!)
}

export interface StepPattern {
  /** Used when generating Gherkin. Matching ignores the keyword. */
  keyword: Keyword
  pattern: string
  regex: RegExp
  names: string[]
  /** Placeholder name to its type. */
  types: Record<string, string>
}

/** Each `*` multiplies the time a long step can take to not match. */
const MAX_WILDCARDS = 2

/** With `wildcard`, a `*` in the step stands for any text. */
export function compileStep(step: string, options: { wildcard?: boolean } = {}): StepPattern {
  const head = /^(Given|When|Then)\s+(\S.*)$/.exec(step.trim())
  if (!head) throw new RuleError(`Rule step must start with Given, When or Then: "${step}"`)
  const pattern = head[2]!
  if (options.wildcard && pattern.split('*').length - 1 > MAX_WILDCARDS) {
    throw new RuleError(`Rule step can have at most ${MAX_WILDCARDS} "*": "${step}"`)
  }
  const literal = (text: string) => (options.wildcard ? text.split('*').map(escapeRegex).join('.*') : escapeRegex(text))

  const names: string[] = []
  const types: Record<string, string> = {}
  let source = ''
  let last = 0
  for (const m of pattern.matchAll(PLACEHOLDER)) {
    const [whole, name, type] = m
    if (!type) throw new RuleError(`Placeholder {${name}} needs a type, e.g. {${name}:string}, in "${step}"`)
    const fragment = TYPES[type]
    if (!fragment) {
      throw new RuleError(`Unknown placeholder type "${type}" in "${step}". Use one of: ${Object.keys(TYPES).join(', ')}`)
    }
    if (names.includes(name!)) throw new RuleError(`Placeholder {${name}} is used twice in "${step}"`)
    names.push(name!)
    types[name!] = type
    source += literal(pattern.slice(last, m.index)) + fragment
    last = m.index + whole.length
  }
  source += literal(pattern.slice(last))
  return { keyword: head[1] as Keyword, pattern, regex: new RegExp(`^${source}$`), names, types }
}
