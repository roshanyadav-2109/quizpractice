'use client'

/**
 * Pen on the question: a see-through drawing layer over the question and its options, for explaining a question to
 * someone watching (or working it out on top of it). Each question has its own ink, kept in this browser for 5 hours
 * after it was last changed. Nothing is uploaded or marked.
 */
import { useCallback, useEffect, useRef, useState, useLayoutEffect, type PointerEvent as ReactPointerEvent } from 'react'
import { ArrowUUpLeft, Circle, Eraser, Highlighter, LineSegment, PencilSimple, Square, Trash, X } from '@/components/ui/icons'

type Tool = 'pen' | 'highlighter' | 'line' | 'rect' | 'ellipse' | 'eraser'
type Point = [number, number]
interface Stroke {
  tool: Exclude<Tool, 'eraser'>
  colour: string
  /** A path for pen and highlighter; the two corners for a shape. */
  points: Point[]
}

const COLOURS = [
  { name: 'Black', value: '#1d1d1f' },
  { name: 'Red', value: '#ff3b30' },
  { name: 'Blue', value: '#007aff' },
  { name: 'Green', value: '#34c759' },
]
const TOOLS = [
  { tool: 'pen', label: 'Pen', Icon: PencilSimple },
  { tool: 'highlighter', label: 'Highlighter', Icon: Highlighter },
  { tool: 'line', label: 'Line', Icon: LineSegment },
  { tool: 'rect', label: 'Rectangle', Icon: Square },
  { tool: 'ellipse', label: 'Circle', Icon: Circle },
  { tool: 'eraser', label: 'Eraser', Icon: Eraser },
] as const

interface Page {
  strokes: Stroke[]
  /** The question column's width when the first mark was made: the marks only line up at that layout. */
  width: number | null
}
const BLANK: Page = { strokes: [], width: null }

const PREFIX = 'qp-ink:'
const KEEP_MS = 5 * 60 * 60 * 1000

function load(key: string): Page {
  try {
    const saved = JSON.parse(window.localStorage.getItem(PREFIX + key) ?? 'null') as { t: number; w: number | null; s: Stroke[] } | null
    return saved && Date.now() - saved.t < KEEP_MS && Array.isArray(saved.s) ? { strokes: saved.s, width: saved.w } : BLANK
  } catch {
    return BLANK
  }
}

function save(key: string, page: Page) {
  try {
    if (page.strokes.length) window.localStorage.setItem(PREFIX + key, JSON.stringify({ t: Date.now(), w: page.width, s: page.strokes }))
    else window.localStorage.removeItem(PREFIX + key)
  } catch {
    // Storage full or blocked: the ink stays for this visit only.
  }
}

function clearOld() {
  try {
    const keys = Array.from({ length: window.localStorage.length }, (_, i) => window.localStorage.key(i))
    for (const key of keys) {
      if (!key?.startsWith(PREFIX)) continue
      if (!load(key.slice(PREFIX.length)).strokes.length) window.localStorage.removeItem(key)
    }
  } catch {
    // Storage blocked: nothing is kept anyway.
  }
}

export interface Ink {
  open: boolean
  toggle: () => void
  close: () => void
  tool: Tool
  setTool: (tool: Tool) => void
  colour: string
  setColour: (colour: string) => void
  strokes: Stroke[]
  width: number | null
  /** Replaces this question's ink; `keep` says whether the change can be undone, `width` is the column's width now. */
  change: (next: Stroke[], keep?: boolean, width?: number) => void
  undo: () => void
  canUndo: boolean
}

