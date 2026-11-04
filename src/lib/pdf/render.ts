import 'server-only'
import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { Browser } from 'playwright-core'
import { supabaseServiceRoleKey } from '@/lib/env'

/**
 * PYQ paper PDFs, drawn by a real browser so the maths, code and figures come out exactly as on the site and every
 * link in them can be tapped.
 *
 *   1. Chromium opens the paper's print page on this same server (/pdf-print/<set>, behind a key only the server
 *      knows) and prints it to A4. That is the slow part, a few seconds, so the result is kept on disk, named by
 *      the paper's content: an edit to a question makes a new one, nothing else does.
 *   2. Each download stamps that copy with whose it is (the "Downloaded by" line), which takes milliseconds.
 *
 * One render at a time per server process, and one browser kept warm for a few minutes after the last one, so a
 * burst of downloads does not start a browser each, and a quiet server does not hold one.
 *
 * Settings, all optional: PDF_CHROMIUM (the browser to run; else Playwright's own), PDF_CACHE_DIR (else the system
 * temporary folder), PORT (this server's own port, which the print page is fetched from).
 */

/** Bumped when the PDF's design changes, so copies drawn to the old design are not served. */
const DESIGN_VERSION = 1
const IDLE_CLOSE_MS = 5 * 60_000
const RENDER_TIMEOUT_MS = 90_000

/** The key the print page asks for: derived from the service key, so there is nothing new to configure. */
export function printKey(): string {
  return createHash('sha256').update(`quizspace-pdf-print:${supabaseServiceRoleKey()}`).digest('hex').slice(0, 40)
}

/** What the cached copy is named by: the paper and everything printed from it. */
export function contentKey(setId: string, content: unknown): string {
  const hash = createHash('sha256').update(JSON.stringify(content)).digest('hex').slice(0, 20)
  return `${setId}-v${DESIGN_VERSION}-${hash}`
}

function cacheDir(): string {
  return process.env.PDF_CACHE_DIR || path.join(tmpdir(), 'quizspace-pdf')
}

let browser: Promise<Browser> | null = null
let idleTimer: ReturnType<typeof setTimeout> | null = null
let queue: Promise<unknown> = Promise.resolve()
const inFlight = new Map<string, Promise<Buffer>>()

async function getBrowser(): Promise<Browser> {
  if (idleTimer) clearTimeout(idleTimer)
  if (!browser) {
    browser = import('playwright-core').then(({ chromium }) =>
      chromium.launch({
        executablePath: process.env.PDF_CHROMIUM || undefined,
        args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
      }),
    )
    browser.catch(() => {
      browser = null
    })
  }
  return browser
}

function closeLater() {
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = setTimeout(() => {
    const open = browser
    browser = null
    open?.then((b) => b.close()).catch(() => {})
  }, IDLE_CLOSE_MS)
}

/** Running headers and footers: Chromium draws these on every page, in their own small boxes. */
function footerTemplate(): string {
  return `<div style="width:100%;padding:0 14mm;font-family:Inter,Arial,sans-serif;font-size:7.5pt;color:#78716c;display:flex;justify-content:space-between;">
    <span>Quiz Space by Unknown IITians, quizspacee.com</span>
    <span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span>
  </div>`
}

async function draw(setId: string): Promise<Buffer> {
  const port = process.env.PORT || '3000'
  const url = `http://127.0.0.1:${port}/pdf-print/${setId}?key=${printKey()}`
  const instance = await getBrowser()
  const context = await instance.newContext({ viewport: { width: 900, height: 1200 }, deviceScaleFactor: 1, colorScheme: 'light' })
  try {
    // Only the page and what it is drawn from: no analytics, no visit records, no beacons.
    await context.route('**/*', (route) => {
      const target = route.request().url()
      if (/google-analytics|googletagmanager|doubleclick/.test(target) || /\/api\//.test(target)) return route.abort()
      return route.continue()
    })
    const page = await context.newPage()
    page.setDefaultTimeout(RENDER_TIMEOUT_MS)
    const response = await page.goto(url, { waitUntil: 'networkidle', timeout: RENDER_TIMEOUT_MS })
    if (!response || !response.ok()) throw new Error(`print page answered ${response?.status() ?? 'nothing'}`)
    // Figures below the fold are lazy: load them all, then wait for every picture and the fonts.
    await page.evaluate(async () => {
      for (const img of Array.from(document.images)) img.loading = 'eager'
      await Promise.all(
        Array.from(document.images).map((img) =>
          img.complete ? null : new Promise((resolve) => ((img.onload = resolve), (img.onerror = resolve))),
        ),
      )
      await document.fonts.ready
    })
    await page.waitForLoadState('networkidle')
    const pdf = await page.pdf({
      format: 'A4',
      printBackground: true,
      // The site's type is set for screens; a little smaller reads as print.
      scale: 0.85,
      displayHeaderFooter: true,
      headerTemplate: '<div></div>',
      footerTemplate: footerTemplate(),
      margin: { top: '14mm', bottom: '18mm', left: '14mm', right: '14mm' },
    })
    return Buffer.from(pdf)
  } finally {
    await context.close().catch(() => {})
    closeLater()
  }
}

/** The paper's PDF, before it is stamped: from the disk if this content was drawn before, else drawn now. */
export async function basePdf(setId: string, key: string): Promise<Buffer> {
  const file = path.join(cacheDir(), `${key}.pdf`)
  try {
    return await readFile(file)
  } catch {
    // Not drawn yet.
  }
  const running = inFlight.get(key)
  if (running) return running

  const job = (queue = queue.catch(() => {}).then(() => draw(setId))) as Promise<Buffer>
  inFlight.set(key, job)
  try {
    const pdf = await job
    await mkdir(cacheDir(), { recursive: true })
    const temporary = `${file}.${process.pid}.tmp`
    await writeFile(temporary, pdf)
    await rename(temporary, file)
    return pdf
  } finally {
    inFlight.delete(key)
  }
}

/** Writes whose copy this is at the foot of every page, between the site's name and the page number. */
export async function stamp(pdf: Buffer, line: string): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib')
  const doc = await PDFDocument.load(pdf)
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const size = 7
  for (const page of doc.getPages()) {
    const { width } = page.getSize()
    const textWidth = font.widthOfTextAtSize(line, size)
    page.drawText(line, { x: (width - textWidth) / 2, y: 19, size, font, color: rgb(0.47, 0.44, 0.42) })
  }
  doc.setTitle(doc.getTitle() ?? 'Quiz Space PYQ')
  doc.setAuthor('Quiz Space by Unknown IITians')
  doc.setCreator('quizspacee.com')
  doc.setProducer('Quiz Space')
  return doc.save()
}
