'use client'

import { useEffect, useState, type CSSProperties } from 'react'

/**
 * A figure is shown from its copy in R2. If that copy does not load (an outage, a file that was never copied), it is shown
 * from Cloudinary instead, so a student never sees a broken figure. With no fallback these draw the plain image.
 *
 * The check also runs after the page has loaded: a figure that failed before the page woke up fires its error too early
 * for React to hear, so a second request for the same address (it is cached, so it costs nothing) catches that case.
 */
function useFallback(src: string, fallback?: string) {
  const [failed, setFailed] = useState(false)
  const active = Boolean(fallback) && fallback !== src

  useEffect(() => {
    if (!active) return
    let alive = true
    const probe = new Image()
    probe.onerror = () => {
      if (alive) setFailed(true)
    }
    probe.src = src
    return () => {
      alive = false
    }
  }, [active, src])

  return {
    src: failed && fallback ? fallback : src,
    onError: active && !failed ? () => setFailed(true) : undefined,
  }
}

export function FigureImg({
  src,
  fallback,
  srcSet,
  sizes,
  alt,
  width,
  height,
  loading,
  style,
  className,
}: {
  src: string
  fallback?: string
  srcSet?: string
  sizes?: string
  alt: string
  width?: number
  height?: number
  loading?: 'lazy'
  style?: CSSProperties
  className?: string
}) {
  const shown = useFallback(src, fallback)
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={shown.src}
      srcSet={shown.src === src ? srcSet : undefined}
      sizes={shown.src === src && srcSet ? sizes : undefined}
      alt={alt}
      width={width}
      height={height}
      loading={loading}
      style={style}
      className={className}
      onError={shown.onError}
    />
  )
}

/** The same for one figure cut out of a sheet, drawn inside an <svg>. */
export function FigureSvgImage({
  src,
  fallback,
  width,
  height,
}: {
  src: string
  fallback?: string
  width: number
  height: number
}) {
  const shown = useFallback(src, fallback)
  return <image href={shown.src} width={width} height={height} onError={shown.onError} />
}
