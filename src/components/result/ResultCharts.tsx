import type { ReactNode } from 'react'

/**
 * The result page's analysis, in a test-series style: stat cards, you against
 * the topper and the average, where the questions and the time went, and the
 * time on each question. Drawn on the server, no chart library.
 */

export type Outcome = 'correct' | 'partial' | 'incorrect' | 'skipped' | 'unmarked'

export const OUTCOME: Record<Outcome, { label: string; color: string }> = {
  correct: { label: 'Correct', color: '#16a34a' },
  partial: { label: 'Partly correct', color: '#f59e0b' },
  incorrect: { label: 'Wrong', color: '#ef4444' },
  skipped: { label: 'Skipped', color: '#cbd5e1' },
  unmarked: { label: 'Written', color: '#8b5cf6' },
}

export const OUTCOME_ORDER: Outcome[] = ['correct', 'partial', 'incorrect', 'skipped', 'unmarked']

/** A white card with a title, for a chart. */
export function ChartCard({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 rounded-[12px] border border-rule bg-surface p-5 ${className}`}>
      <h2 className="text-[1.0625rem] leading-snug font-medium text-ink">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  )
}

/** One headline figure: a label and the value. */
export function StatCard({ label, value, unit }: { label: string; value: ReactNode; unit?: string }) {
  return (
    <div className="rounded-[12px] border border-rule bg-surface px-5 py-4">
      <p className="text-meta text-ink-muted">{label}</p>
      <p className="mt-1 text-[1.5rem] leading-tight font-semibold text-ink tabular-nums">
        {value}
        {unit ? <span className="ml-0.5 text-ui font-normal text-ink-faint">{unit}</span> : null}
      </p>
    </div>
  )
}

const WHO = [
  { key: 'you', label: 'You', color: '#2563eb' },
  { key: 'topper', label: 'Topper', color: '#16a34a' },
  { key: 'average', label: 'Average', color: '#94a3b8' },
] as const

/** You, the topper and the average side by side, a group of bars per measure. */
export function CompareBars({
  groups,
}: {
  groups: { label: string; values: Partial<Record<(typeof WHO)[number]['key'], number | null>>; max: number; show: (n: number) => string }[]
}) {
  const present = WHO.filter((who) => groups.some((group) => group.values[who.key] != null))
  return (
    <div>
      <div className="flex flex-col gap-5">
        {groups.map((group) => (
          <div key={group.label}>
            <p className="text-meta font-medium text-ink-muted">{group.label}</p>
            <div className="mt-2 flex flex-col gap-1.5">
              {present.map((who) => {
                const value = group.values[who.key]
                return (
                  <div key={who.key} className="grid grid-cols-[1fr_4.5rem] items-center gap-3">
                    <div className="h-3.5 overflow-hidden rounded-[4px] bg-surface-2">
                      {value != null ? (
                        <div
                          className="h-full rounded-[4px]"
                          style={{ width: `${Math.max(2, Math.min(100, (value / (group.max || 1)) * 100))}%`, background: who.color }}
                        />
                      ) : null}
                    </div>
                    <span className="text-right text-meta text-ink tabular-nums">{value != null ? group.show(value) : '—'}</span>
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-5 flex flex-wrap gap-x-4 gap-y-1.5 text-meta text-ink-muted">
        {present.map((who) => (
          <span key={who.key} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-[3px]" style={{ background: who.color }} aria-hidden="true" />
            {who.label}
          </span>
        ))}
      </div>
    </div>
  )
}

/** A ring split into parts, a figure in the middle and the parts listed beside it. */
export function Donut({
  parts,
  centre,
  caption,
  show = (n) => String(n),
}: {
  parts: { key: string; label: string; value: number; color: string }[]
  centre: string
  caption: string
  show?: (n: number) => string
}) {
  const shown = parts.filter((part) => part.value > 0)
  const total = shown.reduce((sum, part) => sum + part.value, 0) || 1
  const radius = 50
  const circumference = 2 * Math.PI * radius
  const arcs = shown.map((part, index) => ({
    ...part,
    length: (part.value / total) * circumference,
    start: shown.slice(0, index).reduce((sum, before) => sum + (before.value / total) * circumference, 0),
  }))

  return (
    <div className="flex flex-wrap items-center gap-x-8 gap-y-5">
      <svg viewBox="0 0 140 140" className="size-40 shrink-0" role="img" aria-label={`${centre} ${caption}`}>
        <circle cx="70" cy="70" r={radius} fill="none" stroke="var(--surface-2)" strokeWidth="20" />
        {arcs.map((arc) => (
          <circle
            key={arc.key}
            cx="70"
            cy="70"
            r={radius}
            fill="none"
            stroke={arc.color}
            strokeWidth="20"
            strokeDasharray={`${arc.length} ${circumference - arc.length}`}
            strokeDashoffset={-arc.start}
            transform="rotate(-90 70 70)"
          />
        ))}
        <text
          x="70"
          y="70"
          textAnchor="middle"
          className={`fill-ink font-semibold tabular-nums ${centre.length > 5 ? 'text-[16px]' : 'text-[22px]'}`}
        >
          {centre}
        </text>
        <text x="70" y="88" textAnchor="middle" className="fill-ink-faint text-[11px]">
          {caption}
        </text>
      </svg>
      <ul className="flex min-w-[9rem] flex-1 flex-col gap-2.5 text-ui">
        {parts.map((part) => (
          <li key={part.key} className="flex items-center gap-2.5">
            <span className="size-3 shrink-0 rounded-[3px]" style={{ background: part.color }} aria-hidden="true" />
            <span className="text-ink-muted">{part.label}</span>
            <span className="ml-auto font-medium text-ink tabular-nums">{show(part.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** A column per question, coloured by how it went. One very long question is cut at the top and labelled. */
export function TimeChart({ rows }: { rows: { number: number; seconds: number | null; outcome: Outcome }[] }) {
  const values = rows.map((row) => row.seconds ?? 0).sort((a, b) => b - a)
  const capped = values.length > 2 && values[0] > values[1] * 1.8
  const top = Math.max(30, capped ? values[1] * 1.25 : values[0])
  const share = (seconds: number) => `${Math.min(100, (seconds / top) * 100)}%`
  const labelEvery = rows.length <= 30 ? 1 : 5
  // On a phone the columns are narrow, so fewer numbers are written under them.
  const phoneEvery = rows.length <= 12 ? 1 : rows.length <= 30 ? 5 : 10
  const present = OUTCOME_ORDER.filter((key) => rows.some((row) => row.outcome === key))

  return (
    <figure>
      <div className="flex h-[200px] items-end gap-[3px] border-b border-rule sm:gap-2">
        {rows.map((row) => {
          const seconds = row.seconds ?? 0
          return (
            <div key={row.number} className="group relative flex h-full flex-1 flex-col items-center justify-end">
              {rows.length <= 20 ? (
                <span className="mb-1 text-[0.6875rem] text-ink-muted tabular-nums max-sm:hidden">
                  {seconds > 0 ? short(seconds) : ''}
                </span>
              ) : null}
              <div
                className="w-full max-w-9 rounded-t-[4px]"
                style={{
                  height: `calc(${share(seconds)} - 1.25rem)`,
                  minHeight: seconds > 0 ? 3 : 0,
                  background: OUTCOME[row.outcome].color,
                }}
                title={`Q${row.number}: ${short(seconds)}`}
              />
            </div>
          )
        })}
      </div>
      <div className="mt-1.5 flex h-5 gap-[3px] text-meta text-ink-faint tabular-nums sm:gap-2" aria-hidden="true">
        {rows.map((row, i) => {
          const onPhone = i === 0 || (i + 1) % phoneEvery === 0
          const onWide = i === 0 || (i + 1) % labelEvery === 0
          if (!onPhone && !onWide) return <span key={row.number} className="min-w-0 flex-1" />
          // The label is centred under its bar and may be wider than the bar: a long paper has narrow columns.
          return (
            <span key={row.number} className={`relative min-w-0 flex-1 ${onPhone ? '' : 'max-sm:invisible'}`}>
              <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap">
                {rows.length <= 20 ? <span className="max-sm:hidden">Q</span> : null}
                {row.number}
              </span>
            </span>
          )
        })}
      </div>
      <figcaption className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-meta text-ink-muted">
        {present.map((key) => (
          <span key={key} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-[3px]" style={{ background: OUTCOME[key].color }} aria-hidden="true" />
            {OUTCOME[key].label}
          </span>
        ))}
      </figcaption>
    </figure>
  )
}

/** 45 → "45s", 90 → "1m 30s", 120 → "2m". */
export function short(seconds: number): string {
  const s = Math.round(seconds)
  if (s < 60) return `${s}s`
  if (s >= 3600) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
  const m = Math.floor(s / 60)
  return s % 60 ? `${m}m ${s % 60}s` : `${m}m`
}
