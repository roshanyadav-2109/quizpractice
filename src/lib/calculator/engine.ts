/**
 * The paper's calculator, worked the way the on-screen scientific calculator of computer-based exams works, so
 * practice here is practice for the real screen:
 *
 * - A function key (sin, x², n!, log…) acts at once on the number shown, and the line above notes it: `sind(30)`,
 *   `sqr(sqrt(9))`. A second function wraps the first.
 * - An operator key waits for the next number; × ÷ mod logᵧx come before + −, and xʸ ʸ√x % Exp before those. As soon
 *   as part of the sum can be worked out, the screen shows it (2 × 3 + shows 6).
 * - Two operators in a row: the second replaces the first. `=` after an operator uses the number shown again
 *   (5 + = is 10). Brackets left open are closed by `=`.
 * - A number typed straight before `(` is dropped, as there. `=` then a number starts a new sum; `=` then an
 *   operator carries on from the answer.
 * - Up to 9 characters can be typed. After Infinity or a Math Error only C works; a NaN (√ of a negative number) is
 *   shown and the sum can carry on, as there.
 * - What the screen shows is rounded as there (0.1 + 0.2 shows 0.3), and the next key works on what is shown.
 *
 * Everything here is a pure function of the state and the key, so it is tested without a screen.
 */

export type Angle = 'deg' | 'rad'

export type UnaryFn =
  | 'sin' | 'cos' | 'tan' | 'asin' | 'acos' | 'atan'
  | 'sinh' | 'cosh' | 'tanh' | 'asinh' | 'acosh' | 'atanh'
  | 'log2' | 'ln' | 'log' | 'exp' | 'pow10' | 'fact'
  | 'square' | 'cube' | 'sqrt' | 'cbrt' | 'abs' | 'inverse'

export type BinaryOp = '+' | '-' | '*' | '/' | '%' | 'mod' | 'pow' | 'root' | 'logy' | 'exp10'

export type Key =
  | { kind: 'digit'; digit: string }
  | { kind: 'const'; name: 'pi' | 'e' }
  | { kind: 'unary'; fn: UnaryFn }
  | { kind: 'binary'; op: BinaryOp }
  | { kind: 'open' }
  | { kind: 'close' }
  | { kind: 'equals' }
  | { kind: 'clear' }
  | { kind: 'back' }
  | { kind: 'negate' }
  | { kind: 'memory'; op: 'MC' | 'MR' | 'MS' | 'M+' | 'M-' }
  | { kind: 'angle'; angle: Angle }

type Slot = number | BinaryOp | '('

export interface CalcState {
  /** The big line: the number being typed, or the last answer. */
  display: string
  /** The small line above: the sum so far. */
  line: string
  /** Numbers and operators waiting for the rest of the sum, and open brackets. */
  stack: Slot[]
  /** What the big line holds: a number being typed, an operator's wait, a function's or a bracket's answer, or `=`'s. */
  source: 'typed' | 'operator' | 'function' | 'bracket' | 'answer'
  /** The next digit starts a new number. */
  fresh: boolean
  /** ← may take the last character off. */
  editable: boolean
  /** What the last function wrote at the end of the small line. */
  fnText: string
  /** Where each open bracket starts in the small line, and where the last closed one started. */
  groups: number[]
  lastGroup: number
  memory: number
  memoryOn: boolean
  angle: Angle
  error: boolean
}

export const initialState: CalcState = {
  display: '0',
  line: '',
  stack: [],
  source: 'typed',
  fresh: false,
  editable: true,
  fnText: '',
  groups: [],
  lastGroup: 0,
  memory: 0,
  memoryOn: false,
  angle: 'deg',
  error: false,
}

const MAX_TYPED = 9

const OP_TEXT: Record<BinaryOp, string> = {
  '+': '+',
  '-': '-',
  '*': '*',
  '/': '/',
  '%': '%',
  mod: 'mod',
  pow: '^',
  root: 'yroot',
  logy: 'logxBasey',
  exp10: 'e+',
}

