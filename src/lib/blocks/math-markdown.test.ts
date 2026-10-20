import test from 'node:test'
import assert from 'node:assert/strict'
import { restoreEscapedInlineMath } from './math-markdown'

test('restores escaped inline maths from legacy imported Markdown', () => {
  assert.equal(restoreEscapedInlineMath(String.raw`A: \$p+q = 2x^5\$.`), 'A: $p+q = 2x^5$.')
})

test('restores LaTeX command slashes inside the formula', () => {
  assert.equal(restoreEscapedInlineMath(String.raw`\$x \\to -\\infty\$`), '$x \\to -\\infty$')
})

test('restores formulas when only one delimiter was escaped', () => {
  assert.equal(restoreEscapedInlineMath(String.raw`\$p+q = 2x^5 - 3x^2 + 101x + 4$`), '$p+q = 2x^5 - 3x^2 + 101x + 4$')
  assert.equal(restoreEscapedInlineMath(String.raw`$p+q = 2x^5 - 3x^2 + 101x + 4\$`), '$p+q = 2x^5 - 3x^2 + 101x + 4$')
})

test('leaves unpaired escaped dollar signs alone', () => {
  assert.equal(restoreEscapedInlineMath(String.raw`Price: \$25`), String.raw`Price: \$25`)
})
