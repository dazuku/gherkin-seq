#!/usr/bin/env node
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { toDiagrams } from './convert.js'
import { parseFeature } from './gherkin.js'
import { parseMermaid } from './mermaid-parse.js'
import { fileNames, renderMermaid } from './mermaid.js'
import { renderPage } from './page.js'
import { toFeature } from './reverse.js'
import { emptyConfig, parseConfig, type Config } from './rules.js'
import { renderStateMermaid } from './state-mermaid.js'
import { toStateDiagrams, type StateReport } from './states.js'

const USAGE = `Usage:
  gherkin-seq <file.feature | folder>... [-r rules.yml] [-o <dir>]
      Gherkin to Mermaid. Prints the diagrams, or with -o writes one .mmd
      file per diagram into <dir>. A folder means every .feature file in it
      and its subfolders, except in node_modules and hidden folders.
      A "states:" section in the rules adds state diagrams, and a report
      on stderr of what the scenarios leave open.

  gherkin-seq <file.feature | folder>... --page <file.html>
      Write one HTML page with all the diagrams, to browse and search.

  gherkin-seq <file.mmd>... [-r rules.yml] [-n <name>] [-o <file.feature>]
      Mermaid to Gherkin. All diagrams go into one feature. Prints it, or
      with -o writes it to <file.feature>.

Options:
  -r, --rules <file>    Rules file for all inputs. Default, for each input:
                        <name>.rules.yml beside it, then rules.yml beside it,
                        then rules.yml one folder up
  -o, --out <path>      Output directory (.mmd) or file (.feature)
  -p, --page <file>     Output HTML page
      --mermaid <file>  Put this copy of mermaid.min.js in the page, so it
                        works offline. Default: load it from a CDN
  -n, --name <name>     Feature name when generating Gherkin, or page title
  -h, --help            Show this help
`

function loadConfig(explicit: string | undefined, input: string): { config: Config; file?: string } {
  const dir = dirname(input)
  const nearby = [input.replace(/\.(feature|mmd)$/, '.rules.yml'), join(dir, 'rules.yml'), join(dir, '..', 'rules.yml')]
  const file = explicit ?? nearby.find((candidate) => existsSync(candidate))
  if (!file) return { config: emptyConfig() }
  return { file, config: named(file, () => parseConfig(readFileSync(file, 'utf8'))) }
}

/** With many files as input, an error has to say which one it is about. */
function named<T>(file: string, run: () => T): T {
  try {
    return run()
  } catch (error) {
    if (error instanceof Error && !error.message.includes(file)) error.message = `${file}: ${error.message}`
    throw error
  }
}

function featuresIn(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((entry) => {
      const path = join(folder, entry.name)
      if (entry.isDirectory()) return entry.name === 'node_modules' || entry.name.startsWith('.') ? [] : featuresIn(path)
      return entry.name.endsWith('.feature') ? [path] : []
    })
}

function expand(inputs: string[]): string[] {
  const files = inputs.flatMap((input) => {
    if (!statSync(input, { throwIfNoEntry: false })?.isDirectory()) return [input]
    const found = featuresIn(input)
    if (found.length === 0) throw new Error(`No .feature files in ${input}`)
    return found
  })
  return [...new Set(files)]
}

function write(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)
  process.stderr.write(`${file}\n`)
}

interface Converted {
  file: string
  rules?: string
  config: Config
  /** The names of the feature's `Rule:` blocks. */
  blocks: string[]
  results: { diagram: { title: string }; report: StateReport }[]
}

