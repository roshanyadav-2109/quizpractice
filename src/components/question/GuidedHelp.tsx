'use client'

import { Fragment, useCallback, useEffect, useState } from 'react'
import type { GuideStep } from '@/lib/guided-help/types'
import { TryRoads } from './guide/TryRoads'
import { TwoWorlds } from './guide/TwoWorlds'

const STORE = 'qs-guide-v1:'

type Loaded = { total: number; concept: string[] | null; steps: GuideStep[] }
const asked = new Map<string, Promise<Loaded | null>>()

/** The help's steps up to `upto`, from the server. A failure is remembered briefly so a redraw does not ask again. */
export function loadGuide(questionId: string, upto: number): Promise<Loaded | null> {
  const key = `${questionId}:${upto}`
  let request = asked.get(key)
  if (!request) {
    request = fetch(`/api/guide/${questionId}?upto=${upto}`)
      .then((r) => (r.ok ? (r.json() as Promise<Loaded>) : Promise.reject(new Error(String(r.status)))))
      .catch(() => {
        setTimeout(() => asked.delete(key), 30_000)
        return null
      })
    asked.set(key, request)
  }
  return request
}

/** Whether a question has step-by-step help (a one-step request, kept for the tab). */
export function useHasGuide(questionId: string | null): boolean {
  const [answer, setAnswer] = useState<{ id: string; has: boolean } | null>(null)
  useEffect(() => {
    if (!questionId) return
    let live = true
    loadGuide(questionId, 0).then((g) => live && setAnswer({ id: questionId, has: !!g && g.total > 0 }))
    return () => {
      live = false
    }
  }, [questionId])
  return !!questionId && answer?.id === questionId && answer.has
}

