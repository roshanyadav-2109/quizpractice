import { test } from 'node:test'
import assert from 'node:assert/strict'
import { editDistance, makeIndex, normalise, type Track } from './search'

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
  assert.equal(index.searchSmart('kesaria').corrected, 'kesariya')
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
  const twins = makeIndex(['1', '2', '3', '4'].map((n) => song(`ffffffffff${n}`, 'Same Song', 'Same Channel', '2020-01-01', 1000)), 2026)
  assert.deepEqual(twins.search('same song', 3).map((h) => h.id), ['ffffffffff1', 'ffffffffff2', 'ffffffffff3'])
  assert.deepEqual(twins.search('same song', 0), [])
})

test('songs found later can be added, once', () => {
  const grown = makeIndex(tracks, 2026)
  assert.equal(grown.search('new song').length, 0)
  const found = [song('bbbbbbbbbb1', 'Brand New Song', 'Someone', '2026-06-01', 1000)]
  assert.equal(grown.add(found), 1)
  assert.equal(grown.add(found), 0)
  assert.deepEqual(grown.search('new song').map((h) => h.id), ['bbbbbbbbbb1'])
})
