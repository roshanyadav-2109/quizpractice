'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'

/**
 * The bar around the header. On the home page, while the hero is in view, it has no background and no line, so the hero
 * runs up to the top of the screen; once the page is scrolled it takes its colour. Every other page, and any open menu,
 * keeps the solid bar.
 */
export function HeaderShell({ children }: { children: ReactNode }) {
  const home = usePathname() === '/'
  const [atTop, setAtTop] = useState(true)

  useEffect(() => {
    const update = () => setAtTop(window.scrollY < 8)
    update()
    window.addEventListener('scroll', update, { passive: true })
    return () => window.removeEventListener('scroll', update)
  }, [])

  const clear = home && atTop
  return (
    <header
      className={`sticky top-0 z-40 border-b transition-colors duration-200 has-[[aria-expanded=true]]:border-rule has-[[aria-expanded=true]]:bg-header ${
        clear ? 'border-transparent bg-transparent' : 'border-rule bg-header'
      }`}
    >
      {children}
    </header>
  )
}