const PRECEDENCE: Record<BinaryOp, number> = {
  '+': 1,
  '-': 1,
  '*': 2,
  '/': 2,
  mod: 2,
  logy: 2,
  '%': 3,
  pow: 3,
  root: 3,
  exp10: 3,
}

/** A function's name on the small line; the angle functions add d (degrees) or r (radians). */
function fnName(fn: UnaryFn, angle: Angle): string {
  const mode = angle === 'deg' ? 'd' : 'r'
  switch (fn) {
    case 'sin': case 'cos': case 'tan': case 'asin': case 'acos': case 'atan': case 'sinh': case 'cosh': case 'tanh':
      return fn + mode
    case 'asinh': return `sinh-1${mode}`
    case 'acosh': return `cosh-1${mode}`
    case 'atanh': return `tanh-1${mode}`
    case 'log2': return 'logXbase2'
    case 'ln': return 'ln'
    case 'log': return 'log'
    case 'exp': return 'powe'
    case 'pow10': return 'powten'
    case 'fact': return 'fact'
    case 'square': return 'sqr'
    case 'cube': return 'cube'
    case 'sqrt': return 'sqrt'
    case 'cbrt': return 'cuberoot'
    case 'abs': return 'abs'
    case 'inverse': return 'reciproc'
  }
}

// ---------------------------------------------------------------------------------------------- the maths

const MATH_ERROR = 'Math Error'

function toRadians(x: number, angle: Angle) {
  return angle === 'deg' ? x * (Math.PI / 180) : x
}
function fromRadians(x: number, angle: Angle) {
  return angle === 'deg' ? (180 / Math.PI) * x : x
}

// sin, cos and tan treat the whole multiples of a half or quarter turn as exact, the way the exam calculator does:
// sin 180° is 0, cos 90° is 0, tan 90° is a maths error.
function sin(x: number, angle: Angle): number {
  const r = toRadians(x, angle)
  return Number((Number(r.toFixed(8)) % Math.PI).toFixed(8)) === 0 ? 0 : Math.sin(r)
}
function cos(x: number, angle: Angle): number {
  const r = toRadians(x, angle)
  if (Number(r.toFixed(8)) % Number((Math.PI / 2).toFixed(8)) === 0) {
    return Number((Number(r.toFixed(8)) / (Math.PI / 2)).toFixed(8)) % 2 === 0 ? Math.cos(r) : 0
  }
  return Math.cos(r)
}
function tan(x: number, angle: Angle): number {
  const r = toRadians(x, angle)
  if (r % (Math.PI / 2) === 0) return (r / (Math.PI / 2)) % 2 === 0 ? 0 : Number.NaN
  return Math.tan(r)
}

/** Γ(n), by Lanczos' approximation (g = 7, nine terms): what n! is for a number that is not whole. */
function gamma(n: number): number {
  const p = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ]
  if (n < 0.5) return Math.PI / Math.sin(n * Math.PI) / gamma(1 - n)
  n -= 1
  let x = p[0]
  for (let i = 1; i < 9; i++) x += p[i] / (n + i)
  const t = n + 7.5
  return Math.sqrt(2 * Math.PI) * Math.pow(t, n + 0.5) * Math.exp(-t) * x
}

function factorial(n: number): number {
  if (n > 170) return Number.POSITIVE_INFINITY
  if (n === 0 || n === 1) return 1
  if (n < 0) return Number.NaN
  if (n % 1 !== 0) return gamma(n + 1)
  let product = 1
  for (let k = 2; k <= n; k++) product *= k
  return product
}

/** The y-th root of x; an odd root of a negative number is negative. */
function nthRoot(x: number, y: number): number {
  const negate = y % 2 === 1 && x < 0
  const root = Math.pow(negate ? -x : x, 1 / y)
  return negate ? -root : root
}

