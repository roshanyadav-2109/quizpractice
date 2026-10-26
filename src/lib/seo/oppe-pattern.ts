import 'server-only'
import { contentClient } from '@/lib/supabase/content'
import type { PaperEntry } from './catalogue'
import { typical } from './guide'

/**
 * What an OPPE paper is made of, for the OPPE pages (/oppe and /pyq/<subject>/oppe-1|2): the sections its questions come
 * in, the language they are written in, how many run against test cases, and a paper's size, worked out from
 * the papers themselves. Only names and counts leave this file — never a question's text, tests or answer, so the pages
 * show nothing a paper keeps behind its sign-in.
 */

export interface OppeSection {
  name: string
  questions: number
  /** Of the questions that name their section. */
  share: number
}

/** What students write in an OPPE, as the papers' code questions are set. */
export type OppeLanguage = 'Python' | 'SQL' | 'Python with PostgreSQL' | 'C' | 'Bash' | 'Java'

const LANGUAGE: Record<string, OppeLanguage> = {
  python: 'Python',
  sql: 'SQL',
  'python-pg': 'Python with PostgreSQL',
  c: 'C',
  shell: 'Bash',
  java: 'Java',
}

export interface OppePattern {
  papers: number
  /** Most used first. */
  languages: OppeLanguage[]
  /** Questions that run against test cases on the page, and those of them with hidden test cases too. */
  runnable: number
  hidden: number
  /** A typical paper's questions. */
  questions: number | null
  /**
   * The marks a paper is out of, where every paper states the same; null where they differ (one course's OPPE has been
   * out of 25 in one term and 200 in another) or do not say. No time is given: most papers carry only the site's default.
   */
  marks: number | null
  /** Largest first; empty where too few questions name their section to say how a paper is made up. */
  sections: OppeSection[]
}

/**
 * A section as the papers print it: "OPE SQL Questions" and "SQL Questions" are one section, and so are the two spellings
 * of "I/O based problem solving". A label that only numbers a section ("Section 2", "Problem 3") says nothing, and is left out.
 */
function sectionName(raw: string): string | null {
  const text = raw.replace(/^OPE\s+/i, '').replace(/\s+/g, ' ').trim()
  if (!text || /^(section|problem|part|question|q)\s*\d+$/i.test(text)) return null
  return text
}

export async function oppePattern(papers: PaperEntry[]): Promise<OppePattern> {
  const ids = papers.map((paper) => paper.setId)
  // The API answers at most 1,000 rows at a time: papers in groups of 50, each group read a page at a time.
  type Row = {
    topics: string[] | null
    // One spec per question: an object, or a list of one, as the API embeds it.
    code_specs: { language: string } | { language: string }[] | null
    code_tests: { hidden: boolean }[] | null
  }
  const rows: Row[] = []
  for (let start = 0; start < ids.length; start += 50) {
    for (let from = 0; ; from += 1000) {
      const { data, error } = await contentClient()
        .from('questions')
        .select('id, topics, code_specs(language), code_tests(hidden)')
        .in('set_id', ids.slice(start, start + 50))
        .eq('status', 'published')
        .order('id')
        .range(from, from + 999)
      if (error) throw new Error(`OPPE pattern: ${error.message}`)
      rows.push(...((data ?? []) as typeof rows))
      if (!data || data.length < 1000) break
    }
  }

  const languages = new Map<OppeLanguage, number>()
  let runnable = 0
  let hidden = 0
  for (const row of rows) {
    const spec = Array.isArray(row.code_specs) ? row.code_specs[0] : row.code_specs
    const language = spec ? LANGUAGE[spec.language] : undefined
    if (!language) continue
    languages.set(language, (languages.get(language) ?? 0) + 1)
    const tests = row.code_tests ?? []
    if (tests.length > 0) runnable += 1
    if (tests.some((test) => test.hidden)) hidden += 1
  }

  // Each section under the spelling most of its questions use.
  const sections = new Map<string, { spellings: Map<string, number>; questions: number }>()
  let named = 0
  for (const row of rows) {
    const name = (row.topics ?? []).map(sectionName).find((value): value is string => Boolean(value))
    if (!name) continue
    named += 1
    const entry = sections.get(name.toLowerCase()) ?? { spellings: new Map(), questions: 0 }
    entry.questions += 1
    entry.spellings.set(name, (entry.spellings.get(name) ?? 0) + 1)
    sections.set(name.toLowerCase(), entry)
  }
  // Shown only when most questions name their section: a few named ones would misstate how a paper is made up.
  const shown = rows.length > 0 && named >= rows.length * 0.8
  return {
    papers: papers.length,
    languages: [...languages.entries()].sort((a, b) => b[1] - a[1]).map(([language]) => language),
    runnable,
    hidden,
    questions: typical(papers.map((paper) => paper.questionCount)),
    marks: papers.length > 0 && papers.every((paper) => paper.totalMarks !== null && paper.totalMarks === papers[0].totalMarks)
      ? papers[0].totalMarks
      : null,
    sections: shown
      ? [...sections.values()]
          .map((entry) => ({
            name: [...entry.spellings.entries()].sort((a, b) => b[1] - a[1])[0][0],
            questions: entry.questions,
            share: entry.questions / named,
          }))
          .sort((a, b) => b.questions - a.questions)
      : [],
  }
}
