/**
 * Commands just-bash lacks that System Commands answers use, bundled into the shell runtime by
 * build-shell-runtime.mjs and registered by the shell runner.
 *
 * bc: the calculator, as far as shell scripts use it. Numbers are exact decimals (a BigInt and a
 * count of decimal places), so `10/3` at scale 20 prints the twenty 3s bc prints, not a float's
 * noise. It follows bc's rules: division truncates to `scale` digits, a product keeps the
 * operands' digits up to `scale`, a number below one prints without its leading zero (.50), and
 * obase/ibase convert whole numbers. -l loads the maths library (scale 20; s c a l e are
 * computed in floating point, so only their first 15 or so digits are exact).
 */
import { defineCommand } from 'just-bash/browser'
import { osCommands } from './shell-os.mjs'

const decode = (stdin) => (typeof stdin === 'string' ? stdin : new TextDecoder().decode(stdin ?? new Uint8Array()))
const TEN = 10n
const pow10 = (k) => TEN ** BigInt(k)
const abs = (n) => (n < 0n ? -n : n)

/** A decimal: n / 10^s. */
const dec = (n, s) => ({ n, s })
/** The same value with s decimals, truncating towards zero when there are fewer. */
const align = (x, s) => (s >= x.s ? dec(x.n * pow10(s - x.s), s) : dec(x.n / pow10(x.s - s), s))
const fromFloat = (f, s) => {
  if (!Number.isFinite(f)) throw new Error('Runtime error: math error')
  const [whole, frac = ''] = Math.abs(f).toFixed(Math.min(s, 100)).split('.')
  const n = BigInt(whole + frac.padEnd(s, '0').slice(0, s))
  return dec(f < 0 ? -n : n, s)
}
const toFloat = (x) => Number(x.n) / 10 ** x.s
function isqrt(v) {
  if (v < 0n) throw new Error('Runtime error: square root of a negative number')
  if (v < 2n) return v
  let x = BigInt(Math.floor(Math.sqrt(Number(v))))
  for (;;) {
    const y = (x + v / x) / 2n
    if (abs(y - x) <= 1n) {
      let r = y < x ? y : x
      while (r * r > v) r--
      while ((r + 1n) * (r + 1n) <= v) r++
      return r
    }
    x = y
  }
}

function show(x, obase) {
  if (x.n === 0n) return '0'
  const neg = x.n < 0n
  const m = abs(x.n)
  if (obase !== 10) {
    // Whole numbers only: what "convert to binary/hex with bc" needs.
    return (neg ? '-' : '') + (m / pow10(x.s)).toString(obase).toUpperCase()
  }
  const whole = m / pow10(x.s)
  const frac = x.s > 0 ? '.' + (m % pow10(x.s)).toString().padStart(x.s, '0') : ''
  return (neg ? '-' : '') + (whole === 0n && frac ? '' : whole.toString()) + frac
}

function evaluate(source, mathlib) {
  const vars = new Map()
  let scale = mathlib ? 20 : 0
  let ibase = 10
  let obase = 10
  const out = []
  const tokens = source.match(/[0-9A-F]*\.?[0-9A-F]+|[a-z_]\w*|==|!=|<=|>=|&&|\|\||[-+*/%^()=<>!;,\n]|\S/g) ?? []
  let i = 0
  const peek = () => tokens[i]
  const next = () => tokens[i++]
  const expect = (t) => {
    if (next() !== t) throw new Error('syntax error')
  }

  const literal = (t) => {
    if (ibase === 10) {
      const [w, f = ''] = t.split('.')
      return dec(BigInt((w || '0') + f), f.length)
    }
    return dec(BigInt(parseInt(t.split('.')[0], ibase)), 0)
  }
  const call = (name, a) => {
    if (name === 'sqrt') {
      const s = Math.max(scale, a.s)
      return dec(isqrt(align(a, 2 * s).n), s)
    }
    if (name === 'length') return dec(BigInt(abs(a.n).toString().length), 0)
    if (name === 'scale') return dec(BigInt(a.s), 0)
    const f = { s: Math.sin, c: Math.cos, a: Math.atan, l: Math.log, e: Math.exp }[name]
    if (!f || !mathlib) throw new Error(`${name}: undefined function`)
    return fromFloat(f(toFloat(a)), scale)
  }
  const primary = () => {
    const t = next()
    if (t === undefined) throw new Error('syntax error')
    if (t === '(') {
      const v = expr()
      expect(')')
      return v
    }
    if (t === '-') {
      const v = power()
      return dec(-v.n, v.s)
    }
    if (t === '+') return power()
    if (t === '!') return dec(power().n === 0n ? 1n : 0n, 0)
    if (/^[0-9A-F.]/.test(t)) return literal(t)
    if (/^[a-z_]/.test(t)) {
      if (peek() === '(') {
        next()
        const a = expr()
        expect(')')
        return call(t, a)
      }
      if (t === 'scale') return dec(BigInt(scale), 0)
      if (t === 'ibase') return dec(BigInt(ibase), 0)
      if (t === 'obase') return dec(BigInt(obase), 0)
      return vars.get(t) ?? dec(0n, 0)
    }
    throw new Error('syntax error')
  }
  function power() {
    const base = primary()
    if (peek() !== '^') return base
    next()
    const e = Number(align(power(), 0).n)
    if (e >= 0) {
      const s = Math.min(base.s * e, Math.max(scale, base.s))
      return align(dec(base.n ** BigInt(e), base.s * e), s)
    }
    const p = dec(base.n ** BigInt(-e), base.s * -e)
    return divide(dec(1n, 0), p)
  }
  function divide(a, b) {
    if (b.n === 0n) throw new Error('Runtime error (func=(main), adr=0): Divide by zero')
    return dec((a.n * pow10(b.s + scale)) / (b.n * pow10(a.s)), scale)
  }
  const term = () => {
    let a = power()
    while (['*', '/', '%'].includes(peek())) {
      const op = next()
      const b = power()
      if (op === '*') a = align(dec(a.n * b.n, a.s + b.s), Math.min(a.s + b.s, Math.max(scale, a.s, b.s)))
      else if (op === '/') a = divide(a, b)
      else {
        if (b.n === 0n) throw new Error('Runtime error (func=(main), adr=0): Modulo by zero')
        // bc: a - (a / b) * b, the quotient at `scale`, the remainder at max(scale + b's, a's).
        const q = divide(a, b)
        const s = Math.max(scale + b.s, a.s)
        const qb = dec(q.n * b.n, q.s + b.s)
        const w = Math.max(s, qb.s, a.s)
        a = align(dec(align(a, w).n - align(qb, w).n, w), s)
      }
    }
    return a
  }
  const sum = () => {
    let a = term()
    while (peek() === '+' || peek() === '-') {
      const op = next()
      const b = term()
      const s = Math.max(a.s, b.s)
      a = dec(op === '+' ? align(a, s).n + align(b, s).n : align(a, s).n - align(b, s).n, s)
    }
    return a
  }
  const compare = () => {
    let a = sum()
    while (['<', '>', '<=', '>=', '==', '!='].includes(peek())) {
      const op = next()
      const b = sum()
      const s = Math.max(a.s, b.s)
      const x = align(a, s).n
      const y = align(b, s).n
      const r = { '<': x < y, '>': x > y, '<=': x <= y, '>=': x >= y, '==': x === y, '!=': x !== y }[op]
      a = dec(r ? 1n : 0n, 0)
    }
    return a
  }
  function expr() {
    let a = compare()
    while (peek() === '&&' || peek() === '||') {
      const op = next()
      const b = compare()
      a = dec((op === '&&' ? a.n !== 0n && b.n !== 0n : a.n !== 0n || b.n !== 0n) ? 1n : 0n, 0)
    }
    return a
  }

  while (i < tokens.length) {
    const t = peek()
    if (t === ';' || t === '\n') {
      next()
      continue
    }
    if (t === 'quit' || t === 'halt') break
    if (/^[a-z_]/.test(t) && tokens[i + 1] === '=') {
      next()
      next()
      const v = expr()
      const whole = Number(align(v, 0).n)
      if (t === 'scale') scale = whole
      else if (t === 'ibase') ibase = whole
      else if (t === 'obase') obase = whole
      else vars.set(t, v)
      continue
    }
    out.push(show(expr(), obase))
  }
  return out.join('\n')
}

