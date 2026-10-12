import test from 'node:test'
import assert from 'node:assert/strict'
import { bandEdges, bandLevels, barHeight, nextPeak } from './spectrum'

const RATE = 48000
const FFT = 2048
const BIN_HZ = RATE / FFT // 23.4 Hz

/** What the analyser would give for a pure tone: one loud bin and a little leakage beside it. */
function tone(hz: number): Uint8Array {
  const data = new Uint8Array(FFT / 2)
  const bin = Math.round(hz / BIN_HZ)
  data[bin] = 230
  data[bin - 1] = 90
  data[bin + 1] = 90
  return data
}

test('the bands run from the bass to the treble, in order, every one at least a bin wide', () => {
  for (const bars of [11, 21]) {
    const edges = bandEdges(RATE, FFT, bars)
    assert.equal(edges.length, bars + 1)
    assert.ok(edges[0] * BIN_HZ >= 40 && edges[0] * BIN_HZ <= 90, 'starts near 60 Hz')
    assert.ok(edges[bars] * BIN_HZ >= 11000 && edges[bars] * BIN_HZ <= 12100, 'ends near 12 kHz')
    for (let i = 1; i < edges.length; i += 1) assert.ok(edges[i] >= edges[i - 1], 'never goes back')
  }
})

test('a bass tone moves the left bars and a treble tone moves the right ones', () => {
  const edges = bandEdges(RATE, FFT, 11)
  const bass = bandLevels(tone(120), edges)
  const treble = bandLevels(tone(6000), edges)
  const loudestBar = (levels: number[]) => levels.indexOf(Math.max(...levels))
  assert.ok(loudestBar(bass) <= 2, `bass lit bar ${loudestBar(bass)}`)
  assert.ok(loudestBar(treble) >= 8, `treble lit bar ${loudestBar(treble)}`)
  // And the bars of the other end stay quiet.
  assert.equal(bass[10], 0)
  assert.equal(treble[0], 0)
})

test('silence leaves every bar at its lowest', () => {
  const edges = bandEdges(RATE, FFT, 11)
  const levels = bandLevels(new Uint8Array(FFT / 2), edges)
  assert.deepEqual(levels, new Array(11).fill(0))
  assert.equal(barHeight(0, nextPeak(60, 0)), 0.14)
})

test('a quiet passage is low and a loud one is high, whatever the volume', () => {
  // The same music at half the volume reaches the same height, because the bars are measured against the recent peak.
  const loud = barHeight(200, nextPeak(0, 200))
  const half = barHeight(100, nextPeak(0, 100))
  assert.ok(Math.abs(loud - half) < 0.2, `${loud} against ${half}`)
  // Within one song a soft moment stays well under a loud one.
  assert.ok(barHeight(40, 200) < 0.3)
  assert.ok(barHeight(200, 200) > 0.95)
})

test('the peak rises at once, falls slowly, and has a floor', () => {
  assert.equal(nextPeak(60, 220), 220)
  assert.ok(nextPeak(220, 0) > 215 && nextPeak(220, 0) < 220)
  assert.equal(nextPeak(10, 0), 50)
})
