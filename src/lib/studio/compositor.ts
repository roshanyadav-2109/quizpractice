import type { WhiteboardHandle } from '@/components/board/Whiteboard'

/**
 * The picture that is recorded: one canvas, drawn in layers, laid out on a 1280 × 720 grid and recorded at 2560 × 1440 (every
 * measure below is in grid units; the canvas scales them by 2, so handwriting and text are drawn sharp at 1440p, not
 * enlarged from 720p). A device that cannot keep up records at 720p instead.
 *
 * Why 1440p and not 1080p: YouTube gives a 1080p upload AV1 copies and sends a computer without AV1 decoding in hardware
 * the AV1 copy at 240p, whatever its screen or connection. A 1440p upload gets VP9 and H.264 copies at every size, which
 * every computer decodes, and an embed then plays it at 1080p (tested 27 Oct 2026: same browser, 1440p upload 1080p,
 * 1080p upload 240p).
 *
 *   1. The board, over the whole frame, from its vectors at this size
 *      (WhiteboardHandle.paint) — never an upscaled copy of the screen.
 *   2. The question card, top left: the question, its options and — when
 *      the teacher chooses — the answer, as pictures made by
 *      question-raster.ts. It folds away to a small "Question 7" tab, scrolls
 *      when the question is long and zooms when it needs to be read.
 *   3. The brand, top right: the Unknown IITians logo with "Unknown IITians"
 *      and "Quiz Space" beside it, so a copied video still says where it
 *      came from.
 *   4. The webcam, if on, in a round bubble bottom right.
 *
 * Only this canvas is recorded: never the rest of the screen, the tabs, or
 * the notifications. The frame is redrawn whenever the board changes, on
 * every webcam frame while the camera is on, and otherwise an invisible one-pixel change every
 * 33 ms is drawn, so the encoder gets a steady 30 frames a second even when the teacher is only
 * talking (a still canvas gives a browser about 0.2 frames a second, and a redraw every half second
 * gives 2: YouTube then keeps such videos at its lowest quality).
 *
 * Browser only.
 */

export const FRAME_W = 1280
export const FRAME_H = 720

/** 1440p is twice the layout grid. */
const QHD_SCALE = 2

/**
 * How many canvas pixels there are to a grid unit: 2 (2560 × 1440), or 1 (1280 × 720) on a device with fewer than four
 * processor threads, which cannot draw and encode that at 30 frames a second without dropping frames.
 */
export function outputScale(): number {
  const threads = typeof navigator === 'undefined' ? 4 : navigator.hardwareConcurrency || 4
  return threads >= 4 ? QHD_SCALE : 1
}

/** Space between the card or bubble and the frame's edge. */
const MARGIN = 20
/** The card's width on the frame at zoom 1. */
const CARD_WIDTH = 500
export const ZOOM_MIN = 0.6
export const ZOOM_MAX = 1.8
/** The brand's logo, drawn as a circle. */
const BRAND_LOGO_SRC = '/brand/unknown-iitians.png'
const BRAND_LOGO = 44
/** Strong enough to read, light enough not to compete with the board. */
const BRAND_ALPHA = 0.7
/** The webcam bubble's diameter. */
const BUBBLE = 168
/** How often the whole frame is redrawn when nothing is happening. */
const IDLE_REPAINT_MS = 500
/** Between those, how often a frame is emitted: 30 a second. */
const PULSE_MS = 33

/** A picture of the question card, `width` × `height` pixels. */
export interface CardImage {
  image: CanvasImageSource
  width: number
  height: number
}

export interface CardImages {
  plain: CardImage
  answer: CardImage
}

export interface CardState {
  open: boolean
  showAnswer: boolean
  zoom: number
}

