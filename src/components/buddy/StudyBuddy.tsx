'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { X } from '@/components/ui/icons'
import { loadSolutions } from '@/components/question/LazySolutionPanel'
import type { SolutionView } from '@/components/question/SolutionPanel'
import { parseYouTubeUrl } from '@/lib/youtube/url'
import {
  DISCUSS_INVITE,
  DISCUSS_INVITE_AFTER_MS,
  clickOffer,
  nextCue,
  type BuddyAction,
  type BuddyCue,
  type BuddyCueKind,
} from '@/lib/buddy/director'
import { OPEN_VIDEO_EVENT } from '@/lib/buddy/events'
import { BuddyEngine } from './engine'

const TUCKED_KEY = 'qs-buddy-tucked'
/** No click, key or pointer move for this long and it gets bored: a yawn, then asleep until the student is back. */
const BORED_AFTER_MS = 120_000
/** Phone and programming questions: a small panda that stays in its corner. */
const COMPACT_H = 64

/** What it says when clicked, in turn, so a line does not come round again too soon. */
const CLICK_LINES = [
  'Hi! Take your time with this one.',
  'Work it out on paper first, then pick.',
  'Read every option before you choose.',
  'If you get stuck, I will offer help after a minute.',
  'Small steps. You are doing fine.',
  'Tap me any time. I like the company.',
]
const CODE_CLICK_LINES = [
  'Hi! Test small parts of your code first.',
  'Read the sample input and output once more.',
  'If you get stuck, the Solution tab has the approach.',
  'Tap me any time. I like the company.',
]
const WAKE_LINE = 'Oh! I was napping. Back to it?'
const KICK_LINE = 'Watch this!'
/** Every third click on a laptop, it kicks the ball. */
const KICK_EVERY = 3

/** What a click brought: a line, or (on a help turn) an offer of help when there is one to make. */
interface Said {
  text: string
  /** A help turn: every other plain click. `turn` counts them, so the steps and the video take turns. */
  help: { turn: number } | null
}

export interface StudyBuddyProps {
  questionId: string
  /** Phone or programming question: small, and it only sits down to play. */
  compact: boolean
  /** A programming question: its verdict comes from test runs and its help is on the Solution tab. */
  code: boolean
  revealed: boolean
  verdict: 'right' | 'wrong' | 'partial' | null
  /** Changes whenever the answer changes, so help waits while the student is still working. */
  answerKey: string
  /** Explanations are only fetched for a signed-in student. */
  canLoadSolutions: boolean
  /** As the Show answer button does. */
  onReveal: () => void
  /** Brings the worked solution into view. */
  onShowSolution: () => void
  /** Opens the question's discussion. */
  onDiscuss: () => void
}

/**
 * The study buddy: a panda in the corner of the learning screen, standing on the button bar. It waves, plays football,
 * sits on the edge, falls asleep when the student is away, and steps in with help when it fits (lib/buddy/director.ts):
 * stuck, wrong, partly right, a teacher's video, a right answer. One bubble at a time; it can be tucked away.
 */
