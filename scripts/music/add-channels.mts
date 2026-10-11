/**
 * Adds singers' and bands' own YouTube channels to scripts/music/channels.json, found by handle (1 quota point a try;
 * YouTube's 100-point search only for a group marked `search`). A channel is accepted when its name matches and it has
 * a real audience (200,000 or more subscribers).
 *
 *   npx tsx scripts/music/add-channels.mts
 *
 * Then fetch their songs with: npx tsx scripts/music/build-catalogue.mts --only=<tag>,<tag>
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const env = Object.fromEntries(
  readFileSync(fileURLToPath(new URL('../../.env.local', import.meta.url)), 'utf8')
    .split('\n')
    .filter((line) => /^[A-Z_]+=/.test(line))
    .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1).trim()]),
)
const KEY = env.YOUTUBE_API_KEY
if (!KEY) throw new Error('YOUTUBE_API_KEY is not in .env.local')

// [name, extra handles to try]; pages of 50 uploads to read for each group (0: only the channel's 200 most-watched
// uploads, for channels that post much besides songs). Names already in channels.json are skipped without a lookup,
// so a list can keep growing. `search: true` lets a group fall back to YouTube's search (100 points a name) when no
// handle matches; use it only for names that matter.
const GROUPS: { pages: number; search?: boolean; names: (string | [string, ...string[]])[] }[] = [
  {
    // The big names no handle matched on the first try.
    pages: 4,
    search: true,
    names: ['Arijit Singh', 'Pritam', ['Coke Studio Pakistan', 'cokestudio', 'CokeStudioPk'], 'Kaka', 'Ritviz', 'Bad Bunny', 'Coke Studio Bharat'],
  },
  {
    pages: 3,
    names: [
      'Sachet Tandon', 'Parampara Tandon', 'Harnoor', 'Parmish Verma', 'Tegi Pannu', 'Himmat Sandhu', 'Arjan Dhillon', 'Garry Sandhu',
      'Jass Manak', 'Gurnazar', 'Amrit Maan', 'Nirvair Pannu', 'Cheema Y', 'Gur Sidhu', 'Sukha', 'Prem Dhillon', 'Jassa Dhillon', 'Afsana Khan',
      'Baani Sandhu', 'Maanu', 'Afusic', 'Kushagra', ['Sanam', 'SanamBand', 'SanamPuri'], 'Faheem Abdullah', 'Kaifi Khalil', 'Abdul Hannan',
      'Talha Anjum', 'Talhah Yunus', 'Young Stunners', 'Bayaan', 'Sajjad Ali', 'Rahat Fateh Ali Khan', 'Nusrat Fateh Ali Khan', 'Shae Gill',
      'Zack Knight', 'Bilal Saeed', 'Asim Azhar', 'Aima Baig', 'Momina Mustehsan', ['KR$NA', 'KRSNAOfficial', 'KRSNA', 'krsnamusic'], 'Paradox',
      'Prabh Deep', 'Naezy', 'Vilen', 'Rap Demon', 'Encore ABJ', 'Bella', 'Masoom Sharma', 'Khesari Lal Yadav', 'Pawan Singh', 'Kailash Kher',
      'Shankar Mahadevan', 'Salim Sulaiman', 'Amaal Mallik', 'Mithoon', 'Javed Ali', 'Kumar Sanu', 'Udit Narayan', 'Alka Yagnik',
      'Anirudh Ravichander', 'Thaman S', 'Sai Abhyankkar', 'Harris Jayaraj', 'G V Prakash', 'Hiphop Tamizha', 'Santhosh Narayanan',
      ['Ilaiyaraaja', 'ilaiyaraajaofficial'], 'Sanju Rathod', 'Ajay-Atul', 'Sez on the Beat', 'Panther', 'Kaam Bhaari', 'Sajjan Adeeb',
    ],
  },
  {
    // Indian labels and film channels.
    pages: 5,
    names: [
      ['T-Series Telugu', 'TSeriesTelugu'], ['T-Series Tamil', 'TSeriesTamil'], ['T-Series Apna Punjab', 'TSeriesApnaPunjab'], 'Saregama Tamil',
      'Saregama Telugu', 'Saregama Malayalam', 'Saregama Bengali', 'Eros Now Music', 'Times Music', 'Desi Music Factory', 'White Hill Music',
      ['Geet MP3', 'GeetMP3'], 'Humble Music', 'Rehaan Records', ['VYRL Originals', 'VYRLOriginals', 'VYRL'], 'Junglee Music', 'Mango Music',
      'SVF Music', 'Sony Music Punjabi', 'Sony Music Tamil', 'Sony Music Telugu', 'Zee Music South', 'Saregama Bhojpuri', 'Sonotek',
    ],
  },
  {
    // Channels that post much besides songs: only their most-watched uploads, which are mostly songs.
    pages: 0,
    names: ['Sun TV', 'Wunderbar Films', 'Venus', 'Ultra Bollywood', 'Goldmines Gaane Sune Ansune', 'Wave Music', 'Zee Music Classic'],
  },
  {
    pages: 2,
    names: [
      'Luis Fonsi', ['PSY', 'officialpsy'], 'Alec Benjamin', 'Daddy Yankee', 'Maluma', 'Karol G', 'Peso Pluma', 'Rauw Alejandro', 'Feid', 'Sia',
      'Beyonce', 'Michael Jackson', ['Queen', 'QueenOfficial'], 'Nirvana', 'Bon Jovi', 'Guns N Roses', 'Metallica', 'ABBA', 'The Beatles',
      'Pitbull', 'Black Eyed Peas', 'Lil Nas X', 'Juice WRLD', 'XXXTENTACION', 'The Kid LAROI', 'Glass Animals', 'Hozier', 'Tones and I',
      'Lukas Graham', 'Passenger', 'James Arthur', 'Ellie Goulding', 'Clean Bandit', 'Major Lazer', 'DJ Snake', 'Zedd', 'Ava Max', 'Bebe Rexha',
      'Jason Derulo', 'Nicki Minaj', 'Cardi B', 'Megan Thee Stallion', 'Doechii', ['ROSE', 'roses_are_rosie', 'rose'], 'NewJeans', 'TWICE',
      'aespa', 'Metro Boomin', 'Lil Baby', 'Tyler The Creator', 'Frank Ocean', 'Mac Miller', 'J Cole', 'Childish Gambino', 'Steve Lacy',
      'Jack Harlow', 'Lizzo', 'Mitski', 'Laufey', 'Conan Gray', 'Djo', 'Noah Kahan', 'Zach Bryan', 'Morgan Wallen', 'Shaboozey', 'Alex Warren',
      'sombr', 'Tyla', 'KATSEYE', 'PinkPantheress', 'Myles Smith', 'Rema', 'Burna Boy', 'Wizkid', 'CKay', 'Rauf Faik', 'Green Day',
      'Red Hot Chili Peppers', 'Gorillaz', 'The Neighbourhood', 'Cigarettes After Sex', 'Joji', 'Keshi', 'NIKI', 'beabadoobee', 'The 1975',
      'Fall Out Boy', 'Panic At The Disco', 'Paramore', 'My Chemical Romance', 'Evanescence', 'Avril Lavigne', 'Britney Spears',
      'Backstreet Boys', 'Westlife', 'Enrique Iglesias', 'Jennifer Lopez', 'Christina Aguilera', 'P!nk', 'Kesha', 'Demi Lovato',
      'Jonas Brothers', 'Meghan Trainor', 'Sean Paul', 'Akon', 'Usher', 'Chris Brown', 'Ne-Yo', 'Snoop Dogg', '50 Cent', 'Wiz Khalifa',
      'Lil Wayne', 'Kanye West',
    ],
  },
]

interface Channel { id: string; snippet: { title: string }; statistics: { subscriberCount?: string; videoCount?: string } }

let points = 0
async function api<T>(path: string, params: Record<string, string>): Promise<T> {
  const res = await fetch(`https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams({ ...params, key: KEY })}`)
  points += path === 'search' ? 100 : 1
  if (!res.ok) throw new Error(`${path}: ${res.status} ${(await res.text()).slice(0, 160)}`)
  return (await res.json()) as T
}
async function channelByHandle(handle: string): Promise<Channel | undefined> {
  return (await api<{ items?: Channel[] }>('channels', { part: 'snippet,statistics', forHandle: `@${handle}` })).items?.[0]
}
/** YouTube's search for a channel by name (100 points), then the top three results' details (1 point). */
async function channelsBySearch(name: string): Promise<Channel[]> {
  const found = await api<{ items?: { id: { channelId: string } }[] }>('search', { part: 'snippet', type: 'channel', q: name, maxResults: '3' })
  const ids = (found.items ?? []).map((item) => item.id.channelId)
  return ids.length ? ((await api<{ items?: Channel[] }>('channels', { part: 'snippet,statistics', id: ids.join(',') })).items ?? []) : []
}
const norm = (text: string) => text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

