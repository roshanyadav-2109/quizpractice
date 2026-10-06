/**
 * The operating-system side of the shell runtime, for System Commands answers: just-bash has an in-memory
 * filesystem and no processes, and several commands only approximate GNU. Bundled into the runtime through
 * shell-extras.mjs.
 *
 * Filesystem: a hard link (`ln a b`) is the same file under two names, so a write through either shows in both,
 * chmod and the link count follow, and inode numbers are stable. stat and lstat report `ino` and `nlink`.
 *
 * Commands written to behave like GNU coreutils / procps on Linux (output as when piped, not on a terminal):
 * ls, stat, du, cmp, file, and the process commands ps, kill, pkill, pgrep, killall, jobs and wait. Processes come
 * from background jobs: `sleep 100 &` becomes a live process (see __bgStatement in build-shell-runtime.mjs); the
 * table is shared through globalThis.__qsProcs, keyed by the filesystem's identity token, so each run has its own.
 */
import { defineCommand, InMemoryFs } from 'just-bash/browser'

const ok = (stdout = '', stderr = '', exitCode = 0) => ({ stdout, stderr, exitCode })

// ---------------------------------------------------------------- filesystem

const FS = InMemoryFs.prototype
const INODE_BASE = 1048576

if (!FS.__qsLinks) {
  FS.__qsLinks = true

  // A write replaces a path's entry with a new one. Keep the inode, and give every other name of the same file
  // the new entry too (that is what makes them hard links).
  const setEntry = FS.setEntry
  FS.setEntry = function (path, entry) {
    const old = this.data.get(path)
    setEntry.call(this, path, entry)
    if (!old || !entry || old === entry || old.type !== entry.type) return
    const id = this.entryIdentities.get(old)
    if (id && !this.entryIdentities.has(entry)) this.entryIdentities.set(entry, id)
    if (entry.type !== 'file') return
    for (const [p, e] of this.data) if (e === old) this.data.set(p, entry)
  }

  // link() copied the entry; share it instead, so content, mode and times stay one.
  const link = FS.link
  FS.link = async function (from, to) {
    await link.call(this, from, to)
    const src = this.data.get(normalize(from))
    const dst = normalize(to)
    if (src && this.data.has(dst)) this.data.set(dst, src)
  }

  for (const name of ['stat', 'lstat']) {
    const orig = FS[name]
    FS[name] = async function (p) {
      const st = await orig.call(this, p)
      const key = name === 'stat' ? this.resolvePathWithSymlinks(p) : this.resolveIntermediateSymlinks(p)
      const entry = this.data.get(key)
      if (entry) {
        const id = this.identityFor(entry)
        st.ino = INODE_BASE + Number(String(id).replace(/\D/g, '') || 0)
        if (entry.type === 'directory') {
          const prefix = key === '/' ? '/' : key + '/'
          let subdirs = 0
          for (const [k, e] of this.data) if (e.type === 'directory' && k !== key && k.startsWith(prefix) && !k.slice(prefix.length).includes('/')) subdirs++
          st.nlink = 2 + subdirs
        } else {
          let n = 0
          for (const e of this.data.values()) if (e === entry || this.entryIdentities.get(e) === id) n++
          st.nlink = Math.max(1, n)
        }
      }
      return st
    }
  }
}

function normalize(p) {
  const out = []
  for (const part of String(p).split('/')) {
    if (!part || part === '.') continue
    if (part === '..') out.pop()
    else out.push(part)
  }
  return '/' + out.join('/')
}

const join = (dir, name) => (dir === '/' ? '/' + name : dir.replace(/\/+$/, '') + '/' + name)

async function lstatOf(ctx, path) {
  try {
    return await ctx.fs.lstat(path)
  } catch {
    return null
  }
}
async function statOf(ctx, path) {
  try {
    return await ctx.fs.stat(path)
  } catch {
    return null
  }
}

async function readBytes(ctx, path) {
  if (typeof ctx.fs.readFileBuffer === 'function') return new Uint8Array(await ctx.fs.readFileBuffer(path))
  return new TextEncoder().encode(await ctx.fs.readFile(path))
}

/** The size GNU tools show: directories are 4096 bytes, a symlink is as long as its target. */
async function sizeOf(ctx, path, st) {
  if (st.isDirectory) return 4096
  if (st.isSymbolicLink) {
    try {
      return (await ctx.fs.readlink(path)).length
    } catch {
      return st.size ?? 0
    }
  }
  return st.size ?? 0
}
/** Disk usage in bytes, as on ext4: whole 4 KiB blocks, a fast symlink takes none. */
const diskBytes = (size, st) => (st.isDirectory ? 4096 : st.isSymbolicLink ? 0 : Math.ceil(size / 4096) * 4096)

function modeString(st) {
  const type = st.isSymbolicLink ? 'l' : st.isDirectory ? 'd' : '-'
  const m = st.isSymbolicLink ? 0o777 : (st.mode ?? 0o644) & 0o7777
  const bit = (mask, ch) => (m & mask ? ch : '-')
  const special = (x, set, upper, lower) => (m & set ? (m & x ? lower : upper) : m & x ? 'x' : '-')
  return (
    type +
    bit(0o400, 'r') + bit(0o200, 'w') + special(0o100, 0o4000, 'S', 's') +
    bit(0o40, 'r') + bit(0o20, 'w') + special(0o10, 0o2000, 'S', 's') +
    bit(0o4, 'r') + bit(0o2, 'w') + special(0o1, 0o1000, 'T', 't')
  )
}

