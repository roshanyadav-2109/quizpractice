import type { Edge } from './search'

/** The map the student plays on: six cities, eight roads. Its best free road is not on the normal route. */
export const PLAY_MAP = {
  pos: [[60, 130], [180, 50], [180, 210], [320, 50], [320, 210], [440, 130]] as [number, number][],
  edges: [[0, 1, 2], [0, 2, 3], [1, 3, 3], [2, 4, 7], [3, 4, 4], [3, 5, 12], [4, 5, 6], [1, 2, 6]] as Edge[],
}

/** The small map the search is shown on (the example in the question). */
export const SEARCH_MAP = {
  n: 4,
  pos: [[70, 105], [215, 45], [215, 165], [370, 105]] as [number, number][],
  edges: [[0, 1, 5], [1, 3, 6], [0, 2, 2], [2, 3, 20]] as Edge[],
}
