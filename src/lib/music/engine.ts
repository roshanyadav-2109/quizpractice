/**
 * Calm background sound, made in the student's browser with the Web Audio API.
 *
 * Nothing is downloaded and nothing is licensed: every sound is generated here (filtered noise for rain, waves and a
 * low hum; slow chords and the occasional soft bell for the "pads"). There is no video, no window and no ad, so
 * nothing on the screen changes while it plays. It starts only from a button press, as browsers require.
 */

export type SoundId = 'rain' | 'ocean' | 'deep' | 'pads'

export interface Sound {
  id: SoundId
  name: string
  /** One line: what it sounds like. */
  note: string
}

export const SOUNDS: readonly Sound[] = [
  { id: 'rain', name: 'Soft rain', note: 'A steady, gentle shower.' },
  { id: 'ocean', name: 'Slow waves', note: 'Waves rolling in and out, far away.' },
  { id: 'deep', name: 'Deep focus', note: 'A low, even hum that hides other noise.' },
  { id: 'pads', name: 'Quiet chords', note: 'Slow chords and a soft bell now and then.' },
]

export interface SoundHandle {
  /** 0 to 1. */
  setVolume(volume: number): void
  /** Fades out, then frees everything. */
  stop(): void
}

/** The pitch of a MIDI note number, in hertz (69 is the A above middle C, 440 Hz). */
export function midiToHz(note: number): number {
  return 440 * Math.pow(2, (note - 69) / 12)
}

/** Four slow chords, each as MIDI notes: Cmaj9, Am9, Fmaj7 and G6/9. They flow into one another. */
export const CHORDS: readonly (readonly number[])[] = [
  [48, 52, 55, 62],
  [45, 52, 55, 59],
  [41, 48, 52, 57],
  [43, 50, 55, 59],
]

/** A calm major pentatonic scale over two octaves: no note in it clashes with another. */
export const BELLS: readonly number[] = [72, 74, 76, 79, 81, 84, 86, 88]

const FADE_IN_S = 2.5
const FADE_OUT_S = 1.2

type Kind = 'white' | 'pink' | 'brown'

/** Looping noise. The end is blended into the start, so the loop has no click. */
function noiseBuffer(ctx: AudioContext, kind: Kind, seconds = 8): AudioBuffer {
  const rate = ctx.sampleRate
  const length = Math.floor(rate * seconds)
  const blend = Math.floor(rate * 0.6)
  const buffer = ctx.createBuffer(2, length, rate)
  for (let channel = 0; channel < 2; channel++) {
    const raw = new Float32Array(length + blend)
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0
    let last = 0
    for (let i = 0; i < raw.length; i++) {
      const white = Math.random() * 2 - 1
      if (kind === 'white') {
        raw[i] = white * 0.5
      } else if (kind === 'pink') {
        b0 = 0.99886 * b0 + white * 0.0555179
        b1 = 0.99332 * b1 + white * 0.0750759
        b2 = 0.969 * b2 + white * 0.153852
        b3 = 0.8665 * b3 + white * 0.3104856
        b4 = 0.55 * b4 + white * 0.5329522
        b5 = -0.7616 * b5 - white * 0.016898
        raw[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11
        b6 = white * 0.115926
      } else {
        last = (last + 0.02 * white) / 1.02
        raw[i] = last * 3.5
      }
    }
    const out = buffer.getChannelData(channel)
    for (let i = 0; i < length; i++) {
      if (i < blend) {
        const weight = i / blend
        out[i] = raw[i] * weight + raw[length + i] * (1 - weight)
      } else {
        out[i] = raw[i]
      }
    }
  }
  return buffer
}

/** A soft room: a few seconds of fading noise, for the chords and bells to sit in. */
function reverbBuffer(ctx: AudioContext, seconds = 4): AudioBuffer {
  const rate = ctx.sampleRate
  const length = Math.floor(rate * seconds)
  const buffer = ctx.createBuffer(2, length, rate)
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel)
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 3)
  }
  return buffer
}

function looped(ctx: AudioContext, kind: Kind): AudioBufferSourceNode {
  const source = ctx.createBufferSource()
  source.buffer = noiseBuffer(ctx, kind)
  source.loop = true
  return source
}

/** A slow wobble in a gain or a filter, so the sound breathes instead of staying flat. */
function slowly(ctx: AudioContext, target: AudioParam, depth: number, hertz: number): OscillatorNode {
  const wobble = ctx.createOscillator()
  wobble.frequency.value = hertz
  const amount = ctx.createGain()
  amount.gain.value = depth
  wobble.connect(amount).connect(target)
  wobble.start()
  return wobble
}

