import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import {
  SOLVE_MS,
  SOLVE_MS_REDUCED,
  SOLVE_STEPS,
  markSolved,
  resetSolvedForTests,
  wasSolved,
} from './solve-reveal'

describe('solve reveal timing', () => {
  beforeEach(() => resetSolvedForTests())

  it('runs five seconds', () => {
    assert.equal(SOLVE_MS, 5000)
  })

  it('has four steps, the last one about writing up', () => {
    assert.equal(SOLVE_STEPS.length, 4)
    assert.equal(SOLVE_STEPS[3], 'Writing it up')
  })

  it('is shorter for people who asked for less motion', () => {
    assert.ok(SOLVE_MS_REDUCED < SOLVE_MS)
  })

  it('remembers a question once its solving screen has run', () => {
    assert.equal(wasSolved('q1'), false)
    markSolved('q1')
    assert.equal(wasSolved('q1'), true)
    assert.equal(wasSolved('q2'), false)
  })
})
