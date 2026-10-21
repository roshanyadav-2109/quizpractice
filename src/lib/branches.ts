import 'server-only'
import { getBrowseTree } from '@/lib/queries'
import { paths, programSlug } from '@/lib/seo/paths'
import type { Crumb } from '@/components/site/Page'

/**
 * A course that two branches both take (Management's Mathematics for Data Science I is Data Science's) has one page, with one
 * set of papers and questions. What differs is the branch the student came through, so its pages show that branch (the
 * breadcrumb) instead of always the first one. A link from a branch's page to such a course carries `?branch=<branch>`; the
 * page's address, canonical link and content do not change.
 */

export interface BranchFrame {
  slug: string
  label: string
  name: string
  path: string
  level: string
  levelPath: string
}

/** Every branch that lists a course, the first being the one it belongs to. */
export async function subjectFrames(subjectSlug: string): Promise<BranchFrame[]> {
  const tree = await getBrowseTree({ shared: true })
  const frames: BranchFrame[] = []
  for (const program of tree) {
    const slug = programSlug(program)
    for (const level of program.levels) {
      if (!level.subjects.some((subject) => subject.slug === subjectSlug)) continue
      frames.push({ slug, label: program.short_name ?? program.name, name: program.name, path: paths.program(slug), level: level.name, levelPath: paths.level(slug, level.slug) })
      break
    }
  }
  return frames
}

/** The slugs of the courses listed by more than one branch. */
export async function sharedCourseSlugs(): Promise<Set<string>> {
  const tree = await getBrowseTree({ shared: true })
  const seen = new Map<string, Set<string>>()
  for (const program of tree) {
    for (const level of program.levels) {
      for (const subject of level.subjects) seen.set(subject.slug, (seen.get(subject.slug) ?? new Set()).add(program.slug))
    }
  }
  return new Set([...seen].filter(([, programs]) => programs.size > 1).map(([slug]) => slug))
}

/** What each branch's visitor sees as the breadcrumb: Home, the branch, its level, then `tail` (the course onward). */
export function branchCrumbs(frames: BranchFrame[], tail: Crumb[]): Record<string, Crumb[]> {
  return Object.fromEntries(
    frames.map((frame) => [
      frame.slug,
      [{ label: 'Home', href: '/' }, { label: frame.label, href: frame.path }, { label: frame.level, href: frame.levelPath }, ...tail],
    ]),
  )
}

/**
 * Where a link to a course goes from a branch's own page: a course the branch shares gets the branch's own page for it
 * (/program/<branch>/<level>/<course>), any other course its usual page. One place decides, so every list that links to
 * courses (menus, finder, level pages, sitemap) treats a shared course the same way.
 */
export function courseHref(sharedSlugs: ReadonlySet<string>, branch: string, ownBranch: string, level: string, slug: string, base: string = paths.subject(slug)): string {
  if (!sharedSlugs.has(slug) || branch === ownBranch) return base
  return paths.branchSubject(branch, level, slug)
}

/** An address that says which branch the visitor came through. */
export function inBranch(href: string, branch: string): string {
  const [path, hash] = href.split('#')
  return `${path}${path.includes('?') ? '&' : '?'}branch=${encodeURIComponent(branch)}${hash ? `#${hash}` : ''}`
}

/** What the body of a course's page needs to name each branch: the short label, the full name and the level. */
export function branchWords(frames: BranchFrame[]): Record<string, { label: string; name: string; level: string }> {
  return Object.fromEntries(frames.map((frame) => [frame.slug, { label: frame.label, name: frame.name, level: frame.level }]))
}

/** Every (branch, level, course) where a course is listed by a branch that is not its own: the branch pages to build. */
export async function branchCoursePages(): Promise<{ program: string; level: string; subject: string; own: string }[]> {
  const tree = await getBrowseTree({ shared: true })
  const home = new Map<string, string>()
  for (const program of tree) {
    for (const level of program.levels) for (const subject of level.subjects) if (!home.has(subject.slug)) home.set(subject.slug, programSlug(program))
  }
  const out: { program: string; level: string; subject: string; own: string }[] = []
  for (const program of tree) {
    const slug = programSlug(program)
    for (const level of program.levels) {
      for (const subject of level.subjects) {
        const own = home.get(subject.slug)!
        if (own !== slug) out.push({ program: slug, level: level.slug, subject: subject.slug, own })
      }
    }
  }
  return out
}
