import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isSiteKey, safePath, savedKeys, scriptJson } from './domain-move'

test('the handover only ever goes on to a path on the site', () => {
  assert.equal(safePath('/paper/abc?mode=learning'), '/paper/abc?mode=learning')
  assert.equal(safePath('/'), '/')
  for (const bad of ['https://evil.example/', '//evil.example/x', '/\\evil.example', 'paper', '', null, 42, '/api/move/import', '/a b']) {
    assert.equal(safePath(bad), '/', String(bad))
  }
})

test('only the site keys come across, within the limit', () => {
  for (const key of ['qp:attempt:1', 'qp:learning:x', 'qp-board:q1', 'qs-theme', 'qs:viewer', 'qs_did', 'qp-youtube-uploads']) {
    assert.ok(isSiteKey(key), key)
  }
  for (const key of ['sb-x-auth-token', 'theme', 'qpx', 'ga']) assert.ok(!isSiteKey(key), key)
  assert.deepEqual(savedKeys(JSON.stringify({ 'qs-theme': 'dark', other: 'x', 'qp:mistakes': 5 })), { 'qs-theme': 'dark' })
  assert.deepEqual(savedKeys('not json'), {})
  assert.deepEqual(savedKeys(JSON.stringify(['qs-theme'])), {})
})

test('a saved value cannot break out of the inline script', () => {
  const out = scriptJson({ 'qp:x': '</script><script>alert(1)</script> ' })
  assert.ok(!out.includes('</script>') && !out.includes('<') && !out.includes(' '))
  assert.deepEqual(JSON.parse(out), { 'qp:x': '</script><script>alert(1)</script> ' })
})
