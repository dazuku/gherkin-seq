/** The format-independent model both directions share. */

export type Keyword = 'Given' | 'When' | 'Then'

/** `sync` is a solid call arrow (`->>`), `reply` a dashed return (`-->>`). */
export type Arrow = 'sync' | 'reply'

export interface Message {
  kind: 'message'
  from: string
  to: string
  arrow: Arrow
  text: string
  /** Set when the element was drawn earlier than its step; see `Origin`. */
  moved?: number
}

/** A step no rule matched, kept verbatim so it can be read back. */
export interface Note {
  kind: 'note'
  text: string
}

/** What a step carries besides its text: a doc string or a data table. */
export type Argument =
  | { type: 'docString'; content: string; mediaType?: string }
  | { type: 'table'; rows: string[][] }

/** A step's argument, drawn as a note right after that step's elements. */
export interface Attachment {
  kind: 'attachment'
  argument: Argument
  moved?: number
}

/**
 * Where a step was written whose messages a rule's `after` or `before` drew earlier. The
 * moved elements carry the same number. It is invisible in the picture and
 * lets the step return to its place when the diagram is read back.
 */
export interface Origin {
  kind: 'origin'
  moved: number
}

export interface Alt {
  kind: 'alt'
  branches: { guard: string; elements: Element[] }[]
}

export type Element = Message | Note | Attachment | Origin | Alt

export interface Participant {
  id: string
  label?: string
  kind: 'actor' | 'participant'
}

export interface Diagram {
  title: string
  /** Gherkin tags, such as `@smoke`, carried so they survive a round trip. */
  tags: string[]
  /** The Gherkin `Rule:` the scenario is in, when it is drawn on its own. */
  rule?: string
  participants: Participant[]
  elements: Element[]
}

/**
 * Words Mermaid's sequence grammar reserves. Used as a participant id, each
 * one makes the whole diagram fail to parse (checked against Mermaid 12.4).
 * Names that merely contain one, such as "Endpoint", are fine.
 */
const RESERVED_IDS = new Set(
  'accdescr acctitle activate actor alt and autonumber box break create critical deactivate destroy else end loop note opt option over par participant rect sequencediagram title'.split(' '),
)

/** Whether a name can be written as a participant id and read back. */
export function isSafeId(id: string): boolean {
  return /^\w+$/.test(id) && !RESERVED_IDS.has(id.toLowerCase())
}
