/**
 * Types what is already on the page, letter by letter, without touching it: the text not yet reached is painted
 * invisible with a highlight (::highlight(qs-untyped) in globals.css), so maths, tables and layout stay exactly as
 * drawn. A long solution is typed faster so that none takes more than a few seconds; a click or a key shows it all.
 * Where the browser has no highlights, the solution is simply there.
 */
export function typeOut(root: HTMLElement): () => void {
  const highlights = typeof CSS !== 'undefined' && 'highlights' in CSS ? CSS.highlights : null
  if (!highlights) return () => {}

  const nodes: Text[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    // MathML kept for screen readers is never painted, so it would only be time spent typing nothing.
    if (node.data.trim() && !node.parentElement?.closest('.katex-mathml')) nodes.push(node)
  }
  if (!nodes.length) return () => {}

  const total = nodes.reduce((sum, node) => sum + node.length, 0)
  const length = Math.min(3500, Math.max(900, total * 9))
  const last = nodes[nodes.length - 1]
  const range = document.createRange()
  range.setStart(nodes[0], 0)
  range.setEnd(last, last.length)
  highlights.set('qs-untyped', new Highlight(range))

  const started = performance.now()
  let frame = 0
  const stop = () => {
    cancelAnimationFrame(frame)
    highlights.delete('qs-untyped')
    window.removeEventListener('pointerdown', stop, true)
    window.removeEventListener('keydown', stop, true)
  }
  const step = (time: number) => {
    let left = Math.floor((Math.max(0, time - started) / length) * total)
    if (left >= total) return stop()
    for (const node of nodes) {
      if (left <= node.length) {
        // The page may have redrawn this text since: then show everything rather than hide the wrong part.
        if (!node.isConnected) return stop()
        range.setStart(node, left)
        break
      }
      left -= node.length
    }
    frame = requestAnimationFrame(step)
  }
  frame = requestAnimationFrame(step)
  window.addEventListener('pointerdown', stop, true)
  window.addEventListener('keydown', stop, true)
  return stop
}