export class Compositor {
  private readonly ctx: CanvasRenderingContext2D
  private images: CardImages | null = null
  private open = true
  private showAnswer = false
  private zoom = 1
  /** How far the card is scrolled, in the card picture's own pixels. */
  private scroll = 0
  private webcam: HTMLVideoElement | null = null
  private webcamFrame = 0
  private webcamTimer: ReturnType<typeof setInterval> | undefined
  private idleTimer: ReturnType<typeof setInterval> | undefined
  private frame = 0
  private lastDraw = 0
  private board: WhiteboardHandle | null = null
  private unsubscribeBoard: (() => void) | null = null
  private disposed = false
  private brandLogo: HTMLImageElement | null = null
  private pulseFlip = false
  private lastPulse = 0
  /** Canvas pixels to a grid unit. */
  readonly scale = outputScale()

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly getBoard: () => WhiteboardHandle | null,
    private readonly options: { label: string; fontFamily: string },
  ) {
    canvas.width = Math.round(FRAME_W * this.scale)
    canvas.height = Math.round(FRAME_H * this.scale)
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) throw new Error('This browser cannot draw the recording.')
    this.ctx = ctx
    if (typeof Image === 'function') {
      const logo = new Image()
      logo.onload = () => this.requestFrame()
      logo.src = BRAND_LOGO_SRC
      this.brandLogo = logo
    }
  }

  start(): void {
    this.follow()
    this.draw()
    this.idleTimer = setInterval(() => {
      this.follow()
      const now = performance.now()
      if (now - this.lastDraw >= IDLE_REPAINT_MS - 50) this.draw()
      else if (now - this.lastPulse >= PULSE_MS - 4 && now - this.lastDraw >= PULSE_MS - 4) this.pulse()
    }, PULSE_MS)
  }

  dispose(): void {
    this.disposed = true
    clearInterval(this.idleTimer)
    this.stopWebcamLoop()
    this.unsubscribeBoard?.()
    this.unsubscribeBoard = null
    if (this.frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.frame)
    this.frame = 0
  }

  /** Redraws on every board change; picks up a board mounted (or remounted) after start. */
  private follow(): void {
    const board = this.getBoard()
    if (board === this.board) return
    this.unsubscribeBoard?.()
    this.board = board
    // The board calls back from its own animation frame, once per change: draw at once.
    this.unsubscribeBoard = board ? board.onChange(() => this.draw()) : null
  }

  get card(): CardState {
    return { open: this.open, showAnswer: this.showAnswer, zoom: this.zoom }
  }

  setCard(images: CardImages | null): void {
    this.images = images
    this.requestFrame()
  }

  setCardOpen(open: boolean): void {
    this.open = open
    this.requestFrame()
  }

  setShowAnswer(show: boolean): void {
    this.showAnswer = show
    this.requestFrame()
  }

  /** Scrolls the card by `framePx` pixels of the recording (down is positive). */
  scrollCard(framePx: number): void {
    const layout = this.cardLayout()
    if (!layout) return
    this.scroll = clamp(this.scroll + framePx / layout.scale, 0, layout.maxScroll)
    this.requestFrame()
  }

  scrollCardToTop(): void {
    this.scroll = 0
    this.requestFrame()
  }

  /** Multiplies the card's zoom, keeping it within bounds. Returns the new zoom. */
  zoomCard(factor: number): number {
    this.zoom = clamp(Math.round(this.zoom * factor * 100) / 100, ZOOM_MIN, ZOOM_MAX)
    this.requestFrame()
    return this.zoom
  }

  setWebcam(video: HTMLVideoElement | null): void {
    this.stopWebcamLoop()
    this.webcam = video
    if (video) this.startWebcamLoop(video)
    this.requestFrame()
  }

  private startWebcamLoop(video: HTMLVideoElement): void {
    type FrameCallbackVideo = HTMLVideoElement & {
      requestVideoFrameCallback?: (callback: () => void) => number
    }
    const withCallback = video as FrameCallbackVideo
    if (typeof withCallback.requestVideoFrameCallback === 'function') {
      const loop = () => {
        if (this.webcam !== video || this.disposed) return
        this.requestFrame()
        this.webcamFrame = withCallback.requestVideoFrameCallback!(loop)
      }
      this.webcamFrame = withCallback.requestVideoFrameCallback(loop)
    } else {
      this.webcamTimer = setInterval(() => this.requestFrame(), 1000 / 30)
    }
  }

  private stopWebcamLoop(): void {
    const video = this.webcam as (HTMLVideoElement & { cancelVideoFrameCallback?: (handle: number) => void }) | null
    if (video && this.webcamFrame && typeof video.cancelVideoFrameCallback === 'function') {
      video.cancelVideoFrameCallback(this.webcamFrame)
    }
    this.webcamFrame = 0
    clearInterval(this.webcamTimer)
    this.webcamTimer = undefined
  }

  /** Draws on the next animation frame, or soon when the page is hidden and frames are not coming. */
  requestFrame = (): void => {
    if (this.frame || this.disposed) return
    const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden'
    if (!hidden && typeof requestAnimationFrame === 'function') {
      this.frame = requestAnimationFrame(() => {
        this.frame = 0
        this.draw()
      })
    } else {
      this.frame = -1
      setTimeout(() => {
        this.frame = 0
        this.draw()
      }, 16)
    }
  }

  /** A frame for the encoder when nothing changed: one corner pixel flips between two whites, which no one can see. */
  private pulse(): void {
    if (this.disposed) return
    this.lastPulse = performance.now()
    const ctx = this.ctx
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    this.pulseFlip = !this.pulseFlip
    ctx.fillStyle = this.pulseFlip ? '#fefefe' : '#ffffff'
    ctx.fillRect(0, 0, 1, 1)
    ctx.restore()
  }

  draw = (): void => {
    if (this.disposed) return
    this.lastDraw = performance.now()
    this.lastPulse = this.lastDraw
    const ctx = this.ctx
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, FRAME_W, FRAME_H)
    const board = this.board ?? this.getBoard()
    if (board) {
      try {
        board.paint(ctx, { x: 0, y: 0, w: FRAME_W, h: FRAME_H })
      } catch {
        // A board mid-remount: the paper alone this frame.
      }
    }
    // With the question on the board itself, the floating card would only
    // hide the teacher's writing on it.
    if (!board?.questionOnPage()) this.drawCard(ctx)
    this.drawBrand(ctx)
    this.drawBubble(ctx)
  }

  private currentImage(): CardImage | null {
    if (!this.images) return null
    return this.showAnswer ? this.images.answer : this.images.plain
  }

  /** Where the open card sits and how it is scaled, or null when there is nothing to show. */
  private cardLayout(): { image: CardImage; scale: number; w: number; viewH: number; maxScroll: number } | null {
    const image = this.currentImage()
    if (!image || image.width <= 0 || image.height <= 0) return null
    let scale = (CARD_WIDTH * this.zoom) / image.width
    const maxW = FRAME_W - 2 * MARGIN
    if (image.width * scale > maxW) scale = maxW / image.width
    const w = image.width * scale
    const viewH = Math.min(image.height * scale, FRAME_H - 2 * MARGIN)
    const maxScroll = Math.max(0, image.height - viewH / scale)
    return { image, scale, w, viewH, maxScroll }
  }

  private drawCard(ctx: CanvasRenderingContext2D): void {
    const layout = this.open ? this.cardLayout() : null
    if (!layout) {
      this.drawTab(ctx)
      return
    }
    const { image, scale, w, viewH, maxScroll } = layout
    this.scroll = clamp(this.scroll, 0, maxScroll)
    const x = MARGIN
    const y = MARGIN

    ctx.save()
    roundRect(ctx, x, y, w, viewH, 12)
    ctx.fillStyle = '#ffffff'
    ctx.fill()
    ctx.clip()
    ctx.drawImage(image.image, 0, this.scroll, image.width, viewH / scale, x, y, w, viewH)
    ctx.restore()

    ctx.save()
    roundRect(ctx, x, y, w, viewH, 12)
    ctx.lineWidth = 2
    ctx.strokeStyle = '#d6d3d1'
    ctx.stroke()
    ctx.restore()

    if (maxScroll > 0) {
      // A scroll bar, so viewers know there is more of the question below.
      const track = viewH - 24
      const thumb = Math.max(28, (track * viewH) / (image.height * scale))
      const top = y + 12 + ((track - thumb) * this.scroll) / maxScroll
      ctx.save()
      ctx.fillStyle = 'rgba(12, 10, 9, 0.28)'
      roundRect(ctx, x + w - 9, top, 5, thumb, 2.5)
      ctx.fill()
      ctx.restore()
    }
  }

  /** The folded card: a small tab naming the question. */
  private drawTab(ctx: CanvasRenderingContext2D): void {
    const text = this.options.label
    ctx.save()
    ctx.font = `500 22px ${this.options.fontFamily}`
    const w = Math.ceil(ctx.measureText(text).width) + 32
    roundRect(ctx, MARGIN, MARGIN, w, 42, 10)
    ctx.fillStyle = '#0c0a09'
    ctx.fill()
    ctx.fillStyle = '#ffffff'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, MARGIN + 16, MARGIN + 22)
    ctx.restore()
  }

  /** On top of the board, so the teacher's writing cannot cover it. */
  private drawBrand(ctx: CanvasRenderingContext2D): void {
    const font = this.options.fontFamily
    ctx.save()
    ctx.globalAlpha = BRAND_ALPHA
    ctx.font = `600 19px ${font}`
    const nameW = ctx.measureText('Unknown IITians').width
    ctx.font = `500 15px ${font}`
    const productW = ctx.measureText('Quiz Space').width
    const textW = Math.ceil(Math.max(nameW, productW))
    const gap = 10
    const textX = FRAME_W - MARGIN - textW
    const logoX = textX - gap - BRAND_LOGO
    const top = MARGIN

    const logo = this.brandLogo
    if (logo?.complete && logo.naturalWidth) {
      ctx.save()
      ctx.beginPath()
      ctx.arc(logoX + BRAND_LOGO / 2, top + BRAND_LOGO / 2, BRAND_LOGO / 2, 0, Math.PI * 2)
      ctx.clip()
      ctx.drawImage(logo, logoX, top, BRAND_LOGO, BRAND_LOGO)
      ctx.restore()
    }

    ctx.fillStyle = '#0c0a09'
    ctx.textBaseline = 'alphabetic'
    ctx.font = `600 19px ${font}`
    ctx.fillText('Unknown IITians', textX, top + 20)
    ctx.fillStyle = '#57534e'
    ctx.font = `500 15px ${font}`
    ctx.fillText('Quiz Space', textX, top + 39)
    ctx.restore()
  }

  private drawBubble(ctx: CanvasRenderingContext2D): void {
    const video = this.webcam
    if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return
    const r = BUBBLE / 2
    const cx = FRAME_W - MARGIN - r
    const cy = FRAME_H - MARGIN - r
    const side = Math.min(video.videoWidth, video.videoHeight)
    const sx = (video.videoWidth - side) / 2
    const sy = (video.videoHeight - side) / 2

    ctx.save()
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.closePath()
    ctx.clip()
    ctx.drawImage(video, sx, sy, side, side, cx - r, cy - r, BUBBLE, BUBBLE)
    ctx.restore()

    ctx.save()
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.lineWidth = 4
    ctx.strokeStyle = '#ffffff'
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(cx, cy, r + 2.5, 0, Math.PI * 2)
    ctx.lineWidth = 1.5
    ctx.strokeStyle = '#a8a29e'
    ctx.stroke()
    ctx.restore()
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.lineTo(x + w - radius, y)
  ctx.arcTo(x + w, y, x + w, y + radius, radius)
  ctx.lineTo(x + w, y + h - radius)
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius)
  ctx.lineTo(x + radius, y + h)
  ctx.arcTo(x, y + h, x, y + h - radius, radius)
  ctx.lineTo(x, y + radius)
  ctx.arcTo(x, y, x + radius, y, radius)
  ctx.closePath()
}