/** The pen's state for the question on screen. */
export function useQuestionInk(key: string): Ink {
  const [open, setOpen] = useState(false)
  const [tool, setTool] = useState<Tool>('pen')
  const [colour, setColour] = useState(COLOURS[1].value)
  // Ink by question, read from the browser the first time a question is shown.
  const [all, setAll] = useState<Record<string, Page>>({})
  const [history, setHistory] = useState<Record<string, Stroke[][]>>({})

  useEffect(clearOld, [])
  const widthSeen = useRef<Record<string, number>>({})
  useEffect(() => {
    const width = all[key]?.width
    if (width) widthSeen.current[key] = width
  }, [all, key])
  useEffect(() => {
    const timer = window.setTimeout(() => setAll((current) => (key in current ? current : { ...current, [key]: load(key) })), 0)
    return () => window.clearTimeout(timer)
  }, [key])

  const page = all[key] ?? BLANK
  const change = useCallback(
    (next: Stroke[], keep = true, width?: number) => {
      const now = all[key] ?? BLANK
      if (keep) setHistory((current) => ({ ...current, [key]: [...(current[key] ?? []).slice(-49), now.strokes] }))
      const updated = { strokes: next, width: next.length ? (now.width ?? width ?? null) : null }
      setAll((current) => ({ ...current, [key]: updated }))
      save(key, updated)
    },
    [all, key],
  )
  const undo = () => {
    const past = history[key] ?? []
    const previous = past.at(-1)
    if (!previous) return
    setHistory((current) => ({ ...current, [key]: past.slice(0, -1) }))
    // Undoing a Clear brings the marks back; the layout they belong to is the one they were saved with.
    change(previous, false, widthSeen.current[key])
  }

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  return {
    open,
    toggle: () => setOpen((value) => !value),
    close: () => setOpen(false),
    tool,
    setTool,
    colour,
    setColour,
    strokes: page.strokes,
    width: page.width,
    change,
    undo,
    canUndo: (history[key]?.length ?? 0) > 0,
  }
}

/** The button that turns the pen on and off, named for the teachers and mentors it is meant for (anyone can use it). Not on a phone: drawing there fights with scrolling. */
export function InkButton({ ink }: { ink: Ink }) {
  return (
    <button
      type="button"
      onClick={ink.toggle}
      aria-pressed={ink.open}
      title="For teachers and mentors: write on the question while you explain it"
      // A special tab: pink with a soft fade and a faint sheen across its top half, and an underline on hover.
      className={`group relative hidden h-9 items-center gap-2 overflow-hidden rounded-[8px] px-4 text-meta font-semibold backdrop-blur-sm transition-[filter,box-shadow] duration-200 hover:brightness-105 md:inline-flex ${
        ink.open
          ? 'bg-[linear-gradient(100deg,#d61f74_0%,#e8368c_100%)] text-white shadow-[0_4px_14px_rgba(219,39,119,0.38)]'
          : 'bg-[linear-gradient(100deg,#ec4899_0%,#f45ca6_100%)] text-white shadow-[0_2px_8px_rgba(236,72,153,0.24)] hover:shadow-[0_4px_14px_rgba(236,72,153,0.36)]'
      }`}
    >
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-[linear-gradient(180deg,rgba(255,255,255,0.18),rgba(255,255,255,0.04))]" />
      <PencilSimple size={16} weight="fill" aria-hidden="true" className="relative" />
      <span className="relative underline-offset-4 group-hover:underline">Educator pen</span>
    </button>
  )
}

const path = (points: Point[]) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ') + (points.length === 1 ? ' l0.1 0' : '')

function Shape({ stroke }: { stroke: Stroke }) {
  const common = {
    fill: 'none',
    stroke: stroke.colour,
    strokeWidth: stroke.tool === 'highlighter' ? 18 : 2.5,
    strokeOpacity: stroke.tool === 'highlighter' ? 0.3 : 1,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  }
  const [x1, y1] = stroke.points[0]
  const [x2, y2] = stroke.points.at(-1) as Point
  if (stroke.tool === 'line') return <line x1={x1} y1={y1} x2={x2} y2={y2} {...common} />
  if (stroke.tool === 'rect') return <rect x={Math.min(x1, x2)} y={Math.min(y1, y2)} width={Math.abs(x2 - x1)} height={Math.abs(y2 - y1)} {...common} />
  if (stroke.tool === 'ellipse') return <ellipse cx={(x1 + x2) / 2} cy={(y1 + y2) / 2} rx={Math.abs(x2 - x1) / 2} ry={Math.abs(y2 - y1) / 2} {...common} />
  return <path d={path(stroke.points)} {...common} />
}

