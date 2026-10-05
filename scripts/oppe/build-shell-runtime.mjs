/**
 * Bundles just-bash (the in-browser bash used for System Commands questions) into one ES module
 * at public/runtimes/just-bash-<version>.js, which the shell runner's worker imports.
 *
 *   node scripts/oppe/build-shell-runtime.mjs
 *
 * The package's browser build still imports other npm packages by name, and jsDelivr cannot
 * bundle it, so it is bundled here. Node's zlib (used only by gzip/gunzip) has no browser
 * equivalent and is replaced by a stub that says so. Bump the version in shell-runner.ts too.
 */
import { build } from 'esbuild'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const { version } = JSON.parse(readFileSync('node_modules/just-bash/package.json', 'utf8'))
const dir = mkdtempSync(join(tmpdir(), 'just-bash-'))
writeFileSync(join(dir, 'entry.mjs'), 'export * from "just-bash/browser"\n')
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
})
console.log(`wrote ${outfile}`)
