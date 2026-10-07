/**
 * Finds the official YouTube channel of each singer or label named below, for scripts/music/channels.json.
 *
 *   npx tsx scripts/music/find-channels.mts
 *
 * Cheap lookups first (a channel by its handle, 1 point each); YouTube's search (100 points each) only for a name
 * the handles did not resolve. A channel is accepted only when its name matches the singer's and it has a real
 * audience (200,000 or more subscribers), so a fan page or an unrelated channel with a similar name is passed over.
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

const NAMES = [
  // men
  'Asees Kaur', 'Badshah', 'Raftaar', 'Shubh', 'King', 'Armaan Malik', 'Vishal Mishra', 'Darshan Raval', 'B Praak', 'Divine',
  'Emiway Bantai', 'MC Stan', 'Hanumankind', 'Seedhe Maut', 'KR$NA', 'Ikka', 'Bohemia', 'Mika Singh', 'Jassie Gill', 'Gippy Grewal',
  'Ammy Virk', 'Harrdy Sandhu', 'Mohit Chauhan', 'Sonu Nigam', 'Udit Narayan', 'Kumar Sanu', 'Amit Trivedi', 'Vishal Dadlani',
  'Ankit Tiwari', 'Stebin Ben', 'Mohammed Irfan', 'Arjun Kanungo', 'Papon', 'Siddharth Slathia', 'Rahat Fateh Ali Khan', 'Gurdas Maan',
  'Babbu Maan', 'Jazzy B', 'Gur Sidhu', 'Sukhe', 'Millind Gaba', 'Tony Kakkar', 'Sachet Tandon', 'Parampara Tandon', 'Jaani', 'Amrinder Gill',
  'Satinder Sartaaj', 'Ranjit Bawa', 'Nimrat Khaira', 'Prabh Gill', 'Maninder Buttar', 'Gulab Sidhu', 'R Nait', 'Jordan Sandhu',
  // women
  'Shreya Ghoshal', 'Sunidhi Chauhan', 'Palak Muchhal', 'Shilpa Rao', 'Jonita Gandhi', 'Tulsi Kumar', 'Neeti Mohan', 'Shalmali Kholgade',
  'Prakriti Kakar', 'Akasa Singh', 'Sukriti Kakar', 'Zahrah S Khan', 'Jasleen Royal', 'Kanika Kapoor', 'Monali Thakur', 'Nikhita Gandhi',
  'Payal Dev', 'Aastha Gill', 'Jasmine Sandlas', 'Simar Kaur', 'Sunanda Sharma', 'Shirley Setia', 'Antara Mitra', 'Sanjeeta Bhattacharya',
  'Mahalakshmi Iyer', 'Anushka Shahaney', 'Ananya Birla', 'Prateek Kuhad', 'Lisa Mishra', 'Sanah Moidutty', 'Devi Sri Prasad', 'Tanishk Bagchi',
  // labels and channels that carry many singers
  'Universal Music India', 'Warner Music India', 'Times Music', 'YRF', 'Eros Now Music', 'Saregama Music', 'Lahari Music', 'Venus Worldwide',
  'Desi Melodies', 'Hitz Music', 'Gold Mines Bollywood', 'Muzik247', 'Sony Music South', 'Aditya Music', 'Lahari Music Telugu', 'Think Music India',
  'Satyam Audios', 'Goldmines Telefilms', 'Shemaroo Filmi Gaane', 'Rajshri', 'VYRL Originals', 'Jjust Music', 'Panorama Music', 'Jass Records',
]

let points = 0
async function api<T>(path: string, params: Record<string, string>): Promise<T> {
  const res = await fetch(`https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams({ ...params, key: KEY })}`)
  points += path === 'search' ? 100 : 1
  if (!res.ok) throw new Error(`${path}: ${res.status} ${(await res.text()).slice(0, 160)}`)
  return (await res.json()) as T
}
const norm = (text: string) => text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
interface Channel { id: string; snippet: { title: string }; statistics: { subscriberCount?: string; videoCount?: string; hiddenSubscriberCount?: boolean } }

const accepted = (name: string, c: Channel) => {
  const subs = Number(c.statistics.subscriberCount ?? 0)
  const a = norm(name), b = norm(c.snippet.title)
  return subs >= 200_000 && Number(c.statistics.videoCount ?? 0) > 3 && (b.includes(a) || a.includes(b))
}

const found: { tag: string; channel: string; title: string; subs: number; videos: number; how: string }[] = []
const missing: string[] = []
for (const name of NAMES) {
  const base = name.replace(/[^A-Za-z0-9]/g, '')
  let hit: Channel | undefined
  let how = 'handle'
  for (const handle of [base, `${base}Official`, `${base}Music`, `${base}VEVO`]) {
    const r = await api<{ items?: Channel[] }>('channels', { part: 'snippet,statistics', forHandle: `@${handle}` })
    const c = r.items?.[0]
    if (c && accepted(name, c)) { hit = c; break }
  }
  if (!hit) {
    how = 'search'
    const s = await api<{ items?: { id: { channelId: string } }[] }>('search', { part: 'snippet', type: 'channel', q: name, maxResults: '3' })
    const ids = (s.items ?? []).map((item) => item.id.channelId)
    if (ids.length) {
      const d = await api<{ items?: Channel[] }>('channels', { part: 'snippet,statistics', id: ids.join(',') })
      hit = (d.items ?? []).find((c) => accepted(name, c))
    }
  }
  if (hit) {
    found.push({ tag: name, channel: hit.id, title: hit.snippet.title, subs: Number(hit.statistics.subscriberCount), videos: Number(hit.statistics.videoCount), how })
    console.log(name.padEnd(24), '->', hit.snippet.title.slice(0, 30).padEnd(30), String(Math.round(Number(hit.statistics.subscriberCount) / 1000) + 'k').padStart(8), 'subs', String(hit.statistics.videoCount).padStart(5), 'videos', `(${how})`)
  } else {
    missing.push(name)
    console.log(name.padEnd(24), '-> no match')
  }
}
writeFileSync(fileURLToPath(new URL('./channels.found.json', import.meta.url)), JSON.stringify(found, null, 1))
console.log(`\nresolved ${found.length} of ${NAMES.length}; no match: ${missing.join(', ')}`)
console.log('quota spent:', points, 'points')