/** Distance from a point to the segment a-b. */
function distance([px, py]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const dx = bx - ax
  const dy = by - ay
  const t = dx || dy ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))) : 0
  return Math.hypot(px - ax - t * dx, py - ay - t * dy)
}

/** Whether the eraser at `point` touches the stroke's line. */
function touches(stroke: Stroke, point: Point): boolean {
  const [x1, y1] = stroke.points[0]
  const [x2, y2] = stroke.points.at(-1) as Point
  let line = stroke.points
  if (stroke.tool === 'rect') line = [[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]]
  if (stroke.tool === 'ellipse') {
    line = Array.from({ length: 33 }, (_, i): Point => {
      const angle = (i / 32) * Math.PI * 2
      return [(x1 + x2) / 2 + (Math.abs(x2 - x1) / 2) * Math.cos(angle), (y1 + y2) / 2 + (Math.abs(y2 - y1) / 2) * Math.sin(angle)]
    })
  }
  const reach = stroke.tool === 'highlighter' ? 14 : 8
  return line.some((from, i) => distance(point, from, line[i + 1] ?? from) <= reach)
}

/** The room the tools take at the left edge, in pixels. */
const TOOLS_ROOM = 146
/** The same for the smaller wheel shown when the question has less room (the rough-work board beside it). */
const SMALL_TOOLS_ROOM = 122

/**
 * The ink itself, laid over the question column so it scrolls with the question. With the pen off it only shows
 * what was written and lets clicks through to the options.
 */
