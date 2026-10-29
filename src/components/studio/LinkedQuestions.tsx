'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState, useTransition, type KeyboardEvent } from 'react'
import { QuestionWithAnswer } from '@/components/question/QuestionWithAnswer'
import { SolutionPanel } from '@/components/question/SolutionPanel'
import { ArrowUpRight, LinkSimple } from '@/components/ui/icons'
import { Badge, buttonClass } from '@/components/ui/primitives'
import {
  linkQuestionsAction,
  linkSetQuestionsAction,
  linkSetsAction,
  questionLinksAction,
  unlinkQuestionAction,
} from '@/app/teach/q/[questionId]/actions'
import { formatSession } from '@/lib/format'
import type { LinkQuestion, LinkSetChoice, LinkSolution, LinkView } from '@/lib/teach/links'
import type { QuestionWithOptions } from '@/types/db'

const CANDIDATES_SHOWN = 6

/**
 * Linking the same question in other sets. A picture question's copies never share explanations on their own (each
 * set's picture is a different file), so the educator compares the pictures and links them: every linked question then
 * gets its own copy of the explanation, and the copies follow each other while linked.
 */
export function LinkedQuestions({ question, setCode }: { question: QuestionWithOptions; setCode: string }) {
  const questionId = question.id
  const number = question.number
  const router = useRouter()
  const [view, setView] = useState<LinkView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [picking, setPicking] = useState<LinkQuestion[] | null>(null)
  const [unlinking, setUnlinking] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  // What the compare window steps through: the likely copies, or a set the educator opened themselves (`manual`).
  const [comparing, setComparing] = useState<{ list: LinkQuestion[]; index: number; manual: boolean } | null>(null)
  // Questions the educator found and ticked themselves, listed with the likely ones.
  const [extra, setExtra] = useState<LinkQuestion[]>([])
  const [notSame, setNotSame] = useState<string[]>([])
  const [pending, startTransition] = useTransition()

  const show = useCallback((result: Awaited<ReturnType<typeof questionLinksAction>>) => {
    if (result.ok) {
      setView(result.view)
      setError(null)
    } else {
      setError(result.error)
    }
  }, [])

  const load = useCallback(async () => show(await questionLinksAction(questionId)), [questionId, show])

  useEffect(() => {
    let live = true
    void questionLinksAction(questionId).then((result) => {
      if (live) show(result)
    })
    return () => {
      live = false
    }
  }, [questionId, show])

  const self: LinkQuestion = {
    questionId,
    setId: '',
    setCode,
    number,
    linked: false,
    sameAnswer: true,
    question: null,
    solutions: view?.own ?? [],
  }

  const linkButton = useRef<HTMLButtonElement>(null)

  const candidates = [
    ...(view?.candidates ?? []),
    ...extra.filter((found) => !view?.candidates.some((candidate) => candidate.questionId === found.questionId)),
  ]

  /** Shows another question in the window; with none, the window closes and Link is next. */
  function moveOn(next: number | null) {
    setComparing((current) => (current && next !== null ? { ...current, index: next } : null))
    if (next === null) requestAnimationFrame(() => linkButton.current?.focus())
  }

  /** After a decision: the next question in the window not decided yet, else none. */
  function nextUndecided(list: LinkQuestion[], id: string, same: string[], not: string[]): number | null {
    const from = list.findIndex((candidate) => candidate.questionId === id)
    for (let step = 1; step < list.length; step++) {
      const next = list[(from + step) % list.length]
      if (!same.includes(next.questionId) && !not.includes(next.questionId)) return (from + step) % list.length
    }
    return null
  }

  function tick(id: string, on: boolean) {
    setSelected((list) => (on ? (list.includes(id) ? list : [...list, id]) : list.filter((x) => x !== id)))
  }

  function link(sourceId: string) {
    const others = selected
    setError(null)
    setNotice(null)
    startTransition(async () => {
      const result = await linkQuestionsAction(questionId, others, sourceId)
      if (!result.ok) {
        setError(result.error)
        return
      }
      setPicking(null)
      setSelected([])
      setExtra([])
      setNotice(
        result.made
          ? `Linked. The explanation was copied ${result.made === 1 ? 'once' : `${result.made} times`}.`
          : 'Linked. There was no explanation to copy yet: the first one written on any of them goes to all.',
      )
      await load()
      router.refresh()
    })
  }

  /** Link, asking which explanation goes to all when more than one of the questions has one. */
  function startLink() {
    if (!view) return
    const chosen = [self, ...candidates.filter((candidate) => selected.includes(candidate.questionId))]
    const explained = chosen.filter((candidate) => candidate.solutions.length > 0)
    if (explained.length > 1) {
      setPicking(explained)
      return
    }
    link(explained[0]?.questionId ?? questionId)
  }

  function unlink(target: string, keep: boolean) {
    setError(null)
    setNotice(null)
    startTransition(async () => {
      const result = await unlinkQuestionAction(target, keep)
      if (!result.ok) {
        setError(result.error ?? 'That could not be done.')
        return
      }
      setUnlinking(null)
      setNotice(keep ? 'Unlinked. The explanation stays on that question as its own.' : 'Unlinked, and its copy of the explanation deleted.')
      await load()
      router.refresh()
    })
  }

  if (!view) {
    return (
      <section aria-labelledby="links-heading">
        <h3 id="links-heading" className="label mb-2 flex items-center gap-1.5">
          <LinkSimple size={14} aria-hidden="true" />
          Same question in another set?
        </h3>
        <p className="text-meta text-ink-muted">{error ?? 'Looking in the other sets of this paper…'}</p>
      </section>
    )
  }

  const shown = all ? candidates : candidates.slice(0, CANDIDATES_SHOWN)
  const selfLinked = view.linked.length > 0

  return (
    <section aria-labelledby="links-heading" className="flex flex-col gap-3">
      <h3 id="links-heading" className="label flex items-center gap-1.5">
        <LinkSimple size={14} aria-hidden="true" />
        {selfLinked ? `Linked with ${view.linked.length} ${view.linked.length === 1 ? 'question' : 'questions'}` : 'Same question in another set?'}
      </h3>

      {selfLinked ? (
        <ul className="flex flex-col divide-y divide-rule rounded-control border border-rule">
          {[...view.linked, { ...self, linked: true }].map((member) => (
            <li key={member.questionId} className="px-3 py-2 text-meta">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 text-ink tabular-nums">
                  Set {member.setCode}, Q{member.number}
                  {member.questionId === questionId ? <span className="text-ink-faint"> (this one)</span> : null}
                </span>
                {member.questionId !== questionId ? <PaperLink setId={member.setId} /> : null}
                <button
                  type="button"
                  onClick={() => setUnlinking(unlinking === member.questionId ? null : member.questionId)}
                  disabled={pending}
                  className={buttonClass('ghost', 'sm')}
                >
                  Unlink
                </button>
              </div>
              {unlinking === member.questionId ? (
                <div className="mt-2 flex flex-col gap-2 rounded-control bg-surface-2 p-2.5">
                  <p className="text-ink">Delete the explanation from this question, or keep it?</p>
                  <p className="text-ink-muted">
                    Kept, it becomes this question’s own and stops following the others.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => unlink(member.questionId, true)} disabled={pending} className={buttonClass('outline', 'sm')}>
                      Keep it
                    </button>
                    <button type="button" onClick={() => unlink(member.questionId, false)} disabled={pending} className={buttonClass('outline', 'sm')}>
                      Delete it
                    </button>
                    <button type="button" onClick={() => setUnlinking(null)} disabled={pending} className={buttonClass('ghost', 'sm')}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {candidates.length ? (
        <>
          {selfLinked ? <p className="text-meta text-ink-muted">Same question in another set? Link it too:</p> : null}
          <ul className="flex flex-col gap-2">
            {shown.map((candidate) => (
              <Candidate
                key={candidate.questionId}
                candidate={candidate}
                checked={selected.includes(candidate.questionId)}
                notSame={notSame.includes(candidate.questionId)}
                onToggle={(on) => tick(candidate.questionId, on)}
                onCompare={() => setComparing({ list: candidates, index: candidates.indexOf(candidate), manual: false })}
              />
            ))}
          </ul>
          {candidates.length > CANDIDATES_SHOWN ? (
            <button type="button" onClick={() => setAll(!all)} className={`${buttonClass('ghost', 'sm')} self-start`}>
              {all ? 'Show fewer' : `Show all ${candidates.length}`}
            </button>
          ) : null}
        </>
      ) : selfLinked ? null : (
        <p className="text-meta text-ink-muted">No question of this type in the paper’s other sets. Find it yourself below.</p>
      )}

      <FindItYourself
        questionId={questionId}
        selected={selected}
        notSame={notSame}
        onOpen={(list, index) => setComparing({ list, index, manual: true })}
      />

      {candidates.length ? (
        <>
          <button
            type="button"
            ref={linkButton}
            onClick={startLink}
            disabled={pending || selected.length === 0}
            className={`${buttonClass('primary', 'sm')} self-start`}
          >
            {pending ? 'Linking…' : selected.length ? `Link ${selected.length} with this question` : 'Compare, then tick the same question'}
          </button>
        </>
      ) : null}

      {notice ? <p className="text-meta text-correct">{notice}</p> : null}
      {error ? <p className="text-meta text-incorrect">{error}</p> : null}

      <CompareDialog
        self={question}
        selfSetCode={setCode}
        list={comparing?.list ?? []}
        index={comparing?.index ?? null}
        selected={selected}
        notSame={notSame}
        onMove={(index) => moveOn(index)}
        onSame={(id) => {
          tick(id, true)
          setNotSame((list) => list.filter((x) => x !== id))
          if (comparing?.manual) {
            // Found by hand: it joins the list to link, and the search is over.
            const found = comparing.list.find((candidate) => candidate.questionId === id)
            if (found) setExtra((list) => (list.some((x) => x.questionId === id) ? list : [...list, found]))
            moveOn(null)
          } else {
            moveOn(nextUndecided(comparing?.list ?? [], id, [...selected, id], notSame))
          }
        }}
        onNotSame={(id) => {
          tick(id, false)
          setNotSame((list) => (list.includes(id) ? list : [...list, id]))
          if (comparing?.manual) {
            // Looking through a set: on to its next question.
            moveOn(comparing.index < comparing.list.length - 1 ? comparing.index + 1 : null)
          } else {
            moveOn(nextUndecided(comparing?.list ?? [], id, selected.filter((x) => x !== id), [...notSame, id]))
          }
        }}
        onClose={() => setComparing(null)}
      />

      <PickDialog
        questions={picking}
        selfId={questionId}
        busy={pending}
        onPick={link}
        onCancel={() => setPicking(null)}
      />
    </section>
  )
}

function PaperLink({ setId }: { setId: string }) {
  return (
    <Link href={`/paper/${setId}`} target="_blank" rel="noopener noreferrer" aria-label="Open its paper" className="text-ink-faint hover:text-accent">
      <ArrowUpRight size={12} aria-hidden="true" />
    </Link>
  )
}

function Candidate({
  candidate,
  checked,
  notSame,
  onToggle,
  onCompare,
}: {
  candidate: LinkQuestion
  checked: boolean
  notSame: boolean
  onToggle: (on: boolean) => void
  onCompare: () => void
}) {
  const videos = candidate.solutions.filter((solution) => solution.videoUrl).length
  return (
    <li className={`rounded-control border ${checked ? 'border-accent' : 'border-rule'} ${notSame ? 'opacity-60' : ''}`}>
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-meta">
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => onToggle(event.target.checked)}
          aria-label={`Link Set ${candidate.setCode}, Q${candidate.number}`}
          className="h-4 w-4 shrink-0 accent-[var(--accent)]"
        />
        <span className="min-w-0 flex-1 text-ink tabular-nums">
          Set {candidate.setCode}, Q{candidate.number}
        </span>
        {candidate.sameAnswer ? <Badge tone="correct">Same answer</Badge> : null}
        {candidate.solutions.length ? <Badge tone="neutral">{videos ? 'Has a video' : 'Explained'}</Badge> : null}
        {notSame ? <Badge tone="neutral">Not the same</Badge> : null}
        <button type="button" onClick={onCompare} className={buttonClass(checked || notSame ? 'ghost' : 'outline', 'sm')}>
          Compare
        </button>
      </div>
    </li>
  )
}

/**
 * The two questions side by side, full size, with their answers: the educator decides whether they are the same
 * question. Deciding ticks (or unticks) it for linking and moves on to the next one; nothing is linked until they
 * press Link. Previous and Next (or the arrow keys) step through every likely copy without closing the window.
 */
function CompareDialog({
  self,
  selfSetCode,
  list,
  index,
  selected,
  notSame,
  onMove,
  onSame,
  onNotSame,
  onClose,
}: {
  self: QuestionWithOptions
  selfSetCode: string
  list: LinkQuestion[]
  index: number | null
  selected: string[]
  notSame: string[]
  onMove: (index: number) => void
  onSame: (questionId: string) => void
  onNotSame: (questionId: string) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const other = index === null ? null : (list[index] ?? null)
  const open = other !== null

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open && !element.open) element.showModal()
    if (!open && element.open) element.close()
  }, [open])

  // Each question starts from its top.
  useEffect(() => {
    body.current?.scrollTo({ top: 0 })
  }, [index])

  if (index === null || !other) {
    return <dialog ref={dialog} onClose={onClose} className="hidden" />
  }

  const hasPrevious = index > 0
  const hasNext = index < list.length - 1
  const state = selected.includes(other.questionId) ? 'same' : notSame.includes(other.questionId) ? 'not' : null

  function onKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || !other || index === null) return
    const key = event.key.toLowerCase()
    if (key === 'arrowleft' && hasPrevious) onMove(index - 1)
    else if (key === 'arrowright' && hasNext) onMove(index + 1)
    else if (key === 's') onSame(other.questionId)
    else if (key === 'n') onNotSame(other.questionId)
    else return
    event.preventDefault()
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="compare-title"
      onClose={onClose}
      onKeyDown={onKeyDown}
      className="m-auto max-h-[92dvh] w-[min(1200px,calc(100vw-2rem))] rounded-card border border-rule bg-surface p-0 text-ink backdrop:bg-ink/40"
    >
      <div className="flex max-h-[92dvh] flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b border-rule px-5 py-3">
          <h2 id="compare-title" className="min-w-0 flex-1 text-card font-medium">
            Is this the same question?
          </h2>
          <span className="text-meta text-ink-muted tabular-nums">
            {index + 1} of {list.length}
          </span>
          <button
            type="button"
            onClick={() => onMove(index - 1)}
            disabled={!hasPrevious}
            aria-keyshortcuts="ArrowLeft"
            className={buttonClass('outline', 'sm')}
          >
            Previous
          </button>
          <button
            type="button"
            onClick={() => onMove(index + 1)}
            disabled={!hasNext}
            aria-keyshortcuts="ArrowRight"
            className={buttonClass('outline', 'sm')}
          >
            Next
          </button>
          <button type="button" onClick={onClose} className={buttonClass('ghost', 'sm')}>
            Close
          </button>
        </div>

        <div ref={body} className="grid min-h-0 flex-1 gap-5 overflow-y-auto px-5 py-4 md:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-2">
            <p className="label tabular-nums">
              This question: Set {selfSetCode}, Q{self.number}
            </p>
            <QuestionWithAnswer question={self} showAnswer />
          </div>
          <div className="flex min-w-0 flex-col gap-2 md:border-l md:border-rule md:pl-5">
            <p className="label flex flex-wrap items-center gap-2 tabular-nums">
              Set {other.setCode}, Q{other.number}
              {other.sameAnswer ? <Badge tone="correct">Same answer</Badge> : null}
              {state === 'same' ? <Badge tone="accent">Ticked</Badge> : null}
              {state === 'not' ? <Badge tone="neutral">Not the same</Badge> : null}
              <PaperLink setId={other.setId} />
            </p>
            {other.question ? (
              <QuestionWithAnswer question={other.question} showAnswer />
            ) : (
              <p className="text-meta text-ink-faint">This question cannot be shown here. Open its paper from the arrow.</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-rule px-5 py-3">
          <p className="min-w-0 flex-1 text-micro text-ink-faint max-sm:hidden">
            Keys: arrows to move, S for same, N for not the same
          </p>
          <button
            type="button"
            onClick={() => onNotSame(other.questionId)}
            aria-keyshortcuts="N"
            className={buttonClass('outline', 'md')}
          >
            Not the same
          </button>
          <button
            type="button"
            onClick={() => onSame(other.questionId)}
            aria-keyshortcuts="S"
            className={buttonClass('primary', 'md')}
          >
            Same question, tick it
          </button>
        </div>
      </div>
    </dialog>
  )
}

/**
 * When the copy is not among the likely ones: the educator opens any set of the subject's papers and compares its
 * questions one by one in the same window, with Previous and Next.
 */
function FindItYourself({
  questionId,
  selected,
  notSame,
  onOpen,
}: {
  questionId: string
  selected: string[]
  notSame: string[]
  onOpen: (list: LinkQuestion[], index: number) => void
}) {
  const [open, setOpen] = useState(false)
  const [sets, setSets] = useState<LinkSetChoice[] | null>(null)
  const [setId, setSetId] = useState('')
  const [questions, setQuestions] = useState<LinkQuestion[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, startLoading] = useTransition()

  function openFinder() {
    setOpen(true)
    if (sets) return
    startLoading(async () => {
      const result = await linkSetsAction(questionId)
      if (result.ok) setSets(result.sets)
      else setError(result.error)
    })
  }

  function chooseSet(id: string) {
    setSetId(id)
    setQuestions(null)
    setError(null)
    if (!id) return
    startLoading(async () => {
      const result = await linkSetQuestionsAction(questionId, id)
      if (result.ok) setQuestions(result.questions)
      else setError(result.error)
    })
  }

  if (!open) {
    return (
      <button type="button" onClick={openFinder} className={`${buttonClass('ghost', 'sm')} self-start`}>
        Not in the list? Find it yourself
      </button>
    )
  }

  // Sets grouped by their paper: "Quiz 1, 7 Jul 2024".
  const papers: { label: string; sets: LinkSetChoice[] }[] = []
  for (const set of sets ?? []) {
    const label = `${set.examName}, ${formatSession(set.sessionDate)}`
    const last = papers[papers.length - 1]
    if (last?.label === label) last.sets.push(set)
    else papers.push({ label, sets: [set] })
  }

  return (
    <div className="flex flex-col gap-2 rounded-control border border-rule p-3">
      <div className="flex items-center gap-2">
        <label htmlFor="find-copy-set" className="text-meta text-ink">
          Find it yourself
        </label>
        <button type="button" onClick={() => setOpen(false)} className={`${buttonClass('ghost', 'sm')} ml-auto`}>
          Close
        </button>
      </div>
      <select
        id="find-copy-set"
        value={setId}
        onChange={(event) => chooseSet(event.target.value)}
        disabled={!sets}
        className="w-full rounded-control border border-rule bg-surface px-2 py-1.5 text-meta text-ink outline-none focus:border-accent"
      >
        <option value="">{sets ? 'Choose the paper and set' : 'Loading the papers…'}</option>
        {papers.map((paper) => (
          <optgroup key={paper.label} label={paper.label}>
            {paper.sets.map((set) => (
              <option key={set.setId} value={set.setId}>
                {paper.label}, Set {set.setCode}
              </option>
            ))}
          </optgroup>
        ))}
      </select>

      {setId && !questions && loading ? <p className="text-meta text-ink-muted">Loading its questions…</p> : null}
      {questions && !questions.length ? <p className="text-meta text-ink-muted">This set has no other question to link.</p> : null}
      {questions?.length ? (
        <>
          <p className="text-meta text-ink-muted">Open a question to compare it with this one:</p>
          <ul className="flex flex-wrap gap-1.5">
            {questions.map((candidate, index) => {
              const ticked = selected.includes(candidate.questionId)
              const not = notSame.includes(candidate.questionId)
              const notes = [
                candidate.sameAnswer ? 'same answer' : null,
                candidate.linked ? 'already linked' : null,
                ticked ? 'ticked' : null,
                not ? 'not the same' : null,
              ].filter(Boolean)
              return (
                <li key={candidate.questionId}>
                  <button
                    type="button"
                    onClick={() => onOpen(questions, index)}
                    disabled={candidate.linked}
                    title={notes.length ? notes.join(', ') : undefined}
                    aria-label={`Q${candidate.number}${notes.length ? `, ${notes.join(', ')}` : ''}`}
                    className={`min-w-11 rounded-control border px-2 py-1 text-meta tabular-nums ${
                      ticked
                        ? 'border-accent bg-accent text-accent-ink'
                        : candidate.sameAnswer
                          ? 'border-correct text-correct'
                          : 'border-rule text-ink'
                    } ${not || candidate.linked ? 'opacity-50' : ''} hover:border-accent disabled:cursor-not-allowed`}
                  >
                    Q{candidate.number}
                  </button>
                </li>
              )
            })}
          </ul>
          <p className="text-micro text-ink-faint">Green: the same answer as this question.</p>
        </>
      ) : null}
      {error ? <p className="text-meta text-incorrect">{error}</p> : null}
    </div>
  )
}

/** More than one of the questions has an explanation: the educator picks the one every linked question shows. */
function PickDialog({
  questions,
  selfId,
  busy,
  onPick,
  onCancel,
}: {
  questions: LinkQuestion[] | null
  selfId: string
  busy: boolean
  onPick: (questionId: string) => void
  onCancel: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [choice, setChoice] = useState<string | null>(null)
  const open = questions !== null

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open && !element.open) {
      setChoice(null)
      element.showModal()
    }
    if (!open && element.open) element.close()
  }, [open])

  return (
    <dialog
      ref={dialog}
      aria-labelledby="pick-explanation-title"
      onClose={onCancel}
      className="m-auto max-h-[85dvh] w-[min(640px,calc(100vw-2rem))] rounded-card border border-rule bg-surface p-0 text-ink backdrop:bg-ink/40"
    >
      <div className="px-5 py-5">
        <h2 id="pick-explanation-title" className="text-card font-medium">
          Which explanation goes to all of them?
        </h2>
        <p className="mt-2 text-ui text-ink-muted">
          These questions are each explained already. The one you pick is copied to every linked question. The other
          stays on its own question only, until you delete it.
        </p>
        <div className="mt-4 flex flex-col gap-3">
          {(questions ?? []).map((question) => (
            <label
              key={question.questionId}
              className={`flex cursor-pointer flex-col gap-2 rounded-card border p-3 ${choice === question.questionId ? 'border-accent' : 'border-rule'}`}
            >
              <span className="flex items-center gap-2 text-meta">
                <input
                  type="radio"
                  name="pick-explanation"
                  checked={choice === question.questionId}
                  onChange={() => setChoice(question.questionId)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                <span className="text-ink tabular-nums">
                  Set {question.setCode}, Q{question.number}
                  {question.questionId === selfId ? <span className="text-ink-faint"> (this one)</span> : null}
                </span>
              </span>
              <Solutions solutions={question.solutions} />
            </label>
          ))}
        </div>
        <div className="mt-5 flex items-center justify-end gap-2">
          <button type="button" onClick={onCancel} disabled={busy} className={buttonClass('outline', 'md')}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => choice && onPick(choice)}
            disabled={busy || !choice}
            className={buttonClass('primary', 'md')}
          >
            {busy ? 'Linking…' : 'Link with this one'}
          </button>
        </div>
      </div>
    </dialog>
  )
}

function Solutions({ solutions }: { solutions: LinkSolution[] }) {
  return (
    <div className="flex flex-col gap-2">
      {solutions.map((solution) => (
        <div key={solution.id} className="flex flex-col gap-1">
          <span className="text-micro text-ink-faint">
            {solution.kind === 'official' ? 'From the paper' : (solution.authorName ?? 'A teacher')}
            {solution.status === 'approved' ? ', live' : solution.submittedAt ? ', in review' : ', draft'}
          </span>
          <SolutionPanel
            solutions={[{ id: solution.id, kind: solution.kind, body: solution.body, video_url: solution.videoUrl }]}
          />
        </div>
      ))}
    </div>
  )
}
