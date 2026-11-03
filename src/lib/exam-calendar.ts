/**
 * When IITM BS exams are sat, from IITM's own documents: the student
 * handbook ("Exam dates from 2026 to 2030") and the Sep 2026 grading documents
 * of all four branches, which give the same dates. The site puts the exams
 * coming up first: on the home page, on a subject's page and in the search.
 * Add each new term here when IITM publishes it.
 */

/** One sitting: an exam slug (as in exam_types) and its days (one, or several for an OPPE). */
interface Sitting {
  exam: string
  days: string[]
  /** A second chance at the same exam later in the term (the Qualifier reattempt). */
  reattempt?: string
}

/** A term's exam days. OPPE days are every day the OPPE is held, for any subject. */
interface Term {
  quiz1: string
  oppe1: string[]
  quiz2: string
  oppe2: string[]
  endTerm: string
  qualifierReattempt?: string
}

const TERMS: Term[] = [
  // Sep 2026
  { quiz1: '2026-11-15', oppe1: ['2026-11-22'], quiz2: '2026-12-05', oppe2: ['2026-12-20', '2027-01-03'], endTerm: '2027-01-10', qualifierReattempt: '2026-12-05' },
  // Jan 2027
  { quiz1: '2027-03-14', oppe1: ['2027-03-27', '2027-03-28'], quiz2: '2027-04-11', oppe2: ['2027-04-25', '2027-05-02'], endTerm: '2027-05-09' },
  // May 2027
  { quiz1: '2027-07-11', oppe1: ['2027-07-22', '2027-07-25'], quiz2: '2027-08-08', oppe2: ['2027-08-22', '2027-08-29'], endTerm: '2027-09-05' },
  // Sep 2027
  { quiz1: '2027-11-07', oppe1: ['2027-11-27', '2027-11-28'], quiz2: '2027-12-12', oppe2: ['2027-12-19', '2027-12-26', '2028-01-02'], endTerm: '2028-01-09' },
  // Jan 2028
  { quiz1: '2028-03-12', oppe1: ['2028-03-25', '2028-03-26'], quiz2: '2028-04-09', oppe2: ['2028-04-23', '2028-04-30'], endTerm: '2028-05-07' },
  // May 2028
  { quiz1: '2028-07-16', oppe1: ['2028-07-29', '2028-07-30'], quiz2: '2028-08-20', oppe2: ['2028-08-27', '2028-09-03'], endTerm: '2028-09-10' },
]

/**
 * Each subject's own OPPE days, from the term's OPPE schedule: subjects sit
 * them on different days. A subject listed without an OPPE has none that term.
 * Terms whose schedule is not out yet fall back to the term's OPPE days.
 */
const SUBJECT_OPPE: Record<string, { 'oppe-1'?: string[]; 'oppe-2'?: string[] }> = {
  // Sep 2026 (Data Science and ES grading documents; AE's C Programming)
  python: { 'oppe-1': ['2026-11-22'], 'oppe-2': ['2027-01-03'] },
  'es-python': { 'oppe-1': ['2026-11-22'], 'oppe-2': ['2027-01-03'] },
  java: { 'oppe-1': ['2026-11-22'], 'oppe-2': ['2026-12-20', '2027-01-03'] },
  'programming-in-c': { 'oppe-1': ['2026-11-22'], 'oppe-2': ['2026-12-20'] },
  'es-c-programming': { 'oppe-1': ['2026-11-22'], 'oppe-2': ['2026-12-20'] },
  'ast-c-programming': { 'oppe-1': ['2026-11-22'], 'oppe-2': ['2026-12-20'] },
  mlp: { 'oppe-1': ['2026-11-22'], 'oppe-2': ['2026-12-20'] },
  dbms: { 'oppe-2': ['2026-12-20', '2027-01-03'] },
  pdsa: { 'oppe-2': ['2026-12-20', '2027-01-03'] },
  'system-commands': { 'oppe-2': ['2026-12-20', '2027-01-03'] },
  'es-linux': { 'oppe-2': ['2026-12-20'] },
}
/** The last day the subject-wise OPPE schedule above covers. */
const SUBJECT_OPPE_UNTIL = '2027-01-31'

/**
 * Every sitting. The Qualifier is sat on the term's Quiz 1 day and the Diploma
 * Entry Qualifier on its End Term day.
 */
const CALENDAR: Sitting[] = TERMS.flatMap((term): Sitting[] => [
  { exam: 'qualifier', days: [term.quiz1], reattempt: term.qualifierReattempt },
  { exam: 'quiz-1', days: [term.quiz1] },
  { exam: 'oppe-1', days: term.oppe1 },
  { exam: 'quiz-2', days: [term.quiz2] },
  { exam: 'oppe-2', days: term.oppe2 },
  { exam: 'end-term', days: [term.endTerm] },
  { exam: 'diploma-qualifier', days: [term.endTerm] },
])

/** How far ahead an exam counts as coming up: about the run-up students prepare in. */
const HORIZON_DAYS = 28

const istDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' })
const shortDay = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

