import { updateWelcomeAudio } from '@/app/admin/actions'
import { AdminForm, CheckboxField, Field } from '@/components/admin/AdminForm'
import { createClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

const inputDate = (value: string | null) => {
  if (!value) return ''
  const date = new Date(value)
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date)
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`
}

export default async function WelcomeAudioAdminPage() {
  const supabase = await createClient()
  const { data } = await supabase
    .from('site_audio_settings')
    .select('enabled, starts_at, ends_at')
    .eq('id', 1)
    .maybeSingle()

  return (
    <div className="max-w-2xl">
      <div className="mb-6">
        <h2 className="text-[0.9375rem] font-medium text-ink">Welcome audio</h2>
        <p className="mt-1 max-w-[65ch] text-[0.8125rem] text-ink-muted">
          On the first page opened in a browser tab, play the first 24 seconds of the configured YouTube audio.
          If the browser blocks autoplay, the first click or key press in that tab starts it. The player has no visible controls.
        </p>
      </div>

      <div className="border border-rule bg-surface p-4">
        <AdminForm action={updateWelcomeAudio} submitLabel="Save audio settings">
          <CheckboxField label="Enable scheduled welcome audio" name="enabled" defaultChecked={data?.enabled ?? false} />
          <Field label="YouTube video" name="video" defaultValue="https://www.youtube.com/watch?v=qWH6AYyzQJE" hint="Fixed to the requested song; playback ends at 0:24." />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Start (IST)" name="starts_at" type="datetime-local" defaultValue={inputDate(data?.starts_at ?? null)} hint="Blank means active immediately." />
            <Field label="End (IST)" name="ends_at" type="datetime-local" defaultValue={inputDate(data?.ends_at ?? null)} hint="Blank means no automatic end." />
          </div>
        </AdminForm>
      </div>
    </div>
  )
}
