import type { Block, ImageBlock, TextBlock } from './schema'

/**
 * Small pictures cut out of a paper (a variable, a formula, "x ≥ 0") belong inside a sentence, but the import left
 * them as pictures of their own, in front of the text or between two halves of it, and marked the place in the text
 * only with a hard line break. Drawn as they are, "Suppose / . It is known that / Which one…" shows as short rows
 * under two stray pictures.
 *
 * This puts such a picture back where it was cut from. It does so only where the count settles it: a text with
 * exactly as many gaps as there are loose small pictures, or one more picture than gaps with the extra one at the
 * very start or very end of the text, where the gap left no line break. Anything less certain is drawn as before.
 */

/** A picture this small (a line tall, at most a line or two wide) is part of a line of text rather than a figure. */
export function isInlinePicture(block: Block): block is ImageBlock {
  return block.type === 'image' && (block.image.height ?? Infinity) <= 70 && (block.image.width ?? Infinity) <= 480
}

/** What the text refers to a picture by: markdown's image syntax, with this in place of a link. */
export const INLINE_PICTURE = 'qsimg:'
const tokenFor = (index: number) => `![](${INLINE_PICTURE}${index})`

const BREAK = '\\\n'

export type Placed =
  | { kind: 'block'; block: Block }
  | { kind: 'text'; block: TextBlock; images: ImageBlock[] }

/** Looks like code or output, which a picture never sits in the middle of. */
function codeLike(line: string): boolean {
  return /[=;{}<>]|\/\/|^\s*[#@]|\\#|\\~|\$\$/.test(line)
}

const lastLine = (text: string) => text.slice(text.lastIndexOf('\n') + 1)
const firstLine = (text: string) => text.split('\n')[0]
const listLine = (line: string) => /^\s*(?:[-*+•]|\d+[.)])\s/.test(line)

/** The sentence is finished: a full stop, question mark, colon or the like, perhaps closed by a bold mark or a quote. */
function sentenceEnds(text: string): boolean {
  return /[.?!:;][*_"”’)\]]*$/.test(text.trimEnd())
}

type Judge = (prev: string, next: string) => boolean

/** A break where a picture was lifted out: the line before stops mid-sentence, the line after carries on. */
const tightGap: Judge = (prev, next) =>
  prev.length > 0 &&
  next.length > 0 &&
  /[A-Za-z,]$/.test(prev) &&
  /^[a-z,.;)%]/.test(next) &&
  !codeLike(lastLine(prev)) &&
  !codeLike(firstLine(next)) &&
  !listLine(lastLine(prev))

/** The same, allowing the next line to start with a capital: a picture can end a clause. */
const looseGap: Judge = (prev, next) =>
  prev.length > 0 &&
  next.length > 0 &&
  !sentenceEnds(prev) &&
  !codeLike(lastLine(prev)) &&
  !codeLike(firstLine(next)) &&
  !listLine(lastLine(prev)) &&
  !listLine(next)

/** Stands in a text where a small picture sat between its two halves; always a place for a picture. */
const SEAM = ''

/** Splits a text at its hard breaks and seams, and says for each whether a picture goes there. Code fences are left alone. */
function cuts(md: string, judge: Judge): { parts: string[]; seps: string[]; gap: boolean[] } {
  const pieces = md.split(/(\\\n|)/)
  const parts: string[] = []
  const seps: string[] = []
  pieces.forEach((piece, i) => (i % 2 === 0 ? parts : seps).push(piece))
  const gap: boolean[] = []
  let fenced = (parts[0].match(/```/g)?.length ?? 0) % 2 === 1
  for (let i = 1; i < parts.length; i++) {
    gap.push(seps[i - 1] === SEAM || (!fenced && judge(parts[i - 1].replace(/[ \t]+$/, ''), parts[i].replace(/^[ \t]+/, ''))))
    if ((parts[i].match(/```/g)?.length ?? 0) % 2 === 1) fenced = !fenced
  }
  return { parts, seps, gap }
}

interface TextNode {
  kind: 'text'
  block: TextBlock
  md: string
  images: ImageBlock[]
  /** The pictures that sat at this text's seams, in order. */
  seamed: ImageBlock[]
}
interface BlockNode {
  kind: 'block'
  block: Block
  /** A small picture that was put into a text. */
  used?: boolean
}
type Node = TextNode | BlockNode

const isText = (node: Node): node is TextNode => node.kind === 'text'

/**
 * Rewrites each text with a picture token at every gap, taking the pictures from `next()`. Which gaps count is
 * `judge`, seams always. Gaps that `next()` leaves without a picture keep their hard break.
 */