/** GNU -h: one decimal below 10, rounded up (1.5K, 9.8M, 12K). */
function human(n) {
  if (n < 1024) return String(n)
  const units = ['K', 'M', 'G', 'T', 'P', 'E']
  let v = n
  let i = -1
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  if (v < 10) {
    const r = Math.ceil(v * 10 - 1e-9) / 10
    return r >= 10 ? `10${units[i]}` : `${r.toFixed(1)}${units[i]}`
  }
  const r = Math.ceil(v - 1e-9)
  return r >= 1024 && i < units.length - 1 ? `1.0${units[i + 1]}` : `${r}${units[i]}`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const two = (n) => String(n).padStart(2, '0')
function lsDate(d) {
  const now = Date.now()
  const t = d.getTime()
  const recent = t > now - 15778476000 && t <= now + 60000
  return `${MONTHS[d.getMonth()]} ${String(d.getDate()).padStart(2)} ${recent ? `${two(d.getHours())}:${two(d.getMinutes())}` : ' ' + d.getFullYear()}`
}
function fullTime(d) {
  const off = -d.getTimezoneOffset()
  const sign = off < 0 ? '-' : '+'
  const zone = sign + two(Math.floor(Math.abs(off) / 60)) + two(Math.abs(off) % 60)
  const ns = String(d.getMilliseconds()).padStart(3, '0') + '000000'
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}.${ns} ${zone}`
}

const USER = 'user'
const UID = '1000'

// ---------------------------------------------------------------- ls

const LS_LONG = {
  all: 'a', 'almost-all': 'A', 'human-readable': 'h', recursive: 'R', reverse: 'r', classify: 'F', directory: 'd',
  inode: 'i', 'numeric-uid-gid': 'n', size: 's', dereference: 'L',
}

export const ls = defineCommand('ls', async (args, ctx) => {
  if (args.includes('--help') || args.includes('--version')) return ctx.origCommand(args)
  const o = { sort: 'name', groupDirs: false }
  const operands = []
  const set = (c) => {
    switch (c) {
      case 'a': o.all = true; break
      case 'A': o.almost = true; break
      case 'l': o.long = true; break
      case 'h': o.human = true; break
      case 'R': o.rec = true; break
      case 'r': o.rev = true; break
      case 'S': o.sort = 'size'; break
      case 't': o.sort = 'time'; break
      case 'U': o.sort = 'none'; break
      case 'f': o.sort = 'none'; o.all = true; break
      case 'F': o.classify = true; break
      case 'p': o.slash = true; break
      case 'd': o.dir = true; break
      case 'i': o.inode = true; break
      case 'n': o.long = true; o.numeric = true; break
      case 'g': o.long = true; o.noOwner = true; break
      case 'o': o.long = true; o.noGroup = true; break
      case 'G': o.noGroup = true; break
      case 's': o.size = true; break
      case 'L': o.deref = true; break
      case 'm': o.comma = true; break
      case '1': case 'C': case 'x': case 'H': case 'c': case 'u': case 'v': case 'X': case 'N': case 'b': case 'q': case 'Q': break
      default: return c
    }
    return null
  }
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--') {
      operands.push(...args.slice(i + 1))
      break
    }
    if (a.startsWith('--')) {
      const [name, value] = a.slice(2).split('=')
      if (LS_LONG[name]) set(LS_LONG[name])
      else if (name === 'sort') o.sort = value === 'size' ? 'size' : value === 'time' ? 'time' : value === 'none' ? 'none' : 'name'
      else if (name === 'group-directories-first') o.groupDirs = true
      else if (!['color', 'colour', 'quoting-style', 'time-style', 'indicator-style', 'hide', 'ignore', 'show-control-chars', 'literal'].includes(name))
        return ok('', `ls: unrecognized option '${a}'\nTry 'ls --help' for more information.\n`, 2)
      continue
    }
    if (a.startsWith('-') && a.length > 1) {
      for (const c of a.slice(1)) {
        const bad = set(c)
        if (bad) return ok('', `ls: invalid option -- '${bad}'\nTry 'ls --help' for more information.\n`, 2)
      }
      continue
    }
    operands.push(a)
  }
  if (!operands.length) operands.push('.')
  const followArgs = o.deref || !(o.long || o.classify || o.dir)

  let out = ''
  let err = ''
  let code = 0
  const files = []
  const dirs = []
  for (const op of operands) {
    const path = ctx.fs.resolvePath(ctx.cwd, op)
    let st = await lstatOf(ctx, path)
    if (!st) {
      err += `ls: cannot access '${op}': No such file or directory\n`
      code = 2
      continue
    }
    if (st.isSymbolicLink && followArgs) st = (await statOf(ctx, path)) ?? st
    const item = await describe(ctx, path, op, st)
    if (st.isDirectory && !o.dir) dirs.push(item)
    else files.push(item)
  }

  const blocks = []
  if (files.length) blocks.push(render(sortItems(files, o), o, false))
  const many = operands.length > 1 || o.rec
  const listDir = async (item) => {
    const names = await ctx.fs.readdir(item.path)
    let shown = names.filter((n) => o.all || o.almost || !n.startsWith('.'))
    const entries = []
    for (const n of shown) {
      const p = join(item.path, n)
      let st = await lstatOf(ctx, p)
      if (!st) continue
      if (o.deref && st.isSymbolicLink) st = (await statOf(ctx, p)) ?? st
      entries.push(await describe(ctx, p, n, st))
    }
    let sorted = sortItems(entries, o)
    if (o.all && !o.almost) {
      const dot = await describe(ctx, item.path, '.', await ctx.fs.stat(item.path))
      const parent = ctx.fs.resolvePath(item.path, '..')
      const dotdot = await describe(ctx, parent, '..', await ctx.fs.stat(parent))
      sorted = o.sort === 'none' ? [dot, dotdot, ...sorted] : sortItems([dot, dotdot, ...entries], o)
    }
    let text = many ? `${item.name}:\n` : ''
    text += render(sorted, o, true)
    blocks.push(text)
    if (o.rec) {
      for (const e of sorted) {
        if (e.name === '.' || e.name === '..' || !e.st.isDirectory || e.st.isSymbolicLink) continue
        await listDir({ ...e, name: item.name.endsWith('/') ? item.name + e.name : `${item.name}/${e.name}` })
      }
    }
  }
  for (const d of sortItems(dirs, o)) await listDir(d)
  out = blocks.join('\n')
  return ok(out, err, code)
})

async function describe(ctx, path, name, st) {
  const size = await sizeOf(ctx, path, st)
  let target = null
  if (st.isSymbolicLink) {
    try {
      target = await ctx.fs.readlink(path)
    } catch {
      target = null
    }
  }
  return { path, name, st, size, target, mtime: st.mtime ?? new Date(0) }
}

function sortItems(items, o) {
  const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
  let out = [...items]
  if (o.sort === 'name') out.sort(byName)
  else if (o.sort === 'size') out.sort((a, b) => b.size - a.size || byName(a, b))
  else if (o.sort === 'time') out.sort((a, b) => b.mtime - a.mtime || byName(a, b))
  if (o.rev) out.reverse()
  if (o.groupDirs) out = [...out.filter((x) => x.st.isDirectory), ...out.filter((x) => !x.st.isDirectory)]
  return out
}

function suffix(item, o) {
  const st = item.st
  if (st.isDirectory) return o.classify || o.slash ? '/' : ''
  if (!o.classify) return ''
  if (st.isSymbolicLink) return o.long ? '' : '@'
  return (st.mode ?? 0) & 0o111 ? '*' : ''
}

function render(items, o, isDir) {
  const kb = (it) => diskBytes(it.size, it.st) / 1024
  const ino = (it) => String(it.st.ino ?? 0)
  const blocksCol = (it) => (o.human ? human(kb(it) * 1024) : String(kb(it)))
  const lines = []
  if (o.long) {
    const nlink = (it) => String(it.st.nlink ?? 1)
    const sizeCol = (it) => (o.human ? human(it.size) : String(it.size))
    const w = (f) => Math.max(0, ...items.map((it) => f(it).length))
    const wi = w(ino)
    const wb = w(blocksCol)
    const wl = w(nlink)
    const ws = w(sizeCol)
    const owner = o.numeric ? UID : USER
    if (isDir) {
      const total = items.reduce((s, it) => s + kb(it), 0)
      lines.push(`total ${o.human ? human(total * 1024) : total}`)
    }
    for (const it of items) {
      let line = ''
      if (o.inode) line += ino(it).padStart(wi) + ' '
      if (o.size) line += blocksCol(it).padStart(wb) + ' '
      line += `${modeString(it.st)} ${nlink(it).padStart(wl)} `
      if (!o.noOwner) line += `${owner} `
      if (!o.noGroup) line += `${owner} `
      line += `${sizeCol(it).padStart(ws)} ${lsDate(it.mtime)} ${it.name}${suffix(it, o)}`
      if (it.target !== null && it.st.isSymbolicLink) line += ` -> ${it.target}`
      lines.push(line)
    }
  } else {
    const wi = Math.max(0, ...items.map((it) => ino(it).length))
    const wb = Math.max(0, ...items.map((it) => blocksCol(it).length))
    if (o.size && isDir) {
      const total = items.reduce((s, it) => s + kb(it), 0)
      lines.push(`total ${o.human ? human(total * 1024) : total}`)
    }
    const names = items.map(
      (it) => (o.inode ? ino(it).padStart(wi) + ' ' : '') + (o.size ? blocksCol(it).padStart(wb) + ' ' : '') + it.name + suffix(it, o),
    )
    if (o.comma) {
      if (names.length) lines.push(names.join(', '))
    } else lines.push(...names)
  }
  return lines.length ? lines.join('\n') + '\n' : ''
}

// ---------------------------------------------------------------- stat

const STAT_FORMAT =
  '  File: %N\n  Size: %-10s\tBlocks: %-10b IO Block: %-6o %F\nDevice: %Dh/%dd\tInode: %-10i  Links: %h\n' +
  'Access: (%04a/%10.10A)  Uid: (%5u/%8U)   Gid: (%5g/%8G)\nAccess: %x\nModify: %y\nChange: %z\n Birth: %w\n'

function escapes(s) {
  return s.replace(/\\(0[0-7]{0,3}|x[0-9a-fA-F]{1,2}|.)/g, (m, c) => {
    if (c[0] === '0') return String.fromCharCode(parseInt(c, 8) || 0)
    if (c[0] === 'x') return String.fromCharCode(parseInt(c.slice(1), 16))
    return { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', f: '\f', v: '\v', e: '\x1b', '\\': '\\', '"': '"' }[c] ?? '\\' + c
  })
}

export const stat = defineCommand('stat', async (args, ctx) => {
  let format = null
  let newline = true
  let deref = false
  let terse = false
  const files = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--help' || a === '--version' || a === '-f' || a === '--file-system') return ctx.origCommand(args)
    if (a === '-c' || a === '--format') format = args[++i] ?? ''
    else if (a.startsWith('--format=')) format = a.slice(9)
    else if (a === '--printf') {
      format = escapes(args[++i] ?? '')
      newline = false
    }
    else if (a.startsWith('--printf=')) {
      format = escapes(a.slice(9))
      newline = false
    }
    else if (a.startsWith('-c') && a.length > 2) format = a.slice(2)
    else if (a === '-L' || a === '--dereference') deref = true
    else if (a === '-t' || a === '--terse') terse = true
    else if (a === '--') {
      files.push(...args.slice(i + 1))
      break
    }
    else if (a.startsWith('-') && a.length > 1) {
      for (const c of a.slice(1)) {
        if (c === 'L') deref = true
        else if (c === 't') terse = true
        else return ok('', `stat: invalid option -- '${c}'\nTry 'stat --help' for more information.\n`, 1)
      }
    } else files.push(a)
  }
  if (!files.length) return ok('', "stat: missing operand\nTry 'stat --help' for more information.\n", 1)
  if (terse && format === null) format = '%n %s %b %f %u %g %D %i %h %t %T %X %Y %Z %W %o'
  let out = ''
  let err = ''
  let code = 0
  for (const f of files) {
    const path = ctx.fs.resolvePath(ctx.cwd, f)
    const st = deref ? await statOf(ctx, path) : await lstatOf(ctx, path)
    if (!st) {
      err += `stat: cannot statx '${f}': No such file or directory\n`
      code = 1
      continue
    }
    const it = await describe(ctx, path, f, st)
    out += statFormat(format ?? STAT_FORMAT, it, format === null ? '' : newline ? '\n' : '')
  }
  return ok(out, err, code)
})

function statFormat(fmt, it, end) {
  const st = it.st
  const kind = st.isSymbolicLink ? 'symbolic link' : st.isDirectory ? 'directory' : it.size === 0 ? 'regular empty file' : 'regular file'
  const typeBits = st.isSymbolicLink ? 0o120000 : st.isDirectory ? 0o40000 : 0o100000
  const perm = st.isSymbolicLink ? 0o777 : (st.mode ?? 0o644) & 0o7777
  const secs = String(Math.floor(it.mtime.getTime() / 1000))
  const values = {
    a: perm.toString(8), A: modeString(st), b: String((diskBytes(it.size, st) / 512) | 0), B: '512', C: '?', d: '2049', D: '801',
    f: (typeBits | perm).toString(16), F: kind, g: UID, G: USER, h: String(st.nlink ?? 1), i: String(st.ino ?? 0), m: '/',
    n: it.name, N: it.target !== null && st.isSymbolicLink ? `'${it.name}' -> '${it.target}'` : `'${it.name}'`, o: '4096',
    s: String(it.size), t: '0', T: '0', u: UID, U: USER, w: '-', W: '0', x: fullTime(it.mtime), X: secs, y: fullTime(it.mtime),
    Y: secs, z: fullTime(it.mtime), Z: secs,
  }
  const numeric = new Set(['a', 'b', 'B', 'd', 'g', 'h', 'i', 'o', 's', 'u', 'W', 'X', 'Y', 'Z'])
  const text = fmt.replace(/%([-#+ 0']*)(\d*)(?:\.(\d+))?([a-zA-Z%])/g, (m, flags, width, prec, c) => {
    if (c === '%') return '%'
    let v = values[c]
    if (v === undefined) return m
    if (c === 'N' && fmt === STAT_FORMAT) v = it.target !== null && st.isSymbolicLink ? `${it.name} -> ${it.target}` : it.name
    if (prec !== undefined && !numeric.has(c)) v = v.slice(0, Number(prec))
    const w = Number(width || 0)
    if (v.length < w) v = flags.includes('-') ? v.padEnd(w) : flags.includes('0') && numeric.has(c) ? v.padStart(w, '0') : v.padStart(w)
    return v
  })
  return text + end
}

// ---------------------------------------------------------------- du

export const du = defineCommand('du', async (args, ctx) => {
  const o = { unit: 1024, depth: Infinity }
  const operands = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--help' || a === '--version') return ctx.origCommand(args)
    if (a === '--') {
      operands.push(...args.slice(i + 1))
      break
    }
    if (a.startsWith('--')) {
      const [name, value] = a.slice(2).split('=')
      if (name === 'all') o.all = true
      else if (name === 'summarize') o.sum = true
      else if (name === 'human-readable') o.human = true
      else if (name === 'bytes') {
        o.apparent = true
        o.unit = 1
      }
      else if (name === 'apparent-size') o.apparent = true
      else if (name === 'total') o.total = true
      else if (name === 'max-depth') o.depth = Number(value ?? args[++i])
      else if (name === 'block-size') o.unit = Number(value) || 1024
      else if (!['one-file-system', 'dereference-args', 'no-dereference'].includes(name)) return ok('', `du: unrecognized option '${a}'\n`, 1)
      continue
    }
    if (a.startsWith('-') && a.length > 1) {
      const chars = a.slice(1)
      for (let k = 0; k < chars.length; k++) {
        const c = chars[k]
        if (c === 'a') o.all = true
        else if (c === 's') o.sum = true
        else if (c === 'h') o.human = true
        else if (c === 'b') {
          o.apparent = true
          o.unit = 1
        }
        else if (c === 'k') o.unit = 1024
        else if (c === 'm') o.unit = 1048576
        else if (c === 'c') o.total = true
        else if (c === 'd') {
          o.depth = Number(chars.slice(k + 1) || args[++i])
          break
        } else if (c === 'B') {
          o.unit = Number(chars.slice(k + 1) || args[++i]) || 1024
          break
        } else if (!'xHLPS0'.includes(c)) return ok('', `du: invalid option -- '${c}'\nTry 'du --help' for more information.\n`, 1)
      }
      continue
    }
    operands.push(a)
  }
  if (o.sum) o.depth = 0
  if (!operands.length) operands.push('.')
  const fmt = (bytes) => (o.human ? human(bytes) : String(Math.ceil(bytes / o.unit)))
  const seen = new Set()
  let out = ''
  let err = ''
  let code = 0
  let grand = 0
  const walk = async (path, shown, depth, top) => {
    const st = await lstatOf(ctx, path)
    if (!st) return 0
    const size = await sizeOf(ctx, path, st)
    if (!st.isDirectory && (st.nlink ?? 1) > 1) {
      if (seen.has(st.ino)) return 0
      seen.add(st.ino)
    }
    let bytes = o.apparent ? size : diskBytes(size, st)
    if (st.isDirectory) {
      for (const n of (await ctx.fs.readdir(path)).sort()) bytes += await walk(join(path, n), shown.endsWith('/') ? shown + n : `${shown}/${n}`, depth + 1, false)
    }
    if (depth <= o.depth && (top || st.isDirectory || o.all)) out += `${fmt(bytes)}\t${shown}\n`
    return bytes
  }
  for (const op of operands) {
    const path = ctx.fs.resolvePath(ctx.cwd, op)
    if (!(await lstatOf(ctx, path))) {
      err += `du: cannot access '${op}': No such file or directory\n`
      code = 1
      continue
    }
    grand += await walk(path, op, 0, true)
  }
  if (o.total) out += `${fmt(grand)}\ttotal\n`
  return ok(out, err, code)
})

// ---------------------------------------------------------------- cmp

export const cmp = defineCommand('cmp', async (args, ctx) => {
  let silent = false
  let verbose = false
  let printBytes = false
  let limit = Infinity
  const files = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '-s' || a === '--silent' || a === '--quiet') silent = true
    else if (a === '-l' || a === '--verbose') verbose = true
    else if (a === '-b' || a === '--print-bytes') printBytes = true
    else if (a === '-n') limit = Number(args[++i])
    else if (a.startsWith('--bytes=')) limit = Number(a.slice(8))
    else if (/^-[slb]+$/.test(a)) {
      silent ||= a.includes('s')
      verbose ||= a.includes('l')
      printBytes ||= a.includes('b')
    }
    else files.push(a)
  }
  if (files.length < 2) {
    if (files.length === 1) files.push('-')
    else return ok('', "cmp: missing operand after 'cmp'\ncmp: Try 'cmp --help' for more information.\n", 2)
  }
  const read = async (f) => {
    if (f === '-') return new TextEncoder().encode(typeof ctx.stdin === 'string' ? ctx.stdin : '')
    return readBytes(ctx, ctx.fs.resolvePath(ctx.cwd, f))
  }
  let a
  let b
  try {
    a = await read(files[0])
  } catch {
    return ok('', `cmp: ${files[0]}: No such file or directory\n`, 2)
  }
  try {
    b = await read(files[1])
  } catch {
    return ok('', `cmp: ${files[1]}: No such file or directory\n`, 2)
  }
  const n = Math.min(a.length, b.length, limit)
  let line = 1
  let out = ''
  let differ = false
  for (let i = 0; i < n; i++) {
    if (a[i] !== b[i]) {
      differ = true
      if (silent) return ok('', '', 1)
      if (!verbose) {
        let msg = `${files[0]} ${files[1]} differ: char ${i + 1}, line ${line}`
        if (printBytes) msg = `${files[0]} ${files[1]} differ: byte ${i + 1}, line ${line} is ${a[i].toString(8).padStart(3)} ${String.fromCharCode(a[i])} ${b[i].toString(8).padStart(3)} ${String.fromCharCode(b[i])}`
        return ok(msg + '\n', '', 1)
      }
      out += `${i + 1} ${a[i].toString(8).padStart(3)} ${b[i].toString(8).padStart(3)}\n`
    }
    if (a[i] === 10) line++
  }
  if (a.length !== b.length && n < limit) {
    if (silent) return ok('', '', 1)
    const shorter = a.length < b.length ? files[0] : files[1]
    const short = Math.min(a.length, b.length)
    const lines = 1 + [...(a.length < b.length ? a : b)].filter((x) => x === 10).length
    const where = short === 0 ? 'empty' : `after byte ${short}, line ${lines - ((a.length < b.length ? a : b)[short - 1] === 10 ? 1 : 0)}`
    return ok(out, `cmp: EOF on ${shorter} ${where}\n`, 1)
  }
  return ok(out, '', differ ? 1 : 0)
})

// ---------------------------------------------------------------- file

function interpreterOf(first) {
  const parts = first.slice(2).trim().split(/\s+/)
  let prog = parts[0] ?? ''
  if (prog.endsWith('/env')) prog = parts.find((p, i) => i > 0 && !p.startsWith('-')) ?? prog
  return prog.split('/').pop()
}

function textKind(text) {
  const lines = text.split('\n')
  const crlf = text.includes('\r\n')
  let enc = 'ASCII'
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) > 127) enc = 'Unicode text, UTF-8'
  const encText = enc === 'ASCII' ? 'ASCII text' : 'Unicode text, UTF-8 text'
  const longest = Math.max(...lines.map((l) => l.replace(/\r$/, '').length))
  let tail = ''
  if (longest > 300) tail += `, with very long lines (${longest})`
  if (crlf) tail += ', with CRLF line terminators'
  else if (!text.includes('\n')) tail += ', with no line terminators'
  return { encText, tail }
}

function describeText(text) {
  const { encText, tail } = textKind(text)
  const first = text.split('\n')[0]
  if (first.startsWith('#!')) {
    const prog = interpreterOf(first)
    if (prog === 'perl') return `Perl script text executable${tail}`
    const name =
      prog === 'bash' ? 'Bourne-Again shell script' : prog === 'sh' || prog === 'dash' ? 'POSIX shell script' : prog === 'zsh' ? "Paul Falstad's zsh script"
        : /^python/.test(prog) ? 'Python script' : prog === 'node' ? 'Node.js script' : prog === 'ruby' ? 'Ruby script'
          : `a ${first.slice(2).trim()} script`
    return `${name}, ${encText} executable${tail}`
  }
  const head = text.trimStart()
  if (/^<!doctype html|^<html|^<head|^<body/i.test(head)) return `HTML document, ${encText}${tail}`
  if (/^<\?xml/.test(head)) return `XML 1.0 document, ${encText}${tail}`
  if (/^[[{]/.test(head)) {
    try {
      JSON.parse(text)
      return 'JSON data'
    } catch {
      /* not JSON */
    }
  }
  if (/^#include\s*[<"]/m.test(text)) return `C source, ${encText}${tail}`
  if (/^(import [\w.]+|from [\w.]+ import |def \w+\(.*\):\s*$)/m.test(text)) return `Python script, ${encText} executable${tail}`
  return `${encText}${tail}`
}

function isBinary(bytes) {
  for (const b of bytes.subarray(0, 8192)) if (b === 0 || (b < 32 && b !== 9 && b !== 10 && b !== 13 && b !== 12 && b !== 27 && b !== 8)) return true
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return false
  } catch {
    return true
  }
}

export const file = defineCommand('file', async (args, ctx) => {
  let brief = false
  let follow = false
  let mime = null
  let pad = true
  const names = []
  for (const a of args) {
    if (a === '-b' || a === '--brief') brief = true
    else if (a === '-L' || a === '--dereference') follow = true
    else if (a === '-h' || a === '--no-dereference') follow = false
    else if (a === '-i' || a === '--mime') mime = 'full'
    else if (a === '--mime-type') mime = 'type'
    else if (a === '-N' || a === '--no-pad') pad = false
    else if (a.startsWith('-') && a.length > 1 && a !== '-') {
      for (const c of a.slice(1)) {
        if (c === 'b') brief = true
        else if (c === 'L') follow = true
        else if (c === 'i') mime = 'full'
        else if (c === 'N') pad = false
      }
    } else names.push(a)
  }
  if (!names.length) return ok('', 'Usage: file [-bchikLlNnprsSvzZ0] [--apple] [--extension] [--mime-encoding]\n            [--mime-type] [-e <testname>] [-F <separator>]  [-f <namefile>]\n            [-m <magicfiles>] [-P <parameter=value>] [--exclude-quiet]\n            <file> ...\n       file -C [-m <magicfiles>]\n       file [--help]\n', 1)
  const results = []
  for (const name of names) {
    const path = ctx.fs.resolvePath(ctx.cwd, name)
    const lst = await lstatOf(ctx, path)
    let desc
    let type = 'text/plain'
    let charset = 'us-ascii'
    if (!lst) {
      desc = `cannot open \`${name}' (No such file or directory)`
      type = 'cannot open'
    } else if (lst.isSymbolicLink && !follow) {
      const target = await ctx.fs.readlink(path).catch(() => '')
      const ok2 = await statOf(ctx, path)
      desc = `${ok2 ? '' : 'broken '}symbolic link to ${target}`
      type = 'inode/symlink'
      charset = 'binary'
    } else {
      const st = (await statOf(ctx, path)) ?? lst
      if (st.isDirectory) {
        desc = 'directory'
        type = 'inode/directory'
        charset = 'binary'
      } else {
        const bytes = await readBytes(ctx, path)
        if (bytes.length === 0) {
          desc = 'empty'
          type = 'inode/x-empty'
          charset = 'binary'
        }
        else if (isBinary(bytes)) {
          const r = await ctx.origCommand(['-b', name])
          desc = (r.stdout || 'data').trim()
          type = 'application/octet-stream'
          charset = 'binary'
        } else {
          const text = new TextDecoder().decode(bytes)
          desc = describeText(text)
          if (/[^\x00-\x7f]/.test(text)) charset = 'utf-8'
          type = desc.startsWith('HTML') ? 'text/html' : desc.startsWith('Python') ? 'text/x-script.python' : desc.includes('shell script') ? 'text/x-shellscript'
            : desc.startsWith('C source') ? 'text/x-c' : desc.startsWith('XML') ? 'text/xml' : desc.startsWith('JSON') ? 'application/json' : 'text/plain'
        }
      }
    }
    if (mime === 'full') desc = type === 'cannot open' ? desc : `${type}; charset=${charset}`
    else if (mime === 'type') desc = type === 'cannot open' ? desc : type
    results.push([name, desc])
  }
  const width = pad ? Math.max(...results.map(([n]) => n.length)) + 1 : 0
  return ok(results.map(([n, d]) => (brief ? d : `${(n + ':').padEnd(width)} ${d}`)).join('\n') + '\n')
})

