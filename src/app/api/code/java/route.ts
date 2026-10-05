import type { NextRequest } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { noteCodeRun } from '@/lib/access'

/**
 * Runs a Java program for an OPPE question, on the Java runner beside the app on our server
 * (deploy/java-runner). Every other language runs in the student's browser; a JVM does not.
 *
 * Signing in is required, since each run costs the server a JVM. One run per person at a time, a limit
 * per account an hour and a day (the code_run_limit rule on the Protection page, migration 0053), and the
 * runner itself queues the rest, so a rush of Java runs waits rather than slowing the site.
 */
const bodySchema = z.object({
  code: z.string().min(1).max(100_000),
  stdin: z.string().max(1_000_000).default(''),
  files: z.record(z.string().max(100), z.string().max(256_000)).default({}),
  argv: z.array(z.string().max(1000)).max(20).default([]),
  outputFiles: z.array(z.string().max(200)).max(10).default([]),
  timeLimitMs: z.number().int().min(1000).max(15_000).optional(),
})

/** Who is running something right now. Per server process, which is all the guard needs to be. */
const running = new Set<string>()

export async function POST(request: NextRequest) {
  const url = process.env.JAVA_RUNNER_URL
  const key = process.env.JAVA_RUNNER_KEY
  if (!url || !key) return Response.json({ error: 'Java is not available yet.' }, { status: 503 })

  let parsed
  try {
    parsed = bodySchema.safeParse(await request.json())
  } catch {
    return Response.json({ error: 'Expected a JSON body.' }, { status: 400 })
  }
  if (!parsed.success) return Response.json({ error: 'That program is too large to run.' }, { status: 400 })
  if (Object.keys(parsed.data.files).length > 20) return Response.json({ error: 'Too many files.' }, { status: 400 })

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Sign in with Google to run Java programs.' }, { status: 401 })
  if (running.has(user.id)) return Response.json({ error: 'Your last run is still going. Wait for it to finish.' }, { status: 429 })

  running.add(user.id)
  try {
    const allowance = await noteCodeRun()
    if (allowance === 'limit') {
      return Response.json({ error: 'You have run a lot of Java programs in a short time. Take a break and try again in a little while.' }, { status: 429 })
    }
    if (allowance === 'error') return Response.json({ error: 'Java could not be started just now. Try again in a few seconds.' }, { status: 503 })

    const res = await fetch(new URL('/run', url), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Runner-Key': key },
      body: JSON.stringify(parsed.data),
      signal: AbortSignal.timeout(60_000),
    })
    if (res.status === 429) return Response.json({ error: 'Many people are running Java right now. Try again in a few seconds.' }, { status: 429 })
    if (!res.ok) return Response.json({ error: 'The Java runner had a problem. Please try again.' }, { status: 502 })
    const out = (await res.json()) as { ok: boolean; stdout: string; stderr: string; timedOut?: boolean; files?: Record<string, string | null> }
    return Response.json({ ok: out.ok, stdout: out.stdout, stderr: out.stderr, timedOut: out.timedOut ?? false, files: out.files ?? {} })
  } catch {
    return Response.json({ error: 'The Java runner did not answer. Please try again.' }, { status: 504 })
  } finally {
    running.delete(user.id)
  }
}
