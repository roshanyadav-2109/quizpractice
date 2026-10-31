/**
 * Whether the focus-music player shows YouTube's own player on the screen.
 *
 * false: the player plays out of sight, so nothing on the screen changes while it plays. YouTube's rules for
 *        embedded players ask for a visible player of at least 200 x 200 pixels, so this setting is outside them,
 *        and YouTube could one day limit embedding on the site because of it. The panel therefore always shows
 *        what is playing, with a link to it on YouTube.
 * true:  the player is shown in the corner at the size YouTube asks for. Switch to this if YouTube objects.
 */
export const SHOW_PLAYER = false

/**
 * A search for which the catalogue has fewer songs than this with every word typed may also ask YouTube's own search,
 * once the typing has settled: the player asks again with `live=1` after SETTLED_MS. A live search costs 100 of the
 * site's daily quota points, so a half-typed word ("kes") never spends one.
 */
export const LIVE_BELOW = 5
export const SETTLED_MS = 1000
