import test from 'node:test'
import assert from 'node:assert/strict'
import { gradeAttempt, gradeQuestion } from './scoring'
import type { QuestionWithOptions } from '@/types/db'

function mcq(overrides: Partial<QuestionWithOptions> = {}): QuestionWithOptions {
  return {
    id: 'q1',
    set_id: 's1',
    number: 1,
    type: 'mcq',
    body: [],
    schema_version: 1,
    marks: 2,
    negative_marks: 0,
    correct_answer: null,
    answer_tolerance: null,
    topics: [],
    difficulty: null,
    status: 'published',
    options: [
      { id: 'a', question_id: 'q1', label: 'A', content: [], is_correct: false, sort_order: 0 },
      { id: 'b', question_id: 'q1', label: 'B', content: [], is_correct: true, sort_order: 1 },
      { id: 'c', question_id: 'q1', label: 'C', content: [], is_correct: false, sort_order: 2 },
    ],
    ...overrides,
  }
}

test('mcq: correct option earns full marks', () => {
  const result = gradeQuestion(mcq(), { option_ids: ['b'] })
  assert.equal(result.isCorrect, true)
  assert.equal(result.marksAwarded, 2)
})

test('mcq: wrong option applies negative marking', () => {
  const result = gradeQuestion(mcq({ negative_marks: 0.5 }), { option_ids: ['a'] })
  assert.equal(result.isCorrect, false)
  assert.equal(result.marksAwarded, -0.5)
})

test('mcq: unanswered scores zero, never negative', () => {
  const result = gradeQuestion(mcq({ negative_marks: 0.5 }), { option_ids: [] })
  assert.equal(result.isCorrect, false)
  assert.equal(result.marksAwarded, 0)
})

test('msq: exact set match earns full marks regardless of order', () => {
  const question = mcq({
    type: 'msq',
    options: [
      { id: 'a', question_id: 'q1', label: 'A', content: [], is_correct: true, sort_order: 0 },
      { id: 'b', question_id: 'q1', label: 'B', content: [], is_correct: true, sort_order: 1 },
      { id: 'c', question_id: 'q1', label: 'C', content: [], is_correct: false, sort_order: 2 },
    ],
  })
  assert.equal(gradeQuestion(question, { option_ids: ['b', 'a'] }).isCorrect, true)
})

// Three correct options (a, b, c) and one wrong (d), worth 2 marks, with a negative mark that MSQ never applies.
const msq = () =>
  mcq({
    type: 'msq',
    negative_marks: 1,
    options: ['a', 'b', 'c', 'd'].map((id, index) => ({
      id, question_id: 'q1', label: id.toUpperCase(), content: [], is_correct: id !== 'd', sort_order: index,
    })),
  })

test('msq: every correct option and nothing else earns full marks', () => {
  const result = gradeQuestion(msq(), { option_ids: ['c', 'a', 'b'] })
  assert.equal(result.isCorrect, true)
  assert.equal(result.marksAwarded, 2)
  assert.ok(!result.partial)
})

test('msq: some of the correct options and no wrong one earns that share of the marks', () => {
  const result = gradeQuestion(msq(), { option_ids: ['a', 'b'] })
  assert.equal(result.isCorrect, false)
  assert.equal(result.partial, true)
  assert.equal(result.marksAwarded, 1.33)
  assert.equal(gradeQuestion(msq(), { option_ids: ['c'] }).marksAwarded, 0.67)
})

test('msq: a wrong option, even beside right ones, earns zero and never negative', () => {
  for (const option_ids of [['a', 'b', 'd'], ['a', 'b', 'c', 'd'], ['d'], []]) {
    const result = gradeQuestion(msq(), { option_ids })
    assert.equal(result.isCorrect, false)
    assert.equal(result.marksAwarded, 0)
    assert.ok(!result.partial)
  }
})

test('numerical: within tolerance is correct', () => {
  const question = mcq({
    type: 'numerical',
    options: [],
    correct_answer: '96.67',
    answer_tolerance: 0.5,
    marks: 3,
  })
  assert.equal(gradeQuestion(question, { value: '96.7' }).isCorrect, true)
  assert.equal(gradeQuestion(question, { value: '97.5' }).isCorrect, false)
})

test('numerical: tolerance boundary is inclusive', () => {
  const question = mcq({
    type: 'numerical',
    options: [],
    correct_answer: '10',
    answer_tolerance: 0.5,
  })
  assert.equal(gradeQuestion(question, { value: '10.5' }).isCorrect, true)
})

