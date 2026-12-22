'use client'

import { GuidedHelp, useHasGuide } from '@/components/question/GuidedHelp'
import { DetailedSolution } from '@/components/question/DetailedSolution'
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { CodeEditor } from '@/components/code/CodeEditor'
import { SchemaDiagram } from '@/components/code/SchemaDiagram'
import { CaretDown, Play } from '@/components/ui/icons'
import { buttonClass } from '@/components/ui/primitives'
import { checkCode } from '@/lib/code/check'
import { useCRunner } from '@/lib/code/c-runner'
import { useJavaRunner } from '@/lib/code/java-runner'
import { usePythonRunner } from '@/lib/code/python-runner'
import { useShellRunner } from '@/lib/code/shell-runner'
import { useSqlRunner } from '@/lib/code/sql-runner'
import type { CheckResult, CodeSpec, CodeTest, TestOutcome } from '@/lib/code/types'

const LANGUAGE_LABEL: Record<CodeSpec['language'], string> = {
  python: 'Python 3',
  sql: 'SQL',
  'python-pg': 'Python 3 with PostgreSQL',
  c: 'C',
  shell: 'Bash',
  java: 'Java',
}

/** The editor's highlighting for each language. */
const editorLanguage = (language: CodeSpec['language']) =>
  language === 'sql' ? 'sql' : language === 'c' || language === 'java' ? 'c-like' : language === 'shell' ? 'shell' : 'python'

/**
 * An OPPE coding question, laid out like the OPPE screen: the question on the left with its test
 * cases on a second tab, the editor on the right. Code runs in the browser (Pyodide, PGlite,
 * Clang, just-bash), except Java, which runs on our server.
 * "Run sample tests" checks the public tests; "Submit" checks the private ones too, which report
 * only pass or fail.
 */
