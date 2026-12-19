#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { toDiagrams } from './convert.js'
import { parseMermaid } from './mermaid-parse.js'
import { fileNames, renderMermaid } from './mermaid.js'
import { toFeature } from './reverse.js'
import { emptyConfig, parseConfig, type Config } from './rules.js'

const USAGE = `Usage:
  gherkin-seq <file.feature>... [-r rules.yml] [-o <dir>]
      Gherkin to Mermaid. Prints the diagrams, or with -o writes one .mmd
      file per diagram into <dir>.

  gherkin-seq <file.mmd>... [-r rules.yml] [-n <name>] [-o <file.feature>]
      Mermaid to Gherkin. All diagrams go into one feature. Prints it, or
      with -o writes it to <file.feature>.

Options:
  -r, --rules <file>  Rules file. Default: rules.yml beside the input file,
                      or one folder up from it
  -n, --name <name>   Feature name when generating Gherkin
  -o, --out <path>    Output directory (.mmd) or file (.feature)
  -h, --help          Show this help
`

function loadConfig(explicit: string | undefined, input: string): Config {
  const nearby = [join(dirname(input), 'rules.yml'), join(dirname(input), '..', 'rules.yml')]
  const file = explicit ?? nearby.find((candidate) => existsSync(candidate))
  return file ? parseConfig(readFileSync(file, 'utf8')) : emptyConfig()
}

function main(): number {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      rules: { type: 'string', short: 'r' },
      name: { type: 'string', short: 'n' },
      out: { type: 'string', short: 'o' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  if (values.help || positionals.length === 0) {
    process.stdout.write(USAGE)
    return values.help ? 0 : 1
  }

  const diagramFiles = positionals.filter((f) => f.endsWith('.mmd'))
  if (diagramFiles.length > 0 && diagramFiles.length < positionals.length) {
    throw new Error('Give either .feature files or .mmd files, not both')
  }

  if (diagramFiles.length > 0) {
    const diagrams = diagramFiles.map((file) => parseMermaid(readFileSync(file, 'utf8')))
    const feature = toFeature(diagrams, loadConfig(values.rules, diagramFiles[0]!), { name: values.name })
    if (values.out) writeFileSync(values.out, feature)
    else process.stdout.write(feature)
    return 0
  }

  for (const file of positionals) {
    const diagrams = toDiagrams(readFileSync(file, 'utf8'), loadConfig(values.rules, file), { uri: file })
    const names = fileNames(diagrams)
    for (const [i, diagram] of diagrams.entries()) {
      const text = renderMermaid(diagram)
      if (values.out) {
        mkdirSync(values.out, { recursive: true })
        const target = join(values.out, `${names[i]}.mmd`)
        writeFileSync(target, text)
        process.stderr.write(`${target}\n`)
      } else {
        process.stdout.write(text + '\n')
      }
    }
  }
  return 0
}

try {
  process.exitCode = main()
} catch (error) {
  process.stderr.write(`gherkin-seq: ${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
}
