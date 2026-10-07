/**
 * Adds singers' and bands' own YouTube channels to scripts/music/channels.json, found by handle only (1 quota point a try,
 * never YouTube's 100-point search). A channel is accepted when its name matches and it has a real audience.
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

// [name, extra handles to try]; pages of 50 uploads to read for each group.
const GROUPS: { pages: number; names: (string | [string, ...string[]])[] }[] = [
  {
    pages: 3,
    names: [
      'Arijit Singh', 'Pritam', 'Shashwat Sachdev', 'KK', 'Ritviz', 'Dhruv', 'Mitraz', 'Kaka', 'Harnoor', 'Parmish Verma', 'Sharry Mann',
      'Tegi Pannu', 'Navaan Sandhu', 'Gurnam Bhullar', 'Himmat Sandhu', 'Mankirt Aulakh', 'Sunny Malton', 'Cheema Y', 'Gminxr', 'Imran Khan',
      'Shehnaaz Gill', 'Yashraj Mukhate', 'Dino James', 'Raga', 'Fotty Seven', 'Karma', 'Rap Demon', ['KR$NA', 'KRSNAOfficial', 'KRSNA'],
      'Encore ABJ', 'Brodha V', 'Prabh Deep', 'Naezy', 'Paradox', 'Bella', 'Kailash Kher', 'Shankar Mahadevan', 'Rekha Bhardwaj',
      'Sachin-Jigar', 'Vishal-Shekhar', 'Ankur Tewari', 'Aditya Rikhari', 'Hasan Raheem', 'Ali Sethi', 'Coke Studio Pakistan', 'Nucleya',
      'When Chai Met Toast', 'The Local Train', 'Indian Ocean', 'Raghav Chaitanya', 'Vilen', 'Zaeden', 'Sanju Rathod', 'Ajay-Atul', 'Anirudh Ravichander',
      'A R Rahman', 'Sid Sriram', 'Yuvan Shankar Raja', 'Harris Jayaraj', 'Thaman S', 'Sai Abhyankarr', 'Karthik', 'Nakash Aziz', 'Abhijeet Srivastava',
      'Raj Barman', 'Lucky Ali', 'Kk', 'Mame Khan', 'Swarathma',
    ],
  },
  {
    pages: 3,
    names: [
      'Taylor Swift', 'The Weeknd', 'Ed Sheeran', 'Dua Lipa', 'Billie Eilish', 'Olivia Rodrigo', 'Justin Bieber', 'Ariana Grande', 'Harry Styles',
      'Bruno Mars', 'Coldplay', 'Imagine Dragons', 'Post Malone', 'Drake', 'SZA', 'Doja Cat', 'Sabrina Carpenter', 'Charlie Puth', 'Selena Gomez',
      'Shawn Mendes', 'Lana Del Rey', 'Arctic Monkeys', 'Travis Scott', 'Kendrick Lamar', 'Eminem', 'Rihanna', 'Lady Gaga', 'Adele', 'Sam Smith',
      'Maroon 5', 'OneRepublic', 'Linkin Park', 'Twenty One Pilots', 'Alan Walker', 'Marshmello', 'The Chainsmokers', 'Martin Garrix', 'Avicii',
      'David Guetta', 'Calvin Harris', 'Kygo', 'ZAYN', 'One Direction', 'Lewis Capaldi', 'Tate McRae', 'Chappell Roan', 'Benson Boone', 'Gracie Abrams',
      'Teddy Swims', 'Katy Perry', 'Miley Cyrus', 'Camila Cabello', 'Halsey', 'Khalid', 'Ravyn Lenae', 'Bad Bunny', 'Shakira', 'J Balvin', 'Ozuna',
      'HYBE LABELS', 'BLACKPINK', 'SMTOWN', 'JYP Entertainment', 'Stray Kids', 'Jungkook', 'Jimin', 'V', 'IU', 'Lisa', 'Jennie', 'Rose',
    ],
  },
]

let points = 0
async function channelByHandle(handle: string) {
  const res = await fetch(
    `https://www.googleapis.com/youtube/v3/channels?${new URLSearchParams({ part: 'snippet,statistics', forHandle: `@${handle}`, key: KEY })}`,
  )
  points++
  if (!res.ok) throw new Error(`channels: ${res.status} ${(await res.text()).slice(0, 160)}`)
  const body = (await res.json()) as { items?: { id: string; snippet: { title: string }; statistics: { subscriberCount?: string; videoCount?: string } }[] }
  return body.items?.[0]
}
const norm = (text: string) => text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

const file = fileURLToPath(new URL('./channels.json', import.meta.url))
const channels = JSON.parse(readFileSync(file, 'utf8')) as { tag: string; channel: string; pages: number }[]
const have = new Set(channels.map((entry) => entry.channel))
const added: string[] = []
const missing: string[] = []

for (const group of GROUPS) {
  for (const entry of group.names) {
    const [name, ...extra] = Array.isArray(entry) ? entry : [entry]
    const base = name.replace(/[^A-Za-z0-9]/g, '')
    let hit
    for (const handle of [...extra, base, `${base}Official`, `${base}Music`, `${base}VEVO`]) {
      const channel = await channelByHandle(handle)
      const a = norm(name)
      const b = channel ? norm(channel.snippet.title) : ''
      if (channel && Number(channel.statistics.subscriberCount ?? 0) >= 200_000 && Number(channel.statistics.videoCount ?? 0) > 3 && (b.includes(a) || a.includes(b))) {
        hit = channel
        break
      }
    }
    if (!hit) {
      missing.push(name)
      continue
    }
    if (have.has(hit.id)) {
      console.log(name.padEnd(22), 'already in the list')
      continue
    }
    have.add(hit.id)
    channels.push({ tag: name, channel: hit.id, pages: group.pages })
    added.push(name)
    console.log(name.padEnd(22), '->', hit.snippet.title.slice(0, 28).padEnd(28), Math.round(Number(hit.statistics.subscriberCount) / 1000) + 'k subs')
  }
}
writeFileSync(file, JSON.stringify(channels, null, 1) + '\n')
console.log(`\nadded ${added.length}; no match: ${missing.join(', ')}`)
console.log('quota spent:', points, 'points')