export function CodeQuestion({
  header,
  body,
  spec,
  code,
  disabled,
  onChange,
  onSubmitted,
  solution,
  helpFor,
  onNeedSignIn,
}: {
  /** The question's number, marks and instructions link, as for every question. */
  header: ReactNode
  /** The question text. */
  body: ReactNode
  spec: CodeSpec
  code: string | null
  disabled: boolean
  onChange: (code: string) => void
  onSubmitted: (result: { passed: number; total: number }) => void
  /** Learning mode: the question's solution, on its own tab beside the test cases. */
  solution?: ReactNode
  /** Learning mode, signed in: the question's id, for its step-by-step help, which gets a tab when the question has any. */
  helpFor?: string
  /** Signed out: Run and Submit open the sign-in card instead of running anything. */
  onNeedSignIn?: () => void
}) {
  const value = code ?? spec.starterCode ?? ''
  const sqlLike = spec.language === 'sql'
  const python = usePythonRunner(spec.timeLimitMs)
  const c = useCRunner(spec.timeLimitMs)
  const shell = useShellRunner(spec.timeLimitMs)
  const java = useJavaRunner(spec.timeLimitMs)
  const sql = useSqlRunner()
  const [tab, setTab] = useState<'question' | 'tests' | 'help' | 'solution'>('question')
  const hasHelp = useHasGuide(helpFor ?? null)
  const [busy, setBusy] = useState<'run' | 'submit' | null>(null)
  const [result, setResult] = useState<{ scope: 'visible' | 'all'; check: CheckResult } | null>(null)
  // On a touch screen the text is at least 16 px: below that, iPhone Safari zooms the whole page in when the box is tapped,
  // and the caret and the keyboard end up off the screen.
  // Known only in the browser (the server's page says false, and the browser corrects it after its first draw).
  const touch = useSyncExternalStore(
    () => () => undefined,
    () => window.matchMedia('(pointer: coarse)').matches,
    () => false,
  )
  const [chosenSize, setFontSize] = useState(14)
  const fontSize = touch ? Math.max(16, chosenSize) : chosenSize
  // On phones the editor is a sheet pulled up from the bottom, as on the OPPE site, so the
  // question keeps the whole screen; closed until tapped.
  const [sheetOpen, setSheetOpen] = useState(false)

  // Start the runtime while the question is being read. (Each question mounts its own panel.)
  useEffect(() => {
    if (sqlLike) sql.warm([...new Set(spec.tests.map((t) => t.setupSql ?? spec.setupSql ?? ''))])
    else if (spec.language === 'c') c.load()
    else if (spec.language === 'shell') shell.load()
    else if (spec.language !== 'java') python.load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec.questionId])

  const runners = useMemo(
    () => ({ python: python.run, c: c.run, shell: shell.run, java: java.run, sql: sql.run }),
    [python.run, c.run, shell.run, java.run, sql.run],
  )

  const check = useCallback(
    async (scope: 'visible' | 'all') => {
      setBusy(scope === 'all' ? 'submit' : 'run')
      // On a phone, lower the sheet so the results on the Test cases tab are in view.
      setSheetOpen(false)
      setTab('tests')
      try {
        const outcome = await checkCode(spec, value, runners, scope)
        setResult({ scope, check: outcome })
        if (scope === 'all') onSubmitted({ passed: outcome.passed, total: outcome.total })
      } finally {
        setBusy(null)
      }
    },
    [spec, value, runners, onSubmitted],
  )

  const outcomeOf = (t: CodeTest) => result?.check.outcomes.find((o) => o.position === t.position) ?? null
  const submitted = result?.scope === 'all' ? result.check : null

  return (
    <div className="flex flex-col lg:h-full lg:flex-row">
      {/* The question and its tests. */}
      <section className="min-w-0 pb-16 lg:h-full lg:w-1/2 lg:overflow-y-auto lg:pb-0">
        <div className="px-4 py-5 sm:px-6">
          {header}
          <div role="tablist" className="-mx-4 mt-4 flex gap-6 border-b border-rule px-4 sm:-mx-6 sm:px-6">
            <Tab active={tab === 'question'} onClick={() => setTab('question')}>
              Question
            </Tab>
            <Tab active={tab === 'tests'} onClick={() => setTab('tests')}>
              Test cases
            </Tab>
            {hasHelp ? (
              <Tab active={tab === 'help'} onClick={() => setTab('help')}>
                Help
              </Tab>
            ) : null}
            {solution ? (
              <Tab active={tab === 'solution'} onClick={() => setTab('solution')}>
                Solution
              </Tab>
            ) : null}
          </div>
          {tab === 'question' ? (
            // Coding questions are long and full of examples: roomier paragraphs, and code that
            // wraps in the narrow column instead of scrolling sideways.
            <div className="paper mt-5 text-ink [&_p]:mb-3 [&_pre]:mb-4 [&_pre]:rounded-[3px] [&_pre]:border-0 [&_pre]:px-3.5 [&_pre]:py-3 [&_pre]:text-[0.8125rem] [&_pre]:leading-relaxed [&_pre]:whitespace-pre-wrap">
              {body}
              {spec.tables.length ? <SchemaDiagram tables={spec.tables} label={spec.databaseLabel} /> : null}
            </div>
          ) : tab === 'help' && hasHelp && helpFor ? (
            <div className="mt-5"><GuidedHelp questionId={helpFor} /></div>
          ) : tab === 'solution' && solution ? (
            <div className="mt-5">
              {solution}
              {helpFor ? <DetailedSolution questionId={helpFor} /> : null}
            </div>
          ) : (
            <Tests spec={spec} result={result} outcomeOf={outcomeOf} busy={busy === 'run' || busy === 'submit'} />
          )}
        </div>
      </section>

      {/* The editor: beside the question from a laptop up; on a phone, a sheet pinned to the bottom. */}
      <section
        className={`fixed inset-x-2 bottom-0 z-40 flex min-w-0 flex-col overflow-hidden rounded-t-[6px] border border-rule bg-surface shadow-[0_-4px_16px_rgba(0,0,0,0.08)] transition-[height] duration-200 ${
          sheetOpen ? 'h-[82dvh]' : 'h-[52px]'
        } lg:static lg:inset-auto lg:z-auto lg:h-full lg:w-1/2 lg:overflow-visible lg:rounded-none lg:border-0 lg:shadow-none`}
      >
        <button
          type="button"
          onClick={() => setSheetOpen((open) => !open)}
          aria-expanded={sheetOpen}
          className="flex h-[52px] w-full shrink-0 items-center justify-between bg-accent px-4 text-accent-ink lg:hidden"
        >
          <span className="text-ui font-medium">Code Editor</span>
          <CaretDown size={18} aria-hidden="true" className={`transition-transform duration-200 ${sheetOpen ? '' : 'rotate-180'}`} />
        </button>
        <div className={`min-h-0 flex-1 flex-col ${sheetOpen ? 'flex' : 'hidden'} lg:flex`}>
        <div className="flex items-center gap-3 border-b border-rule px-4 py-2.5">
          <span className="text-meta font-medium text-ink">{LANGUAGE_LABEL[spec.language]}</span>
          <div className="ml-auto flex items-center gap-3">
            <div className="flex items-center rounded-control border border-rule" aria-label="Editor text size">
              <button type="button" onClick={() => setFontSize((s) => Math.max(touch ? 16 : 11, Math.max(touch ? 16 : 11, s) - 1))} className="h-8 w-8 text-ink-muted hover:text-ink" aria-label="Smaller text">
                −
              </button>
              <span className="w-6 text-center text-micro tabular-nums text-ink">{fontSize}</span>
              <button type="button" onClick={() => setFontSize((s) => Math.min(22, Math.max(touch ? 16 : 11, s) + 1))} className="h-8 w-8 text-ink-muted hover:text-ink" aria-label="Larger text">
                +
              </button>
            </div>
            <button
              type="button"
              disabled={disabled || value === (spec.starterCode ?? '')}
              onClick={() => onChange(spec.starterCode ?? '')}
              className="text-meta text-ink-muted hover:text-ink disabled:opacity-40"
            >
              Reset
            </button>
            <Status submitted={submitted} />
          </div>
        </div>

        <div className="min-h-0 flex-1">
          <CodeEditor
            value={value}
            onChange={(next) => !disabled && onChange(next)}
            readOnly={disabled}
            language={editorLanguage(spec.language)}
            ariaLabel={sqlLike ? 'Your query' : 'Your code'}
            fill
            lineNumbers
            fontSize={fontSize}
            className="h-full !rounded-none"
          />
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-rule px-4 py-3">
          <button type="button" disabled={disabled || busy !== null} onClick={() => (onNeedSignIn ? onNeedSignIn() : check('visible'))} className={buttonClass('outline', 'md')}>
            <Play size={16} aria-hidden="true" />
            {busy === 'run' ? 'Running…' : 'Run sample tests'}
          </button>
          <button type="button" disabled={disabled || busy !== null} onClick={() => (onNeedSignIn ? onNeedSignIn() : check('all'))} className={buttonClass('primary', 'md')}>
            {busy === 'submit' ? 'Checking…' : 'Submit'}
          </button>
        </div>
        </div>
      </section>
    </div>
  )
}

