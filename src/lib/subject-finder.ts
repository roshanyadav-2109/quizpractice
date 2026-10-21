import 'server-only'
import { paths, programSlug } from '@/lib/seo/paths'
import { getBrowseTree, getCatalogueCounts, getQualifierSubjectIds } from '@/lib/queries'
import { getWeekwise, weekwisePaths } from '@/lib/weekwise'
import { courseHref, inBranch, sharedCourseSlugs } from '@/lib/branches'
import type { FinderProgram } from '@/components/site/SubjectFinder'

/** The weeks of a course the Qualifier covers. */
export const QUALIFIER_WEEKS = 4

/**
 * Every programme as the subject finder shows it: the Qualifier stage first,
 * then each level with the subjects that have papers. Built from shared,
 * cookie-free caches, so the /subjects page and the programme and level pages
 * that open on it can all be rendered once for everyone.
 */
// Shared courses too: Management's Foundation lists the Data Science courses it takes, as its menu does.
export async function getFinderPrograms(): Promise<FinderProgram[]> {
  const [tree, counts, qualifierIds, weekwise, sharedSlugs] = await Promise.all([getBrowseTree({ shared: true }), getCatalogueCounts(), getQualifierSubjectIds(), getWeekwise(), sharedCourseSlugs()])
  // A subject with Week-wise questions offers them beside its PYQs; the other ways of practising are added here the same way.
  const weeksOf = new Map(weekwise.map((entry) => [entry.subject.slug, entry.weeks]))
  // A course two branches both take is opened through the branch the visitor is in, so its page shows that branch.
  const through = (href: string, slug: string, branch: string) => (sharedSlugs.has(slug) ? inBranch(href, branch) : href)
  // The branch a shared course belongs to is the first one that lists it; the others get the course's own page in their name.
  const own = new Map<string, string>()
  for (const program of tree) for (const level of program.levels) for (const subject of level.subjects) if (!own.has(subject.slug)) own.set(subject.slug, programSlug(program))
  const subjectLink = (slug: string, branch: string, level: string) => courseHref(sharedSlugs, branch, own.get(slug) ?? branch, level, slug)
  const modesOf = (slug: string, branch: string, level: string) =>
    weeksOf.has(slug)
      ? [
          { label: 'PYQs', href: subjectLink(slug, branch, level) },
          { label: 'Week-wise', href: through(weekwisePaths.hub(slug), slug, branch) },
        ]
      : undefined
  // The Qualifier covers the first four weeks of a course, so only a course with one of those weeks shows Week-wise there.
  const qualifierModesOf = (slug: string, branch: string) =>
    weeksOf.get(slug)?.some((week) => week.weekNo <= QUALIFIER_WEEKS)
      ? [
          { label: 'PYQs', href: through(paths.subjectExam(slug, 'qualifier'), slug, branch) },
          { label: 'Week-wise', href: through(weekwisePaths.hub(slug), slug, branch) },
        ]
      : undefined

  return tree.map((program) => ({
    id: program.id,
    slug: program.slug,
    name: program.name,
    shortName: program.short_name,
    levels: [
      // The qualifier, the stage before Foundation, first: the branch's
      // subjects that have qualifier papers, opening on those papers.
      {
        id: `${program.id}-qualifier`,
        slug: 'qualifier',
        name: 'Qualifier',
        virtual: true,
        subjects: program.levels.flatMap((level) =>
          level.subjects
            .filter((subject) => qualifierIds.has(subject.id))
            .map((subject) => ({
              id: subject.id,
              slug: subject.slug,
              href: through(paths.subjectExam(subject.slug, 'qualifier'), subject.slug, programSlug(program)),
              name: subject.name,
              code: subject.code,
              aliases: subject.aliases,
              hasProgramming: subject.has_programming,
              paperCount: counts.bySubject.get(subject.id)?.papers ?? 0,
              questionCount: counts.bySubject.get(subject.id)?.questions ?? 0,
              modes: qualifierModesOf(subject.slug, programSlug(program)),
            })),
        ),
      },
      ...program.levels.map((level) => ({
        id: level.id,
        slug: level.slug,
        name: level.name,
        // A subject with no papers is nothing to practise, so it is not listed.
        // Its page still resolves, so links and search to it keep working.
        subjects: level.subjects.flatMap((subject) => {
          const count = counts.bySubject.get(subject.id)
          if (!count || count.papers === 0) return []
          return [
            {
              id: subject.id,
              slug: subject.slug,
              name: subject.name,
              code: subject.code,
              aliases: subject.aliases,
              hasProgramming: subject.has_programming,
              paperCount: count.papers,
              questionCount: count.questions,
              href: sharedSlugs.has(subject.slug) ? subjectLink(subject.slug, programSlug(program), level.slug) : undefined,
              modes: modesOf(subject.slug, programSlug(program), level.slug),
            },
          ]
        }),
      })),
    ],
  }))
}

/** The level a programme opens on: the one asked for, else the first real level (Foundation), not the Qualifier stage. */
export function openingLevel(program: FinderProgram | undefined, requested?: string | null): string {
  const stocked = program?.levels.filter((level) => level.subjects.length > 0) ?? []
  return (stocked.find((level) => level.slug === requested) ?? stocked.find((level) => !level.virtual) ?? stocked[0])?.slug ?? ''
}
