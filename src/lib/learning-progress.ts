import { z } from 'zod'
import type { AnswerResponse } from '@/types/db'

/**
 * A student's place in a paper in learning mode: what they answered, what they flagged, what they have checked against the
 * key, and the question they were on. Saved as they work (src/app/api/learning-progress) and read back when they return.
 */
export interface LearningProgress {
  responses: Record<string, AnswerResponse>
  marked: string[]
  checked: string[]
  /** The number of the question they were on. */
  position: number | null
  updatedAt: string
}

const responseSchema = z.union([
  z.object({ option_ids: z.array(z.string().max(64)).max(32) }),
  z.object({ value: z.string().max(2_000) }),
  z.object({ text: z.string().max(20_000) }),
  z.object({ code: z.string().max(200_000), passed: z.number().int().min(0), total: z.number().int().min(0) }),
])

const ids = z.array(z.string().max(64)).max(1_000)

/** What the browser may send: bounded, so a row cannot grow without limit. */
export const progressBody = z.object({
  setId: z.string().uuid(),
  responses: z.record(z.string().max(64), responseSchema).refine((value) => Object.keys(value).length <= 1_000),
  marked: ids,
  checked: ids,
  position: z.number().int().min(1).max(10_000).nullable(),
})

export type ProgressBody = z.infer<typeof progressBody>

/** A saved row as the runner takes it; anything unreadable is dropped rather than trusted. */
export function parseProgress(row: {
  responses: unknown
  marked: unknown
  checked: unknown
  position: number | null
  updated_at: string
}): LearningProgress {
  const responses = z.record(z.string(), responseSchema).safeParse(row.responses)
  const marked = ids.safeParse(row.marked)
  const checked = ids.safeParse(row.checked)
  return {
    responses: responses.success ? (responses.data as Record<string, AnswerResponse>) : {},
    marked: marked.success ? marked.data : [],
    checked: checked.success ? checked.data : [],
    position: row.position,
    updatedAt: row.updated_at,
  }
}
