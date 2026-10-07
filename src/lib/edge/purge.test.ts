import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import { HOST } from './cache-rules'

// Set before the module is first used: the scheduler reads its gap once.
process.env.EDGE_PURGE_MIN_GAP_MS = '300'

let server: Server
const received: Array<{ auth: string | undefined; url: string | undefined; body: unknown }> = []
let reply: (body: unknown) => { status: number; json: unknown } = () => ({ status: 200, json: { success: true } })

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

before(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString() || 'null')
      received.push({ auth: req.headers.authorization, url: req.url, body })
      const { status, json } = reply(body)
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(json))
    })
  })
  await new Promise<void>((resolve) => server.listen(18997, '127.0.0.1', resolve))
  process.env.CLOUDFLARE_API_BASE = 'http://127.0.0.1:18997'
  process.env.CLOUDFLARE_ZONE_ID = 'zoneX'
})
after(() => server.close())

test('without a token nothing is sent, ever', async () => {
  delete process.env.CLOUDFLARE_PURGE_TOKEN
  const { purgeEdge, purgeEdgeForTags } = await import('./purge')
  purgeEdge('anything')
  purgeEdgeForTags(['solutions'])
  await wait(100)
  assert.equal(received.length, 0)
})

test('this host is cleared with a prefix, with the token, on the right zone', async () => {
  process.env.CLOUDFLARE_PURGE_TOKEN = 'secret-token'
  const { sendPurge } = await import('./purge')
  received.length = 0
  assert.equal(await sendPurge(['solutions']), true)
  assert.equal(received.length, 1)
  assert.equal(received[0].auth, 'Bearer secret-token')
  assert.equal(received[0].url, '/zones/zoneX/purge_cache')
  assert.deepEqual(received[0].body, { prefixes: [`${HOST}/`] })
})

test('if Cloudflare will not take a prefix, the whole zone is cleared instead', async () => {
  const { sendPurge } = await import('./purge')
  received.length = 0
  reply = (body) => ((body as { prefixes?: unknown }).prefixes ? { status: 400, json: { success: false, errors: [{ message: 'no prefixes here' }] } } : { status: 200, json: { success: true } })
  assert.equal(await sendPurge(['x']), true)
  assert.deepEqual(
    received.map((r) => r.body),
    [{ prefixes: [`${HOST}/`] }, { purge_everything: true }],
  )
})

test('when both fail it says so, and does not throw', async () => {
  const { sendPurge } = await import('./purge')
  reply = () => ({ status: 500, json: { success: false } })
  assert.equal(await sendPurge(['x']), false)
})

test('a public change purges at once; a student\'s own change never does', async () => {
  reply = () => ({ status: 200, json: { success: true } })
  const { purgeEdgeForTags } = await import('./purge')
  await wait(400) // past the gap of any earlier test
  received.length = 0
  purgeEdgeForTags(['user:7ecde261-e36e-4184-947f-46dd163f814d'])
  purgeEdgeForTags(['activity', 'search'])
  await wait(150)
  assert.equal(received.length, 0, 'nothing for a student submitting a paper')
  purgeEdgeForTags(['solutions', 'set:7ecde261-e36e-4184-947f-46dd163f814d'])
  await wait(150)
  assert.equal(received.length, 1, 'one call for a teacher saving a solution')
})

test('a burst of changes is gathered: one at once, then one for all the rest', async () => {
  const { purgeEdgeForTags } = await import('./purge')
  await wait(400)
  received.length = 0
  for (let i = 0; i < 25; i++) purgeEdgeForTags(['solutions'])
  await wait(100)
  assert.equal(received.length, 1, 'the first goes at once')
  await wait(500)
  assert.equal(received.length, 2, 'the other 24 go together once the gap has passed')
  await wait(700)
  assert.equal(received.length, 2, 'and nothing more')
})
