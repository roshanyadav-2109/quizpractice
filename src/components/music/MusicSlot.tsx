'use client'

import { useEffect, useRef, useState } from 'react'
import { leaveStage, setStage } from '@/lib/music/stage'

/**
 * A practice screen's place for the study music: the spot in its header the Music button goes into, and the places it hands
 * to the player (src/lib/music/stage.ts). The player itself lives at the root of the site, so leaving this screen does not
 * stop the song.
 */
export function MusicSlot({
  hint = false,
  slot = null,
  slotLayout = 'strip',
  otherOpen = false,
  onOpen,
}: {
  hint?: boolean
  slot?: HTMLElement | null
  slotLayout?: 'strip' | 'row'
  otherOpen?: boolean
  onOpen?: () => void
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  // The screen's own handler changes at every render; the player is given one that always calls the latest.
  const opener = useRef(onOpen)
  useEffect(() => {
    opener.current = onOpen
  })
  const [stableOpen] = useState(() => () => opener.current?.())

  useEffect(() => {
    if (!anchor) return
    setStage({ anchor, hint, slot, slotLayout, otherOpen, onOpen: stableOpen })
  }, [anchor, hint, slot, slotLayout, otherOpen, stableOpen])

  useEffect(() => {
    if (!anchor) return
    return () => leaveStage(anchor)
  }, [anchor])

  return <span ref={setAnchor} className="relative flex shrink-0" />
}
