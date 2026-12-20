import type { Alt, Argument, Diagram, Element, Participant } from './model.js'

export class MermaidError extends Error {}

// Text after `\s*` starts with `\S`, here and below. Otherwise both could match
// the same spaces, and a long run of them would take very long to reject.
const PARTICIPANT = /^(actor|participant)\s+(\w+)(?:\s+as\s+(\S.*))?$/
const NOTE = /^Note\s+over\s+\w+(?:\s*,\s*\w+)?\s*:\s*(\S.*)?$/i
const MESSAGE = /^(\w+)\s*(-->>|->>)\s*(\w+)\s*:\s*(\S.*)?$/

/** Undo the numeric entity codes the writer uses, e.g. `#59;` for `;`. */
function unescapeText(text: string): string {
  return text.replace(/#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
}

function parseRow(line: string): string[] {
  const cells: string[] = []
  let cell = ''
  for (let i = 1; i < line.length; i++) {
    const c = line[i]!
    if (c === '\\' && i + 1 < line.length) {
      const next = line[++i]!
      cell += next === 'n' ? '\n' : next
    } else if (c === '|') {
      cells.push(cell.trim())
      cell = ''
    } else {
      cell += c
    }
  }
  return cells
}

/**
 * A note holding a doc string (fenced with `"""` lines) or a table (every
 * line a `| cell |` row) is a step's argument, not a step.
 */
function parseArgument(raw: string): Argument | null {
  const lines = raw.split(/<br\s*\/?>/).map(unescapeText)
  const first = lines[0]!
  if (lines.length >= 2 && first.startsWith('"""') && lines[lines.length - 1] === '"""') {
    const mediaType = first.slice(3).trim()
    return { type: 'docString', content: lines.slice(1, -1).join('\n'), ...(mediaType ? { mediaType } : {}) }
  }
  if (lines.every((line) => /^\|.*\|$/.test(line))) return { type: 'table', rows: lines.map(parseRow) }
  return null
}

/**
 * Read the subset of Mermaid sequence syntax this library writes:
 * a title, participants, `->>` and `-->>` messages, `Note over`, and `alt`.
 * Anything else is an error rather than silently dropped.
 */
export function parseMermaid(source: string): Diagram {
  const lines = source.split(/\r?\n/)
  let i = 0
  let title = 'Untitled'

  const skipBlank = () => {
    while (i < lines.length && /^\s*(%%.*)?$/.test(lines[i]!)) i++
  }

  skipBlank()
  if (lines[i]?.trim() === '---') {
    i++
    while (i < lines.length && lines[i]!.trim() !== '---') {
      const m = /^title:\s*(\S.*)?$/.exec(lines[i]!.trim())
      const text = m?.[1] ?? ''
      if (m) title = text.startsWith('"') ? (JSON.parse(text) as string) : text
      i++
    }
    i++
    skipBlank()
  }
  if (/^stateDiagram(-v2)?$/.test(lines[i]?.trim() ?? '')) {
    throw new MermaidError(`Line ${i + 1}: a state diagram cannot be turned back into Gherkin, because it does not say which scenario each arrow came from`)
  }
  if (lines[i]?.trim() !== 'sequenceDiagram') {
    throw new MermaidError(`Line ${i + 1}: expected "sequenceDiagram"`)
  }
  i++

  const participants: Participant[] = []
  const tags: string[] = []
  let rule: string | undefined
  const root: Element[] = []
  const open: Alt[] = []
  const current = () => {
    const alt = open[open.length - 1]
    return alt ? alt.branches[alt.branches.length - 1]!.elements : root
  }
  const seen = (id: string) => {
    if (!participants.some((p) => p.id === id)) participants.push({ id, kind: 'participant' })
  }

  let moved: { moved?: number } = {}
  for (; i < lines.length; i++) {
    const line = lines[i]!.trim()
    let m: RegExpExecArray | null
    if ((m = /^%%\s*tags:\s*(\S.*)?$/.exec(line))) tags.push(...(m[1] ?? '').split(/\s+/).filter(Boolean))
    if ((m = /^%%\s*rule:\s*(\S.*)$/.exec(line))) rule = m[1]!
    if ((m = /^%%\s*moved from here:\s*(\d+)$/.exec(line))) current().push({ kind: 'origin', moved: Number(m[1]) })
    if ((m = /^%%\s*moved:\s*(\d+)$/.exec(line))) moved = { moved: Number(m[1]) }
    if (line === '' || line.startsWith('%%')) continue
    // The comment is about the one element that follows it.
    const mark = moved
    moved = {}

    if ((m = PARTICIPANT.exec(line))) {
      if (participants.some((p) => p.id === m![2])) throw new MermaidError(`Line ${i + 1}: participant "${m[2]}" is declared twice`)
      participants.push({ id: m[2]!, kind: m[1] as Participant['kind'], ...(m[3] ? { label: unescapeText(m[3].trim()) } : {}) })
    } else if ((m = NOTE.exec(line))) {
      const text = m[1] ?? ''
      const argument = parseArgument(text)
      current().push(argument ? { kind: 'attachment', argument, ...mark } : { kind: 'note', text: unescapeText(text) })
    } else if ((m = /^alt(?:\s+(\S.*))?$/.exec(line))) {
      const alt: Alt = { kind: 'alt', branches: [{ guard: unescapeText(m[1] ?? ''), elements: [] }] }
      current().push(alt)
      open.push(alt)
    } else if ((m = /^else(?:\s+(\S.*))?$/.exec(line))) {
      const alt = open[open.length - 1]
      if (!alt) throw new MermaidError(`Line ${i + 1}: "else" outside an "alt" block`)
      alt.branches.push({ guard: unescapeText(m[1] ?? ''), elements: [] })
    } else if (line === 'end') {
      if (!open.pop()) throw new MermaidError(`Line ${i + 1}: "end" without an open block`)
    } else if ((m = MESSAGE.exec(line))) {
      seen(m[1]!)
      seen(m[3]!)
      current().push({ kind: 'message', from: m[1]!, to: m[3]!, arrow: m[2] === '-->>' ? 'reply' : 'sync', text: unescapeText(m[4] ?? ''), ...mark })
    } else {
      throw new MermaidError(`Line ${i + 1}: unsupported Mermaid syntax: "${line}"`)
    }
  }
  if (open.length > 0) throw new MermaidError('An "alt" block is missing its "end"')

  return { title, tags, ...(rule ? { rule } : {}), participants, elements: root }
}