test('numerical: both ends of an official range count, whatever floating point makes of them', () => {
  // "0.371 to 0.379" is stored as 0.375 ± 0.004; in floating point 0.375 − 0.371 is 0.0040000000000000036
  const narrow = mcq({ type: 'numerical', options: [], correct_answer: '0.375', answer_tolerance: 0.004 })
  for (const value of ['0.371', '0.379', '0.375', ' 0.371 ', '+0.379', '.371', '0.3710', '3.71e-1']) {
    assert.equal(gradeQuestion(narrow, { value }).isCorrect, true, value)
  }
  for (const value of ['0.3709', '0.3791', '0.37', '0.38']) {
    assert.equal(gradeQuestion(narrow, { value }).isCorrect, false, value)
  }
  // "8.95 to 9.05": 9 ± 0.05
  const wide = mcq({ type: 'numerical', options: [], correct_answer: '9', answer_tolerance: 0.05 })
  assert.equal(gradeQuestion(wide, { value: '8.95' }).isCorrect, true)
  assert.equal(gradeQuestion(wide, { value: '9.05' }).isCorrect, true)
  assert.equal(gradeQuestion(wide, { value: '8.949' }).isCorrect, false)
  assert.equal(gradeQuestion(wide, { value: '9.0501' }).isCorrect, false)
  // negative answers, and a tolerance that arrives as text
  const negative = mcq({ type: 'numerical', options: [], correct_answer: '-0.665', answer_tolerance: '0.015' as unknown as number })
  assert.equal(gradeQuestion(negative, { value: '-0.65' }).isCorrect, true)
  assert.equal(gradeQuestion(negative, { value: '-0.68' }).isCorrect, true)
  assert.equal(gradeQuestion(negative, { value: '-0.6801' }).isCorrect, false)
  assert.equal(gradeQuestion(negative, { value: '0.665' }).isCorrect, false)
})

test('numerical: an exact answer (no range) is the same number however it is written', () => {
  const question = mcq({ type: 'numerical', options: [], correct_answer: '-0.25', answer_tolerance: 0 })
  for (const value of ['-0.25', '-.25', '-0.250', '-2.5e-1']) assert.equal(gradeQuestion(question, { value }).isCorrect, true, value)
  for (const value of ['-0.251', '0.25', '-0.2']) assert.equal(gradeQuestion(question, { value }).isCorrect, false, value)
  const noTolerance = mcq({ type: 'numerical', options: [], correct_answer: '101', answer_tolerance: null })
  assert.equal(gradeQuestion(noTolerance, { value: '101' }).isCorrect, true)
  assert.equal(gradeQuestion(noTolerance, { value: '101.0001' }).isCorrect, false)
})

test('numerical: a wrong answer at a range end still takes the penalty, a right one the marks', () => {
  const question = mcq({ type: 'numerical', options: [], correct_answer: '0.16', answer_tolerance: 0.02, marks: 3, negative_marks: 1 })
  assert.equal(gradeQuestion(question, { value: '0.14' }).marksAwarded, 3)
  assert.equal(gradeQuestion(question, { value: '0.18' }).marksAwarded, 3)
  assert.equal(gradeQuestion(question, { value: '0.1399' }).marksAwarded, -1)
})

test('numerical: non-numeric input is wrong, not a crash', () => {
  const question = mcq({ type: 'numerical', options: [], correct_answer: '10' })
  assert.equal(gradeQuestion(question, { value: 'ten' }).isCorrect, false)
})

test('programming: the share of tests passed on Submit, times the marks', () => {
  const question = mcq({ type: 'programming', options: [], marks: 10 })
  const all = gradeQuestion(question, { code: 'print(1)', passed: 5, total: 5 })
  assert.equal(all.autoMarked, true)
  assert.equal(all.isCorrect, true)
  assert.equal(all.marksAwarded, 10)
  const some = gradeQuestion(question, { code: 'print(1)', passed: 2, total: 3 })
  assert.equal(some.isCorrect, false)
  assert.equal(some.marksAwarded, 6.67)
})

test('programming: code never submitted, or plain text, scores zero', () => {
  const question = mcq({ type: 'programming', options: [], marks: 5 })
  assert.equal(gradeQuestion(question, { code: 'x = 1', passed: 0, total: 0 }).marksAwarded, 0)
  assert.equal(gradeQuestion(question, { text: 'SELECT 1' }).marksAwarded, 0)
  assert.equal(gradeQuestion(question, null).isCorrect, false)
})

test('attempt total excludes manually marked questions from max score', () => {
  const questions = [
    mcq({ id: 'q1', marks: 2 }),
    mcq({ id: 'q2', type: 'subjective', options: [], marks: 5 }),
  ]
  const graded = gradeAttempt(questions, { q1: { option_ids: ['b'] } })

  assert.equal(graded.score, 2)
  assert.equal(graded.maxScore, 2, 'the 5-mark written question is not in the denominator')
  assert.equal(graded.manualCount, 1)
  assert.equal(graded.correctCount, 1)
})

test('best-of section: only the best answers count, and the section is out of its best marks', () => {
  const sql = mcq({ id: 's', type: 'programming', options: [], marks: 10 })
  const pg1 = mcq({ id: 'p1', type: 'programming', options: [], marks: 20 })
  const pg2 = mcq({ id: 'p2', type: 'programming', options: [], marks: 20 })
  const responses = {
    s: { code: 'x', passed: 1, total: 1 },
    p1: { code: 'x', passed: 2, total: 4 },
    p2: { code: 'x', passed: 4, total: 4 },
  }
  const solveAnyOne = [{ questionIds: ['p1', 'p2'], bestOf: 1 }]
  const graded = gradeAttempt([sql, pg1, pg2], responses, solveAnyOne)
  assert.equal(graded.maxScore, 30)
  assert.equal(graded.score, 30)
  // Answering only one of the pair still earns the full section.
  assert.equal(gradeAttempt([sql, pg1, pg2], { s: responses.s, p2: responses.p2 }, solveAnyOne).score, 30)
  // Without the rule, every question counts.
  assert.equal(gradeAttempt([sql, pg1, pg2], responses).maxScore, 50)
})
