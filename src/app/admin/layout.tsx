import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getCurrentProfile, isStaff } from '@/lib/supabase/server'
import { isSupabaseConfigured } from '@/lib/env'
import { SetupNotice } from '@/components/site/SetupNotice'
import { ROUTES } from '@/lib/teach/contracts'

export const dynamic = 'force-dynamic'

// Admin-only sections are left out of a contributor's bar; their pages say so
// too, and the database refuses the writes either way.
const SECTIONS: { href: string; label: string; adminOnly?: boolean }[] = [
  { href: '/admin', label: 'Overview' },
  { href: '/admin/taxonomy', label: 'Taxonomy' },
  { href: '/admin/papers', label: 'Papers' },
  { href: '/admin/import', label: 'Import' },
  { href: '/admin/review', label: 'Review queue' },
  { href: ROUTES.adminSolutions, label: 'Explanations' },
  { href: `${ROUTES.adminSolutions}/stats`, label: 'Explanation stats', adminOnly: true },
  { href: ROUTES.adminEducators, label: 'Educators', adminOnly: true },
  { href: ROUTES.adminDuplicates, label: 'Duplicates' },
  { href: '/admin/reports', label: 'Reports' },
  { href: '/admin/discussions', label: 'Discussions' },
  { href: '/admin/protection', label: 'Protection', adminOnly: true },
  { href: '/admin/shares', label: 'Shares', adminOnly: true },
  { href: '/admin/sponsors', label: 'Sponsors', adminOnly: true },
  { href: '/admin/pdfs', label: 'PDF downloads', adminOnly: true },
  { href: '/admin/pdf-links', label: 'PDF links', adminOnly: true },
  { href: '/admin/resources', label: 'Resources', adminOnly: true },
  { href: '/admin/music', label: 'Music', adminOnly: true },
  { href: '/admin/welcome-audio', label: 'Welcome audio', adminOnly: true },
  { href: '/admin/spotlight', label: 'Banners' },
  { href: '/admin/payment-test', label: 'Payment test', adminOnly: true },
]

/**
 * The role gate. src/proxy.ts already redirects non-staff before this renders;
 * this is the second check, and RLS is the third. All three are deliberate —
 * the admin API routes use the service-role key, which answers to none of them.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  if (!isSupabaseConfigured) return <SetupNotice />

  const profile = await getCurrentProfile()
  if (!profile) redirect('/?login=1&next=/admin')
  if (!isStaff(profile)) redirect('/')

  return (
    <div className="w-full px-5 sm:px-8 py-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-rule pb-3">
        <div>
          <h1 className="text-[1.0625rem] font-medium text-ink">Admin</h1>
          <p className="text-xs text-ink-muted">
            Signed in as {profile.displayName} · {profile.role}
          </p>
        </div>
        <nav className="flex flex-wrap gap-1">
          {SECTIONS.filter((section) => !section.adminOnly || profile.role === 'admin').map((section) => (
            <Link
              key={section.href}
              href={section.href}
              className="rounded-[3px] px-2 py-1 text-[0.8125rem] text-ink-muted transition-colors hover:bg-surface-2 hover:text-ink"
            >
              {section.label}
            </Link>
          ))}
        </nav>
      </div>

      {children}
    </div>
  )
}
