import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/**
 * A "public content changed" signal that every copy of the app on this machine can see.
 *
 * The site runs as two copies of the app (ports 3100 and 3101) from one release folder. Some things are held in each copy's own memory
 * for a minute (the taxonomy, the paper list: see memoise). When staff or a teacher change something, `refresh()` can only clear the
 * copy that handled the request, so the other copy went on answering from its memory for up to a minute. That was a small delay while
 * pages were rebuilt for each visit, and it would become a long one once a cache in front keeps what the app answers: the cache would
 * fetch the old page from the copy that had not noticed, and keep it.
 *
 * So `refresh()` writes a new value into a small file in the release's own cache folder, which both copies share, and every memory copy
 * compares that value with the one it loaded under. The file is read at most four times a second per copy.
 */
const file = () => process.env.CONTENT_VERSION_FILE || join(process.cwd(), '.next', 'cache', 'qs-content-version')

const CHECK_EVERY_MS = 250
let checkedAt = Number.NEGATIVE_INFINITY
let current = ''

/** The current value; changes whenever any copy calls bumpContentVersion(). Empty when nothing was ever changed. */
export function contentVersion(now = Date.now()): string {
  if (now - checkedAt < CHECK_EVERY_MS) return current
  checkedAt = now
  try {
    current = readFileSync(/* turbopackIgnore: true */ file(), 'utf8')
  } catch {
    current = ''
  }
  return current
}

/** Tells every copy of the app that public content changed. Never throws: a full disk must not stop a teacher saving. */
export function bumpContentVersion(): void {
  try {
    const target = file()
    mkdirSync(/* turbopackIgnore: true */ dirname(target), { recursive: true })
    const value = `${Date.now()}-${process.pid}-${Math.random().toString(36).slice(2, 8)}`
    const temporary = `${target}.${process.pid}.tmp`
    writeFileSync(/* turbopackIgnore: true */ temporary, value)
    renameSync(/* turbopackIgnore: true */ temporary, /* turbopackIgnore: true */ target) // appears whole or not at all
    current = value
    checkedAt = Date.now()
  } catch {
    // The signal is lost; each copy still refreshes its memory when its minute is up.
  }
}
