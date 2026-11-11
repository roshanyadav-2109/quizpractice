import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { ImageResponse } from 'next/og'
import { ORIGIN, SITE } from './site'

/**
 * The card a shared link unfolds into: in WhatsApp and Telegram groups, on X and LinkedIn, and in an assistant's link
 * preview. One layout for every page, in the site's own look: the QuizSpacee logo as in the navbar (the magnifier as the
 * Q), what the page is in a few large words, its numbers, the address, and the page's own art (a subject's, an exam's,
 * the panda on the home page) in a soft circle at the right.
 */

export const OG_SIZE = { width: 1200, height: 630 }
export const OG_TYPE = 'image/png'

const INK = '#0c0a09'
const MUTED = '#57534e'
const ACCENT = '#1d4ed8'
const ACCENT_SOFT = '#eef2ff'
const RULE = '#e7e5e4'

/** A picture from public/, as a data URI the renderer can draw. PNG only (the renderer cannot read WebP); null if missing. */
async function picture(src: string | null | undefined): Promise<string | null> {
  if (!src || !src.endsWith('.png')) return null
  try {
    const file = await readFile(path.join(process.cwd(), 'public', src.replace(/^\//, '')))
    return `data:image/png;base64,${file.toString('base64')}`
  } catch {
    return null
  }
}

export async function ogCard({
  eyebrow,
  title,
  subtitle,
  chips = [],
  art,
}: {
  eyebrow: string
  title: string
  subtitle?: string
  chips?: string[]
  /** The page's own picture, a PNG under public/ ("/art/subjects/maths-1.png"). */
  art?: string | null
}): Promise<ImageResponse> {
  const [mark, publisher, artImage] = await Promise.all([
    picture('/brand/quizspace-mark.png'),
    picture('/brand/unknown-iitians.png'),
    picture(art ?? '/brand/og-panda.png'),
  ])
  const size = title.length > 40 ? 60 : title.length > 26 ? 72 : 84

  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', background: '#ffffff', fontFamily: 'sans-serif' }}>
        <div style={{ display: 'flex', flex: 1, padding: '56px 64px 40px 72px' }}>
          {/* The words */}
          <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', width: 760 }}>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {/* The logo, as the navbar draws it: the magnifier is the Q */}
              <div style={{ display: 'flex', alignItems: 'center' }}>
                {mark ? <img src={mark} width={60} height={60} style={{ width: 60, height: 60 }} /> : null}
                <div style={{ display: 'flex', fontSize: 44, fontWeight: 700, color: INK, letterSpacing: -1, marginLeft: mark ? 2 : 0 }}>
                  {mark ? 'uizSpacee' : 'QuizSpacee'}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', marginTop: 10, fontSize: 22, color: MUTED }}>
                A product by
                {publisher ? (
                  <img src={publisher} width={28} height={28} style={{ width: 28, height: 28, borderRadius: 999, marginLeft: 10, marginRight: 8 }} />
                ) : (
                  ' '
                )}
                <span style={{ color: INK, fontWeight: 600 }}>{SITE.publisher}</span>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'flex', fontSize: 28, color: ACCENT, fontWeight: 600, marginBottom: 12 }}>{eyebrow}</div>
              <div style={{ display: 'flex', fontSize: size, lineHeight: 1.06, color: INK, fontWeight: 700, letterSpacing: -2 }}>{title}</div>
              {subtitle ? <div style={{ display: 'flex', fontSize: 30, color: MUTED, marginTop: 16 }}>{subtitle}</div> : null}
            </div>

            <div style={{ display: 'flex', gap: 12 }}>
              {chips.slice(0, 3).map((chip) => (
                <div
                  key={chip}
                  style={{
                    display: 'flex',
                    fontSize: 24,
                    color: INK,
                    background: '#ffffff',
                    border: `2px solid ${RULE}`,
                    borderRadius: 999,
                    padding: '8px 20px',
                  }}
                >
                  {chip}
                </div>
              ))}
            </div>
          </div>

          {/* The page's own art, in a soft circle */}
          <div style={{ display: 'flex', flex: 1, flexDirection: 'column', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', fontSize: 26, fontWeight: 600, color: ACCENT, alignSelf: 'flex-end' }}>{new URL(ORIGIN).host}</div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 300,
                height: 300,
                borderRadius: 999,
                background: ACCENT_SOFT,
                marginBottom: 20,
              }}
            >
              {artImage ? <img src={artImage} width={220} height={220} style={{ width: 220, height: 220, objectFit: 'contain' }} /> : null}
            </div>
          </div>
        </div>
        {/* The site's blue, along the foot */}
        <div style={{ display: 'flex', height: 14, background: ACCENT }} />
      </div>
    ),
    OG_SIZE,
  )
}
