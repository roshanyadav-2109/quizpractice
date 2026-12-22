'use client'

import { useMemo, useState } from 'react'
import { PLAY_MAP } from '@/lib/guided-help/free-road'
import { cheapestTrip } from '@/lib/guided-help/search'

const NEED = 3
const { pos, edges } = PLAY_MAP

/** Tap a road to spend the coupon on it and see what the cheapest trip becomes. Opens the next step after a few tries. */
export function TryRoads({ current, onDone }: { current: boolean; onDone: () => void }) {
  const plain = useMemo(() => cheapestTrip(pos.length, edges, null), [])
  const [free, setFree] = useState<number | null>(null)
  const [tried, setTried] = useState<Set<number>>(new Set())
  const [best, setBest] = useState<number | null>(null)
  const now = free === null ? null : cheapestTrip(pos.length, edges, free)
  const used = new Set(now?.path ?? [])
  const normal = new Set(plain.path)
  const enough = tried.size >= NEED

  const pick = (i: number) => {
    if (!current) return
    const c = cheapestTrip(pos.length, edges, i).cost
    setFree(i)
    setTried((t) => new Set(t).add(i))
    setBest((b) => (b === null || c < b ? c : b))
  }

  let note = `Without the coupon the trip costs ${plain.cost}. Tap a road.`
  if (now && free !== null) {
    const onNormal = normal.has(free)
    note = onNormal
      ? `Road ${edges[free][0]} to ${edges[free][1]} is on the normal route. The trip costs ${now.cost}.`
      : `Road ${edges[free][0]} to ${edges[free][1]} is not on the normal route at all, and the trip costs ${now.cost}.`
  }

  return (
    <div>
      <svg viewBox="0 0 500 262" className="w-full rounded-card border border-rule bg-bg" role="img" aria-label="A map of six cities joined by eight roads">
        {edges.map(([u, v, w], i) => {
          const [x1, y1] = pos[u], [x2, y2] = pos[v]
          const isFree = i === free
          const stroke = isFree ? 'var(--correct)' : used.has(i) ? 'var(--accent)' : 'var(--rule-strong)'
          const mx = (x1 + x2) / 2, my = (y1 + y2) / 2
          return (
            <g key={i}>
              {tried.size > 0 && normal.has(i) ? <line x1={x1} y1={y1 + 6} x2={x2} y2={y2 + 6} style={{ stroke: 'var(--rule)' }} strokeWidth={2} strokeDasharray="5 5" /> : null}
              <line x1={x1} y1={y1} x2={x2} y2={y2} style={{ stroke }} strokeWidth={isFree ? 3 : used.has(i) ? 3.5 : 2} strokeDasharray={isFree ? '2 6' : undefined} strokeLinecap="round" />
              <rect x={mx - (isFree ? 22 : 14)} y={my - 12} width={isFree ? 44 : 28} height={24} rx={12} style={{ fill: 'var(--bg)', stroke: isFree ? 'var(--correct)' : 'var(--rule-strong)' }} />
              <text x={mx} y={my + 5} textAnchor="middle" fontSize={13} fontWeight={600} style={{ fill: isFree ? 'var(--correct)' : 'var(--ink)' }}>{isFree ? 'free' : w}</text>
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={30} strokeLinecap="round" style={{ cursor: current ? 'pointer' : 'default' }} onClick={() => pick(i)} />
            </g>
          )
        })}
        {pos.map(([x, y], i) => {
          const end = i === 0 || i === pos.length - 1
          return (
            <g key={i}>
              <circle cx={x} cy={y} r={19} style={{ fill: end ? 'var(--accent-soft)' : 'var(--bg)', stroke: end ? 'var(--accent)' : 'var(--ink)' }} strokeWidth={1.6} />
              <text x={x} y={y + 5} textAnchor="middle" fontSize={15} fontWeight={600} style={{ fill: 'var(--ink)' }}>{i}</text>
            </g>
          )
        })}
        <text x={60} y={176} textAnchor="middle" fontSize={12} style={{ fill: 'var(--ink-faint)' }}>start</text>
        <text x={440} y={176} textAnchor="middle" fontSize={12} style={{ fill: 'var(--ink-faint)' }}>goal</text>
      </svg>
      <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-1 text-meta tabular-nums">
        <div><dt className="text-ink-faint">With that road free</dt><dd className="text-card font-medium text-ink">{now ? now.cost : '-'}</dd></div>
        <div><dt className="text-ink-faint">Best so far</dt><dd className="text-card font-medium text-ink">{best ?? '-'}</dd></div>
        <div><dt className="text-ink-faint">No coupon</dt><dd className="text-card font-medium text-ink-muted">{plain.cost}</dd></div>
        <div><dt className="text-ink-faint">Roads tried</dt><dd className="text-card font-medium text-ink">{tried.size} of {edges.length}</dd></div>
      </dl>
      <p className="mt-2 text-ui text-ink-muted">{note}</p>
      {current ? (
        <button type="button" onClick={onDone} disabled={!enough} className="mt-3 rounded-control bg-primary px-4 py-1.5 text-ui text-primary-ink disabled:opacity-30">
          {enough ? 'Continue' : `Try ${NEED - tried.size} more ${NEED - tried.size === 1 ? 'road' : 'roads'}`}
        </button>
      ) : null}
    </div>
  )
}
