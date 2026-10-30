import type { ReactNode } from 'react'

/** The small "IMP" tag that marks the Important questions section wherever it is linked. */
export function ImpTag() {
  return (
    <span className="inline-flex items-center rounded-[3px] bg-marked-soft px-1 py-px text-[0.625rem] leading-none font-semibold tracking-wide text-marked">
      IMP
    </span>
  )
}

/** A link label with the IMP tag after it when it names the Important questions section. */
export function withImp(label: ReactNode): ReactNode {
  return typeof label === 'string' && label.startsWith('Important') ? (
    <span className="inline-flex items-center gap-1.5">
      {label}
      <ImpTag />
    </span>
  ) : (
    label
  )
}
