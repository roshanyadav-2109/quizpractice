import 'server-only'
import { timingSafeEqual } from 'node:crypto'
import { printKey } from './render'

/**
 * Whether a request came from this server itself with the print key: the routes that draw PDFs ahead of any download
 * (/api/pdf-prepare, used by deploy/vps/pdf/make-all.py) answer nothing else. Caddy sets X-Real-IP on every request it
 * passes on, so a request carrying one came from outside this machine.
 */
export function fromThisServer(request: Request): boolean {
  if (request.headers.get('x-real-ip')) return false
  const given = Buffer.from(request.headers.get('x-pdf-key') ?? '')
  const wanted = Buffer.from(printKey())
  return given.length === wanted.length && timingSafeEqual(given, wanted)
}
