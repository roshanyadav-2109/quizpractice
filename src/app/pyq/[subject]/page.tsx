import type { Metadata } from 'next'
import { titles } from '@/lib/seo/titles'
import { pageMetadata } from '@/lib/seo/metadata'
import { listOf, plural, shortName, yearSpan } from '@/lib/seo/names'
import { getSeoCatalogue } from '@/lib/seo/catalogue'
import { permanentRedirect } from 'next/navigation'
import { homeBranchPath } from '@/lib/branches'
import { SubjectHubView, load } from '@/components/catalogue/SubjectHubView'

/** Rendered once, served to everyone from the CDN, refreshed within the hour. */
export const revalidate = 3600

type Params = Promise<{ subject: string }>

/** Every subject with papers is built ahead; one added later is built on its first visit. */
export async function generateStaticParams() {
  const { subjects } = await getSeoCatalogue()
  return subjects.filter((node) => node.paperCount > 0).map((node) => ({ subject: node.subject.slug }))
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const data = await load((await params).subject)
  if (!data) return { title: 'Subject not found', robots: { index: false } }
  const { subject } = data.node
  const short = shortName(subject)
  const exams = data.node.exams.map((exam) => exam.examType.name)
  return pageMetadata({
    title: titles.subject(subject, data.node.exams.map((exam) => exam.examType)),
    description: `${plural(data.node.paperCount, `IITM BS ${short} PYQ`)} with solutions: ${listOf(exams)} papers, ${yearSpan(
      data.node.years,
    )}, with answer keys and free mock tests for ${subject.name} after a Google sign-in.`,
    path: data.node.path,
  })
}

/**
 * A subject, laid out as the site always had it: the title with the
 * subject's art and how many are practising it, then a block for each exam to
 * open. Under that, the reading half — what the subject's papers are, each
 * exam's papers as a table, questions answered, related subjects — for
 * students who scroll and for search engines. The page never reads the
 * session, so it is one copy for everyone from the CDN.
 */
/**
 * A subject, laid out as the site always had it: the title with the
 * subject's art and how many are practising it, then a block for each exam to
 * open. Under that, the reading half — what the subject's papers are, each
 * exam's papers as a table, questions answered, related subjects — for
 * students who scroll and for search engines. The page never reads the
 * session, so it is one copy for everyone from the CDN.
 */
export default async function SubjectHub({ params }: { params: Params }) {
  const slug = (await params).subject
  // A course two or more branches take lives at a page in each branch (/program/<branch>/<level>/<course>); this old address goes to its first branch's.
  const home = await homeBranchPath(slug)
  if (home) permanentRedirect(home)
  return <SubjectHubView slug={slug} />
}
