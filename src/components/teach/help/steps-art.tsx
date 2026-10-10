import type { ReactNode } from 'react'

/**
 * The six steps of the guide's first chapter, drawn in the site's illustration style: thick dark
 * outlines, flat fills, faceless people. Decorative: each step's title says what it shows.
 */

const K = '#1d1d22'
const CORAL = '#f2694a'
const BLUE = '#3c7beb'
const YELLOW = '#f7c846'
const TEAL = '#13857a'
const MINT = '#cfede6'
const GREY = '#d9dadf'
const RED = '#e5484d'
const GREEN = '#2fa36b'
const SKIN = '#f6cdb0'
const HAIR = '#3a2b27'

function Art({ children, label }: { children: ReactNode; label: string }) {
  return (
    <svg
      viewBox="0 0 240 160"
      role="img"
      aria-label={label}
      className="h-full w-full"
      fill="none"
      stroke={K}
      strokeWidth={5}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  )
}

/** Step 1: a queue of questions, one picked. */
export function PickArt() {
  return (
    <Art label="A list of questions with one picked">
      <rect x="40" y="20" width="150" height="120" rx="12" fill="#fff" />
      <path d="M52 20h126a12 12 0 0 1 12 12v14H40V32a12 12 0 0 1 12-12z" fill={MINT} />
      <circle cx="56" cy="33" r="4" fill={K} stroke="none" />
      <rect x="66" y="30" width="40" height="6" rx="3" fill={K} stroke="none" opacity=".75" />
      {[58, 84, 110].map((y, index) => (
        <g key={y}>
          {index === 1 ? <rect x="46" y={y - 6} width="138" height="28" rx="8" fill="#fff4d6" stroke="none" /> : null}
          <rect x="52" y={y} width="16" height="16" rx="4" fill={index === 1 ? YELLOW : GREY} strokeWidth={3.5} />
          <rect x="76" y={y + 2} width="52" height="5" rx="2.5" fill={GREY} stroke="none" />
          <rect x="76" y={y + 10} width="34" height="5" rx="2.5" fill={GREY} stroke="none" />
          <rect x="146" y={y + 1} width="34" height="14" rx="7" fill={index === 1 ? TEAL : '#fff'} strokeWidth={3.5} />
          {index === 1 ? <path d="M157 92h12m-4-4 4 4-4 4" stroke="#fff" strokeWidth={3} /> : null}
        </g>
      ))}
      <path d="M172 98v32l8.5-8 6.5 14 7-3.2-6.5-14H199z" fill="#fff" strokeWidth={4.5} />
      <path d="M204 62l8-6M206 76h10M200 50l3-9" stroke={CORAL} />
    </Art>
  )
}

/** Step 2: the question and its answer, read closely. */
export function ReadArt() {
  return (
    <Art label="A laptop showing a question, read through a magnifying glass">
      <rect x="50" y="20" width="140" height="94" rx="9" fill="#fff" />
      <rect x="59" y="29" width="122" height="76" rx="4" fill="#eef4ff" strokeWidth={3.5} />
      <rect x="67" y="37" width="70" height="6" rx="3" fill={K} stroke="none" opacity=".7" />
      <rect x="67" y="48" width="52" height="5" rx="2.5" fill={GREY} stroke="none" />
      {[60, 73, 86].map((y, index) => (
        <g key={y}>
          <rect x="67" y={y} width="78" height="10" rx="5" fill={index === 1 ? '#d6f2e3' : '#fff'} stroke={index === 1 ? GREEN : K} strokeWidth={2.5} />
          <circle cx="73" cy={y + 5} r="2.5" fill={index === 1 ? GREEN : '#fff'} stroke={index === 1 ? GREEN : K} strokeWidth={2} />
        </g>
      ))}
      <path d="M34 114h172l-11 18H45z" fill={GREY} />
      <path d="M104 121h32" strokeWidth={3.5} />
      <circle cx="176" cy="70" r="22" fill="#fff" fillOpacity=".55" strokeWidth={6} />
      <path d="M192 86l18 18" strokeWidth={11} />
      <path d="M192 86l18 18" stroke={CORAL} strokeWidth={5} />
      <path d="M166 58a14 14 0 0 1 12-4" stroke="#fff" strokeWidth={4} />
    </Art>
  )
}

/** Step 3: working it out on the whiteboard. */
export function BoardArt() {
  return (
    <Art label="A whiteboard with circles, arrows and working on it">
      <path d="M86 112l-12 34M154 112l12 34M120 112v30" strokeWidth={5} />
      <rect x="40" y="16" width="160" height="98" rx="7" fill="#fff" />
      <rect x="62" y="110" width="116" height="9" rx="3.5" fill={CORAL} strokeWidth={4} />
      <path d="M58 40c6-6 12 6 18 0s12 6 18 0" stroke={BLUE} strokeWidth={4.5} />
      <ellipse cx="76" cy="40" rx="27" ry="13" stroke={RED} strokeWidth={4} transform="rotate(-6 76 40)" />
      <path d="M106 44c14 6 26 10 40 8" stroke={RED} strokeWidth={4} />
      <path d="M140 46l7 6-8 5" stroke={RED} strokeWidth={4} />
      <path d="M154 52c5-7 10 5 15-2s9 4 14-1" stroke={RED} strokeWidth={4} />
      <path d="M58 70c5-6 10 5 15 0s10 5 15 0 10 5 15 0" stroke={K} strokeWidth={4} />
      <path d="M58 90c5-6 10 5 15 0s10 5 15 0" stroke={GREEN} strokeWidth={4.5} />
      <path d="M56 101h52" stroke={GREEN} strokeWidth={4} />
      <rect x="128" y="66" width="52" height="30" rx="4" stroke={BLUE} strokeWidth={4} />
      <path d="M138 81c4-5 8 4 12 0s8 4 12 0" stroke={BLUE} strokeWidth={4} />
      <g transform="rotate(38 204 112)">
        <rect x="196" y="78" width="16" height="50" rx="5" fill={BLUE} strokeWidth={4.5} />
        <path d="M196 128l8 16 8-16" fill={SKIN} strokeWidth={4.5} />
        <path d="M201.5 138.5l2.5 5.5 2.5-5.5" fill={K} strokeWidth={2.5} />
      </g>
    </Art>
  )
}

