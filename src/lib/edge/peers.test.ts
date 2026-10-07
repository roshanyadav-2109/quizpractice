import { test } from 'node:test'
import assert from 'node:assert/strict'
import { notifyPeers, parsePeerUrls } from './peers'

test('peer addresses: only this machine is accepted, so the secret cannot be sent elsewhere by a typo', () => {
  assert.deepEqual(parsePeerUrls('http://127.0.0.1:3100, http://127.0.0.1:3101'), ['http://127.0.0.1:3100', 'http://127.0.0.1:3101'])
  assert.deepEqual(parsePeerUrls('http://localhost:3101/'), ['http://localhost:3101'])
  assert.deepEqual(parsePeerUrls('http://[::1]:3100'), ['http://[::1]:3100'])
  assert.deepEqual(parsePeerUrls('http://127.0.0.1:3100,http://127.0.0.1:3100'), ['http://127.0.0.1:3100'], 'a repeat is one')
  for (const bad of ['https://quizspace.unknowniitians.com', 'http://62.72.29.5:3101', 'http://evil.example', 'ftp://127.0.0.1', 'not a url', '', ' , ']) {
    assert.deepEqual(parsePeerUrls(bad), [], bad)
  }
  assert.deepEqual(parsePeerUrls(undefined), [])
})

test('every peer is told the tags, with the secret, marked as a relay', async () => {
  const calls: Array<{ url: string; headers: Record<string, string>; body: unknown }> = []
  const fetcher = (async (url: string, init: { headers: Record<string, string>; body: string }) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) })
    return new Response('{}', { status: 200 })
  }) as unknown as typeof fetch
  const result = await notifyPeers(['catalogue', 'solutions'], { peers: ['http://127.0.0.1:3100', 'http://127.0.0.1:3101'], secret: 's3cret', fetcher })
  assert.deepEqual(result, { told: 2, failed: 0 })
  assert.deepEqual(calls.map((c) => c.url), ['http://127.0.0.1:3100/api/revalidate', 'http://127.0.0.1:3101/api/revalidate'])
  assert.equal(calls[0].headers.authorization, 'Bearer s3cret')
  assert.deepEqual(calls[0].body, { tags: ['catalogue', 'solutions'], peer: true })
})

test('a peer that is down or refuses is counted, never thrown', async () => {
  const fetcher = (async (url: string) => {
    if (url.includes(':3101')) throw new Error('connection refused')
    return new Response('{}', { status: 401 })
  }) as unknown as typeof fetch
  const result = await notifyPeers(['solutions'], { peers: ['http://127.0.0.1:3100', 'http://127.0.0.1:3101'], secret: 'x', fetcher })
  assert.deepEqual(result, { told: 0, failed: 2 })
})

test('with no peers, no secret or no tags, nothing is sent', async () => {
  let sent = 0
  const fetcher = (async () => {
    sent++
    return new Response('{}')
  }) as unknown as typeof fetch
  assert.deepEqual(await notifyPeers(['x'], { peers: [], secret: 's', fetcher }), { told: 0, failed: 0 })
  assert.deepEqual(await notifyPeers(['x'], { peers: ['http://127.0.0.1:1'], secret: '', fetcher }), { told: 0, failed: 0 })
  assert.deepEqual(await notifyPeers([], { peers: ['http://127.0.0.1:1'], secret: 's', fetcher }), { told: 0, failed: 0 })
  assert.equal(sent, 0)
})

test('a peer that never answers is given up on after the time allowed', async () => {
  const fetcher = ((_url: string, init: { signal: AbortSignal }) =>
    new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('timed out'))))) as unknown as typeof fetch
  const started = Date.now()
  const result = await notifyPeers(['x'], { peers: ['http://127.0.0.1:3100'], secret: 's', fetcher, timeoutMs: 200 })
  assert.equal(result.failed, 1)
  assert.ok(Date.now() - started < 1500)
})
