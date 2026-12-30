/* eslint-disable @next/next/no-img-element -- small finished files, served as they are */
import type { CSSProperties, ReactNode } from 'react'
import { ArrowRight } from '@/components/ui/icons'
import { sponsorsFor, type Sponsor } from '@/lib/sponsors'
import { PanIITOdishaAd, type AdSize } from './PanIITOdishaAd'
import { SponsorStage } from './SponsorStage'

/**
 * The spaces for our own advertisers and sponsors (src/lib/sponsors.ts), always marked "Sponsored". Each draws nothing
 * when nobody has taken it. Nothing pops up, covers a question or follows the reader down the page.
 *
 * Built so that search ranking is not touched: links are rel="sponsored nofollow", the words are kept out of Google's
 * snippets (data-nosnippet) and are never headings, and every space has its height before the picture arrives. All
 * movement is CSS, and stops for anyone who asked their device for less of it. The only script (SponsorStage.tsx) starts
 * an ad when it comes into view, closes the ones inside a paper, and records who saw, pressed or closed it.
 */

type BannerPlace = 'home-top' | 'home-large' | 'papers-top' | 'exam-top' | 'paper-side' | 'paper-between'

/** The shape a finished banner is held to while it loads. */
const SHAPE: Record<BannerPlace, string> = {
  'home-top': 'aspect-[320/180] sm:aspect-[970/160]',
  'home-large': 'aspect-[300/250] sm:aspect-[970/250]',
  'papers-top': 'aspect-[320/100] sm:aspect-[970/90]',
  'exam-top': 'aspect-[320/100] sm:aspect-[970/90]',
  'paper-side': 'aspect-[300/250]',
  'paper-between': 'aspect-[320/100] sm:aspect-[970/90]',
}

const SIZE: Record<BannerPlace, AdSize> = {
  'home-top': 'top',
  'home-large': 'strip',
  'papers-top': 'strip',
  'exam-top': 'strip',
  'paper-side': 'box',
  'paper-between': 'strip',
}

function SponsorLink({
  sponsor,
  className,
  style,
  children,
}: {
  sponsor: Sponsor
  className: string
  style?: CSSProperties
  children: ReactNode
}) {
  return (
    <a href={sponsor.href} target="_blank" rel="sponsored nofollow noopener" className={className} style={style}>
      {children}
    </a>
  )
}

/** The brand's two colours, for everything inside its ad. The same in light and dark mode: they are the brand's. */
function colours(sponsor: Sponsor): CSSProperties {
  return { backgroundColor: sponsor.ground ?? '#0c0a09', color: sponsor.ink ?? '#ffffff' }
}

const FRAME = 'group relative isolate overflow-hidden rounded-card'
const ART =
  'pointer-events-none absolute -z-10 max-w-none transition-transform duration-700 ease-out motion-safe:group-hover:-translate-y-1.5 motion-safe:group-hover:scale-[1.04]'

function Mark({ sponsor }: { sponsor: Sponsor }) {
  return <span className="block text-micro opacity-75">Sponsored · {sponsor.name}</span>
}

