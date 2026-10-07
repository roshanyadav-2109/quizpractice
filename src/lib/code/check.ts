import { outputDigest, rowsDigest, sha256Hex, withOutputFiles, type SqlResultLike } from '@/lib/code/grading'
import type { RunContext, RunResult } from '@/lib/code/python-runner'
import type { CheckResult, CodeSpec, CodeTest, TestOutcome } from '@/lib/code/types'
import { rowsAsText } from '@/lib/code/sql-runner'

type ProgramRunner = (code: string, stdin: string, context: RunContext) => Promise<RunResult>

export interface Runners {
  python: ProgramRunner
  c: ProgramRunner
  shell: ProgramRunner
  java: ProgramRunner
  /** `check`: a SQL question's check query (its harness), run after the answer and graded instead of it. */
  sql: (query: string, setup: string | null, check?: string | null) => Promise<SqlResultLike>
}

/** The runner for a program question: everything but SQL is a program reading input and printing. */
const programRunner = (language: CodeSpec['language'], runners: Runners): ProgramRunner =>
  language === 'c' ? runners.c : language === 'shell' ? runners.shell : language === 'java' ? runners.java : runners.python

/**
 * "Write a function" questions: the hidden harness reads the input, calls it and prints the result, after the code.
 * A harness that contains {{code}} wraps the code instead: the code goes where the marker is. The shell questions
 * that ask for a sed or awk script use it, to write the script to a file and run it as the exam does
 * (sed -Ef script.sed, gawk -f script.awk).
 */
export const CODE_MARKER = '{{code}}'

export function withHarness(spec: CodeSpec, code: string): string {
  if (!spec.harness) return code
  if (spec.harness.includes(CODE_MARKER)) return spec.harness.replace(CODE_MARKER, () => code)
  return `${code}\n\n${spec.harness}\n`
}

async function checkOne(spec: CodeSpec, code: string, test: CodeTest, runners: Runners): Promise<TestOutcome> {
  const setup = test.setupSql ?? spec.setupSql
  const show = (value: string | null) => (test.hidden ? null : value)
  if (spec.language === 'sql') {
    const result = await runners.sql(code, setup, spec.harness)
    const passed = !result.error && (await rowsDigest(result, spec.ordered)) === test.expectedHash
    return { position: test.position, hidden: test.hidden, passed, stdin: null, expected: show(test.expected), got: show(rowsAsText(result)), stderr: result.error ?? '' }
  }
  const res = await programRunner(spec.language, runners)(withHarness(spec, code), test.stdin, {
    setupSql: spec.language === 'python-pg' ? setup : null,
    files: test.files ?? undefined,
    argv: test.argv ?? undefined,
    outputFiles: test.outputFiles ?? undefined,
  })
  // What it printed, then any files it had to write.
  const got = withOutputFiles(res.stdout, test.outputFiles, res.files)
  // The digest is of the tidied output; a test brought from the OPPE practice site may instead
  // hold a digest of the program's exact output, which is accepted too.
  const passed =
    !res.timedOut &&
    ((await outputDigest(got)) === test.expectedHash || (!test.outputFiles?.length && (await sha256Hex(res.stdout)) === test.expectedHash))
  return {
    position: test.position,
    hidden: test.hidden,
    passed,
    stdin: show(test.stdin),
    expected: show(test.expected),
    got: show(got),
    // A hidden test still says why it failed (an error or a time-out), never what it expected.
    stderr: res.stderr,
    timedOut: res.timedOut,
  }
}

/** Run: the visible tests. Submit: every test, hidden ones included. One at a time, in order. */
export async function checkCode(spec: CodeSpec, code: string, runners: Runners, scope: 'visible' | 'all'): Promise<CheckResult> {
  const tests = spec.tests.filter((t) => scope === 'all' || !t.hidden)
  const outcomes: TestOutcome[] = []
  for (const test of tests) outcomes.push(await checkOne(spec, code, test, runners))
  return { passed: outcomes.filter((o) => o.passed).length, total: outcomes.length, outcomes }
}
