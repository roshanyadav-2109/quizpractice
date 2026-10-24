import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const dynamic = 'force-dynamic'

/**
 * For the load balancer in front of the app copies (deploy/vps/quizspace.caddy) and the deploy's checks. It answers at once and reads
 * nothing from the database, so a copy is taken out of rotation only when the copy itself is down or stuck, never because Supabase is
 * slow (that would take every copy out at once). The build id lets a deploy confirm that the copies on both machines run one release.
 */
const build = (() => {
  try {
    return readFileSync(join(process.cwd(), '.next', 'BUILD_ID'), 'utf8').trim()
  } catch {
    return 'unknown'
  }
})()

export function GET() {
  return Response.json({ ok: true, build }, { headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } })
}
