import type { CloudinaryRef } from '@/lib/blocks/schema'
import { publicEnv } from '@/lib/env'

/**
 * Cloudinary delivery URLs are built here, at render time, from the stored
 * public_id. Nothing in the database holds a full URL, so the cloud name, the
 * CDN and the transformation string can all change without touching content.
 */

const DEFAULT_TRANSFORMS = ['f_auto', 'q_auto', 'dpr_auto']

/**
 * The clouds whose figures have been copied, byte for byte, into the R2 bucket (scripts: r2-move/). A figure from any other
 * cloud, including everything uploaded from now on, still comes from Cloudinary until it has been copied too.
 */
export const MIRRORED_CLOUDS: ReadonlySet<string> = new Set(['e1khw0hs', 'f98fwprh'])

/**
 * Where a figure's copy lives in R2: the same path Cloudinary serves it from, under the image host. Only for a figure that
 * is served exactly as uploaded (an original, or transformations off), from a copied cloud, with its version and format
 * known (they are part of the stored path). Anything else is null and stays on Cloudinary.
 */
export function mirroredUrl(
  ref: CloudinaryRef,
  host: string,
  defaultCloud: string,
  transformsOn: boolean,
): string | null {
  const cloud = ref.cloud ?? defaultCloud
  if (!host || !cloud || !MIRRORED_CLOUDS.has(cloud)) return null
  if (!ref.version || !ref.format) return null
  if (ref.delivery !== 'original' && transformsOn) return null
  return `${host}/${cloud}/v${ref.version}/${ref.public_id}.${ref.format}`
}

/** The address a figure is shown at: its copy in R2 when there is one, otherwise Cloudinary. */
export function cloudinaryUrl(
  ref: CloudinaryRef,
  options: { width?: number; height?: number; crop?: string } = {},
): string {
  return (
    mirroredUrl(ref, publicEnv.imageHost, publicEnv.cloudinaryCloudName, publicEnv.cloudinaryTransforms) ??
    cloudinaryOriginUrl(ref, options)
  )
}

/**
 * The address to load a figure from when its pixels are read back: drawn into a canvas that is recorded or captured (the
 * board, the question card on a video, the card's painter). The image host sends Access-Control-Allow-Origin only when a
 * request names its origin, so the copy the browser keeps from the page's own <img> has none, and a cross-origin load of the
 * same address served from that copy is refused. A marker in the query gives these loads a copy of their own, fetched with
 * the origin named; the image host ignores the query. Cloudinary always sends the header, so its addresses stay as they are.
 */
export function corsImageUrl(url: string, host: string = publicEnv.imageHost): string {
  if (!host || !url.startsWith(`${host}/`)) return url
  return `${url}${url.includes('?') ? '&' : '?'}cors=1`
}

/** The Cloudinary address of a figure, whether or not it has a copy in R2 (the fallback if the copy ever fails to load). */
export function cloudinaryOriginUrl(
  ref: CloudinaryRef,
  options: { width?: number; height?: number; crop?: string } = {},
): string {
  const cloud = ref.cloud ?? publicEnv.cloudinaryCloudName
  if (!cloud) return ''

  const version = ref.version ? `v${ref.version}/` : ''
  const extension = ref.format ? `.${ref.format}` : ''

  // The file as it is: optimised before upload, or transformations are off.
  // Every resized or re-encoded copy counts against Cloudinary's plan.
  if (ref.delivery === 'original' || !publicEnv.cloudinaryTransforms) {
    return `https://res.cloudinary.com/${cloud}/image/upload/${version}${ref.public_id}${extension}`
  }

  const transforms = [...DEFAULT_TRANSFORMS]
  const crop = options.crop ?? 'limit'
  if (options.width) transforms.push(`c_${crop}`, `w_${options.width}`)
  if (options.height) transforms.push(`h_${options.height}`)

  return `https://res.cloudinary.com/${cloud}/image/upload/${transforms.join(',')}/${version}${ref.public_id}${extension}`
}

const SRCSET_WIDTHS = [480, 768, 1024, 1400]

/** Resized versions for the browser to choose from; none for an original. */
export function cloudinarySrcSet(ref: CloudinaryRef): string | undefined {
  if (ref.delivery === 'original' || !publicEnv.cloudinaryTransforms) return undefined
  return SRCSET_WIDTHS.filter((w) => !ref.width || w <= ref.width * 2)
    .map((w) => `${cloudinaryUrl(ref, { width: w })} ${w}w`)
    .join(', ')
}

/**
 * Folder scheme mirrors the taxonomy, so assets can be found, audited and
 * cleaned up in the Cloudinary media library by browsing rather than by
 * cross-referencing the database.
 *
 *   qp/ds/dbms/quiz-1/2026-07-16/set-1563/q05-fig1
 */
export function buildPublicId(parts: {
  programSlug?: string | null
  subjectSlug: string
  examSlug: string
  sessionDate?: string | null
  setCode?: string | null
  name: string
}): string {
  const segments = [
    process.env.CLOUDINARY_UPLOAD_FOLDER || 'qp',
    parts.programSlug,
    parts.subjectSlug,
    parts.examSlug,
    parts.sessionDate,
    parts.setCode ? `set-${parts.setCode}` : null,
    parts.name,
  ]

  return segments
    .filter((segment): segment is string => Boolean(segment))
    .map((segment) => slugifySegment(segment))
    .join('/')
}

function slugifySegment(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
}