function Tab({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`-mb-px border-b-2 pb-2.5 text-ui transition-colors ${active ? 'border-accent font-medium text-accent' : 'border-transparent text-ink-muted hover:text-ink'}`}
    >
      {children}
    </button>
  )
}

function Status({ submitted }: { submitted: CheckResult | null }) {
  if (!submitted) return <span className="text-micro text-ink-faint">Not submitted</span>
  const all = submitted.passed === submitted.total
  return (
    <span className={`text-micro font-medium tabular-nums ${all ? 'text-correct' : 'text-marked'}`}>
      {submitted.passed}/{submitted.total} passed
    </span>
  )
}

function Tests({
  spec,
  result,
  outcomeOf,
  busy,
}: {
  spec: CodeSpec
  result: { scope: 'visible' | 'all'; check: CheckResult } | null
  outcomeOf: (t: CodeTest) => TestOutcome | null
  busy: boolean
}) {
  const publicTests = spec.tests.filter((t) => !t.hidden)
  const hiddenTests = spec.tests.filter((t) => t.hidden)
  const passed = (tests: CodeTest[]) => tests.filter((t) => outcomeOf(t)?.passed).length
  const failed = (tests: CodeTest[]) => tests.filter((t) => outcomeOf(t) && !outcomeOf(t)?.passed).length
  const allPassed = result !== null && result.check.passed === result.check.total
  const sqlLike = spec.language === 'sql'
  return (
    <div className="mt-5 flex flex-col gap-5">
      {result ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Meter label="Sample tests" passed={passed(publicTests)} failed={failed(publicTests)} total={publicTests.length} ran />
          <Meter
            label="Hidden tests"
            passed={passed(hiddenTests)}
            failed={failed(hiddenTests)}
            total={hiddenTests.length}
            ran={result.scope === 'all'}
          />
        </div>
      ) : null}
      {allPassed ? (
        <p className="text-meta font-medium text-correct">
          {result.scope === 'all' ? `All ${result.check.total} tests passed.` : `All ${result.check.total} sample tests passed.`}
        </p>
      ) : null}
      {busy ? <p className="text-meta text-ink-faint">Checking…</p> : null}
      <div className="flex flex-col gap-6">
        {publicTests.map((t, i) => (
          <TestCard key={t.position} label={`Test ${i + 1}`} test={t} outcome={outcomeOf(t)} sqlLike={sqlLike} />
        ))}
      </div>
    </div>
  )
}

