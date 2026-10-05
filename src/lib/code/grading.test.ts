import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canonicalRows, isOrderSensitive, normalizeOutput, outputDigest, rowsDigest } from './grading'

test('output: trailing spaces, CRLF and trailing blank lines do not matter', () => {
  assert.equal(normalizeOutput('1 \r\n2\t\n\n\n'), '1\n2')
  assert.equal(normalizeOutput('a\n  b'), 'a\n  b')
})

test('output digest matches across harmless differences', async () => {
  assert.equal(await outputDigest('8\n'), await outputDigest('8'))
  assert.notEqual(await outputDigest('8'), await outputDigest('9'))
  assert.match(await outputDigest('x'), /^[0-9a-f]{64}$/)
})

test('rows: order counts only when the question sorts', async () => {
  const a = { columns: ['x', 'y'], rows: [[1, 'a'], [2, 'b']] }
  const b = { columns: ['p', 'q'], rows: [['2', 'b'], [1, 'a']] }
  assert.equal(await rowsDigest(a, false), await rowsDigest(b, false))
  assert.notEqual(await rowsDigest(a, true), await rowsDigest(b, true))
})

test('rows: column count and nulls count', () => {
  assert.notEqual(canonicalRows({ columns: ['a'], rows: [[1]] }, false), canonicalRows({ columns: ['a', 'b'], rows: [[1]] }, false))
  assert.notEqual(canonicalRows({ columns: ['a'], rows: [[null]] }, false), canonicalRows({ columns: ['a'], rows: [['null']] }, false))
})

test('ORDER BY inside a string literal is not a sort', () => {
  assert.equal(isOrderSensitive("SELECT * FROM t WHERE note = 'order by x'"), false)
  assert.equal(isOrderSensitive('SELECT * FROM t ORDER BY a'), true)
  assert.equal(isOrderSensitive(null), false)
})
