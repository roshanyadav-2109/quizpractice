'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * One language runtime in a Web Worker, created from a Blob so it is independent of the bundler.
 *
 * Loading (the runtime's download) is a separate, un-timed step from running: `run()` waits for
 * the runtime first and only then starts the clock, so a slow download is never mistaken for an
 * infinite loop. A run that overruns kills the worker; the next run starts a fresh one. A worker
 * that fails to load is thrown away too, so the next call retries.
 *
 * The worker answers `{ type: 'init', ...init }` with `{ type: 'ready' }` or
 * `{ type: 'error', error }`, and each `{ id, type: 'run', ...payload }` with
 * `{ id, type: 'result', ok, stdout, stderr, files? }`.
 */
export interface RunResult {
  ok: boolean
  stdout: string
  stderr: string
  timedOut?: boolean
  /** The files the test asked for, as the program left them (null when it did not write one). */
  files?: Record<string, string | null>
}

export type RunnerStatus = 'idle' | 'loading' | 'ready' | 'error'

export function useWorkerRunner({
  source,
  name,
  timeoutMs,
  init,
}: {
  /** The worker's code, an ES module. */
  source: string
  /** The language, for messages: "Could not load the C runtime." */
  name: string
  timeoutMs: number
  /** Sent with the init message, e.g. where to load a runtime from. */
  init?: () => Record<string, unknown>
}) {
  const [status, setStatus] = useState<RunnerStatus>('idle')
  const workerRef = useRef<Worker | null>(null)
  const urlRef = useRef<string | null>(null)
  const seq = useRef(0)
  const pending = useRef<Map<number, { resolve: (r: RunResult) => void; timer: number }>>(new Map())
  const readyRef = useRef<{ promise: Promise<void>; resolve: () => void; reject: (e: unknown) => void } | null>(null)

  const dispose = useCallback(() => {
    workerRef.current?.terminate()
    workerRef.current = null
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current)
      urlRef.current = null
    }
    for (const [, p] of pending.current) window.clearTimeout(p.timer)
    pending.current.clear()
    readyRef.current = null
  }, [])

  const ensureReady = useCallback((): Promise<void> => {
    if (readyRef.current) return readyRef.current.promise

    const url = URL.createObjectURL(new Blob([source], { type: 'application/javascript' }))
    // A module worker, so runtimes can be pulled in with dynamic import.
    const worker = new Worker(url, { type: 'module' })
    urlRef.current = url
    workerRef.current = worker
    setStatus('loading')

    let resolve!: () => void
    let reject!: (e: unknown) => void
    const promise = new Promise<void>((res, rej) => {
      resolve = res
      reject = rej
    })
    readyRef.current = { promise, resolve, reject }

    worker.onmessage = (e: MessageEvent) => {
      const { id, type, ok, stdout, stderr, error, files } = e.data ?? {}
      if (type === 'ready') {
        setStatus('ready')
        readyRef.current?.resolve()
        return
      }
      if (type === 'error') {
        const r = readyRef.current
        setStatus('error')
        dispose()
        r?.reject(new Error(error || `Failed to load ${name}.`))
        return
      }
      if (type === 'result') {
        setStatus('ready')
        const p = pending.current.get(id)
        if (p) {
          window.clearTimeout(p.timer)
          pending.current.delete(id)
          p.resolve({ ok, stdout: stdout ?? '', stderr: stderr ?? '', files: files ?? undefined })
        }
      }
    }
    worker.onerror = (e: ErrorEvent) => {
      const r = readyRef.current
      setStatus('error')
      dispose()
      const where = e?.lineno ? ` (line ${e.lineno})` : ''
      r?.reject(new Error(e?.message ? `Worker failed: ${e.message}${where}` : 'Something went wrong. Please run again.'))
    }

    worker.postMessage({ id: ++seq.current, type: 'init', ...(init?.() ?? {}) })
    return promise
  }, [source, name, init, dispose])

  const load = useCallback(() => {
    void ensureReady().catch(() => {})
  }, [ensureReady])

  const run = useCallback(
    async (payload: Record<string, unknown>): Promise<RunResult> => {
      try {
        await ensureReady()
      } catch (err) {
        // Keep the underlying reason: "check your connection" misleads when something else failed.
        const detail = err instanceof Error ? err.message : String(err)
        return { ok: false, stdout: '', stderr: `Could not load the ${name} runtime. Check your connection and try again.` + (detail ? `\n${detail}` : '') }
      }
      const worker = workerRef.current
      if (!worker) return { ok: false, stdout: '', stderr: "The editor isn't ready yet. Please try again in a moment." }
      const id = ++seq.current
      return new Promise<RunResult>((resolve) => {
        // The clock covers running only: loading finished above.
        const timer = window.setTimeout(() => {
          pending.current.delete(id)
          dispose()
          setStatus('idle')
          resolve({ ok: false, stdout: '', stderr: 'Timed out — is there an infinite loop?', timedOut: true })
        }, timeoutMs)
        pending.current.set(id, { resolve, timer })
        worker.postMessage({ id, type: 'run', ...payload })
      })
    },
    [ensureReady, dispose, name, timeoutMs],
  )

  useEffect(() => () => dispose(), [dispose])

  return { status, load, run }
}
