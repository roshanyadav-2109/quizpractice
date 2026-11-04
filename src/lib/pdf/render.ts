import 'server-only'
import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { Browser } from 'playwright-core'
import { PDFDocument, PDFString, StandardFonts, rgb, type PDFPage } from 'pdf-lib'
import { supabaseServiceRoleKey } from '@/lib/env'
import { PDF_HEADER_SOCIALS, PDF_LINKS } from './brand'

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
 * temporary folder).
 */

/** Bumped when the PDF's design changes, so copies drawn to the old design are not served. */
const DESIGN_VERSION = 2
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

/** Where the drawn copies are kept (one folder for every copy of the app on a machine). */
export function cacheDir(): string {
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

const MM = 72 / 25.4
const GREY = { r: 0.47, g: 0.44, b: 0.42 }

/** A tappable area on a page that opens an address. */
function addLink(doc: PDFDocument, page: PDFPage, rect: [number, number, number, number], url: string) {
  const annotation = doc.context.register(
    doc.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: rect,
      Border: [0, 0, 0],
      A: { Type: 'Action', S: 'URI', URI: PDFString.of(url) },
    }),
  )
  page.node.addAnnot(annotation)
}

/**
 * The running parts, drawn onto Chromium's pages: the channel logos across the top of every page after the first
 * (the first has the full header), and at the foot the site's address on the left and the page number on the
 * right. Drawn here rather than by Chromium's own header and footer, whose links cannot be tapped.
 */
async function decorate(pdf: Uint8Array, icons: { url: string; png: Buffer }[]): Promise<Buffer> {
  const doc = await PDFDocument.load(pdf)
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const images = await Promise.all(icons.map(async (icon) => ({ url: icon.url, image: await doc.embedPng(icon.png) })))
  const pages = doc.getPages()
  const colour = rgb(GREY.r, GREY.g, GREY.b)
  const site = PDF_LINKS.practice.replace(/^https?:\/\//, '')
  pages.forEach((page, index) => {
    const { width, height } = page.getSize()
    const left = 14 * MM
    const right = width - 14 * MM

    if (index > 0 && images.length) {
      const size = 13
      const gap = 7
      let x = right - images.length * size - (images.length - 1) * gap
      const y = height - 8 * MM - size
      for (const { url, image } of images) {
        page.drawImage(image, { x, y, width: size, height: size })
        if (url) addLink(doc, page, [x, y, x + size, y + size], url)
        x += size + gap
      }
    }

    const y = 8 * MM
    const size = 7.5
    page.drawText(site, { x: left, y, size, font, color: colour })
    addLink(doc, page, [left, y - 2, left + font.widthOfTextAtSize(site, size), y + size], PDF_LINKS.practice)
    const number = `Page ${index + 1} of ${pages.length}`
    page.drawText(number, { x: right - font.widthOfTextAtSize(number, size), y, size, font, color: colour })
  })
  return Buffer.from(await doc.save())
}

async function draw(setId: string): Promise<Buffer> {
  // This server's own address, as Next recorded it when it started listening (start-server.js): 127.0.0.1 on
  // Hostinger, the private network address on Oracle, which does not listen on 127.0.0.1.
  const origin = process.env.__NEXT_PRIVATE_ORIGIN || `http://127.0.0.1:${process.env.PORT || '3000'}`
  const url = `${origin}/pdf-print/${setId}?key=${printKey()}`
  const instance = await getBrowser()
  // Three device pixels to the CSS pixel, so the channel logos photographed for the header stay sharp.
  const context = await instance.newContext({ viewport: { width: 900, height: 1200 }, deviceScaleFactor: 3, colorScheme: 'light' })
  try {
    // Only the page and what it is drawn from: no analytics, no visit records, no beacons.
    await context.route('**/*', (route) => {
      const target = route.request().url()
      if (/google-analytics|googletagmanager|doubleclick/.test(target) || /\/api\//.test(target)) return route.abort()
      return route.continue()
    })
    const page = await context.newPage()
    page.setDefaultTimeout(RENDER_TIMEOUT_MS)
    const response = await page.goto(url, { waitUntil: 'load', timeout: RENDER_TIMEOUT_MS })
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
    // Anything still arriving (a late figure): a short wait, not an endless one.
    await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {})
    // The run that draws every paper ahead of time (PDF_STRICT_IMAGES=1, deploy/vps/pdf/make-all.py) refuses a copy
    // with a picture missing, which would otherwise stay missing for as long as the paper is unchanged, and tries the
    // paper again later. A download still takes the copy as it comes.
    if (process.env.PDF_STRICT_IMAGES === '1') {
      const missing = await page.evaluate(() =>
        Array.from(document.images)
          .filter((img) => img.currentSrc && (!img.complete || img.naturalWidth === 0))
          .map((img) => img.currentSrc),
      )
      if (missing.length) throw new Error(`${missing.length} image(s) did not load: ${missing.slice(0, 3).join(' ')}`)
    }
    const icons: { url: string; png: Buffer }[] = []
    // Each logo carries the link chosen for this paper's branch, level or subject (src/lib/pdf/links.ts).
    for (const { network } of PDF_HEADER_SOCIALS) {
      const icon = page.locator(`#pdf-icon-${network}`)
      if (!(await icon.count())) continue
      const link = (await icon.getAttribute('data-url')) ?? ''
      if (link) icons.push({ url: link, png: await icon.screenshot({ omitBackground: false }) })
    }
    const pdf = await page.pdf({
      format: 'A4',
      printBackground: true,
      // The site's type is set for screens; a little smaller reads as print.
      scale: 0.85,
      margin: { top: '14mm', bottom: '16mm', left: '14mm', right: '14mm' },
    })
    return await decorate(pdf, icons)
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

/** Writes whose copy this is at the foot of every page, between the site's address and the page number. */
export async function stamp(pdf: Buffer, line: string): Promise<Uint8Array> {
  const doc = await PDFDocument.load(pdf)
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const size = 7.5
  for (const page of doc.getPages()) {
    const { width } = page.getSize()
    page.drawText(line, { x: (width - font.widthOfTextAtSize(line, size)) / 2, y: 8 * MM, size, font, color: rgb(GREY.r, GREY.g, GREY.b) })
  }
  doc.setAuthor('Quiz Space by Unknown IITians')
  doc.setCreator('quizspacee.com')
  doc.setProducer('Quiz Space')
  return doc.save()
}
