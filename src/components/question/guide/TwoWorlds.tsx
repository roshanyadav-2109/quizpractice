'use client'

import { useMemo, useState } from 'react'
import { SEARCH_MAP } from '@/lib/guided-help/free-road'
import { traceTwoWorlds } from '@/lib/guided-help/search'

const { pos, edges, n } = SEARCH_MAP
const DY = 235
const at = (city: number, world: number): [number, number] => [pos[city][0], pos[city][1] + world * DY]

/** The search on two copies of the map, one finished city per press. Opens the next step at the end. */
export function TwoWorlds({ current, onDone }: { current: boolean; onDone: () => void }) {
  const steps = useMemo(() => traceTwoWorlds(n, edges), [])
  const [at_, setAt] = useState(-1)
  const finished = at_ >= steps.length
  const s = at_ >= 0 && at_ < steps.length ? steps[at_] : null
  const table = at_ < 0 ? null : steps[Math.min(at_, steps.length - 1)].best
  const hot = new Set(s ? s.moves.map((m) => `${m.kind}${m.edge}:${m.to}`) : [])
  const settled = new Set<string>()
  for (let k = 0; k <= Math.min(at_, steps.length - 1); k++) if (k >= 0) settled.add(`${steps[k].world}:${steps[k].node}`)
  const last = steps[steps.length - 1].best[n - 1]

  let line: string
  if (at_ < 0) line = 'City 0 with the coupon in your pocket costs 0. Always finish the cheapest waiting spot next.'
  else if (finished) line = `Nothing is waiting. The last city costs ${last[0] ?? 'nothing yet'} in the top copy and ${last[1]} in the bottom copy. The answer is the smaller one, ${Math.min(...last.filter((x): x is number => x !== null))}.`
  else
    line =
      `Finish city ${s!.node} in the ${s!.world ? 'bottom' : 'top'} copy, at cost ${s!.cost}. ` +
      (s!.moves.length
        ? s!.moves.map((m) => (m.kind === 'drive' ? `Drive road ${edges[m.edge][0]}-${edges[m.edge][1]}: city ${m.to} now costs ${m.value}.` : `Spend the coupon on road ${edges[m.edge][0]}-${edges[m.edge][1]}: slide to city ${m.to} below for ${m.value}.`)).join(' ')
        : 'Nothing gets cheaper from here.')

  return (
    <div>
      <svg viewBox="0 0 520 470" className="w-full rounded-card bg-surface-2" role="img" aria-label="Two copies of the same map, one above the other">
        {[0, 1].map((w) => (
          <g key={w}>
            <rect x={10} y={14 + w * DY} width={500} height={205} rx={8} style={{ fill: w ? 'var(--surface)' : 'var(--accent-soft)', stroke: 'var(--rule)' }} />
            <text x={26} y={14 + w * DY + 24} fontSize={12.5} fontWeight={600} style={{ fill: w ? 'var(--ink-muted)' : 'var(--accent)' }}>
              {w ? 'COUPON SPENT' : 'COUPON IN POCKET'}
            </text>
          </g>
        ))}
        {edges.flatMap(([u, v], i) =>
          [[u, v], [v, u]].map(([a, b]) => {
            const [x1, y1] = at(a, 0), [x2, y2] = at(b, 1), on = hot.has(`slide${i}:${b}`)
            return <line key={`s${i}${a}${b}`} x1={x1} y1={y1} x2={x2} y2={y2} style={{ stroke: 'var(--ink-muted)' }} strokeWidth={on ? 2.5 : 1} strokeDasharray={on ? '7 5' : '3 7'} opacity={on ? 1 : 0.3} />
          }),
        )}
        {[0, 1].flatMap((w) =>
          edges.map(([u, v, wt], i) => {
            const [x1, y1] = at(u, w), [x2, y2] = at(v, w)
            const on = !!s && s.world === w && (hot.has(`drive${i}:${u}`) || hot.has(`drive${i}:${v}`))
            const mx = (x1 + x2) / 2, my = (y1 + y2) / 2
            return (
              <g key={`e${w}${i}`}>
                <line x1={x1} y1={y1} x2={x2} y2={y2} style={{ stroke: on ? 'var(--accent)' : 'var(--rule-strong)' }} strokeWidth={on ? 3.5 : 2} strokeLinecap="round" />
                <rect x={mx - 14} y={my - 12} width={28} height={24} rx={12} style={{ fill: 'var(--bg)', stroke: 'var(--rule-strong)' }} />
                <text x={mx} y={my + 4.5} textAnchor="middle" fontSize={13} fontWeight={600} style={{ fill: 'var(--ink)' }}>{wt}</text>
              </g>
            )
          }),
        )}
        {[0, 1].flatMap((w) =>
          pos.map((_, c) => {
            const [x, y] = at(c, w)
            const done = settled.has(`${w}:${c}`), now = !!s && s.node === c && s.world === w
            const val = table ? table[c][w] : c === 0 && w === 0 ? 0 : null
            return (
              <g key={`n${w}${c}`}>
                <circle cx={x} cy={y} r={20} style={{ fill: done ? 'var(--accent-soft)' : 'var(--bg)', stroke: done || now ? 'var(--accent)' : 'var(--ink)' }} strokeWidth={now ? 3.5 : 1.6} />
                <text x={x} y={y + 5} textAnchor="middle" fontSize={15} fontWeight={600} style={{ fill: 'var(--ink)' }}>{c}</text>
                {val !== null ? (
                  <g>
                    <rect x={x + 14} y={y - 34} width={String(val).length * 9 + 14} height={21} rx={5} style={{ fill: 'var(--ink)' }} />
                    <text x={x + 21 + (String(val).length * 9) / 2} y={y - 19} textAnchor="middle" fontSize={13} fontWeight={600} style={{ fill: 'var(--bg)' }}>{val}</text>
                  </g>
                ) : null}
              </g>
            )
          }),
        )}
      </svg>
      <p className="mt-3 flex flex-wrap items-center gap-2 text-meta text-ink-muted">
        <span className="text-ink-faint">Waiting, cheapest first:</span>
        {(at_ < 0 ? [{ cost: 0, node: 0, world: 0 as const }] : s ? s.waiting : []).slice(0, 6).map((q, i) => (
          <span key={`${q.node}${q.world}${i}`} className={`rounded-control border px-2 py-0.5 tabular-nums ${i === 0 ? 'border-accent bg-accent-soft text-accent' : 'border-rule'} ${q.world ? 'border-dashed' : ''}`}>
            {q.cost} at city {q.node}{q.world ? ' (spent)' : ''}
          </span>
        ))}
        {finished ? <span>nothing</span> : null}
      </p>
      <p className="mt-2 min-h-[3.5rem] text-ui text-ink">{line}</p>
      {current ? (
        <div className="mt-2 flex gap-2">
          <button type="button" onClick={() => setAt((a) => Math.max(-1, a - 1))} disabled={at_ < 0} className="rounded-control bg-surface-2 px-4 py-2 text-ui text-ink hover:bg-surface-3 disabled:opacity-30">Back</button>
          {!finished ? (
            <button type="button" onClick={() => setAt((a) => a + 1)} className="rounded-control bg-primary px-5 py-2 text-ui font-medium text-primary-ink">Next</button>
          ) : (
            <button type="button" onClick={onDone} className="rounded-control bg-primary px-5 py-2 text-ui font-medium text-primary-ink">Continue</button>
          )}
        </div>
      ) : null}
    </div>
  )
}