// ---------------------------------------------------------------- processes

function procTable(fs) {
  const all = (globalThis.__qsProcs ??= new WeakMap())
  let t = all.get(fs)
  if (!t) all.set(fs, (t = { shell: 104200, next: 104201, procs: [] }))
  return t
}

const SIGNALS = ['HUP', 'INT', 'QUIT', 'ILL', 'TRAP', 'ABRT', 'BUS', 'FPE', 'KILL', 'USR1', 'SEGV', 'USR2', 'PIPE', 'ALRM', 'TERM', 'STKFLT', 'CHLD', 'CONT', 'STOP', 'TSTP', 'TTIN', 'TTOU', 'URG', 'XCPU', 'XFSZ', 'VTALRM', 'PROF', 'WINCH', 'POLL', 'PWR', 'SYS']
/** The signal number of "9", "KILL", "SIGKILL", or null. */
function signalOf(s) {
  if (/^\d+$/.test(s)) return Number(s) <= 64 ? Number(s) : null
  const name = s.toUpperCase().replace(/^SIG/, '')
  const i = SIGNALS.indexOf(name === 'IO' ? 'POLL' : name)
  return i < 0 ? null : i + 1
}
/** Every signal but 0 (does it exist), STOP-like ones and CONT ends the process here. */
const ends = (sig) => sig !== 0 && ![17, 18, 19, 20, 21, 22, 23, 28].includes(sig)

