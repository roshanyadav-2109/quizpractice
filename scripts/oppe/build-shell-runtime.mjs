/**
 * Bundles just-bash (the in-browser bash used for System Commands questions) into one ES module
 * at public/runtimes/just-bash-<version>.js, which the shell runner's worker imports.
 *
 *   node scripts/oppe/build-shell-runtime.mjs
 *
 * The package's browser build still imports other npm packages by name, and jsDelivr cannot
 * bundle it, so it is bundled here, with the patches below and the commands in shell-extras.mjs.
 * Node's zlib (used only by gzip/gunzip) has no browser equivalent and is replaced by a stub that
 * says so. Bump the version in shell-runner.ts too.
 */
import { build } from 'esbuild'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

/**
 * Where just-bash differs from GNU in ways answers depend on. Each patch must match exactly once,
 * so a new version that changes the code stops the build instead of silently losing the fix.
 */
/**
 * GNU sed's case conversion in a replacement: \U and \L until \E, \u and \l for the next
 * character (s/.*\/\U&/ capitalises a line). just-bash's sed has none of it, so a replacement that
 * uses it is built here; any other replacement goes through just-bash's own code unchanged.
 */
function __sedCase(template, match, groups) {
  let out = ''
  let mode = ''
  let once = ''
  const put = (text) => {
    for (const ch of text) {
      let c = ch
      if (once) {
        c = once === 'u' ? c.toUpperCase() : c.toLowerCase()
        once = ''
      } else if (mode) c = mode === 'U' ? c.toUpperCase() : c.toLowerCase()
      out += c
    }
  }
  for (let i = 0; i < template.length; i++) {
    const ch = template[i]
    if (ch === '\\' && i + 1 < template.length) {
      const next = template[++i]
      if (next === 'U' || next === 'L') {
        mode = next
        once = ''
      } else if (next === 'E') {
        mode = ''
        once = ''
      } else if (next === 'u' || next === 'l') once = next
      else if (next === 'n') out += '\n'
      else if (next === 't') out += '\t'
      else if (next >= '0' && next <= '9') put(next === '0' ? match : (groups[Number(next) - 1] ?? ''))
      else put(next)
    } else if (ch === '&') put(match)
    else put(ch)
  }
  return out
}
function __sedHasCase(template) {
  return /\\[ULEul]/.test(template)
}

/**
 * gawk behaviours the exam's awk answers rely on and just-bash's awk lacks.
 *  - __convfmt: a number turned into a string (print $0 "," sum/NF) uses CONVFMT, "%.6g", so 250.714285 is 250.714.
 *  - __asort / __asorti: gawk's array sorting, by value and by index.
 *  - __toFixedC: printf "%.Nf" in C rounds an exact tie to even (printf "%.0f" 2.5 prints 2, "%.2f" 0.125 prints
 *    0.12); JavaScript's toFixed rounds it up.
 *  - __pasteDelims: paste -d reads backslash escapes, and \0 is an empty delimiter (paste -d '\0' joins with nothing).
 */
