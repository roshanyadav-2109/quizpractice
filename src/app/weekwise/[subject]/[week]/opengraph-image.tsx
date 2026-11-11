import { getWeekwiseSubject, weekFromParam } from '@/lib/weekwise'
import { shortName } from '@/lib/seo/names'
import { OG_SIZE, OG_TYPE, ogCard } from '@/lib/seo/og'
import { artFor } from '@/lib/art'

export const alt = 'Important questions for a week of an IIT Madras BS course'
export const size = OG_SIZE
export const contentType = OG_TYPE
export const revalidate = 86400

export default async function Image({ params }: { params: Promise<{ subject: string; week: string }> }) {
  const { subject, week } = await params
  const weekNo = weekFromParam(week)
  const data = weekNo ? await getWeekwiseSubject(subject) : null
  const entry = data?.weeks.find((item) => item.weekNo === weekNo)
  if (!data || !entry) return ogCard({ eyebrow: 'IIT Madras BS degree', title: 'Week-wise important questions' })
  const short = shortName(data.subject)
  return ogCard({
    eyebrow: `IITM BS ${data.subject.name}`,
    art: artFor('subjects', data.subject.slug),
    title: `${short} Week ${entry.weekNo}`,
    subtitle: entry.topic,
    chips: ['Important questions', 'Worked solutions'],
  })
}
