/**
 * The picture on the music announcement (MusicPromo.tsx): a student at a laptop with headphones on, a paper open on
 * the screen and a "now playing" bar under it, notes floating up. Drawn in the site's own illustration style (one
 * even charcoal line, flat colour, a faceless figure, white ground) and animated with CSS only: the head nods, the
 * hand moves, the notes rise, the bars on the screen dance. The motion rules are in globals.css and stop for anyone
 * who has asked their device for less motion.
 */
export function MusicPromoArt({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="14 22 456 316"
      role="img"
      aria-label="A student wearing headphones practises a Quiz Space paper on a laptop while music plays"
      className={className}
      fill="none"
      stroke="#1c1917"
      strokeWidth={6}
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <circle cx="252" cy="178" r="150" fill="#eef3ff" stroke="none"/>
      <circle cx="58" cy="86" r="8" fill="#F4B942" stroke="none" className="qs-twinkle"/>
      <circle cx="428" cy="58" r="6" fill="#EE6C4D" stroke="none" className="qs-twinkle qs-d2"/>
      <circle cx="446" cy="236" r="7" fill="#9CCB8F" stroke="none" className="qs-twinkle qs-d3"/>
      <circle cx="92" cy="40" r="5" fill="#C9B3E6" stroke="none" className="qs-twinkle qs-d1"/>
      <rect x="46" y="188" width="58" height="124" rx="26" fill="#57534e"/>
      <path d="M76 302V252Q76 206 122 206Q168 206 168 252V302Z" fill="#EE6C4D"/>
      <rect x="110" y="188" width="24" height="26" rx="9" fill="#F7C9A9"/>
      <g className="qs-type">
        <path d="M148 240Q190 238 214 262" stroke="#1c1917" strokeWidth="32"/>
        <path d="M148 240Q190 238 214 262" stroke="#EE6C4D" strokeWidth="21"/>
        <circle cx="220" cy="264" r="13" fill="#F7C9A9"/>
      </g>
      <g className="qs-bob">
        <ellipse cx="124" cy="158" rx="41" ry="45" fill="#F7C9A9"/>
        <path d="M84 160C76 110 118 94 152 104C180 112 178 146 168 164C160 140 140 126 118 130C100 134 90 146 84 160Z" fill="#292524"/>
        <path d="M85 150C85 92 165 92 165 152" stroke="#1c1917" strokeWidth="9"/>
        <path d="M85 150C85 92 165 92 165 152" stroke="#2563eb" strokeWidth="3.5"/>
        <rect x="152" y="140" width="24" height="42" rx="12" fill="#2563eb"/>
      </g>
      <path d="M188 150Q198 161 188 172" stroke="#2563eb" strokeWidth="4" className="qs-wave"/>
      <path d="M198 142Q212 161 198 180" stroke="#2563eb" strokeWidth="4" className="qs-wave qs-d2"/>
      <rect x="22" y="298" width="436" height="30" rx="10" fill="#D4863F"/>
      <rect x="226" y="108" width="214" height="160" rx="12" fill="#44403c"/>
      <rect x="238" y="120" width="190" height="136" rx="6" fill="#ffffff" strokeWidth="3"/>
      <circle cx="251" cy="133" r="5" fill="#0c0a09" stroke="none"/>
      <path d="M262 133H300" stroke="#d6d3d1" strokeWidth="4"/>
      <path d="M252 152H398" stroke="#a8a29e" strokeWidth="5"/>
      <path d="M252 164H352" stroke="#d6d3d1" strokeWidth="5"/>
      <rect x="252" y="176" width="162" height="14" rx="7" fill="#f5f5f4" stroke="#d6d3d1" strokeWidth="2.5"/>
      <rect x="252" y="194" width="162" height="14" rx="7" fill="#eef3ff" stroke="#2563eb" strokeWidth="3"/>
      <circle cx="262" cy="201" r="4.5" fill="#2563eb" stroke="none"/>
      <rect x="252" y="212" width="162" height="14" rx="7" fill="#f5f5f4" stroke="#d6d3d1" strokeWidth="2.5"/>
      <rect x="252" y="233" width="162" height="17" rx="8.5" fill="#0c0a09" stroke="none"/>
      <rect x="262" y="238" width="3.5" height="7" rx="1.75" fill="#ffffff" stroke="none" className="qs-bar"/>
      <rect x="269" y="238" width="3.5" height="7" rx="1.75" fill="#ffffff" stroke="none" className="qs-bar qs-d1"/>
      <rect x="276" y="238" width="3.5" height="7" rx="1.75" fill="#ffffff" stroke="none" className="qs-bar qs-d2"/>
      <rect x="286" y="239.5" width="66" height="4" rx="2" fill="#78716c" stroke="none"/>
      <rect x="400" y="240" width="4" height="3" rx="1" fill="#78716c" stroke="none"/>
      <rect x="204" y="268" width="258" height="22" rx="9" fill="#d6d3d1"/>
      <rect x="300" y="268" width="66" height="7" rx="3.5" fill="#a8a29e" stroke="none"/>
      <g className="qs-note"><g transform="translate(262 70)"><ellipse cx="0" cy="22" rx="10" ry="7.5" transform="rotate(-20 0 22)" fill="#EE6C4D" strokeWidth="4.5"/><path d="M9 20V-12Q22 -8 24 6" strokeWidth="4.5"/></g></g>
      <g className="qs-note qs-d2"><g transform="translate(366 52) scale(.85)"><ellipse cx="0" cy="22" rx="10" ry="7.5" transform="rotate(-20 0 22)" fill="#F4B942" strokeWidth="4.5"/><path d="M9 20V-12Q22 -8 24 6" strokeWidth="4.5"/></g></g>
      <g className="qs-note qs-d3"><g transform="translate(206 64) scale(.6)"><ellipse cx="0" cy="22" rx="10" ry="7.5" transform="rotate(-20 0 22)" fill="#9CCB8F" strokeWidth="5.5"/><path d="M9 20V-12Q22 -8 24 6" strokeWidth="5.5"/></g></g>
    </svg>
  )
}
