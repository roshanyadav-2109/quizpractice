// Exam-rush load test of Quiz Space (2026-10-26): N signed-in test students start a mock test together and finish it together, the
// hardest real moment. Each arrives within ARRIVE s (the site's first page, who-am-I, the dashboard, opening the paper), answers for
// ANSWER s, then submits within SUBMIT s and opens the result. Navigations are sent the way the browser sends them (the router tree of
// the page it comes from), through SSH tunnels to Hostinger's Caddy, which shares them among all four site copies.
//
//   QS_LOADTEST_DIR=<folder with cookies.json and sets.json> node deploy/loadtest/exam.mjs 300,600,1000 [arrive=60] [answer=90] [submit=60]
// (deploy/loadtest/README.md: the whole procedure, before and after)
import https from 'node:https'
import fs from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { computeCacheBustingSearchParam } = require('next/dist/shared/lib/router/utils/cache-busting-search-param.js')
const DIR = (process.env.QS_LOADTEST_DIR ?? '/tmp/qs-loadtest').replace(/\/?$/, '/')
const accounts = JSON.parse(fs.readFileSync(DIR + 'cookies.json'))
const sets = JSON.parse(fs.readFileSync(DIR + 'sets.json')).filter((s) => s.q?.length)
const PORTS = [18443, 18444, 18445, 18446]
const agents = Object.fromEntries(PORTS.map((p) => [p, new https.Agent({ keepAlive: true, maxSockets: 400, rejectUnauthorized: false })]))
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 QuizSpaceLoadTest'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const think = (lo, hi) => sleep((lo + Math.random() * (hi - lo)) * 1000)
let results = []

function send(vu, kind, path, { cookie, rsc, json, body, nav } = {}) {
  return new Promise((resolve) => {
    const port = PORTS[vu % PORTS.length]
    const headers = { Host: 'quizspacee.com', 'User-Agent': UA, Accept: json ? 'application/json' : rsc ? 'text/x-component' : 'text/html',
      'Accept-Encoding': json ? 'identity' : 'br, gzip' }
    if (cookie) headers.Cookie = cookie
    if (rsc) { headers.RSC = '1'; headers['Next-Router-State-Tree'] = nav.tree; path += `?_rsc=${nav.q}` }
    let payload
    if (body) {
      payload = JSON.stringify(body)
      Object.assign(headers, { 'Content-Type': 'application/json', Origin: 'https://quizspacee.com', 'Content-Length': Buffer.byteLength(payload) })
    }
    const t0 = performance.now()
    const done = (status, text) => { const ms = performance.now() - t0; results.push([Date.now(), kind, status, ms]); resolve({ status, ms, text }) }
    const req = https.request({ host: '127.0.0.1', port, servername: 'quizspacee.com', method: body ? 'POST' : 'GET', path, headers, agent: agents[port] }, (res) => {
      const parts = []
      res.on('data', (c) => { if (json) parts.push(c) })
      res.on('end', () => done(res.statusCode, json ? Buffer.concat(parts).toString() : undefined))
      res.on('error', () => done(0))
    })
    req.setTimeout(30000, () => req.destroy(new Error('timeout')))
    req.on('error', () => done(0))
    if (payload) req.write(payload)
    req.end()
  })
}

// The router tree the browser holds after the papers page, and the matching _rsc value (next's own function).
function strip([segment, routes, , refresh, hints]) {
  const out = [typeof segment === 'string' && segment.startsWith('__PAGE__') ? '__PAGE__' : segment,
    Object.fromEntries(Object.entries(routes).map(([k, v]) => [k, strip(v)]))]
  if (refresh) { out[2] = null; out[3] = refresh }
  if (hints !== undefined) out[4] = hints
  return out
}
const home = await new Promise((resolve) => {
  https.request({ host: '127.0.0.1', port: PORTS[0], servername: 'quizspacee.com', path: '/papers?_rsc', agent: agents[PORTS[0]],
    headers: { Host: 'quizspacee.com', 'User-Agent': UA, RSC: '1', Cookie: accounts[0].cookie } }, (res) => {
    let t = ''; res.setEncoding('utf8'); res.on('data', (c) => (t += c)); res.on('end', () => resolve(t))
  }).end()
})
const tree = encodeURIComponent(JSON.stringify(strip(JSON.parse(home.split('\n').find((l) => l.startsWith('0:')).slice(2), (k, v) => (v === '$undefined' ? undefined : v)).f[0][0])))
const nav = { tree, q: await computeCacheBustingSearchParam('0', undefined, tree, undefined) }