export function StudyBuddy(props: StudyBuddyProps) {
  const { compact, questionId } = props
  const stage = useRef<HTMLDivElement>(null)
  const buddy = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const stack = useRef<HTMLDivElement>(null)
  const peek = useRef<HTMLButtonElement>(null)
  const ball = useRef<HTMLDivElement>(null)
  const ballShadow = useRef<HTMLDivElement>(null)
  const shadow = useRef<HTMLDivElement>(null)
  const engine = useRef<BuddyEngine | null>(null)
  const holding = useRef(false)
  const [h, setH] = useState(compact ? COMPACT_H : 110)
  const [tucked, setTucked] = useState(false)
  // A click gets a word back, folded away after a moment.
  const clicks = useRef(0)
  const plain = useRef(0)
  const lineAt = useRef(0)
  const helpAt = useRef(0)
  const [said, setSaid] = useState<Said | null>(null)
  const saidOpen = useRef(false)
  // Once per paper: a few seconds in, it waves and points at the discussion.
  const [invite, setInvite] = useState<'waiting' | 'due' | 'done'>('waiting')
  const inviteOpen = useRef(false)
  const inviteDone = useCallback(() => setInvite('done'), [])
  useEffect(() => {
    const timer = setTimeout(() => setInvite((now) => (now === 'waiting' ? 'due' : now)), DISCUSS_INVITE_AFTER_MS)
    return () => clearTimeout(timer)
  }, [])
  useEffect(() => {
    saidOpen.current = said !== null
    if (!said) return
    // An offer stays long enough to be taken up; a passing word goes sooner.
    const timer = setTimeout(() => setSaid(null), said.help ? 7_000 : 3_500)
    return () => clearTimeout(timer)
  }, [said])
  const clicked = () => {
    const n = ++clicks.current
    const kick = !compact && n % KICK_EVERY === 0
    const wasAsleep = engine.current?.poke({ kick }) ?? false
    if (wasAsleep) return setSaid({ text: WAKE_LINE, help: null })
    if (kick) return setSaid({ text: KICK_LINE, help: null })
    const lines = props.code ? CODE_CLICK_LINES : CLICK_LINES
    // Plain clicks take turns: a friendly line (the next one each time), then an offer of help.
    // A help turn keeps the next line in hand (said only if there is no help to offer), so no line is skipped.
    const helpTurn = ++plain.current % 2 === 0
    const text = lines[lineAt.current % lines.length]
    if (!helpTurn) lineAt.current++
    setSaid({ text, help: helpTurn ? { turn: helpAt.current++ } : null })
  }

  // As tall as the strip allows: its box is 1.25 times as wide as it is tall.
  useLayoutEffect(() => {
    const element = stage.current
    if (!element) return
    const measure = () => setH(compact ? COMPACT_H : Math.round(Math.max(84, Math.min(140, element.clientWidth * 0.56))))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [compact])

  useEffect(() => {
    const parts = {
      stage: stage.current,
      buddy: buddy.current,
      body: body.current,
      stack: stack.current,
      peek: peek.current,
      ball: ball.current,
      ballShadow: ballShadow.current,
      shadow: shadow.current,
    }
    if (Object.values(parts).some((part) => !part)) return
    let wasTucked = false
    try {
      wasTucked = localStorage.getItem(TUCKED_KEY) === '1'
    } catch {}
    const created = new BuddyEngine(parts as { [K in keyof typeof parts]: HTMLElement }, {
      compact,
      boredAfterMs: BORED_AFTER_MS,
      // No play while a bubble is up: help, or a word after a click.
      holding: () => holding.current || saidOpen.current || inviteOpen.current,
      onTucked: (value) => {
        setTucked(value)
        try {
          if (value) localStorage.setItem(TUCKED_KEY, '1')
          else localStorage.removeItem(TUCKED_KEY)
        } catch {}
      },
    })
    engine.current = created
    if (wasTucked) queueMicrotask(() => setTucked(true))
    void created.start(wasTucked)
    return () => {
      created.stop()
      parts.stack?.replaceChildren()
      engine.current = null
    }
  }, [compact])

  // A new question: a little hop (not on the first one: it has just waved hello).
  const firstQuestion = useRef(questionId)
  useEffect(() => {
    if (questionId !== firstQuestion.current) engine.current?.newQuestion()
  }, [questionId])

  return (
    <div
      ref={stage}
      className={`qs-buddy-stage pointer-events-none absolute bottom-0 z-20 ${compact ? 'right-2 w-24' : 'right-3'}`}
      style={compact ? { height: COMPACT_H * 3 } : { width: 'calc((100% - 56rem) / 2 + 0.5rem)', height: 300 }}
    >
      <Cues
        key={questionId}
        {...props}
        engineRef={engine}
        holdingRef={holding}
        tucked={tucked}
        h={h}
        said={said}
        onSaidClose={() => setSaid(null)}
        invite={invite === 'due'}
        inviteOpenRef={inviteOpen}
        onInviteDone={inviteDone}
      />
      <div ref={buddy} className={`qs-buddy ${compact ? 'qs-buddy-compact' : ''}`} style={{ '--h': `${h}px` } as React.CSSProperties}>
        <div ref={shadow} className="qs-buddy-shadow" />
        <div ref={ballShadow} className="qs-buddy-ball-shadow" style={compact ? { opacity: 0 } : undefined} />
        <div ref={body} className="qs-buddy-body pointer-events-auto" onClick={clicked} role="presentation">
          <div ref={stack} className="qs-buddy-breathe" />
        </div>
        <div className="qs-buddy-zzz" aria-hidden="true">
          <span>z</span>
          <span>z</span>
          <span>z</span>
        </div>
        <div ref={ball} className="qs-buddy-ball" style={compact ? { opacity: 0 } : undefined}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a tiny static sprite the engine spins; next/image adds nothing here */}
          <img src="/buddy/paper-ball.webp" alt="" />
        </div>
        <button
          ref={peek}
          type="button"
          onClick={() => engine.current?.untuck()}
          aria-label="Bring the study buddy back"
          title="Bring the panda back"
          className="qs-buddy-peek pointer-events-auto"
          tabIndex={tucked ? 0 : -1}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- as above */}
          <img src="/buddy/panda-peek.webp" alt="" />
        </button>
        {tucked ? null : (
          <button
            type="button"
            onClick={() => engine.current?.tuck()}
            aria-label="Tuck the study buddy away"
            title="Tuck away"
            className="qs-buddy-hide pointer-events-auto absolute top-0 right-0 flex h-6 w-6 items-center justify-center rounded-full bg-surface/90 text-ink-faint shadow-sm hover:text-ink"
          >
            <X size={12} />
          </button>
        )}
      </div>
    </div>
  )
}