function applyUnary(fn: UnaryFn, x: number, angle: Angle): number {
  switch (fn) {
    case 'sin': return sin(x, angle)
    case 'cos': return cos(x, angle)
    case 'tan': return tan(x, angle)
    case 'asin': return fromRadians(Math.asin(x), angle)
    case 'acos': return fromRadians(Math.acos(x), angle)
    case 'atan': return fromRadians(Math.atan(x), angle)
    // The hyperbolic functions take the number as it is, whichever angle is chosen.
    case 'sinh': return (Math.pow(Math.E, x) - Math.pow(Math.E, -x)) / 2
    case 'cosh': return (Math.pow(Math.E, x) + Math.pow(Math.E, -x)) / 2
    case 'tanh': return (Math.pow(Math.E, x) - Math.pow(Math.E, -x)) / (Math.pow(Math.E, x) + Math.pow(Math.E, -x))
    case 'asinh': return Math.log(x + Math.sqrt(x * x + 1))
    case 'acosh': return Math.log(x + Math.sqrt(x + 1) * Math.sqrt(x - 1))
    case 'atanh': return 0.5 * (Math.log(1 + x) - Math.log(1 - x))
    case 'log2': return Math.log(x) / Math.log(2)
    case 'ln': return Math.log(x)
    case 'log': return Math.log(x) / Math.LN10
    case 'exp': return Math.exp(x)
    case 'pow10': return Math.pow(10, x)
    case 'fact': return factorial(x)
    case 'square': return x * x
    case 'cube': return x * x * x
    case 'sqrt': return Math.sqrt(x)
    case 'cbrt': return nthRoot(x, 3)
    case 'abs': return Math.abs(x)
    case 'inverse': return 1 / x
  }
}

function applyBinary(op: BinaryOp, a: number, b: number): number {
  switch (op) {
    case '+': return a + b
    case '-': return a - b
    case '*': return a * b
    case '/': return a / b
    case '%': return (a / 100) * b
    case 'mod': return a % b
    case 'pow': return Math.pow(a, b)
    case 'root': return nthRoot(a, b)
    case 'logy': return Math.log(a) / Math.log(b)
    case 'exp10': return a * Math.pow(10, b)
  }
}

// ---------------------------------------------------------------------------------------------- the screen

/**
 * A number with the float dust taken off, as the exam calculator shows it: the fewest decimals (up to 9) that the
 * number does not change at 8 more decimals; otherwise all of it (1/3 shows 0.3333333333333333). A whole number to
 * 8 decimals shows whole.
 */
function tidy(v: number): string {
  let shown: string
  if (Number(v.toFixed(8)) % 1 !== 0) {
    shown = String(v)
    for (let i = 1; i < 10; i++) {
      const short = Number(v.toFixed(i))
      if (short !== 0 && short / Number(v.toFixed(i + 8)) === 1) {
        shown = v.toFixed(i)
        break
      }
    }
  } else shown = v.toFixed(0)
  return shown === '-0' ? '0' : shown
}

const extreme = (v: number) => Math.abs(v) < 1e-8 || Math.abs(v) > 1e8

/** A function's answer; the angle functions are always tidied, so sin 180° shows 0 and not 1.2E-16. */
function showFunction(v: number, roundAlways: boolean): string {
  if (Number.isNaN(v)) return 'NaN'
  if (v === 0) return '0'
  if (!roundAlways && extreme(v)) return String(v)
  return tidy(v)
}

/** An operator's answer: very large or very small ones as they are, the rest tidied. */
function showResult(v: number): string {
  if (Number.isNaN(v)) return 'NaN'
  return extreme(v) || v === 0 ? String(v === 0 ? 0 : v) : tidy(v)
}

/** The functions whose impossible answers read Math Error (tan 90°, sin⁻¹ 2, a negative n!); the rest show NaN. */
const MATH_ERROR_FNS = new Set<UnaryFn>(['tan', 'asin', 'acos', 'atan', 'fact'])

