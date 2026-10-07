/**
 * Searching the song catalogue (src/lib/music/catalogue.json, built by scripts/music/build-catalogue.mts).
 *
 * It runs in memory on our own server: no YouTube request and no database request, so a search costs a fraction of
 * a millisecond and uses none of YouTube's daily quota. The catalogue is read once per server process.
 */

export interface Track {
  /** YouTube video id. */
  i: string
  /** Title. */
  t: string
  /** The channel it is on. */
  a: string
  /** The artist or label it was found under. */
  g: string
  /** Published, yyyy-mm-dd. */
  p: string
  /** Seconds. */
  d: number
  /** Views. */
  v: number
  /** First words of its description. */
  x: string
}

export interface Hit {
  id: string
  title: string
  channel: string
  seconds: number
  published: string
}

/** Lower case, accents and punctuation gone, one space between words: "Béyoncé — Halo!" becomes "beyonce halo". */
export function normalise(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

const hit = (track: Track): Hit => ({ id: track.i, title: track.t, channel: track.a, seconds: track.d, published: track.p })

export function makeIndex(tracks: readonly Track[], year = new Date().getFullYear()) {
  const rows = tracks.map((track) => ({
    track,
    title: normalise(track.t),
    channel: normalise(`${track.a} ${track.g}`),
    more: normalise(track.x),
    weight: Math.log10(track.v + 10),
    fresh: track.p >= `${year}-01-01` ? 1.5 : track.p >= `${year - 1}-01-01` ? 0.6 : 0,
  }))

  return {
    /** The best matches for what a student typed: every word has to be found, in the title, the channel or the description. */
    search(query: string, limit = 12): Hit[] {
      const words = normalise(query).split(' ').filter(Boolean)
      if (words.length === 0 || words.length > 8) return []
      const phrase = words.join(' ')
      const scored: { track: Track; score: number }[] = []
      for (const row of rows) {
        let score = 0
        let all = true
        for (const word of words) {
          if (row.title.includes(word)) score += 3
          else if (row.channel.includes(word)) score += 2.2
          else if (row.more.includes(word)) score += 0.8
          else {
            all = false
            break
          }
        }
        if (!all) continue
        if (row.title.includes(phrase)) score += 2
        if (row.channel.includes(phrase)) score += 1.5
        scored.push({ track: row.track, score: score + row.weight * 0.45 + row.fresh })
      }
      return scored
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)
        .map((entry) => hit(entry.track))
    },

    /** What is popular this year: the most viewed songs published since 1 January. */
    popular(limit = 10): Hit[] {
      return rows
        .filter((row) => row.fresh >= 1.5 && row.track.g !== 'Lo-fi')
        .sort((a, b) => b.track.v - a.track.v)
        .slice(0, limit)
        .map((row) => hit(row.track))
    },
  }
}