const NO_SOLUTIONS = { worked: false, video: false }

function summarise(rows: SolutionView[] | null): { worked: boolean; video: boolean } {
  if (!rows) return NO_SOLUTIONS
  return {
    worked: rows.some((row) => row.body.length > 0),
    video: rows.some((row) => row.video === 'youtube' || (row.video_url ? parseYouTubeUrl(row.video_url) !== null : false)),
  }
}

/** One question's help. Keyed by question, so moving on starts the clock and the shown cues afresh. */
function Cues({
  questionId,
  code,
  compact,
  revealed,
  verdict,
  answerKey,
  canLoadSolutions,
  onReveal,
  onShowSolution,
  engineRef,
  holdingRef,
  tucked,
  h,
  said,
  onSaidClose,
  onDiscuss,
  invite,
  inviteOpenRef,
  onInviteDone,
}: StudyBuddyProps & {
  engineRef: React.RefObject<BuddyEngine | null>
  holdingRef: React.RefObject<boolean>
  tucked: boolean
  h: number
  /** What a click brought, shown when there is no help cue of its own to give. */
  said: Said | null
  onSaidClose: () => void
  /** The once-a-paper invitation to the discussion is due. */
  invite: boolean
  inviteOpenRef: React.RefObject<boolean>
  onInviteDone: () => void
}) {
  const [seconds, setSeconds] = useState(0)
  const [loaded, setLoaded] = useState<{ worked: boolean; video: boolean } | null>(null)
  const [done, setDone] = useState<ReadonlySet<BuddyCueKind>>(() => new Set())
  // When the answer last changed, in seconds on the question: help waits while the student is still at it.
  const [seenAnswer, setSeenAnswer] = useState(answerKey)
  const [answeredAt, setAnsweredAt] = useState(0)
  if (answerKey !== seenAnswer) {
    setSeenAnswer(answerKey)
    setAnsweredAt(seconds)
  }

  // Time on the question counts only while the tab is in view, and only until there is an answer to react to.
  const counting = !revealed && verdict === null
  useEffect(() => {
    if (!counting) return
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') setSeconds((s) => s + 1)
    }, 1000)
    return () => clearInterval(timer)
  }, [counting])

  // The explanations come from the same request the solution panel makes, so this asks nothing more of the server.
  useEffect(() => {
    if (code || !revealed || !canLoadSolutions) return
    let live = true
    void loadSolutions(questionId).then((rows) => {
      if (live) setLoaded(summarise(rows))
    })
    return () => {
      live = false
    }
  }, [code, revealed, canLoadSolutions, questionId])

  const cue = tucked
    ? null
    : nextCue({
        code,
        seconds,
        sinceAnswer: seconds - answeredAt,
        revealed,
        verdict,
        solutions: canLoadSolutions ? loaded : NO_SOLUTIONS,
        done,
      })
  const kind = cue?.kind ?? null
  const pose = cue?.pose ?? null
  const hideAfter = cue?.hideAfterMs ?? 0
  // The invitation waits for any help cue or clicked word to clear, and never shows while tucked away.
  const inviting = invite && !cue && !said && !tucked

  // While inviting it waves, and folds the invitation away after a while if nobody takes it up.
  useEffect(() => {
    inviteOpenRef.current = inviting
    const engine = engineRef.current
    if (!inviting || !engine) return
    engine.react('wave')
    const timer = setTimeout(onInviteDone, 9_000)
    return () => {
      clearTimeout(timer)
      inviteOpenRef.current = false
      engine.calm()
    }
  }, [inviting, engineRef, inviteOpenRef, onInviteDone])

  // The panda takes the cue's pose while the bubble shows, and goes back to waiting after.
  useEffect(() => {
    holdingRef.current = kind !== null
    const engine = engineRef.current
    if (!pose || !engine) return
    engine.react(pose)
    return () => {
      holdingRef.current = false
      engine.calm()
    }
  }, [kind, pose, engineRef, holdingRef])

  // Every bubble folds itself away after a while.
  useEffect(() => {
    if (!kind) return
    const timer = setTimeout(() => setDone((current) => new Set(current).add(kind)), hideAfter)
    return () => clearTimeout(timer)
  }, [kind, hideAfter])

  const run = (action: BuddyAction | null) => {
    if (action === 'reveal') onReveal()
    else if (action === 'solution') onShowSolution()
    else if (action === 'video') window.dispatchEvent(new Event(OPEN_VIDEO_EVENT))
    else if (action === 'discuss') onDiscuss()
  }

  if (inviting) {
    return (
      <div
        role="status"
        className={`qs-buddy-bubble pointer-events-auto absolute right-0 rounded-[14px] border border-rule bg-surface px-3.5 py-3 text-ui text-ink shadow-[0_10px_30px_-12px_rgb(15_18_32/0.35)] ${
          compact ? 'w-[15rem] max-w-[calc(100vw-1.5rem)]' : 'w-[max(100%,15rem)]'
        }`}
        style={{ bottom: Math.round(h * 0.95) }}
      >
        <div className="flex items-start gap-2">
          <p className="min-w-0 flex-1 leading-snug">{DISCUSS_INVITE.line}</p>
          <button
            type="button"
            onClick={onInviteDone}
            aria-label="Not now"
            className="-mt-1 -mr-1.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-ink-faint hover:bg-surface-2 hover:text-ink"
          >
            <X size={12} />
          </button>
        </div>
        <button
          type="button"
          onClick={() => {
            onInviteDone()
            run(DISCUSS_INVITE.action)
          }}
          className="mt-2.5 inline-flex h-8 items-center rounded-full bg-ink px-3.5 text-meta font-medium text-surface transition-opacity hover:opacity-85"
        >
          {DISCUSS_INVITE.actionLabel}
        </button>
      </div>
    )
  }

  if (!cue) {
    if (!said || tucked) return null
    // A help turn offers what fits where the student is; with nothing to offer, the friendly line instead.
    const offer = said.help
      ? clickOffer({ code, revealed, solutions: canLoadSolutions ? loaded : NO_SOLUTIONS, turn: said.help.turn })
      : null
    const text = offer?.line ?? said.text
    return (
      <div
        key={text}
        role="status"
        className={`qs-buddy-bubble pointer-events-auto absolute right-0 rounded-[14px] border border-rule bg-surface px-3.5 py-3 text-ui text-ink shadow-[0_10px_30px_-12px_rgb(15_18_32/0.35)] ${
          compact ? 'w-[15rem] max-w-[calc(100vw-1.5rem)]' : 'w-[max(100%,15rem)]'
        }`}
        style={{ bottom: Math.round(h * 0.95) }}
      >
        <div className="flex items-start gap-2">
          <p className="min-w-0 flex-1 leading-snug">{text}</p>
          <button
            type="button"
            onClick={onSaidClose}
            aria-label="Close"
            className="-mt-1 -mr-1.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-ink-faint hover:bg-surface-2 hover:text-ink"
          >
            <X size={12} />
          </button>
        </div>
        {offer ? (
          <button
            type="button"
            onClick={() => {
              onSaidClose()
              run(offer.action)
            }}
            className="mt-2.5 inline-flex h-8 items-center rounded-full bg-ink px-3.5 text-meta font-medium text-surface transition-opacity hover:opacity-85"
          >
            {offer.actionLabel}
          </button>
        ) : null}
      </div>
    )
  }
  const finish = () => setDone((current) => new Set(current).add(cue.kind))
  const act = (shown: BuddyCue) => {
    finish()
    run(shown.action)
  }

  return (
    <div
      key={cue.kind}
      role="status"
      className={`qs-buddy-bubble pointer-events-auto absolute right-0 rounded-[14px] border border-rule bg-surface px-3.5 py-3 text-ui text-ink shadow-[0_10px_30px_-12px_rgb(15_18_32/0.35)] ${
        compact ? 'w-[15rem] max-w-[calc(100vw-1.5rem)]' : 'w-[max(100%,15rem)]'
      }`}
      style={{ bottom: Math.round(h * 0.95) }}
    >
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 leading-snug">{cue.line}</p>
        <button
          type="button"
          onClick={finish}
          aria-label="Not now"
          className="-mt-1 -mr-1.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-ink-faint hover:bg-surface-2 hover:text-ink"
        >
          <X size={12} />
        </button>
      </div>
      {cue.action && cue.actionLabel ? (
        <button
          type="button"
          onClick={() => act(cue)}
          className="mt-2.5 inline-flex h-8 items-center rounded-full bg-ink px-3.5 text-meta font-medium text-surface transition-opacity hover:opacity-85"
        >
          {cue.actionLabel}
        </button>
      ) : null}
    </div>
  )
}
