/**
 * Turns the REAL production Caddy file (deploy/vps/quizspace.caddy) into one that runs on this machine, with the smallest change
 * that makes it start: a local port instead of the public host name, one upstream (a local `next start`), no log file, a local
 * folder for the static pool, and no automatic HTTPS. Everything else (the origin lock, the visitor-address headers, the cache
 * policy) is the production text, so what the tests see is what the server would do.
 *
 *   npx tsx scripts/cloudflare/caddy-local.mts --port 8080 --upstream 3999 --pool /tmp/pool > /tmp/Caddyfile
 *   caddy run --config /tmp/Caddyfile --adapter caddyfile
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const REAL_CADDYFILE = fileURLToPath(new URL('../../deploy/vps/quizspace.caddy', import.meta.url))

export function localCaddyfile(real: string, options: { port: number; upstream: number | number[]; pool: string }): string {
  let text = real
  const must = (pattern: RegExp | string, replacement: string, what: string) => {
    const before = text
    text = typeof pattern === 'string' ? text.split(pattern).join(replacement) : text.replace(pattern, replacement)
    if (text === before) throw new Error(`deploy/vps/quizspace.caddy no longer has what this script rewrites (${what}); update scripts/cloudflare/caddy-local.mts`)
  }
  must('quizspace.unknowniitians.com {', `:${options.port} {`, 'the site address')
  must(/\tlog \{[\s\S]*?\n\t\}\n/, '\tlog {\n\t\toutput discard\n\t\tformat json\n\t}\n', 'the access log block')
  const upstreams = ([] as number[]).concat(options.upstream).map((port) => `127.0.0.1:${port}`).join(' ')
  must(/reverse_proxy 127\.0\.0\.1:3100 127\.0\.0\.1:3101 \{/, `reverse_proxy ${upstreams} {`, 'the upstream')
  must('/srv/quizspace-static-pool', options.pool, 'the static pool folder')
  return `{\n\tauto_https off\n\tadmin off\n}\n${text}`
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = (name: string, fallback: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback
  process.stdout.write(localCaddyfile(readFileSync(REAL_CADDYFILE, 'utf8'), { port: Number(arg('port', '8080')), upstream: Number(arg('upstream', '3999')), pool: arg('pool', '/tmp/quizspace-pool') }))
}