function processes(ctx, psArgs) {
  const t = procTable(ctx.fsIdentity ?? ctx.fs)
  const start = t.started ?? (t.started = new Date())
  const list = [
    { pid: t.shell, ppid: t.shell - 1, comm: 'bash', args: 'bash', stat: 'Ss', tty: 'pts/0', start, user: USER },
    ...t.procs.map((p) => ({ pid: p.pid, ppid: t.shell, comm: p.comm, args: p.args, stat: 'S', tty: 'pts/0', start: p.start, user: USER })),
  ]
  if (psArgs !== undefined) list.push({ pid: t.next++, ppid: t.shell, comm: 'ps', args: ['ps', ...psArgs].join(' '), stat: 'R+', tty: 'pts/0', start: new Date(), user: USER })
  return list
}

const PS_COLUMNS = {
  pid: ['PID', 7, (p) => String(p.pid)],
  ppid: ['PPID', 7, (p) => String(p.ppid)],
  comm: ['COMMAND', -15, (p) => p.comm],
  ucomm: ['COMMAND', -15, (p) => p.comm],
  cmd: ['CMD', -27, (p) => p.args],
  args: ['COMMAND', -27, (p) => p.args],
  command: ['COMMAND', -27, (p) => p.args],
  user: ['USER', -8, (p) => p.user],
  uname: ['USER', -8, (p) => p.user],
  uid: ['UID', 5, () => UID],
  stat: ['STAT', -4, (p) => p.stat],
  s: ['S', 1, (p) => p.stat[0]],
  tty: ['TT', -8, (p) => p.tty],
  tt: ['TT', -8, (p) => p.tty],
  time: ['TIME', 8, () => '00:00:00'],
  etime: ['ELAPSED', 11, () => '00:00'],
  pcpu: ['%CPU', 4, () => '0.0'],
  '%cpu': ['%CPU', 4, () => '0.0'],
  pmem: ['%MEM', 4, () => '0.0'],
  '%mem': ['%MEM', 4, () => '0.0'],
  lstart: ['STARTED', -24, (p) => p.start.toString().slice(0, 24)],
  start: ['STARTED', 8, (p) => `${two(p.start.getHours())}:${two(p.start.getMinutes())}:${two(p.start.getSeconds())}`],
  stime: ['STIME', 5, (p) => `${two(p.start.getHours())}:${two(p.start.getMinutes())}`],
  pgid: ['PGID', 7, (p) => String(p.pid)],
  sid: ['SID', 7, () => '104200'],
  nice: ['NI', 3, () => '0'],
  ni: ['NI', 3, () => '0'],
  pri: ['PRI', 3, () => '19'],
  rss: ['RSS', 5, () => '1024'],
  vsz: ['VSZ', 6, () => '8936'],
}

