import type { BuddyReaction } from '@/lib/buddy/director'

/**
 * The study buddy's body: which picture shows, where it stands, and how it moves. Built on the browser's own animations
 * (transforms and opacity only, so the graphics chip does the work) with no library. One move at a time: a new move
 * waits for the current one, a move still waiting is dropped when a newer one is asked for, and long moves (running,
 * sitting, sleeping) check `still()` between steps so help can cut in.
 *
 * Pictures are in public/buddy, made from the ChatGPT art by tools in Downloads/quizspace-mascot (prepare.py): every
 * pose is on the same canvas (1.25 wide for 1 high), feet on the same line, heads matched, so swapping never jumps.
 */

export const POSES = [
  'idle', 'blink', 'kick', 'stuck', 'wrong', 'video', 'happy', 'run', 'run2', 'sit', 'yawn', 'sleep', 'wave', 'wake',
] as const
export type Pose = (typeof POSES)[number]

export interface BuddyParts {
  stage: HTMLElement
  buddy: HTMLElement
  body: HTMLElement
  stack: HTMLElement
  peek: HTMLElement
  ball: HTMLElement
  ballShadow: HTMLElement
  shadow: HTMLElement
}

export interface BuddyOptions {
  /** Phone and programming questions: stays put, no football or running. */
  compact: boolean
  /** How long without a click, key or pointer move before it gets bored and sleeps. */
  boredAfterMs: number
  /** Whether a bubble is showing: it does not play then. */
  holding: () => boolean
  onTucked?: (tucked: boolean) => void
}

type Still = () => boolean
type Move = (still: Still) => Promise<void>

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))
const ended = (anim: Animation) => anim.finished.then(() => {}, () => {})

/** Where the ball rests by the right foot, and where the kick picture has it, as shares of the canvas height. */
const BALL = { rest: [0.77, 0.818] as const, kicked: [0.8735, 0.608] as const }
/** How far the sitting picture's legs hang below its bottom, as a share of the canvas height. */
const LEGS_HANG = 0.13
const PLAY_EVERY_MS: [number, number] = [8_000, 16_000]

export class BuddyEngine {
  private p: BuddyParts
  private o: BuddyOptions
  private reduced: boolean
  private pics = new Map<Pose, HTMLImageElement>()
  private shown: Pose | null = null
  private pose: Pose = 'idle'
  private queue: Promise<void> = Promise.resolve()
  private asked = 0
  private busy = false
  private at = { x: 0, y: 0 }
  private facing = 1
  private ballAt: [number, number] = [BALL.rest[0], BALL.rest[1]]
  private spin = 0
  private ballAnim: Animation | null = null
  private asleep = false
  private tuckedNow = false
  private lastActive = Date.now()
  private lastHelp = 0
  private nextPlay = Date.now() + 6_000
  private timers = new Set<ReturnType<typeof setTimeout>>()
  private ticker: ReturnType<typeof setInterval> | null = null
  private lean = 0
  private leanWant = 0
  private frame = 0
  private stopped = false
  private resize: ResizeObserver | null = null

  constructor(parts: BuddyParts, options: BuddyOptions) {
    this.p = parts
    this.o = options
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  }

  // ----------------------------------------------------------------- Lifecycle

  async start(tucked: boolean) {
    for (const name of POSES) {
      const img = document.createElement('img')
      img.className = 'qs-buddy-pose'
      img.alt = ''
      img.src = `/buddy/panda-${name}.webp`
      this.p.stack.append(img)
      this.pics.set(name, img)
    }
    this.ballTo(BALL.rest)
    if (this.o.compact) this.ballVisible(false)
    // Every picture decoded before the first move, so a swap is instant and never shows two pictures at once.
    await Promise.all([...this.pics.values()].map((img) => img.decode().catch(() => {})))
    if (this.stopped) return
    this.show('idle')
    // The ball is placed in pixels worked out from the panda's height: when the strip (and so the panda) changes size,
    // or the size was not known yet, it is put back by the foot.
    this.ballTo(this.ballAt)
    this.resize = new ResizeObserver(() => {
      if (!this.busy) this.ballTo(this.ballAt)
    })
    this.resize.observe(this.p.buddy)
    window.addEventListener('pointermove', this.onPointer, { passive: true })
    window.addEventListener('keydown', this.onActive)
    window.addEventListener('pointerdown', this.onActive)
    document.addEventListener('visibilitychange', this.onVisibility)
    this.ticker = setInterval(this.tick, 500)
    this.later(() => this.blink(), 2_000)
    if (tucked) {
      this.tuckedNow = true
      this.p.body.style.visibility = 'hidden'
      this.p.shadow.style.opacity = '0'
      this.ballVisible(false)
      this.p.peek.style.opacity = '1'
      this.p.peek.style.transform = 'translateY(0)'
    } else {
      this.act(() => this.wave())
    }
  }

