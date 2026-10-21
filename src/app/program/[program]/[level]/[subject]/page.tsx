import { notFound, permanentRedirect } from 'next/navigation'
import type { Metadata } from 'next'
import { titles } from '@/lib/seo/titles'
import { getSeoCatalogue } from '@/lib/seo/catalogue'
import { pageMetadata } from '@/lib/seo/metadata'
import { listOf, plural, shortName, yearSpan } from '@/lib/seo/names'
import { paths } from '@/lib/seo/paths'
import { branchCoursePages, subjectFrames } from '@/lib/branches'
import { SubjectHubView } from '@/components/catalogue/SubjectHubView'

/** A course two branches both take, in the branch that is not its own: /program/aeronautics/foundation/estc. */
export const revalidate = 3600

type Params = Promise<{ program: string; level: string; subject: string }>

export async function generateStaticParams() {
  return (await branchCoursePages()).map(({ program, level, subject }) => ({ program, level, subject }))
}

/** The branch page, or null: not a course that branch takes at that level, or no papers. A course's own branch goes to its usual page. */
async function resolve({ program, level, subject }: { program: string; level: string; subject: string }) {
  const catalogue = await getSeoCatalogue()
  const node = catalogue.subjectBySlug.get(subject)
  if (!node || node.paperCount === 0) return null
  const frames = await subjectFrames(subject)
  const frame = frames.find((candidate) => candidate.slug === program && candidate.levelPath === paths.level(program, level))
  if (!frame) return null
  if (frames[0].slug === program) return { node, frame, own: true as const }
  return { node, frame, own: false as const }
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const given = await params
  const found = await resolve(given)
  if (!found || found.own) return { title: 'Subject not found', robots: { index: false } }
  const { subject } = found.node
  const short = shortName(subject)
  const exams = found.node.exams.map((exam) => exam.examType.name)
  const path = paths.branchSubject(given.program, given.level, subject.slug)
  return pageMetadata({
    title: titles.subjectInBranch(subject, found.node.exams.map((exam) => exam.examType), found.frame.label),
    description: `${plural(found.node.paperCount, `IITM BS ${short} PYQ`)} with solutions for the ${found.frame.name} programme: ${listOf(exams)} papers, ${yearSpan(
      found.node.years,
    )}, with answer keys and free mock tests for ${subject.name} after a Google sign-in.`,
    path,
    image: `${found.node.path}/opengraph-image`,
  })
}

export default async function BranchSubject({ params }: { params: Params }) {
  const given = await params
  const found = await resolve(given)
  if (!found) notFound()
  if (found.own) permanentRedirect(found.node.path)
  return <SubjectHubView slug={given.subject} branch={{ program: given.program, level: given.level }} />
}
