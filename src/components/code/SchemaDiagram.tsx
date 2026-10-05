'use client'

import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { CodeSpec } from '@/lib/code/types'

type Table = CodeSpec['tables'][number]

/* Geometry. Fixed metrics keep every anchor exact, so a line can start at the row that holds
 * the foreign key and end at the row it references. */
const MIN_W = 196 // narrowest table
const HEAD = 26 // header height
const ROW = 20 // column row height
const GAP_X = 72 // space between layers, room for the lines to curve
const GAP_Y = 20 // space between tables in a layer
const PAD = 8 // canvas padding
const GRID = 22 // dot spacing on the canvas at 100%
const FIT_MARGIN = 16 // space kept round the tables when fitted
const FIT_BOTTOM = 44 // and under them, for the legend and zoom controls
const MIN_ZOOM = 0.3
const MAX_ZOOM = 1.8

const heightOf = (t: Table) => HEAD + t.columns.length * ROW
// Wide enough for the longest name and type side by side (mono at 11px and 10px).
const widthOf = (t: Table) =>
  Math.max(MIN_W, Math.ceil(t.name.length * 7.3 + 20), ...t.columns.map((c) => Math.ceil(22 + c.name.length * 6.7 + 14 + c.type.length * 6.1 + 9)))

interface Placed extends Table {
  x: number
  y: number
  w: number
  h: number
  index: Map<string, number>
}

/**
 * Tables in dependency layers: a table sits one layer right of the tables it points at, so the
 * arrows mostly flow one way and the schema reads as a hierarchy rather than a knot. Tables in a
 * cycle settle into the same layer.
 */
function layout(tables: Table[]): { placed: Placed[]; w: number; h: number } {
  const byName = new Map(tables.map((t) => [t.name.toLowerCase(), t]))
  const refs = (t: Table) =>
    t.columns
      .map((c) => c.fk?.split('.')[0]?.toLowerCase())
      .filter((n): n is string => !!n && n !== t.name.toLowerCase() && byName.has(n))

  const depth = new Map<string, number>()
  const resolve = (name: string, seen: Set<string>): number => {
    const key = name.toLowerCase()
    if (depth.has(key)) return depth.get(key)!
    if (seen.has(key)) return 0
    seen.add(key)
    const t = byName.get(key)
    const d = t ? refs(t).reduce((m, r) => Math.max(m, resolve(r, seen) + 1), 0) : 0
    seen.delete(key)
    depth.set(key, d)
    return d
  }
  for (const t of tables) resolve(t.name, new Set())

  const layers: Table[][] = []
  for (const t of tables) (layers[depth.get(t.name.toLowerCase()) ?? 0] ??= []).push(t)

  const placed: Placed[] = []
  let x = PAD
  let maxH = 0
  for (const layer of layers) {
    if (!layer) continue
    let y = PAD
    const layerW = Math.max(...layer.map(widthOf))
    for (const t of layer) {
      placed.push({ ...t, x, y, w: layerW, h: heightOf(t), index: new Map(t.columns.map((c, i) => [c.name.toLowerCase(), i])) })
      y += heightOf(t) + GAP_Y
    }
    maxH = Math.max(maxH, y - GAP_Y - PAD)
    x += layerW + GAP_X
  }
  return { placed, w: x - GAP_X + PAD, h: maxH + PAD * 2 }
}

/** A key as a database tool draws one: solid for a primary key, outlined for a foreign key. */
function KeyGlyph({ x, y, filled }: { x: number; y: number; filled: boolean }) {
  return (
    <g
      transform={`translate(${x} ${y})`}
      stroke="var(--color-accent)"
      strokeOpacity={filled ? 1 : 0.6}
      strokeWidth="1.1"
      strokeLinecap="round"
      fill="none"
    >
      <circle cx="3.2" cy="5" r="2.4" fill={filled ? 'var(--color-accent)' : 'none'} />
      <path d="M5.6 5 H11" />
      <path d="M8.4 5 V7.4" />
      <path d="M10.4 5 V6.9" />
    </g>
  )
}

/** Vertical centre of a column's row, or of the header when the column is not found. */
function rowY(t: Placed, column?: string) {
  const i = column ? t.index.get(column.toLowerCase()) : undefined
  return i == null ? t.y + HEAD / 2 : t.y + HEAD + i * ROW + ROW / 2
}