/** Step 4: recording a video, with the microphone on. */
export function RecordArt() {
  return (
    <Art label="A microphone recording, with sound waves">
      <path d="M58 54c-8 14-8 30 0 44M42 44c-13 21-13 43 0 64" stroke={BLUE} strokeWidth={5} />
      <path d="M182 54c8 14 8 30 0 44M198 44c13 21 13 43 0 64" stroke={BLUE} strokeWidth={5} />
      <rect x="98" y="18" width="44" height="72" rx="22" fill={GREY} />
      <path d="M108 38h24M106 52h28M108 66h24" strokeWidth={3.5} />
      <path d="M86 66a34 34 0 0 0 68 0" strokeWidth={5} />
      <path d="M120 100v22" strokeWidth={6} />
      <rect x="94" y="122" width="52" height="12" rx="6" fill={CORAL} />
      <circle cx="204" cy="22" r="11" fill={RED} />
      <circle cx="204" cy="22" r="17" stroke={RED} strokeWidth={3} opacity=".45" />
      <circle cx="200.5" cy="18.5" r="3" fill="#fff" stroke="none" />
    </Art>
  )
}

/** Step 5: writing the explanation, words, maths and code. */
export function WriteArt() {
  return (
    <Art label="A page with writing, a formula and code, and a pencil">
      <path d="M62 14h88l24 24v108H62z" fill="#fff" />
      <path d="M150 14v24h24" fill={GREY} />
      <rect x="74" y="30" width="58" height="6" rx="3" fill={K} stroke="none" opacity=".75" />
      <rect x="74" y="44" width="84" height="5" rx="2.5" fill={GREY} stroke="none" />
      <rect x="74" y="55" width="70" height="5" rx="2.5" fill={GREY} stroke="none" />
      <path d="M78 74h22M89 66v-1M80 84h18" stroke={BLUE} strokeWidth={4} />
      <path d="M104 74h8M108 70v8" stroke={BLUE} strokeWidth={4} />
      <path d="M120 66l6 16 8-24h18" stroke={BLUE} strokeWidth={4} />
      <rect x="74" y="94" width="86" height="34" rx="5" fill="#f1f3f9" strokeWidth={3.5} />
      <path d="M86 104l-6 7 6 7M100 104l6 7-6 7" stroke={TEAL} strokeWidth={3.5} />
      <rect x="114" y="108" width="34" height="5" rx="2.5" fill={TEAL} stroke="none" opacity=".7" />
      <g transform="rotate(40 178 92)">
        <rect x="170" y="44" width="18" height="70" rx="3" fill={YELLOW} strokeWidth={4.5} />
        <rect x="170" y="36" width="18" height="14" rx="4" fill={CORAL} strokeWidth={4.5} />
        <path d="M170 114l9 18 9-18" fill={SKIN} strokeWidth={4.5} />
        <path d="M176 126l3 6 3-6" fill={K} strokeWidth={2.5} />
      </g>
    </Art>
  )
}

/** Step 6: sent, and seen by every student. */
export function SendArt() {
  return (
    <Art label="A paper plane flying to three students">
      <path d="M22 118c18 2 30-6 40-18" strokeDasharray="2 10" strokeWidth={4} />
      <path d="M44 92l76-36-22 54-14-16z" fill="#fff" />
      <path d="M84 94l36-38" strokeWidth={4} />
      <path d="M84 94l-2 20" fill={GREY} strokeWidth={4} />
      <g strokeWidth={4.5} transform="translate(-12 0)">
        <circle cx="150" cy="96" r="13" fill={GREY} />
        <path d="M128 136a22 22 0 0 1 44 0z" fill={GREY} />
        <circle cx="216" cy="96" r="13" fill={GREY} />
        <path d="M194 136a22 22 0 0 1 44 0z" fill={GREY} />
        <circle cx="183" cy="86" r="16" fill={SKIN} />
        <path d="M167 80a16 14 0 0 1 32 0c-6-4-26-4-32 0z" fill={HAIR} strokeWidth={4} />
        <path d="M156 136a27 27 0 0 1 54 0z" fill={CORAL} />
      </g>
      <circle cx="171" cy="44" r="15" fill={GREEN} />
      <path d="M164 44l5 5 9-10" stroke="#fff" strokeWidth={4.5} />
      <path d="M148 34l-6-5M194 34l6-5M171 22v-7" stroke={CORAL} strokeWidth={4} />
    </Art>
  )
}

export const STEP_ART = [PickArt, ReadArt, BoardArt, RecordArt, WriteArt, SendArt] as const