/** What the scenarios leave open, as text. Empty without state diagrams. */
function stateReport(features: Converted[]): string {
  const out: string[] = []
  const list = (heading: string, items: string[]) => {
    if (items.length > 0) out.push(`  ${heading}:`, ...items.map((item) => `    - ${item}`))
  }

  // A rules file can serve many features, so a rule is unused only if no
  // feature that reads the file has a step for it.
  const subjects = new Map<string, { title: string; rules: string; missing: string[]; reports: StateReport[] }>()
  for (const { file, rules = '', config, blocks, results } of features) {
    for (const { name, in: within = [] } of config.states ?? []) {
      const key = JSON.stringify([resolve(rules), name])
      const entry = subjects.get(key) ?? { title: name, rules, missing: within, reports: [] }
      entry.missing = entry.missing.filter((block) => !blocks.includes(block))
      subjects.set(key, entry)
      const report = results.find((r) => r.diagram.title === name)?.report
      if (!report) continue
      entry.reports.push(report)

      out.push(`State diagram "${name}" (${file}): ${report.withArrows} of ${report.scenarios} scenarios gave an arrow`)
      list('No way out of these states', report.noWayOut)
      list('No scenario shows how to get to these states', report.noWayIn)
      list('Nothing changed', report.refused.map((r) => `${r.state}: ${r.event} (${r.scenario})`))
      list('No step says what state this led to', report.unfinished.map((u) => `${u.event} (${u.scenario})`))
      list('Steps without a rule between an event and the new state', report.skipped.map((s) => `${s.step} (${s.scenario})`))
      list('Other scenarios without an arrow', report.withoutArrows)
      list('Drawn from the start state, though a Given step has no rule', report.assumedStart)
    }
  }
  for (const { title, rules, missing, reports } of subjects.values()) {
    for (const block of missing) out.push(`State diagram "${title}" (${rules}): "in" names "${block}", but no feature has that Rule`)
    if (reports.length === 0) out.push(`State diagram "${title}" (${rules}): not drawn, because no step it reads matches its rules`)
    else list(`Rules of "${title}" that match no step`, reports[0]!.unusedRules.filter((rule) => reports.every((r) => r.unusedRules.includes(rule))))
  }
  return out.map((line) => `${line}\n`).join('')
}

function main(): number {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      rules: { type: 'string', short: 'r' },
      name: { type: 'string', short: 'n' },
      out: { type: 'string', short: 'o' },
      page: { type: 'string', short: 'p' },
      mermaid: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  if (values.help || positionals.length === 0) {
    process.stdout.write(USAGE)
    return values.help ? 0 : 1
  }
  if (values.page && values.out) throw new Error('Give either --page or --out, not both')
  if (values.mermaid && !values.page) throw new Error('--mermaid only applies to --page')

  const files = expand(positionals)
  const diagramFiles = files.filter((f) => f.endsWith('.mmd'))
  if (diagramFiles.length > 0 && diagramFiles.length < files.length) {
    throw new Error('Give either .feature files or .mmd files, not both')
  }

  if (diagramFiles.length > 0) {
    if (values.page) throw new Error('--page needs .feature files')
    const diagrams = diagramFiles.map((file) => named(file, () => parseMermaid(readFileSync(file, 'utf8'))))
    const feature = toFeature(diagrams, loadConfig(values.rules, diagramFiles[0]!).config, { name: values.name })
    if (values.out) writeFileSync(values.out, feature)
    else process.stdout.write(feature)
    return 0
  }

  const features = files.map((file) => {
    const { config, file: rules } = loadConfig(values.rules, file)
    return named(file, () => {
      const source = readFileSync(file, 'utf8')
      const results = toStateDiagrams(source, config.states, { uri: file })
      const blocks = config.states ? parseFeature(source, file).flatMap((s) => s.rule ?? []) : []
      return { file, rules, config, blocks, results, states: results.map((r) => r.diagram), diagrams: toDiagrams(source, config, { uri: file }) }
    })
  })
  process.stderr.write(stateReport(features))

  if (values.page) {
    const mermaid = values.mermaid ? readFileSync(values.mermaid, 'utf8') : undefined
    write(values.page, renderPage(features, { title: values.name, mermaid }))
    return 0
  }
  if (!values.out) {
    for (const { states, diagrams } of features) {
      for (const text of [...states.map(renderStateMermaid), ...diagrams.map(renderMermaid)]) process.stdout.write(text + '\n')
    }
    return 0
  }
  // Names are chosen across all features, so none overwrites another's file.
  const all = features.flatMap((f) => [
    ...f.states.map((d) => ({ title: d.title, text: renderStateMermaid(d) })),
    ...f.diagrams.map((d) => ({ title: d.title, ...(d.rule ? { rule: d.rule } : {}), text: renderMermaid(d) })),
  ])
  const names = fileNames(all)
  for (const [i, { text }] of all.entries()) write(join(values.out, `${names[i]}.mmd`), text)
  return 0
}

try {
  process.exitCode = main()
} catch (error) {
  process.stderr.write(`gherkin-seq: ${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
}
