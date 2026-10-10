// Written by a script from the screenshots in public/art/teach-help: each one's size on screen (CSS px)
// and where each numbered marker is anchored (% of its width and height) and on which side of its target it sits.
// Retake the screenshots, then rewrite this.

/** Where a marker sits against its anchor: at a corner, beside, under, or on it. */
export type Side = 'tl' | 'tr' | 'l' | 'r' | 'b' | 'c'

export const SHOTS = {
  'desk': { w: 1440, h: 1040, markers: [[91.0, 5.19, 'l'], [24.22, 70.49, 'r'], [98.96, 70.49, 'r']] },
  'queue': { w: 1440, h: 1040, markers: [[18.04, 28.2, 'l'], [44.15, 34.7, 'r'], [53.84, 53.18, 'r'], [91.57, 30.89, 'l']] },
  'studio': { w: 1440, h: 900, markers: [[2.25, 5.08, 'b'], [81.17, 2.74, 'l'], [7.35, 8.86, 'r'], [12.36, 60.22, 'r'], [29.44, 64.66, 'r'], [45.4, 8.2, 'r']] },
  'toolbar': { w: 1409, h: 57, markers: [[0.72, 17.82, 'tl'], [14.52, 17.82, 'tl'], [16.89, 17.82, 'tl'], [30.24, 17.82, 'tl'], [39.0, 17.82, 'tl'], [47.75, 17.82, 'tl']] },
  'board': { w: 1417, h: 990, markers: [[39.45, 16.0, 'l'], [47.76, 18.5, 'tl'], [17.47, 49.33, 'r'], [11.99, 91.15, 'tr'], [12.04, 2.44, 'r'], [45.73, 2.47, 'r']] },
  'card-menu': { w: 266, h: 121, markers: [] },
  'shape-menu': { w: 150, h: 242, markers: [] },
  'rec-setup': { w: 1413, h: 76, markers: [[86.98, 49.4, 'l']] },
  'rec-ready': { w: 1413, h: 76, markers: [[1.37, 30.45, 'tl'], [25.58, 30.45, 'tl'], [98.55, 26.32, 'tr']] },
  'rec-countdown': { w: 1413, h: 76, markers: [] },
  'rec-live': { w: 1413, h: 76, markers: [] },
  'video-frame': { w: 1366, h: 768, markers: [[2.4, 4.2, 'c'], [45.54, 36.03, 'c'], [83.54, 74.05, 'c']] },
  'onair': { w: 346, h: 234, markers: [] },
  'review': { w: 1398, h: 873, markers: [[9.63, 94.02, 'tr'], [18.7, 94.02, 'tr']] },
  'upload': { w: 1398, h: 406, markers: [[0.93, 11.78, 'l'], [0.93, 65.15, 'l'], [1.14, 80.33, 'tl'], [13.88, 91.63, 'r']] },
  'link': { w: 962, h: 138, markers: [[5.51, 61.9, 'tl'], [86.46, 61.18, 'tl']] },
  'editor': { w: 973, h: 910, markers: [[82.02, 2.83, 'l'], [88.6, 7.74, 'l'], [1.4, 95.31, 'tl']] },
  'editor-preview': { w: 985, h: 909, markers: [[98.82, 2.38, 'r'], [1.38, 94.49, 'tl']] },
  'board-page-dialog': { w: 520, h: 366, markers: [[33.26, 18.31, 'r'], [96.35, 33.3, 'tr'], [96.35, 56.76, 'tr'], [96.35, 84.93, 'tr']] },
  'sent-back': { w: 973, h: 91, markers: [] },
  'copies': { w: 423, h: 180, markers: [] },
  'shuffled': { w: 423, h: 132, markers: [] },
  'report': { w: 423, h: 198, markers: [[94.85, 33.51, 'tr'], [27.35, 74.04, 'tr']] },
  'reported': { w: 423, h: 140, markers: [] },
} as const satisfies Record<string, { w: number; h: number; markers: readonly (readonly [number, number, Side])[] }>

export type ShotName = keyof typeof SHOTS
