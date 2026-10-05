'use client'

import { useCallback } from 'react'
import type { RunContext } from '@/lib/code/python-runner'
import type { RunResult } from '@/lib/code/worker-runner'

/**
 * Java is the one language that runs on our server: a JVM does not fit in a browser tab the way
 * Python, C and bash do. The program goes to /api/code/java, which hands it to the sandboxed
 * runner on the VPS and returns what it printed.
 */
export function useJavaRunner(runTimeoutMs = 15000) {
  const run = useCallback(
    async (code: string, stdin: string, context: RunContext = {}): Promise<RunResult> => {
      const abort = new AbortController()
      // The server enforces its own limit; this only stops waiting on a request that never ends.
      const timer = window.setTimeout(() => abort.abort(), runTimeoutMs + 10000)
      try {
        const res = await fetch('/api/code/java', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code, stdin, files: context.files ?? {}, argv: context.argv ?? [], outputFiles: context.outputFiles ?? [] }),
          signal: abort.signal,
        })
        const body = (await res.json().catch(() => null)) as Partial<RunResult> & { error?: string } | null
        if (!res.ok || !body) {
          const reason = body?.error ?? (res.status === 429 ? 'Too many runs at once. Wait a few seconds and try again.' : 'The Java runner is not available right now. Please try again.')
          return { ok: false, stdout: '', stderr: reason }
        }
        return { ok: !!body.ok, stdout: body.stdout ?? '', stderr: body.stderr ?? '', timedOut: body.timedOut, files: body.files }
      } catch {
        return { ok: false, stdout: '', stderr: 'Could not reach the Java runner. Check your connection and try again.' }
      } finally {
        window.clearTimeout(timer)
      }
    },
    [runTimeoutMs],
  )
  return { status: 'ready' as const, load: () => {}, run }
}
