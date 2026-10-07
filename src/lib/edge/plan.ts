import { HOST, MANAGED_TAG, type CloudflareRule } from './cache-rules'

/**
 * What to send Cloudflare, worked out without talking to it (scripts/cloudflare/apply.mts and purge.mts do the talking).
 *
 * The one thing that must not go wrong: Cloudflare's API replaces a zone's WHOLE list of cache rules in one call. A rule somebody
 * made in the dashboard, or another tool made, would be deleted by a careless replace. So the plan keeps every rule that is not
 * ours, and refuses to continue until the person running it has seen them and agreed.
 */

/** A rule as Cloudflare returns it (more fields than we write). */
export interface LiveRule {
  id?: string
  ref?: string
  description?: string
  expression: string
  action: string
  action_parameters?: unknown
  enabled?: boolean
  last_updated?: string
  version?: string
  [other: string]: unknown
}

/** The Free plan's limit on cache rules for a zone. */
export const FREE_PLAN_RULE_LIMIT = 10

export const isManaged = (rule: Pick<LiveRule, 'ref' | 'description'>): boolean =>
  (rule.ref ?? '').startsWith('qs-cache-') || (rule.description ?? '').includes(MANAGED_TAG)

export interface Plan {
  /** What to send, in order: other people's rules first, then ours (the last rule wins, so ours are read last). */
  rules: Array<LiveRule | CloudflareRule>
  keptOthers: LiveRule[]
  removed: LiveRule[]
  added: CloudflareRule[]
  /** Reasons not to go on. Empty means the plan can be applied. */
  problems: string[]
}

export function planCacheRules(existing: readonly LiveRule[], desired: readonly CloudflareRule[], options: { keepOthers: boolean }): Plan {
  const keptOthers = existing.filter((rule) => !isManaged(rule))
  const removed = existing.filter(isManaged)
  const problems: string[] = []
  if (keptOthers.length > 0 && !options.keepOthers) {
    problems.push(
      `The zone already has ${keptOthers.length} cache rule(s) that this tool did not make: ${keptOthers.map((r) => `"${r.description ?? r.id}"`).join(', ')}. ` +
        'They are left exactly as they are only if you say so (--keep-others); read them first, because a rule of theirs that covers the same addresses and comes first would be overridden by ours.',
    )
  }
  const total = keptOthers.length + desired.length
  if (total > FREE_PLAN_RULE_LIMIT) problems.push(`That would be ${total} cache rules; the Free plan allows ${FREE_PLAN_RULE_LIMIT}.`)
  const refs = new Set<string>()
  for (const rule of desired) {
    if (refs.has(rule.ref)) problems.push(`Two of our rules share the reference ${rule.ref}.`)
    refs.add(rule.ref)
    if (!rule.expression.includes(`http.host eq "${HOST}"`)) problems.push(`${rule.ref} is not limited to ${HOST}: it could touch the rest of the zone.`)
  }
  const sanitised = keptOthers.map((rule) => {
    const copy = { ...rule }
    delete copy.last_updated
    delete copy.version
    return copy
  })
  return { rules: [...sanitised, ...desired], keptOthers, removed, added: [...desired], problems }
}

/** JSON with the keys in a fixed order: Cloudflare hands settings back in its own key order, which is not a difference. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value as Record<string, unknown>)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

/** Two expressions are the same if they differ only in spacing (Cloudflare may tidy them). */
export const sameExpression = (a: string, b: string) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim()

/** After applying, what Cloudflare now holds must be what was sent. Returns the differences. */
export function differences(sent: readonly CloudflareRule[], now: readonly LiveRule[]): string[] {
  const out: string[] = []
  const ours = now.filter(isManaged)
  if (ours.length !== sent.length) out.push(`sent ${sent.length} rules, Cloudflare holds ${ours.length} of ours`)
  sent.forEach((rule, at) => {
    const live = ours[at]
    if (!live) return
    if (!sameExpression(rule.expression, live.expression)) out.push(`${rule.ref}: expression differs\n   sent: ${rule.expression}\n   held: ${live.expression}`)
    if (canonical(rule.action_parameters) !== canonical(live.action_parameters)) out.push(`${rule.ref}: settings differ\n   sent: ${JSON.stringify(rule.action_parameters)}\n   held: ${JSON.stringify(live.action_parameters)}`)
    if (live.enabled === false) out.push(`${rule.ref} is switched off`)
  })
  return out
}

/** The body of a purge request. Exactly one way of choosing what to purge. */
export type PurgeBody = { purge_everything: true } | { files: string[] } | { prefixes: string[] }

export function purgeBody(choice: { everything?: boolean; files?: readonly string[]; prefixes?: readonly string[] }): PurgeBody {
  const chosen = [choice.everything ? 1 : 0, choice.files?.length ? 1 : 0, choice.prefixes?.length ? 1 : 0].reduce((a, b) => a + b, 0)
  if (chosen !== 1) throw new Error('Choose exactly one of: everything, files, prefixes.')
  if (choice.everything) return { purge_everything: true }
  if (choice.files?.length) {
    if (choice.files.length > 100) throw new Error('Cloudflare takes at most 100 files in one purge request on the Free plan.')
    for (const file of choice.files) {
      if (!file.startsWith(`https://${HOST}/`)) throw new Error(`${file}: a file to purge must be a full https://${HOST}/... address.`)
    }
    return { files: [...choice.files] }
  }
  const prefixes = (choice.prefixes ?? []).map((prefix) => {
    // Cloudflare wants the host and path with no scheme, and no query.
    const bare = prefix.replace(/^https?:\/\//, '')
    const full = bare.startsWith(HOST) ? bare : `${HOST}${bare.startsWith('/') ? '' : '/'}${bare}`
    if (full.includes('?')) throw new Error(`${prefix}: a prefix cannot contain a query string.`)
    return full
  })
  if (prefixes.length > 100) throw new Error('Too many prefixes for one request (at most 100).')
  return { prefixes }
}
