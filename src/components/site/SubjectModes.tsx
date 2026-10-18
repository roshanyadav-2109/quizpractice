import Link from 'next/link'
import { paths } from '@/lib/seo/paths'
import { getWeekwiseSubject, weekwisePaths } from '@/lib/weekwise'

/**
 * The ways of practising one subject. Every page about a subject carries this row, so wherever a student arrives (a level page,
 * a search result, the menu) the other ways are one tap away and no entry point leads to the PYQs only. A new way of practising
 * is one more entry in `modesOf`; the row only shows when a subject has more than one.
 */
interface Mode {
  key: string
  label: string
  href: string
}

async function modesOf(slug: string): Promise<Mode[]> {
  const modes: Mode[] = [{ key: 'pyq', label: 'PYQs', href: paths.subject(slug) }]
  if (await getWeekwiseSubject(slug)) modes.push({ key: 'weekwise', label: 'Week-wise questions', href: weekwisePaths.hub(slug) })
  return modes
}

export async function SubjectModes({ slug, active }: { slug: string; active: string }) {
  const modes = await modesOf(slug)
  if (modes.length < 2) return null
  return (
    <nav aria-label="Ways to practise this subject" className="mt-4">
      <ul className="flex flex-wrap gap-2">
        {modes.map((mode) => {
          const on = mode.key === active
          return (
            <li key={mode.key}>
              <Link
                href={mode.href}
                aria-current={on ? 'page' : undefined}
                className={`inline-flex h-10 items-center rounded-control border px-4 text-ui transition-colors ${
                  on ? 'border-ink bg-ink text-surface' : 'border-rule text-ink hover:border-rule-strong'
                }`}
              >
                {mode.label}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
