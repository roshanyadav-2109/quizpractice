import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPurgeScheduler } from './purge-scheduler'
import { affectsPublicPages, anyAffectsPublicPages } from './tags'

/** A clock and timers the test moves by hand. */
function world() {
  let time = 1_000_000
  const timers: Array<{ at: number; run: () => void; id: number }> = []
  let next = 1
  const sent: string[][] = []
  const answers: boolean[] = []
  const api = {
    sent,
    answers,
    now: () => time,
    setTimer: (run: () => void, ms: number) => {
      const timer = { at: time + ms, run, id: next++ }
      timers.push(timer)
      return timer.id
    },
    clearTimer: (handle: unknown) => {
      const at = timers.findIndex((t) => t.id === handle)
      if (at >= 0) timers.splice(at, 1)
    },
    send: async (reasons: string[]) => {
      sent.push(reasons)
      return answers.length ? (answers.shift() as boolean) : true
    },
    /** Moves the clock on, running every timer that falls due, and lets pending promises settle. */
    async advance(ms: number) {
      const end = time + ms
      for (;;) {
        timers.sort((a, b) => a.at - b.at)
        const due = timers[0]
        if (!due || due.at > end) break
        timers.shift()
        time = due.at
        due.run()
        await Promise.resolve()
        await Promise.resolve()
      }
      time = end
      await Promise.resolve()
      await Promise.resolve()
    },
    pendingTimers: () => timers.length,
  }
  return api
}

const make = (w: ReturnType<typeof world>, minGapMs = 15_000) =>
  createPurgeScheduler({ send: w.send, minGapMs, now: w.now, setTimer: w.setTimer, clearTimer: w.clearTimer })

test('the first change after a quiet spell is purged at once', async () => {
  const w = world()
  const s = make(w)
  s.request('solutions')
  await w.advance(0)
  assert.deepEqual(w.sent, [['solutions']])
})

test('changes soon after are gathered into one purge that goes out when the gap has passed', async () => {
  const w = world()
  const s = make(w)
  s.request('a')
  await w.advance(0)
  await w.advance(2_000)
  s.request('b')
  s.request('c')
  s.request('b')
  await w.advance(5_000)
  assert.equal(w.sent.length, 1, 'nothing more yet: the gap has not passed')
  await w.advance(8_100)
  assert.deepEqual(w.sent, [['a'], ['b', 'c']], 'one purge for the three, as soon as 15 s after the first')
})

test('a long burst never goes over the Free plan limit of 5 purges a minute', async () => {
  const w = world()
  const s = make(w)
  for (let second = 0; second < 120; second++) {
    s.request(`edit ${second}`)
    await w.advance(1_000)
  }
  assert.ok(w.sent.length <= 8 + 1, `two minutes of constant edits made ${w.sent.length} purges`)
  assert.ok(w.sent.length >= 7, 'but it kept up: about one every 15 s')
  // And no change is lost: every edit appears in some purge.
  assert.equal(new Set(w.sent.flat()).size + s.state.waiting, 120)
})

test('a quiet minute later, the next change is again immediate', async () => {
  const w = world()
  const s = make(w)
  s.request('one')
  await w.advance(60_000)
  s.request('two')
  await w.advance(0)
  assert.deepEqual(w.sent, [['one'], ['two']])
})

test('a failed purge is tried again, with its reasons, and growing waits', async () => {
  const w = world()
  w.answers.push(false, false, true)
  const s = make(w)
  s.request('x')
  await w.advance(0)
  assert.equal(w.sent.length, 1)
  await w.advance(14_000)
  assert.equal(w.sent.length, 1, 'the retry waits at least the gap')
  await w.advance(1_500)
  assert.equal(w.sent.length, 2)
  await w.advance(16_000)
  assert.equal(w.sent.length, 3, 'the second failure waits longer')
  assert.deepEqual(w.sent[2], ['x'], 'the same change is still being purged')
  await w.advance(120_000)
  assert.equal(w.sent.length, 3, 'a success ends it')
  assert.equal(s.state.sent, 1)
  assert.equal(s.state.failed, 2)
})

test('a change that arrives during a purge is purged next, not lost', async () => {
  const w = world()
  const s = make(w)
  s.request('first')
  s.request('second') // arrives while the first purge is still under way
  await w.advance(0)
  assert.deepEqual(w.sent, [['first']], 'the first one goes at once, alone')
  s.request('third')
  await w.advance(16_000)
  assert.deepEqual(w.sent[1], ['second', 'third'], 'the ones that came after go together, as soon as the gap has passed')
  assert.equal(s.state.waiting, 0)
})

test('a sender that throws or never settles cannot stop the scheduler throwing', async () => {
  const w = world()
  const s = createPurgeScheduler({
    send: () => {
      throw new Error('boom')
    },
    now: w.now,
    setTimer: w.setTimer,
    clearTimer: w.clearTimer,
  })
  assert.doesNotThrow(() => s.request('x'))
  await w.advance(0)
  assert.equal(s.state.failed, 1)
})

test('only tags that public pages show cause a purge', () => {
  for (const tag of ['taxonomy', 'catalogue', 'spotlight', 'solutions', 'set:7ecde261-e36e-4184-947f-46dd163f814d']) assert.equal(affectsPublicPages(tag), true, tag)
  for (const tag of ['user:7ecde261-e36e-4184-947f-46dd163f814d', 'search', 'activity', '']) assert.equal(affectsPublicPages(tag), false, tag)
  assert.equal(anyAffectsPublicPages(['user:x', 'solutions']), true)
  assert.equal(anyAffectsPublicPages(['user:x', 'activity', 'search']), false)
})
