import { test } from 'node:test'
import assert from 'node:assert/strict'
import { editDistance, hasEveryWord, makeIndex, normalise, soundKey, type Track } from './search'

const song = (i: string, t: string, a: string, p: string, v: number, g = a, x = ''): Track => ({ i, t, a, g, p, d: 200, v, x })
const tracks = [
  song('aaaaaaaaaa1', 'Tauba Tauba (Official Video)', 'Karan Aujla', '2026-03-01', 500_000_000, 'Karan Aujla'),
  song('aaaaaaaaaa2', 'Softly (Music Video)', 'Karan Aujla', '2025-02-01', 900_000_000, 'Karan Aujla'),
  song('aaaaaaaaaa3', 'Kesariya', 'Sony Music India', '2022-07-01', 800_000_000, 'Sony Music India', 'Singer: Arijit Singh. Music: Pritam'),
  song('aaaaaaaaaa4', 'Chaleya', 'T-Series', '2026-01-10', 700_000_000, 'T-Series', 'Arijit Singh, Shilpa Rao'),
  song('aaaaaaaaaa5', 'Beyoncé Style Slow Jam', 'Some Channel', '2026-05-05', 1000, 'Some Channel'),
  song('aaaaaaaaaa6', 'Quiet Study Lofi Mix', 'Lofi Girl', '2026-02-02', 90_000_000, 'Lo-fi'),
]
const index = makeIndex(tracks, 2026)

test('words are compared without case, accents or punctuation', () => {
  assert.equal(normalise('Béyoncé — Halo!  (Live)'), 'beyonce halo live')
  assert.equal(normalise('  '), '')
})

test('an apostrophe joins its word, so "gods plan" finds "God\'s Plan"', () => {
  assert.equal(normalise("Drake - God's Plan"), 'drake gods plan')
  assert.equal(normalise('Don’t Stop'), 'dont stop')
  const songs = makeIndex([song('cccccccccc1', "Drake - God's Plan", 'Drake', '2018-01-01', 1000)], 2026)
  assert.deepEqual(songs.search('gods plan').map((h) => h.id), ['cccccccccc1'])
  assert.deepEqual(songs.search("god's plan").map((h) => h.id), ['cccccccccc1'])
})

test('a vocals-only, instrumental or karaoke take comes after the songs, unless that is what was asked for', () => {
  const songs = makeIndex(
    [
      song('dddddddddd1', 'Yeh Fitoor Mera - Arijit Singh Vocals Only', 'Some Label', '2026-02-01', 2_000_000),
      song('dddddddddd2', 'Tum Hi Ho', 'Arijit Singh - Topic', '2015-06-23', 200_000_000, 'Arijit Singh'),
    ],
    2026,
  )
  assert.deepEqual(songs.search('arijit singh').map((h) => h.id), ['dddddddddd2', 'dddddddddd1'])
  assert.deepEqual(songs.search('arijit singh vocals only').map((h) => h.id), ['dddddddddd1'])
})

test('between equally close corrections, the one with the same first letter wins', () => {
  const songs = makeIndex(
    [
      song('eeeeeeeeee1', 'Blue Eyes', 'Yo Yo Honey Singh', '2013-11-01', 400_000_000, 'Yo Yo Honey Singh'),
      ...['1', '2', '3'].map((n) => song(`eeeeeeeeef${n}`, `Song ${n}`, 'Sony Music India', '2026-01-01', 1000, 'Sony Music India', 'Singer: Arijit Singh')),
    ],
    2026,
  )
  assert.equal(songs.searchSmart('hony singh').corrected, 'honey singh')
})

test('an artist search finds the artist, newest-and-biggest first', () => {
  const ids = index.search('karan aujla').map((h) => h.id)
  assert.deepEqual(ids.slice(0, 2).sort(), ['aaaaaaaaaa1', 'aaaaaaaaaa2'])
  assert.equal(ids.length, 2)
})

