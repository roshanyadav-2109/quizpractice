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
 * apostrophe joins its word instead of splitting it, so "God's Plan" and "gods plan" are the same words; and "Lo-fi",
 * "lo fi" and "lofi" are one word.
 */
export function normalise(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['‘’`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\blo fi\b/g, 'lofi')
    .trim()
}

/** Another take on a song (just the voice, just the music, sung along to): shown below the song itself unless asked for. */
const VERSION = /\b(vocals? only|acapella|a cappella|instrumental|karaoke|8d|slowed|reverb|sped up|nightcore)\b/

/**
 * Someone else's take on a song, or the song done again (a lo-fi flip, a remix, a mashup, a cover, a live or unplugged
 * take): below the original unless the search asks for it. Words that are also song titles ("Live Your Life") cost
 * nothing when the search has them.
 */
const ALTERNATE = /\b(lofi|remix|remixed|mashup|smashup|cover|unplugged|reprise|recreated|rendition|revisited|mix|flip|bass boosted|acoustic|(?:female|male|sad|retro|rock) version|live)\b/

/**
 * A re-upload of the same recording in another form ("8K Video Song"): just below the original. "4K" is not one: the
 * labels put it on the first upload too ("Kesariya - Brahmāstra | ... | 4K").
 */
const FORMAT = /\b8k\b/

/** Words that say what kind of upload a title is, not which song: taken out when telling copies of one song apart. */
const UPLOAD_WORDS = /\b(official|video|audio|lyrical|lyrics?|full|song|songs|hd|8k|4k|music|from|movie|film|version|visualiser|visualizer|teaser)\b/g

/** A mix station plays from this many songs, this many of them from this year and last year (see `mix`). */
const MIX_POOL = 300
const MIX_NEW = 100

/** A part of a title's name that this many of a station's titles carry is a singer's or a film's, not a song's. */
const SINGER_TITLES = 6

/** An upload of many songs in one ("Audio Jukebox", "Nonstop", "Back to Back"): not one song for a station. */
const JUKEBOX = /\b(jukebox|nonstop|non stop|back to back|top \d+|all songs)\b/

/** At most this many matching titles carry a song's name; a name on more is a singer's or a film's. */
const SONG_UPLOADS = 40

/** Two uploads of one recording run for the same length, give or take this many seconds. */
const SAME_LENGTH = 6

/** A name without the words about the upload: "channa mereya full video" is "channa mereya". */
const bare = (name: string) => name.replace(UPLOAD_WORDS, ' ').replace(/\s+/g, ' ').trim()

/**
 * The names a title gives its song, as typed: "Artist - Tell Me (Official Video) | Film" gives "artist", "tell me" and
 * "artist tell me"; "Kesariya (From "Brahmastra")" gives "kesariya"; "Karan Aujla | Ikky - HIM." gives "him" too, and
 * "Coke Studio | Season 14 | Pasoori | ..." "pasoori"; "Wiz Khalifa - See You Again ft. Charlie Puth" "see you again". Bracketed parts are the upload's details. The film, the cast and
 * the singers between the "|" are names too, but every title of that film or singer carries them alike.
 */
export function titleNames(raw: string): string[] {
  const names = new Set<string>()
  for (const first of raw.split(/[|｜]/))
  for (const part of [first.replace(/[([{][^)\]}]*[)\]}]/g, ' '), first.split(/[([{]/)[0]]) {
    const whole = normalise(part)
    if (whole) names.add(whole)
    for (const piece of part.split(/\s[-–—]\s|:/)) {
      const name = normalise(piece)
      if (name) names.add(name)
      // Without who it features: "See You Again ft. Charlie Puth" is "see you again".
      const alone = name.split(/ (?:ft|feat|featuring) /)[0]
      if (alone) names.add(alone)
    }
  }
  // A song named in quotes: '"Tum Hi Ho" Aashiqui 2 Full Song' is "tum hi ho".
  for (const quoted of raw.matchAll(/["“”]([^"“”]{2,})["“”]/g)) {
    const name = normalise(quoted[1])
    if (name) names.add(name)
  }
  return [...names]
}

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

/**
 * Whether a result has every word of the search (but the filler words) whole in its title or channel, as spelt or as it
 * sounds: "ku lo sa" is in "Oxlade - KU LO SA", not in "Alaakaa Loova", which a search of short words also finds. Few
 * such results means the catalogue does not have the song (see the search route).
 */
export function hasEveryWord(query: string, found: Hit): boolean {
  const typed = normalise(query).split(' ').filter(Boolean)
  const kept = typed.filter((word) => !FILLER.has(word))
  const words = kept.length > 0 ? kept : typed
  const text = normalise(`${found.title} ${found.channel}`)
  const spelt = ` ${text} `
  const sound = ` ${soundOf(text)} `
  return words.every((word) => spelt.includes(` ${word} `) || sound.includes(` ${soundKey(word)} `))
}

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
    alternate: ALTERNATE.test(normalise(track.t)),
    format: FORMAT.test(normalise(track.t)),
    names: [...new Set(titleNames(track.t).flatMap((name) => [name, bare(name)]).filter(Boolean))],
    weight: Math.log10(track.v + 10),
    fresh: track.p >= `${year}-01-01` ? 1.5 : track.p >= `${year - 1}-01-01` ? 0.6 : 0,
    }
  }
  const rows = initial.map(build)
  const known = new Set(initial.map((track) => track.i))
  // The singers and labels with a channel of their own ("Karan Aujla", "Arijit Singh - Topic", "APDHILLON"), written
  // without spaces: a title's name that is one of these says who sings the song, not which song it is.
  const channelOf = (track: Track) => normalise(track.a).replace(/ topic$/, '').replace(/ /g, '')
  const channels = new Set(initial.map(channelOf))
  const isChannel = (name: string) => channels.has(name.replace(/ /g, ''))
  /** The parts of a title's name, without brackets or upload words: "Kesariya - Brahmāstra | ..." is kesariya, brahmastra. */
  const piecesOf = (title: string) =>
    title
      .split(/[|｜]/)[0]
      .replace(/[([{][^)\]}]*[)\]}]/g, ' ')
      .split(/\s[-–—]\s|:/)
      .map((piece) => bare(normalise(piece)))
      .filter(Boolean)
  /** A mix's songs before shuffling, worked out once per station (and again after `add`). */
  let pools = new WeakMap<ReadonlySet<string>, Track[]>()
  /**
   * The songs a mix plays from (see `mix`), from its channels (by tag, or by the channel a "Popular" song is on): the
   * most-played first. Which song an upload is comes from its name, the
   * first part of it that is not a singer's or a film's ("Kesariya - Brahmāstra" and "Kesariya (From "Brahmastra")" are
   * both kesariya; "Arijit Singh: Pachtaoge" is pachtaoge): a part that is a channel's name, or that many titles carry,
   * is a singer's or a film's.
   */
  const poolOf = (tags: ReadonlySet<string>, not: RegExp): Track[] => {
    const fit = rows
      .filter(
        (row) =>
          (tags.has(row.track.g) || tags.has(row.track.a)) &&
          !row.version &&
          !row.alternate &&
          !row.format &&
          row.track.d >= 120 &&
          row.track.d <= 420 &&
          !JUKEBOX.test(row.title) &&
          !not.test(row.track.t),
      )
      .sort((a, b) => b.track.v - a.track.v)
      .map((row) => ({ row, pieces: piecesOf(row.track.t) }))
    const carried = new Map<string, number>()
    for (const { pieces } of fit) for (const piece of new Set(pieces)) carried.set(piece, (carried.get(piece) ?? 0) + 1)
    const songOf = (pieces: string[]) =>
      pieces.find((piece) => !isChannel(piece) && (carried.get(piece) ?? 0) < SINGER_TITLES) ?? pieces.join(' ')
    const pool: Track[] = []
    const songs = new Set<string>()
    const take = (from: typeof fit, upTo: number) => {
      for (const { row, pieces } of from) {
        if (pool.length >= upTo) break
        const song = songOf(pieces)
        if (songs.has(song)) continue
        songs.add(song)
        pool.push(row.track)
      }
    }
    take(
      fit.filter(({ row }) => row.fresh > 0),
      MIX_NEW,
    )
    take(fit, MIX_POOL)
    return pool
  }


  /**
   * Which songs each word of 3 letters or more (in a title, channel or description) is in: `songs[start[n]..start[n+1]]`
   * for the word `list[n]`, in catalogue order. A search then looks only at the songs holding a word that contains its
   * longest word, not at every song; a query word is inside a field exactly when it is inside one of the field's words,
   * so the answer is the same as looking at every song. Built on the first search (and again after `add`).
   */
  let wordIndex: { list: string[]; start: Int32Array; songs: Int32Array; ids: Map<string, number> } | null = null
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
      wordIndex = { list, start, songs, ids }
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

  /** Each song name a title gives (see titleNames), and the songs that carry it. */
  let namesIndex: Map<string, number[]> | null = null
  /** Every song's title and channel written without spaces, as spelt and as it sounds: "tumhiho" is in "tum hi ho". */
  let joined: { title: string; sound: string }[] | null = null
  const joinedRows = () => {
    joined ??= rows.map((row) => {
      const title = `${row.title}${row.channel}`.replace(/ /g, '')
      return { title, sound: soundKey(title) }
    })
    return joined
  }

  /**
   * The forgiving search, for when the strict one finds little: each word may be misspelt (one letter wrong in a short word,
   * two in a long one; or spelt as it sounds), the last may be half typed, a few words may be missing or not in the title at
   * all ("kesariya tera ishq" for "Kesariya"), and the words may be run together or split ("tumhiho", "kesa riya"). The songs
   * that match most of the words come first, then the most played.
   */
  const forgiving = (query: string, limit: number): Hit[] => {
    const typed = normalise(query).split(' ').filter(Boolean)
    if (typed.length === 0 || typed.length > 8) return []
    const kept = typed.filter((word) => !FILLER.has(word))
    const wanted = kept.length > 0 ? kept : typed
    const { list, start, songs, ids } = indexOfWords()
    const vocab = words()
    const score = new Float32Array(rows.length)
    const matched = new Uint8Array(rows.length)
    const lengthOf = (word: string) => (word.length >= 7 ? 2 : word.length >= 3 ? 1 : 0)
    wanted.forEach((word, at) => {
      const allowed = lengthOf(word)
      const close = new Map<string, number>()
      close.set(word, 0)
      if (allowed > 0) {
        for (let length = word.length - allowed; length <= word.length + allowed; length++)
          for (const [candidate] of vocab.byLength.get(length) ?? []) {
            const distance = editDistance(word, candidate, allowed)
            if (distance <= allowed) close.set(candidate, Math.min(close.get(candidate) ?? 9, distance))
          }
      }
      const sound = soundKey(word)
      if (sound.length >= 3 && ids.has(sound)) close.set(sound, Math.min(close.get(sound) ?? 9, 0.5))
      // The last word may be half typed: "kesar" for "kesariya".
      const last = at === wanted.length - 1 && word.length >= 3
      if (last) for (let id = 0; id < list.length; id++) if (list[id].length > word.length && list[id].startsWith(word) && !close.has(list[id])) close.set(list[id], 0.7)
      const seen = new Uint8Array(rows.length)
      const weight = Math.min(word.length, 8)
      for (const [candidate, distance] of close) {
        const id = ids.get(candidate)
        if (id === undefined) continue
        for (let k = start[id]; k < start[id + 1]; k++) {
          const r = songs[k]
          if (seen[r]) continue
          seen[r] = 1
          matched[r]++
          score[r] += weight - distance * 2
        }
      }
    })
    // Words run together or split apart: the whole search, without spaces, inside the title without spaces.
    const together = wanted.join('')
    const togetherSound = soundKey(together)
    if (together.length >= 5) {
      const all = joinedRows()
      for (let r = 0; r < rows.length; r++) {
        if (all[r].title.includes(together) || (togetherSound.length >= 5 && all[r].sound.includes(togetherSound))) {
          score[r] += 6 + together.length
          matched[r] = Math.max(matched[r], wanted.length)
        }
      }
    }
    // A song's name inside the search with other words around it ("kesariya tera ishq bulaya", the song's lyric): any run of the
    // typed words that is a song's name (not a singer's or a film's channel) counts as the whole search.
    namesIndex ??= (() => {
      const map = new Map<string, number[]>()
      rows.forEach((row, r) => {
        for (const name of row.names) {
          if (name.length < 4 || isChannel(name)) continue
          const list = map.get(name)
          if (list) list.push(r)
          else map.set(name, [r])
        }
      })
      return map
    })()
    for (let from = 0; from < wanted.length; from++)
      for (let to = wanted.length; to > from; to--) {
        const run = wanted.slice(from, to).join(' ')
        if (run.length < 4) continue
        for (const r of namesIndex.get(run) ?? []) {
          score[r] += 8 + run.length
          matched[r] = Math.max(matched[r], wanted.length)
        }
      }
    // Most of the words have to be there: all of one or two, two of three, three of four or five.
    const needed = wanted.length <= 2 ? wanted.length : Math.ceil(wanted.length * 0.6)
    const wantsVersion = VERSION.test(normalise(query))
    const wantsAlternate = ALTERNATE.test(normalise(query))
    const found: { r: number; value: number }[] = []
    for (let r = 0; r < rows.length; r++) {
      if (matched[r] < needed) continue
      const row = rows[r]
      const value =
        score[r] +
        matched[r] * 3 +
        row.weight * 1.4 -
        (row.version && !wantsVersion ? 10 : 0) -
        (row.alternate && !wantsAlternate ? 6 : 0)
      found.push({ r, value })
    }
    found.sort((a, b) => b.value - a.value)
    return found.slice(0, limit).map(({ r }) => hit(rows[r].track))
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
    const wantsAlternate = ALTERNATE.test(normalise(query))
    const wantsFormat = FORMAT.test(normalise(query))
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
    // The best so far, best first; a later song with an equal score goes after, as a stable sort would put it. Three times
    // `limit` are kept, so that once the copies of one song are folded together (below) there are still `limit` left.
    const room = limit * 3
    const best: { track: Track; score: number; name: string | undefined; kind: string }[] = []
    // How many matching titles carry each name: a song has a few uploads (its video, audio, lyrics, covers), a singer
    // ("arijit singh") or a film ("brahmastra") dozens.
    const carrying = new Map<string, number>()
    // A search for a singer ("karan aujla") lists their songs by how much they are played, not by how their titles start
    // or how new they are.
    const singer = isChannel(phrase)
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
      if (!singer && (row.title.startsWith(phrase) || row.titleSound.startsWith(` ${phraseSound}`))) score += 1.5
      if (row.channel.includes(phrase)) score += 1.5
      // The song is called exactly what was typed ("tell me" is Karan Aujla's "Tell Me", not "Tell Me Honestly"), or the
      // search is its name and its singer ("tell me karan aujla"). A name that is a singer's ("Karan Aujla - ...") says
      // who sings it, not which song it is: a search for a singer lists their songs by how much they are played.
      const named = !singer && row.names.includes(phrase)
      const songName = named
        ? phrase
        : row.names.filter((name) => name.length >= 2 && ` ${phrase} `.includes(` ${name} `) && !isChannel(name)).sort((a, b) => b.length - a.length)[0]
      if (named) score += 7
      else if (songName) score += 4
      if (songName) carrying.set(songName, (carrying.get(songName) ?? 0) + 1)
      // How many people have played it counts for a lot between uploads that match equally well: the real song, with
      // hundreds of millions of plays, above a re-upload or a cover with a few thousand.
      score += row.weight * 1.1 + (singer ? 0 : row.fresh)
      score -= (row.version && !wantsVersion ? 10 : 0) + (row.alternate && !wantsAlternate ? 6 : 0) + (row.format && !wantsFormat ? 3 : 0)
      if (best.length === room && score <= best[room - 1].score) continue
      let at = best.length
      while (at > 0 && best[at - 1].score < score) at--
      best.splice(at, 0, { track: row.track, score, name: songName, kind: `${row.version ? 'v' : ''}${row.alternate ? 'a' : ''}` })
      if (best.length > room) best.pop()
    }
    // One song, one result: its 8K video, full audio, lyric video and the singer's auto-generated "Topic" upload are
    // copies of the same recording, so one of them is shown, in the best one's place: the one most people have played,
    // which is the real release. Copies carry the song's name that was typed (a song's, not a singer's or a film's) and
    // run for the same length, give or take a few seconds; and are the same kind of take, so a lo-fi flip is not folded
    // into the original. Titles that do not carry the typed name are never folded: hiding a song is worse than showing
    // it twice.
    const keyOf = (entry: (typeof best)[number]) =>
      entry.name && (carrying.get(entry.name) ?? 0) <= SONG_UPLOADS ? `${bare(entry.name)}|${entry.kind}` : entry.track.i
    const shown: (typeof best[number] & { key: string })[] = []
    for (const entry of best) {
      const key = keyOf(entry)
      const at = shown.findIndex((kept) => kept.key === key && Math.abs(kept.track.d - entry.track.d) <= SAME_LENGTH)
      if (at < 0) shown.push({ ...entry, key })
      else if (entry.track.v > shown[at].track.v) shown[at] = { ...shown[at], track: entry.track }
    }
    return shown.slice(0, limit).map((entry) => hit(entry.track))
  }

  return {
    /** The best matches for what a student typed: every word has to be found, in the title, the channel or the description. */
    search,

    /** As `search`, but when it finds little, tries the query with its misspelt words put right ("karan ajula" finds Karan Aujla). */
    searchSmart(query: string, limit = 12): { hits: Hit[]; corrected: string | null } {
      const strict = this.searchStrict(query, limit)
      if (strict.hits.length >= 5) return strict
      // Little found: the forgiving search fills the list, after what was found exactly.
      const seen = new Set(strict.hits.map((h) => h.id))
      const more = forgiving(query, limit).filter((h) => !seen.has(h.id))
      return { hits: [...strict.hits, ...more].slice(0, limit), corrected: strict.corrected }
    },

    /** The exact search with its spelling fix and its one-word-missing step, without the forgiving one. */
    searchStrict(query: string, limit = 12): { hits: Hit[]; corrected: string | null } {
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

    /**
     * A station's songs (src/lib/music/mixes.ts), in a new random order each time: from the channels tagged `tags`, the
     * MIX_POOL most-played songs, with the most-played of this year and last year among them, so it is not all old hits.
     * One upload of each song (not its lyric video beside its video); no lo-fi flips, covers, remixes, 8K re-uploads,
     * jukeboxes or very short or long uploads; and none whose title `not` finds.
     */
    mix(tags: ReadonlySet<string>, not: RegExp, count: number, random = Math.random): Hit[] {
      let kept = pools.get(tags)
      if (!kept) pools.set(tags, (kept = poolOf(tags, not)))
      const pool = [...kept]
      // Shuffled (Fisher-Yates), then the first `count`.
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1))
        ;[pool[i], pool[j]] = [pool[j], pool[i]]
      }
      return pool.slice(0, count).map(hit)
    },

    /** Whether a song (by YouTube id) is in the index already. */
    has: (id: string) => known.has(id),

    /** Teaches the index songs found later (from a live search); ones it already has are ignored. */
    add(found: readonly Track[]): number {
      let added = 0
      for (const track of found) {
        if (known.has(track.i)) continue
        known.add(track.i)
        channels.add(channelOf(track))
        rows.push(build(track))
        added++
      }
      if (added) {
        vocabulary = null
        wordIndex = null
        joined = null
        namesIndex = null
        pools = new WeakMap()
      }
      return added
    },
  }
}