  stop() {
    this.stopped = true
    this.asked++
    window.removeEventListener('pointermove', this.onPointer)
    window.removeEventListener('keydown', this.onActive)
    window.removeEventListener('pointerdown', this.onActive)
    document.removeEventListener('visibilitychange', this.onVisibility)
    if (this.ticker) clearInterval(this.ticker)
    this.resize?.disconnect()
    for (const t of this.timers) clearTimeout(t)
    if (this.frame) cancelAnimationFrame(this.frame)
    this.p.stage.getAnimations({ subtree: true }).forEach((a) => a.cancel())
  }

  get tucked() {
    return this.tuckedNow
  }

  // ----------------------------------------------------------------- What the learning screen asks for

  /** A help pose, held until `calm()`. Stops any play, comes home and wakes up first. Not while tucked away. */
  react(kind: BuddyReaction) {
    if (this.tuckedNow) return
    this.lastHelp = Date.now()
    this.act(async (still) => {
      await this.wakeUp()
      await this.goHome()
      if (kind === 'happy') {
        await this.change('happy', { hop: this.h() * 0.12 })
      } else if (this.pose !== kind) {
        await this.change(kind)
      }
      while (still()) await sleep(200)
    })
  }

  /** Back to waiting, after a cue is closed. */
  calm() {
    this.lastHelp = Date.now()
    this.act(async () => {
      if (this.pose !== 'idle' && !this.tuckedNow && !this.asleep) await this.change('idle')
    })
  }

  /** A new question: a little hop to say it noticed. */
  newQuestion() {
    if (this.tuckedNow || this.asleep) return
    this.nextPlay = Date.now() + 8_000
    this.act(async () => {
      await this.goHome()
      if (this.pose !== 'idle') await this.change('idle')
      await this.hop()
    })
  }

  poke() {
    this.onActive()
    this.act(async () => {
      if (this.asleep) return this.wakeUp()
      await this.hop()
    })
  }

  tuck() {
    this.act(() => this.sink())
  }

  untuck() {
    this.act(() => this.rise())
  }

  // ----------------------------------------------------------------- One move at a time

  private act(move: Move) {
    const ticket = ++this.asked
    this.queue = this.queue.then(async () => {
      if (ticket !== this.asked || this.stopped) return
      this.busy = true
      try {
        await move(() => ticket === this.asked && !this.stopped)
      } finally {
        this.busy = false
      }
    })
  }

  private later(fn: () => void, ms: number) {
    const t = setTimeout(() => {
      this.timers.delete(t)
      if (!this.stopped) fn()
    }, ms)
    this.timers.add(t)
  }

  // ----------------------------------------------------------------- Pictures and squash

  private show(name: Pose) {
    for (const [n, img] of this.pics) img.classList.toggle('on', n === name)
    this.shown = name
  }

  /** A pose change: a quick squash down, the swap at the bottom of it, a springy stretch back up. */
  private async change(name: Pose, { hop = 0 } = {}) {
    this.pose = name
    if (this.reduced) return this.show(name)
    const ms = hop ? 640 : 440
    const anim = this.p.body.animate(
      [
        { transform: 'none' },
        { transform: 'scale(1.06, .9)', offset: 0.22 },
        { transform: `translateY(${-hop}px) scale(.96, 1.06)`, offset: 0.55 },
        { transform: 'scale(1.02, .98)', offset: 0.82 },
        { transform: 'none' },
      ],
      { duration: ms, easing: 'ease-in-out' },
    )
    await sleep(ms * 0.22)
    this.show(name)
    await ended(anim)
  }

  private async hop() {
    if (this.reduced) return
    await ended(
      this.p.body.animate(
        [{ transform: 'none' }, { transform: 'translateY(-10%) scale(.97,1.04)', offset: 0.4 }, { transform: 'scale(1.04,.96)', offset: 0.8 }, { transform: 'none' }],
        { duration: 480, easing: 'ease-in-out' },
      ),
    )
  }

  private h() {
    return this.p.buddy.clientHeight
  }

  // ----------------------------------------------------------------- Where it stands

