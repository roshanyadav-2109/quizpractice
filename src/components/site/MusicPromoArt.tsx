/**
 * The picture on the music announcement (MusicPromo.tsx): a small film that loops. A student opens a paper on
 * Quiz Space, presses Music, the panel slides in with its black player, and they put their headphones on and carry on
 * practising while the record turns. Drawn in the site's own illustration style (one even charcoal line, flat colour,
 * a faceless figure) and moved with CSS only; every motion is on one 12-second clock (globals.css, `qs-pa-*`) so the
 * steps stay in order. The still drawing underneath is the last frame, which is what anyone who has asked their
 * device for less motion sees.
 */

/** A rounded line or block in the screen's tiny interface: filled, no outline. */
function Bit({ x, y, w, h = 4, fill = '#d6d3d1', r }: { x: number; y: number; w: number; h?: number; fill?: string; r?: number }) {
  return <rect x={x} y={y} width={w} height={h} rx={r ?? h / 2} fill={fill} stroke="none" />
}

const PAPERS = [
  { x: 192, y: 130, icon: '#EE6C4D' },
  { x: 316, y: 130, icon: '#F4B942' },
  { x: 192, y: 192, icon: '#9CCB8F' },
  { x: 316, y: 192, icon: '#C9B3E6' },
]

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
        {/* 1. The papers */}
        <g className="qs-pa-s1">
          <rect x="180" y="68" width="260" height="24" fill="#ffffff" stroke="none" />
          <rect x="180" y="91" width="260" height="1.5" fill="#e7e5e4" stroke="none" />
          <circle cx="194" cy="80" r="5" fill="#0c0a09" stroke="none" />
          <Bit x={204} y={78} w={40} h={4} fill="#292524" />
          <Bit x={268} y={78} w={22} h={4} />
          <Bit x={296} y={78} w={22} h={4} />
          <Bit x={324} y={78} w={22} h={4} />
          <circle cx="424" cy="80" r="6" fill="#e7e5e4" stroke="none" />
          <Bit x={192} y={104} w={78} h={7} fill="#0c0a09" />
          <Bit x={192} y={117} w={120} h={4} />
          {PAPERS.map((paper, at) => (
            <g key={at}>
              <rect x={paper.x} y={paper.y} width="116" height="54" rx="7" fill="#fafaf9" stroke="#e7e5e4" strokeWidth="2" />
              <rect x={paper.x + 9} y={paper.y + 10} width="20" height="20" rx="6" fill={paper.icon} stroke="none" />
              <Bit x={paper.x + 36} y={paper.y + 13} w={54} h={4} fill="#292524" />
              <Bit x={paper.x + 36} y={paper.y + 24} w={38} h={3.5} />
              <Bit x={paper.x + 9} y={paper.y + 40} w={30} h={5} fill="#eceae8" />
            </g>
          ))}
          <g className="qs-pa-hl">
            <rect x="316" y="130" width="116" height="54" rx="7" fill="#eef3ff" stroke="#2563eb" strokeWidth="2.5" />
            <rect x="325" y="140" width="20" height="20" rx="6" fill="#F4B942" stroke="none" />
            <Bit x={352} y={143} w={54} h={4} fill="#0c0a09" />
            <Bit x={352} y={154} w={38} h={3.5} fill="#a8b8e0" />
            <Bit x={325} y={170} w={30} h={5} fill="#cdd9f5" />
          </g>
        </g>

        {/* 2. The paper open, with Music pressed and its panel in */}
        <g className="qs-pa-s2">
          <rect x="180" y="68" width="260" height="24" fill="#ffffff" stroke="none" />
          <rect x="180" y="91" width="260" height="1.5" fill="#e7e5e4" stroke="none" />
          <path d="M197 80H189M192 76L188 80L192 84" stroke="#292524" strokeWidth="1.8" />
          <Bit x={206} y={78} w={52} h={4} fill="#292524" />
          <rect x="372" y="72" width="58" height="16" rx="8" fill="#ffffff" stroke="#1c1917" strokeWidth="1.8" />
          <circle cx="384" cy="82" r="2.4" fill="#1c1917" stroke="none" />
          <rect x="385.9" y="75.5" width="1.3" height="7" fill="#1c1917" stroke="none" />
          <Bit x={393} y={79} w={26} h={4} fill="#292524" />

          <Bit x={192} y={102} w={30} h={9} fill="#eef3ff" r={4.5} />
          <Bit x={192} y={120} w={124} h={5} fill="#292524" />
          <Bit x={192} y={131} w={92} h={5} fill="#292524" />
          {[148, 166, 184, 202].map((y, at) => (
            <g key={y}>
              <rect
                x="192"
                y={y}
                width="124"
                height="13"
                rx="6.5"
                fill={at === 1 ? '#eef3ff' : '#fafaf9'}
                stroke={at === 1 ? '#2563eb' : '#e7e5e4'}
                strokeWidth={at === 1 ? 2 : 1.6}
              />
              <circle cx="201" cy={y + 6.5} r="3" fill={at === 1 ? '#2563eb' : '#e7e5e4'} stroke="none" />
              <Bit x={209} y={y + 4.8} w={60 + (at % 2) * 20} h={3.4} fill={at === 1 ? '#8aa3e0' : '#d6d3d1'} />
            </g>
          ))}

          {/* The music panel, from the right like the discussion tab */}
          <g className="qs-pa-panel">
            <rect x="326" y="92" width="120" height="170" fill="#ffffff" stroke="none" />
            <rect x="326" y="92" width="1.6" height="170" fill="#e7e5e4" stroke="none" />
            <Bit x={336} y={99} w={42} h={4} fill="#292524" />
            <path d="M424 98L430 104M430 98L424 104" stroke="#78716c" strokeWidth="1.6" />
            <rect x="336" y="110" width="96" height="94" rx="8" fill="#0c0a09" stroke="none" />
            <g className="qs-pa-disc">
              <circle cx="384" cy="141" r="28" fill="#161616" stroke="#2a2a2a" strokeWidth="1.2" />
              <circle cx="384" cy="141" r="23" stroke="#262626" strokeWidth="1" />
              <circle cx="384" cy="141" r="18.5" stroke="#262626" strokeWidth="1" />
              <path d="M384 141L404 124A26 26 0 0 1 410 134Z" fill="#ffffff" opacity=".14" stroke="none" />
              <path d="M384 141L364 158A26 26 0 0 1 358 148Z" fill="#ffffff" opacity=".1" stroke="none" />
              <circle cx="384" cy="141" r="9.5" fill="#EE6C4D" stroke="none" />
              <circle cx="384" cy="141" r="9.5" stroke="#0c0a09" strokeWidth="1.2" />
              <circle cx="384" cy="141" r="2" fill="#0c0a09" stroke="none" />
            </g>
            <rect x="412" y="118" width="2.6" height="6" rx="1.3" fill="#ffffff" stroke="none" className="qs-bar" />
            <rect x="417" y="118" width="2.6" height="6" rx="1.3" fill="#ffffff" stroke="none" className="qs-bar qs-d1" />
            <rect x="422" y="118" width="2.6" height="6" rx="1.3" fill="#ffffff" stroke="none" className="qs-bar qs-d2" />
            <Bit x={346} y={177} w={52} h={3.4} fill="#ffffff" />
            <Bit x={346} y={183} w={30} h={2.6} fill="#78716c" />
            <rect x="346" y="192" width="76" height="2" rx="1" fill="#3f3f46" stroke="none" />
            <rect x="346" y="192" width="38" height="2" rx="1" fill="#ffffff" stroke="none" />
            <circle cx="384" cy="193" r="2.8" fill="#ffffff" stroke="none" />

            {/* Volume, under the player */}
            <path d="M338 214H341L345 211V219L341 216H338Z" fill="#292524" stroke="none" />
            <rect x="351" y="214" width="76" height="2.6" rx="1.3" fill="#e7e5e4" stroke="none" />
            <rect x="351" y="214" width="34" height="2.6" rx="1.3" fill="#0c0a09" stroke="none" />
            <circle cx="385" cy="215.3" r="3" fill="#0c0a09" stroke="none" />

            <rect x="336" y="226" width="96" height="13" rx="6.5" fill="#ffffff" stroke="#d6d3d1" strokeWidth="1.6" />
            <Bit x={346} y={231.6} w={30} h={3} fill="#d6d3d1" />
            <Bit x={336} y={247} w={64} h={4} fill="#e7e5e4" />
          </g>
        </g>
      </g>

      {/* Laptop base */}
      <rect x="146" y="270" width="328" height="20" rx="9" fill="#d6d3d1" />
      <rect x="276" y="270" width="68" height="7" rx="3.5" fill="#a8a29e" stroke="none" />

      {/* The pointer and its two presses */}
      <circle cx="372" cy="146" r="12" fill="#2563eb" stroke="none" className="qs-pa-ripple qs-pa-ripple-a" />
      <circle cx="401" cy="82" r="12" fill="#2563eb" stroke="none" className="qs-pa-ripple qs-pa-ripple-b" />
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
