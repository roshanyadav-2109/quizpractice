import { getWeekwiseSubject } from '@/lib/weekwise'
import { shortName } from '@/lib/seo/names'
import { OG_SIZE, OG_TYPE, ogCard } from '@/lib/seo/og'
import { artFor } from '@/lib/art'

export const alt = 'Week-wise important questions for an IIT Madras BS course'
export const size = OG_SIZE
export const contentType = OG_TYPE
export const revalidate = 86400

export default async function Image({ params }: { params: Promise<{ subject: string }> }) {
  const data = await getWeekwiseSubject((await params).subject)
  if (!data) return ogCard({ eyebrow: 'IIT Madras BS degree', title: 'Week-wise important questions' })
  const last = data.weeks[data.weeks.length - 1].weekNo
  return ogCard({
    eyebrow: `IITM BS ${data.subject.name}`,
    art: artFor('subjects', data.subject.slug),
    title: `${shortName(data.subject)} week-wise`,
    subtitle: 'Important questions for every week',
    chips: [last === 1 ? 'Week 1' : `Weeks 1 to ${last}`, 'Worked solutions'],
  })
}