  private place(x: number, y: number, ms = 0, easing = 'linear') {
    const from = `${this.at.x}px ${this.at.y}px`
    const to = `${x}px ${y}px`
    this.at = { x, y }
    this.p.buddy.style.translate = to
    if (!ms || this.reduced) return Promise.resolve()
    return ended(this.p.buddy.animate([{ translate: from }, { translate: to }], { duration: ms, easing }))
  }

  private face(dir: number) {
    this.facing = dir
    this.p.body.style.scale = dir < 0 ? '-1 1' : ''
  }

  /** How far left it may run: to the stage's left side, less a margin. */
  private leftLimit() {
    return -Math.max(0, this.p.buddy.offsetLeft - 12)
  }

  private async goHome() {
    if (this.at.x === 0 && this.at.y === 0) return this.face(1)
    await this.runTo(0, 2.4)
    this.face(1)
  }

  /** Running: two strides swapped every 150 ms with a bob, flipped to run left. Speed in canvas heights a second. */
  private async runTo(x: number, speed = 1.4, still: Still = () => true) {
    const distance = Math.abs(x - this.at.x)
    if (distance < 2) return
    this.face(x < this.at.x ? -1 : 1)
    await this.change('run')
    const ms = (distance / (this.h() * speed)) * 1000
    const bob = this.p.body.animate(
      [{ transform: 'none' }, { transform: `translateY(${-this.h() * 0.04}px) rotate(-1.5deg)`, offset: 0.5 }, { transform: 'none' }],
      { duration: 150, iterations: Math.ceil(ms / 150), easing: 'ease-in-out' },
    )
    let stride = 0
    const strides = setInterval(() => this.show(++stride % 2 ? 'run2' : 'run'), 150)
    await this.place(x, 0, ms, 'cubic-bezier(.3,0,.7,1)')
    clearInterval(strides)
    bob.cancel()
    if (still()) await this.change('idle')
  }

  // ----------------------------------------------------------------- The ball

  private ballTo([x, y]: readonly [number, number], ms = 0, easing = 'ease-out') {
    const h = this.h()
    this.spin += ((x - this.ballAt[0]) / (Math.PI * 0.156)) * 360
    const to = `translate(${x * h}px, ${y * h}px) rotate(${this.spin}deg)`
    const shadowTo = `translate(${(x + 0.012) * h}px, ${0.955 * h}px) scale(${0.6 + 0.4 * Math.min(1, y / BALL.rest[1])})`
    const from = getComputedStyle(this.p.ball).transform
    const shadowFrom = getComputedStyle(this.p.ballShadow).transform
    this.ballAnim?.cancel()
    this.p.ball.style.transform = to
    this.p.ballShadow.style.transform = shadowTo
    this.ballAt = [x, y]
    if (!ms || this.reduced) return Promise.resolve()
    this.p.ballShadow.animate([{ transform: shadowFrom === 'none' ? shadowTo : shadowFrom }, { transform: shadowTo }], { duration: ms, easing })
    this.ballAnim = this.p.ball.animate([{ transform: from === 'none' ? to : from }, { transform: to }], { duration: ms, easing })
    return ended(this.ballAnim)
  }

  private ballVisible(on: boolean) {
    this.p.ball.style.opacity = on ? '1' : '0'
    this.p.ballShadow.style.opacity = on ? '1' : '0'
  }

  // ----------------------------------------------------------------- Play

  private async wave() {
    await this.change('wave')
    if (!this.reduced) {
      await ended(this.p.body.animate([{ rotate: '0deg' }, { rotate: '3deg' }, { rotate: '-2deg' }, { rotate: '2deg' }, { rotate: '0deg' }], { duration: 1100, easing: 'ease-in-out' }))
    } else {
      await sleep(1100)
    }
    await this.change('idle')
  }

  private kick = async (still: Still) => {
    await this.goHome()
    if (this.pose !== 'idle') await this.change('idle')
    await ended(this.p.body.animate([{ transform: 'none' }, { transform: 'rotate(-4deg) translateX(-3px)' }], { duration: 240, easing: 'ease-in' }))
    // The kick picture has no ball of its own: the real one sits exactly where the drawing had it, then flies.
    this.show('kick')
    this.pose = 'kick'
    this.p.body.animate([{ transform: 'rotate(-4deg) translateX(-3px)' }, { transform: 'rotate(2deg)' }, { transform: 'none' }], { duration: 300, easing: 'ease-out' })
    await this.ballTo(BALL.kicked, 90)
    const far = Math.max(BALL.rest[0], (this.p.stage.clientWidth - this.p.buddy.offsetLeft) / this.h() - 0.18)
    await this.ballTo([Math.min(1.15, far), 0.7], 220, 'cubic-bezier(.3,.7,.6,1)')
    const roll = this.ballTo([far, BALL.rest[1]], 800, 'cubic-bezier(.2,.6,.4,1)')
    await sleep(250)
    await this.change('idle')
    await roll
    if (!still()) return void (await this.ballTo(BALL.rest, 500))
    await sleep(500)
    await this.ballTo(BALL.rest, 1400, 'cubic-bezier(.4,0,.2,1)')
  }