/** Starts a sound. Call it from a click or tap; the returned handle changes its volume and stops it. */
export function startSound(id: SoundId, volume: number): SoundHandle | null {
  if (typeof window === 'undefined') return null
  const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Context) return null

  const ctx = new Context()
  void ctx.resume()
  const master = ctx.createGain()
  master.gain.value = 0
  master.connect(ctx.destination)

  const sources: AudioScheduledSourceNode[] = []
  const timers: number[] = []
  const track = <T extends AudioScheduledSourceNode>(node: T): T => {
    sources.push(node)
    return node
  }

  if (id === 'rain') {
    // A shower: hiss between the low and high ends, with a faint low patter under it.
    const hiss = track(looped(ctx, 'white'))
    const high = ctx.createBiquadFilter()
    high.type = 'highpass'
    high.frequency.value = 700
    const low = ctx.createBiquadFilter()
    low.type = 'lowpass'
    low.frequency.value = 6500
    const hissGain = ctx.createGain()
    hissGain.gain.value = 0.34
    hiss.connect(high).connect(low).connect(hissGain).connect(master)
    track(slowly(ctx, hissGain.gain, 0.04, 0.09))

    const patter = track(looped(ctx, 'pink'))
    const patterLow = ctx.createBiquadFilter()
    patterLow.type = 'lowpass'
    patterLow.frequency.value = 450
    const patterGain = ctx.createGain()
    patterGain.gain.value = 0.3
    patter.connect(patterLow).connect(patterGain).connect(master)
    hiss.start()
    patter.start()
  } else if (id === 'ocean') {
    // Waves: low noise whose brightness and loudness rise and fall together, slowly.
    const surf = track(looped(ctx, 'brown'))
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 650
    filter.Q.value = 0.7
    const gain = ctx.createGain()
    gain.gain.value = 0.55
    surf.connect(filter).connect(gain).connect(master)
    track(slowly(ctx, filter.frequency, 380, 0.075))
    track(slowly(ctx, gain.gain, 0.22, 0.075))
    surf.start()
  } else if (id === 'deep') {
    // An even low hum that covers other noise, with almost no movement to catch the ear.
    const hum = track(looped(ctx, 'brown'))
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 700
    const gain = ctx.createGain()
    gain.gain.value = 0.7
    hum.connect(filter).connect(gain).connect(master)
    hum.start()
  } else {
    // Quiet chords: four soft voices that glide from chord to chord, and a rare high bell, in a roomy reverb.
    const room = ctx.createConvolver()
    room.buffer = reverbBuffer(ctx)
    const wet = ctx.createGain()
    wet.gain.value = 0.55
    room.connect(wet).connect(master)
    const dry = ctx.createGain()
    dry.gain.value = 0.7
    dry.connect(master)
    const bus = ctx.createGain()
    bus.gain.value = 0.2
    bus.connect(room)
    bus.connect(dry)

    const tone = ctx.createBiquadFilter()
    tone.type = 'lowpass'
    tone.frequency.value = 1100
    tone.connect(bus)

    const voices = CHORDS[0].map((note, voice) => {
      const oscillator = track(ctx.createOscillator())
      oscillator.type = voice % 2 ? 'sine' : 'triangle'
      oscillator.frequency.value = midiToHz(note)
      oscillator.detune.value = (voice - 1.5) * 4
      oscillator.connect(tone)
      oscillator.start()
      return oscillator
    })
    let chord = 0
    timers.push(
      window.setInterval(() => {
        chord = (chord + 1) % CHORDS.length
        const now = ctx.currentTime
        voices.forEach((oscillator, voice) => oscillator.frequency.setTargetAtTime(midiToHz(CHORDS[chord][voice]), now, 3.5))
      }, 14000),
    )

    const ring = () => {
      if (ctx.state === 'closed') return
      const note = BELLS[Math.floor(Math.random() * BELLS.length)]
      const now = ctx.currentTime
      const bell = ctx.createOscillator()
      bell.type = 'sine'
      bell.frequency.value = midiToHz(note)
      const envelope = ctx.createGain()
      envelope.gain.setValueAtTime(0, now)
      envelope.gain.linearRampToValueAtTime(0.5, now + 0.02)
      envelope.gain.exponentialRampToValueAtTime(0.0008, now + 5)
      bell.connect(envelope).connect(bus)
      bell.start(now)
      bell.stop(now + 5.2)
      timers.push(window.setTimeout(ring, 4500 + Math.random() * 7000))
    }
    timers.push(window.setTimeout(ring, 3500))
  }

  master.gain.setTargetAtTime(Math.max(0, Math.min(1, volume)), ctx.currentTime, FADE_IN_S / 3)

  let stopped = false
  return {
    setVolume(next) {
      if (stopped) return
      master.gain.setTargetAtTime(Math.max(0, Math.min(1, next)), ctx.currentTime, 0.15)
    },
    stop() {
      if (stopped) return
      stopped = true
      timers.forEach((timer) => {
        window.clearInterval(timer)
        window.clearTimeout(timer)
      })
      master.gain.setTargetAtTime(0, ctx.currentTime, FADE_OUT_S / 3)
      window.setTimeout(() => {
        for (const node of sources) {
          try {
            node.stop()
          } catch {
            // Already stopped.
          }
        }
        void ctx.close()
      }, FADE_OUT_S * 1000 + 200)
    },
  }
}
