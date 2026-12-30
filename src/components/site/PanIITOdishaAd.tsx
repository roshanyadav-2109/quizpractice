/* eslint-disable @next/next/no-img-element -- small finished files, served as they are */
import type { CSSProperties, ReactNode } from 'react'
import { Poppins } from 'next/font/google'
import { ArrowRight, ForkKnife, MapPin } from '@/components/ui/icons'

/**
 * PanIIT Odisha Summit 2027, Bhubaneswar, 9 January 2027: the organisers' poster, made to fit each of our ad spaces.
 * Facts, logo and wheel are theirs (odisha.paniit.org: media page and brochure); the logo is never recoloured or
 * stretched, as they ask. The link, the places and the last day are in src/lib/sponsors.ts.
 */

const poppins = Poppins({ subsets: ['latin', 'latin-ext'], weight: ['400', '500', '700'], display: 'swap', preload: false })

export type AdSize = 'top' | 'large' | 'strip' | 'card' | 'box'

const NAVY = '#012a6c'
const SKY = '#62c8f2'
const ORANGE = '#d9500f'

/** What attendees who register from Quiz Space pay with the organisers' code, and the price without it. The organisers' offer, as the owner gave it: nothing is added to it. */
const PRICE = '₹499'
const FULL_PRICE = '₹1,499'
const OFF = '₹1,000 off'
const WHO = 'For attendees who register from Quizspacee'
const CODE = 'STARTUP1000'
const MEALS = 'Lunch and dinner at Mayfair included'

const EVENT_DAY = Date.UTC(2027, 0, 9)
const istDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' })

/** "11 days to go", counted in Indian days. */
function daysToGo(): string {
  const days = Math.round((EVENT_DAY - Date.parse(`${istDay.format(new Date())}T00:00:00Z`)) / 86_400_000)
  return days > 1 ? `${days} days to go` : days === 1 ? 'Tomorrow' : 'Today'
}

const HEIGHT: Record<AdSize, string> = {
  top: 'h-[14.25rem] sm:h-[16.5rem]',
  large: 'sm:h-[27rem]',
  strip: 'h-[9.5rem] sm:h-28',
  card: 'h-full min-h-[9.5rem] sm:min-h-[8.5rem]',
  box: 'h-[18rem]',
}

export function PanIITOdishaAd({ size, href }: { size: AdSize; href: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="sponsored nofollow noopener"
      className={`${poppins.className} group @container relative isolate block overflow-hidden rounded-card text-white ${HEIGHT[size]}`}
      style={{ backgroundColor: NAVY }}
    >
      {size === 'top' ? <Top /> : size === 'large' ? <Large /> : size === 'strip' ? <Strip /> : size === 'card' ? <Card /> : <Box />}
    </a>
  )
}

function Logo({ className }: { className: string }) {
  return (
    <img
      src="/partners/paniit-odisha-logo.webp"
      alt="PanIIT Odisha Summit 2027"
      width={480}
      height={157}
      className={`w-auto ${className}`}
    />
  )
}

/** The Konark wheel of the poster, rising from the bottom edge and fading into the blue on both sides. */
function Wheel({ className }: { className: string }) {
  return (
    <img
      src="/partners/paniit-odisha-wheel.webp"
      alt=""
      width={1040}
      height={581}
      className={`pointer-events-none absolute -z-10 h-auto max-w-none transition-transform duration-700 ease-out motion-safe:group-hover:-translate-y-1.5 ${className}`}
      style={{ maskImage: 'linear-gradient(90deg, transparent 0, #000 26%, #000 80%, transparent 100%)' }}
    />
  )
}

/** The organisers' line drawing of the wheel, turning slowly behind everything. */
function TurningWheel({ className }: { className: string }) {
  return (
    <img
      src="/partners/paniit-odisha-wheel-line.svg"
      alt=""
      width={600}
      height={600}
      className={`pointer-events-none absolute -z-20 max-w-none opacity-20 motion-safe:animate-[spin_90s_linear_infinite] ${className}`}
    />
  )
}

/** Whose ad it is, on a gold plate: "Sponsored", then the name. A soft shine passes over it once (.ad-shine, globals.css). */
function Sponsored({ className }: { className: string }) {
  return (
    <span
      className={`relative inline-flex w-fit shrink-0 items-stretch overflow-hidden rounded-[7px] leading-none font-bold whitespace-nowrap shadow-[0_2px_10px_rgb(0_0_0/0.35)] ${className}`}
    >
      <span
        className="flex items-center px-2 py-[0.45em] tracking-[0.01em]"
        style={{ color: '#1d1503', background: 'linear-gradient(180deg, #ffe9ad 0%, #f6c95a 48%, #dfa032 100%)' }}
      >
        Sponsored
      </span>
      <span className="flex items-center rounded-r-[7px] border border-l-0 border-[#f0c258] bg-[#011b48] px-2 text-[#ffe7ab]">
        PanIIT Alumni India
      </span>
      <span aria-hidden="true" className="ad-shine absolute inset-y-0 left-0 w-10" />
    </span>
  )
}

