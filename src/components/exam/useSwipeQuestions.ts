'use client'

import { useEffect, useRef, type RefObject } from 'react'

/**
 * Swiping between questions on a touch screen. The question follows the finger sideways from the first moves (after a
 * small threshold that tells a sideways swipe from a scroll); let go past a third of the width, or flick, and it slides out
 * and the next one (or the previous) slides in from the side it came from. A short, slow drag springs back. At the first
 * and last question it resists more the further it is pulled, then springs back.
 *
 * Only for touch: a mouse or pen keeps text selection and the buttons. Not on anything that takes its own sideways
 * movement: inputs, the rough-work board, videos, and anything that scrolls sideways (a wide table, a long formula, code).
 */
const THRESHOLD = 10
/** Apple's projection of where a flick would come to rest: `current + (v / 1000) * d / (1 - d)`. */
const DECELERATION = 0.99

function projection(velocity: number): number {
  return ((velocity / 1000) * DECELERATION) / (1 - DECELERATION)
}

/** Past the first or last question: the further it is pulled, the less it follows. */
function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot))
}

/** Writes a style straight onto an element (the swipe moves the question without a React render per frame). */
function setStyle(el: HTMLElement, name: 'transform' | 'touchAction', value: string) {
  el.style[name] = value
}

function takesSideways(target: EventTarget | null, surface: HTMLElement): boolean {
  let node = target instanceof Element ? target : null
  if (node?.closest('input, textarea, select, canvas, video, iframe, [contenteditable="true"], [data-no-swipe]')) return true
  while (node && node !== surface) {
    if (node instanceof HTMLElement && node.scrollWidth > node.clientWidth + 2) {
      const overflow = getComputedStyle(node).overflowX
      if (overflow === 'auto' || overflow === 'scroll') return true
    }
    node = node.parentElement
  }
  return false
}