export const ps = defineCommand('ps', async (args, ctx) => {
  const o = { cols: null, all: false, full: false, bsdUser: false, bsd: false, pids: null, names: null, users: null, header: true }
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--no-headers' || a === '--no-heading') o.header = false
    else if (a === '-o' || a === '--format' || a === 'o') o.cols = [...(o.cols ?? []), ...String(args[++i] ?? '').split(/[,\s]+/)]
    else if (a.startsWith('-o') && a.length > 2) o.cols = [...(o.cols ?? []), ...a.slice(2).split(/[,\s]+/)]
    else if (a.startsWith('--format=') || a.startsWith('-o=')) o.cols = [...(o.cols ?? []), ...a.split('=').slice(1).join('=').split(/[,\s]+/)]
    else if (a === '-p' || a === '--pid' || a === 'p') o.pids = String(args[++i] ?? '').split(/[,\s]+/).map(Number)
    else if (a.startsWith('--pid=')) o.pids = a.slice(6).split(',').map(Number)
    else if (a === '-C') o.names = String(args[++i] ?? '').split(',')
    else if (a === '-u' || a === '-U' || a === '--user') o.users = String(args[++i] ?? '').split(',')
    else if (a === '--sort') i++
    else if (a.startsWith('-')) {
      for (const c of a.slice(1)) {
        if (c === 'e' || c === 'A') o.all = true
        else if (c === 'f' || c === 'F') o.full = true
        else if (c === 'l') o.full = true
        else if (c === 'a' || c === 'x' || c === 'H' || c === 'w' || c === 'j' || c === 'y' || c === 'L' || c === 'T' || c === 'M') {
          /* accepted */
        } else return ok('', `error: unsupported SysV option\n\nUsage:\n ps [options]\n\n Try 'ps --help <simple|list|output|threads|misc|all>'\n  or 'ps --help <s|l|o|t|m|a>'\n for additional help text.\n\nFor more details see ps(1).\n`, 1)
      }
    } else {
      // BSD options: aux, ax, u, x, ...
      o.bsd = true
      for (const c of a) {
        if (c === 'a' || c === 'x' || c === 'e') o.all = o.all || c === 'x' || a.includes('a')
        else if (c === 'u') o.bsdUser = true
        else if (c === 'f' || c === 'w' || c === 'h') {
          if (c === 'h') o.header = false
        } else if (c === 'o') o.cols = [...(o.cols ?? []), ...String(args[++i] ?? '').split(/[,\s]+/)]
      }
    }
  }
  let list = processes(ctx, args)
  if (o.all) list.unshift({ pid: 1, ppid: 0, comm: 'systemd', args: '/sbin/init', stat: 'Ss', tty: '?', start: list[0].start, user: 'root' })
  if (o.pids) list = list.filter((p) => o.pids.includes(p.pid))
  if (o.names) list = list.filter((p) => o.names.includes(p.comm))
  if (o.users) list = list.filter((p) => o.users.includes(p.user) || o.users.includes(p.user === USER ? UID : '0'))
  const hm = (d) => `${two(d.getHours())}:${two(d.getMinutes())}`
  let lines = []
  if (o.cols) {
    const cols = o.cols.filter(Boolean).map((spec) => {
      const [name, ...hdr] = spec.split('=')
      const def = PS_COLUMNS[name.toLowerCase()] ?? [name.toUpperCase(), -8, () => '-']
      return { header: hdr.length ? hdr.join('=') : def[0], width: def[1], get: def[2] }
    })
    const fmtRow = (vals) =>
      vals.map((v, i) => {
        const c = cols[i]
        const w = Math.max(Math.abs(c.width), c.header.length)
        if (i === cols.length - 1 && c.width < 0) return v
        return c.width < 0 ? v.padEnd(w) : v.padStart(w)
      }).join(' ')
    if (o.header && cols.some((c) => c.header)) lines.push(fmtRow(cols.map((c) => c.header)))
    for (const p of list) lines.push(fmtRow(cols.map((c) => c.get(p))))
  } else if (o.bsdUser) {
    if (o.header) lines.push('USER         PID %CPU %MEM    VSZ   RSS TTY      STAT START   TIME COMMAND')
    for (const p of list) lines.push(`${p.user.padEnd(8)} ${String(p.pid).padStart(7)}  0.0  0.0 ${(p.comm === 'bash' ? '8936' : '5776').padStart(6)} ${(p.comm === 'bash' ? '5376' : '1024').padStart(5)} ${p.tty.padEnd(8)} ${p.stat.padEnd(4)} ${hm(p.start)}   0:00 ${p.args}`)
  } else if (o.bsd) {
    if (o.header) lines.push('    PID TTY      STAT   TIME COMMAND')
    for (const p of list) lines.push(`${String(p.pid).padStart(7)} ${p.tty.padEnd(8)} ${p.stat.padEnd(4)}   0:00 ${p.args}`)
  } else if (o.full) {
    if (o.header) lines.push('UID          PID    PPID  C STIME TTY          TIME CMD')
    for (const p of list) lines.push(`${p.user.padEnd(8)} ${String(p.pid).padStart(7)} ${String(p.ppid).padStart(7)}  0 ${hm(p.start)} ${p.tty.padEnd(8)} 00:00:00 ${p.args}`)
  } else {
    if (o.header) lines.push('    PID TTY          TIME CMD')
    for (const p of list) lines.push(`${String(p.pid).padStart(7)} ${p.tty.padEnd(8)} 00:00:00 ${p.comm}`)
  }
  return ok(lines.join('\n') + '\n', '', o.pids || o.names ? (list.length ? 0 : 1) : 0)
})