test('every word must be found, and a singer named only in the description is found', () => {
  assert.deepEqual(index.search('tauba karan').map((h) => h.id), ['aaaaaaaaaa1'])
  assert.deepEqual(index.search('tauba arijit'), [])
  assert.deepEqual(index.search('arijit singh').map((h) => h.id).sort(), ['aaaaaaaaaa3', 'aaaaaaaaaa4'])
})

test('accents in the query or the catalogue do not matter', () => {
  assert.deepEqual(index.search('beyonce').map((h) => h.id), ['aaaaaaaaaa5'])
  assert.deepEqual(index.search('BEYONCÉ').map((h) => h.id), ['aaaaaaaaaa5'])
})

test('nonsense, empty and over-long searches return nothing, and the limit holds', () => {
  assert.deepEqual(index.search(''), [])
  assert.deepEqual(index.search('zzzzqqq'), [])
  assert.deepEqual(index.search('a b c d e f g h i j'), [])
  assert.equal(index.search('s', 1).length, 1)
})

test('popular this year leaves out last year and lo-fi, most viewed first', () => {
  assert.deepEqual(index.popular(10).map((h) => h.id), ['aaaaaaaaaa4', 'aaaaaaaaaa1', 'aaaaaaaaaa5'])
})

test('a misspelt artist or song is put right when the plain search finds little', () => {
  assert.deepEqual(index.searchSmart('karan ajula'), { hits: index.search('karan aujla'), corrected: 'karan aujla' })
  assert.equal(index.searchSmart('arijt singh').corrected, 'arijit singh')
  // Spelt as it sounds, it is found as it is: no correction needed.
  assert.deepEqual(index.searchSmart('kesaria'), { hits: index.search('kesariya'), corrected: null })
  assert.equal(index.searchSmart('karan aujla').corrected, null)
  assert.deepEqual(index.searchSmart('qqqqzzzz'), { hits: [], corrected: null })
})

test('edit distance counts a swap of two neighbours as one edit', () => {
  assert.equal(editDistance('ajula', 'aujla', 2), 1)
  assert.equal(editDistance('arjit', 'arijit', 2), 1)
  assert.equal(editDistance('abc', 'xyz', 1), 2)
  assert.equal(editDistance('same', 'same', 2), 0)
})

test('a word typed is found inside a longer word, as in looking at every song (the word index changes nothing)', () => {
  assert.deepEqual(index.search('ujla').map((h) => h.id).sort(), ['aaaaaaaaaa1', 'aaaaaaaaaa2'])
  assert.deepEqual(index.search('lofi').map((h) => h.id), ['aaaaaaaaaa6'])
  assert.deepEqual(index.search('ka').map((h) => h.id).sort(), ['aaaaaaaaaa1', 'aaaaaaaaaa2'])
})

test('songs with equal scores keep their catalogue order, and the limit cuts after them', () => {
  // Different lengths, so they are different songs that share a name, not copies of one.
  const twins = makeIndex(['1', '2', '3', '4'].map((n) => ({ ...song(`ffffffffff${n}`, 'Same Song', 'Same Channel', '2020-01-01', 1000), d: 100 * Number(n) })), 2026)
  assert.deepEqual(twins.search('same song', 3).map((h) => h.id), ['ffffffffff1', 'ffffffffff2', 'ffffffffff3'])
  assert.deepEqual(twins.search('same song', 0), [])
})

test('copies of one song (same name, same length) are shown once, as the one most people have played', () => {
  const songs = makeIndex(
    [
      { ...song('gggggggggg1', 'Kesariya (From "Brahmastra")', 'Arijit Singh - Topic', '2022-07-17', 150_000_000), d: 269 },
      { ...song('gggggggggg2', 'Kesariya - Brahmāstra | Ranbir Kapoor | Arijit Singh', 'Sony Music India', '2022-07-17', 620_000_000), d: 268 },
      { ...song('gggggggggg3', 'Kesariya 8K Music Video | Arijit Singh', 'Sony Music India', '2025-10-15', 14_000_000), d: 270 },
      { ...song('gggggggggg4', 'Kesariya | Kesariya Hai Roop', 'Saregama Music', '2015-01-01', 300_000), d: 310 },
    ],
    2026,
  )
  assert.deepEqual(songs.search('kesariya').map((h) => h.id), ['gggggggggg2', 'gggggggggg4'])
})

