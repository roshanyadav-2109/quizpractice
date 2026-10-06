/**
 * Where browsers send what the site's Content-Security-Policy-Report-Only header would have blocked
 * (deploy/vps/quizspace.caddy, docs/security-headers.md). Nothing is blocked while the policy is in report-only
 * mode; these lines are how the allow-list gets corrected before it is enforced.
 *
 * Open to anyone, so it keeps almost nothing: one log line per report with the policy directive, the blocked
 * address and the page's path (no query string, which can carry tokens), at most MAX_PER_MINUTE a minute per
 * server process, and bodies over MAX_BYTES are refused. It sits outside /api/ on purpose: a page with many
 * violations sends many reports, and the fail2ban api jail must not count a student's browser for that.
 *
 * Read the lines with:  journalctl -u quizspace -u quizspace-b | grep 'csp-report'
 */
const MAX_BYTES = 8 * 1024
const MAX_PER_MINUTE = 300

let windowStart = 0
let inWindow = 0

/** Origin and path only, cut short. */
function clean(value: unknown): string {
  if (typeof value !== 'string') return '-'
  const text = value.slice(0, 300)
  try {
    const url = new URL(text)
    return `${url.origin}${url.pathname}`.slice(0, 200)
  } catch {
    return text.replace(/[\r\n]+/g, ' ').slice(0, 120) // 'inline', 'eval', 'data', 'blob', 'wasm-eval'…
  }
}

interface Violation {
  directive: string
  blocked: string
  page: string
  source: string
}

/** Both report formats: the old {"csp-report": {…}} and the Reporting API's [{ type: 'csp-violation', body: {…} }]. */
function violations(payload: unknown): Violation[] {
  const found: Violation[] = []
  const add = (raw: Record<string, unknown> | undefined) => {
    if (!raw || typeof raw !== 'object') return
    found.push({
      directive: clean(raw['effective-directive'] ?? raw['effectiveDirective'] ?? raw['violated-directive'] ?? raw['violatedDirective']),
      blocked: clean(raw['blocked-uri'] ?? raw['blockedURL'] ?? raw['blockedURI']),
      page: clean(raw['document-uri'] ?? raw['documentURL'] ?? raw['documentURI']),
      source: clean(raw['source-file'] ?? raw['sourceFile']),
    })
  }
  if (Array.isArray(payload)) {
    for (const item of payload.slice(0, 20)) add((item as { body?: Record<string, unknown> })?.body)
  } else if (payload && typeof payload === 'object') {
    add((payload as { 'csp-report'?: Record<string, unknown> })['csp-report'])
  }
  return found
}

export async function POST(request: Request) {
  const length = Number(request.headers.get('content-length') ?? 0)
  if (length > MAX_BYTES) return new Response(null, { status: 413 })

  let text = ''
  try {
    text = await request.text()
  } catch {
    return new Response(null, { status: 400 })
  }
  if (text.length > MAX_BYTES) return new Response(null, { status: 413 })

  let payload: unknown
  try {
    payload = JSON.parse(text)
  } catch {
    return new Response(null, { status: 204 }) // not a report; say nothing useful to whoever sent it
  }

  const now = Date.now()
  if (now - windowStart > 60_000) {
    windowStart = now
    inWindow = 0
  }
  for (const v of violations(payload)) {
    if (inWindow >= MAX_PER_MINUTE) break
    inWindow++
    console.log(`csp-report | ${v.directive} | blocked=${v.blocked} | page=${v.page} | source=${v.source}`)
  }
  return new Response(null, { status: 204 })
}
