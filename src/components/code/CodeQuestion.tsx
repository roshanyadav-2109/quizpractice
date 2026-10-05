'use client'

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { CodeEditor } from '@/components/code/CodeEditor'
import { CheckCircle, Circle, Play, XCircle } from '@/components/ui/icons'
import { buttonClass } from '@/components/ui/primitives'
import { checkCode, withHarness } from '@/lib/code/check'
import { usePythonRunner } from '@/lib/code/python-runner'
import { useSqlRunner } from '@/lib/code/sql-runner'
import type { CheckResult, CodeSpec, CodeTest, TestOutcome } from '@/lib/code/types'

const LANGUAGE_LABEL: Record<CodeSpec['language'], string> = { python: 'Python 3', sql: 'SQL', 'python-pg': 'Python 3 with PostgreSQL' }

/**
 * An OPPE coding question, laid out like the OPPE screen: the question on the left with its test
 * cases on a second tab, the editor on the right. Code runs in the browser (Pyodide, PGlite).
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
}) {
  const value = code ?? spec.starterCode ?? ''
  const sqlLike = spec.language === 'sql'
  const python = usePythonRunner(spec.timeLimitMs)
  const sql = useSqlRunner()
  const [tab, setTab] = useState<'question' | 'tests'>('question')
  const [busy, setBusy] = useState<'run' | 'submit' | 'custom' | null>(null)
  const [result, setResult] = useState<{ scope: 'visible' | 'all'; check: CheckResult } | null>(null)
  const [fontSize, setFontSize] = useState(14)
  const [customInput, setCustomInput] = useState('')
  const [customOutput, setCustomOutput] = useState<{ out: string; err: string } | null>(null)

  // A new question: its own results, and its runtime started while it is being read.
  useEffect(() => {
    setResult(null)
    setCustomOutput(null)
    setTab('question')
    if (sqlLike) sql.warm([...new Set(spec.tests.map((t) => t.setupSql ?? spec.setupSql ?? ''))])
    else void python.load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec.questionId])

  const runners = useMemo(() => ({ python: python.run, sql: sql.run }), [python.run, sql.run])

  const check = useCallback(
    async (scope: 'visible' | 'all') => {
      setBusy(scope === 'all' ? 'submit' : 'run')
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

  const runCustom = useCallback(async () => {
    setBusy('custom')
    try {
      const sample = spec.tests.find((t) => !t.hidden)
      const res = await python.run(withHarness(spec, value), customInput, {
        setupSql: spec.language === 'python-pg' ? (sample?.setupSql ?? spec.setupSql) : null,
        files: sample?.files ?? undefined,
        argv: sample?.argv ?? undefined,
      })
      setCustomOutput({ out: res.stdout, err: res.stderr })
    } finally {
      setBusy(null)
    }
  }, [spec, value, customInput, python])

  const outcomeOf = (t: CodeTest) => result?.check.outcomes.find((o) => o.position === t.position) ?? null
  const starting = !sqlLike && python.status === 'loading'
  const submitted = result?.scope === 'all' ? result.check : null

  return (
    <div className="flex flex-col lg:h-full lg:flex-row">
      {/* The question and its tests. */}
      <section className="min-w-0 border-rule lg:h-full lg:w-1/2 lg:overflow-y-auto lg:border-r">
        <div className="px-4 py-5 sm:px-6">
          {header}
          <div role="tablist" className="mt-4 flex gap-6 border-b border-rule">
            <Tab active={tab === 'question'} onClick={() => setTab('question')}>
              Question
            </Tab>
            <Tab active={tab === 'tests'} onClick={() => setTab('tests')}>
              Test cases
            </Tab>
          </div>
          {tab === 'question' ? (
            <div className="paper mt-5 text-ink">
              {body}
              {sqlLike && spec.tables.length ? <Tables spec={spec} /> : null}
            </div>
          ) : (
            <Tests spec={spec} result={result} outcomeOf={outcomeOf} busy={busy === 'run' || busy === 'submit'} />
          )}
        </div>
      </section>

      {/* The editor. */}
      <section className="flex min-w-0 flex-col border-t border-rule lg:h-full lg:w-1/2 lg:border-t-0">
        <div className="flex items-center gap-3 border-b border-rule px-4 py-2.5">
          <span className="text-meta font-medium text-ink">{LANGUAGE_LABEL[spec.language]}</span>
          <span className="text-micro text-ink-faint">runs in your browser</span>
          <div className="ml-auto flex items-center gap-3">
            <div className="flex items-center rounded-control border border-rule" aria-label="Editor text size">
              <button type="button" onClick={() => setFontSize((s) => Math.max(11, s - 1))} className="h-8 w-8 text-ink-muted hover:text-ink" aria-label="Smaller text">
                −
              </button>
              <span className="w-6 text-center text-micro tabular-nums text-ink">{fontSize}</span>
              <button type="button" onClick={() => setFontSize((s) => Math.min(22, s + 1))} className="h-8 w-8 text-ink-muted hover:text-ink" aria-label="Larger text">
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

        <div className="min-h-[22rem] flex-1 p-3 lg:min-h-0">
          <CodeEditor
            value={value}
            onChange={(next) => !disabled && onChange(next)}
            language={sqlLike ? 'sql' : 'python'}
            ariaLabel={sqlLike ? 'Your query' : 'Your code'}
            fill
            fontSize={fontSize}
            className="h-full min-h-[20rem] lg:min-h-0"
          />
        </div>

        {!sqlLike ? (
          <details className="mx-3 mb-3 rounded-control border border-rule">
            <summary className="cursor-pointer px-3 py-2 text-meta text-ink-muted">Custom input</summary>
            <div className="flex flex-col gap-2 border-t border-rule p-3">
              <textarea
                value={customInput}
                onChange={(e) => setCustomInput(e.target.value)}
                rows={3}
                spellCheck={false}
                placeholder={spec.harness ? 'One argument per line, as Python values' : 'What your program reads with input()'}
                className="w-full rounded-control border border-rule-strong bg-surface px-3 py-2 font-mono text-[0.8125rem] text-ink outline-none focus:border-ink"
              />
              <div>
                <button type="button" disabled={busy !== null} onClick={runCustom} className={buttonClass('outline', 'sm')}>
                  {busy === 'custom' ? 'Running…' : 'Run with this input'}
                </button>
              </div>
              {customOutput ? (
                <pre className={`overflow-x-auto rounded-control px-3 py-2 font-mono text-[0.8125rem] ${customOutput.err ? 'bg-incorrect-soft text-incorrect' : 'bg-surface-2 text-ink'}`}>
                  {(customOutput.out + (customOutput.err ? `\n${customOutput.err.trim().split('\n').slice(-6).join('\n')}` : '')).trim() || '(no output)'}
                </pre>
              ) : null}
            </div>
          </details>
        ) : null}

        <div className="flex items-center justify-end gap-2 border-t border-rule px-4 py-3">
          {starting ? <span className="mr-auto text-micro text-ink-faint">Starting Python…</span> : null}
          <button type="button" disabled={disabled || busy !== null} onClick={() => check('visible')} className={buttonClass('outline', 'md')}>
            <Play size={16} aria-hidden="true" />
            {busy === 'run' ? 'Running…' : 'Run sample tests'}
          </button>
          <button type="button" disabled={disabled || busy !== null} onClick={() => check('all')} className={buttonClass('primary', 'md')}>
            {busy === 'submit' ? 'Checking…' : 'Submit'}
          </button>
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
  const privateTests = spec.tests.filter((t) => t.hidden)
  const count = (tests: CodeTest[]) => tests.filter((t) => outcomeOf(t)?.passed).length
  const allPassed = result?.scope === 'all' && result.check.passed === result.check.total
  return (
    <div className="mt-5 flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-4">
        <Bar label="Public" passed={count(publicTests)} total={publicTests.length} />
        <Bar label="Private" passed={count(privateTests)} total={privateTests.length} />
      </div>
      <ol className="flex flex-col gap-2">
        {spec.tests.map((t) => (
          <TestRow key={t.position} test={t} outcome={outcomeOf(t)} sqlLike={spec.language === 'sql'} />
        ))}
      </ol>
      {busy ? <p className="text-meta text-ink-faint">Checking…</p> : null}
      {allPassed ? (
        <p className="flex items-center gap-2 rounded-card bg-correct px-4 py-3 text-ui font-medium text-white">
          <CheckCircle size={18} weight="fill" aria-hidden="true" />
          All tests passed. Solution accepted.
        </p>
      ) : !result ? (
        <p className="text-meta text-ink-faint">Run the sample tests to check the public cases. Submit checks the private ones too.</p>
      ) : null}
    </div>
  )
}

