'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { ArrowRight } from '@/components/ui/icons'
import { buttonClass } from '@/components/ui/primitives'

/** "Quiz 1 and Qualifier"; "Quiz 2, Qualifier reattempt and OPPE 1". */
function listed(names: string[]): string {
  return names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

/** Days, hours, minutes and seconds left, or null once the time has come. */
function left(target: number, now: number) {
  const ms = target - now
  if (ms <= 0) return null
  const s = Math.floor(ms / 1000)
  return {
    days: Math.floor(s / 86400),
    hours: Math.floor((s % 86400) / 3600),
    minutes: Math.floor((s % 3600) / 60),
    seconds: s % 60,
  }
}

/**
 * A live countdown to the next exam day, and only that one: what is sat that
 * day, when, and a link to practise it. The numbers start once the page is
 * in the browser, so the cached page never shows a stale count.
 */
export function ExamCountdown({
  names,
  day,
  startsAt,
  href,
  linkLabel,
  variant = 'row',
  className = '',
}: {
  names: string[]
  day: string
  startsAt: string
  href: string
  linkLabel: string
  /** A strip (subject pages), a panel, or one slim line above the home heading. */
  variant?: 'row' | 'panel' | 'inline'
  className?: string
}) {
  const panel = variant === 'panel'
  const target = Date.parse(startsAt)
  const [now, setNow] = useState<number | null>(null)
  useEffect(() => {
    const tick = () => setNow(Date.now())
    const first = window.setTimeout(tick, 0)
    const timer = window.setInterval(tick, 1000)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(timer)
    }
  }, [])
  const time = now === null ? null : left(target, now)

  const units: [number | undefined, string][] = [
    [time?.days, time?.days === 1 ? 'day' : 'days'],
    [time?.hours, 'hrs'],
    [time?.minutes, 'min'],
    [time?.seconds, 'sec'],
  ]

  const practise = (
    <Link
      href={href}
      className="mt-1 inline-flex items-center gap-1 text-meta text-ink-muted underline-offset-4 hover:text-ink hover:underline"
    >
      {linkLabel}
      <ArrowRight size={14} aria-hidden="true" />
    </Link>
  )

  // One slim line: what is next, the time left, and a link. Wraps to two lines on a phone.
  if (variant === 'inline') {
    const short = time
      ? `${time.days}d ${String(time.hours).padStart(2, '0')}h ${String(time.minutes).padStart(2, '0')}m ${String(time.seconds).padStart(2, '0')}s`
      : now === null
        ? '--d --h --m --s'
        : 'Today'
    return (
      <Link
        href={href}
        aria-label={`Next exam: ${listed(names)}, ${day}. Practise ${linkLabel}`}
        className={`group mx-auto flex w-fit max-w-full items-center justify-center gap-x-2 rounded-full border border-rule bg-surface py-1.5 pr-3 pl-1.5 text-meta text-ink transition-colors hover:border-rule-strong sm:gap-x-3 sm:pr-4 ${className}`}
      >
        <span className="shrink-0 rounded-full bg-ink px-2.5 py-0.5 text-micro font-medium text-surface">Next exam</span>
        <span className="min-w-0 truncate">
          {listed(names)}, {day}
        </span>
        <span className="shrink-0 font-medium tabular-nums text-accent">{short}</span>
        <ArrowRight size={14} aria-hidden="true" className="hidden shrink-0 text-ink-faint group-hover:text-ink sm:block" />
      </Link>
    )
  }

  return (
    <section
      aria-label="Next exam"
      className={`flex flex-col gap-4 rounded-card border border-rule bg-surface ${
        panel
          ? 'px-5 py-5 sm:flex-row sm:items-center sm:justify-between lg:flex-col lg:items-stretch lg:gap-6 lg:px-7 lg:py-7'
          : 'px-5 py-4 sm:flex-row sm:items-center sm:justify-between'
      } ${className}`}
    >
      <div className="min-w-0 flex-1 text-left">
        <p className="text-meta text-ink-muted">Next exam</p>
        <p className={`font-medium text-ink ${panel ? 'text-card lg:mt-1 lg:text-[1.375rem] lg:leading-snug' : 'text-card'}`}>
          {listed(names)}, {day}
        </p>
        <div className={panel ? 'lg:hidden' : ''}>{practise}</div>
      </div>

      <div className="shrink-0">
        {now !== null && time === null ? (
          <p className="text-card font-medium text-accent">Today</p>
        ) : (
          <ol className={`flex gap-4 tabular-nums ${panel ? 'lg:justify-between lg:gap-0' : ''}`} aria-live="off">
            {units.map(([value, unit]) => (
              <li key={unit} className="flex flex-col items-center leading-none">
                <span
                  className={`min-w-[2ch] text-center font-medium text-ink ${panel ? 'text-[1.75rem] lg:text-[2.5rem]' : 'text-[1.75rem]'}`}
                >
                  {value === undefined ? '--' : String(value).padStart(2, '0')}
                </span>
                <span className="mt-1 text-micro text-ink-faint">{unit}</span>
              </li>
            ))}
          </ol>
        )}
      </div>

      {/* In the panel on a computer, the link sits under the countdown, as a button. */}
      {panel ? (
        <Link href={href} className={buttonClass('primary', 'md', 'hidden w-full lg:inline-flex')}>
          Practise {linkLabel}
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
      ) : null}
    </section>
  )
}
