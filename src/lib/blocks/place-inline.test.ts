import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Block } from './schema'
import { placeInlineImages } from './place-inline'
import { BlockRenderer } from '@/components/blocks/BlockRenderer'

const BR = '\\\n' // a hard line break in the paper's markdown: a backslash at the end of a line

function picture(width: number, height: number, y = 0): Block {
  return {
    type: 'image',
    alt: 'Figure from the original question paper',
    image: {
      provider: 'cloudinary',
      cloud: 'e1khw0hs',
      public_id: 'qp/test/sheet-1',
      version: 1,
      format: 'png',
      delivery: 'original',
      width,
      height,
      region: { x: 0, y, width: width * 1.5, height: height * 1.5, sheet_width: 868, sheet_height: 5984 },
    },
  } as Block
}
const text = (md: string): Block => ({ type: 'text', md })

function shown(blocks: Block[]) {
  return placeInlineImages(blocks).map((placed) => (placed.block.type === 'text' ? placed.block.md : placed.block.type))
}

test('three pictures in front of a sentence go back into it, the last before the full stop', () => {
  const blocks = [picture(310, 35), picture(41, 35, 61), picture(41, 35, 122), text(`If${BR}, then the RMS value of${BR}will be twice that of .`)]
  assert.deepEqual(shown(blocks), [
    'If ![](qsimg:0) , then the RMS value of ![](qsimg:1) will be twice that of ![](qsimg:2) .',
  ])
})

test('as many pictures as gaps: each goes to its gap, in order', () => {
  const blocks = [picture(33, 27), picture(53, 27, 40), text(`If BPE starts with${BR}unique characters and performs${BR}merge operations, what is the size?`)]
  assert.deepEqual(shown(blocks), ['If BPE starts with ![](qsimg:0) unique characters and performs ![](qsimg:1) merge operations, what is the size?'])
})

test('a picture between two halves of a sentence stays in the line', () => {
  const blocks = [text('It is known'), picture(31, 35), text('that the probability is small.')]
  assert.deepEqual(shown(blocks), ['It is known ![](qsimg:0) that the probability is small.'])
})

test('a figure between two sentences stays a figure', () => {
  const blocks = [text('Consider the circuit shown below.'), picture(48, 40), text('What is the current?')]
  assert.deepEqual(shown(blocks), ['Consider the circuit shown below.', 'image', 'What is the current?'])
})

test('a picture that does not fit the count is left where it was', () => {
  const blocks = [picture(33, 27), picture(53, 27), picture(40, 27), text(`If a${BR}and b${BR}are positive.`)]
  assert.deepEqual(shown(blocks), ['image', 'image', 'image', `If a${BR}and b${BR}are positive.`])
})

test('large figures and listening questions are not touched', () => {
  const figure = [picture(579, 300), text(`What is shown${BR}in the figure?`)]
  assert.deepEqual(shown(figure), ['image', `What is shown${BR}in the figure?`])
  const audio = [text('Listen to the audio.'), picture(61, 45), text('885_640653.mp3'), text(`The word is${BR}missing.`)]
  assert.deepEqual(shown(audio), ['Listen to the audio.', 'image', '885_640653.mp3', `The word is${BR}missing.`])
})

test('on the page the pictures sit inside the sentence', () => {
  const blocks = [picture(310, 35), picture(41, 35, 61), picture(41, 35, 122), text(`If${BR}, then the RMS value of${BR}will be twice that of .`)]
  const html = renderToStaticMarkup(createElement(BlockRenderer, { blocks }))
  assert.equal((html.match(/<svg/g) ?? []).length, 3)
  assert.doesNotMatch(html, /<figure/)
  assert.doesNotMatch(html, /<br/)
  assert.match(html, /<p[^>]*>If <svg[\s\S]*<\/svg> , then the RMS value of <svg[\s\S]*<\/svg> will be twice that of <svg[\s\S]*<\/svg> \.<\/p>/)
})