export function useSwipeQuestions({
  surface,
  content,
  enabled,
  index,
  canPrev,
  canNext,
  onPrev,
  onNext,
}: {
  surface: RefObject<HTMLElement | null>
  content: RefObject<HTMLElement | null>
  enabled: boolean
  index: number
  canPrev: boolean
  canNext: boolean
  onPrev: () => void
  onNext: () => void
}) {
  // The latest values, for listeners added once.
  const latest = useRef({ canPrev, canNext, onPrev, onNext })
  useEffect(() => {
    latest.current = { canPrev, canNext, onPrev, onNext }
  })
  // The side the next question should slide in from, once it is on the screen.
  const incoming = useRef<1 | -1 | null>(null)

  useEffect(() => {
    const area = surface.current
    if (!enabled || !area) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    setStyle(area, 'touchAction', 'pan-y')

    let start: { x: number; y: number; id: number } | null = null
    let mode: 'undecided' | 'sideways' | 'scroll' = 'undecided'
    let samples: { x: number; t: number }[] = []
    let offset = 0

    const place = (x: number) => {
      const el = content.current
      if (!el) return
      setStyle(el, 'transform', x ? `translate3d(${x}px, 0, 0)` : '')
    }

    const down = (event: PointerEvent) => {
      if (event.pointerType !== 'touch' || !event.isPrimary || takesSideways(event.target, area)) return
      start = { x: event.clientX, y: event.clientY, id: event.pointerId }
      mode = 'undecided'
      samples = [{ x: event.clientX, t: event.timeStamp }]
      offset = 0
      content.current?.getAnimations().forEach((animation) => animation.cancel())
    }

    const move = (event: PointerEvent) => {
      if (!start || event.pointerId !== start.id) return
      const dx = event.clientX - start.x
      const dy = event.clientY - start.y
      if (mode === 'undecided') {
        if (Math.abs(dy) > THRESHOLD && Math.abs(dy) >= Math.abs(dx)) {
          mode = 'scroll'
          return
        }
        if (Math.abs(dx) > THRESHOLD && Math.abs(dx) > Math.abs(dy) * 1.2) {
          mode = 'sideways'
          // From where the finger is now, so the question does not jump by the threshold.
          start = { ...start, x: event.clientX - Math.sign(dx) * 0.001 }
          area.setPointerCapture?.(event.pointerId)
        } else return
      }
      if (mode !== 'sideways') return
      const width = area.clientWidth || 1
      const raw = event.clientX - start.x
      const blocked = (raw > 0 && !latest.current.canPrev) || (raw < 0 && !latest.current.canNext)
      offset = blocked ? rubberband(raw, width) : raw
      place(offset)
      samples.push({ x: event.clientX, t: event.timeStamp })
      if (samples.length > 6) samples.shift()
    }

    const up = (event: PointerEvent) => {
      if (!start || event.pointerId !== start.id) return
      const wasSideways = mode === 'sideways'
      start = null
      mode = 'undecided'
      if (!wasSideways) return
      const el = content.current
      if (!el) return
      const width = area.clientWidth || 1
      const first = samples[0]
      const last = samples[samples.length - 1]
      const velocity = first && last && last.t > first.t ? ((last.x - first.x) / (last.t - first.t)) * 1000 : 0
      const resting = offset + projection(velocity)
      const goNext = resting < -width / 3 && latest.current.canNext
      const goPrev = resting > width / 3 && latest.current.canPrev
      if (!goNext && !goPrev) {
        // Not far enough: back into place, a little springy only if it was thrown.
        place(0)
        if (!reduced && offset)
          el.animate([{ transform: `translate3d(${offset}px, 0, 0)` }, { transform: 'translate3d(0, 0, 0)' }], {
            duration: 420,
            easing: Math.abs(velocity) > 300 ? 'cubic-bezier(0.34, 1.4, 0.64, 1)' : 'cubic-bezier(0.22, 1, 0.36, 1)',
          })
        return
      }
      const direction = goNext ? -1 : 1
      const leave = () => {
        place(0)
        incoming.current = goNext ? 1 : -1
        if (goNext) latest.current.onNext()
        else latest.current.onPrev()
      }
      if (reduced) {
        leave()
        return
      }
      // Out the way it was thrown, at the finger's speed, then the next one comes in.
      const remaining = Math.abs(direction * width - offset)
      const speed = Math.max(Math.abs(velocity), 1400)
      const out = el.animate(
        [
          { transform: `translate3d(${offset}px, 0, 0)`, opacity: 1 },
          { transform: `translate3d(${direction * width}px, 0, 0)`, opacity: 0.2 },
        ],
        { duration: Math.min(260, Math.max(120, (remaining / speed) * 1000)), easing: 'cubic-bezier(0.3, 0.7, 0.4, 1)', fill: 'forwards' },
      )
      out.finished
        .then(() => {
          leave()
          out.cancel()
        })
        .catch(() => place(0))
    }

    area.addEventListener('pointerdown', down)
    area.addEventListener('pointermove', move)
    area.addEventListener('pointerup', up)
    area.addEventListener('pointercancel', up)
    return () => {
      area.removeEventListener('pointerdown', down)
      area.removeEventListener('pointermove', move)
      area.removeEventListener('pointerup', up)
      area.removeEventListener('pointercancel', up)
      setStyle(area, 'touchAction', '')
      place(0)
    }
  }, [enabled, surface, content])

  // The new question slides in from the side the swipe came from.
  useEffect(() => {
    const side = incoming.current
    incoming.current = null
    const el = content.current
    if (!side || !el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const width = surface.current?.clientWidth || 360
    el.animate(
      [
        { transform: `translate3d(${side * width * 0.35}px, 0, 0)`, opacity: 0 },
        { transform: 'translate3d(0, 0, 0)', opacity: 1 },
      ],
      { duration: 380, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    )
  }, [index, content, surface])
}