function Register({ className = '' }: { className?: string }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-2 rounded-control font-bold whitespace-nowrap text-white ${className}`}
      style={{ backgroundColor: ORANGE }}
    >
      Register
      <ArrowRight size={15} aria-hidden="true" className="transition-transform duration-300 motion-safe:group-hover:translate-x-1" />
    </span>
  )
}

/** The price with the code, and the one it replaces. The size comes from the line it stands in. */
function Price() {
  return (
    <span className="whitespace-nowrap">
      <span style={{ color: '#ffd467' }}>{PRICE}</span>
      <s className="ml-[0.4em] text-[max(0.6em,0.8125rem)] font-medium text-white/85">{FULL_PRICE}</s>
    </span>
  )
}

/** The code, as a coupon: white and sky, so it is neither the gold plate nor the button. A shine passes over it once. */
function Coupon({ className = '' }: { className?: string }) {
  return (
    <span
      className={`relative inline-flex w-fit shrink-0 items-stretch overflow-hidden rounded-[7px] leading-none whitespace-nowrap shadow-[0_2px_12px_rgb(0_0_0/0.35)] ${className}`}
      style={{ color: NAVY }}
    >
      <span className="flex items-center gap-[0.4em] bg-white px-[0.7em] py-[0.5em] font-medium">
        Code <span className="font-bold tracking-[0.03em]">{CODE}</span>
      </span>
      <span className="flex items-center border-l-2 border-dashed px-[0.7em] font-bold" style={{ backgroundColor: SKY, borderColor: NAVY }}>
        {OFF}
      </span>
      <span aria-hidden="true" className="ad-shine absolute inset-y-0 left-0 w-10" style={{ animationDelay: '7.9s' }} />
    </span>
  )
}

/** The poster's date: the day large, a rule, then the month, the year and the weekday. */
function DateBlock({ large = false }: { large?: boolean }) {
  return (
    <span className="flex items-center gap-4">
      <span className={`leading-[0.8] font-bold ${large ? 'text-[5.5rem]' : 'text-[4.5rem]'}`}>09</span>
      <span aria-hidden="true" className="w-0.5 self-stretch" style={{ backgroundColor: SKY }} />
      <span className={`block font-bold ${large ? 'text-[1.75rem]' : 'text-[1.4375rem]'} leading-[1.08]`}>
        <span className="block" style={{ color: SKY }}>
          JANUARY
        </span>
        <span className="block">2027</span>
        <span className="mt-1 block text-micro font-medium tracking-[0.16em]">SATURDAY</span>
      </span>
    </span>
  )
}

function Venue({ className = '' }: { className?: string }) {
  return (
    <span className={`flex items-center gap-1.5 font-medium ${className}`} style={{ color: SKY }}>
      <MapPin size={18} weight="fill" aria-hidden="true" className="shrink-0" />
      Mayfair Sanctuary, Bhubaneswar
    </span>
  )
}

/** One line of the opening: its words rise in turn, then the line leaves (.ad-line and .ad-word, globals.css). */
function Line({ at, until, className, children }: { at: number; until: number; className: string; children: string }) {
  return (
    <span className={`ad-line absolute font-bold text-balance ${className}`} style={{ '--until': `${until}s` } as CSSProperties}>
      {children.split(' ').map((word, i) => (
        <span key={i}>
          <span className="ad-word inline-block" style={{ '--at': `${(at + i * 0.09).toFixed(2)}s` } as CSSProperties}>
            {word}
          </span>{' '}
        </span>
      ))}
    </span>
  )
}

/** The two questions every size opens with. The offer follows at 6 seconds. */
function Questions({ className }: { className: string }) {
  return (
    <>
      <Line at={0.3} until={2.5} className={className}>
        Are you from Bhubaneswar?
      </Line>
      <Line at={2.8} until={5.7} className={className}>
        Want to meet the IITians who are building India?
      </Line>
    </>
  )
}

function Reveal({ at, className = '', children }: { at: number; className?: string; children: ReactNode }) {
  return (
    <span className={`ad-reveal block ${className}`} style={{ '--at': `${at}s` } as CSSProperties}>
      {children}
    </span>
  )
}

/** Opens with two questions, then the event, and last the meals. Plays once and rests on the whole offer. */
function Top() {
  return (
    <>
      <TurningWheel className="-top-28 left-[34%] h-[34rem] w-[34rem] max-lg:hidden" />
      <span className="ad-wheel absolute inset-0 -z-10">
        <Wheel className="-right-20 bottom-[-6.5rem] w-[16rem] sm:w-[24rem] lg:right-auto lg:bottom-[-2.5rem] lg:left-[56%] lg:w-[19rem] lg:-translate-x-1/2 xl:bottom-[-3rem] xl:w-[29rem]" />
      </span>
      <span className="absolute top-3.5 left-4 sm:top-6 sm:left-9">
        <Sponsored className="text-meta sm:text-ui" />
      </span>
      <Questions className="inset-x-4 top-[3.25rem] text-[1.625rem] leading-[1.18] sm:inset-x-9 sm:top-[5.25rem] sm:max-w-[21ch] sm:text-[2.25rem] sm:leading-[1.14] lg:text-[2.5rem]" />
      <TopOnPhone />
      <span className="hidden h-full items-center justify-between px-9 pt-6 pb-6 lg:flex">
        <span className="block min-w-0 pt-7">
          <Reveal at={6}>
            <Logo className="h-13" />
          </Reveal>
          <Reveal at={6.9} className="mt-3">
            <span className="block text-[2.25rem] leading-[1.1] font-bold whitespace-nowrap">
              Register for only <Price />
            </span>
            <Coupon className="mt-2.5 text-[1.0625rem]" />
            <span className="mt-2 block text-ui font-medium" style={{ color: SKY }}>
              {WHO}
            </span>
          </Reveal>
        </span>
        <span className="flex h-full flex-col items-start">
          <Reveal at={6.3}>
            <DateBlock />
            <Venue className="mt-3 text-ui" />
          </Reveal>
          <Reveal at={7.8} className="mt-2">
            <Meals className="text-ui" />
          </Reveal>
          <Reveal at={7.2} className="mt-auto pt-4">
            <span className="flex items-center gap-3">
              <Register className="h-11 px-5 text-ui" />
              <span className="rounded-control bg-[#012a6c]/80 px-2.5 py-1.5 text-meta font-medium">{daysToGo()}</span>
            </span>
          </Reveal>
        </span>
      </span>
    </>
  )
}

/** The same offer in half the height. The words follow the width of the phone, so no line ever wraps. */
function TopOnPhone() {
  return (
    <span className="flex h-full flex-col px-4 pt-12 pb-4 sm:px-9 sm:pt-16 sm:pb-6 lg:hidden">
      <Reveal at={6}>
        <Logo className="h-9" />
      </Reveal>
      <Reveal at={6.9} className="mt-2">
        <span className="block text-[min(1.375rem,6.1cqw)] leading-tight font-bold whitespace-nowrap sm:text-[1.75rem]">
          Register for only <Price />
        </span>
        <Coupon className="mt-1 text-[min(0.9375rem,4cqw)]" />
        <span className="mt-1 block text-[min(0.8125rem,3.5cqw)] leading-tight font-medium whitespace-nowrap" style={{ color: SKY }}>
          {WHO}
        </span>
      </Reveal>
      <span className="mt-auto flex items-end justify-between gap-2">
        <span className="block text-[min(0.875rem,3.7cqw)] leading-snug font-bold whitespace-nowrap">
          <Reveal at={6.3}>9 January, Bhubaneswar</Reveal>
          <Reveal at={7.8}>Lunch and dinner included</Reveal>
        </span>
        <Reveal at={7.2}>
          <Register className="h-9 px-3 text-meta" />
        </Reveal>
      </span>
    </span>
  )
}

function Meals({ className = '' }: { className?: string }) {
  return (
    <span className={`flex items-center gap-1.5 font-bold ${className}`}>
      <ForkKnife size={18} weight="fill" aria-hidden="true" className="shrink-0" />
      {MEALS}
    </span>
  )
}

/** The poster itself, whole enough to read, beside what it says. */
function Large() {
  return (
    <>
      <TurningWheel className="-right-40 -bottom-56 h-[46rem] w-[46rem]" />
      <span className="flex h-full flex-col sm:flex-row">
        <img
          src="/partners/paniit-odisha-poster.webp"
          alt="Poster: PanIIT Odisha Summit 2027, Foundation to Frontier. Save the date, 9 January 2027, Mayfair Sanctuary, Bhubaneswar."
          width={980}
          height={1120}
          loading="lazy"
          className="block h-auto w-full sm:h-full sm:w-auto"
        />
        <span className="flex min-w-0 flex-1 flex-col items-start justify-center p-5 sm:border-l sm:border-white/15 sm:p-10 lg:p-14">
          <Sponsored className="text-meta sm:text-ui" />
          <span className="relative mt-2 block w-full">
            <Questions className="inset-x-0 top-0 max-w-[21ch] text-[1.75rem] leading-[1.15] sm:text-[2.375rem]" />
            <Reveal at={6}>
              <span className="block text-[1.5rem] leading-[1.15] font-bold text-balance sm:text-[2.25rem]">
                Register for only <Price />
              </span>
            </Reveal>
            <Reveal at={6.4} className="mt-3">
              <span className="block max-w-[34ch] text-ui font-medium text-white/85 sm:text-body">
                For attendees who register from Quizspacee. One day with the IIT alumni network, open to all.
              </span>
              <Coupon className="mt-3 text-body" />
            </Reveal>
            <Reveal at={7.2} className="mt-4">
              <Meals className="text-ui sm:text-body" />
            </Reveal>
          </span>
          <span className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3">
            <Register className="h-12 px-6 text-body" />
            <span className="text-ui font-medium" style={{ color: SKY }}>
              {daysToGo()}
            </span>
          </span>
        </span>
      </span>
    </>
  )
}

function Strip() {
  return (
    <>
      <Wheel className="right-[-6rem] bottom-[-6rem] w-[17rem] @2xl:right-[19rem] @2xl:bottom-[-7.5rem] @2xl:w-[18rem] @max-4xl:opacity-30" />
      <span className="flex h-full flex-col justify-center gap-2 px-4 @2xl:px-6">
        <Sponsored className="text-meta @2xl:!hidden" />
        <span className="flex items-start gap-3 @2xl:items-center @2xl:gap-6">
          <Logo className="h-8 shrink-0 @2xl:h-14" />
          <span className="block min-w-0 flex-1">
            <Sponsored className="mb-1.5 text-meta @max-2xl:!hidden" />
            <span className="relative block @max-2xl:min-h-10 @max-2xl:text-ui">
              <Questions className="inset-x-0 top-0 text-ui leading-[1.25] @2xl:text-[1.375rem]" />
              <Reveal at={6}>
                <span className="block text-[min(0.875rem,4.2cqw)] leading-tight font-bold whitespace-nowrap @2xl:text-[1.375rem]">9 January, Bhubaneswar</span>
              </Reveal>
              <Reveal at={6.6} className="mt-0.5">
                <span className="block text-meta font-medium @max-2xl:hidden" style={{ color: SKY }}>
                  Lunch and dinner included
                </span>
                <span className="mt-0.5 block text-body leading-tight font-bold @2xl:hidden">
                  <Price />
                </span>
              </Reveal>
            </span>
          </span>
          <Reveal at={7} className="shrink-0 in-data-closable:mr-7 @max-2xl:hidden">
            <Coupon className="text-ui" />
            <span className="mt-2 flex items-center justify-between gap-4">
              <span className="text-[1.375rem] leading-none font-bold">
                <Price />
              </span>
              <Register className="h-9 px-3.5 text-ui" />
            </span>
          </Reveal>
        </span>
        <Reveal at={7} className="@2xl:hidden">
          <Coupon className="text-meta" />
        </Reveal>
      </span>
    </>
  )
}

function Card() {
  return (
    <>
      <Wheel className="right-[-5.5rem] bottom-[-5rem] w-[18rem] opacity-35" />
      <span className="flex h-full min-h-[inherit] flex-col items-start p-4">
        <Sponsored className="text-[0.8125rem]" />
        <Logo className="mt-2 h-9" />
        <span className="relative mt-2 mb-2 block min-h-[2.4em] w-full text-ui">
          <Questions className="inset-x-0 top-0 leading-[1.2]" />
          <Reveal at={6}>
            <span className="block text-ui leading-tight font-bold">9 January, Bhubaneswar</span>
            <Coupon className="mt-2 text-[0.8125rem]" />
          </Reveal>
        </span>
        <span className="mt-auto flex items-center gap-3">
          <Register className="h-8 px-3 text-meta" />
          <span className="text-[1.125rem] leading-none font-bold">
            <Price />
          </span>
        </span>
      </span>
    </>
  )
}

function Box() {
  return (
    <>
      <Wheel className="right-[-5rem] bottom-[-5.5rem] w-[22rem] opacity-35" />
      <span className="flex h-full flex-col items-start p-4">
        <Sponsored className="text-[0.8125rem]" />
        <Logo className="mt-3 h-11" />
        <span className="relative mt-3 block w-full">
          <Questions className="inset-x-0 top-0 text-[1.1875rem] leading-[1.2]" />
          <Reveal at={6}>
            <span className="block text-[1.0625rem] leading-tight font-bold">9 January, Bhubaneswar</span>
          </Reveal>
          <Reveal at={6.6} className="mt-1.5">
            <span className="block text-meta font-medium" style={{ color: SKY }}>
              Lunch and dinner included
            </span>
            <Coupon className="mt-2.5 text-[0.8125rem]" />
          </Reveal>
        </span>
        <span className="mt-auto block text-[1.375rem] leading-tight font-bold">
          Only <Price />
        </span>
        <Register className="mt-2 h-9 px-3.5 text-meta" />
      </span>
    </>
  )
}