/** Ends live process `pid` with `sig`. Returns '' or the error text. */
function signal(ctx, pid, sig) {
  const t = procTable(ctx.fsIdentity ?? ctx.fs)
  if (pid === t.shell) return ''
  if (pid === 1) return `(${pid}) - Operation not permitted`
  const i = t.procs.findIndex((p) => p.pid === pid)
  if (i < 0) return `(${pid}) - No such process`
  if (ends(sig)) t.procs.splice(i, 1)
  return ''
}

function jobPid(ctx, spec) {
  const t = procTable(ctx.fsIdentity ?? ctx.fs)
  const live = t.procs
  if (spec === '%' || spec === '%%' || spec === '%+') return live[live.length - 1]?.pid
  if (spec === '%-') return live[live.length - 2]?.pid
  if (/^%\d+$/.test(spec)) return live.find((p) => p.job === Number(spec.slice(1)))?.pid
  return live.find((p) => p.cmd.startsWith(spec.slice(1).replace(/^\?/, '')) || (spec[1] === '?' && p.cmd.includes(spec.slice(2))))?.pid
}

export const kill = defineCommand('kill', async (args, ctx) => {
  let sig = 15
  const targets = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '-l' || a === '-L' || a === '--list') {
      if (args[i + 1] !== undefined) {
        const s = args[i + 1]
        return /^\d+$/.test(s) ? ok((SIGNALS[(Number(s) & 127) - 1] ?? '') + '\n') : ok(String(signalOf(s) ?? '') + '\n')
      }
      return ok(SIGNALS.map((s, k) => `${String(k + 1).padStart(2)}) SIG${s}`).reduce((acc, s, k) => acc + s + ((k + 1) % 5 ? '\t' : '\n'), '') + '\n')
    }
    if (a === '-s' || a === '-n') {
      const s = signalOf(args[++i] ?? '')
      if (s === null) return ok('', `bash: kill: ${args[i]}: invalid signal specification\n`, 1)
      sig = s
    } else if (a === '--') {
      targets.push(...args.slice(i + 1))
      break
    }
    else if (a.startsWith('-') && a.length > 1 && targets.length === 0) {
      const s = signalOf(a.slice(1))
      if (s === null) return ok('', `bash: kill: ${a.slice(1)}: invalid signal specification\n`, 1)
      sig = s
    } else targets.push(a)
  }
  if (!targets.length) return ok('', 'kill: usage: kill [-s sigspec | -n signum | -sigspec] pid | jobspec ... or kill -l [sigspec]\n', 2)
  let err = ''
  for (const a of targets) {
    let pid
    if (a.startsWith('%')) {
      pid = jobPid(ctx, a)
      if (pid === undefined) {
        err += `bash: kill: ${a}: no such job\n`
        continue
      }
    } else if (/^-?\d+$/.test(a)) pid = Number(a)
    else {
      err += `bash: kill: ${a}: arguments must be process or job IDs\n`
      continue
    }
    const e = signal(ctx, pid, sig)
    if (e) err += `bash: kill: ${e}\n`
  }
  return ok('', err, err ? 1 : 0)
})

