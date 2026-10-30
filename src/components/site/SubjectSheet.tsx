'use client'

import { withImp } from './ImpTag'
import { useEffect } from 'react'
import Link from 'next/link'
import { Art } from '@/components/ui/Art'
import { ArrowRight, X } from '@/components/ui/icons'
import type { MenuDetail } from '@/components/site/MegaNav'

/**
 * On a phone, tapping a subject opens this panel from the bottom: the ways of practising it (PYQs, Week-wise questions, and
 * whatever is added later), each with the pages under it (the exams, the weeks). Each heading goes to that way's own page.
 */
export function SubjectSheet({
  open,
  onClose,
  onNavigate,
  title,
  caption,
  icon,
  options,
  desktop = false,
}: {
  open: boolean
  onClose: () => void
  /** Called instead of onClose when a link in the panel is followed (a menu around it closes too). */
  onNavigate?: () => void
  title: string
  caption?: string | null
  icon?: string | null
  options: MenuDetail[]
  /** Also on a wide screen, as a panel in the middle (otherwise phones only). */
  desktop?: boolean
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
    }
  }, [open, onClose])

  if (!open) return null
  return (
    <div className={`fixed inset-0 z-[80] flex items-end ${desktop ? 'lg:items-center lg:justify-center' : 'lg:hidden'}`} role="dialog" aria-modal="true" aria-label={`${title}: ways to practise`}>
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-ink/40" />
      <div
        className={`relative max-h-[85dvh] w-full overflow-y-auto rounded-t-2xl bg-surface px-4 pt-4 shadow-xl ${desktop ? 'lg:max-w-md lg:rounded-2xl lg:px-5' : ''}`}
        style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom, 0px))' }}
        onClick={(event) => {
          if ((event.target as HTMLElement).closest('a')) (onNavigate ?? onClose)()
        }}
      >
        <div className="flex items-center gap-3">
          <Art src={icon ?? null} size={44} alt={title} />
          <div className="min-w-0 flex-1">
            <p className="text-card leading-snug font-medium text-ink">{title}</p>
            {caption ? <p className="text-meta text-ink-faint">{caption}</p> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control text-ink hover:bg-surface-2"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 flex flex-col gap-5">
          {options.map((option) => (
            <div key={option.href}>
              <Link href={option.href} className="flex items-center justify-between gap-2 text-ui font-medium text-ink">
                {withImp(option.heading)}
                <ArrowRight size={16} aria-hidden="true" className="shrink-0 text-ink-faint" />
              </Link>
              {option.links.length > 0 ? (
                <ul className="mt-3 grid grid-cols-2 gap-2">
                  {option.links.map((link) => (
                    <li key={link.href}>
                      <Link
                        href={link.href}
                        className="flex h-11 w-full items-center justify-start gap-2.5 rounded-control border border-rule px-3 text-left text-ui text-ink active:bg-surface-2"
                      >
                        {link.icon ? <Art src={link.icon} size={24} /> : null}
                        {link.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
