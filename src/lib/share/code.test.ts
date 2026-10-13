import test from 'node:test'
import assert from 'node:assert/strict'
import { SHARE_CODE, cleanPath, makeShareCode, withShareCode } from './code'

test('codes are ten letters and digits, and do not repeat', () => {
  const seen = new Set<string>()
  for (let i = 0; i < 2000; i++) {
    const code = makeShareCode()
    assert.match(code, SHARE_CODE)
    seen.add(code)
  }
  assert.equal(seen.size, 2000)
})

test('the code is added to the address, and any other query kept', () => {
  assert.equal(withShareCode('https://x.test/pyq/maths-1', 'AbC123xyZ9'), 'https://x.test/pyq/maths-1?s=AbC123xyZ9')
  assert.equal(withShareCode('https://x.test/papers?exam=quiz-1', 'AbC123xyZ9'), 'https://x.test/papers?exam=quiz-1&s=AbC123xyZ9')
})

test('only the site’s own short paths are recorded, without query or fragment', () => {
  assert.equal(cleanPath('/pyq/maths-1?s=abc#q3'), '/pyq/maths-1')
  assert.equal(cleanPath('https://evil.test/'), null)
  assert.equal(cleanPath('//evil.test/x'), null)
  assert.equal(cleanPath('/' + 'a'.repeat(400)), null)
})