function matcher(args, cmd) {
  let sig = 15
  let full = false
  let exact = false
  let list = false
  let listFull = false
  let count = false
  let users = null
  let newest = false
  let oldest = false
  let delim = '\n'
  let pattern = null
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '-f' || a === '--full') full = true
    else if (a === '-x' || a === '--exact') exact = true
    else if (a === '-l' || a === '--list-name') list = true
    else if (a === '-a' || a === '--list-full') listFull = true
    else if (a === '-c' || a === '--count') count = true
    else if (a === '-n' || a === '--newest') newest = true
    else if (a === '-o' || a === '--oldest') oldest = true
    else if (a === '-u' || a === '-U') users = String(args[++i] ?? '').split(',')
    else if (a === '-d' || a === '--delimiter') delim = args[++i] ?? '\n'
    else if (a === '-s' && cmd === 'pkill') sig = signalOf(args[++i] ?? '') ?? 15
    else if (a.startsWith('--signal')) sig = signalOf(a.includes('=') ? a.split('=')[1] : args[++i] ?? '') ?? 15
    else if (/^-[a-zA-Z]{2,}$/.test(a) && /^[fxlacno]+$/.test(a.slice(1))) {
      for (const c of a.slice(1)) {
        if (c === 'f') full = true
        else if (c === 'x') exact = true
        else if (c === 'l') list = true
        else if (c === 'a') listFull = true
        else if (c === 'c') count = true
        else if (c === 'n') newest = true
        else if (c === 'o') oldest = true
      }
    } else if (a.startsWith('-') && a.length > 1 && pattern === null) {
      const s = signalOf(a.slice(1))
      if (s === null) return { error: `${cmd}: invalid option -- '${a.slice(1)}'\n` }
      sig = s
    } else pattern = a
  }
  return { sig, full, exact, list, listFull, count, users, newest, oldest, delim, pattern }
}

