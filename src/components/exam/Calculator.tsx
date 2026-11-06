'use client'

import { buttonClass } from '@/components/ui/primitives'
import { useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { initialState, press, type Key } from '@/lib/calculator/engine'
import { Calculator as CalculatorIcon, DotsSixVertical, X } from '@/components/ui/icons'

/**
 * The paper's calculator: the scientific calculator of computer-based exams, with the same keys in the same places
 * and the same workings (src/lib/calculator/engine.ts), so practice here is practice for the exam screen. A wide
 * window over the question: on a wide screen it is dragged by its top bar; on a phone it sits at the bottom. Its button
 * is in the paper's top bar, and on a phone a round one at the bottom right, above the Previous / Next bar.
 *
 * The keyboard works too, while the calculator has the focus (it takes it when opened, and after a click on it), so
 * typing an answer into the paper never reaches it (KEYBOARD below). Closing or minimising it keeps the sum and the
 * memory for the rest of the paper.
 */

type Tone = 'plain' | 'clear' | 'equals'

interface Pad {
  label: ReactNode
  key: Key
  title: string
  tone?: Tone
  /** Two columns wide (← and 0), or two rows tall (=). */
  wide?: boolean
  tall?: boolean
  /** The long names (sinh⁻¹…) in smaller type, as there. */
  small?: boolean
}

const sup = (base: string, power: string) => (
  <>
    {base}
    <sup className="text-[0.7em]">{power}</sup>
  </>
)
const sub = (base: string, low: string, after: string) => (
  <>
    {base}
    <sub className="text-[0.7em]">{low}</sub>
    {after}
  </>
)

const digit = (d: string): Pad => ({ label: d, key: { kind: 'digit', digit: d }, title: d === '.' ? 'Decimal point' : d })
const fn = (label: ReactNode, key: Key, title: string, small = false): Pad => ({ label, key, title, small })

/** The keys under the memory row, row by row, as on the exam calculator. */
const KEYS: Pad[][] = [
  [
    fn('sinh', { kind: 'unary', fn: 'sinh' }, 'Hyperbolic sine', true),
    fn('cosh', { kind: 'unary', fn: 'cosh' }, 'Hyperbolic cosine', true),
    fn('tanh', { kind: 'unary', fn: 'tanh' }, 'Hyperbolic tangent', true),
    fn('Exp', { kind: 'binary', op: 'exp10' }, 'Times ten to the power of the next number'),
    fn('(', { kind: 'open' }, 'Open bracket'),
    fn(')', { kind: 'close' }, 'Close bracket'),
    { label: '←', key: { kind: 'back' }, title: 'Delete the last digit', tone: 'clear', wide: true },
    { label: 'C', key: { kind: 'clear' }, title: 'Clear all', tone: 'clear' },
    { label: '+/-', key: { kind: 'negate' }, title: 'Change sign', tone: 'clear' },
    fn('√', { kind: 'unary', fn: 'sqrt' }, 'Square root'),
  ],
  [
    fn(sup('sinh', '-1'), { kind: 'unary', fn: 'asinh' }, 'Inverse hyperbolic sine', true),
    fn(sup('cosh', '-1'), { kind: 'unary', fn: 'acosh' }, 'Inverse hyperbolic cosine', true),
    fn(sup('tanh', '-1'), { kind: 'unary', fn: 'atanh' }, 'Inverse hyperbolic tangent', true),
    fn(sub('log', '2', 'x'), { kind: 'unary', fn: 'log2' }, 'Log base 2'),
    fn('ln', { kind: 'unary', fn: 'ln' }, 'Natural log'),
    fn('log', { kind: 'unary', fn: 'log' }, 'Log base 10'),
    digit('7'),
    digit('8'),
    digit('9'),
    fn('/', { kind: 'binary', op: '/' }, 'Divide'),
    fn('%', { kind: 'binary', op: '%' }, 'Percent: a % b is a per cent of b'),
  ],
  [
    fn('π', { kind: 'const', name: 'pi' }, 'Pi'),
    fn('e', { kind: 'const', name: 'e' }, 'e'),
    fn('n!', { kind: 'unary', fn: 'fact' }, 'Factorial'),
    fn(sub('log', 'y', 'x'), { kind: 'binary', op: 'logy' }, 'Log of x to the base y: x, this key, then y'),
    fn(sup('e', 'x'), { kind: 'unary', fn: 'exp' }, 'e to the power'),
    fn(sup('10', 'x'), { kind: 'unary', fn: 'pow10' }, '10 to the power'),
    digit('4'),
    digit('5'),
    digit('6'),
    fn('*', { kind: 'binary', op: '*' }, 'Multiply'),
    fn('1/x', { kind: 'unary', fn: 'inverse' }, 'Reciprocal'),
  ],
  [
    fn('sin', { kind: 'unary', fn: 'sin' }, 'Sine', true),
    fn('cos', { kind: 'unary', fn: 'cos' }, 'Cosine', true),
    fn('tan', { kind: 'unary', fn: 'tan' }, 'Tangent', true),
    fn(sup('x', 'y'), { kind: 'binary', op: 'pow' }, 'x to the power y'),
    fn(sup('x', '3'), { kind: 'unary', fn: 'cube' }, 'Cube'),
    fn(sup('x', '2'), { kind: 'unary', fn: 'square' }, 'Square'),
    digit('1'),
    digit('2'),
    digit('3'),
    fn('-', { kind: 'binary', op: '-' }, 'Subtract'),
    { label: '=', key: { kind: 'equals' }, title: 'Equals', tone: 'equals', tall: true },
  ],
  [
    fn(sup('sin', '-1'), { kind: 'unary', fn: 'asin' }, 'Inverse sine', true),
    fn(sup('cos', '-1'), { kind: 'unary', fn: 'acos' }, 'Inverse cosine', true),
    fn(sup('tan', '-1'), { kind: 'unary', fn: 'atan' }, 'Inverse tangent', true),
    fn(
      <>
        <sup className="text-[0.7em]">y</sup>√x
      </>,
      { kind: 'binary', op: 'root' },
      'y-th root of x: x, this key, then y',
    ),
    fn('∛', { kind: 'unary', fn: 'cbrt' }, 'Cube root'),
    fn('|x|', { kind: 'unary', fn: 'abs' }, 'Absolute value'),
    { ...digit('0'), wide: true },
    digit('.'),
    fn('+', { kind: 'binary', op: '+' }, 'Add'),
  ],
]

const MEMORY = [
  { label: 'MC', op: 'MC', title: 'Clear the memory' },
  { label: 'MR', op: 'MR', title: 'Recall the memory' },
  { label: 'MS', op: 'MS', title: 'Store the number shown' },
  { label: 'M+', op: 'M+', title: 'Add the number shown to the memory' },
  { label: 'M-', op: 'M-', title: 'Take the number shown from the memory' },
] as const

/** Keyboard keys and the calculator key each one presses. */
const KEYBOARD: Record<string, Key> = {
  '+': { kind: 'binary', op: '+' },
  '-': { kind: 'binary', op: '-' },
  '*': { kind: 'binary', op: '*' },
  x: { kind: 'binary', op: '*' },
  X: { kind: 'binary', op: '*' },
  '/': { kind: 'binary', op: '/' },
  '%': { kind: 'binary', op: '%' },
  '^': { kind: 'binary', op: 'pow' },
  '(': { kind: 'open' },
  ')': { kind: 'close' },
  '!': { kind: 'unary', fn: 'fact' },
  '.': { kind: 'digit', digit: '.' },
  ',': { kind: 'digit', digit: '.' },
  Enter: { kind: 'equals' },
  '=': { kind: 'equals' },
  Backspace: { kind: 'back' },
  Delete: { kind: 'clear' },
  c: { kind: 'clear' },
  C: { kind: 'clear' },
}

const TONE: Record<Tone, string> = {
  plain: 'border-rule-strong/60 bg-surface text-ink hover:bg-surface-2',
  clear: 'border-incorrect bg-incorrect text-on-solid hover:opacity-90',
  equals: 'border-correct bg-correct text-on-solid hover:opacity-90',
}
const KEY_CLASS =
  'flex min-w-0 items-center justify-center rounded-[4px] border border-b-[3px] font-medium leading-none tabular-nums transition-colors active:translate-y-px active:border-b'

/** Its size on a wide screen, for its first place. */
const WIDTH = 528
const HEIGHT = 360

const wideQuery = '(min-width: 640px)'
const subscribeWide = (change: () => void) => {
  const query = window.matchMedia(wideQuery)
  query.addEventListener('change', change)
  return () => query.removeEventListener('change', change)
}

export function Calculator({
  phoneButton = 'above-bar',
}: {
  /**
   * On a phone, where its button is: a round one above the paper's Previous / Next bar or in the corner when there is none,
   * none at all (another Calculator sits in the bar), or 'bar': a square button in that bar, beside the flag, shown on a phone
   * only. With 'bar' this one is the phone's alone: the top bar's button belongs to the other.
   */
  phoneButton?: 'above-bar' | 'corner' | 'none' | 'bar'
}) {
  const [open, setOpen] = useState(false)
  const [small, setSmall] = useState(false)
  const [help, setHelp] = useState(false)
  const [calc, setCalc] = useState(initialState)
  const [place, setPlace] = useState<{ x: number; y: number } | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  const drag = useRef<{ dx: number; dy: number } | null>(null)
  const panelId = useId()
  const angleName = useId()
  const wide = useSyncExternalStore(subscribeWide, () => window.matchMedia(wideQuery).matches, () => true)

  // Kept inside the window when the window gets smaller.
  useEffect(() => {
    if (!open) return
    const keep = () => setPlace((at) => (at ? clamp(at, panel.current) : at))
    window.addEventListener('resize', keep)
    return () => window.removeEventListener('resize', keep)
  }, [open])

  // Opened, it takes the focus, so the keyboard reaches it at once.
  useEffect(() => {
    if (open) panel.current?.focus({ preventScroll: true })
  }, [open])

  const tap = (key: Key) => setCalc((state) => press(state, key))

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key === 'Escape') {
      setOpen(false)
      return
    }
    const key = /^[0-9]$/.test(event.key) ? ({ kind: 'digit', digit: event.key } as const) : KEYBOARD[event.key]
    if (!key) return
    // Taken here: Enter does not also press the key that has the focus, and the paper's own shortcuts leave it alone.
    event.preventDefault()
    tap(key)
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (!wide || !panel.current || (event.target as HTMLElement).closest('button')) return
    const box = panel.current.getBoundingClientRect()
    drag.current = { dx: event.clientX - box.left, dy: event.clientY - box.top }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return
    setPlace(clamp({ x: event.clientX - drag.current.dx, y: event.clientY - drag.current.dy }, panel.current))
  }
  function endDrag() {
    drag.current = null
  }

  const keyText = 'text-[0.6875rem] sm:text-[0.8125rem]'
  const smallText = 'text-[0.625rem] sm:text-[0.71875rem]'

  function toggle() {
    // The first time at the right, low enough to leave the question numbers above it in sight; then wherever it was dragged.
    if (!place) setPlace({ x: Math.max(8, window.innerWidth - WIDTH - 20), y: Math.max(76, window.innerHeight - HEIGHT - 96) })
    setOpen((value) => !value)
  }

  return (
    <>
      {phoneButton === 'bar' ? (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={open ? 'Close the calculator' : 'Open the calculator'}
          title="Calculator"
          className={buttonClass('outline', 'md', `w-10 !px-0 md:hidden ${open ? '!bg-surface-2' : ''}`)}
        >
          <CalculatorIcon size={18} aria-hidden="true" />
        </button>
      ) : (
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={panelId}
        title="Calculator"
        className={`hidden h-10 shrink-0 items-center justify-center gap-2 rounded-control px-3 text-ui text-ink transition-colors hover:bg-surface-2 md:flex ${open ? 'bg-surface-2' : ''}`}
      >
        <CalculatorIcon size={20} aria-hidden="true" />
        <span className="hidden lg:inline">Calculator</span>
        <span className="sr-only">{open ? 'Close the calculator' : 'Open the calculator'}</span>
      </button>
      )}

      {/* Phone: the round button at the bottom right. Out of sight while the calculator is open (it has its own close). */}
      {open || phoneButton === 'none' || phoneButton === 'bar' ? null : (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={false}
          aria-controls={panelId}
          aria-label="Open the calculator"
          className={`fixed right-3 z-30 flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-ink shadow-[0_8px_20px_-6px_rgba(12,10,9,.45)] transition-transform active:scale-95 md:hidden ${
            phoneButton === 'corner' ? 'bottom-3' : 'bottom-[4.75rem]'
          }`}
        >
          <CalculatorIcon size={22} aria-hidden="true" />
        </button>
      )}

      {open ? (
        <div
          ref={panel}
          id={panelId}
          role="dialog"
          aria-label="Scientific calculator"
          tabIndex={-1}
          onKeyDown={onKeyDown}
          style={wide && place ? { left: place.x, top: place.y, width: WIDTH } : undefined}
          className="fixed inset-x-0 bottom-0 z-40 overflow-hidden rounded-t-card outline-none border border-rule-strong/60 bg-surface-3 shadow-[0_12px_32px_-12px_rgba(12,10,9,.35)] select-none sm:inset-x-auto sm:bottom-auto sm:rounded-control"
        >
          <div
            onPointerDown={startDrag}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            className="flex touch-none items-center gap-1 bg-accent py-1 pr-1 pl-2.5 text-accent-ink sm:cursor-grab sm:active:cursor-grabbing"
          >
            <DotsSixVertical size={16} aria-hidden="true" className="hidden opacity-70 sm:block" />
            <h2 className="flex-1 text-ui font-medium">Scientific Calculator</h2>
            <button
              type="button"
              onClick={() => setHelp((value) => !value)}
              aria-pressed={help}
              className={`h-7 rounded-control px-2.5 text-micro font-medium hover:bg-black/15 ${help ? 'bg-black/15' : 'bg-black/5'}`}
            >
              {help ? 'Back' : 'Help'}
            </button>
            <button
              type="button"
              onClick={() => setSmall((value) => !value)}
              aria-label={small ? 'Show the calculator' : 'Minimise the calculator'}
              title={small ? 'Show' : 'Minimise'}
              className="flex h-7 w-7 items-center justify-center rounded-control hover:bg-black/15"
            >
              <span aria-hidden="true" className={small ? 'h-2.5 w-2.5 rounded-[2px] border-[1.5px] border-current' : 'h-[2px] w-3 rounded-full bg-current'} />
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close the calculator"
              title="Close (the sum and the memory stay)"
              className="flex h-7 w-7 items-center justify-center rounded-control hover:bg-black/15"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>

          {small ? null : help ? (
            <div className="max-h-[22rem] overflow-y-auto p-4 text-meta text-ink-muted select-text">
              <p className="text-ui text-ink">The same keys and workings as the on-screen calculator of computer-based exams.</p>
              <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5">
                <li>Press C before you begin a new sum.</li>
                <li>
                  A function key (sin, x², log…) works at once on the number on the screen. The line above notes it: sind(30) is the sine of
                  30 degrees, sqr(…) a square, fact(…) a factorial.
                </li>
                <li>Choose Deg or Rad before you begin, not in the middle of a sum.</li>
                <li>× and ÷ are worked out before + and −. Close every bracket you open.</li>
                <li>
                  MS stores the number on the screen, M+ adds it to the memory, M- takes it away, MR brings the memory back, MC empties it.
                  An M shows while something is stored.
                </li>
                <li>A number can be up to 9 characters long.</li>
                <li>
                  The keyboard works too, once the calculator is clicked: the digits, + - * / ^ % ( ) ! and the dot; Enter for =,
                  Backspace for ←, Delete or C to clear, Esc to close. (The calculator on the exam screen takes clicks only.)
                </li>
                <li>After Infinity or a Math Error, only C works.</li>
              </ul>
            </div>
          ) : (
            <div className="p-2 sm:p-3">
              <div className="flex flex-col gap-1.5" aria-live="polite">
                <p
                  className="h-9 truncate rounded-[3px] border border-b-[3px] border-rule-strong/60 bg-surface px-2 text-right text-[1.125rem] leading-8 text-ink tabular-nums"
                  dir="ltr"
                >
                  {calc.line}
                </p>
                <p className="flex h-9 items-center gap-2 rounded-[3px] border border-b-[3px] border-rule-strong/60 bg-surface px-2 tabular-nums" dir="ltr">
                  <span className={`text-micro font-medium text-ink-muted ${calc.memoryOn ? '' : 'invisible'}`}>M</span>
                  <span className={`min-w-0 flex-1 truncate text-right text-[1.25rem] ${calc.error ? 'text-incorrect' : 'text-ink'}`}>{calc.display}</span>
                </p>
              </div>

              <div className="mt-2 grid grid-cols-11 gap-[3px] [grid-auto-rows:2.125rem] sm:gap-[5px] sm:[grid-auto-rows:1.875rem]">
                <button
                  type="button"
                  onClick={() => tap({ kind: 'binary', op: 'mod' })}
                  title="Remainder: a mod b"
                  className={`${KEY_CLASS} ${TONE.plain} ${keyText}`}
                >
                  mod
                </button>
                <div role="radiogroup" aria-label="Angles in" className={`col-span-2 flex items-center justify-center gap-1.5 text-ink ${smallText}`}>
                  {(['deg', 'rad'] as const).map((angle) => (
                    <label key={angle} className="flex cursor-pointer items-center gap-0.5">
                      <input
                        type="radio"
                        name={angleName}
                        checked={calc.angle === angle}
                        onChange={() => tap({ kind: 'angle', angle })}
                        className="h-3 w-3 accent-[var(--accent)]"
                      />
                      {angle === 'deg' ? 'Deg' : 'Rad'}
                    </label>
                  ))}
                </div>
                <div className="col-span-3" aria-hidden="true" />
                {MEMORY.map((memory) => (
                  <button
                    key={memory.op}
                    type="button"
                    onClick={() => tap({ kind: 'memory', op: memory.op })}
                    title={memory.title}
                    className={`${KEY_CLASS} ${TONE.plain} ${keyText}`}
                  >
                    {memory.label}
                  </button>
                ))}

                {KEYS.flat().map((pad, at) => (
                  <button
                    key={at}
                    type="button"
                    onClick={() => tap(pad.key)}
                    title={pad.title}
                    aria-label={pad.title}
                    className={`${KEY_CLASS} ${TONE[pad.tone ?? 'plain']} ${pad.small ? smallText : pad.tone === 'equals' ? 'text-[1.125rem]' : keyText} ${pad.wide ? 'col-span-2' : ''} ${pad.tall ? 'row-span-2' : ''}`}
                  >
                    {pad.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : null}
    </>
  )
}

/** A spot for the calculator's top-left corner that keeps all of it on the screen. */
function clamp(at: { x: number; y: number }, element: HTMLElement | null) {
  const width = element?.offsetWidth ?? WIDTH
  const height = element?.offsetHeight ?? HEIGHT
  return {
    x: Math.min(Math.max(8, at.x), Math.max(8, window.innerWidth - width - 8)),
    y: Math.min(Math.max(8, at.y), Math.max(8, window.innerHeight - height - 8)),
  }
}
