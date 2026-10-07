/**
 * The picture on the music announcement (MusicPromo.tsx): a small film that loops. A student scrolls the Quiz Space
 * home page, opens a paper, presses "Practise with answers", then presses Music on the practice screen; the music
 * panel slides in, the student puts their headphones on and carries on while the record turns.
 *
 * The laptop shows the real site: the screens are captures of the pages themselves (public/promo/), taken by running
 * the site, so they are the same layout, type and colours. Only the pointer, the headphones, the student and the
 * record are drawn on top. Everything moves on one 15-second clock (globals.css, `qs-pa-*`). With no animation the
 * drawing is the last frame, which is what anyone who has asked their device for less motion sees.
 *
 * To refresh the screens after a redesign, capture the pages again at 1024 x 749 and replace the files in
 * public/promo/ (home.jpg is the whole top of the home page, 1500 tall; panel.jpg is the music panel on its own;
 * disc.png is its record on a see-through ground).
 */

/** The laptop's screen is 260 x 190 at (180, 68); a page captured at 1024 x 749 is scaled into it. */
const S = 260 / 1024
const sx = (x: number) => 180 + x * S
const sy = (y: number) => 68 + y * S

// Where things are on the captured pages (css pixels at 1024 wide), found when the captures were made.
const PANEL = { x: 718, y: 57.6, w: 306, h: 691.4 }
const DISC = { x: 806.7, y: 126, w: 129.6 }

function Note({ x, y, scale, fill, stroke = 4.5 }: { x: number; y: number; scale: number; fill: string; stroke?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <ellipse cx="0" cy="22" rx="10" ry="7.5" transform="rotate(-20 0 22)" fill={fill} strokeWidth={stroke} />
      <path d="M9 20V-12Q22 -8 24 6" strokeWidth={stroke} />
    </g>
  )
}