function Bar({ label, passed, total }: { label: string; passed: number; total: number }) {
  const share = total ? passed / total : 0
  return (
    <div>
      <p className="flex justify-between text-meta text-ink-muted">
        <span>{label}</span>
        <span className={`tabular-nums ${total && passed === total ? 'text-correct' : ''}`}>
          {passed}/{total}
        </span>
      </p>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3">
        <div className="h-full rounded-full bg-correct transition-[width]" style={{ width: `${share * 100}%` }} />
      </div>
    </div>
  )
}

const oneLine = (s: string) => s.replace(/\s*\n\s*/g, ' ').trim()

function TestRow({ test, outcome, sqlLike }: { test: CodeTest; outcome: TestOutcome | null; sqlLike: boolean }) {
  const tone = !outcome ? 'border-rule bg-surface' : outcome.passed ? 'border-correct/30 bg-correct-soft' : 'border-incorrect/30 bg-incorrect-soft'
  return (
    <li className={`rounded-control border ${tone}`}>
      <div className="flex items-center gap-3 px-3 py-2.5">
        {!outcome ? (
          <Circle size={18} className="shrink-0 text-ink-faint" aria-hidden="true" />
        ) : outcome.passed ? (
          <CheckCircle size={18} weight="fill" className="shrink-0 text-correct" aria-label="Passed" />
        ) : (
          <XCircle size={18} weight="fill" className="shrink-0 text-incorrect" aria-label="Failed" />
        )}
        <span className="min-w-0 flex-1 truncate font-mono text-[0.8125rem] text-ink">
          {test.hidden
            ? outcome && !outcome.passed && outcome.timedOut
              ? 'Took too long'
              : 'Hidden input'
            : sqlLike
              ? `Dataset ${test.position}`
              : `${oneLine(test.stdin) || '(no input)'} → ${oneLine(test.expected ?? '')}`}
        </span>
        <span className="shrink-0 text-micro text-ink-faint">{test.hidden ? 'Private' : 'Public'}</span>
      </div>
      {outcome && !outcome.passed && !test.hidden ? (
        <div className="grid gap-2 border-t border-rule/60 px-3 py-2.5 sm:grid-cols-2">
          <Box title="Expected" text={outcome.expected ?? ''} />
          <Box title="Your output" text={outcome.got ?? ''} />
          {outcome.stderr ? <Box title="Error" text={outcome.stderr.trim().split('\n').slice(-6).join('\n')} error /> : null}
        </div>
      ) : null}
      {outcome && !outcome.passed && test.hidden && outcome.stderr ? (
        <div className="border-t border-rule/60 px-3 py-2.5">
          <Box title="Error" text={outcome.stderr.trim().split('\n').slice(-3).join('\n')} error />
        </div>
      ) : null}
    </li>
  )
}

function Box({ title, text, error }: { title: string; text: string; error?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-micro text-ink-faint">{title}</p>
      <pre className={`mt-1 overflow-x-auto rounded-control px-3 py-2 font-mono text-[0.8125rem] leading-relaxed ${error ? 'bg-surface text-incorrect' : 'bg-surface text-ink'}`}>
        {text || ' '}
      </pre>
    </div>
  )
}

function Tables({ spec }: { spec: CodeSpec }) {
  return (
    <div className="mt-6">
      <p className="label mb-2">Tables in {spec.databaseLabel ?? 'the database'}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {spec.tables.map((table) => (
          <div key={table.name} className="min-w-0 rounded-control border border-rule bg-surface px-3 py-2.5">
            <p className="font-mono text-meta font-medium text-ink">{table.name}</p>
            <ul className="mt-1 font-mono text-micro text-ink-muted">
              {table.columns.map((c) => (
                <li key={c.name}>
                  {c.name} <span className="text-ink-faint">{c.type}</span>
                  {c.pk ? ' (key)' : ''}
                  {c.fk ? ` → ${c.fk}` : ''}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  )
}

