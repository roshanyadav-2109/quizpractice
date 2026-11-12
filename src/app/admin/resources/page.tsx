import { redirect } from 'next/navigation'
import { getCurrentProfile } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getBrowseTree } from '@/lib/queries'
import { ResourceForm, RemoveResource, type Branch } from './ResourceForm'

export const dynamic = 'force-dynamic'

const CELL = 'px-3 py-2 align-top'

interface Row {
  id: string
  subject_id: string
  title: string
  url: string | null
  file_name: string | null
  file_bytes: number | null
  exam_type: { name: string } | null
}

/**
 * Study resources (src/lib/resources.ts): PDFs or links attached to a subject, for one exam or every exam. Students see
 * them in the left rail of the practice screen: a paper shows its subject's resources for its exam and for every exam,
 * a week-wise paper all of its subject's.
 */
export default async function ResourcesPage() {
  const profile = await getCurrentProfile()
  if (profile?.role !== 'admin') redirect('/admin')

  const admin = createAdminClient()
  const [tree, examsResult, rowsResult] = await Promise.all([
    getBrowseTree(),
    admin.from('exam_types').select('id, name, slug').eq('is_active', true).order('sort_order'),
    admin
      .from('resources')
      .select('id, subject_id, title, url, file_name, file_bytes, exam_type:exam_types(name)')
      .order('created_at', { ascending: false }),
  ])
  const branches: Branch[] = tree.map((program) => ({
    id: program.id,
    name: program.name,
    levels: program.levels.map((level) => ({
      id: level.id,
      name: level.name,
      subjects: level.subjects.map((subject) => ({ id: subject.id, name: subject.name })),
    })),
  }))
  const subjectName = new Map<string, string>()
  for (const branch of branches) for (const level of branch.levels) for (const subject of level.subjects) subjectName.set(subject.id, subject.name)
  const exams = ((examsResult.data ?? []) as { id: string; name: string; slug: string }[]).filter(
    (exam) => exam.slug !== 'weekwise-practice' && exam.slug !== 'important-questions',
  )
  const rows = (rowsResult.data ?? []) as unknown as Row[]

  return (
    <div>
      <div className="mb-4">
        <h2 className="font-medium text-ink">Resources</h2>
        <p className="text-xs text-ink-muted">
          PDFs students open from the left rail of the practice screen. A paper shows its subject&rsquo;s resources for its own exam
          and those for every exam; a week-wise paper shows all of its subject&rsquo;s. Important questions count as their exam
          (Quiz 1, Qualifier), and Quiz 1 and Qualifier share their material: attach it to either one.
        </p>
      </div>

      <ResourceForm branches={branches} exams={exams} />

      <h3 className="mt-6 mb-2 text-[0.8125rem] font-medium text-ink">Attached</h3>
      {rows.length === 0 ? (
        <p className="text-xs text-ink-muted">None yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-[3px] border border-rule">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="bg-surface-2 text-ink-muted">
              <tr>
                {['Subject', 'For', 'Title', 'File', ''].map((head) => (
                  <th key={head} className={`${CELL} font-medium`}>
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className={CELL}>{subjectName.get(row.subject_id) ?? 'Removed subject'}</td>
                  <td className={CELL}>{row.exam_type?.name ?? 'Every exam'}</td>
                  <td className={CELL}>
                    <a
                      href={row.file_name ? `/api/resources/${row.id}` : (row.url ?? '#')}
                      target="_blank"
                      rel="noreferrer"
                      className="underline-offset-2 hover:underline"
                    >
                      {row.title}
                    </a>
                  </td>
                  <td className={`${CELL} text-ink-muted`}>
                    {row.file_name ? `${row.file_name} (${((row.file_bytes ?? 0) / 1048576).toFixed(1)} MB)` : 'Link'}
                  </td>
                  <td className={CELL}>
                    <RemoveResource id={row.id} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
