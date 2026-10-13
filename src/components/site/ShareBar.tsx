'use client'

import { useEffect, useRef, useState } from 'react'
import { Export } from '@/components/ui/icons'
import { SocialLogo } from '@/components/site/SocialLogo'
import { sendShare } from '@/components/site/ShareTracker'
import { deviceId } from '@/lib/device-id'
import { SITE } from '@/lib/seo/site'
import { makeShareCode, withShareCode, type ShareChannel } from '@/lib/share/code'

/** What is shared: an address, and a line to go with it where the app takes one. */
interface Target {
  url: string
  text: string | null
}

/** The site's own address for a path: the canonical link's origin, so a local copy still shares the real site's form. */
function absolute(href: string): string {
  const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href
  return new URL(href, canonical || window.location.origin).toString()
}

/** The page itself: its canonical address and its heading. Read when a button is pressed. */
function pageTarget(): Target {
  const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href
  const url = canonical || `${window.location.origin}${window.location.pathname}`
  const heading = document.querySelector('h1')?.textContent?.replace(/\s+/g, ' ').trim() || document.title
  return { url, text: heading }
}

/**
 * Every press makes a link of its own: the address plus ?s=<code>, the code noted on the server with who shared it
 * and how. Whoever arrives through it, signs in and opens papers is then traced back to this share (/admin/shares).
 */
function tracked(url: string): { link: string; record: (channel: ShareChannel) => void } {
  const code = makeShareCode()
  return {
    link: withShareCode(url, code),
    record: (channel) => sendShare({ type: 'link', code, channel, path: new URL(url).pathname, device: deviceId() }),
  }
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

/**
 * Share a page: one button for the phone's own share sheet (or copying the link where there is none), and one each
 * for WhatsApp, Telegram and Discord. Each sends the page's address; the preview a chat shows (title, line and
 * picture) comes from the page's own Open Graph card, so nothing else needs sending.
 *
 * Discord has no way to open a message with text already in it, so its button copies the link and opens Discord,
 * where pasting it shows the preview.
 *
 * `page` sits beside a page's title, with the word Share on wide screens; `card` sits in a paper's card and is the
 * share button alone, with no word: the phone's share sheet, or the link copied.
 */
function ShareButtons({ target, variant, label }: { target: () => Target; variant: 'page' | 'card'; label: string }) {
  const [note, setNote] = useState<string | null>(null)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  function say(text: string) {
    setNote(text)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setNote(null), 3500)
  }

  async function share() {
    const { url, text } = target()
    const { link, record } = tracked(url)
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ url: link, ...(text ? { title: text, text: `${text} on ${SITE.shortName}` } : {}) })
        record('native')
        return
      } catch (error) {
        // Closing the sheet is not a failure, and nothing was shared; anything else falls back to copying.
        if (error instanceof DOMException && error.name === 'AbortError') return
      }
    }
    const copied = await copy(link)
    if (copied) record('copy')
    say(copied ? 'Link copied' : 'Could not copy the link')
  }

  function whatsapp() {
    const { url, text } = target()
    const { link, record } = tracked(url)
    record('whatsapp')
    const message = text ? `${text}\n${link}` : link
    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer')
  }

  function telegram() {
    const { url, text } = target()
    const { link, record } = tracked(url)
    record('telegram')
    const line = text ? `&text=${encodeURIComponent(text)}` : ''
    window.open(`https://t.me/share/url?url=${encodeURIComponent(link)}${line}`, '_blank', 'noopener,noreferrer')
  }

  async function discord() {
    const { url } = target()
    const { link, record } = tracked(url)
    const copied = await copy(link)
    if (copied) record('discord')
    say(copied ? 'Link copied. Paste it in a Discord chat' : 'Could not copy the link')
    if (copied) window.open('https://discord.com/channels/@me', '_blank', 'noopener,noreferrer')
  }

  const card = variant === 'card'
  const box = card ? 'h-8 w-8' : 'h-9 w-9'
  // The three apps are their logos alone, with no box around them; only Share has an outline.
  const app = `flex ${box} shrink-0 items-center justify-center rounded-control transition-transform hover:scale-110`
  const shareButton = card
    ? `flex ${box} shrink-0 items-center justify-center rounded-control border border-rule bg-surface text-ink transition-colors hover:border-rule-strong hover:bg-surface-2`
    : 'inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-control border border-rule bg-surface text-ui text-ink transition-colors hover:border-rule-strong hover:bg-surface-2 max-sm:w-9 sm:px-3'

  return (
    <div className="relative flex items-center gap-2" aria-label={label} role="group">
      <button type="button" onClick={() => void share()} className={shareButton} aria-label={label} title={label}>
        <Export size={16} aria-hidden="true" />
        {card ? null : <span className="max-sm:sr-only">Share</span>}
      </button>
      {card ? null : (
        <>
          <button type="button" onClick={whatsapp} className={app} aria-label="Share on WhatsApp" title="Share on WhatsApp">
            <SocialLogo network="whatsapp" size={24} />
          </button>
          <button type="button" onClick={telegram} className={app} aria-label="Share on Telegram" title="Share on Telegram">
            <SocialLogo network="telegram" size={24} />
          </button>
          <button
            type="button"
            onClick={() => void discord()}
            className={app}
            aria-label="Share on Discord (copies the link)"
            title="Share on Discord: copies the link"
          >
            <SocialLogo network="discord" size={24} />
          </button>
        </>
      )}
      {/* Said briefly above the buttons, so it never pushes the card or the title around. */}
      <span
        aria-live="polite"
        className="pointer-events-none absolute right-0 bottom-full z-20 mb-1.5 rounded-control bg-ink px-2 py-1 text-micro whitespace-nowrap text-surface empty:hidden"
      >
        {note}
      </span>
    </div>
  )
}

/** Beside a page's title: share the page. */
export function ShareBar() {
  return <ShareButtons target={pageTarget} variant="page" label="Share this page" />
}

/** In a paper's card: share that paper's page. The chat's preview carries its full title. */
export function CardShare({ href }: { href: string }) {
  return <ShareButtons target={() => ({ url: absolute(href), text: null })} variant="card" label="Share this paper" />
}
