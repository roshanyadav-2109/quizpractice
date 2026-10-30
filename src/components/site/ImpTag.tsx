import type { ReactNode } from 'react'

/** The small "IMP" tag that marks the Important questions section wherever it is linked. */
export function ImpTag() {
  return (
    <span className="qs-imp-tag inline-flex h-[18px] shrink-0 items-center rounded-full bg-[#e8132f] px-[7px] text-[0.625rem] leading-none font-bold tracking-[0.08em] text-white shadow-[0_1px_2px_rgba(232,19,47,0.35)]">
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