/** `code` in backticks becomes code; nothing else in the text is read as markup. */
function Text({ children }: { children: string }) {
  return (
    <>
      {children.split('`').map((part, i) =>
        i % 2 ? (
          <code key={i} className="rounded-[3px] bg-surface-2 px-1 text-[0.9em]">
            {part}
          </code>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  )
}

/**
 * Help for one question, one step at a time. A step opens only when the one before it is done, nothing offers the whole
 * thing at once, and the page holds no step the student has not reached: each is asked of the server as it opens
 * (/api/guide). Where the student got to is kept in this browser.
 */
export function GuidedHelp({ questionId }: { questionId: string }) {
  const [reached, setReached] = useState<number | null>(null)
  const [steps, setSteps] = useState<GuideStep[]>([])
  const [total, setTotal] = useState(0)
  const [concept, setConcept] = useState<string[] | null>(null)
  const [showConcept, setShowConcept] = useState(false)
  const [failed, setFailed] = useState(false)
  const key = STORE + questionId

  // Where they were: read once, then fetch the steps up to there.
  useEffect(() => {
    let live = true
    const t = window.setTimeout(() => {
      let saved = 0
      try {
        const n = Number(window.localStorage.getItem(key))
        if (Number.isInteger(n) && n > 0) saved = n
      } catch {}
      loadGuide(questionId, saved).then((g) => {
        if (!live) return
        if (!g) return setFailed(true)
        setTotal(g.total)
        setConcept(g.concept)
        setSteps(g.steps)
        setReached(Math.min(saved, g.total))
      })
    }, 0)
    return () => {
      live = false
      window.clearTimeout(t)
    }
  }, [questionId, key])

  const finish = useCallback(
    (index: number) => {
      const next = index + 1
      try { window.localStorage.setItem(key, String(next)) } catch {}
      setReached((r) => Math.max(r ?? 0, next))
      if (next < total) {
        loadGuide(questionId, next).then((g) => {
          if (g) setSteps(g.steps)
        })
      }
    },
    [key, questionId, total],
  )

  const restart = () => {
    try { window.localStorage.removeItem(key) } catch {}
    setReached(0)
    setSteps((s) => s.slice(0, 1))
  }

  if (failed) return <p className="text-ui text-ink-muted">The help could not be loaded. Check your connection, then open the tab again.</p>
  if (reached === null) return <div aria-label="Loading the help" className="h-24 animate-pulse rounded-card bg-surface-2" />
  if (total === 0) return <p className="text-ui text-ink-muted">There is no step-by-step help for this question yet.</p>

  const left = total - reached - 1
  return (
    <section aria-label="Step by step help" className="flex flex-col">
      {concept ? (
        <div className="mb-5 border-b border-rule pb-5">
          <button type="button" onClick={() => setShowConcept((v) => !v)} aria-expanded={showConcept} className="text-ui text-accent hover:underline">
            {showConcept ? 'Hide the idea' : 'Explain the idea'}
          </button>
          {showConcept ? (
            <div className="mt-3 flex flex-col gap-2.5 text-ui text-ink">
              {concept.map((para, i) => (
                <p key={i}><Text>{para}</Text></p>
              ))}
              <p className="text-meta text-ink-faint">The code is not here. Try the steps below, or open the Solution tab.</p>
            </div>
          ) : null}
        </div>
      ) : null}
      <ol className="flex flex-col">
        {steps.slice(0, Math.min(reached + 1, total)).map((step, i) => (
          <li key={step.id} className="border-t border-rule py-5 first:border-t-0 first:pt-0">
            <StepView step={step} index={i} current={i === reached} onDone={() => finish(i)} />
          </li>
        ))}
      </ol>
      {reached < total ? (
        <p className="border-t border-rule pt-4 text-meta text-ink-faint">
          {left > 0 ? `${left} more ${left === 1 ? 'step' : 'steps'} after this one.` : 'This is the last step.'}
        </p>
      ) : (
        <p className="border-t border-rule pt-4 text-ui text-ink-muted">
          That is all the help for this question. Write the solution and run it against the tests.{' '}
          <button type="button" className="text-accent hover:underline" onClick={restart}>
            Start the help again
          </button>
        </p>
      )}
    </section>
  )
}

function StepView({ step, index, current, onDone }: { step: GuideStep; index: number; current: boolean; onDone: () => void }) {
  return (
    <div>
      <p className="label tabular-nums">{index + 1}. {step.title}</p>
      <p className="mt-1.5 text-ui text-ink"><Text>{step.prompt}</Text></p>
      <div className="mt-3">
        {step.kind === 'ask' ? <Ask step={step} current={current} onDone={onDone} /> : null}
        {step.kind === 'widget' && step.widget === 'try-roads' ? <TryRoads current={current} onDone={onDone} /> : null}
        {step.kind === 'widget' && step.widget === 'two-worlds' ? <TwoWorlds current={current} onDone={onDone} /> : null}
        {step.kind === 'walk' ? <Walk step={step} current={current} onDone={onDone} /> : null}
        {step.kind === 'hints' ? <Hints step={step} current={current} onDone={onDone} /> : null}
      </div>
    </div>
  )
}

function Ask({ step, current, onDone }: { step: Extract<GuideStep, { kind: 'ask' }>; current: boolean; onDone: () => void }) {
  const rightIndex = step.options.findIndex((o) => o.right)
  const [picked, setPicked] = useState<number | null>(current ? null : rightIndex)
  const solved = picked !== null && step.options[picked].right
  const choose = (i: number) => {
    if (solved && !current) return
    setPicked(i)
    if (step.options[i].right) onDone()
  }
  return (
    <div className="flex flex-col gap-2">
      {step.options.map((o, i) => {
        const on = picked === i
        const tone = on ? (o.right ? 'border-correct bg-correct-soft' : 'border-incorrect bg-incorrect-soft') : 'border-rule hover:bg-surface'
        return (
          <div key={o.text}>
            <button
              type="button"
              onClick={() => choose(i)}
              disabled={solved}
              className={`w-full rounded-control border px-3 py-2 text-left text-ui text-ink disabled:cursor-default ${tone}`}
            >
              <Text>{o.text}</Text>
            </button>
            {on ? <p className="mt-1.5 px-1 text-meta text-ink-muted"><Text>{o.why}</Text></p> : null}
          </div>
        )
      })}
    </div>
  )
}

function Hints({ step, current, onDone }: { step: Extract<GuideStep, { kind: 'hints' }>; current: boolean; onDone: () => void }) {
  const [shown, setShown] = useState(current ? 0 : step.hints.length)
  const [wait, setWait] = useState(0)

  useEffect(() => {
    if (wait <= 0) return
    const t = window.setTimeout(() => setWait((w) => w - 1), 1000)
    return () => window.clearTimeout(t)
  }, [wait])

  const next = () => {
    const n = shown + 1
    setShown(n)
    if (n >= step.hints.length) onDone()
    else setWait(step.waitSeconds)
  }
  return (
    <div>
      {step.hints.slice(0, shown).map((h, i) => (
        <p key={i} className="mb-2 text-ui text-ink">
          <span className="label mr-2 tabular-nums">Hint {i + 1}</span>
          <Text>{h}</Text>
        </p>
      ))}
      {shown < step.hints.length ? (
        <button
          type="button"
          onClick={next}
          disabled={wait > 0}
          className="rounded-control border border-rule px-3 py-1.5 text-ui text-ink hover:bg-surface disabled:cursor-default disabled:text-ink-faint disabled:hover:bg-transparent"
        >
          {wait > 0 ? `Hint ${shown + 1} in ${wait}s` : shown === 0 ? 'Give me a hint' : `Hint ${shown + 1}`}
        </button>
      ) : null}
    </div>
  )
}

function Walk({ step, current, onDone }: { step: Extract<GuideStep, { kind: 'walk' }>; current: boolean; onDone: () => void }) {
  const [at, setAt] = useState(current ? 0 : step.frames.length - 1)
  const frame = step.frames[at]
  const last = at === step.frames.length - 1
  return (
    <div>
      <p className="label tabular-nums">Step {at + 1} of {step.frames.length}</p>
      <p className="mt-1 min-h-[3rem] text-ui text-ink"><Text>{frame.say}</Text></p>
      {frame.values?.length ? (
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-card bg-surface px-3 py-2 text-meta">
          {frame.values.map(([name, value]) => (
            <Fragment key={name}>
              <dt className="text-ink-faint">{name}</dt>
              <dd className="font-mono text-ink break-all">{value}</dd>
            </Fragment>
          ))}
        </dl>
      ) : null}
      {current ? (
        <div className="mt-3 flex gap-2">
          <button type="button" onClick={() => setAt((a) => Math.max(0, a - 1))} disabled={at === 0} className="rounded-control border border-rule px-3 py-1.5 text-ui text-ink hover:bg-surface disabled:opacity-30">
            Back
          </button>
          {!last ? (
            <button type="button" onClick={() => setAt((a) => a + 1)} className="rounded-control bg-primary px-4 py-1.5 text-ui text-primary-ink">Next</button>
          ) : (
            <button type="button" onClick={onDone} className="rounded-control bg-primary px-4 py-1.5 text-ui text-primary-ink">Continue</button>
          )}
        </div>
      ) : null}
    </div>
  )
}
