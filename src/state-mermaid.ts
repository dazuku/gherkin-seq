import { titleBlock } from './mermaid.js'
import type { StateDiagram } from './states.js'

const INDENT = '    '

/**
 * Words that cannot be a state's id, because they break Mermaid's state
 * grammar or its layout (checked against Mermaid 12.4). As a display name any
 * text is fine.
 */
const RESERVED = new Set('accdescr acctitle class classdef click default end href note root root_end root_start scale state statediagram style'.split(' '))

/**
 * State text goes through Mermaid's Markdown and several special forms, such
 * as `:::` and `<<fork>>`. Everything but letters, digits and harmless
 * punctuation is written as a numeric code, which Mermaid shows as itself.
 */
function escapeStateText(text: string): string {
  return text.replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])|[^\p{L}\p{M}\p{N}_ .,'()/?!+=-]/gu, (c) => `#${c.codePointAt(0)};`)
}

/** A readable, unique id per state: "waiting for payment" is `waiting_for_payment`. */
function idsFor(states: string[]): Map<string, string> {
  const ids = new Map<string, string>()
  const taken = new Set<string>()
  // States that can be their own id go first, so no other state takes it.
  const plain = (state: string) => /^[a-z](?:\w*[a-z\d])?$/i.test(state) && !RESERVED.has(state.toLowerCase())
  for (const state of [...states.filter(plain), ...states.filter((s) => !plain(s))]) {
    const words = plain(state) ? state : state.split(/[\W_]+/).filter(Boolean).join('_')
    const base = plain(words) ? words : ['s', words].filter(Boolean).join('_')
    let id = base
    for (let n = 2; taken.has(id); n++) id = `${base}_${n}`
    taken.add(id)
    ids.set(state, id)
  }
  return ids
}

export function renderStateMermaid(diagram: StateDiagram): string {
  const ids = idsFor(diagram.states)
  const out = [...titleBlock(diagram.title), 'stateDiagram-v2']
  for (const state of diagram.states) {
    if (ids.get(state) !== state) out.push(`${INDENT}state "${escapeStateText(state)}" as ${ids.get(state)}`)
    // A state without arrows has no other line that would draw it.
    else if (state !== diagram.start && !diagram.transitions.some((t) => t.from === state || t.to === state)) out.push(`${INDENT}${state}`)
  }
  out.push(`${INDENT}[*] --> ${ids.get(diagram.start)}`)
  for (const { from, to, events } of diagram.transitions) {
    out.push(`${INDENT}${ids.get(from)} --> ${ids.get(to)}: ${events.map(escapeStateText).join('<br/>')}`)
  }
  return out.join('\n') + '\n'
}
