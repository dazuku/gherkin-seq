import type { Argument, Diagram, Element } from './model.js'

const INDENT = '    '

/** Used when a scenario has notes but no messages to hang them on. */
const PLACEHOLDER_PARTICIPANT = 'System'

function yamlScalar(text: string): string {
  return /^[\w(][\w ().,-]*$/.test(text) ? text : JSON.stringify(text)
}

/** The lines that give a diagram its title. */
export function titleBlock(title: string): string[] {
  return ['---', `title: ${yamlScalar(title)}`, '---']
}

/**
 * Mermaid reads `;` as a statement separator, `#` as the start of an entity
 * code and `<br/>` as a line break, and it trims text. Entity codes such as
 * `#59;` keep all of these literal.
 */
export function escapeText(text: string): string {
  const code = (c: string) => `#${c.codePointAt(0)};`
  let start = 0
  while (text[start] === ' ') start++
  let end = text.length
  while (end > start && text[end - 1] === ' ') end--
  return code(' ').repeat(start) + text.slice(start, end).replace(/[#;<]/g, code) + code(' ').repeat(text.length - end)
}

/** A table cell as Gherkin writes it, so the same text reads back. */
export function escapeCell(cell: string): string {
  return cell.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\n/g, '\\n')
}

/**
 * A doc string or table as note text, one line per source line. A doc string
 * is fenced with `"""` lines and a table keeps its `| cell |` rows, so the
 * note looks like the Gherkin it came from.
 */
function argumentText(argument: Argument): string {
  const lines =
    argument.type === 'table'
      ? argument.rows.map((row) => `| ${row.map(escapeCell).join(' | ')} |`)
      : [`"""${argument.mediaType ?? ''}`, ...(argument.content === '' ? [] : argument.content.split('\n')), '"""']
  return lines.map(escapeText).join('<br/>')
}

function renderElements(elements: Element[], span: string, depth: number, out: string[]): void {
  const pad = INDENT.repeat(depth)
  for (const el of elements) {
    if ('moved' in el) out.push(`${pad}%% ${el.kind === 'origin' ? 'moved from here' : 'moved'}: ${el.moved}`)
    if (el.kind === 'origin') continue
    if (el.kind === 'message') {
      out.push(`${pad}${el.from}${el.arrow === 'reply' ? '-->>' : '->>'}${el.to}: ${escapeText(el.text)}`)
    } else if (el.kind === 'note') {
      out.push(`${pad}Note over ${span}: ${escapeText(el.text)}`)
    } else if (el.kind === 'attachment') {
      out.push(`${pad}Note over ${span}: ${argumentText(el.argument)}`)
    } else {
      el.branches.forEach((branch, i) => {
        out.push(`${pad}${i === 0 ? 'alt' : 'else'} ${escapeText(branch.guard)}`.trimEnd())
        renderElements(branch.elements, span, depth + 1, out)
      })
      out.push(`${pad}end`)
    }
  }
}

export function renderMermaid(diagram: Diagram): string {
  const participants =
    diagram.participants.length > 0
      ? diagram.participants
      : [{ id: PLACEHOLDER_PARTICIPANT, kind: 'participant' as const }]
  const first = participants[0]!.id
  const last = participants[participants.length - 1]!.id
  const span = first === last ? first : `${first},${last}`

  const out = [...titleBlock(diagram.title), 'sequenceDiagram']
  if (diagram.tags.length > 0) out.push(`${INDENT}%% tags: ${diagram.tags.join(' ')}`)
  if (diagram.rule) out.push(`${INDENT}%% rule: ${diagram.rule}`)
  for (const p of participants) {
    out.push(`${INDENT}${p.kind} ${p.id}${p.label ? ` as ${escapeText(p.label)}` : ''}`)
  }
  renderElements(diagram.elements, span, 1, out)
  return out.join('\n') + '\n'
}

/** File systems allow 255 bytes per name; leave room for "-12.mmd". */
const MAX_NAME_BYTES = 120

function shorten(name: string): string {
  if (Buffer.byteLength(name) <= MAX_NAME_BYTES) return name
  let out = ''
  for (const char of name) {
    if (Buffer.byteLength(out + char) > MAX_NAME_BYTES) break
    out += char
  }
  return out.replace(/-$/, '')
}

/** A file name per diagram, unique even when two rules share a scenario title. */
export function fileNames(diagrams: { title: string; rule?: string }[]): string[] {
  const plain = diagrams.map((d) => slug(d.title) || 'diagram')
  const named = plain.map((name, i) =>
    plain.indexOf(name) !== plain.lastIndexOf(name) && diagrams[i]!.rule ? `${slug(diagrams[i]!.rule!)}-${name}` : name,
  )
  const taken = new Set<string>()
  return named.map((full) => {
    const name = shorten(full)
    let unique = name
    for (let n = 2; taken.has(unique); n++) unique = `${name}-${n}`
    taken.add(unique)
    return unique
  })
}

/** File name for a diagram: "Add an item (2)" becomes "add-an-item-2". */
export function slug(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')
}
