import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  CODE_STUCK_AFTER_SECONDS,
  QUIET_AFTER_ANSWER_SECONDS,
  STUCK_AFTER_SECONDS,
  clickOffer,
  nextCue,
  type BuddyCueKind,
  type BuddyInput,
} from './director'

const base: BuddyInput = {
  code: false,
  seconds: 0,
  sinceAnswer: 0,
  revealed: false,
  verdict: null,
  solutions: null,
  done: new Set(),
}
const cue = (input: Partial<BuddyInput>) => nextCue({ ...base, ...input })
const done = (...kinds: BuddyCueKind[]) => new Set<BuddyCueKind>(kinds)
const both = { worked: true, video: true }

test('quiet while the student is working', () => {
  assert.equal(cue({ seconds: STUCK_AFTER_SECONDS - 1, sinceAnswer: 500 }), null)
})

test('offers help when stuck, but not while the answer is still changing, and only once', () => {
  assert.equal(cue({ seconds: STUCK_AFTER_SECONDS, sinceAnswer: QUIET_AFTER_ANSWER_SECONDS - 1 }), null)
  const stuck = cue({ seconds: STUCK_AFTER_SECONDS, sinceAnswer: QUIET_AFTER_ANSWER_SECONDS })
  assert.equal(stuck?.kind, 'stuck')
  assert.equal(stuck?.action, 'reveal')
  assert.equal(cue({ seconds: 900, sinceAnswer: 900, done: done('stuck') }), null)
})

test('a right answer gets a passing word and no video offer', () => {
  const right = cue({ revealed: true, verdict: 'right', solutions: both })
  assert.equal(right?.kind, 'happy')
  assert.equal(right?.action, null)
  assert.equal(cue({ revealed: true, verdict: 'right', solutions: both, done: done('happy') }), null)
})

test('a wrong answer points at the steps, then the video', () => {
  const input = { revealed: true, verdict: 'wrong' as const, solutions: both }
  assert.equal(cue(input)?.kind, 'wrong')
  assert.equal(cue(input)?.action, 'solution')
  assert.equal(cue({ ...input, done: done('wrong') })?.kind, 'video')
  assert.equal(cue({ ...input, done: done('wrong', 'video') }), null)
})

test('partly right has its own words', () => {
  const partial = cue({ revealed: true, verdict: 'partial', solutions: both })
  assert.equal(partial?.kind, 'partial')
  assert.equal(partial?.pose, 'wrong')
})

test('no worked steps: straight to the video; nothing at all: quiet', () => {
  assert.equal(cue({ revealed: true, verdict: 'wrong', solutions: { worked: false, video: true } })?.kind, 'video')
  assert.equal(cue({ revealed: true, verdict: 'wrong', solutions: { worked: false, video: false } }), null)
})

test('shown with nothing picked: the video is offered', () => {
  assert.equal(cue({ revealed: true, verdict: null, solutions: both })?.kind, 'video')
})

test('waits for the explanations', () => {
  assert.equal(cue({ revealed: true, verdict: 'wrong', solutions: null }), null)
})

test('programming questions: longer before stuck, tests decide, help points at the Solution tab', () => {
  assert.equal(cue({ code: true, seconds: STUCK_AFTER_SECONDS, sinceAnswer: 500 }), null)
  const stuck = cue({ code: true, seconds: CODE_STUCK_AFTER_SECONDS, sinceAnswer: 500 })
  assert.equal(stuck?.kind, 'stuck')
  assert.equal(stuck?.action, null)
  assert.equal(cue({ code: true, verdict: 'partial' })?.kind, 'wrong')
  assert.equal(cue({ code: true, verdict: 'partial', done: done('wrong') }), null)
  assert.equal(cue({ code: true, verdict: 'right', done: done('wrong') })?.line, 'All tests pass!')
})

test('a click on a help turn offers the answer, then the steps and the video in turn', () => {
  assert.equal(clickOffer({ code: false, revealed: false, solutions: null, turn: 0 })?.action, 'reveal')
  assert.equal(clickOffer({ code: false, revealed: true, solutions: both, turn: 0 })?.action, 'solution')
  assert.equal(clickOffer({ code: false, revealed: true, solutions: both, turn: 1 })?.action, 'video')
  assert.equal(clickOffer({ code: false, revealed: true, solutions: both, turn: 2 })?.action, 'discuss')
  assert.equal(clickOffer({ code: false, revealed: true, solutions: { worked: false, video: false }, turn: 0 })?.action, 'discuss')
  assert.equal(clickOffer({ code: true, revealed: false, solutions: null, turn: 0 }), null)
})
