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
