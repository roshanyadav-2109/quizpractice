/** Shortest-path helpers for the "one free road" help: what its pictures show, computed here, never typed in. */
export type Edge = readonly [number, number, number]

const INF = Number.POSITIVE_INFINITY

/** Cheapest trip from 0 to the last city; `free` is the index of the road made free, if any. */
export function cheapestTrip(n: number, edges: readonly Edge[], free: number | null): { cost: number; path: number[] } {
  const adj: [number, number, number][][] = Array.from({ length: n }, () => [])
  edges.forEach(([u, v, w], i) => {
    const x = i === free ? 0 : w
    adj[u].push([v, x, i])
    adj[v].push([u, x, i])
  })
  const d = Array<number>(n).fill(INF)
  const done = Array<boolean>(n).fill(false)
  const prev: Record<number, [number, number]> = {}
  d[0] = 0
  for (;;) {
    let u = -1
    for (let i = 0; i < n; i++) if (!done[i] && d[i] < INF && (u < 0 || d[i] < d[u])) u = i
    if (u < 0) break
    done[u] = true
    for (const [v, w, i] of adj[u]) if (d[u] + w < d[v]) { d[v] = d[u] + w; prev[v] = [u, i] }
  }
  const path: number[] = []
  let v = n - 1
  while (prev[v]) { path.push(prev[v][1]); v = prev[v][0] }
  return { cost: d[n - 1], path }
}

export type SearchStep = {
  node: number
  /** 0 = coupon still unused, 1 = coupon spent. */
  world: 0 | 1
  cost: number
  moves: { kind: 'drive' | 'slide'; edge: number; to: number; world: 0 | 1; value: number }[]
  best: (number | null)[][]
  waiting: { cost: number; node: number; world: 0 | 1 }[]
}

/** The search with two numbers per city, recorded one finished city at a time. */
export function traceTwoWorlds(n: number, edges: readonly Edge[]): SearchStep[] {
  const adj: [number, number, number][][] = Array.from({ length: n }, () => [])
  edges.forEach(([u, v, w], i) => { adj[u].push([v, w, i]); adj[v].push([u, w, i]) })
  const best = Array.from({ length: n }, () => [INF, INF])
  best[0][0] = 0
  const queue: [number, number, 0 | 1][] = [[0, 0, 0]]
  const steps: SearchStep[] = []
  while (queue.length) {
    queue.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2])
    const [d, u, w0] = queue.shift()!
    if (d > best[u][w0]) continue
    const moves: SearchStep['moves'] = []
    for (const [v, w, i] of adj[u]) {
      if (d + w < best[v][w0]) { best[v][w0] = d + w; queue.push([d + w, v, w0]); moves.push({ kind: 'drive', edge: i, to: v, world: w0, value: d + w }) }
      if (w0 === 0 && d < best[v][1]) { best[v][1] = d; queue.push([d, v, 1]); moves.push({ kind: 'slide', edge: i, to: v, world: 1, value: d }) }
    }
    const waiting = queue.filter(([c, a, b]) => c === best[a][b]).map(([cost, node, world]) => ({ cost, node, world }))
    steps.push({ node: u, world: w0, cost: d, moves, best: best.map((r) => r.map((x) => (x === INF ? null : x))), waiting })
  }
  return steps
}