/** Today in India, as YYYY-MM-DD: exam days are Indian days. */
export function todayIst(now = new Date()): string {
  return istDay.format(now)
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

const day = (iso: string) => shortDay.format(new Date(`${iso}T00:00:00Z`))

/** "15 Nov"; "27 and 28 Mar"; "20 Dec and 3 Jan"; three days or more: "19 Dec, 26 Dec and 2 Jan". */
function dayList(days: string[]): string {
  if (days.length === 2 && days[0].slice(0, 7) === days[1].slice(0, 7)) return `${Number(days[0].slice(8))} and ${day(days[1])}`
  const names = days.map(day)
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

export interface Upcoming {
  exam: string
  /** The first day, YYYY-MM-DD. */
  from: string
  /** Days from today to the first day still to come; 0 on an exam day. */
  daysLeft: number
  /** What a page shows: "Exam on 15 Nov, reattempt on 5 Dec", "Reattempt on 5 Dec", "OPPE on 20 Dec and 3 Jan". */
  label: string
  /** The sitting coming up is a reattempt (the Qualifier's). */
  reattempt: boolean
}

/**
 * The exams coming up in the next four weeks (or being sat today), soonest
 * first, each exam once: its next sitting. With a subject, its own OPPE days.
 */
export function upcomingExams(now = new Date(), subject?: string, horizon = HORIZON_DAYS): Upcoming[] {
  const today = todayIst(now)
  const seen = new Set<string>()
  const found: Upcoming[] = []
  for (const sitting of CALENDAR) {
    if (seen.has(sitting.exam)) continue
    let days = sitting.days
    const own = subject ? SUBJECT_OPPE[subject] : undefined
    if (own && (sitting.exam === 'oppe-1' || sitting.exam === 'oppe-2') && days[0] <= SUBJECT_OPPE_UNTIL) {
      days = own[sitting.exam] ?? []
      if (days.length === 0) continue // no OPPE for this subject this term
    }
    const left = days.filter((d) => d >= today)
    // The first attempt is over: the reattempt is what is coming.
    const reattemptOnly = left.length === 0 && sitting.reattempt && sitting.reattempt >= today
    if (left.length === 0 && !reattemptOnly) continue
    const next = reattemptOnly ? sitting.reattempt! : left[0]
    const daysLeft = daysBetween(today, next)
    if (daysLeft > horizon) continue
    seen.add(sitting.exam)
    const label = reattemptOnly
      ? `Reattempt on ${day(next)}`
      : `Exam on ${dayList(left)}${sitting.reattempt ? `, reattempt on ${day(sitting.reattempt)}` : ''}`
    found.push({ exam: sitting.exam, from: next, daysLeft, label, reattempt: Boolean(reattemptOnly) })
  }
  return found.sort((a, b) => a.from.localeCompare(b.from))
}

/**
 * Puts the exams coming up first, soonest first, and keeps the usual order
 * for the rest. `slugOf` reads an item's exam slug.
 */
export function soonestFirst<T>(items: T[], slugOf: (item: T) => string, subject?: string, now = new Date()): T[] {
  const rank = new Map(upcomingExams(now, subject).map((upcoming, i) => [upcoming.exam, i]))
  return items
    .map((item, i) => ({ item, i, r: rank.get(slugOf(item)) ?? Infinity }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map(({ item }) => item)
}

/** What each exam is called in the countdown. */
const EXAM_NAMES: Record<string, string> = {
  qualifier: 'Qualifier',
  'quiz-1': 'Quiz 1',
  'quiz-2': 'Quiz 2',
  'end-term': 'End Term',
  'oppe-1': 'OPPE 1',
  'oppe-2': 'OPPE 2',
  'diploma-qualifier': 'Diploma Entry Qualifier',
}

/** Exams start in the morning: the countdown runs to 9 AM in India on the day. */
const START_IST = '09:00:00+05:30'

export interface NextExam {
  /** The exams sat that day, in the calendar's order: "Quiz 1", "Qualifier reattempt". */
  names: string[]
  /** The first exam's slug, for its link. */
  exam: string
  /** "Sunday, 15 Nov". */
  day: string
  /** When the countdown ends, as an ISO time. */
  startsAt: string
}

const longDay = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' })

/**
 * The next exam day only, however far off, with every exam sat that day; for
 * a subject, its own exams and OPPE days. `exams` limits it to the exams the
 * page has papers for. Nothing when the calendar has run out.
 */
export function nextExam(now = new Date(), subject?: string, exams?: string[]): NextExam | null {
  const coming = upcomingExams(now, subject, Infinity).filter((upcoming) => !exams || exams.includes(upcoming.exam))
  const first = coming[0]
  if (!first) return null
  const sameDay = coming.filter((upcoming) => upcoming.from === first.from)
  return {
    names: sameDay.map((upcoming) => `${EXAM_NAMES[upcoming.exam] ?? upcoming.exam}${upcoming.reattempt ? ' reattempt' : ''}`),
    exam: first.exam,
    day: longDay.format(new Date(`${first.from}T00:00:00Z`)),
    startsAt: `${first.from}T${START_IST}`,
  }
}
