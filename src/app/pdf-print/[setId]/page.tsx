import { timingSafeEqual } from 'node:crypto'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import Image from 'next/image'
import { getSeoCatalogue, type PaperEntry } from '@/lib/seo/catalogue'
import { getSetContext } from '@/lib/queries'
import { shortName, sittingDate } from '@/lib/seo/names'
import { PDF_HEADER_SOCIALS, PDF_LINKS, isPdfExam } from '@/lib/pdf/brand'
import { linksForPaper, type PaperLinks } from '@/lib/pdf/links'
import { SocialLogo } from '@/components/site/SocialLogo'
import { printKey } from '@/lib/pdf/render'
import { QuestionWithAnswer } from '@/components/question/QuestionWithAnswer'
import { BrandLogo } from '@/components/site/Brand'
import { ArrowUpRight } from '@/components/ui/icons'

/**
 * A PYQ paper laid out for its PDF: the paper with every correct option marked, and under each question a link to
 * its full solution on the site. Only the server's own browser opens this page (src/lib/pdf/render.ts), with a key
 * nobody else has; without it the page does not exist. Students get the PDF from /api/pdf/<set>.
 */
export const dynamic = 'force-dynamic'

type Params = Promise<{ setId: string }>
type SearchParams = Promise<{ key?: string }>

