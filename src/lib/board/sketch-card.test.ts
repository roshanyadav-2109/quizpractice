import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { SketchBlockView } from '@/components/blocks/SketchBlockView'
import { SketchQuestionProvider } from '@/components/blocks/SketchQuestionCard'
import type { QuestionWithAnswerData } from '@/components/question/QuestionWithAnswer'
import type { SketchBlock } from '@/lib/blocks/schema'

const question: QuestionWithAnswerData = {
  number: 12,
  type: 'mcq',
  marks: 4,
  negative_marks: 0,
  body: [{ type: 'text', md: 'Which relational algebra expression finds suppliers of both colours?' }] as QuestionWithAnswerData['body'],
  correct_answer: null,
  answer_tolerance: null,
  options: [
    { id: 'a', label: 'A', content: [{ type: 'text', md: 'Join the two selections' }] as never, is_correct: true },
    { id: 'b', label: 'B', content: [{ type: 'text', md: 'Union of the two selections' }] as never, is_correct: false },
  ],
}

const sketch: SketchBlock = {
  type: 'sketch',
  w: 1280,
  h: 720,
  strokes: [{ tool: 'pen', color: '#1d4ed8', size: 5, pts: [100, 100, 50, 300, 120, 50] }],
  card: { kind: 'plain', x: 40, y: 40, w: 640, h: 400 },
  alt: 'Board working for question 12',
}

test('a published drawing that had the question card behind its ink draws the question there, under the ink', () => {
  // eslint-disable-next-line react/no-children-prop
  const html = renderToStaticMarkup(createElement(SketchQuestionProvider, { question, children: createElement(SketchBlockView, { block: sketch }) }))
  assert.match(html, /<foreignObject[^>]*x="40"[^>]*y="40"[^>]*width="640"[^>]*height="400"/)
  assert.match(html, /Which relational algebra expression/)
  // The question comes before the ink in the picture, so it lies beneath it.
  assert.ok(html.indexOf('Which relational algebra expression') < html.indexOf('<path'))
})

test('without a question to draw, the drawing is the ink alone, as before', () => {
  const html = renderToStaticMarkup(createElement(SketchBlockView, { block: sketch }))
  assert.doesNotMatch(html, /foreignObject/)
  assert.match(html, /<path/)
})

test("the teacher's explanation editor draws the question under a board page's ink too, as students will see it", async () => {
  const { ExplanationEditor } = await import('@/components/studio/ExplanationEditor')
  const html = renderToStaticMarkup(
    createElement(ExplanationEditor, {
      items: [{ key: 'k1', block: sketch }],
      onItemsChange: () => {},
      state: 'review',
      reviewNote: null,
      editingName: null,
      dirty: false,
      saving: null,
      error: null,
      notice: null,
      onSave: () => {},
      trusted: false,
      locked: null,
      blocked: null,
      orderVaries: false,
      boardRef: { current: null },
      questionNumber: 12,
      question,
      onActivity: () => {},
    }),
  )
  assert.match(html, /<foreignObject[^>]*x="40"[^>]*y="40"/)
  assert.match(html, /Which relational algebra expression/)
})