test('the real song comes before its lo-fi flip, cover or remix, and before an 8K re-upload; unless that is asked for', () => {
  const songs = makeIndex(
    [
      { ...song('hhhhhhhhhh1', 'Tum Hi Ho (Lo-fi Flip) - Arijit Singh', 'Lo-fi 2307', '2026-01-01', 4_000_000), d: 180 },
      { ...song('hhhhhhhhhh2', 'Tum Hi Ho - Female Cover by Shirley Setia', 'Shirley Setia', '2026-01-01', 4_000_000), d: 190 },
      { ...song('hhhhhhhhhh3', 'Aashiqui 2: Tum Hi Ho 8K Full Song', 'T-Series', '2025-01-01', 21_000_000), d: 290 },
      { ...song('hhhhhhhhhh4', '"Tum Hi Ho" Aashiqui 2 Full Song With Lyrics | Aditya Roy Kapur', 'T-Series', '2013-01-01', 500_000_000), d: 262 },
    ],
    2026,
  )
  assert.deepEqual(songs.search('tum hi ho').map((h) => h.id), ['hhhhhhhhhh4', 'hhhhhhhhhh3', 'hhhhhhhhhh1', 'hhhhhhhhhh2'])
  assert.equal(songs.search('tum hi ho lofi')[0].id, 'hhhhhhhhhh1')
  assert.equal(songs.search('tum hi ho cover')[0].id, 'hhhhhhhhhh2')
})

test('a song called exactly what was typed comes before songs that only start with it', () => {
  const songs = makeIndex(
    [
      song('iiiiiiiiii1', 'Tell Me Honestly | Ammy Virk', 'Ammy Virk', '2020-01-01', 57_000_000),
      song('iiiiiiiiii2', 'Karan Aujla, OneRepublic, Ikky - Tell Me (Official Music Video)', 'Karan Aujla', '2025-01-01', 62_000_000),
      song('iiiiiiiiii3', 'Ariana Grande - Santa Tell Me (Official Video)', 'ArianaGrandeVevo', '2014-01-01', 330_000_000),
    ],
    2026,
  )
  assert.equal(songs.search('tell me')[0].id, 'iiiiiiiiii2')
  assert.equal(songs.search('tell me karan aujla')[0].id, 'iiiiiiiiii2')
})

test("a search for a singer lists their songs by how much they are played, and never folds them together", () => {
  const songs = makeIndex(
    [
      song('jjjjjjjjjj1', 'Karan Aujla | Ikky - HIM. (Official Audio)', 'Karan Aujla', '2026-05-01', 33_000_000),
      song('jjjjjjjjjj2', 'SOFTLY (Official Music Video) KARAN AUJLA | IKKY', 'Karan Aujla', '2024-01-01', 504_000_000),
      song('jjjjjjjjjj3', 'Karan Aujla | Ink (Official Video)', 'Karan Aujla', '2020-01-01', 48_000_000),
      song('jjjjjjjjjj4', 'AP Dhillon - Without Me (Official Music Video)', 'APDHILLON', '2026-01-01', 10_000_000),
      song('jjjjjjjjjj5', 'BROWN MUNDE - AP DHILLON | GURINDER GILL', 'APDHILLON', '2020-01-01', 787_000_000),
    ],
    2026,
  )
  assert.deepEqual(songs.search('karan aujla').map((h) => h.id), ['jjjjjjjjjj2', 'jjjjjjjjjj3', 'jjjjjjjjjj1'])
  assert.deepEqual(songs.search('ap dhillon').map((h) => h.id), ['jjjjjjjjjj5', 'jjjjjjjjjj4'])
  assert.equal(songs.search('him')[0].id, 'jjjjjjjjjj1')
})