/** An answer that stops the calculator until C: Infinity, or a Math Error. NaN is shown but does not stop it. */
function stops(v: number, mathError: boolean): string | null {
  if (Number.isNaN(v)) return mathError ? MATH_ERROR : null
  if (!Number.isFinite(v)) return v > 0 ? 'Infinity' : '-Infinity'
  return null
}

const current = (state: CalcState) => parseFloat(state.display)

/** A number written on the small line; after Exp a negative power reads 2e-3, not 2e+-3. */
function withValue(line: string, value: string): string {
  return line.endsWith('e+') && value.startsWith('-') ? line.slice(0, -1) + value : line + value
}

/** The small line without the answer the big line holds now, once that answer is being replaced. */
function lineWithoutAnswer(state: CalcState): string {
  if (state.source === 'answer') return ''
  if (state.source === 'function') return state.line.slice(0, state.line.length - state.fnText.length)
  if (state.source === 'bracket') return state.line.slice(0, state.lastGroup)
  return state.line
}

/** Works out the waiting operators, from the last, while they come before `minimum` (all of them at 0), back to the last open bracket. */
function reduce(stack: Slot[], minimum: number): { stack: Slot[]; worked: boolean } {
  const next = [...stack]
  let worked = false
  while (next.length >= 3) {
    const op = next[next.length - 2]
    if (op === '(' || typeof op === 'number' || PRECEDENCE[op] < minimum) break
    const b = next.pop() as number
    next.pop()
    const a = next.pop() as number
    next.push(applyBinary(op, a, b))
    worked = true
  }
  return { stack: next, worked }
}

function errorState(state: CalcState, text: string, line = state.line): CalcState {
  return { ...state, display: text, line, error: true, fresh: true, editable: false }
}

// ---------------------------------------------------------------------------------------------- the keys

