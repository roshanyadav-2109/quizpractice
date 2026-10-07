import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeIndex, normalise, type Track } from './search'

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
