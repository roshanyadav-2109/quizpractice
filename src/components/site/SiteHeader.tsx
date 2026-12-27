import Link from 'next/link'
import { paths, programSlug } from '@/lib/seo/paths'
import { examLabel, isOppe } from '@/lib/seo/names'
import {
  getBrowseTree,
  getCatalogueCounts,
  getExamTypes,
  getPaperIndex,
  getQualifierSubjectIds,
  type PaperIndexRow,
  type ProgramWithLevels,
} from '@/lib/queries'
import { isSupabaseConfigured } from '@/lib/env'
import { artFor } from '@/lib/art'
import { termsOf } from '@/lib/terms'
import { getWeekwise, weekwisePaths } from '@/lib/weekwise'
import { getPyqWeeks, pyqPath } from '@/lib/weekwise-pyq'
import { getOppeExtra, oppeExtraPaths } from '@/lib/oppe-extra'
import { getImportant, importantPaths, type ImportantEntry } from '@/lib/important'
import { QUALIFIER_WEEKS } from '@/lib/subject-finder'
import { courseHref, inBranch, sharedCourseSlugs } from '@/lib/branches'
import { SHELL } from '@/components/site/Page'
import { BrandLogo } from '@/components/site/Brand'
import { MagnifyingGlass } from '@/components/ui/icons'
import type { ExamType } from '@/types/db'
import { MegaNav, MobileMenu, type MenuDetail, type MenuItem } from './MegaNav'
import { AccountSlot } from './AccountSlot'
import { ThemeToggle } from './ThemeToggle'
import { HeaderShell } from '@/components/site/HeaderShell'
import { SITE } from '@/lib/seo/site'

/**
 * The navigation: the logo, each programme as a menu that opens onto its
 * levels and subjects, the exams as a menu that opens onto the branches and
 * terms each was sat in, then search and the account.
 *
 * The menus only offer what has papers, and a programme or exam with none is
 * left out altogether — a menu full of dead ends is worse than a short one.
 */