  /** Off along the strip with the ball rolling ahead of its feet, and back. */
  private dribble = async (still: Still) => {
    await this.goHome()
    const limit = this.leftLimit()
    if (limit > -this.h() * 0.4) return this.kick(still)
    const target = limit * (0.5 + Math.random() * 0.45)
    // The picture spins inside the ball's box (spinning the box would swing it around its corner).
    const spinning = (this.p.ball.firstElementChild as HTMLElement).animate([{ rotate: '0deg' }, { rotate: '-360deg' }], { duration: 500, iterations: Infinity })
    await this.ballTo([1 - BALL.rest[0] - 0.16, BALL.rest[1]], 260)
    await this.runTo(target, 1.3, still)
    if (still()) await sleep(900)
    await this.ballTo(BALL.rest, 260)
    await this.runTo(0, 1.5, still)
    spinning.cancel()
    this.face(1)
    if (this.pose !== 'idle') await this.change('idle')
  }

  /** Sits on the edge (the top of the button bar), legs dangling over it, feet swinging. */
  private sitDown = async (still: Still) => {
    await this.goHome()
    const body = this.p.body
    await ended(body.animate([{ transform: 'none' }, { transform: 'translateY(-8%) scale(.97,1.04)' }], { duration: 200, easing: 'ease-out' }))
    this.show('sit')
    this.pose = 'sit'
    this.p.buddy.classList.add('qs-buddy-sitting')
    this.p.shadow.style.opacity = '0'
    this.ballVisible(false)
    const down = `translateY(${LEGS_HANG * 100}%)`
    await ended(body.animate([{ transform: 'translateY(-8%)' }, { transform: down }], { duration: 260, easing: 'cubic-bezier(.3,1.4,.6,1)', fill: 'forwards' }))
    const swing = this.reduced
      ? null
      : body.animate([{ transform: `${down} rotate(0deg)` }, { transform: `${down} rotate(-1.5deg)` }, { transform: `${down} rotate(1deg)` }, { transform: `${down} rotate(0deg)` }],
          { duration: 1600, iterations: Infinity, easing: 'ease-in-out' })
    for (let t = 0; t < 30 && still(); t++) await sleep(150)
    swing?.cancel()
    await ended(body.animate([{ transform: down }, { transform: 'translateY(-8%) scale(.97,1.04)' }, { transform: 'none' }], { duration: 380, easing: 'ease-out' }))
    body.getAnimations().forEach((a) => a.cancel())
    this.p.buddy.classList.remove('qs-buddy-sitting')
    this.p.shadow.style.opacity = '1'
    this.ballVisible(!this.o.compact)
    this.show('idle')
    this.pose = 'idle'
  }

  /** A yawn, then asleep with slower breathing and Zzz, until the student comes back. */
  private nap = async (still: Still) => {
    await this.goHome()
    await this.change('yawn')
    for (let t = 0; t < 12 && still(); t++) await sleep(150)
    if (!still()) return
    await this.change('sleep')
    this.asleep = true
    this.p.buddy.classList.add('qs-buddy-asleep')
    while (still()) await sleep(250)
  }

  private async wakeUp() {
    if (!this.asleep) return
    this.asleep = false
    this.p.buddy.classList.remove('qs-buddy-asleep')
    this.show('wake')
    this.pose = 'wake'
    if (!this.reduced) {
      await ended(this.p.body.animate([{ transform: 'none' }, { transform: 'translateY(-14%) scale(.95,1.06)', offset: 0.35 }, { transform: 'none' }], { duration: 520, easing: 'ease-out' }))
    }
    await sleep(500)
    await this.change('idle')
  }

  // ----------------------------------------------------------------- Tuck away

