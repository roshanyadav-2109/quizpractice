import Image from 'next/image'
import type { CSSProperties, ReactNode } from 'react'
import { SHOTS, type ShotName, type Side } from './shots'

/**
 * The building blocks of the teachers' guide (/teach/help): a numbered chapter, a screenshot of a
 * real screen with numbered markers on it, the list that says what each marker is, and the small
 * notes that sit between them. Server components, no state: the guide is a page to read.
 */

/** A chapter of the guide: its number, its title, one line on what it covers, then the content. */
export function Chapter({ id, n, title, intro, children }: { id: string; n: number; title: string; intro: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="mt-10 scroll-mt-6 first:mt-8">
      <div className="flex items-start gap-3 border-b border-rule pb-3">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-desk text-ui font-medium text-on-solid tabular-nums">
          {n}
        </span>
        <div>
          <h2 id={`${id}-title`} className="text-section font-medium text-ink">
            {title}
          </h2>
          <p className="mt-0.5 text-ui text-ink-muted">{intro}</p>
        </div>
      </div>
      <div className="mt-5 flex flex-col gap-6">{children}</div>
    </section>
  )
}

/** A picture with its legend beside it (below it on narrow screens). */
export function Figure({ picture, children, caption, wide = false }: { picture: ReactNode; children?: ReactNode; caption?: string; wide?: boolean }) {
  return (
    <figure className={`grid gap-4 ${children ? (wide ? '2xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]' : 'xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]') : ''} xl:items-start`}>
      <div className="min-w-0">
        {/* On a phone a screen is drawn wider than the column and scrolls sideways, so its words stay readable. */}
        <div className="overflow-x-auto rounded-[12px] border border-rule bg-desk-soft/50 p-2 sm:p-3">{picture}</div>
        {caption ? <figcaption className="mt-2 text-meta text-ink-faint">{caption}</figcaption> : null}
      </div>
      {children ? <div className="min-w-0">{children}</div> : null}
    </figure>
  )
}

/** A numbered marker on a picture. The same number is explained in the Legend beside it. */
export function Marker({ n, className = '', style }: { n: number; className?: string; style?: CSSProperties }) {
  return (
    <span
      style={style}
      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-[11px] leading-none font-medium text-accent-ink tabular-nums shadow-[0_0_0_2px_var(--surface)] ${className}`}
    >
      {n}
    </span>
  )
}

/** How a marker sits against its anchor, so it points at its target without covering it. */
const SIDE: Record<Side, string> = {
  tl: '-translate-x-[85%] -translate-y-[85%]',
  tr: '-translate-x-[15%] -translate-y-[85%]',
  l: '-translate-x-full -translate-y-1/2',
  r: '-translate-y-1/2',
  b: '-translate-x-1/2',
  c: '-translate-x-1/2 -translate-y-1/2',
}

/**
 * A screenshot of the real desk or studio (public/art/teach-help), with its numbered markers
 * where shots.ts says they go. `fit` limits how wide a small crop is drawn, so a menu stays
 * at about its size on screen instead of filling the column; `eager` is for the first one on the page
 * (Next 16 replaced `priority` with `loading`).
 */
export function Shot({ name, alt, fit = false, eager = false }: { name: ShotName; alt: string; fit?: boolean; eager?: boolean }) {
  const shot = SHOTS[name]
  return (
    <div className={`relative mx-auto ${fit ? '' : 'min-w-[36rem]'}`} style={fit ? { maxWidth: shot.w } : undefined}>
      <Image
        src={`/art/teach-help/${name}.webp`}
        alt={alt}
        width={shot.w}
        height={shot.h}
        sizes={fit ? `${shot.w}px` : '(min-width: 1536px) 900px, (min-width: 1024px) 70vw, 100vw'}
        loading={eager ? 'eager' : undefined}
        className="block h-auto w-full rounded-[8px] border border-rule bg-surface"
      />
      <span aria-hidden="true">
        {shot.markers.map(([x, y, side], index) => (
          <Marker key={index} n={index + 1} className={`absolute ${SIDE[side]}`} style={{ left: `${x}%`, top: `${y}%` }} />
        ))}
      </span>
    </div>
  )
}

/** What each numbered marker on the picture is. */
export function Legend({ items }: { items: { title: string; body: ReactNode }[] }) {
  return (
    <ol className="flex flex-col gap-3">
      {items.map((item, index) => (
        <li key={item.title} className="flex items-start gap-3">
          <Marker n={index + 1} className="mt-0.5" />
          <div className="min-w-0">
            <p className="text-ui font-medium text-ink">{item.title}</p>
            <div className="mt-0.5 text-meta leading-relaxed text-ink-muted">{item.body}</div>
          </div>
        </li>
      ))}
    </ol>
  )
}

/** Steps to follow, in order. */
export function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="flex flex-col gap-2.5">
      {items.map((item, index) => (
        <li key={index} className="flex items-start gap-3 text-ui text-ink">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-desk-soft text-micro font-medium text-desk tabular-nums">
            {index + 1}
          </span>
          <span className="pt-0.5 leading-relaxed">{item}</span>
        </li>
      ))}
    </ol>
  )
}

/** A short note: something to remember (tip), to be careful about (careful), or how it works (info). */
export function Note({ tone = 'info', title, children }: { tone?: 'info' | 'tip' | 'careful'; title: string; children: ReactNode }) {
  const box =
    tone === 'careful'
      ? 'border-marked/30 bg-marked-soft'
      : tone === 'tip'
        ? 'border-desk/25 bg-desk-soft/70'
        : 'border-accent/20 bg-accent-soft'
  const head = tone === 'careful' ? 'text-marked' : tone === 'tip' ? 'text-desk' : 'text-accent'
  return (
    <div className={`rounded-[10px] border px-4 py-3 ${box}`}>
      <p className={`text-ui font-medium ${head}`}>{title}</p>
      <div className="mt-1 text-meta leading-relaxed text-ink">{children}</div>
    </div>
  )
}

/** A key on the keyboard, as in "press Q". */
export function Key({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex min-w-[1.5rem] whitespace-nowrap items-center justify-center rounded-[5px] border border-rule-strong/60 border-b-2 bg-surface px-1.5 font-mono text-[12px] leading-5 text-ink">
      {children}
    </kbd>
  )
}

/** A button's label, exactly as it reads on screen. */
export function Label({ children }: { children: ReactNode }) {
  return <strong className="font-medium text-ink">&ldquo;{children}&rdquo;</strong>
}

/** Two short lists side by side: what to do, and what not to do. */
export function DoDont({ dos, donts }: { dos: ReactNode[]; donts: ReactNode[] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="rounded-[10px] border border-correct/25 bg-correct-soft px-4 py-3">
        <p className="text-ui font-medium text-correct">Do</p>
        <ul className="mt-1.5 flex list-disc flex-col gap-1 pl-5 text-meta leading-relaxed text-ink">
          {dos.map((item, index) => (
            <li key={index}>{item}</li>
          ))}
        </ul>
      </div>
      <div className="rounded-[10px] border border-incorrect/25 bg-incorrect-soft px-4 py-3">
        <p className="text-ui font-medium text-incorrect">Don&rsquo;t</p>
        <ul className="mt-1.5 flex list-disc flex-col gap-1 pl-5 text-meta leading-relaxed text-ink">
          {donts.map((item, index) => (
            <li key={index}>{item}</li>
          ))}
        </ul>
      </div>
    </div>
  )
}
