/**
 * Our own advertisers and sponsors (Google's ads are separate: components/site/AdSense.tsx).
 *
 * One entry in SPONSORS puts a brand in one or more places, between two dates. A place nobody has taken shows nothing.
 *
 * An ad is either set by the site from the brand's words, two colours and one drawing or cut-out photo, or it is the
 * brand's own finished banner. Pictures go in public/partners (a path with "ads" in it is hidden by ad blockers).
 */

export const SPONSOR_PLACES = [
  /** The first thing on the home page, signed in or not. A finished banner is 970 × 160, on a phone 320 × 180. */
  'home-top',
  /** Home page, the large banner between two sections. A finished banner is 970 × 250, on a phone 300 × 250. */
  'home-large',
  /** Home page, the row of sponsors near the end: logo and name. */
  'home-row',
  /** Under the title of the paper list, and of the exam pages. A finished banner is 970 × 90, on a phone 320 × 100. */
  'papers-top',
  'exam-top',
  /** One card among the paper cards. Set by the site only. */
  'papers-card',
  /** On a paper's own page, beside its questions (a computer only). A finished banner is 300 × 250. */
  'paper-side',
  /** On a paper's own page, between two questions: 970 × 90, on a phone 320 × 100. */
  'paper-between',
  /** While solving: beside the question on a computer. Set by the site only. */
  'solve-side',
  /** While solving with answers: under the question on a phone, a different one from question to question. Set by the site only. */
  'solve-under',
] as const
export type SponsorPlace = (typeof SPONSOR_PLACES)[number]

export interface Sponsor {
  /** Short and never changed: what its views and clicks are recorded under (/admin/sponsors). */
  id: string
  name: string
  /** Where a click goes. */
  href: string
  places: SponsorPlace[]
  /** First and last day shown, in India, as YYYY-MM-DD. */
  from?: string
  until?: string
  logo?: string

  title?: string
  text?: string
  /** The words on the button. */
  action?: string
  /** The brand's colour behind the ad, and the colour of the words on it: the two must contrast. */
  ground?: string
  ink?: string
  /** A drawing or a cut-out photo with a clear background. */
  art?: string
  /** For the top of the home page: a picture behind the whole ad, and a cut-out that travels across it. */
  scene?: string
  moving?: string

  /** A finished banner, used in place of all the above, and its narrower version for a phone. */
  banner?: string
  phoneBanner?: string

  /** An ad with a component of its own, drawn for every space. */
  design?: 'paniit-odisha'
}

const SPONSORS: Sponsor[] = [
  {
    id: 'paniit-odisha-2027',
    name: 'PanIIT Odisha Summit 2027',
    // The organisers' own registration page, as their site links it.
    href: 'https://www.paniit.org/events/23023',
    places: [
      'home-top', 'home-large', 'papers-top', 'exam-top', 'papers-card',
      'paper-side', 'paper-between', 'solve-side', 'solve-under',
    ],
    until: '2027-01-09',
    design: 'paniit-odisha',
  },
]

const istDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' })

/** Every sponsor there has been, shown today or not. */
export const allSponsors = (): readonly Sponsor[] => SPONSORS
export const sponsorById = (id: string) => SPONSORS.find((sponsor) => sponsor.id === id)

/** The advertiser's address, saying it was reached from here and from which space: their own visitor counts then show it. */
function tagged(sponsor: Sponsor, place: SponsorPlace): string {
  const url = new URL(sponsor.href)
  const tags = { utm_source: 'quizspacee', utm_medium: 'sponsor', utm_campaign: sponsor.id, utm_content: place }
  for (const [name, value] of Object.entries(tags)) if (!url.searchParams.has(name)) url.searchParams.set(name, value)
  return url.toString()
}

/** Who is in this place today, in the order of the list. */
export function sponsorsFor(place: SponsorPlace): Sponsor[] {
  const today = istDay.format(new Date())
  return SPONSORS.filter(
    (sponsor) =>
      sponsor.places.includes(place) && (!sponsor.from || sponsor.from <= today) && (!sponsor.until || sponsor.until >= today),
  ).map((sponsor) => ({ ...sponsor, href: tagged(sponsor, place) }))
}
