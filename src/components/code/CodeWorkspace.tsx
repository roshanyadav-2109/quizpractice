'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { CodeEditor } from '@/components/code/CodeEditor'
import { CheckCircle, Play, XCircle } from '@/components/ui/icons'
import { buttonClass } from '@/components/ui/primitives'
import { checkCode } from '@/lib/code/check'
import { usePythonRunner } from '@/lib/code/python-runner'
import { useSqlRunner } from '@/lib/code/sql-runner'
import type { CheckResult, CodeSpec, TestOutcome } from '@/lib/code/types'

/**
 * Write, run and submit code for one OPPE question, all in the browser: Python on Pyodide (with
 * psycopg2 talking to an in-browser Postgres for database questions), SQL on PGlite.
 * Run checks the visible tests; Submit checks every test, hidden ones as pass or fail only.
 */
export function CodeWorkspace({
  spec,
  code,
  disabled,
  onChange,
  onSubmitted,
}: {
  spec: CodeSpec
  code: string | null
  disabled: boolean
  onChange: (code: string) => void
  /** A full check (every test) finished: what the answer scores on. */
  onSubmitted: (result: { passed: number; total: number }) => void
}) {
  const value = code ?? spec.starterCode ?? ''
  const python = usePythonRunner(spec.timeLimitMs)
  const sql = useSqlRunner()
  const [busy, setBusy] = useState<'run' | 'submit' | null>(null)
  const [result, setResult] = useState<{ scope: 'visible' | 'all'; check: CheckResult } | null>(null)
  const sqlLike = spec.language === 'sql'

  // Start the runtime while the student reads the question.
  useEffect(() => {
    if (sqlLike) sql.warm([...new Set(spec.tests.map((t) => t.setupSql ?? spec.setupSql ?? ''))])
    else void python.load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec.questionId])

  const runners = useMemo(() => ({ python: python.run, sql: sql.run }), [python.run, sql.run])

  const check = useCallback(
    async (scope: 'visible' | 'all') => {
      setBusy(scope === 'all' ? 'submit' : 'run')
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

  const loading = !sqlLike && python.status === 'loading'
  const visible = spec.tests.filter((t) => !t.hidden).length
  const hidden = spec.tests.length - visible

  return (
    <div className="mt-5 flex flex-col gap-3">
      {sqlLike && spec.tables.length ? <Tables spec={spec} /> : null}

      <CodeEditor
        value={value}
        onChange={(next) => !disabled && onChange(next)}
        language={sqlLike ? 'sql' : 'python'}
        ariaLabel={sqlLike ? 'Your query' : 'Your code'}
        minRows={sqlLike ? 8 : 14}
      />

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button type="button" disabled={disabled || busy !== null} onClick={() => check('visible')} className={buttonClass('outline', 'md')}>
          <Play size={16} aria-hidden="true" />
          {busy === 'run' ? 'Running…' : 'Run'}
        </button>
        <button type="button" disabled={disabled || busy !== null} onClick={() => check('all')} className={buttonClass('primary', 'md')}>
          {busy === 'submit' ? 'Checking…' : 'Submit'}
        </button>
        <span className="text-meta text-ink-faint">
          {loading
            ? 'Starting Python in your browser…'
            : `Run checks the ${visible} sample ${visible === 1 ? 'test' : 'tests'}. Submit also checks ${hidden} hidden ${hidden === 1 ? 'test' : 'tests'}.`}
        </span>
      </div>

      {result ? <Results result={result} /> : null}
    </div>
  )
}

function Results({ result }: { result: { scope: 'visible' | 'all'; check: CheckResult } }) {
  const { passed, total, outcomes } = result.check
  const all = passed === total && total > 0
  return (
    <section aria-live="polite" className="rounded-card border border-rule bg-surface">
      <p className={`flex items-center gap-2 border-b border-rule px-4 py-3 text-ui font-medium ${all ? 'text-correct' : 'text-incorrect'}`}>
        {all ? <CheckCircle size={18} aria-hidden="true" /> : <XCircle size={18} aria-hidden="true" />}
        {passed} of {total} {result.scope === 'all' ? 'tests passed' : 'sample tests passed'}
      </p>
      <ol className="divide-y divide-rule">
        {outcomes.map((o) => (
          <Outcome key={o.position} outcome={o} />
        ))}
      </ol>
    </section>
  )
}

function Outcome({ outcome }: { outcome: TestOutcome }) {
  const label = outcome.hidden ? `Hidden test ${outcome.position}` : `Test ${outcome.position}`
  return (
    <li className="px-4 py-3">
      <p className={`flex items-center gap-2 text-meta font-medium ${outcome.passed ? 'text-correct' : 'text-incorrect'}`}>
        {outcome.passed ? <CheckCircle size={16} aria-hidden="true" /> : <XCircle size={16} aria-hidden="true" />}
        {label}: {outcome.passed ? 'passed' : outcome.timedOut ? 'took too long' : 'failed'}
      </p>
      {!outcome.hidden && !outcome.passed ? (
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          {outcome.stdin ? <Box title="Input" text={outcome.stdin} /> : null}
          <Box title="Expected" text={outcome.expected ?? ''} />
          <Box title="Your output" text={outcome.got ?? ''} />
        </div>
      ) : null}
      {outcome.stderr && !outcome.passed ? <Box title="Error" text={outcome.stderr.trim().split('\n').slice(-6).join('\n')} tone="error" /> : null}
    </li>
  )
}

function Box({ title, text, tone }: { title: string; text: string; tone?: 'error' }) {
  return (
    <div className="mt-2 min-w-0">
      <p className="text-micro text-ink-faint">{title}</p>
      <pre className={`mt-1 overflow-x-auto rounded-control px-3 py-2 font-mono text-[0.8125rem] leading-relaxed ${tone === 'error' ? 'bg-incorrect-soft text-incorrect' : 'bg-surface-2 text-ink'}`}>
        {text || ' '}
      </pre>
    </div>
  )
}

function Tables({ spec }: { spec: CodeSpec }) {
  return (
    <details className="rounded-card border border-rule bg-surface">
      <summary className="cursor-pointer px-4 py-3 text-ui font-medium text-ink">
        Tables in {spec.databaseLabel ?? 'the database'}
      </summary>
      <div className="grid gap-3 border-t border-rule px-4 py-3 sm:grid-cols-2">
        {spec.tables.map((table) => (
          <div key={table.name} className="min-w-0">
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
    </details>
  )
}