/** One meter: green for passed, red for failed, grey for not run. */
function Meter({ label, passed, failed, total, ran }: { label: string; passed: number; failed: number; total: number; ran: boolean }) {
  return (
    <div>
      <p className="mb-1.5 flex items-baseline justify-between gap-3 text-meta">
        <span className="font-medium text-ink">{label}</span>
        <span className="tabular-nums text-ink-muted">{ran ? `${passed}/${total} passed` : 'Runs on Submit'}</span>
      </p>
      <div className="flex h-1 w-full overflow-hidden rounded-full bg-surface-3">
        <div className="bg-correct" style={{ width: `${total ? (passed / total) * 100 : 0}%` }} />
        <div className="bg-incorrect" style={{ width: `${total ? (failed / total) * 100 : 0}%` }} />
      </div>
    </div>
  )
}

/** A sample test as the OPPE screen shows it: input beside expected, and what went wrong when it fails. */
function TestCard({ label, test, outcome, sqlLike }: { label: string; test: CodeTest; outcome: TestOutcome | null; sqlLike: boolean }) {
  const failed = outcome ? !outcome.passed : false
  return (
    <div className="flex flex-col gap-3">
      <p className="flex items-center justify-between gap-3 text-meta">
        <span className="font-medium text-ink">{label}</span>
        {outcome ? (
          <span className={`rounded-[3px] px-1.5 py-0.5 text-micro font-medium ${failed ? 'bg-incorrect-soft text-incorrect' : 'bg-correct-soft text-correct'}`}>
            {failed ? 'Failed' : 'Passed'}
          </span>
        ) : null}
      </p>
      <div className={`grid gap-3 ${sqlLike ? '' : 'sm:grid-cols-2'}`}>
        {sqlLike ? null : <Box title="Input" text={inputText(test)} />}
        <Box title={sqlLike ? 'Expected result' : 'Expected output'} text={test.expected === null ? 'Checked against the reference output' : test.expected || '—'} />
      </div>
      {failed && outcome ? (
        <Box
          title={outcome.stderr ? 'Error' : 'Your output'}
          text={(outcome.stderr ? errorExcerpt(outcome.stderr) : outcome.got) || '(no output)'}
          wrong
        />
      ) : null}
    </div>
  )
}

/** Everything a test gives the program: typed input, then arguments, then each file in its folder. */
function inputText(test: CodeTest): string {
  const parts: string[] = []
  if (test.stdin) parts.push(test.stdin)
  if (test.argv?.length) parts.push(`Arguments: ${test.argv.join(' ')}`)
  for (const [name, text] of Object.entries(test.files ?? {})) parts.push(`--- ${name} ---\n${text.replace(/\n+$/, '')}`)
  return parts.join('\n') || '—'
}

/**
 * The part of an error worth reading. A compiler (C, Java) reports the first mistake first, and
 * later ones often follow from it; a Python traceback ends with what went wrong.
 */
function errorExcerpt(stderr: string): string {
  const lines = stderr.trim().split(/\r?\n/)
  return /(^|\n)\S+\.(c|java):\d+/.test(stderr) ? lines.slice(0, 10).join('\n') : lines.slice(-6).join('\n')
}

function Box({ title, text, wrong = false }: { title: string; text: string; wrong?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="mb-1 text-micro text-ink-muted">{title}</p>
      <pre
        className={`overflow-x-auto rounded-[3px] px-3 py-2 font-mono text-[0.8125rem] leading-relaxed whitespace-pre-wrap text-ink ${wrong ? 'bg-incorrect-soft' : 'bg-surface-2'}`}
      >
        {text}
      </pre>
    </div>
  )
}

