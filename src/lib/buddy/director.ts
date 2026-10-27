/**
 * When the study buddy (the panda on the learning screen, components/buddy) says something, and what. Pure, so the rules
 * can be tested: the component feeds in what it knows about the question and shows the one cue that comes back.
 *
 * Help only, never scores: at most one cue at a time, each kind at most once per question, and nothing counts days or
 * streaks. Playing (football, sitting, sleeping when the student is away) is the engine's business, not this file's.
 */

export type BuddyCueKind = 'stuck' | 'wrong' | 'partial' | 'video' | 'happy'

/** The pose the panda takes while it says the cue. */
export type BuddyReaction = 'stuck' | 'wrong' | 'video' | 'happy' | 'wave'

export type BuddyAction = 'reveal' | 'solution' | 'video' | 'discuss'

export interface BuddyCue {
  kind: BuddyCueKind
  pose: BuddyReaction
  line: string
  action: BuddyAction | null
  /** The button's words, when there is an action. */
  actionLabel?: string
  /** The bubble folds itself away after this long. */
  hideAfterMs: number
}

export interface BuddyInput {
  /** A programming question: the verdict comes from its test runs, and its help is on the Solution tab. */
  code: boolean
  /** Seconds on this question, counted only while the tab is in view. */
  seconds: number
  /** Seconds since the answer last changed (picked, typed, run). */
  sinceAnswer: number
  /** The answer is out: checked, or shown with nothing picked. Never true for a programming question. */
  revealed: boolean
  /** The verdict on the student's answer, once there is one. */
  verdict: 'right' | 'wrong' | 'partial' | null
  /** What the question's explanations hold, once loaded; null until then. */
  solutions: { worked: boolean; video: boolean } | null
  /** Cues already shown, closed or acted on for this question. */
  done: ReadonlySet<BuddyCueKind>
}

/** Time on a question, with the answer still hidden, before the buddy offers help. */
export const STUCK_AFTER_SECONDS = 60
/** A programming question takes longer: five minutes without a run. */
export const CODE_STUCK_AFTER_SECONDS = 300
/** It never offers help while the student is still changing the answer. */
export const QUIET_AFTER_ANSWER_SECONDS = 30

export function nextCue(input: BuddyInput): BuddyCue | null {
  const { code, seconds, sinceAnswer, revealed, verdict, solutions, done } = input

  // Still working: help only when it has been a while and the answer has not moved lately.
  if (!revealed && verdict === null) {
    const limit = code ? CODE_STUCK_AFTER_SECONDS : STUCK_AFTER_SECONDS
    if (seconds >= limit && sinceAnswer >= QUIET_AFTER_ANSWER_SECONDS && !done.has('stuck')) {
      return code
        ? { kind: 'stuck', pose: 'stuck', line: 'Stuck? The Solution tab shows the approach.', action: null, hideAfterMs: 12_000 }
        : {
            kind: 'stuck',
            pose: 'stuck',
            line: 'Want to see how this one is done?',
            action: 'reveal',
            actionLabel: 'Show me',
            hideAfterMs: 15_000,
          }
    }
    return null
  }

  if (verdict === 'right') {
    if (done.has('happy')) return null
    return { kind: 'happy', pose: 'happy', line: code ? 'All tests pass!' : 'That is right!', action: null, hideAfterMs: 2_500 }
  }

  if (code) {
    if ((verdict === 'wrong' || verdict === 'partial') && !done.has('wrong')) {
      return {
        kind: 'wrong',
        pose: 'wrong',
        line: 'A few tests fail. The Solution tab has the approach.',
        action: null,
        hideAfterMs: 10_000,
      }
    }
    return null
  }

  // The rest wait for the explanations, so the video is never offered before the steps have had their turn.
  if (solutions === null) return null

  if (verdict === 'wrong' && solutions.worked && !done.has('wrong')) {
    return {
      kind: 'wrong',
      pose: 'wrong',
      line: 'Not quite. The steps are just below.',
      action: 'solution',
      actionLabel: 'Take me there',
      hideAfterMs: 12_000,
    }
  }
  if (verdict === 'partial' && solutions.worked && !done.has('partial')) {
    return {
      kind: 'partial',
      pose: 'wrong',
      line: 'Almost. Some of it is right. The steps are below.',
      action: 'solution',
      actionLabel: 'Take me there',
      hideAfterMs: 12_000,
    }
  }
  if (solutions.video && !done.has('video')) {
    return {
      kind: 'video',
      pose: 'video',
      line: 'A teacher explained this one. Watch it?',
      action: 'video',
      actionLabel: 'Watch it',
      hideAfterMs: 12_000,
    }
  }
  return null
}

/**
 * Once per paper, a few seconds after the first question opens, the buddy waves and points at the discussion: every
 * question has one, where students talk it over.
 */
export const DISCUSS_INVITE_AFTER_MS = 5_000
export const DISCUSS_INVITE: ClickOffer = {
  line: 'You can discuss this question with friends.',
  action: 'discuss',
  actionLabel: 'Start a discussion',
}

export interface ClickOffer {
  line: string
  action: BuddyAction
  actionLabel: string
}

/**
 * What the buddy offers when clicked on a help turn (every other click): the answer while it is still hidden, then the
 * worked steps, the teacher's video and the discussion in turn. Nothing on a programming question, whose help is on its Solution tab,
 * and nothing when there is nothing to offer (then the click gets a friendly line instead).
 */
export function clickOffer(input: {
  code: boolean
  revealed: boolean
  solutions: { worked: boolean; video: boolean } | null
  /** Counts the help turns, so steps and video take turns. */
  turn: number
}): ClickOffer | null {
  const { code, revealed, solutions, turn } = input
  if (code) return null
  if (!revealed) return { line: 'Want to see the answer and how it is done?', action: 'reveal', actionLabel: 'Show me' }
  const offers: ClickOffer[] = []
  if (solutions?.worked) offers.push({ line: 'The steps are just below.', action: 'solution', actionLabel: 'Take me there' })
  if (solutions?.video) offers.push({ line: 'A teacher explained this one. Watch it?', action: 'video', actionLabel: 'Watch it' })
  offers.push({ line: 'Talk this one over with friends in the discussion.', action: 'discuss', actionLabel: 'Discuss' })
  return offers.length > 0 ? offers[turn % offers.length] : null
}
