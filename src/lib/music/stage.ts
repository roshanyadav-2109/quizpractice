'use client'

import { useSyncExternalStore } from 'react'

/**
 * Where the study music shows itself. The player lives once, at the root of the site (src/components/music/MusicRoot.tsx), so a
 * song keeps playing from one paper to the next and back. A practice screen hands it its places through MusicSlot: the
 * spot in its header for the Music button, the strip beside the question for the small card, and the discussion panel it
 * shares the side with. With no practice screen open, the player has no button and no panel: only the small card floats
 * while a song plays.
 */
export interface Stage {
  /** The element in the practice screen's header the Music button goes into; null when no practice screen is open. */
  anchor: HTMLElement | null
  hint: boolean
  slot: HTMLElement | null
  slotLayout: 'strip' | 'row'
  otherOpen: boolean
  onOpen: (() => void) | null
}

const EMPTY: Stage = { anchor: null, hint: false, slot: null, slotLayout: 'strip', otherOpen: false, onOpen: null }

let stage: Stage = EMPTY
let wanted = false
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function setStage(next: Partial<Stage>) {
  const merged = { ...stage, ...next }
  const same = (Object.keys(merged) as (keyof Stage)[]).every((key) => merged[key] === stage[key])
  if (same && wanted) return
  stage = merged
  wanted = true
  emit()
}

/** The practice screen has gone: the music plays on, without its button and panel. */
export function leaveStage(anchor: HTMLElement | null) {
  if (stage.anchor !== anchor) return
  stage = EMPTY
  emit()
}

/** Asks for the player to load (a practice screen opened, or a song is to be picked up again after a reload). */
export function wantMusic() {
  if (wanted) return
  wanted = true
  emit()
}

export function useStage(): Stage {
  return useSyncExternalStore(
    subscribe,
    () => stage,
    () => EMPTY,
  )
}

export function useMusicWanted(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => wanted,
    () => false,
  )
}