const file = fileURLToPath(new URL('./channels.json', import.meta.url))
const channels = JSON.parse(readFileSync(file, 'utf8')) as { tag: string; channel: string; pages: number }[]
const have = new Set(channels.map((entry) => entry.channel))
const added: string[] = []
const missing: string[] = []

const tags = new Set(channels.map((entry) => entry.tag))
const accepted = (name: string, channel: Channel | undefined): channel is Channel => {
  if (!channel) return false
  const a = norm(name)
  const b = norm(channel.snippet.title)
  return Number(channel.statistics.subscriberCount ?? 0) >= 200_000 && Number(channel.statistics.videoCount ?? 0) > 3 && b.length > 0 && (b.includes(a) || a.includes(b))
}

for (const group of GROUPS) {
  for (const entry of group.names) {
    const [name, ...extra] = Array.isArray(entry) ? entry : [entry]
    if (tags.has(name)) continue
    const base = name.replace(/[^A-Za-z0-9]/g, '')
    let hit: Channel | undefined
    for (const handle of [...new Set([...extra, base, `${base}Official`, `${base}Music`, `${base}VEVO`])]) {
      const channel = await channelByHandle(handle)
      if (accepted(name, channel)) {
        hit = channel
        break
      }
    }
    if (!hit && group.search) hit = (await channelsBySearch(name)).find((channel) => accepted(name, channel))
    if (!hit) {
      missing.push(name)
      continue
    }
    if (have.has(hit.id)) {
      console.log(name.padEnd(22), 'already in the list')
      continue
    }
    have.add(hit.id)
    tags.add(name)
    channels.push({ tag: name, channel: hit.id, pages: group.pages })
    added.push(name)
    console.log(name.padEnd(22), '->', hit.snippet.title.slice(0, 28).padEnd(28), Math.round(Number(hit.statistics.subscriberCount) / 1000) + 'k subs')
  }
}
writeFileSync(file, JSON.stringify(channels, null, 1) + '\n')
console.log(`\nadded ${added.length}; no match: ${missing.join(', ')}`)
console.log('quota spent:', points, 'points')
