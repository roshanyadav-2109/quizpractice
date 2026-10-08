import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { joinBrokenRows } from './join-rows'
import { TextBlockView } from '@/components/blocks/TextBlockView'

const BR = '\\\n' // a hard line break in the paper's markdown: a backslash at the end of a line

test('a sentence the importer broke into short rows is one paragraph again', () => {
  assert.equal(
    joinBrokenRows(`If${BR}, then the RMS value of${BR}will be twice that of .`),
    'If , then the RMS value of will be twice that of .',
  )
  assert.equal(
    joinBrokenRows(`Find the value of Var${BR}. Enter the answer correct to three decimal places.`),
    'Find the value of Var . Enter the answer correct to three decimal places.',
  )
})

test('breaks that are really line breaks are left alone', () => {
  const heading = `**Select the correct pronoun.**${BR}“The bus came to a halt by ____.”`
  assert.equal(joinBrokenRows(heading), heading)
  const statements = `Determine the number of cities in the instance.${BR}Enter an integer.${BR}NO SPACES OR DOTS`
  assert.equal(joinBrokenRows(statements), statements)
  const items = `Consider the following${BR}1. It involves a study of cost.${BR}2. It serves as a method`
  assert.equal(joinBrokenRows(items), items)
  const output = `a, b = 2,3${BR}sum is 5${BR}sum of squares is 13`
  assert.equal(joinBrokenRows(output), output)
  const verilog = `initial begin clk = 0; end${BR}always #5 clk = ~clk; // 5ns delay`
  assert.equal(joinBrokenRows(verilog), verilog)
  assert.equal(joinBrokenRows('plain text, no breaks'), 'plain text, no breaks')
})

test('nothing inside a code fence is joined', () => {
  const fenced = ['```', `let a${BR}and b`, '```'].join('\n')
  assert.equal(joinBrokenRows(fenced), fenced)
})

test('on the page the sentence is one row, not three', () => {
  const html = renderToStaticMarkup(
    createElement(TextBlockView, { block: { type: 'text', md: `If${BR}, then the RMS value of${BR}will be twice that of .` } }),
  )
  assert.doesNotMatch(html, /<br/)
  assert.match(html, /If , then the RMS value of will be twice that of \./)
})