export async function SiteHeader() {
  const sharedSlugs = isSupabaseConfigured ? await sharedCourseSlugs() : new Set<string>()
  // A course two branches both take is opened through the branch whose menu it is in.
  const through = (href: string, slug: string, branch: string) => (sharedSlugs.has(slug) ? inBranch(href, branch) : href)
  const [tree, counts, examTypes, index, qualifierIds] = isSupabaseConfigured
    ? await Promise.all([
        // Shared courses too: Management's menu lists the Data Science foundation courses it takes.
        getBrowseTree({ shared: true }),
        getCatalogueCounts(),
        getExamTypes(),
        getPaperIndex(),
        getQualifierSubjectIds(),
      ])
    : [[], null, [], [], new Set<string>()]

  // What can be done with a subject, beyond its page: its PYQs with each exam it has, its Week-wise questions with each week.
  // A new way of practising is one more entry here and shows in every subject that has it.
  const weekwise = new Map((isSupabaseConfigured ? await getWeekwise() : []).map((entry) => [entry.subject.slug, entry.weeks]))
  const pyqWeeks = isSupabaseConfigured ? await getPyqWeeks().catch(() => new Map<string, number[]>()) : new Map<string, number[]>()
  const pyqDetail = (slug: string, branch: string, only?: number): MenuDetail[] => {
    const weeks = (pyqWeeks.get(slug) ?? []).filter((weekNo) => only === undefined || weekNo <= only)
    return weeks.length
      ? [{ heading: 'Week-wise PYQ', href: through(pyqPath(slug), slug, branch), links: weeks.map((weekNo) => ({ href: through(pyqPath(slug, { week: weekNo }), slug, branch), title: `Week ${weekNo}`, icon: `/weekwise/week-${weekNo}.png` })) }]
      : []
  }
  const important = new Map((isSupabaseConfigured ? await getImportant() : []).map((entry) => [entry.subject.slug, entry.exams]))
  const importantDetail = (slug: string, branch: string, exams: ImportantEntry[]): MenuDetail[] =>
    exams.length
      ? [{ heading: 'Important questions', href: through(importantPaths.hub(slug), slug, branch), links: exams.map((entry) => ({ href: through(importantPaths.exam(slug, entry.exam), slug, branch), title: entry.examName, icon: artFor('exams', entry.exam) })) }]
      : []
  const extra = new Map((isSupabaseConfigured ? await getOppeExtra() : []).map((entry) => [entry.subject.slug, entry.topics]))
  const extraDetail = (slug: string, branch: string): MenuDetail[] => {
    const topics = extra.get(slug) ?? []
    return topics.length
      ? [{ heading: 'OPPE extra questions', href: through(oppeExtraPaths.hub(slug), slug, branch), links: topics.map((topic) => ({ href: paths.practice(topic.setId, 'learning'), title: topic.topic })) }]
      : []
  }
  const examsOf = new Map<string, Set<string>>()
  for (const row of index) examsOf.set(row.subject_id, (examsOf.get(row.subject_id) ?? new Set()).add(row.exam_type_id))
  const detailOf = (subject: { id: string; slug: string }, branch: string, levelSlug: string): MenuDetail[] => {
    // The Qualifier is the stage before Foundation, with its own column in the menu: it is not one of a level's exams.
    const exams = examTypes.filter((exam) => exam.slug !== 'qualifier' && examsOf.get(subject.id)?.has(exam.id))
    const weeks = weekwise.get(subject.slug) ?? []
    return [
      ...(exams.length
        ? [{ heading: 'PYQs', href: courseHref(sharedSlugs, branch, levelSlug, subject.slug), links: exams.map((exam) => ({ href: through(paths.subjectExam(subject.slug, exam.slug), subject.slug, branch), title: exam.name, icon: artFor('exams', exam.slug) })) }]
        : []),
      ...(weeks.length
        ? [{ heading: 'Week-wise Practice Questions', href: through(weekwisePaths.hub(subject.slug), subject.slug, branch), links: weeks.map((week) => ({ href: through(weekwisePaths.week(subject.slug, week.weekNo), subject.slug, branch), title: `Week ${week.weekNo}`, icon: `/weekwise/week-${week.weekNo}.png` })) }]
        : []),
      ...pyqDetail(subject.slug, branch),
      ...importantDetail(subject.slug, branch, (important.get(subject.slug) ?? []).filter((entry) => entry.exam !== 'qualifier')),
      ...extraDetail(subject.slug, branch),
    ]
  }

  // The Qualifier covers the first four weeks of a course: its menu offers the qualifier papers and only those weeks.
  const qualifierDetailOf = (subject: { slug: string }, branch: string): MenuDetail[] => {
    const weeks = (weekwise.get(subject.slug) ?? []).filter((week) => week.weekNo <= QUALIFIER_WEEKS)
    return [
      { heading: 'PYQs', href: through(paths.subjectExam(subject.slug, 'qualifier'), subject.slug, branch), links: [{ href: through(paths.subjectExam(subject.slug, 'qualifier'), subject.slug, branch), title: 'Qualifier', icon: artFor('exams', 'qualifier') }] },
      ...(weeks.length
        ? [{ heading: 'Week-wise Practice Questions', href: through(weekwisePaths.hub(subject.slug), subject.slug, branch), links: weeks.map((week) => ({ href: through(weekwisePaths.week(subject.slug, week.weekNo), subject.slug, branch), title: `Week ${week.weekNo}`, icon: `/weekwise/week-${week.weekNo}.png` })) }]
        : []),
      ...pyqDetail(subject.slug, branch, QUALIFIER_WEEKS),
      ...importantDetail(subject.slug, branch, (important.get(subject.slug) ?? []).filter((entry) => entry.exam === 'qualifier')),
    ]
  }

  const programItems: MenuItem[] = tree
    .map((program) => ({
      key: program.slug,
      label: program.short_name ?? program.name,
      icon: artFor('programs', program.slug),
      columns: [
        // The qualifier — the stage before Foundation — listed first.
        {
          key: 'qualifier',
          name: 'Qualifier',
          icon: artFor('levels', 'qualifier'),
          virtual: true,
          groups: [
            {
              links: program.levels.flatMap((level) =>
                level.subjects
                  .filter((subject) => qualifierIds.has(subject.id))
                  .map((subject) => ({
                    href: through(paths.subjectExam(subject.slug, 'qualifier'), subject.slug, programSlug(program)),
                    title: subject.name,
                    caption: subject.code,
                    icon: artFor('subjects', subject.slug),
                    detail: qualifierDetailOf(subject, programSlug(program)),
                  })),
              ),
            },
          ],
          more: { href: `${paths.exam('qualifier')}#p-${programSlug(program)}`, label: 'All Qualifier papers' },
        },
        ...program.levels.map((level) => ({
          key: level.slug,
          name: level.name,
          icon: artFor('levels', level.slug),
          groups: [
            {
              links: level.subjects
                .filter((subject) => (counts?.bySubject.get(subject.id)?.papers ?? 0) > 0)
                .map((subject) => ({
                  href: courseHref(sharedSlugs, programSlug(program), level.slug, subject.slug),
                  title: subject.name,
                  caption: subject.code,
                  icon: artFor('subjects', subject.slug),
                  detail: detailOf(subject, programSlug(program), level.slug),
                })),
            },
          ],
          more: { href: paths.level(programSlug(program), level.slug), label: `All of ${level.name}` },
        })),
      ].filter((column) => column.groups[0].links.length > 0),
    }))
    .filter((item) => item.columns.length > 0)

  const examItem = examMenu(examTypes, index, tree)
  const items = examItem ? [...programItems, examItem] : programItems

  return (
    <HeaderShell>
      <div className={`${SHELL} flex h-16 items-center gap-2`}>
        <Link href="/" className="flex shrink-0 items-center" aria-label={`${SITE.name} home`}>
          <BrandLogo />
        </Link>
        <span aria-hidden className="mx-3 hidden h-7 w-px bg-rule lg:block" />

        <MegaNav items={items} />

        <div className="ml-auto flex items-center gap-2">
          <Link
            href="/search"
            aria-label="Search questions"
            className="hidden h-10 w-10 items-center justify-center rounded-full bg-surface-2 text-ink transition-colors hover:bg-surface-3 sm:flex"
          >
            <MagnifyingGlass size={18} aria-hidden="true" />
            <span className="sr-only">Search questions</span>
          </Link>
          <ThemeToggle />
          {/* Filled in by the browser: the page itself is the same for everyone. */}
          <AccountSlot />
          <MobileMenu items={items} />
        </div>
      </div>
    </HeaderShell>
  )
}