function __convfmt(n) {
  if (!Number.isFinite(n)) return Number.isNaN(n) ? 'nan' : n < 0 ? '-inf' : 'inf'
  if (n === 0) return '0'
  const [mant, ex] = n.toExponential(5).split('e')
  const x = parseInt(ex, 10)
  if (x < -4 || x >= 6) {
    const m = mant.includes('.') ? mant.replace(/0+$/, '').replace(/\.$/, '') : mant
    const ax = Math.abs(x)
    return m + 'e' + (x < 0 ? '-' : '+') + (ax < 10 ? '0' : '') + ax
  }
  const fixed = n.toFixed(Math.max(0, 5 - x))
  return fixed.includes('.') ? fixed.replace(/0+$/, '').replace(/\.$/, '') : fixed
}
function __toFixedC(x, d) {
  if (!Number.isFinite(x)) return String(x)
  const s = Math.abs(x).toFixed(Math.min(100, d + 30))
  const i = s.indexOf('.')
  if (/^50*$/.test(s.slice(i + 1 + d))) {
    let big = BigInt(s.slice(0, i) + s.slice(i + 1, i + 1 + d))
    if (big % 2n === 1n) big += 1n
    const t = big.toString().padStart(d + 1, '0')
    return (x < 0 ? '-' : '') + (d ? t.slice(0, t.length - d) + '.' + t.slice(t.length - d) : t)
  }
  return x.toFixed(d)
}
function __awkSortValues(a, b) {
  const num = (v) => typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v)))
  const an = num(a)
  const bn = num(b)
  if (an && bn) return Number(a) - Number(b)
  if (an !== bn) return an ? -1 : 1
  const x = String(a)
  const y = String(b)
  return x < y ? -1 : x > y ? 1 : 0
}
async function __asort(e, t) {
  if (e.length < 1 || e[0].type !== 'variable') return 0
  const src = t.arrays[e[0].name] ?? {}
  const vals = Object.keys(src).map((k) => src[k]).sort(__awkSortValues)
  const dn = e.length >= 2 && e[1].type === 'variable' ? e[1].name : e[0].name
  const old = Object.keys(t.arrays[dn] ?? {}).length
  t.arrays[dn] = Object.create(null)
  vals.forEach((v, i) => {
    t.arrays[dn][String(i + 1)] = v
  })
  t.arrayElementCount += vals.length - old
  return vals.length
}
async function __asorti(e, t) {
  if (e.length < 1 || e[0].type !== 'variable') return 0
  const src = t.arrays[e[0].name] ?? {}
  const keys = Object.keys(src).sort((x, y) => (x < y ? -1 : x > y ? 1 : 0))
  const dn = e.length >= 2 && e[1].type === 'variable' ? e[1].name : e[0].name
  const old = Object.keys(t.arrays[dn] ?? {}).length
  t.arrays[dn] = Object.create(null)
  keys.forEach((k, i) => {
    t.arrays[dn][String(i + 1)] = k
  })
  t.arrayElementCount += keys.length - old
  return keys.length
}
/** ${name//pattern/text}, ${name/pattern/text}, ${name#pat}, ${name##pat}, ${name%pat}, ${name%%pat} on a variable's value. */
function __arithParam(env, t) {
  const m = /^([a-zA-Z_][a-zA-Z0-9_]*)(\/\/|\/|##|#|%%|%)([\s\S]*)$/.exec(t)
  if (!m) return null
  const value = String(env.get(m[1]) ?? '')
  const glob = (p) => {
    let re = ''
    for (let i = 0; i < p.length; i++) {
      const c = p[i]
      if (c === '*') re += '[\\s\\S]*'
      else if (c === '?') re += '[\\s\\S]'
      else if (c === '[' && p.indexOf(']', i + 2) > 0) {
        const end = p.indexOf(']', i + 2)
        re += '[' + p.slice(i + 1, end).replace(/^!/, '^').replace(/\\/g, '\\\\') + ']'
        i = end
      } else if (c === '\\' && i + 1 < p.length) re += '\\' + p[++i].replace(/[^\w]/, (x) => x)
      else re += c.replace(/[.+^${}()|\\\]\[]/g, '\\$&')
    }
    return new RegExp('^' + re + '$')
  }
  const op = m[2]
  if (op === '#' || op === '##' || op === '%' || op === '%%') {
    const re = glob(m[3])
    const n = value.length
    const lengths = op === '#' || op === '%' ? [...Array(n + 1).keys()] : [...Array(n + 1).keys()].reverse()
    for (const len of lengths) {
      if (op[0] === '#' ? re.test(value.slice(0, len)) : re.test(value.slice(n - len))) return op[0] === '#' ? value.slice(len) : value.slice(0, n - len)
    }
    return value
  }
  let cut = -1
  for (let i = 0; i < m[3].length; i++) {
    if (m[3][i] === '\\') i++
    else if (m[3][i] === '/') {
      cut = i
      break
    }
  }
  const pattern = cut < 0 ? m[3] : m[3].slice(0, cut)
  const replacement = cut < 0 ? '' : m[3].slice(cut + 1)
  if (pattern === '') return value
  const re = glob(pattern)
  let out = ''
  let i = 0
  let done = false
  while (i < value.length) {
    let matched = 0
    if (!done) for (let len = value.length - i; len > 0; len--) if (re.test(value.slice(i, i + len))) { matched = len; break }
    if (matched) {
      out += replacement
      i += matched
      if (op === '/') done = true
    } else out += value[i++]
  }
  return out
}
function __pasteDelims(d) {
  const out = []
  for (let i = 0; i < d.length; i++) {
    if (d[i] === '\\' && i + 1 < d.length) {
      const n = d[++i]
      out.push(n === '0' ? '' : n === 'n' ? '\n' : n === 't' ? '\t' : n)
    } else out.push(d[i])
  }
  return out.length ? out : ['']
}
const HELPERS = [__sedCase, __sedHasCase, __convfmt, __toFixedC, __awkSortValues, __asort, __asorti, __arithParam, __pasteDelims]
  .map((fn) => fn.toString())
  .join('\n')

const PATCHES = [
  // sed: \U \L \E \u \l in the replacement (see __sedCase). The helpers for the other patches go in with it.
  ['function Iu(e,t,n){let r="",s=0;', `${HELPERS}\nfunction Iu(e,t,n){if(__sedHasCase(e))return __sedCase(e,t,n);let r="",s=0;`],
  // uniq -c pads the count to 7 characters in GNU ("      2 ERROR"), not 4.
  ['${String(y).padStart(4)} ${b}', '${String(y).padStart(7)} ${b}'],
  // paste with no file reads standard input, as GNU does ("seq 3 | paste -sd+"), and reads escapes in -d.
  ['if(i.length===0)return{stdout:"",stderr:`usage: paste', 'r=__pasteDelims(r);if(i.length===0&&i.push("-"),i.length===0)return{stdout:"",stderr:`usage: paste'],
  // xargs accepts an option's value attached to it: -n1, -I{}, -d'\n'.
  ['name:"xargs",async execute(e,t){', 'name:"xargs",async execute(e,t){e=e.flatMap(a=>/^-[nIdP]./.test(a)?[a.slice(0,2),a.slice(2)]:[a]);'],
  // awk: a number joined into a string uses CONVFMT (%.6g), as in gawk.
  ['function jt(e){return typeof e=="string"?e:(Number.isInteger(e),String(e))}', 'function jt(e){return typeof e=="string"?e:Number.isInteger(e)?String(e):__convfmt(e)}'],
  ['function et(e){return typeof e=="string"?e:(Number.isInteger(e),String(e))}', 'function et(e){return typeof e=="string"?e:Number.isInteger(e)?String(e):__convfmt(e)}'],
  // sed -E: an address /regex/ is an extended expression too (/[0-9]+/p), not only the pattern of an s command.
  ['case ce.PATTERN:return this.advance(),{pattern:t.pattern||t.value};', 'case ce.PATTERN:return this.advance(),{pattern:t.pattern||t.value,extendedRegex:this.extendedRegex};'],
  ['let o=ku(vu(i));return oe(o).test(r)', 'let o=ku(e.extendedRegex?i:vu(i));return oe(o).test(r)'],
  // A range whose end is a regex is only checked for its end from the line after the start (a number ends it at once).
  ['s.set(d,p),yi(l,t,n,r,i)&&(p.active=!1,typeof o=="number"&&(p.completed=!0),s.set(d,p)),!0):!1}}', 's.set(d,p),(typeof l=="number"?t>=l:typeof l!="object"&&yi(l,t,n,r,i))&&(p.active=!1,typeof o=="number"&&(p.completed=!0),s.set(d,p)),!0):!1}}'],
  // awk: `continue` stays set after the loop body ends, so a continue in the last pass of an inner loop made the
  // outer loop skip the rest of its own body. Clear it as soon as each body returns.
  ...['for', 'for-in', 'do-while', 'while'].map((kind) => [
    `await He(e,"${kind} body execution",()=>$s(e,t.body)),e.loopBreak`,
    `await He(e,"${kind} body execution",()=>$s(e,t.body)),e.loopContinue=!1,e.loopBreak`,
  ]),
  // $(( ${x//,/+} )) and $(( $(echo 1+2) )): the text an expansion produces inside arithmetic is itself an expression
  // ("1+25+4"), as in bash. The engine read the result as a number, so it gave 0, and it only knew a few ${...} forms
  // there (:-, :=, #name), not the replace, prefix and suffix ones (__arithParam).
  [
    'case"ArithBracedExpansion":{let i=await Jl(e,t.content);return Number.parseInt(i,10)||0}',
    'case"ArithBracedExpansion":{let i=(await Jl(e,t.content)).trim();if(!i)return 0;if(/^-?\\d+$/.test(i))return Number.parseInt(i,10);let a=new xe,{expr:c}=Bi(a,i,0);return await s(c)}',
  ],
  ['async function Jl(e,t){if(t.startsWith("#")){', 'async function Jl(e,t){let __o=__arithParam(e.state.env,t);if(__o!==null)return __o;if(t.startsWith("#")){'],
  [
    'let o=i.stdout.trim();return Number.parseInt(o,10)||0}return 0}',
    'let o=i.stdout.trim();if(!o)return 0;if(/^-?\\d+$/.test(o))return Number.parseInt(o,10);let a=new xe,{expr:c}=Bi(a,o,0);return await s(c)}return 0}',
  ],
  // awk: printf "%s" of a number goes through CONVFMT too (printf "%s", 49.5714285 prints 49.5714).
  ['case"s":{let w=y!==void 0?String(y):"";if(d&&(w=w.substring(0,parseInt(d,10))),f){', 'case"s":{let w=y!==void 0?(typeof y=="number"&&!Number.isInteger(y)?__convfmt(y):String(y)):"";if(d&&(w=w.substring(0,parseInt(d,10))),f){'],
  // grep (basic regex): GNU's \+ and \? (grep -o 'a\+', 'href="[^"]\+"'); \| \( \) \{ \} were already there.
  [
    'if(o==="|"){t+="|",n+=2,r=!0;continue}if(o==="("){t+="(",n+=2,s++,r=!0;continue}',
    'if(o==="+"||o==="?"){t+=o,n+=2,r=!1;continue}if(o==="|"){t+="|",n+=2,r=!0;continue}if(o==="("){t+="(",n+=2,s++,r=!0;continue}',
  ],
  // awk: operator precedence. Concatenation binds tighter than comparison, and comparison tighter than ~, so
  // $0 ~ f "\\(.*\\)" is $0 ~ (f "\\(.*\\)"). The engine had them the other way round (match inside concatenation).
  ['parseIn(){let t=this.parseConcatenation();', 'parseIn(){let t=this.parseMatch();'],
  [
    'parseConcatenation(){let t=this.parseMatch();for(;this.canStartExpression()&&!this.isConcatTerminator();){let n=this.parseMatch();',
    'parseConcatenation(){let t=this.parseAddSub();for(;this.canStartExpression()&&!this.isConcatTerminator();){let n=this.parseAddSub();',
  ],
  [
    'parseComparison(){let t=this.parseAddSub();for(;this.match(k.LT,k.LE,k.GT,k.GE,k.EQ,k.NE);){let n=this.advance(),r=this.parseAddSub();',
    'parseComparison(){let t=this.parseConcatenation();for(;this.match(k.LT,k.LE,k.GT,k.GE,k.EQ,k.NE);){let n=this.advance(),r=this.parseConcatenation();',
  ],
  // The same order inside print and printf arguments, which the engine parses with a second set of functions.
  ['function f0(e){let t=rS(e);if(e.check(le.IN))', 'function f0(e){let t=d0(e);if(e.check(le.IN))'],
  ['function rS(e){let t=d0(e);for(;sS(e)&&!iS(e);){let n=d0(e);', 'function rS(e){let t=e.parseAddSub();for(;sS(e)&&!iS(e);){let n=e.parseAddSub();'],
  [
    'function p0(e){let t=e.parseAddSub();for(;e.match(le.LT,le.LE,le.GE,le.EQ,le.NE);){let n=e.advance(),r=e.parseAddSub();',
    'function p0(e){let t=rS(e);for(;e.match(le.LT,le.LE,le.GE,le.EQ,le.NE);){let n=e.advance(),r=rS(e);',
  ],
  // sort -k: with the default field separator, leading blanks do not make an empty first field (the padded output of
  // `uniq -c` is "      2 .mp3": field 1 is the count). GNU counts them with the field; either way, field 1 is not empty.
  ['function Hu(e,t,n){let r=n!==null?n:/\\s+/,s=e.split(r),i=t.startField-1;', 'function Hu(e,t,n){let r=n!==null?n:/\\s+/,s=(n!==null?e:e.replace(/^\\s+/,"")).split(r),i=t.startField-1;'],
  // awk: asort and asorti.
  ['Qm=new Map([["length",rE],', 'Qm=new Map([["asort",__asort],["asorti",__asorti],["length",rE],'],
  // printf %f (awk and the shell's own) rounds an exact tie to even, as C does.
  ['let S=w.toFixed(x);if(f){', 'let S=__toFixedC(w,x);if(f){'],
  ['a==="f"?(l=n.toFixed(o),', 'a==="f"?(l=__toFixedC(n,o),'],
]

const { version } = JSON.parse(readFileSync('node_modules/just-bash/package.json', 'utf8'))
const dir = mkdtempSync(join(tmpdir(), 'just-bash-'))
writeFileSync(
  join(dir, 'entry.mjs'),
  `export * from "just-bash/browser"\nexport { extraCommands } from ${JSON.stringify(resolve('scripts/oppe/shell-extras.mjs').replace(/\\/g, '/'))}\n`,
)
writeFileSync(
  join(dir, 'zlib.mjs'),
  'const no = () => { throw new Error("gzip is not available here") }\nexport const constants = {}\nexport const gzipSync = no\nexport const gunzipSync = no\n',
)
const outfile = `public/runtimes/just-bash-${version}.js`
await build({
  entryPoints: [join(dir, 'entry.mjs')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  minify: true,
  outfile,
  nodePaths: [join(process.cwd(), 'node_modules')],
  alias: { 'node:zlib': join(dir, 'zlib.mjs') },
  legalComments: 'eof',
  logLevel: 'warning',
  plugins: [
    {
      name: 'gnu-patches',
      setup(b) {
        b.onLoad({ filter: /just-bash[\\/]dist[\\/]bundle[\\/]browser\.js$/ }, async (args) => {
          let code = readFileSync(args.path, 'utf8')
          for (const [from, to] of PATCHES) {
            const n = code.split(from).length - 1
            if (n !== 1) throw new Error(`patch matched ${n} times, expected once: ${from}`)
            code = code.replace(from, () => to)
          }
          return { contents: code, loader: 'js' }
        })
      },
    },
  ],
})
console.log(`wrote ${outfile} (${PATCHES.length} patches, extra commands: bc)`)
