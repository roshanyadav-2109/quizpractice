/**
 * The Java runner: compiles and runs one student program at a time, for /api/code/java.
 *
 * Listens on 127.0.0.1 only, and answers only requests carrying the shared key, so nothing but
 * the Quiz Space app can reach it. Each job gets its own folder; javac and java run inside a
 * bubblewrap sandbox (no network, read-only system, only the job folder writable) with time and
 * output limits. The systemd unit (java-runner.service) caps the whole service's CPU and memory,
 * so a burst of Java runs queues instead of slowing the site.
 *
 *   RUNNER_KEY=... node server.mjs                      # production (sandboxed)
 *   RUNNER_KEY=dev RUNNER_SANDBOX=none node server.mjs   # local testing only
 *
 * No dependencies: it runs on the server's own Node.
 */
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, writeFile, rm, realpath, lstat, open } from 'node:fs/promises'
import { constants } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname, sep } from 'node:path'
import { createHash, timingSafeEqual } from 'node:crypto'

const PORT = Number(process.env.RUNNER_PORT ?? 4100)
const KEY = process.env.RUNNER_KEY ?? ''
const SANDBOX = process.env.RUNNER_SANDBOX ?? 'bwrap'
const JAVA_HOME = process.env.JAVA_HOME ?? '/usr/lib/jvm/java-17-openjdk-amd64'
const BIN = (tool) => (SANDBOX === 'none' && !process.env.JAVA_HOME ? tool : join(JAVA_HOME, 'bin', tool))
const CONCURRENCY = Number(process.env.RUNNER_CONCURRENCY ?? 2)
const MAX_QUEUE = Number(process.env.RUNNER_MAX_QUEUE ?? 30)
const COMPILE_MS = 15_000
const RUN_MS_MAX = 15_000
const OUTPUT_MAX = 1 << 20
const BODY_MAX = 2 << 20
const JOBS = process.env.RUNNER_JOBS ?? tmpdir()

if (!KEY) throw new Error('Set RUNNER_KEY.')

// --- The queue: CONCURRENCY jobs at once, MAX_QUEUE waiting, the rest turned away. -----------
let active = 0
const waiting = []
function slot() {
  if (active < CONCURRENCY) {
    active++
    return Promise.resolve()
  }
  if (waiting.length >= MAX_QUEUE) return null
  return new Promise((resolve) => waiting.push(resolve))
}
function release() {
  const next = waiting.shift()
  if (next) next()
  else active--
}

// --- Running a command, sandboxed, with a clock and an output cap. ---------------------------
function sandboxed(dir, argv, readOnly = []) {
  if (SANDBOX === 'none') return { cmd: argv[0], args: argv.slice(1), cwd: dir }
  const ro = ['/usr', '/lib', '/lib64', '/bin', '/etc/alternatives', '/etc/java-17-openjdk', JAVA_HOME].flatMap((p) => ['--ro-bind-try', p, p])
  return {
    cmd: 'bwrap',
    args: [
      ...ro,
      '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp',
      '--bind', dir, '/job', '--chdir', '/job',
      ...readOnly.flatMap(([from, to]) => ['--ro-bind', from, to]),
      '--unshare-all', '--die-with-parent', '--new-session',
      '--clearenv', '--setenv', 'PATH', '/usr/bin:/bin', '--setenv', 'HOME', '/job', '--setenv', 'LANG', 'C.UTF-8',
      ...argv,
    ],
    cwd: dir,
  }
}