test('songs found later can be added, once', () => {
  const grown = makeIndex(tracks, 2026)
  assert.equal(grown.search('new song').length, 0)
  const found = [song('bbbbbbbbbb1', 'Brand New Song', 'Someone', '2026-06-01', 1000)]
  assert.equal(grown.add(found), 1)
  assert.equal(grown.add(found), 0)
  assert.deepEqual(grown.search('new song').map((h) => h.id), ['bbbbbbbbbb1'])
})

test('a word spelt another way that sounds the same is found (Hindi and Punjabi in Latin letters)', () => {
  assert.equal(soundKey('kesariya'), soundKey('kesaria'))
  assert.equal(soundKey('maahi'), soundKey('mahi'))
  assert.equal(soundKey('vaaste'), soundKey('vaste'))
  assert.equal(soundKey('he'), soundKey('hi'))
  const songs = makeIndex(
    [
      song('gggggggggg1', 'Tum Hi Ho', 'T-Series', '2013-04-01', 900_000_000),
      song('gggggggggg2', 'Baba Darash Dikhao', 'Bhakti', '2024-01-01', 900_000_000, 'Bhakti', 'tum ho hi mere'),
      song('gggggggggg3', 'O Maahi', 'T-Series', '2023-12-01', 300_000_000),
    ],
    2026,
  )
  assert.equal(songs.search('tum he ho')[0].id, 'gggggggggg1')
  assert.equal(songs.search('o mahi')[0].id, 'gggggggggg3')
})

test('a one- or two-letter word beside a longer one must be a whole word', () => {
  const songs = makeIndex([song('hhhhhhhhhh1', 'Tum Hi Ho', 'T-Series', '2013-04-01', 100), song('hhhhhhhhhh2', 'Tumhari Hindi Hope', 'X', '2013-04-01', 900_000_000)], 2026)
  assert.deepEqual(songs.search('tum hi ho').map((h) => h.id), ['hhhhhhhhhh1'])
})

test('words like song, video and lyrics are left out when other words are typed', () => {
  const songs = makeIndex([song('iiiiiiiiii1', 'ANIMAL: Satranga', 'T-Series', '2023-10-01', 100), song('iiiiiiiiii2', 'Animals', 'Maroon 5 Songs', '2014-01-01', 900_000_000)], 2026)
  assert.equal(songs.search('animal songs')[0].id, 'iiiiiiiiii1')
})

test('when few songs hold every word, the songs lacking one of them come after', () => {
  const songs = makeIndex([song('jjjjjjjjjj1', 'Kesariya - Brahmastra', 'Sony Music India', '2022-07-01', 800_000_000)], 2026)
  assert.deepEqual(songs.search('kesariya tera'), [])
  assert.deepEqual(songs.searchSmart('kesariya tera').hits.map((h) => h.id), ['jjjjjjjjjj1'])
})