export function InkLayer({ ink }: { ink: Ink }) {
  const [draft, setDraft] = useState<Stroke | null>(null)
  const drawing = useRef<Stroke | null>(null)
  const erased = useRef<Stroke[] | null>(null)
  const remembered = useRef(false)

  const layer = useRef<SVGSVGElement>(null)
  // Opening the rough-work board or resizing the window narrows the question, which would move the words out from
  // under the marks. A marked question keeps its layout instead and is shrunk to fit; with the pen on and little
  // room beside it, it also moves clear of the tools.
  useLayoutEffect(() => {
    const column = layer.current?.parentElement
    const frame = column?.parentElement
    if (!column || !frame) return
    const reset = () => {
      column.style.width = column.style.maxWidth = column.style.zoom = column.style.marginLeft = ''
    }
    const fit = () => {
      reset()
      if (!window.matchMedia('(min-width: 768px)').matches) return
      const width = ink.width ?? column.offsetWidth
      const room = frame.clientWidth < 900 ? SMALL_TOOLS_ROOM : TOOLS_ROOM
      const tools = ink.open && (frame.clientWidth - width) / 2 < room ? room : 0
      if (tools) column.style.marginLeft = `${tools}px`
      if (ink.width) {
        const scale = Math.min(1, (frame.clientWidth - tools) / ink.width)
        column.style.width = column.style.maxWidth = `${ink.width}px`
        column.style.zoom = String(scale)
        if (tools) column.style.marginLeft = `${tools / scale}px`
      } else if (tools) {
        column.style.width = `${frame.clientWidth - tools}px`
      }
    }
    fit()
    const watch = new ResizeObserver(fit)
    watch.observe(frame)
    return () => {
      watch.disconnect()
      reset()
    }
  }, [ink.width, ink.open])

  const at = (event: ReactPointerEvent<SVGSVGElement>): Point => {
    const box = event.currentTarget.getBoundingClientRect()
    // A shrunk column draws smaller than it lays out: marks are kept in the layout's own measure.
    const column = event.currentTarget.parentElement as HTMLElement
    const scale = column.getBoundingClientRect().width / column.offsetWidth || 1
    return [Math.round(((event.clientX - box.left) / scale) * 10) / 10, Math.round(((event.clientY - box.top) / scale) * 10) / 10]
  }
  const erase = (point: Point) => {
    const now = erased.current ?? ink.strokes
    const left = now.filter((stroke) => !touches(stroke, point))
    if (left.length === now.length) return
    // The first stroke rubbed out in a drag is the step Undo goes back over.
    ink.change(left, !remembered.current)
    remembered.current = true
    erased.current = left
  }

  const down = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    const point = at(event)
    if (ink.tool === 'eraser') {
      erased.current = ink.strokes
      remembered.current = false
      erase(point)
      return
    }
    drawing.current = { tool: ink.tool, colour: ink.colour, points: [point] }
    setDraft(drawing.current)
  }
  const move = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (ink.tool === 'eraser') {
      if (erased.current) erase(at(event))
      return
    }
    const stroke = drawing.current
    if (!stroke) return
    const freehand = stroke.tool === 'pen' || stroke.tool === 'highlighter'
    drawing.current = { ...stroke, points: freehand ? [...stroke.points, at(event)] : [stroke.points[0], at(event)] }
    setDraft(drawing.current)
  }
  const up = () => {
    const stroke = drawing.current
    drawing.current = null
    erased.current = null
    setDraft(null)
    if (stroke) ink.change([...ink.strokes, stroke], true, layer.current?.parentElement?.offsetWidth)
  }

  return (
    <svg
      ref={layer}
      aria-hidden="true"
      onPointerDown={ink.open ? down : undefined}
      onPointerMove={ink.open ? move : undefined}
      onPointerUp={ink.open ? up : undefined}
      onPointerCancel={ink.open ? up : undefined}
      className={`absolute inset-0 z-[5] h-full w-full overflow-visible max-md:hidden ${
        ink.open ? 'cursor-crosshair touch-none select-none' : 'pointer-events-none'
      }`}
    >
      {ink.strokes.map((stroke, i) => (
        <Shape key={i} stroke={stroke} />
      ))}
      {draft ? <Shape stroke={draft} /> : null}
    </svg>
  )
}

/** The wheel's radius, and how far from its centre the tools and the colours sit. */
const WHEEL = 150
const OUTER = 119
const INNER = 72
/** The room between the left of the fan and the arcs. */
const INSET = 8

/** Where the i-th of n things sits on an arc, from the top of the half-wheel to the bottom. */
function onArc(radius: number, i: number, n: number, size: number) {
  const angle = -Math.PI / 2 + ((i + 0.5) * Math.PI) / n
  return { left: INSET + radius * Math.cos(angle) - size / 2, top: WHEEL + radius * Math.sin(angle) - size / 2, width: size, height: size }
}

/** As on the Dock, a key swells as the pointer nears it, and its neighbours a little less. */
function magnify(wheel: HTMLElement, x: number, y: number) {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  for (const key of wheel.querySelectorAll<HTMLButtonElement>('button')) {
    const box = key.getBoundingClientRect()
    const near = still || key.disabled ? 0 : Math.max(0, 1 - Math.hypot(x - box.left - box.width / 2, y - box.top - box.height / 2) / 70)
    key.style.scale = near ? String(1 + 0.38 * near * near) : ''
  }
}

const KEY = 'absolute flex items-center justify-center rounded-full transition-[scale,background-color,color] duration-100 ease-out active:brightness-90 disabled:opacity-25 motion-reduce:transition-none'
const IDLE = 'text-[#1d1d1f] hover:bg-black/[0.05]'
const PICKED = 'bg-[#007aff] text-white shadow-[0_1px_3px_rgba(0,0,0,0.22)]'