export const bc = defineCommand('bc', async (args, ctx) => {
  const mathlib = args.some((a) => /^-\w*l/.test(a) || a === '--mathlib')
  let source = ''
  for (const f of args.filter((a) => !a.startsWith('-'))) source += (await ctx.fs.readFile(ctx.fs.resolvePath(ctx.cwd, f))) + '\n'
  source += decode(ctx.stdin)
  try {
    const result = evaluate(source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/#[^\n]*/g, ''), mathlib)
    return { stdout: result ? result + '\n' : '', stderr: '', exitCode: 0 }
  } catch (err) {
    return { stdout: '', stderr: `(standard_in) 1: ${err.message}\n`, exitCode: 1 }
  }
})

/**
 * awk -f program.awk, and gawk: just-bash's awk takes only the program on the command line. A program file
 * (or several, each -f) is read here and handed to the bundled awk as the program text, with the options
 * (-F, -v) and the files after it. gawk is the same command, which the exam's awk questions run as
 * `gawk -f script.awk`.
 */
const quoteWord = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'"

export const awk = defineCommand('awk', async (args, ctx) => {
  const files = []
  const options = []
  const operands = []
  let special = ''
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--') {
      operands.push(...args.slice(i + 1))
      break
    }
    if (a === '-f' || a === '--file') files.push(args[++i])
    else if (a.startsWith('-f') && a.length > 2) files.push(a.slice(2))
    else if (a === '-v' || (a.startsWith('-v') && a.length > 2)) {
      const assign = a === '-v' ? (args[++i] ?? '') : a.slice(2)
      const m = /^(OFS|ORS|OFMT|CONVFMT|SUBSEP)=([\s\S]*)$/.exec(assign)
      // The bundled awk ignores -v for its own variables, so they are set in a BEGIN before the program.
      if (m) special += `${m[1]} = "${m[2].replace(/"/g, '\\"').replace(/\n/g, '\\n')}"; `
      else options.push('-v', assign)
    } else if (a === '-F') options.push(a, args[++i] ?? '')
    else if (a.startsWith('-')) options.push(a)
    else operands.push(a)
  }
  const begin = special ? `BEGIN { ${special}}\n` : ''
  if (!files.length) {
    if (!special) return ctx.origCommand(args)
    if (!operands.length) return ctx.origCommand(args)
    const [text, ...rest] = operands
    return ctx.origCommand([...options, begin + text, ...rest])
  }
  let program = begin
  for (const f of files) {
    try {
      program += (await ctx.fs.readFile(ctx.fs.resolvePath(ctx.cwd, f))) + '\n'
    } catch {
      return { stdout: '', stderr: `awk: fatal: can't open source file \`${f}' for reading: No such file or directory\n`, exitCode: 2 }
    }
  }
  return ctx.origCommand([...options, program, ...operands])
})

export const gawk = defineCommand('gawk', async (args, ctx) =>
  ctx.exec(['awk', ...args].map(quoteWord).join(' '), { cwd: ctx.cwd, env: ctx.env, stdin: ctx.stdin }),
)

export const extraCommands = [bc, awk, gawk, ...osCommands]
