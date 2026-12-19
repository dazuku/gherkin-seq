#!/usr/bin/env node
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { toDiagrams } from './convert.js'
import { parseMermaid } from './mermaid-parse.js'
import { fileNames, renderMermaid } from './mermaid.js'
import { renderPage } from './page.js'
import { toFeature } from './reverse.js'
import { emptyConfig, parseConfig, type Config } from './rules.js'

const USAGE = `Usage:
  gherkin-seq <file.feature | folder>... [-r rules.yml] [-o <dir>]
      Gherkin to Mermaid. Prints the diagrams, or with -o writes one .mmd
      file per diagram into <dir>. A folder means every .feature file in it
      and its subfolders, except in node_modules and hidden folders.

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

function loadConfig(explicit: string | undefined, input: string): Config {
  const dir = dirname(input)
  const nearby = [input.replace(/\.(feature|mmd)$/, '.rules.yml'), join(dir, 'rules.yml'), join(dir, '..', 'rules.yml')]
  const file = explicit ?? nearby.find((candidate) => existsSync(candidate))
  if (!file) return emptyConfig()
  return named(file, () => parseConfig(readFileSync(file, 'utf8')))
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
    const feature = toFeature(diagrams, loadConfig(values.rules, diagramFiles[0]!), { name: values.name })
    if (values.out) writeFileSync(values.out, feature)
    else process.stdout.write(feature)
    return 0
  }

  const features = files.map((file) => {
    const config = loadConfig(values.rules, file)
    return { file, diagrams: named(file, () => toDiagrams(readFileSync(file, 'utf8'), config, { uri: file })) }
  })

  if (values.page) {
    const mermaid = values.mermaid ? readFileSync(values.mermaid, 'utf8') : undefined
    write(values.page, renderPage(features, { title: values.name, mermaid }))
    return 0
  }
  if (!values.out) {
    for (const { diagrams } of features) for (const diagram of diagrams) process.stdout.write(renderMermaid(diagram) + '\n')
    return 0
  }
  // Names are chosen across all features, so none overwrites another's file.
  const all = features.flatMap((f) => f.diagrams)
  const names = fileNames(all)
  for (const [i, diagram] of all.entries()) write(join(values.out, `${names[i]}.mmd`), renderMermaid(diagram))
  return 0
}

try {
  process.exitCode = main()
} catch (error) {
  process.stderr.write(`gherkin-seq: ${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
}