function Action({ sponsor, className = '' }: { sponsor: Sponsor; className?: string }) {
  if (!sponsor.action) return null
  return (
    <span
      className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-control px-3.5 text-meta font-medium ${className}`}
      style={{ backgroundColor: sponsor.ink ?? '#ffffff', color: sponsor.ground ?? '#0c0a09' }}
    >
      {sponsor.action}
      <ArrowRight size={14} aria-hidden="true" className="transition-transform duration-300 motion-safe:group-hover:translate-x-1" />
    </span>
  )
}

/** One space across the page, or beside a paper. */
export function SponsorBanner({ place, className = '' }: { place: BannerPlace; className?: string }) {
  const sponsor = sponsorsFor(place)[0]
  if (!sponsor) return null
  return (
    <SponsorStage sponsor={sponsor.id} place={place} closable={place === 'paper-side' || place === 'paper-between'} className={className}>
      {sponsor.design ? (
        <PanIITOdishaAd size={SIZE[place]} href={sponsor.href} />
      ) : sponsor.banner ? (
        <Finished sponsor={sponsor} place={place} />
      ) : place === 'home-top' ? (
        <Top sponsor={sponsor} />
      ) : place === 'home-large' ? (
        <Large sponsor={sponsor} />
      ) : place === 'paper-side' ? (
        <Box sponsor={sponsor} />
      ) : (
        <Strip sponsor={sponsor} />
      )}
    </SponsorStage>
  )
}

function Finished({ sponsor, place }: { sponsor: Sponsor; place: BannerPlace }) {
  return (
    <SponsorLink sponsor={sponsor} className={`${FRAME} block bg-surface-2 ${SHAPE[place]}`}>
      <picture>
        {sponsor.phoneBanner ? <source media="(max-width: 639px)" srcSet={sponsor.phoneBanner} /> : null}
        <img src={sponsor.banner} alt={sponsor.title ?? sponsor.name} loading="lazy" className="h-full w-full object-cover" />
      </picture>
      <span className="absolute top-2 left-2 rounded-md bg-black/70 px-1.5 py-0.5 text-micro text-white">Sponsored</span>
    </SponsorLink>
  )
}

/** The first ad of the home page: a scene the width of the page, with something crossing it (.sponsor-cross, globals.css). */
function Top({ sponsor }: { sponsor: Sponsor }) {
  return (
    <SponsorLink sponsor={sponsor} className={`${FRAME} @container block h-[13.5rem] sm:h-[13rem]`} style={colours(sponsor)}>
      {sponsor.scene ? <img src={sponsor.scene} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover object-[79%_100%]" /> : null}
      {sponsor.moving ? <img src={sponsor.moving} alt="" className="sponsor-cross absolute bottom-3 left-0 -z-10 h-9 w-auto max-w-none sm:h-12" /> : null}
      <span className="flex h-full flex-col items-start px-5 pt-5 sm:flex-row sm:justify-between sm:gap-6 sm:px-8 sm:pt-7">
        <span className="min-w-0">
          <Mark sponsor={sponsor} />
          <span className="mt-1 block text-[1.625rem] leading-[1.12] font-medium text-balance sm:text-[2.375rem]">{sponsor.title}</span>
          {sponsor.text ? <span className="mt-1 block text-body max-sm:hidden">{sponsor.text}</span> : null}
        </span>
        <Action sponsor={sponsor} className="mt-3 sm:mt-5 sm:!h-11 sm:!px-5 sm:!text-ui" />
      </span>
      {sponsor.art ? <img src={sponsor.art} alt="" className={`${ART} right-6 bottom-0 h-[80%] w-auto`} /> : null}
    </SponsorLink>
  )
}

function Large({ sponsor }: { sponsor: Sponsor }) {
  return (
    <SponsorLink sponsor={sponsor} className={`${FRAME} block h-[25rem] sm:h-[19rem]`} style={colours(sponsor)}>
      <span className="flex h-full flex-col items-start p-6 sm:max-w-[56%] sm:p-10">
        <Mark sponsor={sponsor} />
        <span className="mt-3 block text-[1.75rem] leading-[1.12] font-medium text-balance sm:mt-auto sm:text-[2.5rem]">{sponsor.title}</span>
        {sponsor.text ? <span className="mt-2 block text-body opacity-85">{sponsor.text}</span> : null}
        <Action sponsor={sponsor} className="mt-5 sm:mb-auto" />
      </span>
      {sponsor.art ? (
        <img
          src={sponsor.art}
          alt=""
          loading="lazy"
          className={`${ART} right-1/2 bottom-[-1.5rem] h-[13rem] w-auto translate-x-1/2 sm:right-8 sm:bottom-[-1rem] sm:h-[19rem] sm:translate-x-0 lg:right-16`}
        />
      ) : null}
    </SponsorLink>
  )
}

function Strip({ sponsor }: { sponsor: Sponsor }) {
  return (
    <SponsorLink sponsor={sponsor} className={`${FRAME} flex h-28 items-center gap-6 pr-5 pl-5 sm:pl-7`} style={colours(sponsor)}>
      <span className="min-w-0 max-sm:max-w-[62%]">
        <Mark sponsor={sponsor} />
        <span className="mt-1 block text-[1.0625rem] leading-tight font-medium text-balance sm:text-[1.5rem]">{sponsor.title}</span>
        {sponsor.text ? <span className="mt-0.5 block text-meta opacity-85 max-sm:hidden">{sponsor.text}</span> : null}
      </span>
      <Action sponsor={sponsor} className="ml-auto max-sm:hidden" />
      {sponsor.art ? (
        <img src={sponsor.art} alt="" loading="lazy" className={`${ART} right-[-1.5rem] bottom-0 h-24 w-auto sm:right-52 sm:h-28 lg:right-64`} />
      ) : null}
    </SponsorLink>
  )
}

function Box({ sponsor }: { sponsor: Sponsor }) {
  return (
    <SponsorLink sponsor={sponsor} className={`${FRAME} block h-[17rem]`} style={colours(sponsor)}>
      <span className="flex h-full flex-col items-start p-4">
        <Mark sponsor={sponsor} />
        <span className="mt-1 block text-[1.25rem] leading-tight font-medium text-balance">{sponsor.title}</span>
        <Action sponsor={sponsor} className="mt-3" />
      </span>
      {sponsor.art ? <img src={sponsor.art} alt="" loading="lazy" className={`${ART} right-[-0.75rem] bottom-[-1.25rem] h-[10rem] w-auto`} /> : null}
    </SponsorLink>
  )
}

/** The size of a paper's card in a list. */
function Card({ sponsor, place, className = '' }: { sponsor: Sponsor; place: 'papers-card' | 'solve-side'; className?: string }) {
  const stage = { sponsor: sponsor.id, place, closable: place === 'solve-side', className: 'h-full' }
  if (sponsor.design) {
    return (
      <SponsorStage {...stage}>
        <PanIITOdishaAd size="card" href={sponsor.href} />
      </SponsorStage>
    )
  }
  return (
    <SponsorStage {...stage}>
      <SponsorLink sponsor={sponsor} className={`${FRAME} flex h-full min-h-[9.5rem] flex-col items-start p-4 sm:min-h-[8.5rem] ${className}`} style={colours(sponsor)}>
        <Mark sponsor={sponsor} />
        <span className="mt-1 block max-w-[62%] text-[1.1875rem] leading-tight font-medium text-balance">{sponsor.title}</span>
        <Action sponsor={sponsor} className="mt-auto !h-8 !px-3" />
        {sponsor.art ? <img src={sponsor.art} alt="" loading="lazy" className={`${ART} right-3 bottom-1 h-[6.75rem] w-auto`} /> : null}
      </SponsorLink>
    </SponsorStage>
  )
}

/** One item of the paper list, among the paper cards. */
export function SponsorCard({ sponsor }: { sponsor: Sponsor }) {
  return (
    <li>
      <Card sponsor={sponsor} place="papers-card" />
    </li>
  )
}

/** What the solving screen shows, drawn here and handed to it: one beside the question, and the ones that take turns under it. */
export interface SolvingSponsors {
  side: ReactNode
  under: ReactNode[]
}

export function solvingSponsors(): SolvingSponsors {
  const side = sponsorsFor('solve-side')[0]
  return {
    side: side ? <Card sponsor={side} place="solve-side" className="sm:!min-h-[10rem]" /> : null,
    under: sponsorsFor('solve-under').map((sponsor) => (
      <SponsorStage key={sponsor.id} sponsor={sponsor.id} place="solve-under" closable>
        {sponsor.design ? <PanIITOdishaAd size="strip" href={sponsor.href} /> : <Strip sponsor={sponsor} />}
      </SponsorStage>
    )),
  }
}

/** The sponsors of the site, by logo and name, in one row. */
export function SponsorRow({ className = '' }: { className?: string }) {
  const sponsors = sponsorsFor('home-row')
  if (sponsors.length === 0) return null
  return (
    <section aria-label="Our sponsors" data-nosnippet="" className={className}>
      <p className="mb-4 text-center text-meta text-ink-faint">Our sponsors</p>
      <ul className="flex flex-wrap items-center justify-center gap-x-12 gap-y-5 max-sm:grid max-sm:grid-cols-2 max-sm:justify-items-center max-sm:gap-x-4">
        {sponsors.map((sponsor) => (
          <li key={sponsor.name}>
            <SponsorLink
              sponsor={sponsor}
              className="flex items-center gap-2.5 text-card font-medium text-ink-muted transition-colors hover:text-ink"
            >
              {sponsor.logo ? <img src={sponsor.logo} alt="" width={32} height={32} loading="lazy" className="h-8 w-auto" /> : null}
              {sponsor.name}
            </SponsorLink>
          </li>
        ))}
      </ul>
    </section>
  )
}
