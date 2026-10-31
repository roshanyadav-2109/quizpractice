import type { MusicSource } from './youtube'

/**
 * The stations offered in the focus-music player. Each is a YouTube video or live stream that its owner lets
 * other sites embed, or a mix: songs from the catalogue (every one of them can be embedded), picked by our own server
 * (src/lib/music/mixes.ts) and played one after another. The player is YouTube's, so the music, its licence and any ads
 * are YouTube's too.
 *
 * To change the list, edit this file. Check a new one first: this address answers 200 with a title only when the
 * video can be embedded, and 401 when its owner has switched embedding off.
 *   https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=<id>&format=json
 * Live streams can go offline; keep a few, so one outage leaves the rest. A playlist of your own works the same:
 * { kind: 'playlist', id: '<the list= part of its address>' }.
 */
export type Mix = 'bollywood' | 'punjabi'

export interface Station {
  id: string
  name: string
  /** One line under the name: what it sounds like, and whose it is. */
  note: string
  source: MusicSource | { kind: 'mix'; mix: Mix }
}

export const STATIONS: readonly Station[] = [
  {
    id: 'lofi-study',
    name: 'Lo-fi study radio',
    note: 'Soft beats, no words. Lofi Girl.',
    source: { kind: 'video', id: 'jfKfPfyJRdk' },
  },
  {
    id: 'bollywood',
    name: 'Bollywood hits',
    note: 'Top Hindi film songs, new and old.',
    source: { kind: 'mix', mix: 'bollywood' },
  },
  {
    id: 'punjabi',
    name: 'Punjabi hits',
    note: 'Karan Aujla, Diljit, AP Dhillon and more.',
    source: { kind: 'mix', mix: 'punjabi' },
  },
  {
    id: 'lofi-relax',
    name: 'Lo-fi relax radio',
    note: 'Slower and calmer. Lofi Girl.',
    source: { kind: 'video', id: '5qap5aO4i9A' },
  },
  {
    id: 'chillhop',
    name: 'Jazzy chill',
    note: 'Lo-fi with a jazz feel. Chillhop Music.',
    source: { kind: 'video', id: '5yx6BWlEVcY' },
  },
  {
    id: 'late-night',
    name: '1 A.M. study session',
    note: 'Quiet, for late-night revision. Lofi Girl.',
    source: { kind: 'video', id: 'lTRiuFIWV54' },
  },
]
