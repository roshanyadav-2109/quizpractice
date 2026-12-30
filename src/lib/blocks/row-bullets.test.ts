import test from 'node:test'
import assert from 'node:assert/strict'
import { rowBullets } from './row-bullets'

test('text without a bullet is left alone', () => {
  assert.equal(rowBullets('Plain text. Which is right?'), 'Plain text. Which is right?')
})

test('glued bullets go on their own rows and the closing question stays after the list', () => {
  const out = rowBullets('Two instances satisfy F. ●In I1, all values are distinct.●In I2, many values repeat. Which statement is correct?')
  assert.equal(out, 'Two instances satisfy F.\n\n- In I1, all values are distinct.\n- In I2, many values repeat.\n\nWhich statement is correct?')
})

test('a closing sentence with no full stop before it is split off too', () => {
  const out = rowBullets('Let, ●x: hits with LRU●y: hits with MRU What will be the value of the expression?')
  assert.equal(out, 'Let,\n\n- x: hits with LRU\n- y: hits with MRU\n\nWhat will be the value of the expression?')
})

test('bullet lines already on separate rows become one list', () => {
  assert.equal(rowBullets('Intro\n● one\n● two\nEnd'), 'Intro\n\n- one\n- two\n\nEnd')
})

test('a bullet inside a tag, or inside a code fence, is left alone', () => {
  const tagged = 'URLs:\\\n<u>● http://a</u>\\\n<u>● http://b</u>'
  assert.equal(rowBullets(tagged), tagged)
  assert.equal(rowBullets('```\n● x\n```'), '```\n● x\n```')
})

test('the paper line-break mark before a list is dropped', () => {
  assert.equal(rowBullets('Over the last 3 recessions:\\\n● one\\\n● two'), 'Over the last 3 recessions:\n\n- one\n- two\n')
})
