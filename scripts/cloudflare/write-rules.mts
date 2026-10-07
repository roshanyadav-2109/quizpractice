/**
 * Writes the Cache Rules payloads (src/lib/edge/cache-rules.ts) as files, one per stage, so a reviewer can read exactly what would be
 * sent to Cloudflare without running anything. The tests fail when these files are out of date.
 *
 *   npm run edge:rules
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { rulesForStage, toCloudflare } from '../../src/lib/edge/cache-rules.ts'

const dir = fileURLToPath(new URL('../../deploy/cloudflare/rules/', import.meta.url))
mkdirSync(dir, { recursive: true })
for (const stage of [0, 1, 2] as const) {
  writeFileSync(`${dir}stage${stage}.json`, `${JSON.stringify(toCloudflare(rulesForStage(stage)), null, 2)}\n`)
  console.log(`wrote deploy/cloudflare/rules/stage${stage}.json`)
}
