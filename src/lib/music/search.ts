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

/**
 * Lower case, accents and punctuation gone, one space between words: "Béyoncé — Halo!" becomes "beyonce halo". An
 * apostrophe joins its word instead of splitting it, so "God's Plan" and "gods plan" are the same words.
 */
export function normalise(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['‘’`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** Another take on a song (just the voice, just the music, sung along to): shown below the song itself unless asked for. */
const VERSION = /\b(vocals? only|acapella|a cappella|instrumental|karaoke|8d|slowed|reverb|sped up|nightcore)\b/

/**
 * A word as it sounds, for the many ways one Hindi or Punjabi word is spelt in Latin letters: "kesariya" and "kesaria",
 * "maahi" and "mahi", "dil" and "dill", "hi" and "he", "vaaste" and "waste". Doubled letters become one, ee is i, oo is u, w
 * is v, ph is f, z is j, an h after a consonant goes (dh, sh, ch, bh), a y between vowels goes, and a final e is i. Used
 * only as a second way to match a word, after its spelling; never shown.
 */
export function soundKey(word: string): string {
  return word
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/ph/g, 'f')
    .replace(/w/g, 'v')
    .replace(/z/g, 'j')
    .replace(/([aeiou])y(?=[aeiou])/g, '$1')
    .replace(/([bcdfgjklmnpqrstv])h/g, '$1')
    .replace(/(.)\1+/g, '$1')
    .replace(/e$/, 'i')
}

const soundOf = (text: string) => text.split(' ').map(soundKey).join(' ')

/** Words that say what kind of upload is wanted, not which song: dropped from a search that has other words. */
const FILLER = new Set(['song', 'songs', 'video', 'videos', 'lyrics', 'lyric', 'lyrical', 'full', 'official', 'audio', 'hd', '4k', '8k', 'mp3', 'new', 'latest', 'hindi', 'music', 'the'])

const hit = (track: Track): Hit => ({ id: track.i, title: track.t, channel: track.a, seconds: track.d, published: track.p })

/** How many single-letter edits (insert, delete, change, swap two neighbours) turn `a` into `b`; `max + 1` when it is more than `max`. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  const rows: number[][] = []
  for (let i = 0; i <= a.length; i++) {
    rows.push(new Array<number>(b.length + 1).fill(0))
    rows[i][0] = i
  }
  for (let j = 0; j <= b.length; j++) rows[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    let best = max + 1
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let d = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, rows[i - 2][j - 2] + 1)
      rows[i][j] = d
      if (d < best) best = d
    }
    if (best > max) return max + 1
  }
  return Math.min(rows[a.length][b.length], max + 1)
}

export function makeIndex(initial: readonly Track[], year = new Date().getFullYear()) {
  const build = (track: Track) => {
    const title = normalise(track.t)
    const channel = normalise(`${track.a} ${track.g}`)
    return {
    track,
    title,
    channel,
    more: normalise(track.x),
    // Padded with spaces, so a whole word is found with includes(` ${word} `).
    titleWords: ` ${title} `,
    channelWords: ` ${channel} `,
    titleSound: ` ${soundOf(title)} `,
    channelSound: ` ${soundOf(channel)} `,
    version: VERSION.test(normalise(track.t)),
    weight: Math.log10(track.v + 10),
    fresh: track.p >= `${year}-01-01` ? 1.5 : track.p >= `${year - 1}-01-01` ? 0.6 : 0,
    }
  }
  const rows = initial.map(build)
  const known = new Set(initial.map((track) => track.i))

  /**
   * Which songs each word of 3 letters or more (in a title, channel or description) is in: `songs[start[n]..start[n+1]]`
   * for the word `list[n]`, in catalogue order. A search then looks only at the songs holding a word that contains its
   * longest word, not at every song; a query word is inside a field exactly when it is inside one of the field's words,
   * so the answer is the same as looking at every song. Built on the first search (and again after `add`).
   */
  let wordIndex: { list: string[]; start: Int32Array; songs: Int32Array } | null = null
  const indexOfWords = () => {
    if (!wordIndex) {
      const ids = new Map<string, number>()
      const list: string[] = []
      const counts: number[] = []
      const seen: number[] = []
      const rowStart = new Int32Array(rows.length + 1)
      for (let r = 0; r < rows.length; r++) {
        rowStart[r] = seen.length
        const row = rows[r]
        for (const word of new Set(`${row.title} ${row.channel} ${row.more}${row.titleSound}${row.channelSound}`.split(' '))) {
          if (word.length < 3) continue
          let id = ids.get(word)
          if (id === undefined) {
            id = list.length
            ids.set(word, id)
            list.push(word)
            counts.push(0)
          }
          counts[id]++
          seen.push(id)
        }
      }
      rowStart[rows.length] = seen.length
      const start = new Int32Array(list.length + 1)
      for (let id = 0; id < list.length; id++) start[id + 1] = start[id] + counts[id]
      const fill = start.slice(0, list.length)
      const songs = new Int32Array(seen.length)
      for (let r = 0; r < rows.length; r++) for (let k = rowStart[r]; k < rowStart[r + 1]; k++) songs[fill[seen[k]]++] = r
      wordIndex = { list, start, songs }
    }
    return wordIndex
  }

  /** The songs that might hold `word` (3 letters or more), as a mark per song. */
  const holding = (word: string): Uint8Array => {
    const { list, start, songs } = indexOfWords()
    const marked = new Uint8Array(rows.length)
    for (let id = 0; id < list.length; id++) {
      if (list[id].length < word.length || !list[id].includes(word)) continue
      for (let k = start[id]; k < start[id + 1]; k++) marked[songs[k]] = 1
    }
    return marked
  }

  let vocabulary: { counts: Map<string, number>; byLength: Map<number, [string, number][]>; sounds: Set<string> } | null = null

  /**
   * Every word in a title or channel name, with how often it occurs: what a misspelt word is compared with. Grouped
   * by length too, so a word is compared only with words close enough in length to be one or two edits away.
   */
  const words = () => {
    if (!vocabulary) {
      const counts = new Map<string, number>()
      for (const row of rows) for (const word of `${row.title} ${row.channel} ${row.more}`.split(' ')) if (word.length >= 3) counts.set(word, (counts.get(word) ?? 0) + 1)
      const byLength = new Map<number, [string, number][]>()
      for (const entry of counts) {
        const group = byLength.get(entry[0].length)
        if (group) group.push(entry)
        else byLength.set(entry[0].length, [entry])
      }
      // Words as they sound too, so a spelling that sounds like a known word ("kesaria" for "kesariya") is not "corrected" into another.
      const sounds = new Set<string>()
      for (const row of rows) for (const word of `${row.titleSound}${row.channelSound}`.split(' ')) if (word) sounds.add(word)
      vocabulary = { counts, byLength, sounds }
    }
    return vocabulary
  }

  /** The query with each unknown word replaced by its closest known word, or null when nothing needed or could be changed. */
  const correct = (query: string): string | null => {
    const typed = normalise(query).split(' ').filter(Boolean)
    if (typed.length === 0 || typed.length > 8) return null
    const vocab = words()
    let changed = false
    const fixed = typed.map((word) => {
      if (word.length < 4 || vocab.counts.has(word) || vocab.sounds.has(soundKey(word))) return word
      const allowed = word.length >= 8 ? 2 : 1
      let best = word
      let bestDistance = allowed + 1
      let bestCount = 0
      let bestFirst = false
      const near: [string, number][] = []
      for (let length = word.length - allowed; length <= word.length + allowed; length++) near.push(...(vocab.byLength.get(length) ?? []))
      for (const [candidate, count] of near) {
        const distance = editDistance(word, candidate, allowed)
        if (distance > allowed) continue
        // Between equally close words, one with the same first letter wins (people rarely mistype the first letter:
        // "hony" is "honey", not "sony"), then the commoner one.
        const first = candidate[0] === word[0]
        if (distance < bestDistance || (distance === bestDistance && (first && !bestFirst || (first === bestFirst && count > bestCount)))) {
          best = candidate
          bestDistance = distance
          bestCount = count
          bestFirst = first
        }
      }
      if (best !== word) changed = true
      return best
    })
    return changed ? fixed.join(' ') : null
  }

  /** `missing`: how many of the words (never the longest) a song may lack, each costing it a little; 0 for every word. */
  const search = (query: string, limit = 12, missing = 0): Hit[] => {
    const typed = normalise(query).split(' ').filter(Boolean)
    if (typed.length === 0 || typed.length > 8 || limit < 1) return []
    // "animal songs" is a search for Animal: words like song, video and lyrics go, unless nothing else is left.
    const kept = typed.filter((word) => !FILLER.has(word))
    const wanted = kept.length > 0 ? kept : typed
    const phrase = wanted.join(' ')
    const phraseSound = soundOf(phrase)
    const wantsVersion = VERSION.test(normalise(query))
    // The longest word first: it is usually the rarest, so most songs are passed over after one look.
    // A search of only one- and two-letter words ("ka") still looks inside words; beside a longer word they must be whole.
    const allShort = wanted.every((word) => word.length < 3)
    const checks = [...wanted].sort((a, b) => b.length - a.length).map((word) => ({ word, sound: soundKey(word), short: word.length < 3 && !allShort }))
    // Only the songs that hold the longest word, as spelt or as it sounds, need a look (a word of one or two letters is in nearly every song).
    let marked: Uint8Array | null = null
    if (checks[0].word.length >= 3) {
      marked = holding(checks[0].word)
      if (checks[0].sound.length >= 3 && checks[0].sound !== checks[0].word) {
        const alike = holding(checks[0].sound)
        for (let r = 0; r < marked.length; r++) marked[r] |= alike[r]
      }
    }
    // The best `limit` so far, best first; a later song with an equal score goes after, as a stable sort would put it.
    const best: { track: Track; score: number }[] = []
    for (let r = 0; r < rows.length; r++) {
      if (marked && !marked[r]) continue
      const row = rows[r]
      let score = 0
      let all = true
      let misses = 0
      for (const { word, sound, short } of checks) {
        // A whole word of the title counts most; part of a longer word, or a word that only sounds the same, a little less.
        // A word of one or two letters ("hi", "o") has to be a whole word, or it would be found in nearly every song.
        if (row.titleWords.includes(` ${word} `)) score += 4
        else if (row.titleSound.includes(` ${sound} `)) score += 3.2
        else if (!short && row.title.includes(word)) score += 2.4
        else if (row.channelWords.includes(` ${word} `)) score += 2.6
        else if (row.channelSound.includes(` ${sound} `)) score += 2.2
        else if (!short && row.channel.includes(word)) score += 1.8
        else if (!short && row.more.includes(word)) score += 0.8
        else if (misses < missing) {
          misses++
          score -= 3
        } else {
          all = false
          break
        }
      }
      if (!all) continue
      // The words in the order they were typed, in the title: what a search for a song by its name looks like.
      if (row.titleWords.includes(` ${phrase} `)) score += 6
      else if (row.titleSound.includes(` ${phraseSound} `)) score += 4.5
      else if (row.title.includes(phrase)) score += 3
      if (row.title.startsWith(phrase) || row.titleSound.startsWith(` ${phraseSound}`)) score += 1.5
      if (row.channel.includes(phrase)) score += 1.5
      score += row.weight * 0.45 + row.fresh - (row.version && !wantsVersion ? 10 : 0)
      if (best.length === limit && score <= best[limit - 1].score) continue
      let at = best.length
      while (at > 0 && best[at - 1].score < score) at--
      best.splice(at, 0, { track: row.track, score })
      if (best.length > limit) best.pop()
    }
    return best.map((entry) => hit(entry.track))
  }

  return {
    /** The best matches for what a student typed: every word has to be found, in the title, the channel or the description. */
    search,

    /** As `search`, but when it finds little, tries the query with its misspelt words put right ("karan ajula" finds Karan Aujla). */
    searchSmart(query: string, limit = 12): { hits: Hit[]; corrected: string | null } {
      const direct = search(query, limit)
      // A word nobody has typed correctly is a misspelling even when its neighbours alone match plenty ("arijt singh").
      const better = correct(query)
      if (better) {
        const again = search(better, limit)
        if (again.length > 0 && (direct.length < 3 || again.length >= Math.min(3, direct.length))) return { hits: again, corrected: better }
      }
      // Few songs hold every word ("kesariya tera": the title is just Kesariya): add the songs that lack one of them, after.
      if (direct.length < 5 && normalise(query).split(' ').filter(Boolean).length >= 2) {
        const seen = new Set(direct.map((h) => h.id))
        const near = search(query, limit, 1).filter((h) => !seen.has(h.id))
        return { hits: [...direct, ...near].slice(0, limit), corrected: null }
      }
      return { hits: direct, corrected: null }
    },

    /** What is popular this year: the most viewed songs published since 1 January. */
    popular(limit = 10): Hit[] {
      return rows
        .filter((row) => row.fresh >= 1.5 && row.track.g !== 'Lo-fi')
        .sort((a, b) => b.track.v - a.track.v)
        .slice(0, limit)
        .map((row) => hit(row.track))
    },

    /** Whether a song (by YouTube id) is in the index already. */
    has: (id: string) => known.has(id),

    /** Teaches the index songs found later (from a live search); ones it already has are ignored. */
    add(found: readonly Track[]): number {
      let added = 0
      for (const track of found) {
        if (known.has(track.i)) continue
        known.add(track.i)
        rows.push(build(track))
        added++
      }
      if (added) {
        vocabulary = null
        wordIndex = null
      }
      return added
    },
  }
}