function exec(dir, argv, { stdin = '', timeoutMs, readOnly = [] }) {
  return new Promise((resolve) => {
    const { cmd, args, cwd } = sandboxed(dir, argv, readOnly)
    const child = spawn(cmd, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32' })
    const out = { stdout: [], stderr: [], size: { stdout: 0, stderr: 0 }, cut: false }
    const take = (which) => (chunk) => {
      if (out.size[which] >= OUTPUT_MAX) { out.cut = true; return }
      out[which].push(chunk.subarray(0, OUTPUT_MAX - out.size[which]))
      out.size[which] += chunk.length
    }
    child.stdout.on('data', take('stdout'))
    child.stderr.on('data', take('stderr'))
    let timedOut = false
    const kill = () => {
      try {
        // The whole process group, so a JVM's own threads and children go too.
        if (process.platform === 'win32') child.kill('SIGKILL')
        else process.kill(-child.pid, 'SIGKILL')
      } catch {}
    }
    const timer = setTimeout(() => { timedOut = true; kill() }, timeoutMs)
    child.on('error', (err) => { clearTimeout(timer); resolve({ code: -1, stdout: '', stderr: String(err), timedOut }) })
    child.on('close', (code) => {
      clearTimeout(timer)
      const text = (which) => Buffer.concat(out[which]).toString('utf8')
      resolve({ code, stdout: text('stdout'), stderr: text('stderr') + (out.cut ? '\n[output cut off]' : ''), timedOut })
    })
    child.stdin.on('error', () => {})
    child.stdin.end(stdin)
  })
}

// --- Compiling, once per program. ----------------------------------------------------------
// A Submit runs the same program on every test, so the compiled classes are kept for a couple of
// minutes, keyed by the source: javac (most of a run's CPU) then runs once per Submit.
const PUBLIC_CLASS = /\bpublic\s+(?:final\s+|abstract\s+)*class\s+([A-Za-z_$][\w$]*)/
const MAIN_CLASS = /\bclass\s+([A-Za-z_$][\w$]*)[^{]*\{(?:(?!\bclass\s)[\s\S])*?\bpublic\s+static\s+void\s+main\s*\(/
const KEEP_MS = 120_000
const compiled = new Map() // sha256(code) -> { at, promise: Promise<{ dir, main } | { error }> }

function compile(code) {
  const key = createHash('sha256').update(code).digest('hex')
  const hit = compiled.get(key)
  if (hit) {
    hit.at = Date.now()
    return hit.promise
  }
  const promise = (async () => {
    const main = code.match(MAIN_CLASS)?.[1]
    if (!main) return { error: 'No class with a "public static void main(String[] args)" method was found.' }
    const dir = await mkdtemp(join(JOBS, 'build-'))
    const file = `${code.match(PUBLIC_CLASS)?.[1] ?? 'Main'}.java`
    await writeFile(join(dir, file), code)
    await mkdir(join(dir, 'classes'))
    const javac = await exec(dir, [BIN('javac'), '-J-Xmx256m', '-J-XX:MaxMetaspaceSize=128m', '-J-XX:-UsePerfData', '-J-XX:TieredStopAtLevel=1', '-encoding', 'UTF-8', '-proc:none', '-nowarn', '-d', 'classes', file], { timeoutMs: COMPILE_MS })
    if (javac.timedOut) return { error: 'Compiling took too long.', dir }
    if (javac.code !== 0) return { error: (javac.stderr || javac.stdout).trim(), dir }
    return { dir, main }
  })()
  compiled.set(key, { at: Date.now(), promise })
  return promise
}

// Forget builds nobody has used for a while.
setInterval(async () => {
  for (const [key, entry] of compiled) {
    if (Date.now() - entry.at < KEEP_MS) continue
    compiled.delete(key)
    const built = await entry.promise.catch(() => null)
    if (built?.dir) await rm(built.dir, { recursive: true, force: true }).catch(() => {})
  }
}, 30_000).unref()

// --- One run: the test's files in a fresh folder, the compiled classes read-only beside them. ----
/** A test's file path kept inside the job folder: "data/a.txt" yes, "../x" or "/etc/x" no. */
const inside = (name) =>
  String(name)
    .split(/[\\/]+/)
    .filter((p) => p && p !== '.' && p !== '..')
    .join('/')

/**
 * Reads one file the program left behind. The program runs sandboxed but it chooses what is in its own
 * folder, so a symlink there could point at any file the runner can read ("out.txt" -> /etc/...). Only
 * a plain file whose real path stays inside the job folder is returned.
 */
async function readOutput(realDir, rel) {
  try {
    const full = join(realDir, rel)
    const real = await realpath(full)
    if (!real.startsWith(realDir + sep)) return null
    if (!(await lstat(full)).isFile()) return null
    const handle = await open(real, constants.O_RDONLY | constants.O_NOFOLLOW)
    try {
      const buf = Buffer.alloc(OUTPUT_MAX)
      const { bytesRead } = await handle.read(buf, 0, OUTPUT_MAX, 0)
      return buf.subarray(0, bytesRead).toString('utf8')
    } finally {
      await handle.close()
    }
  } catch {
    return null
  }
}

async function job({ code, stdin, files, argv, timeLimitMs, outputFiles }) {
  const built = await compile(code)
  if (built.error) return { ok: false, stdout: '', stderr: built.error }
  const dir = await mkdtemp(join(JOBS, 'run-'))
  try {
    for (const [name, text] of Object.entries(files ?? {})) {
      const rel = inside(name)
      if (!rel) continue
      await mkdir(dirname(join(dir, rel)), { recursive: true })
      await writeFile(join(dir, rel), String(text))
    }
    const classes = join(built.dir, 'classes')
    const cp = SANDBOX === 'none' ? classes : '/classes'
    const runMs = Math.min(RUN_MS_MAX, Math.max(1000, Number(timeLimitMs) || 10_000))
    const run = await exec(
      dir,
      [BIN('java'), '-Xmx256m', '-Xss16m', '-XX:MaxMetaspaceSize=96m', '-XX:MaxDirectMemorySize=64m', '-XX:ReservedCodeCacheSize=48m', '-XX:-UsePerfData', '-XX:+DisableAttachMechanism', '-XX:+UseSerialGC', '-XX:TieredStopAtLevel=1', '-Dfile.encoding=UTF-8', '-cp', cp, built.main, ...(argv ?? []).map(String)],
      { stdin: String(stdin ?? ''), timeoutMs: runMs, readOnly: [[classes, '/classes']] },
    )
    if (run.timedOut) return { ok: false, stdout: run.stdout, stderr: 'Timed out — is there an infinite loop?', timedOut: true }
    let stderr = run.stderr.trim()
    if (run.code !== 0) stderr += (stderr ? '\n' : '') + `Program exited with status ${run.code}`
    // The files the test asks for, as the program left them.
    const written = {}
    const realDir = await realpath(dir)
    for (const name of outputFiles ?? []) {
      const rel = inside(name)
      written[name] = rel ? await readOutput(realDir, rel) : null
    }
    return { ok: run.code === 0, stdout: run.stdout, stderr, files: written }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

// --- HTTP. -------------------------------------------------------------------------------------
const keyOk = (given) => {
  const a = Buffer.from(String(given ?? '')), b = Buffer.from(KEY)
  return a.length === b.length && timingSafeEqual(a, b)
}
const send = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(body))
}

createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/health') return send(res, 200, { ok: true, active, waiting: waiting.length })
  if (req.method !== 'POST' || req.url !== '/run') return send(res, 404, { error: 'Not found.' })
  if (!keyOk(req.headers['x-runner-key'])) return send(res, 403, { error: 'Forbidden.' })

  let size = 0
  const chunks = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > BODY_MAX) return send(res, 413, { error: 'Too large.' })
    chunks.push(chunk)
  }
  let body
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { return send(res, 400, { error: 'Expected JSON.' }) }
  if (typeof body?.code !== 'string') return send(res, 400, { error: 'No code.' })

  const wait = slot()
  if (!wait) return send(res, 429, { error: 'Busy.' })
  await wait
  try {
    send(res, 200, await job(body))
  } catch (err) {
    send(res, 500, { error: String(err) })
  } finally {
    release()
  }
}).listen(PORT, '127.0.0.1', () => console.log(`java runner on 127.0.0.1:${PORT}, sandbox ${SANDBOX}, ${CONCURRENCY} at a time`))