/**
 * The database, drawn: every table with its columns and types, and a line from each foreign key
 * to the column it references. Drag to pan; the buttons (or ctrl + scroll) zoom.
 */
export const SchemaDiagram = memo(function SchemaDiagram({ tables, label }: { tables: Table[]; label?: string | null }) {
  const { placed, w, h } = useMemo(() => layout(tables), [tables])
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [hover, setHover] = useState<string | null>(null)
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const uid = `schema${useId().replace(/[^\w-]/g, '')}`

  // Open on the whole schema: it sits in a narrow column beside the editor, and a diagram at
  // full size would be mostly off-screen.
  // Room is left at the bottom for the legend and the zoom controls.
  const fit = useCallback(() => {
    const box = viewport.current?.getBoundingClientRect()
    if (!box || !box.width) return
    const room = { w: box.width - 2 * FIT_MARGIN, h: box.height - FIT_MARGIN - FIT_BOTTOM }
    const z = Math.min(1, room.w / w, room.h / h)
    setZoom(z)
    setPan({ x: (box.width - w * z) / 2, y: FIT_MARGIN + (room.h - h * z) / 2 })
  }, [w, h])

  useEffect(() => {
    const el = viewport.current
    if (!el) return
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [fit])

  const at = (name: string) => placed.find((p) => p.name.toLowerCase() === name.toLowerCase())
  const edges = placed.flatMap((t) =>
    t.columns.flatMap((c) => {
      const [target, col] = c.fk?.split('.') ?? []
      const to = target ? at(target) : undefined
      return to ? [{ from: t, fromCol: c.name, to, toCol: col, id: `${t.name}.${c.name}` }] : []
    }),
  )
  const active = (name: string) =>
    !hover ||
    hover === name ||
    edges.some((e) => (e.from.name === hover && e.to.name === name) || (e.to.name === hover && e.from.name === name))

  const zoomBy = (d: number) => setZoom((z) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z + d)))

  return (
    <div
      ref={viewport}
      className="relative mt-6 h-[420px] cursor-grab touch-none overflow-hidden rounded-control border border-rule bg-surface-2 active:cursor-grabbing"
      // A dotted grid that moves and scales with the tables, so dragging reads as moving a canvas.
      style={{
        backgroundImage: 'radial-gradient(var(--color-rule-strong) 1px, transparent 1.2px)',
        backgroundSize: `${GRID * zoom}px ${GRID * zoom}px`,
        backgroundPosition: `${pan.x}px ${pan.y}px`,
      }}
      onPointerDown={(e) => {
        if ((e.target as Element).closest('button')) return
        drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (d) setPan({ x: d.px + (e.clientX - d.x), y: d.py + (e.clientY - d.y) })
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onWheel={(e) => {
        if (!e.ctrlKey && !e.metaKey) return
        e.preventDefault()
        setZoom((z) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z - e.deltaY * 0.002)))
      }}
    >
      <svg
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        className="absolute top-0 left-0 origin-top-left select-none"
        style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
        role="img"
        aria-label={`Tables in ${label ?? 'the database'}: ${tables.map((t) => t.name).join(', ')}`}
      >
        <defs>
          {(['ink-faint', 'accent'] as const).map((c) => (
            <marker key={c} id={`${uid}-${c}`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M0 0.5 L7.5 4 L0 7.5 z" fill={`var(--color-${c})`} />
            </marker>
          ))}
          <filter id={`${uid}-shadow`} x="-10%" y="-10%" width="120%" height="130%">
            <feDropShadow dx="0" dy="1" stdDeviation="1.6" floodColor="#0c0a09" floodOpacity="0.08" />
          </filter>
        </defs>

        {/* Relationships, under the tables so they never cross text. */}
        {edges.map((e) => {
          const y1 = rowY(e.from, e.fromCol)
          const y2 = rowY(e.to, e.toCol)
          const leftward = e.to.x + e.to.w <= e.from.x
          const x1 = leftward ? e.from.x : e.from.x + e.from.w
          const x2 = leftward ? e.to.x + e.to.w : e.to.x
          const dx = Math.max(36, Math.abs(x2 - x1) * 0.45)
          const lit = hover === e.from.name || hover === e.to.name
          const stroke = lit ? 'var(--color-accent)' : 'var(--color-ink-faint)'
          return (
            <g key={e.id} opacity={hover && !lit ? 0.15 : lit ? 1 : 0.55}>
              <path
                d={`M${x1} ${y1} C${leftward ? x1 - dx : x1 + dx} ${y1}, ${leftward ? x2 + dx : x2 - dx} ${y2}, ${x2} ${y2}`}
                fill="none"
                stroke={stroke}
                strokeWidth={lit ? 1.6 : 1.1}
                markerEnd={`url(#${uid}-${lit ? 'accent' : 'ink-faint'})`}
              />
              <circle cx={x1} cy={y1} r="2.4" fill={stroke} />
            </g>
          )
        })}

        {placed.map((t) => {
          const on = hover === t.name
          return (
            <g key={t.name} opacity={active(t.name) ? 1 : 0.3} onMouseEnter={() => setHover(t.name)} onMouseLeave={() => setHover(null)}>
              <rect
                x={t.x}
                y={t.y}
                width={t.w}
                height={t.h}
                rx="6"
                fill="var(--color-surface)"
                stroke={on ? 'var(--color-accent)' : 'var(--color-rule-strong)'}
                filter={`url(#${uid}-shadow)`}
              />
              {/* Header: rounded on top only. */}
              <rect x={t.x + 0.5} y={t.y + 0.5} width={t.w - 1} height={HEAD} rx="5.5" fill="var(--color-accent-soft)" />
              <rect x={t.x + 0.5} y={t.y + HEAD - 6} width={t.w - 1} height="6.5" fill="var(--color-accent-soft)" />
              <rect x={t.x} y={t.y + HEAD} width={t.w} height="1" fill="var(--color-rule)" />
              <text x={t.x + 11} y={t.y + HEAD / 2 + 4.5} fill="var(--color-accent)" className="font-mono text-[12px] font-semibold">
                {t.name}
              </text>
              <text x={t.x + t.w - 10} y={t.y + HEAD / 2 + 4} textAnchor="end" fill="var(--color-ink-faint)" className="font-mono text-[10px]">
                {t.columns.length}
              </text>
              {t.columns.map((c, i) => {
                const y = t.y + HEAD + i * ROW
                return (
                  <g key={c.name}>
                    {i > 0 ? <rect x={t.x + 8} y={y} width={t.w - 16} height="1" fill="var(--color-rule)" opacity="0.7" /> : null}
                    {c.pk || c.fk ? <KeyGlyph x={t.x + 7} y={y + ROW / 2 - 5} filled={!!c.pk} /> : null}
                    <text x={t.x + 23} y={y + ROW / 2 + 3.5} fill="var(--color-ink)" className={`font-mono text-[11px] ${c.pk ? 'font-semibold' : ''}`}>
                      {c.name}
                    </text>
                    <text x={t.x + t.w - 10} y={y + ROW / 2 + 3.5} textAnchor="end" fill="var(--color-ink-faint)" className="font-mono text-[10px]">
                      {c.type}
                    </text>
                  </g>
                )
              })}
            </g>
          )
        })}
      </svg>

      <div className="absolute bottom-2.5 left-2.5 flex items-center gap-3 rounded-[4px] border border-rule bg-surface/95 px-2.5 py-1 text-micro text-ink-muted shadow-sm">
        <span className="flex items-center gap-1.5">
          <svg width="13" height="11" aria-hidden>
            <KeyGlyph x={0} y={0} filled />
          </svg>
          Primary key
        </span>
        <span className="flex items-center gap-1.5">
          <svg width="13" height="11" aria-hidden>
            <KeyGlyph x={0} y={0} filled={false} />
          </svg>
          Foreign key
        </span>
      </div>

      <div className="absolute right-2.5 bottom-2.5 flex items-center overflow-hidden rounded-[4px] border border-rule bg-surface/95 text-micro text-ink-muted shadow-sm">
        <button type="button" onClick={() => zoomBy(-0.15)} aria-label="Zoom out" className="grid size-7 place-items-center hover:bg-surface-2 hover:text-ink">
          −
        </button>
        <span className="w-11 text-center tabular-nums">{Math.round(zoom * 100)}%</span>
        <button type="button" onClick={() => zoomBy(0.15)} aria-label="Zoom in" className="grid size-7 place-items-center hover:bg-surface-2 hover:text-ink">
          +
        </button>
        <button type="button" onClick={fit} className="h-7 border-l border-rule px-2.5 hover:bg-surface-2 hover:text-ink">
          Fit
        </button>
      </div>
    </div>
  )
})
