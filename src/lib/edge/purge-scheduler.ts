/**
 * Decides WHEN to ask Cloudflare to clear its copies, without doing the asking (src/lib/edge/purge.ts does).
 *
 * The aim is "at the same moment for everyone", within the Free plan's limit of 5 purge calls a minute:
 *   - the first change after a quiet spell purges at once;
 *   - changes that arrive soon after (a teacher saving ten solutions, an import) are gathered into ONE purge that goes out as soon as
 *     the minimum gap since the last one has passed, so nothing waits longer than that gap and Cloudflare is never over its limit;
 *   - a purge that fails is tried again (the changes are never forgotten), at growing intervals;
 *   - it never throws, so a Cloudflare outage can never break saving a solution.
 */
export interface PurgeScheduler {
  /** Note that something changed. Returns at once. */
  request(reason: string): void
  /** Waiting reasons and whether a purge is under way (for tests and logs). */
  readonly state: { waiting: number; inFlight: boolean; sent: number; failed: number }
}

export interface SchedulerOptions {
  /** Does the purge; true when Cloudflare accepted it. */
  send: (reasons: string[]) => Promise<boolean>
  /** The least time between the starts of two purges. */
  minGapMs?: number
  /** Waits after a failure, in order; the last one repeats. */
  retryMs?: number[]
  now?: () => number
  setTimer?: (run: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

export function createPurgeScheduler(options: SchedulerOptions): PurgeScheduler {
  const minGap = options.minGapMs ?? 15_000
  const retry = options.retryMs ?? [5_000, 15_000, 45_000]
  const now = options.now ?? (() => Date.now())
  const setTimer = options.setTimer ?? ((run, ms) => setTimeout(run, ms))
  const clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>))

  const waiting = new Set<string>()
  let timer: unknown = null
  let inFlight = false
  let lastStart = Number.NEGATIVE_INFINITY
  let failures = 0
  const state = { waiting: 0, inFlight: false, sent: 0, failed: 0 }
  const sync = () => {
    state.waiting = waiting.size
    state.inFlight = inFlight
  }

  function plan(earliest = 0) {
    if (inFlight || waiting.size === 0) return
    const wait = Math.max(0, lastStart + minGap - now(), earliest)
    if (timer !== null) {
      // A later attempt is already planned; an earlier one (a fresh change after a quiet spell) replaces it.
      if (wait > 0) return
      clearTimer(timer)
      timer = null
    }
    if (wait === 0) run()
    else timer = setTimer(run, wait)
  }

  function run() {
    timer = null
    if (inFlight || waiting.size === 0) return
    const reasons = [...waiting]
    waiting.clear()
    inFlight = true
    lastStart = now()
    sync()
    let result: Promise<boolean>
    try {
      result = options.send(reasons)
    } catch {
      result = Promise.resolve(false)
    }
    result
      .catch(() => false)
      .then((ok) => {
        inFlight = false
        if (ok) {
          failures = 0
          state.sent++
        } else {
          state.failed++
          for (const reason of reasons) waiting.add(reason)
          failures++
        }
        sync()
        plan(ok ? 0 : retry[Math.min(failures - 1, retry.length - 1)])
      })
  }

  return {
    request(reason) {
      waiting.add(reason)
      sync()
      plan()
    },
    state,
  }
}
