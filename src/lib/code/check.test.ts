import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CODE_MARKER, checkCode, withHarness, type Runners } from './check'
import { outputDigest } from './grading'
import type { CodeSpec } from './types'

const spec = (harness: string | null, expectedHash = ''): CodeSpec => ({
  questionId: 'q', title: 'sed', language: 'shell', starterCode: null, harness, setupSql: null, databaseKey: null, databaseLabel: null,
  tables: [], ordered: false, inputLabels: null, section: null, timeLimitMs: 15000,
  tests: [{ position: 1, hidden: false, stdin: 'in\n', expected: 'out', expectedHash, setupSql: null, files: null, argv: null, outputFiles: null }],
})

test('without a harness the code is run as written', () => {
  assert.equal(withHarness(spec(null), 'echo hi'), 'echo hi')
})

test('a harness without the marker runs after the code', () => {
  assert.equal(withHarness(spec('main'), 'f() { :; }'), 'f() { :; }\n\nmain\n')
})

test('a harness with the marker wraps the code where the marker is', () => {
  const harness = `cat > script.sed <<'EOF'\n${CODE_MARKER}\nEOF\nsed -Ef script.sed\n`
  assert.equal(withHarness(spec(harness), 's/a/b/'), "cat > script.sed <<'EOF'\ns/a/b/\nEOF\nsed -Ef script.sed\n")
})

test('code with replacement patterns in it is put in as it is', () => {
  // String.replace would read $& and $1 in the code as its own patterns.
  assert.equal(withHarness(spec(`[${CODE_MARKER}]`), 's/(a)/$1$&/'), '[s/(a)/$1$&/]')
})

test('the shell runner gets the wrapped program, and the output is judged as for any program', async () => {
  const seen: string[] = []
  const runners = {
    shell: async (program: string) => {
      seen.push(program)
      return { ok: true, stdout: 'out\n', stderr: '' }
    },
  } as unknown as Runners
  const result = await checkCode(spec(`<${CODE_MARKER}>`, await outputDigest('out')), 'CODE', runners, 'all')
  assert.deepEqual(seen, ['<CODE>'])
  assert.equal(result.passed, 1)
})
