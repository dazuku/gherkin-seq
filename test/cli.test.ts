import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { renderPage, toDiagrams } from '../src/index.js'

const root = join(import.meta.dirname, '..')
let dir = ''
let cli = ''

beforeAll(() => {
  dir = mkdtempSync(join(root, 'node_modules', '.cli-test-'))
  cli = join(dir, 'built', 'cli.js')
  execFileSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '-p', join(root, 'tsconfig.build.json'), '--outDir', join(dir, 'built')])
  const scenario = (title: string, step: string) => `Feature: f\n  Scenario: ${title}\n    When ${step}\n`
  mkdirSync(join(dir, 'specs', 'deep'), { recursive: true })
  mkdirSync(join(dir, 'specs', 'node_modules'))
  mkdirSync(join(dir, 'specs', '.hidden'))
  writeFileSync(join(dir, 'specs', 'a.feature'), scenario('same', 'go'))
  writeFileSync(join(dir, 'specs', 'deep', 'b.feature'), scenario('same', 'go'))
  writeFileSync(join(dir, 'specs', 'node_modules', 'c.feature'), scenario('dependency', 'go'))
  writeFileSync(join(dir, 'specs', '.hidden', 'd.feature'), scenario('hidden', 'go'))
  writeFileSync(join(dir, 'specs', 'rules.yml'), `rules: [{ step: 'When go', messages: ['A->>B: folder'] }]`)
  writeFileSync(join(dir, 'specs', 'a.rules.yml'), `rules: [{ step: 'When go', messages: ['A->>B: own'] }]`)
}, 60_000)
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const run = (...args: string[]) => spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8' })

describe('command line', () => {
  it('reads a folder, with the rules file closest to each feature', () => {
    const { stdout, status } = run('specs')
    expect(status).toBe(0)
    expect(stdout.match(/A->>B: .*/g)).toEqual(['A->>B: own', 'A->>B: folder'])
  })

  it('does not overwrite a diagram when two features share a scenario title', () => {
    expect(run('specs', '-o', 'out').status).toBe(0)
    expect(readdirSync(join(dir, 'out')).sort()).toEqual(['same-2.mmd', 'same.mmd'])
  })

  it('writes one page for all features, and can include Mermaid', () => {
    writeFileSync(join(dir, 'mermaid.js'), 'var mermaid = "</script><!--$&"')
    expect(run('specs', '--page', 'site/index.html', '-n', 'A & B').status).toBe(0)
    const page = readFileSync(join(dir, 'site/index.html'), 'utf8')
    expect(page).toContain('<title>A &amp; B</title>')
    expect(page).toContain('integrity="sha384-')
    expect(page).toContain('deep/b.feature')
    expect(run('specs', '--page', 'offline.html', '--mermaid', 'mermaid.js').status).toBe(0)
    const offline = readFileSync(join(dir, 'offline.html'), 'utf8')
    expect(offline).not.toContain('https://')
    expect(offline).toContain('<script>var mermaid = "<\\/script>\\x3c!--$&"</script>')
  })

  it('adds state diagrams, and reports what is open without touching the output', () => {
    const states = `states: { Door: { start: closed, rules: [{ step: 'When push', event: push, state: open }, { step: 'When pull', event: pull }] }, Window: { start: shut, rules: [{ step: 'When lift', event: lift }] } }`
    mkdirSync(join(dir, 'doors'))
    writeFileSync(join(dir, 'doors', 'rules.yml'), states)
    writeFileSync(join(dir, 'doors', 'a.feature'), 'Feature: f\n  Scenario: Door\n    When push\n')
    writeFileSync(join(dir, 'doors', 'b.feature'), 'Feature: f\n  Scenario: s\n    When something else\n')
    const { stdout, stderr, status } = run('doors')
    expect(status).toBe(0)
    expect(stdout.match(/^(state|sequence)Diagram.*/gm)).toEqual(['stateDiagram-v2', 'sequenceDiagram', 'sequenceDiagram'])
    expect(stderr).toMatch(/State diagram "Door" \(doors\/a\.feature\): 1 of 1 scenarios gave an arrow\n {2}No way out of these states:\n {4}- open\n/)
    expect(stderr).toMatch(/State diagram "Window" \(doors\/rules\.yml\): not drawn/)
    expect(stderr).toMatch(/Rules of "Door" that match no step:\n {4}- When pull/)
    expect(run('specs').stderr).toBe('')
    // One rules file, reached by a relative and an absolute path.
    expect(run('doors/b.feature', join(dir, 'doors', 'a.feature')).stderr.match(/Rules of "Door"/g)).toHaveLength(1)
    writeFileSync(join(dir, 'in.yml'), 'states: { Door: { start: closed, in: [Typo], rules: [{ step: "When push", event: push, state: open }] } }')
    expect(run('doors/a.feature', '-r', 'in.yml').stderr).toMatch(/"in" names "Typo", but no feature has that Rule/)
    expect(run('doors', '-o', 'doors-out').status).toBe(0)
    expect(readdirSync(join(dir, 'doors-out')).sort()).toEqual(['door-2.mmd', 'door.mmd', 's.mmd'])
    expect(run('doors-out/door.mmd').stderr).toMatch(/door\.mmd: Line 4: a state diagram cannot be turned back/)
  })

  it('says which file is wrong, and rejects options that do not go together', () => {
    writeFileSync(join(dir, 'bad.feature'), 'Feature: f\n  Scenario: s\n    When go\n')
    writeFileSync(join(dir, 'bad.rules.yml'), `rules: [{ step: 'go', messages: ['A->>B: x'] }]`)
    expect(run('bad.feature').stderr).toMatch(/bad\.rules\.yml: Rule step must start with/)
    expect(run('specs', '--page', 'x.html', '-o', 'y').stderr).toMatch(/either --page or --out/)
    expect(run('specs/node_modules/..', '--mermaid', 'mermaid.js').stderr).toMatch(/only applies to --page/)
    expect(run('built').stderr).toMatch(/No \.feature files in built/)
    expect(existsSync(join(dir, 'x.html'))).toBe(false)
  })
})

describe('the page', () => {
  it('keeps text from a feature out of the markup', () => {
    const page = renderPage([{ file: 'a.feature', diagrams: toDiagrams('Feature: f\n  Scenario: </script><img src=x onerror=alert(1)>\n    When go\n') }])
    expect(page).not.toContain('<img')
    expect(page.match(/<\/script>/g)).toHaveLength(3)
  })
})
