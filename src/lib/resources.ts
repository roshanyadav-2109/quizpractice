import path from 'node:path'
import { tmpdir } from 'node:os'
import { createAdminClient } from '@/lib/supabase/admin'

/**
 * Study resources (supabase/migrations/0079_resources.sql): PDFs an admin attaches to a subject, for one exam or for
 * every exam of it. The practice screen lists them in its left rail (ExamRunner's ResourcesRail).
 */

export interface ResourceItem {
  id: string
  title: string
  /** Where it opens: our own copy of an uploaded PDF, or the link that was given. */
  href: string
  /** True for an uploaded PDF, which the rail can show in place. */
  inline: boolean
  /** The exam it was attached for, or null for every exam of the subject. */
  exam: string | null
  /** What it is, for its icon: a PDF, a Google Sheet, a Colab notebook, something on Google Drive, or any other file. */
  kind: ResourceKind
  /** Where a PDF downloads from (null for anything else). */
  download: string | null
}

export type ResourceKind = 'pdf' | 'sheet' | 'colab' | 'drive' | 'file'

/** The kind of a linked resource, read from its address. */
export function linkKind(url: string): ResourceKind {
  let host = ''
  let path = ''
  try {
    const parsed = new URL(url)
    host = parsed.hostname.toLowerCase()
    path = parsed.pathname.toLowerCase()
  } catch {
    return 'file'
  }
  if (host === 'colab.research.google.com' || path.endsWith('.ipynb')) return 'colab'
  if (host === 'docs.google.com' && path.startsWith('/spreadsheets')) return 'sheet'
  if (path.endsWith('.pdf')) return 'pdf'
  if (host === 'drive.google.com' || host === 'docs.google.com') return 'drive'
  if (/\.(xlsx?|csv)$/.test(path)) return 'sheet'
  return 'file'
}

export const MAX_RESOURCE_BYTES = 40 * 1024 * 1024

/** Where uploaded PDFs are kept: RESOURCES_DIR, else beside the PDF cache (the server's shared folder), else a temp folder. */
export function resourcesDir(): string {
  if (process.env.RESOURCES_DIR) return process.env.RESOURCES_DIR
  if (process.env.PDF_CACHE_DIR) return path.join(path.dirname(process.env.PDF_CACHE_DIR), 'resources')
  return path.join(tmpdir(), 'quizspace-resources')
}

export function resourcePath(id: string): string {
  return path.join(resourcesDir(), `${id}.pdf`)
}

interface Row {
  id: string
  title: string
  url: string | null
  file_name: string | null
  kind: ResourceKind | null
  exam_type: { name: string } | null
}

/** The id of a single file on Google Drive (drive.google.com/file/d/<id>/...), or null. */
function driveFileId(url: string): string | null {
  const match = /^https:\/\/drive\.google\.com\/file\/d\/([\w-]+)/.exec(url)
  return match ? match[1] : null
}

/** How a row is shown: its kind, where it opens, whether it opens in place, and where a PDF downloads from. */
function present(row: Row): Pick<ResourceItem, 'kind' | 'href' | 'inline' | 'download'> {
  if (row.file_name) return { kind: 'pdf', href: `/api/resources/${row.id}`, inline: true, download: `/api/resources/${row.id}?download=1` }
  const url = row.url as string
  const kind = row.kind ?? linkKind(url)
  const drive = driveFileId(url)
  // A PDF on Google Drive: shown in place through Drive's own preview, and downloaded straight from Drive.
  if (kind === 'pdf' && drive) {
    return {
      kind,
      href: `https://drive.google.com/file/d/${drive}/preview`,
      inline: true,
      download: `https://drive.google.com/uc?export=download&id=${drive}`,
    }
  }
  return { kind, href: url, inline: false, download: kind === 'pdf' ? url : null }
}

/**
 * The resources for a paper. A week-wise paper shows everything attached to its subject. Any other paper shows its
 * subject's resources for its own exam (an important-questions list counts as the exam it prepares for: Quiz 1,
 * Qualifier; Quiz 1 and Qualifier share their material) and those attached for every exam.
 */
export async function resourcesForPaper(subjectId: string, examSlug: string, setCode: string): Promise<ResourceItem[]> {
  try {
    const db = createAdminClient()
    let query = db
      .from('resources')
      .select('id, title, url, file_name, kind, exam_type:exam_types(name)')
      .eq('subject_id', subjectId)
      .order('sort_order')
      .order('created_at')
    if (examSlug !== 'weekwise-practice') {
      const slug = examSlug === 'important-questions' ? setCode : examSlug
      // Quiz 1 and the Qualifier cover the same weeks, so a subject's material for either shows on both.
      const slugs = slug === 'quiz-1' || slug === 'qualifier' ? ['quiz-1', 'qualifier'] : [slug]
      const { data: exams } = await db.from('exam_types').select('id').in('slug', slugs)
      const ids = ((exams ?? []) as { id: string }[]).map((exam) => exam.id)
      query = ids.length ? query.or(`exam_type_id.is.null,exam_type_id.in.(${ids.join(',')})`) : query.is('exam_type_id', null)
    }
    const { data } = await query
    return ((data ?? []) as unknown as Row[]).map((row) => ({
      id: row.id,
      title: row.title,
      exam: row.exam_type?.name ?? null,
      ...present(row),
    }))
  } catch {
    return []
  }
}
