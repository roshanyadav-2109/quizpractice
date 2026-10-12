import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initialState, press, type BinaryOp, type CalcState, type Key, type UnaryFn } from './engine'

const BINARY: Record<string, BinaryOp> = { '+': '+', '-': '-', '*': '*', '/': '/', '%': '%', mod: 'mod', 'x^y': 'pow', yroot: 'root', logy: 'logy', Exp: 'exp10' }
const UNARY: Record<string, UnaryFn> = {
  sin: 'sin', cos: 'cos', tan: 'tan', asin: 'asin', acos: 'acos', atan: 'atan',
  sinh: 'sinh', cosh: 'cosh', tanh: 'tanh', asinh: 'asinh', acosh: 'acosh', atanh: 'atanh',
  log2: 'log2', ln: 'ln', log: 'log', 'e^x': 'exp', '10^x': 'pow10', 'n!': 'fact',
  'x²': 'square', 'x³': 'cube', '√': 'sqrt', '∛': 'cbrt', '|x|': 'abs', '1/x': 'inverse',
}

/** Presses the keys named in `keys` (space-separated; a number is typed digit by digit). */
function run(keys: string, from: CalcState = initialState): CalcState {
  let state = from
  for (const name of keys.split(' ').filter(Boolean)) {
    const list: Key[] =
      name in BINARY ? [{ kind: 'binary', op: BINARY[name] }]
      : name in UNARY ? [{ kind: 'unary', fn: UNARY[name] }]
      : name === '(' ? [{ kind: 'open' }]
      : name === ')' ? [{ kind: 'close' }]
      : name === '=' ? [{ kind: 'equals' }]
      : name === 'C' ? [{ kind: 'clear' }]
      : name === '←' ? [{ kind: 'back' }]
      : name === '+/-' ? [{ kind: 'negate' }]
      : name === 'π' ? [{ kind: 'const', name: 'pi' }]
      : name === 'e' ? [{ kind: 'const', name: 'e' }]
      : name === 'Deg' || name === 'Rad' ? [{ kind: 'angle', angle: name === 'Deg' ? 'deg' : 'rad' }]
      : ['MC', 'MR', 'MS', 'M+', 'M-'].includes(name) ? [{ kind: 'memory', op: name as 'MC' }]
      : /^[0-9.]+$/.test(name) ? [...name].map((digit): Key => ({ kind: 'digit', digit }))
      : assert.fail(`unknown key ${name}`)
    for (const key of list) state = press(state, key)
  }
  return state
}
const shows = (keys: string, display: string, line?: string) => {
  const state = run(keys)
  assert.equal(state.display, display, `${keys}: shows ${state.display}`)
  if (line !== undefined) assert.equal(state.line, line, `${keys}: line ${state.line}`)
  return state
}

test('typing: a leading 0 goes, one dot, at most 9 characters', () => {
  shows('0 0 7', '7')
  shows('. 5', '0.5')
  shows('1.2.3', '1.23')
  shows('1234567890', '123456789')
})

test('× ÷ before + −, and what can be worked out shows at once', () => {
  shows('5 + 3 * 2 =', '11', '5+3*2')
  shows('2 * 3 +', '6', '2*3+')
  shows('2 + 3 *', '3', '2+3*')
  shows('8 / 4 * 2 =', '4')
  shows('2 x^y 3 x^y 2 =', '64', '2^3^2')
  shows('2 + 3 x^y 2 =', '11')
})

test('a second operator replaces the first; = after an operator uses the number again', () => {
  shows('5 + * 2 =', '10', '5*2')
  shows('5 + =', '10', '5+5')
})

test('after =, a number starts afresh and an operator carries on', () => {
  shows('5 + 5 = 7', '7', '')
  shows('5 + 5 = + 1 =', '11', '10+1')
  shows('5 + 5 = =', '10', '5+5')
})