function selectProcs(ctx, m, self) {
  let re
  try {
    re = new RegExp(m.exact ? `^(?:${m.pattern})$` : m.pattern)
  } catch {
    return null
  }
  let found = processes(ctx).filter((p) => p.comm !== self && re.test(m.full ? p.args : p.comm))
  if (m.users) found = found.filter((p) => m.users.includes(p.user) || m.users.includes(UID))
  if (m.newest) found = found.slice(-1)
  if (m.oldest) found = found.slice(0, 1)
  return found
}

export const pgrep = defineCommand('pgrep', async (args, ctx) => {
  const m = matcher(args, 'pgrep')
  if (m.error) return ok('', m.error, 2)
  if (m.pattern === null) return ok('', 'pgrep: no matching criteria specified\nTry `pgrep --help\' for more information.\n', 2)
  const found = selectProcs(ctx, m, 'pgrep')
  if (found === null) return ok('', `pgrep: invalid regular expression\n`, 2)
  if (m.count) return ok(`${found.length}\n`, '', found.length ? 0 : 1)
  const rows = found.map((p) => (m.listFull ? `${p.pid} ${p.args}` : m.list ? `${p.pid} ${p.comm}` : String(p.pid)))
  return ok(rows.length ? rows.join(m.delim) + '\n' : '', '', found.length ? 0 : 1)
})

export const pkill = defineCommand('pkill', async (args, ctx) => {
  const m = matcher(args, 'pkill')
  if (m.error) return ok('', m.error, 2)
  if (m.pattern === null) return ok('', 'pkill: no matching criteria specified\nTry `pkill --help\' for more information.\n', 2)
  const t = procTable(ctx.fsIdentity ?? ctx.fs)
  const found = selectProcs(ctx, m, 'pkill')
  if (found === null) return ok('', `pkill: invalid regular expression\n`, 2)
  const hit = found.filter((p) => p.pid !== t.shell)
  for (const p of hit) signal(ctx, p.pid, m.sig)
  return ok(m.count ? `${hit.length}\n` : '', '', hit.length ? 0 : 1)
})

export const killall = defineCommand('killall', async (args, ctx) => {
  let sig = 15
  const names = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '-s' || a === '--signal') sig = signalOf(args[++i] ?? '') ?? 15
    else if (a === '-q' || a === '--quiet' || a === '-w' || a === '--wait' || a === '-e' || a === '--exact') continue
    else if (a.startsWith('-') && a.length > 1) sig = signalOf(a.slice(1)) ?? sig
    else names.push(a)
  }
  if (!names.length) return ok('', 'Usage: killall [OPTION]... [--] NAME...\n', 1)
  const t = procTable(ctx.fsIdentity ?? ctx.fs)
  let err = ''
  for (const n of names) {
    const hit = t.procs.filter((p) => p.comm === n)
    if (!hit.length) err += `${n}: no process found\n`
    for (const p of hit) signal(ctx, p.pid, sig)
  }
  return ok('', err, err ? 1 : 0)
})

export const jobs = defineCommand('jobs', async (args, ctx) => {
  const t = procTable(ctx.fsIdentity ?? ctx.fs)
  const live = t.procs
  const pidsOnly = args.includes('-p')
  const long = args.includes('-l')
  const lines = live.map((p, i) => {
    if (pidsOnly) return String(p.pid)
    const mark = i === live.length - 1 ? '+' : i === live.length - 2 ? '-' : ' '
    return `[${p.job}]${mark}  ${long ? p.pid + ' ' : ''}${'Running'.padEnd(24)}${p.cmd} &`
  })
  return ok(lines.length ? lines.join('\n') + '\n' : '')
})

// A background sleep has nowhere to run here, so waiting for it ends it at once.
export const wait = defineCommand('wait', async (args, ctx) => {
  const t = procTable(ctx.fsIdentity ?? ctx.fs)
  const ids = args.filter((a) => !a.startsWith('-') || /^-\d/.test(a))
  if (!ids.length) {
    t.procs = []
    return ok()
  }
  let code = 0
  let err = ''
  for (const a of ids) {
    const pid = a.startsWith('%') ? jobPid(ctx, a) : Number(a)
    const i = t.procs.findIndex((p) => p.pid === pid)
    if (i >= 0) t.procs.splice(i, 1)
    else if (!(pid > t.shell && pid < t.next)) {
      err += `bash: wait: pid ${a} is not a child of this shell\n`
      code = 127
    }
  }
  return ok('', err, code)
})

// ---------------------------------------------------------------- shasum

const quoteWord = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'"

// shasum (the Perl one most Linux systems have): SHA-1 unless -a picks another, output as sha1sum prints it.
export const shasum = defineCommand('shasum', async (args, ctx) => {
  let alg = '1'
  const rest = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '-a' || a === '--algorithm') alg = args[++i] ?? '1'
    else if (a.startsWith('--algorithm=')) alg = a.slice(12)
    else if (/^-a\d+$/.test(a)) alg = a.slice(2)
    else if (a === '-b' || a === '--binary' || a === '-t' || a === '--text' || a === '-U') continue
    else rest.push(a)
  }
  if (!['1', '224', '256', '384', '512'].includes(alg)) return ok('', `shasum: Unrecognized algorithm\n`, 1)
  return ctx.exec([`sha${alg}sum`, ...rest].map(quoteWord).join(' '), { cwd: ctx.cwd, env: ctx.env, stdin: ctx.stdin })
})

export const osCommands = [ls, stat, du, cmp, file, ps, kill, pgrep, pkill, killall, jobs, wait, shasum]