function keyMatches(given: string | undefined): boolean {
  if (!given) return false
  const expected = Buffer.from(printKey())
  const actual = Buffer.from(given)
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

function paperName(paper: PaperEntry): string {
  return `${shortName(paper.subject)} ${paper.examType.name} ${sittingDate(paper.sessionDate)}${
    paper.setsInSitting > 1 ? ` Set ${paper.setCode}` : ''
  }`
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { setId } = await params
  const paper = (await getSeoCatalogue()).paperBySetId.get(setId)
  return {
    title: { absolute: paper ? `${paperName(paper)} PYQ with answer key | Quiz Space` : 'Quiz Space PYQ' },
    robots: { index: false, follow: false },
  }
}

/**
 * A faint diagonal "quizspacee.com" tiled over every page (a fixed element repeats on each printed page), so a screenshot
 * of any part of a page, not only the header, still says where the question came from.
 */
const TILE = encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="340" height="230"><text x="170" y="115" text-anchor="middle" font-family="Arial, sans-serif" font-size="24" font-weight="700" fill="#0f172a" fill-opacity="0.075" transform="rotate(-28 170 115)">quizspacee.com</text></svg>`,
)

const LINK = 'flex items-center justify-between gap-3 rounded-[6px] border border-rule px-3.5 py-2.5 no-underline'

function Links({ telegram }: { telegram: string }) {
  return (
    <div className={`grid gap-2 ${telegram ? 'grid-cols-3' : 'grid-cols-2'}`}>
      {telegram ? (
        <a href={telegram} className={LINK}>
          <span className="flex items-center gap-2">
            <SocialLogo network="telegram" size={22} />
            <span>
              <span className="block text-[9pt] font-semibold text-ink">Join us on Telegram</span>
              <span className="block text-[8pt] text-ink-muted">New papers and updates</span>
            </span>
          </span>
          <ArrowUpRight size={14} aria-hidden="true" className="shrink-0 text-ink-faint" />
        </a>
      ) : null}
      <a href={PDF_LINKS.notes} className={LINK}>
        <span className="flex items-center gap-2">
          <Image src="/brand/unknown-iitians.png" alt="" width={22} height={22} unoptimized className="h-[22px] w-[22px] rounded-full" />
          <span>
            <span className="block text-[9pt] font-semibold text-ink">Notes for every course</span>
            <span className="block text-[8pt] text-ink-muted">unknowniitians.com</span>
          </span>
        </span>
        <ArrowUpRight size={14} aria-hidden="true" className="shrink-0 text-ink-faint" />
      </a>
      <a href={PDF_LINKS.practice} className={LINK}>
        <span className="flex items-center gap-2">
          <Image src="/brand/quizspace-mark.webp" alt="" width={22} height={22} unoptimized className="h-[22px] w-[22px]" />
          <span>
            <span className="block text-[9pt] font-semibold text-ink">More practice questions</span>
            <span className="block text-[8pt] text-ink-muted">quizspacee.com</span>
          </span>
        </span>
        <ArrowUpRight size={14} aria-hidden="true" className="shrink-0 text-ink-faint" />
      </a>
    </div>
  )
}

export default async function PdfPrintPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const [{ setId }, { key }] = await Promise.all([params, searchParams])
  if (!keyMatches(key)) notFound()

  const paper = (await getSeoCatalogue()).paperBySetId.get(setId)
  if (!paper || !isPdfExam(paper.examType.slug)) notFound()
  const context = await getSetContext(setId, { includeAnswers: true })
  if (!context || context.questions.length === 0) notFound()

  const links: PaperLinks = await linksForPaper({ programId: paper.program.id, levelId: paper.level.id, subjectId: paper.subject.id })
  const questions = context.questions
  const marks = paper.totalMarks ?? questions.reduce((sum, question) => sum + Number(question.marks || 0), 0)
  const facts = [
    `${questions.length} questions`,
    marks ? `${marks} marks` : null,
    paper.durationMinutes ? `${paper.durationMinutes} minutes` : null,
  ].filter(Boolean)
  const solution = (number: number) => `${PDF_LINKS.practice}/practice/${setId}?mode=learning&q=${number}&utm_source=pyq-pdf`

  return (
    <div id="pdf-root" className="bg-white text-ink">
      {/* Only this page, on white: the site's header, footer, banners and pop-ups stay off the paper. */}
      <style>{`
        @page { size: A4; }
        html, body { background: #fff !important; }
        body > *:not(main) { display: none !important; }
        .pdf-question li, .pdf-question h2, .pdf-keep { break-inside: avoid; }
        .pdf-question img { max-height: 110mm; }
        @media print { .pdf-icons { display: none !important; } }
        .pdf-mark { position: fixed; inset: 0; z-index: 50; pointer-events: none; background-image: url("data:image/svg+xml,${TILE}"); background-repeat: repeat; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      `}</style>
      <div className="pdf-mark" aria-hidden="true" />

      {/* The channel logos, photographed by the renderer for the header of every page after the first. Not printed here. */}
      <div className="pdf-icons flex gap-2 bg-white p-1">
        {PDF_HEADER_SOCIALS.map(({ network }) => (
          <span key={network} id={`pdf-icon-${network}`} data-url={links[network]} className="inline-block bg-white p-[2px]">
            <SocialLogo network={network} size={24} />
          </span>
        ))}
      </div>

      <header className="flex items-center justify-between border-b border-rule pb-3">
        <BrandLogo />
        <span className="flex items-center gap-1.5 text-[8.5pt] text-ink-muted">
          A product by
          <Image src="/brand/unknown-iitians.png" alt="" width={18} height={18} unoptimized className="h-[18px] w-[18px] rounded-full" />
          <span className="font-medium text-ink">Unknown IITians</span>
        </span>
      </header>

      <section className="mt-5">
        <p className="text-[8.5pt] font-medium tracking-[0.06em] text-accent uppercase">Previous year paper with answer key</p>
        <h1 className="mt-1 text-[20pt] leading-tight font-semibold tracking-[-0.01em] text-ink">{paperName(paper)}</h1>
        {paper.officialTitle ? <p className="mt-1 text-[8.5pt] text-ink-faint">{paper.officialTitle}</p> : null}
        <p className="mt-2 text-[9.5pt] text-ink-muted">{facts.join(', ')}</p>
      </section>

      <section className="mt-4">
        <Links telegram={links.telegram} />
        <p className="mt-3 rounded-[6px] bg-correct-soft px-3.5 py-2 text-[8.5pt] text-ink">
          The correct options are marked in green. Tap <span className="font-semibold">See the solution</span> under a question to open its
          full worked solution on Quiz Space.
        </p>
      </section>

      <div className="mt-5 flex flex-col gap-5">
        {questions.map((question) => (
          <section key={question.id} className="pdf-question rounded-[6px] border border-rule px-4 py-3.5">
            <p className="mb-2 flex items-center justify-end gap-1.5 text-[8pt] font-medium text-ink-faint">
              <Image src="/brand/quizspace-mark.webp" alt="" width={14} height={14} unoptimized className="h-[14px] w-[14px]" />
              Quiz Space, quizspacee.com
            </p>
            <QuestionWithAnswer question={question} />
            <a
              href={solution(question.number)}
              className="mt-3 inline-flex items-center gap-1.5 rounded-[6px] bg-ink px-3 py-1.5 text-[8.5pt] font-medium text-surface no-underline"
            >
              See the solution on Quiz Space
              <ArrowUpRight size={12} aria-hidden="true" />
            </a>
          </section>
        ))}
      </div>

      <section className="pdf-keep mt-6 rounded-[6px] bg-accent-soft px-4 py-4">
        <h2 className="text-[12pt] font-semibold text-ink">Sit this paper as a timed mock test</h2>
        <p className="mt-1 text-[9pt] text-ink-muted">
          The real exam screen, the clock and your score, free on{' '}
          <a href={`${PDF_LINKS.practice}/paper/${setId}?utm_source=pyq-pdf`} className="font-medium text-ink underline">
            quizspacee.com
          </a>
          .
        </p>
        <div className="mt-3">
          <Links telegram={links.telegram} />
        </div>
      </section>
    </div>
  )
}
