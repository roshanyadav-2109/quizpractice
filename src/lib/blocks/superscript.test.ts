import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { superscriptsAsText } from './superscript'
import { plain } from '@/lib/seo/question-view'
import { TextBlockView } from '@/components/blocks/TextBlockView'

test('a superscript written as maths reads as "^(…)" in plain text, as it did before', () => {
  assert.equal(superscriptsAsText('If the 70$^{\\textit{th}}$ percentile'), 'If the 70^(th) percentile')
  assert.equal(superscriptsAsText('on 1$^{\\text{st}}$ FEB'), 'on 1^(st) FEB')
  assert.equal(superscriptsAsText('*A*$^{\\textbf{\\textit{T}}}$'), '*A*^(T)')
  assert.equal(superscriptsAsText('*e*$^{-20}$ − *e*$^{-24}$'), '*e*^(-20) − *e*^(-24)')
  assert.equal(superscriptsAsText('(10I)$^{\\mathbf{0.5}}$'), '(10I)^(0.5)')
  assert.equal(superscriptsAsText('e$^{8\\lambda^{2}}$ and'), 'e^(8λ^2) and')
  assert.equal(superscriptsAsText('*K*$^{\\text{*}}$= \\_'), '*K*^(*)= \\_')
  // other maths is left as it is
  assert.equal(superscriptsAsText('Let $x^2 + 1$ and $^{a}b$ be'), 'Let $x^2 + 1$ and $^{a}b$ be')
  assert.equal(plain('If the 70$^{\\textit{th}}$ percentile of **data**'), 'If the 70^(th) percentile of data')
})

const html = (md: string) => renderToStaticMarkup(createElement(TextBlockView, { block: { type: 'text', md } }))

test('a superscript stays on its word\'s line: the word and the maths are one unbreakable span', () => {
  const ordinal = html('the 12$^{\\text{th}}$ class')
  assert.match(ordinal, /the <span class="whitespace-nowrap">12<span class="katex">/)
  const emphasised = html('then *A*$^{\\textit{T}}$ is')
  assert.match(emphasised, /<span class="whitespace-nowrap"><em class="italic">A<\/em><span class="katex">/)
  const inside = html('then *A$^{\\textit{T}}$A* is')
  assert.match(inside, /<em class="italic"><span class="whitespace-nowrap">A<span class="katex">/)
  const several = html('the 10$^{\\text{th}}$, 11$^{\\text{th}}$ and 12$^{\\text{th}}$ month')
  assert.equal((several.match(/class="whitespace-nowrap"/g) ?? []).length, 3)
  assert.match(several, /, <span class="whitespace-nowrap">11<span class="katex">/)
})

test('nothing else is glued: maths that is not only a superscript, or a superscript after a space', () => {
  assert.doesNotMatch(html('Let $x^2$ be'), /whitespace-nowrap/)
  assert.doesNotMatch(html('the $^{\\text{th}}$ one'), /whitespace-nowrap/)
  assert.doesNotMatch(html('plain words only'), /whitespace-nowrap/)
  // the words and the drawing are unchanged by the glue
  const glued = html('the 12$^{\\text{th}}$ class').replace(/<span class="whitespace-nowrap">|<\/span>$/g, '')
  assert.ok(glued.includes('the 12') && glued.includes('class'))
})