  private async sink() {
    if (this.tuckedNow) return
    this.tuckedNow = true
    this.o.onTucked?.(true)
    await this.wakeUp()
    await this.goHome()
    if (this.pose !== 'idle') await this.change('idle')
    this.ballVisible(false)
    this.p.shadow.style.opacity = '0'
    await ended(this.p.body.animate([{ transform: 'none' }, { transform: 'scale(1.05,.92)', offset: 0.2 }, { transform: 'translateY(115%)' }], { duration: 520, easing: 'cubic-bezier(.5,0,.75,0)', fill: 'forwards' }))
    this.p.body.style.visibility = 'hidden'
    this.p.peek.style.opacity = '1'
    await ended(this.p.peek.animate([{ transform: 'translateY(100%)' }, { transform: 'translateY(0)' }], { duration: 520, easing: 'cubic-bezier(.34,1.4,.64,1)', fill: 'forwards' }))
  }

  private async rise() {
    if (!this.tuckedNow) return
    await ended(this.p.peek.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(100%)' }], { duration: 280, easing: 'ease-in', fill: 'forwards' }))
    this.p.peek.style.opacity = '0'
    this.p.peek.style.transform = ''
    this.p.body.getAnimations().forEach((a) => a.cancel())
    this.p.body.style.visibility = ''
    this.p.shadow.style.opacity = '1'
    await this.ballTo(BALL.rest)
    this.ballVisible(!this.o.compact)
    await ended(this.p.body.animate([{ transform: 'translateY(115%)' }, { transform: 'translateY(-8%) scale(.96,1.05)', offset: 0.7 }, { transform: 'none' }], { duration: 620, easing: 'cubic-bezier(.34,1.3,.64,1)' }))
    this.tuckedNow = false
    this.o.onTucked?.(false)
    this.nextPlay = Date.now() + 8_000
  }

  // ----------------------------------------------------------------- Life on its own

  /** A blink only while standing still in the waiting pose: the waiting picture with its eyes shut, for 130 ms. */
  private blink() {
    if (this.pose === 'idle' && this.shown === 'idle' && !this.busy && !this.tuckedNow) {
      this.show('blink')
      this.later(() => {
        if (this.shown === 'blink') this.show('idle')
      }, 130)
    }
    this.later(() => this.blink(), 2_800 + Math.random() * 3_600)
  }

  /**
   * Twice a second: bored (asleep after a while with no student activity), or time to play (every 8 to 16 seconds),
   * but never while the student is working (a click or key in the last 3 seconds), while a bubble shows, or right
   * after help. A phone or a programming question only gets to sit down.
   */
  private tick = () => {
    if (this.busy || this.tuckedNow || this.asleep || document.visibilityState !== 'visible' || this.reduced) return
    const now = Date.now()
    if (now - this.lastActive > this.o.boredAfterMs) {
      this.act(this.nap)
      return
    }
    if (now < this.nextPlay || now - this.lastActive < 3_000 || now - this.lastHelp < 15_000 || this.o.holding()) return
    this.nextPlay = now + PLAY_EVERY_MS[0] + Math.random() * (PLAY_EVERY_MS[1] - PLAY_EVERY_MS[0])
    const moves: [Move, number][] = this.o.compact ? [[this.sitDown, 1]] : [[this.kick, 3], [this.dribble, 3], [this.sitDown, 2]]
    let r = Math.random() * moves.reduce((sum, [, weight]) => sum + weight, 0)
    for (const [move, weight] of moves) {
      if ((r -= weight) < 0) return this.act(move)
    }
  }

  private onActive = () => {
    this.lastActive = Date.now()
    if (this.asleep) {
      this.nextPlay = Date.now() + 8_000
      this.act(() => this.wakeUp())
    }
  }

  /** Leans a little toward the pointer, eased each frame; nothing runs while the pointer is still. */
  private onPointer = (event: PointerEvent) => {
    this.onActive()
    if (this.reduced) return
    const box = this.p.buddy.getBoundingClientRect()
    this.leanWant = Math.max(-1, Math.min(1, (event.clientX - (box.left + box.width * 0.4)) / 400)) * 2.2 * this.facing
    if (!this.frame) this.frame = requestAnimationFrame(this.follow)
  }

  private follow = () => {
    this.lean += (this.leanWant - this.lean) * 0.12
    this.p.body.style.rotate = `${this.lean.toFixed(2)}deg`
    this.frame = Math.abs(this.leanWant - this.lean) > 0.02 ? requestAnimationFrame(this.follow) : 0
  }

  /** A hidden tab: every animation of the buddy stops, and so does its timer. */
  private onVisibility = () => {
    const hidden = document.visibilityState === 'hidden'
    this.p.stage.getAnimations({ subtree: true }).forEach((a) => (hidden ? a.pause() : a.play()))
  }
}
