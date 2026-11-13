'use client'

import dynamic from 'next/dynamic'
import { useEffect } from 'react'
import { useMusicWanted, wantMusic } from '@/lib/music/stage'
import { RESUME_KEY } from '@/lib/music/resume'

const FocusMusic = dynamic(() => import('./FocusMusic').then((module) => module.FocusMusic), { ssr: false })

/**
 * The study music, once for the whole site, so a song plays on from one paper to the next and back. Its code loads only
 * once a practice screen has been opened, or when a song is to be picked up again after the page was reloaded; other pages
 * carry none of it.
 */
export function MusicRoot() {
  const wanted = useMusicWanted()
  useEffect(() => {
    try {
      if (sessionStorage.getItem(RESUME_KEY)) wantMusic()
    } catch {
      // Blocked storage: nothing to pick up.
    }
  }, [])
  return wanted ? <FocusMusic /> : null
}
