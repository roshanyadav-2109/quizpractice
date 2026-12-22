import { z } from 'zod'

/**
 * Step-by-step help for one question (components/question/GuidedHelp). The student meets one step at a time and a step
 * opens only when the one before it is done: there is no "show everything" and the full answer is never in this help.
 * The written content is prepared ahead of time, so nothing here runs an AI model. Text may hold `code` in backticks.
 */
const option = z.object({
  text: z.string(),
  right: z.boolean().optional(),
  /** Shown when this option is picked: for a wrong one, why it does not work; for the right one, why it does. */
  why: z.string(),
})

const step = z.discriminatedUnion('kind', [
  /** A short question to think about. A wrong pick explains itself and stays; only the right one opens the next step. */
  z.object({ id: z.string(), kind: z.literal('ask'), title: z.string(), prompt: z.string(), options: z.array(option).min(2) }),
  /** A worked example, one frame per press, with the values as they stand: the idea on real numbers, without the code. */
  z.object({
    id: z.string(),
    kind: z.literal('walk'),
    title: z.string(),
    prompt: z.string(),
    frames: z.array(z.object({ say: z.string(), values: z.array(z.tuple([z.string(), z.string()])).optional() })).min(1),
  }),
  /** A small picture to work with. It opens the next step once the student has really used it. */
  z.object({ id: z.string(), kind: z.literal('widget'), title: z.string(), prompt: z.string(), widget: z.enum(['try-roads', 'two-worlds']) }),
  /** Hints that come one at a time, each when asked for, never the whole answer. (`waitSeconds` in older rows is not used.) */
  z.object({ id: z.string(), kind: z.literal('hints'), title: z.string(), prompt: z.string(), hints: z.array(z.string()).min(1), waitSeconds: z.number().optional() }),
])

export type GuideStep = z.infer<typeof step>
export type GuideOption = z.infer<typeof option>

/** The idea of the question in plain words, all at once and without code: the one part a student may read in full. */
const concept = z.object({ kind: z.literal('concept'), paragraphs: z.array(z.string()).min(1) })

/**
 * The long explanation shown under a solution's code (components/question/DetailedSolution): the ideas behind it, the code
 * piece by piece, and the usual mistakes. It belongs to the Solution tab, so it is only ever served with the solution.
 */
const detail = z.object({
  kind: z.literal('detail'),
  concepts: z.array(z.object({ title: z.string(), text: z.string(), example: z.string().optional() })),
  lines: z.array(z.object({ code: z.string(), say: z.string() })).min(1),
  mistakes: z.array(z.string()),
})
export type SolutionDetail = Omit<z.infer<typeof detail>, 'kind'>

/** What the database holds is checked on the way out: a malformed step is dropped, not sent. */
export function parseGuide(raw: unknown): { concept: string[] | null; detail: SolutionDetail | null; steps: GuideStep[] } {
  if (!Array.isArray(raw)) return { concept: null, detail: null, steps: [] }
  let explained: string[] | null = null
  let longer: SolutionDetail | null = null
  const steps: GuideStep[] = []
  for (const item of raw) {
    const c = concept.safeParse(item)
    if (c.success) {
      explained = c.data.paragraphs
      continue
    }
    const d = detail.safeParse(item)
    if (d.success) {
      longer = { concepts: d.data.concepts, lines: d.data.lines, mistakes: d.data.mistakes }
      continue
    }
    const parsed = step.safeParse(item)
    if (parsed.success) steps.push(parsed.data)
  }
  return { concept: explained, detail: longer, steps }
}