async function student(vu, t0, arrive, answer, submit) {
  const a = accounts[vu % accounts.length]
  const set = sets[(vu % accounts.length) % sets.length]
  await sleep(Math.random() * arrive * 1000)
  await send(vu, 'home (first visit)', '/', { cookie: a.cookie })
  await think(1, 3)
  await send(vu, 'who am I', '/api/me', { cookie: a.cookie, json: true })
  await think(1, 3)
  await send(vu, 'dashboard', '/dashboard', { cookie: a.cookie, rsc: true, nav })
  await think(2, 5)
  const opened = await send(vu, 'open the paper', `/practice/${set.set}`, { cookie: a.cookie, rsc: true, nav })
  const gotPaper = Date.now()
  await sleep(Math.max(0, t0 + (arrive + answer) * 1000 - Date.now()) + Math.random() * submit * 1000)
  const sub = await send(vu, 'submit', '/api/attempts', { cookie: a.cookie, json: true, body: { setId: set.set, mode: 'exam', responses: {}, durationSeconds: 1800 } })
  let attemptId
  try { attemptId = JSON.parse(sub.text).attemptId } catch {}
  await think(1, 2)
  if (attemptId) await send(vu, 'result', `/result/${attemptId}`, { cookie: a.cookie, rsc: true, nav })
  return { gotPaper: gotPaper - t0, openedOk: opened.status === 200, saved: Boolean(attemptId) }
}

const [plan = '300', arrive = 60, answer = 90, submit = 60] = process.argv.slice(2)
for (const n of plan.split(',').map(Number)) {
  results = []
  const t0 = Date.now()
  const outcomes = await Promise.all(Array.from({ length: n }, (_, vu) => student(vu, t0, Number(arrive), Number(answer), Number(submit))))
  const q = (a, p) => (a.length ? Math.round(a[Math.min(a.length - 1, Math.floor(a.length * p))]) : 0)
  const bad = results.filter((r) => r[2] === 0 || r[2] >= 500 || r[2] === 429 || r[2] === 401 || r[2] === 403)
  console.log(`\n== ${n} students (arrive within ${arrive} s, submit within ${submit} s), ${new Date().toTimeString().slice(0, 8)}`)
  console.log(`   requests ${results.length}, failed ${bad.length} (${((100 * bad.length) / results.length).toFixed(1)}%), papers opened ${outcomes.filter((o) => o.openedOk).length}/${n}, tests saved ${outcomes.filter((o) => o.saved).length}/${n}`)
  for (const kind of ['home (first visit)', 'who am I', 'dashboard', 'open the paper', 'submit', 'result']) {
    const v = results.filter((r) => r[1] === kind).map((r) => r[3]).sort((x, y) => x - y)
    console.log(`   ${kind.padEnd(20)} median ${String(q(v, 0.5)).padStart(6)} ms   95% within ${String(q(v, 0.95)).padStart(6)} ms   slowest ${String(q(v, 1)).padStart(6)} ms`)
  }
  const codes = {}
  for (const r of results) codes[r[2]] = (codes[r[2]] ?? 0) + 1
  console.log(`   status codes ${JSON.stringify(codes)}`)
  const all = results.map((r) => r[3]).sort((x, y) => x - y)
  if (bad.length / results.length > 0.05 || q(all, 0.95) > 15000) { console.log('   stopping: too slow or too many failures'); break }
  await sleep(20000)
}
process.exit(0)
