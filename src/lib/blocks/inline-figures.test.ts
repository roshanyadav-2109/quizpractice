import test from 'node:test'
import assert from 'node:assert/strict'
import { figureNumber, placeInlineFigures } from './inline-figures'
import { encodeMark, markBlocks } from '@/lib/watermark'
import type { InlineFigure } from '@/lib/blocks/schema'

const image = { public_id: 'qp/fix/abc', version: 1, format: 'png', width: 62, height: 28, cloud: 'e1khw0hs' }
const fig = (at: number, before?: string, after?: string): InlineFigure => ({ at, image, alt: 'formula', before, after })

test('a picture goes exactly where the paper had it, and the words are untouched', () => {
  const md = 'Let  be a random variable.'
  const out = placeInlineFigures(md, [fig(4, 'Let ', ' be')])
  assert.equal(out.md, 'Let ![0](qsfig:0) be a random variable.')
  assert.deepEqual(out.placed, [0])
  assert.equal(out.md.replace('![0](qsfig:0)', ''), md)
})

test('several pictures, including two side by side, keep their order', () => {
  const md = 'Find  and  .'
  const out = placeInlineFigures(md, [fig(5, 'Find ', ' and'), fig(10, ' and ', ' .'), fig(10, ' and ', ' .')])
  assert.equal(out.md, 'Find ![0](qsfig:0) and ![1](qsfig:1)![2](qsfig:2) .')
  assert.deepEqual(out.placed, [0, 1, 2])
})

test('a picture at the very start or end of the prose', () => {
  assert.equal(placeInlineFigures('is prime.', [fig(0, '', 'is')]).md, '![0](qsfig:0)is prime.')
  assert.equal(placeInlineFigures('the value of', [fig(12, ' of', '')]).md, 'the value of![0](qsfig:0)')
})

test('a space the stored prose lost at its ends is drawn back with the picture, and only there', () => {
  const end = { ...fig(12, ' of', ''), space_before: true }
  assert.equal(placeInlineFigures('the value of', [end]).md, 'the value of ![0](qsfig:0)')
  const start = { ...fig(0, '', 'is'), space_after: true }
  assert.equal(placeInlineFigures('is prime.', [start]).md, '![0](qsfig:0) is prime.')
  const two = [{ ...fig(14, 'and', ''), space_before: true }, { ...fig(14, 'and', ''), space_before: true }]
  assert.equal(placeInlineFigures('relations  and', two).md, 'relations  and ![0](qsfig:0) ![1](qsfig:1)')
  // where the prose already has the space, none is added
  const inner = { ...fig(4, 'Let ', ' be'), space_before: true, space_after: true }
  assert.equal(placeInlineFigures('Let  be', [inner]).md, 'Let ![0](qsfig:0) be')
})

test('no pictures: the prose is returned exactly as it was', () => {
  const md = 'Plain *prose* with $x^2$.'
  assert.equal(placeInlineFigures(md, undefined).md, md)
  assert.equal(placeInlineFigures(md, []).md, md)
})

test("the watermark's invisible characters do not move a picture", () => {
  const md = 'Let the variable  be defined on the set  of numbers.'
  const figures = [fig(17, 'variable ', ' be'), fig(40, ' set ', ' of')]
  const plain = placeInlineFigures(md, figures).md
  const [marked] = markBlocks([{ type: 'text', md, inline_figures: figures }], encodeMark('deadbeef'))
  assert.ok(marked.type === 'text' && marked.md !== md, 'the watermark was written into the prose')
  const placedInMarked = placeInlineFigures(marked.type === 'text' ? marked.md : '', figures)
  assert.deepEqual(placedInMarked.placed, [0, 1])
  // with the invisible characters taken out again, the result is the same as without a watermark
  assert.equal(placedInMarked.md.replace(/[​‌⁠]/g, ''), plain)
})

test('if the prose was edited, the picture follows its surrounding words when they are found once', () => {
  const figures = [fig(4, 'Let ', ' be a')]
  assert.equal(placeInlineFigures('Now let  be a set.', figures).placed.length, 0, 'not found: "Let " changed case')
  const moved = placeInlineFigures('Note: Let  be a set.', figures)
  assert.equal(moved.md, 'Note: Let ![0](qsfig:0) be a set.')
  assert.equal(placeInlineFigures('Let  be a set. Let  be a map.', [fig(99, 'Let ', ' be a')]).placed.length, 0, 'found twice: left out')
})

test('never inside maths, code, or after a backslash', () => {
  assert.equal(placeInlineFigures('The sum $a  b$ here', [fig(9, '$a ', ' b$')]).placed.length, 0)
  assert.equal(placeInlineFigures('Run `ls  -l` now', [fig(8, '`ls ', ' -l`')]).placed.length, 0)
  assert.equal(placeInlineFigures('a\\ b', [fig(2, 'a\\', ' b')]).placed.length, 0)
  // two dollar amounts read as maths to remark-math, so a place between them is maths too
  assert.equal(placeInlineFigures('pay $5 and  then $6', [fig(11, 'and ', ' then')]).placed.length, 0)
  assert.equal(placeInlineFigures('pay $5 and $6 then  ok', [fig(19, 'then ', ' ok')]).placed.length, 1, 'after the second dollar sign is prose again')
})

test('a place outside the prose is left out', () => {
  assert.equal(placeInlineFigures('short', [fig(50)]).placed.length, 0)
})

test('only the numbers it wrote are read back', () => {
  assert.equal(figureNumber('qsfig:3'), 3)
  assert.equal(figureNumber('qsfig:x'), null)
  assert.equal(figureNumber('https://example.com/a.png'), null)
  assert.equal(figureNumber(undefined), null)
})