export function MusicPromoArt({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 20 480 306"
      role="img"
      aria-label="A student opens a paper on Quiz Space, presses Music, puts on headphones and keeps practising while a record turns"
      className={className}
      fill="none"
      stroke="#1c1917"
      strokeWidth={6}
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <defs>
        <clipPath id="qs-pa-screen">
          <rect x="180" y="68" width="260" height="190" rx="5" />
        </clipPath>
      </defs>

      {/* Ground and sky */}
      <circle cx="256" cy="172" r="150" fill="#eef3ff" stroke="none" />
      <circle cx="40" cy="70" r="8" fill="#F4B942" stroke="none" className="qs-twinkle" />
      <circle cx="446" cy="40" r="6" fill="#EE6C4D" stroke="none" className="qs-twinkle qs-d2" />
      <circle cx="466" cy="222" r="7" fill="#9CCB8F" stroke="none" className="qs-twinkle qs-d3" />
      <circle cx="92" cy="36" r="5" fill="#C9B3E6" stroke="none" className="qs-twinkle qs-d1" />

      {/* The student, seen from behind and the side, facing the screen */}
      <g transform="translate(-18 14) scale(.92)">
        <rect x="46" y="188" width="58" height="124" rx="26" fill="#57534e" />
        <path d="M76 302V252Q76 206 122 206Q168 206 168 252V302Z" fill="#EE6C4D" />
        <rect x="110" y="188" width="24" height="26" rx="9" fill="#F7C9A9" />
        <g className="qs-type">
          <path d="M148 240Q190 238 214 262" stroke="#1c1917" strokeWidth="32" />
          <path d="M148 240Q190 238 214 262" stroke="#EE6C4D" strokeWidth="21" />
          <circle cx="220" cy="264" r="13" fill="#F7C9A9" />
        </g>
        <g className="qs-pa-bob">
          <ellipse cx="124" cy="158" rx="41" ry="45" fill="#F7C9A9" />
          <path d="M84 160C76 110 118 94 152 104C180 112 178 146 168 164C160 140 140 126 118 130C100 134 90 146 84 160Z" fill="#292524" />
        </g>
      </g>

      {/* Desk */}
      <rect x="10" y="290" width="460" height="28" rx="10" fill="#D4863F" />

      {/* The headphones: on the desk at first, then onto the head once Music is pressed */}
      <g transform="translate(-18 14) scale(.92)">
        <g className="qs-pa-bob">
          <g className="qs-pa-hp">
            <path d="M85 150C85 92 165 92 165 152" stroke="#1c1917" strokeWidth="9" />
            <path d="M85 150C85 92 165 92 165 152" stroke="#2563eb" strokeWidth="3.5" />
            <rect x="78" y="136" width="20" height="38" rx="10" fill="#1d4ed8" />
            <rect x="152" y="140" width="24" height="42" rx="12" fill="#2563eb" />
          </g>
        </g>
      </g>

      {/* Sound reaching the student, once the headphones are on */}
      <path d="M160 160Q168 169 160 178" stroke="#2563eb" strokeWidth="4" className="qs-pa-wave" />
      <path d="M168 153Q180 169 168 185" stroke="#2563eb" strokeWidth="4" className="qs-pa-wave qs-pa-wave-b" />

      {/* Laptop */}
      <rect x="168" y="56" width="284" height="214" rx="14" fill="#44403c" />
      <circle cx="310" cy="62" r="1.8" fill="#a8a29e" stroke="none" />
      <rect x="180" y="68" width="260" height="190" rx="5" fill="#ffffff" stroke="none" />

      <g clipPath="url(#qs-pa-screen)">
        {/* 1. The home page, scrolled to the latest papers */}
        <g className="qs-pa-s1">
          <g className="qs-pa-scroll">
            <image href="/promo/home.jpg" x="180" y="68" width="260" height={1500 * S} preserveAspectRatio="none" />
          </g>
        </g>

        {/* 2. The paper */}
        <g className="qs-pa-s2">
          <image href="/promo/paper.jpg" x="180" y="68" width="260" height="190" preserveAspectRatio="none" />
        </g>

        {/* 3. The practice screen, then the music panel from the right with the record turning */}
        <g className="qs-pa-s3">
          <image href="/promo/practice.jpg" x="180" y="68" width="260" height="190" preserveAspectRatio="none" />
          <g className="qs-pa-panel">
            <image href="/promo/panel.jpg" x={sx(PANEL.x)} y={sy(PANEL.y)} width={PANEL.w * S} height={PANEL.h * S} preserveAspectRatio="none" />
            <g className="qs-pa-disc">
              <image href="/promo/disc.png" x={sx(DISC.x)} y={sy(DISC.y)} width={DISC.w * S} height={DISC.w * S} />
            </g>
          </g>
        </g>
      </g>

      {/* Laptop base */}
      <rect x="146" y="270" width="328" height="20" rx="9" fill="#d6d3d1" />
      <rect x="276" y="270" width="68" height="7" rx="3.5" fill="#a8a29e" stroke="none" />

      {/* The pointer and its three presses */}
      <circle cx="403" cy="184" r="10" fill="#2563eb" stroke="none" className="qs-pa-ripple qs-pa-ripple-a" />
      <circle cx="398" cy="150" r="10" fill="#2563eb" stroke="none" className="qs-pa-ripple qs-pa-ripple-b" />
      <circle cx="424.5" cy="75" r="10" fill="#2563eb" stroke="none" className="qs-pa-ripple qs-pa-ripple-c" />
      <g className="qs-pa-cursor">
        <path d="M0 0V18L4.8 13.8L8 21L11 19.7L7.9 12.6H13.6Z" fill="#0c0a09" stroke="#ffffff" strokeWidth="1.6" />
      </g>

      {/* Notes rising, once the music is on */}
      <g className="qs-pa-note qs-pa-note-a">
        <Note x={52} y={96} scale={1} fill="#EE6C4D" />
      </g>
      <g className="qs-pa-note qs-pa-note-b">
        <Note x={118} y={62} scale={0.82} fill="#F4B942" />
      </g>
      <g className="qs-pa-note qs-pa-note-c">
        <Note x={22} y={150} scale={0.62} fill="#9CCB8F" stroke={5.5} />
      </g>
    </svg>
  )
}
