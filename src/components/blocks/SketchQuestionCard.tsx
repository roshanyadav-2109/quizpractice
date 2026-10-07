'use client'

import { createContext, useContext, type ReactNode } from 'react'
import { QuestionWithAnswer, type QuestionWithAnswerData } from '@/components/question/QuestionWithAnswer'
import type { SketchBlock } from '@/lib/blocks/schema'

/**
 * The question a solution belongs to. A teacher's board drawing may have the question card behind its ink;
 * the card is no stored image, so the page draws the real question there, from this.
 */
const QuestionForSketch = createContext<QuestionWithAnswerData | null>(null)

export function SketchQuestionProvider({ question, children }: { question: QuestionWithAnswerData | null; children: ReactNode }) {
  return <QuestionForSketch.Provider value={question}>{children}</QuestionForSketch.Provider>
}

/** The card was photographed at this width, so the real question is laid out at it and then scaled to the card's place. */
const CARD_WIDTH = 640

/**
 * Inside the drawing's SVG, beneath the ink: the question, where the card sat on the board. Nothing without a
 * question to draw (a page that does not know it, such as a preview), as a drawing without the card was before.
 */
export function SketchQuestionCard({ card }: { card: NonNullable<SketchBlock['card']> }) {
  const question = useContext(QuestionForSketch)
  if (!question) return null
  return (
    <foreignObject x={card.x} y={card.y} width={card.w} height={card.h}>
      <div
        className="bg-white p-5 [&_.overflow-x-auto]:overflow-visible [&_pre]:break-all [&_pre]:whitespace-pre-wrap"
        style={{ width: CARD_WIDTH, transformOrigin: '0 0', transform: `scale(${card.w / CARD_WIDTH})` }}
      >
        <QuestionWithAnswer question={question} showAnswer={card.kind === 'answer'} />
      </div>
    </foreignObject>
  )
}