test('functions act on the number shown and are written on the line', () => {
  shows('30 sin', '0.5', 'sind(30)')
  shows('Rad 30 sin', '-0.9880316240928618', 'sinr(30)')
  shows('9 √ x²', '9', 'sqr(sqrt(9))')
  shows('5 + 30 sin =', '5.5', '5+sind(30)')
  shows('30 sin 7', '7', '')
  shows('2 x³', '8', 'cube(2)')
  shows('27 ∛', '3', 'cuberoot(27)')
  shows('4 1/x', '0.25', 'reciproc(4)')
  shows('8 log2', '3', 'logXbase2(8)')
  shows('1000 log', '3', 'log(1000)')
  shows('1 e^x', '2.718281828459045', 'powe(1)')
  shows('2 10^x', '100', 'powten(2)')
  shows('4 +/- |x|', '4', 'abs(-4)')
  shows('1 sinh', '1.1752011936438014', 'sinhd(1)')
  shows('1 asinh', '0.8813735870195429', 'sinh-1d(1)')
})

test('whole quarter and half turns are exact; inverse trig gives degrees', () => {
  shows('180 sin', '0')
  shows('90 cos', '0')
  shows('60 cos', '0.5')
  shows('45 tan', '1')
  shows('1 asin', '90', 'asind(1)')
  shows('0.5 acos', '60')
  const tan90 = shows('90 tan', 'Math Error', 'tand(90)')
  assert.equal(tan90.error, true)
  assert.equal(run('2 asin').display, 'Math Error')
})

test('factorials, roots, logs to a base, powers of ten, percent, mod', () => {
  shows('5 n!', '120', 'fact(5)')
  shows('0 n!', '1')
  assert.ok(run('2.5 n!').display.startsWith('3.32335097'))
  assert.equal(run('3 +/- n!').display, 'Math Error')
  shows('8 logy 2 =', '3', '8logxBasey2')
  shows('27 yroot 3 =', '3', '27yroot3')
  shows('2 Exp 3 =', '2000', '2e+3')
  shows('2 Exp 3 +/- =', '0.002', '2e-3')
  shows('50 % 200 =', '100', '50%200')
  shows('7 mod 3 =', '1', '7mod3')
})

test('brackets: worked out when closed, closed by =, a number typed just before ( is dropped', () => {
  shows('( 2 + 3 ) * 4 =', '20', '(2+3)*4')
  shows('2 * ( 3 + 4', '4')
  shows('2 * ( 3 + 4 =', '14')
  shows('( 2 + 3 =', '5')
  shows('( 10 + 20 ) sin', '0.5', 'sind(30)')
  shows('5 ( 2 + 3 ) =', '5', '(2+3)')
  shows(')', '0', '')
})

test('the screen is rounded as on the exam calculator', () => {
  shows('0.1 + 0.2 =', '0.3')
  shows('1 / 3 =', '0.3333333333333333')
  shows('2 * π =', '6.283185307179586')
  shows('π', String(Math.PI))
  shows('123456 * 1000 =', '123456000')
  shows('100000 * 100000 =', '10000000000')
})

test('errors: Infinity and Math Error stop every key but C', () => {
  const zero = shows('1 / 0 =', 'Infinity')
  assert.equal(zero.error, true)
  assert.equal(run('5 + 3', zero).display, 'Infinity')
  assert.equal(run('C 4', zero).display, '4')
  // √ of a negative number shows NaN and does not stop the calculator, as there.
  const root = run('1 +/- √')
  assert.equal(root.display, 'NaN')
  assert.equal(root.error, false)
  assert.equal(run('1 +/- √ 4').display, '4')
  assert.equal(run('0 / 0 =').display, 'NaN')
  assert.equal(run('171 n!').display, 'Infinity')
})

test('← edits only what is being typed; C clears all but the memory', () => {
  shows('123 ←', '12')
  shows('7 ← ←', '0')
  shows('5 + 5 = ←', '10')
  shows('9 √ ←', '3')
  const cleared = run('5 MS 2 + 3 C')
  assert.equal(cleared.display, '0')
  assert.equal(cleared.line, '')
  assert.equal(cleared.memoryOn, true)
})

test('memory: MS stores, M+ adds, M- takes away, MR recalls, MC clears', () => {
  shows('5 MS C MR', '5')
  shows('5 MS 3 M+ MR', '8')
  shows('5 MS 3 M- MR', '2')
  const stored = run('5 MS 2 * MR =')
  assert.equal(stored.display, '10')
  assert.equal(stored.line, '2*5')
  assert.equal(run('5 MS MC').memoryOn, false)
  shows('5 MS 7', '7')
})