test("a mix station plays one upload of each song from its channels, without flips, covers or jukeboxes, shuffled", () => {
  const songs = makeIndex(
    [
      song('kkkkkkkkkk1', 'Kesariya - Brahmāstra | Ranbir Kapoor', 'Sony Music India', '2022-07-17', 620_000_000),
      song('kkkkkkkkkk2', 'Kesariya (Lyric Video) | Brahmāstra', 'Sony Music India', '2022-07-20', 50_000_000),
      song('kkkkkkkkkk3', 'Arijit Singh: Pachtaoge | Vicky Kaushal', 'T-Series', '2019-08-01', 700_000_000),
      song('kkkkkkkkkk4', 'Arijit Singh: Hamari Adhuri Kahani', 'T-Series', '2015-05-01', 600_000_000),
      song('kkkkkkkkkk5', 'Tum Hi Ho (Lo-fi Flip)', 'T-Series', '2024-01-01', 4_000_000),
      song('kkkkkkkkkk6', 'Best of Arijit Audio Jukebox', 'T-Series', '2024-01-01', 90_000_000),
      song('kkkkkkkkkk7', 'Softly | Karan Aujla', 'Karan Aujla', '2023-01-01', 500_000_000),
      song('kkkkkkkkkk9', 'Tum Hi Ho', 'Arijit Singh - Topic', '2013-01-01', 200_000_000),
      song('kkkkkkkkkk8', 'Kesariya - Punjabi Version', 'Sony Music India', '2023-01-01', 1_000_000),
    ].map((track) => ({ ...track, g: track.a })),
    2026,
  )
  const tags = new Set(['Sony Music India', 'T-Series'])
  const picked = songs.mix(tags, /\bpunjabi\b/i, 10, () => 0).map((h) => h.id)
  assert.deepEqual([...picked].sort(), ['kkkkkkkkkk1', 'kkkkkkkkkk3', 'kkkkkkkkkk4'])
  // Another random order, the same songs.
  const again = songs.mix(tags, /\bpunjabi\b/i, 10, () => 0.99).map((h) => h.id)
  assert.notDeepEqual(again, picked)
  assert.deepEqual([...again].sort(), [...picked].sort())
  assert.equal(songs.mix(tags, /\bpunjabi\b/i, 2).length, 2)
})

test('a song that features another singer is still named by its own name', () => {
  const songs = makeIndex(
    [
      song('llllllllll1', 'See You Again - Wiz Khalifa feat. Charlie Puth (Boyce Avenue feat. Bea Miller)', 'Boyce Avenue', '2015-04-01', 112_000_000),
      song('llllllllll2', 'Wiz Khalifa - See You Again ft. Charlie Puth [Official Video] Furious 7 Soundtrack', 'Wiz Khalifa Music', '2015-04-06', 6_400_000_000),
    ],
    2026,
  )
  assert.equal(songs.search('see you again')[0].id, 'llllllllll2')
})

test('a result has every word only when each is a whole word of its title or channel', () => {
  const found = (title: string, channel = 'Some Channel') => ({ id: 'x', title, channel, seconds: 200, published: '2020-01-01' })
  assert.equal(hasEveryWord('ku lo sa', found('Oxlade - KU LO SA (Official Video)', 'OxladeVEVO')), true)
  assert.equal(hasEveryWord('ku lo sa', found('Alaakaa Loova Lyrical (Tamil)')), false)
  assert.equal(hasEveryWord('kesaria song', found('Kesariya - Brahmāstra')), true)
  assert.equal(hasEveryWord('tell me karan aujla', found('Tell Me (Official Video)', 'Karan Aujla')), true)
})

test('the forgiving search finds a song through typos, joined or split words, and words that are not in its title', () => {
  const songs = makeIndex(
    [
      song('ffffffffff1', '"Tum Hi Ho" Aashiqui 2 Full Song With Lyrics', 'T-Series', '2013-04-04', 500_000_000),
      song('ffffffffff2', 'Kesariya - Brahmastra | Ranbir Kapoor, Alia Bhatt | Arijit Singh', 'Sony Music India', '2022-07-17', 600_000_000),
      song('ffffffffff3', 'Raataan Lambiyan - Shershaah | Jubin Nautiyal, Asees Kaur', 'Sony Music India', '2021-07-30', 900_000_000),
      song('ffffffffff4', 'Winning Speech | Karan Aujla', 'Karan Aujla', '2024-05-16', 300_000_000),
    ],
    2026,
  )
  const first = (q: string) => songs.searchSmart(q, 5).hits[0]?.id
  assert.equal(first('tumhiho'), 'ffffffffff1')
  assert.equal(first('kesa riya'), 'ffffffffff2')
  assert.equal(first('ratan lambiya'), 'ffffffffff3')
  assert.equal(first('winnig speach'), 'ffffffffff4')
  assert.equal(first('kesariya tera ishq bulaya'), 'ffffffffff2')
  assert.equal(first('raataan lamb'), 'ffffffffff3')
})