/**
 * The exams as one menu: each exam down the left, and on the right the
 * branches and terms it was sat in — the same choices the All papers filters
 * offer, one click from anywhere.
 */
function examMenu(examTypes: ExamType[], index: PaperIndexRow[], tree: ProgramWithLevels[]): MenuItem | null {
  const programOf = new Map<string, ProgramWithLevels>()
  for (const program of tree) {
    for (const level of program.levels) {
      for (const subject of level.subjects) if (!subject.shared) programOf.set(subject.id, program)
    }
  }

  const columns = examTypes
    .map((exam) => {
      const rows = index.filter((row) => row.exam_type_id === exam.id)
      if (isOppe(exam.slug)) return oppeColumn(exam, rows, tree)
      const branches = tree.filter((program) => rows.some((row) => programOf.get(row.subject_id) === program))
      const terms = termsOf(rows)
      return {
        key: exam.slug,
        name: exam.name,
        icon: artFor('exams', exam.slug),
        groups: [
          {
            heading: 'Branch',
            links: branches.map((program) => ({
              href: `${paths.exam(exam.slug)}#p-${programSlug(program)}`,
              title: program.short_name ?? program.name,
              icon: artFor('programs', program.slug),
            })),
          },
          {
            heading: 'Term',
            compact: true,
            links: terms.map((term) => ({
              href: `/papers?exam=${exam.slug}&year=${term.year}&term=${term.season}`,
              title: term.short,
            })),
          },
        ].filter((group) => group.links.length > 0),
        more: { href: paths.exam(exam.slug), label: `All ${exam.name} papers` },
      }
    })
    .filter((column) => column.groups.length > 0)

  return columns.length > 0 ? { key: 'exams', label: 'Exams', icon: artFor('exams', 'end-term'), columns } : null
}

/**
 * An OPPE (OPPE, OPPE 1 or OPPE 2) is only sat in some programming courses, so its column lists
 * those subjects, under the level each belongs to, rather than terms: only a subject with papers
 * for that OPPE appears, and only a level with such a subject gets a heading. The programme is
 * named too when more than one has them.
 */
function oppeColumn(exam: ExamType, rows: PaperIndexRow[], tree: ProgramWithLevels[]) {
  const withOppe = new Set(rows.map((row) => row.subject_id))
  const programs = tree.filter((program) => program.levels.some((level) => level.subjects.some((subject) => withOppe.has(subject.id))))
  const groups = programs.flatMap((program) =>
    program.levels
      .map((level) => ({
        heading: programs.length > 1 ? `${program.short_name ?? program.name}, ${level.name}` : level.name,
        links: level.subjects
          .filter((subject) => withOppe.has(subject.id))
          .map((subject) => ({
            href: paths.subjectExam(subject.slug, exam.slug),
            title: subject.name,
            caption: subject.code,
            icon: artFor('subjects', subject.slug),
          })),
      }))
      .filter((group) => group.links.length > 0),
  )
  return {
    key: exam.slug,
    name: examLabel(exam),
    icon: artFor('exams', exam.slug),
    groups,
    more: { href: paths.exam(exam.slug), label: `All ${examLabel(exam)} papers` },
  }
}
