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

const PATCHES = [
  // sed: \U \L \E \u \l in the replacement (see __sedCase).
  ['function Iu(e,t,n){let r="",s=0;', `${__sedCase}\n${__sedHasCase}\nfunction Iu(e,t,n){if(__sedHasCase(e))return __sedCase(e,t,n);let r="",s=0;`],
  // uniq -c pads the count to 7 characters in GNU ("      2 ERROR"), not 4.
  ['${String(y).padStart(4)} ${b}', '${String(y).padStart(7)} ${b}'],
  // paste with no file reads standard input, as GNU does ("seq 3 | paste -sd+").
  ['if(i.length===0)return{stdout:"",stderr:`usage: paste', 'if(i.length===0&&i.push("-"),i.length===0)return{stdout:"",stderr:`usage: paste'],
  // xargs accepts an option's value attached to it: -n1, -I{}, -d'\n'.
  ['name:"xargs",async execute(e,t){', 'name:"xargs",async execute(e,t){e=e.flatMap(a=>/^-[nIdP]./.test(a)?[a.slice(0,2),a.slice(2)]:[a]);'],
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
            code = code.replace(from, to)
          }
          return { contents: code, loader: 'js' }
        })
      },
    },
  ],
})
console.log(`wrote ${outfile} (${PATCHES.length} patches, extra commands: bc)`)
