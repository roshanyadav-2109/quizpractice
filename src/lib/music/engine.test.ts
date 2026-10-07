import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BELLS, CHORDS, SOUNDS, midiToHz } from './engine'

test('pitches follow the standard tuning', () => {
  assert.equal(midiToHz(69), 440)
  assert.ok(Math.abs(midiToHz(60) - 261.6256) < 0.001)
  assert.ok(Math.abs(midiToHz(81) - 880) < 0.001)
})

test('every chord has four low, soft voices, and the voices of one chord do not repeat', () => {
  for (const chord of CHORDS) {
    assert.equal(chord.length, 4)
    assert.equal(new Set(chord).size, 4)
    assert.ok(chord.every((note) => note >= 36 && note <= 67))
  }
})

test('chords are close enough to glide into each other without a jump', () => {
  CHORDS.forEach((chord, i) => {
    const next = CHORDS[(i + 1) % CHORDS.length]
    chord.forEach((note, voice) => assert.ok(Math.abs(note - next[voice]) <= 8, `chord ${i} voice ${voice}`))
  })
})

test('the bells stay inside a calm major pentatonic scale', () => {
  const pitchClasses = new Set(BELLS.map((note) => note % 12))
  assert.deepEqual([...pitchClasses].sort((a, b) => a - b), [0, 2, 4, 7, 9])
})

test('each sound has a name, a note and a unique id', () => {
  assert.equal(new Set(SOUNDS.map((sound) => sound.id)).size, SOUNDS.length)
  assert.ok(SOUNDS.every((sound) => sound.name && sound.note))
})