export function press(state: CalcState, key: Key): CalcState {
  if (key.kind === 'clear') return { ...initialState, memory: state.memory, memoryOn: state.memoryOn, angle: state.angle }
  if (key.kind === 'angle') return { ...state, angle: key.angle }
  if (state.error) return state

  switch (key.kind) {
    case 'digit': {
      const line = state.fresh ? lineWithoutAnswer(state) : state.line
      let display = state.fresh ? '0' : state.display
      if (!state.fresh && display.length >= MAX_TYPED) return state
      if (key.digit === '.') {
        if (display.includes('.')) return { ...state, line, display, fresh: false, source: 'typed', editable: true }
        display += '.'
      } else display = display === '0' ? key.digit : display + key.digit
      return { ...state, display, line, source: 'typed', fresh: false, editable: true }
    }

    case 'const':
      return {
        ...state,
        line: lineWithoutAnswer(state),
        display: String(key.name === 'pi' ? Math.PI : Math.E),
        source: 'typed',
        fresh: true,
        editable: true,
      }

    case 'memory': {
      const x = current(state) || 0
      switch (key.op) {
        case 'MS': return { ...state, memory: x, memoryOn: true, fresh: true }
        case 'M+': return { ...state, memory: state.memory + x, memoryOn: true, fresh: true }
        case 'M-': return { ...state, memory: state.memory - x, memoryOn: true, fresh: true }
        case 'MC': return { ...state, memory: 0, memoryOn: false, fresh: true }
        case 'MR':
          return { ...state, line: lineWithoutAnswer(state), display: String(state.memory), source: 'typed', fresh: true, editable: true }
      }
    }

    case 'negate': {
      const value = -current(state)
      return { ...state, line: lineWithoutAnswer(state), display: showFunction(value, true), source: 'typed', fresh: true, editable: true }
    }

    case 'back': {
      if (!state.editable) return state
      const display = state.display.length > 1 ? state.display.slice(0, -1) : '0'
      return { ...state, display: display === '-' ? '0' : display }
    }

    case 'unary': {
      const x = current(state)
      const value = applyUnary(key.fn, x, state.angle)
      // A function on a function's answer wraps it: sqr(sqrt(9)). On a bracket's answer, it takes the bracket's place.
      const inner = state.source === 'function' ? state.fnText : String(x)
      const fnText = `${fnName(key.fn, state.angle)}(${inner})`
      const line = lineWithoutAnswer(state) + fnText
      const problem = stops(value, MATH_ERROR_FNS.has(key.fn))
      if (problem) return errorState({ ...state, fnText, source: 'function' }, problem, line)
      const angleFn = key.fn === 'sin' || key.fn === 'cos' || key.fn === 'tan' || key.fn === 'asin' || key.fn === 'acos' || key.fn === 'atan'
      let display = showFunction(value, angleFn)
      // 10ˣ of a whole number shows a very large or small answer to 7 figures (1.000000e-9).
      if (key.fn === 'pow10' && value % 10 !== 0 && extreme(value) && x % 1 === 0) display = value.toPrecision(7)
      return { ...state, display, line, fnText, source: 'function', fresh: true, editable: false }
    }

    case 'binary': {
      let stack = [...state.stack]
      let line: string
      if (state.source === 'operator') {
        // A second operator in a row replaces the first.
        const previous = stack.pop() as BinaryOp
        line = state.line.slice(0, state.line.length - OP_TEXT[previous].length)
      } else {
        line = state.source === 'answer' ? state.display : state.source === 'typed' ? withValue(state.line, state.display) : state.line
        stack.push(current(state))
      }
      const reduced = reduce(stack, PRECEDENCE[key.op])
      stack = reduced.stack
      let display = state.display
      if (reduced.worked) {
        const top = stack[stack.length - 1] as number
        const problem = stops(top, false)
        if (problem) return errorState(state, problem, line + OP_TEXT[key.op])
        display = showResult(top)
      }
      stack.push(key.op)
      return { ...state, stack, line: line + OP_TEXT[key.op], display, source: 'operator', fresh: true, editable: false }
    }

    case 'open': {
      // A number typed straight before the bracket is dropped, as on the exam calculator.
      const line = lineWithoutAnswer(state) + '('
      const stack: Slot[] = state.source === 'answer' ? ['('] : [...state.stack, '(']
      return { ...state, stack, line, groups: [...state.groups, line.length - 1], display: '0', source: 'typed', fresh: false, editable: true }
    }

    case 'close': {
      if (!state.stack.includes('(')) return state
      const line = (state.source === 'function' || state.source === 'bracket' ? state.line : withValue(state.line, state.display)) + ')'
      const { stack } = reduce([...state.stack, current(state)], 0)
      const value = stack.pop() as number
      stack.pop()
      const groups = state.groups.slice(0, -1)
      const lastGroup = state.groups[state.groups.length - 1] ?? 0
      const problem = stops(value, false)
      if (problem) return errorState({ ...state, stack, groups, lastGroup }, problem, line)
      return { ...state, stack, line, groups, lastGroup, display: showResult(value), source: 'bracket', fresh: true, editable: false }
    }

    case 'equals': {
      if (state.source === 'answer') return state
      const line = state.source === 'function' || state.source === 'bracket' ? state.line : withValue(state.line, state.display)
      let display = state.display
      if (state.stack.length > 0) {
        // Brackets still open are closed here.
        let stack: Slot[] = [...state.stack, current(state)]
        for (;;) {
          stack = reduce(stack, 0).stack
          const open = stack.lastIndexOf('(')
          if (open < 0) break
          stack.splice(open, 1)
        }
        const value = stack[0] as number
        const problem = stops(value, false)
        if (problem) return errorState({ ...state, stack: [], groups: [], source: 'answer' }, problem, line)
        display = showResult(value)
      }
      return { ...state, display, line, stack: [], groups: [], source: 'answer', fresh: true, editable: false }
    }
  }
}