/** The tools, fanned in a half-circle at the left edge of the question while the pen is on, with no panel behind them. */
export function InkToolbar({ ink, small = false }: { ink: Ink; small?: boolean }) {
  /** The name shown beside the wheel for the key under the pointer. */
  const [hint, setHint] = useState<{ text: string; top: number } | null>(null)
  if (!ink.open) return null
  const keys = [
    ...TOOLS.map(({ tool, label, Icon }) => ({ label, Icon, picked: ink.tool === tool, off: false, run: () => ink.setTool(tool) })),
    { label: 'Undo', Icon: ArrowUUpLeft, picked: false, off: !ink.canUndo, run: ink.undo },
    { label: 'Clear this question', Icon: Trash, picked: false, off: !ink.strokes.length, run: () => ink.change([]) },
  ]
  const naming = (text: string, top: number) => ({
    onPointerEnter: () => setHint({ text, top }),
    onFocus: () => setHint({ text, top }),
    onBlur: () => setHint(null),
  })
  return (
    <div
      role="toolbar"
      aria-label="Pen tools"
      onPointerMove={(event) => magnify(event.currentTarget, event.clientX, event.clientY)}
      onPointerLeave={(event) => {
        magnify(event.currentTarget, -999, -999)
        setHint(null)
      }}
      className="absolute top-1/2 left-4 z-20 -translate-y-1/2 max-md:hidden"
      style={{ width: WHEEL + INSET, height: WHEEL * 2, zoom: small ? 0.66 : 0.8 }}
    >
      <div className="ink-wheel absolute inset-0 origin-left">
        {keys.map(({ label, Icon, picked, off, run }, i) => {
          const place = onArc(OUTER, i, keys.length, 36)
          return (
            <button
              key={label}
              type="button"
              onClick={run}
              disabled={off}
              aria-pressed={picked}
              aria-label={label}
              {...naming(label, place.top + 18)}
              className={`${KEY} ${picked ? PICKED : Icon === Trash ? 'text-[#1d1d1f] hover:text-[#c4342b]' : IDLE}`}
              style={place}
            >
              <Icon size={19} weight={picked ? 'fill' : 'regular'} aria-hidden="true" />
            </button>
          )
        })}

        {COLOURS.map((colour, i) => {
          const place = onArc(INNER, i, COLOURS.length, 20)
          return (
            <button
              key={colour.value}
              type="button"
              onClick={() => ink.setColour(colour.value)}
              aria-pressed={ink.colour === colour.value}
              aria-label={colour.name}
              {...naming(colour.name, place.top + 10)}
              className={`${KEY} shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.18)]`}
              style={{ ...place, backgroundColor: colour.value, outline: ink.colour === colour.value ? `2px solid ${colour.value}` : 'none', outlineOffset: 3 }}
            />
          )
        })}

        <button
          type="button"
          onClick={ink.close}
          aria-label="Put the pen away"
          {...naming('Done (Esc)', WHEEL)}
          className={`${KEY} text-[#6e6e73] hover:bg-black/[0.06] hover:text-[#1d1d1f]`}
          style={{ left: 8 + INSET, top: WHEEL - 16, width: 32, height: 32 }}
        >
          <X size={15} weight="bold" aria-hidden="true" />
        </button>
      </div>

      {hint ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -translate-y-1/2 rounded-[7px] bg-[rgba(246,246,248,0.85)] px-2.5 py-1 text-micro whitespace-nowrap text-[#1d1d1f] shadow-[0_6px_18px_rgba(0,0,0,0.16),0_0_0_0.5px_rgba(0,0,0,0.14)] backdrop-blur-xl"
          style={{ left: WHEEL + INSET + 12, top: hint.top }}
        >
          {hint.text}
        </span>
      ) : null}
      <style>{`@keyframes ink-wheel{from{transform:scale(.7);opacity:0}to{transform:none;opacity:1}}.ink-wheel{animation:ink-wheel .28s cubic-bezier(.32,1.25,.6,1)}@media (prefers-reduced-motion:reduce){.ink-wheel{animation:none}}`}</style>
    </div>
  )
}