function put(texts: TextNode[], judge: Judge, next: (seam: boolean) => ImageBlock | null, edges: { start?: ImageBlock; end?: ImageBlock }) {
  texts.forEach((node, at) => {
    const { parts, seps, gap } = cuts(node.md, judge)
    const token = (picture: ImageBlock) => {
      node.images.push(picture)
      return tokenFor(node.images.length - 1)
    }
    let md = parts[0].replace(/[ \t]+$/, '')
    for (let n = 1; n < parts.length; n++) {
      const picture = gap[n - 1] ? next(seps[n - 1] === SEAM) : null
      md = picture ? `${md} ${token(picture)} ${parts[n].replace(/^[ \t]+/, '')}` : `${md}${seps[n - 1] === SEAM ? ' ' : BREAK}${parts[n]}`
    }
    if (edges.start && at === 0) md = `${token(edges.start)} ${md.replace(/^\s+/, '')}`
    if (edges.end && at === texts.length - 1) md = md.replace(/\s*([.,;?])\s*$/, ` ${token(edges.end)} $1`)
    node.md = md
  })
}

export function placeInlineImages(blocks: Block[]): Placed[] {
  const plain = (): Placed[] => blocks.map((block) => ({ kind: 'block', block }))
  if (!blocks.some(isInlinePicture) || !blocks.some((block) => block.type === 'text')) return plain()
  // A listening question's play button is a small picture too, and belongs where it is.
  if (blocks.some((block) => block.type === 'text' && /\.mp3\b/i.test(block.md))) return plain()

  const nodes: Node[] = blocks.map((block) =>
    block.type === 'text' ? { kind: 'text', block, md: block.md, images: [], seamed: [] } : { kind: 'block', block },
  )

  // 1. A run of small pictures with the sentence going on either side of it leaves a seam in one joined text.
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]
    if (!isText(node)) continue
    for (;;) {
      let end = i + 1
      while (end < nodes.length && nodes[end].kind === 'block' && isInlinePicture(nodes[end].block) && (nodes[end].block as ImageBlock).image.width! <= 300) end++
      const after = nodes[end]
      if (end === i + 1 || !after || !isText(after) || sentenceEnds(node.md) || !/^\s*[a-z,.;%(]/.test(after.md)) break
      const run = nodes.slice(i + 1, end) as BlockNode[]
      node.md = `${node.md.replace(/\s+$/, '')}${SEAM.repeat(run.length)}${after.md.replace(/^\s+/, '')}`
      node.seamed.push(...run.map((picture) => picture.block as ImageBlock))
      nodes.splice(i + 1, end - i)
    }
  }

  const texts = nodes.filter(isText)
  const smalls = nodes.filter((node): node is BlockNode => node.kind === 'block' && isInlinePicture(node.block))
  const seamed = texts.flatMap((node) => node.seamed)
  const firstText = nodes.findIndex(isText)
  const leading = smalls.every((node) => nodes.indexOf(node) < firstText)
  const loosePictures = smalls.map((node) => node.block as ImageBlock)
  // In reading order: the ones in front of the text, then those at its seams.
  const pictures = [...loosePictures, ...seamed]

  // 2. Every small picture, the seamed ones too, is as many as the gaps: each goes where the text broke, in order. The
  // one picture too many sits where a stray full stop or comma shows that the break was lost at the start or end.
  const settle = (judge: Judge): boolean => {
    const gaps = texts.reduce((sum, node) => sum + cuts(node.md, judge).gap.filter(Boolean).length, 0)
    const ordered = leading || seamed.length === 0 ? [...pictures] : null
    if (!ordered || gaps === 0) return false
    const edges: { start?: ImageBlock; end?: ImageBlock } = {}
    if (ordered.length === gaps + 1) {
      const atEnd = / [.,;?]\s*$/.test(texts[texts.length - 1].md)
      const atStart = /^\s*[.,;%]/.test(texts[0].md)
      if (atEnd === atStart) return false
      if (atStart) edges.start = ordered.shift()
      else edges.end = ordered.pop()
    } else if (ordered.length !== gaps) {
      return false
    }
    let n = 0
    put(texts, judge, () => ordered[n++] ?? null, edges)
    return true
  }
  const placed = settle(tightGap) || (leading && seamed.length === 0 && settle(looseGap))

  if (placed) {
    for (const node of smalls) node.used = true
  } else if (seamed.length > 0) {
    // 3. Otherwise only the seams are closed, with the pictures that sat in them.
    for (const node of texts) {
      let n = 0
      put([node], () => false, () => node.seamed[n++] ?? null, {})
    }
  }

  return nodes
    .filter((node) => !(node.kind === 'block' && node.used))
    .map((node): Placed =>
      node.kind === 'text'
        ? { kind: 'text', block: { ...node.block, md: node.md }, images: node.images }
        : { kind: 'block', block: node.block },
    )
}
