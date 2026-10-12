/**
 * The wave beside the study music, from the sound itself: the page's audio is measured with a Web Audio analyser, and each bar
 * of the wave shows one band of its spectrum. These are the two pure steps, kept apart so they can be tested.
 */

/** The lowest and the highest sound the wave shows, in Hz. Below 60 is rumble, above 12,000 is air. */
const LOW_HZ = 60
const HIGH_HZ = 12000

/**
 * Where each of `bars` bands starts in the analyser's bins (and where the last one ends): `bars + 1` indexes, spaced the way
 * hearing is, so every bar is a similar musical width (many bars for the bass, fewer for the treble).
 */
export function bandEdges(sampleRate: number, fftSize: number, bars: number): number[] {
  const binHz = sampleRate / fftSize
  const high = Math.min(HIGH_HZ, sampleRate / 2 - 1)
  return Array.from({ length: bars + 1 }, (_, i) => Math.max(1, Math.round((LOW_HZ * Math.pow(high / LOW_HZ, i / bars)) / binHz)))
}

/** The loudest bin in each band (0 to 255 as the analyser gives them). A band is at least one bin wide. */
export function bandLevels(data: ArrayLike<number>, edges: readonly number[]): number[] {
  const levels: number[] = []
  for (let i = 0; i < edges.length - 1; i += 1) {
    const from = edges[i]
    const to = Math.max(from + 1, edges[i + 1])
    let loudest = 0
    for (let k = from; k < to && k < data.length; k += 1) if (data[k] > loudest) loudest = data[k]
    levels.push(loudest)
  }
  return levels
}

/**
 * How tall a bar is, 0.14 to 1, against the loudest recent level: the song's loud moments reach the top and its quiet ones stay
 * low, whatever the volume setting.
 */
export function barHeight(level: number, peak: number): number {
  return Math.max(0.14, Math.min(1, Math.pow(level / Math.max(1, peak), 1.15)))
}

/** The running loudest level: it falls slowly, rises at once, and never below a floor so silence does not fill the bars. */
export function nextPeak(previous: number, frameTop: number): number {
  return Math.max(previous * 0.992, frameTop, 50)
}
