import { STEP_SECONDS } from '../physics/playgroundPhysics.ts'

const MOVEMENT_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight', 'Space'])
export const DRAG_TUNING = { pixelsPerSecond: 210, maxSeconds: 1.5, rampSeconds: 0.09 } as const

export type PlayerInput = {
  forward: number
  right: number
  sprint: boolean
  jump: boolean
}

export const DEFAULT_FIGHT_KEYS = { left: 'KeyQ', right: 'KeyE', brace: 'KeyC', recover: 'KeyR', dodge: 'KeyV' }
export type FightKeys = typeof DEFAULT_FIGHT_KEYS
export type FightInput = {
  strike: number
  heldStrike?: number
  brace: boolean
  recover: boolean
  dodge?: { forward: number; right: number }
}

export const LEFT_GRAB = 1
export const RIGHT_GRAB = 2

export type GrabInput = {
  held: number
  released: number
  active: boolean
  interruption?: string
}

export type CarryInput = {
  heldSeconds: number | null
  releasedSeconds: number | null
  cancelled: boolean
}

export class PlaygroundInput {
  private readonly listeners = new AbortController()
  private readonly keys = new Set<string>()
  private readonly sample = { forward: 0, right: 0, sprint: false, jump: false, shift: false, reelIntent: 0 }
  private support = 0
  private dragSeconds = 0
  private strength = 0
  fightKeys = DEFAULT_FIGHT_KEYS
  private strike = 0
  private dodge?: FightInput['dodge']
  private jumpPressed = false
  private grabHeld = 0
  private grabReleased = 0
  private grabBlocked = 0
  private grabInterruption: string | undefined
  private carryPressedAt: number | null = null
  private carryReleasedSeconds: number | null = null
  private carryCancelled = false
  private readonly carrySample: CarryInput = { heldSeconds: null, releasedSeconds: null, cancelled: false }
  private readonly grabSample: GrabInput = { held: 0, released: 0, active: false }

  constructor(
    canvas: HTMLCanvasElement,
    captureButton: HTMLButtonElement,
    onLook: (x: number, y: number) => void,
    onCapture: (active: boolean) => void,
    onCaptureError: () => void,
    onTestKnockdown?: () => void,
  ) {
    const options = { signal: this.listeners.signal }
    const reset = (reason: string) => {
      this.grabInterruption = reason
      this.keys.clear()
      this.strike = 0
      this.dodge = undefined
      this.jumpPressed = false
      this.grabReleased |= this.grabHeld
      this.grabHeld = 0
      this.grabBlocked = 0
      this.setSupport(0)
      this.cancelCarryPress()
    }
    this.discard = () => reset('Round start')
    this.release = () => {
      if (document.pointerLockElement === canvas) document.exitPointerLock()
    }
    const endCapture = (reason: string) => {
      this.release()
      reset(reason)
    }
    captureButton.addEventListener('click', async () => {
      try {
        await canvas.requestPointerLock()
        if (options.signal.aborted) this.release()
      } catch {
        if (!options.signal.aborted) onCaptureError()
      }
    }, options)
    this.syncCapture = () => {
      const active = document.pointerLockElement === canvas
      if (active === this.grabSample.active) return
      this.grabSample.active = active
      if (!active) reset('Pointer lock lost')
      onCapture(active)
      if (!active && document.hasFocus() && !document.pointerLockElement) {
        captureButton.focus({ preventScroll: true })
      }
    }
    document.addEventListener('pointerlockchange', this.syncCapture, options)
    document.addEventListener('pointerlockerror', onCaptureError, options)
    document.addEventListener('mousemove', (event) => {
      if (document.pointerLockElement !== canvas
        || !Number.isFinite(event.movementX) || !Number.isFinite(event.movementY)) return
      onLook(event.movementX, event.movementY)
      if (!(this.support & this.grabHeld) || !this.shiftHeld || !event.movementY) return
      // Positive reel pays out line. Reversing direction cancels the previous stroke.
      const seconds = -event.movementY / DRAG_TUNING.pixelsPerSecond
      if (seconds * this.dragSeconds < 0) this.clearDrag()
      this.dragSeconds = Math.max(-DRAG_TUNING.maxSeconds,
        Math.min(DRAG_TUNING.maxSeconds, this.dragSeconds + seconds))
    }, options)
    document.addEventListener('mousedown', (event) => {
      const hand = event.button === 0 ? LEFT_GRAB : event.button === 2 ? RIGHT_GRAB : 0
      if (!hand || document.pointerLockElement !== canvas) return
      event.preventDefault()
      this.grabHeld |= hand
    }, options)
    window.addEventListener('mouseup', (event) => {
      const hand = event.button === 0 ? LEFT_GRAB : event.button === 2 ? RIGHT_GRAB : 0
      this.grabReleased |= this.grabHeld & hand
      this.grabHeld &= ~hand
      this.grabBlocked &= ~hand
      this.setSupport(this.support & ~hand)
    }, options)
    document.addEventListener('contextmenu', (event) => {
      if (document.pointerLockElement === canvas) event.preventDefault()
    }, options)
    window.addEventListener('keydown', (event) => {
      if (document.pointerLockElement !== canvas) return
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (event.code === 'KeyK' && onTestKnockdown) {
        if (!event.repeat) onTestKnockdown()
        return
      }
      if (event.code === 'KeyF') {
        event.preventDefault()
        if (!event.repeat && this.carryPressedAt === null) this.carryPressedAt = performance.now()
        return
      }
      if (Object.values(this.fightKeys).includes(event.code)) {
        event.preventDefault()
        if (!event.repeat && event.code === this.fightKeys.left) this.strike = LEFT_GRAB
        if (!event.repeat && event.code === this.fightKeys.right) this.strike = RIGHT_GRAB
        if (!event.repeat && event.code === this.fightKeys.dodge) {
          this.dodge = {
            forward: Number(this.keys.has('KeyW')) - Number(this.keys.has('KeyS')),
            right: Number(this.keys.has('KeyD')) - Number(this.keys.has('KeyA')),
          }
        }
        this.keys.add(event.code)
        return
      }
      if (!MOVEMENT_KEYS.has(event.code)) return
      event.preventDefault()
      if (event.code === 'Space' && !event.repeat) this.jumpPressed = true
      this.keys.add(event.code)
    }, options)
    window.addEventListener('keyup', (event) => {
      this.keys.delete(event.code)
      if (!this.shiftHeld) this.clearDrag()
      if (event.code !== 'KeyF' || this.carryPressedAt === null) return
      if (document.pointerLockElement === canvas) {
        this.carryReleasedSeconds = (performance.now() - this.carryPressedAt) / 1000
      }
      this.carryPressedAt = null
    }, options)
    window.addEventListener('blur', () => endCapture('Pointer lock ended on focus loss'), options)
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) endCapture('Pointer lock ended on page hide')
    }, options)
  }

  readonly discard: () => void
  readonly release: () => void
  private readonly syncCapture: () => void

  private get shiftHeld() {
    return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')
  }

  private clearDrag() {
    this.dragSeconds = this.strength = 0
  }

  // Only solver-confirmed supports can collect input between fixed steps.
  setSupport(mask: number) {
    if (!(mask & this.support)) this.clearDrag()
    this.support = mask
  }

  spectatorMove() {
    const held = (key: string) => Number(this.keys.has(key))
    return { forward: held('KeyW') - held('KeyS'), right: held('KeyD') - held('KeyA'),
      up: held('Space') - Number(this.shiftHeld) }
  }

  read(grounded: boolean, anchored: boolean, validHands: number) {
    this.setSupport(this.support & validHands)
    this.sample.forward = Number(this.keys.has('KeyW')) - Number(this.keys.has('KeyS'))
    this.sample.right = Number(this.keys.has('KeyD')) - Number(this.keys.has('KeyA'))
    this.sample.shift = this.shiftHeld
    this.sample.sprint = this.shiftHeld && !anchored && grounded
    this.sample.jump = this.jumpPressed && !anchored
    this.sample.reelIntent = 0
    if (this.support && anchored && this.shiftHeld && this.dragSeconds) {
      this.strength = Math.min(1, this.strength + STEP_SECONDS / DRAG_TUNING.rampSeconds)
      const amount = Math.min(Math.abs(this.dragSeconds), this.strength * STEP_SECONDS) * Math.sign(this.dragSeconds)
      this.sample.reelIntent = amount / STEP_SECONDS
      this.dragSeconds -= amount
      if (!this.dragSeconds) this.strength = 0
    } else this.clearDrag()
    this.jumpPressed = false
    return this.sample
  }

  readGrabs(reservedHands = 0): GrabInput {
    // Chrome may deliver a fresh key tap and a frame before pointerlockchange.
    // Use the same capture state for buttons, F and movement on that frame.
    this.syncCapture()
    this.grabBlocked |= this.grabHeld & reservedHands
    this.grabSample.held = this.grabHeld & ~this.grabBlocked
    this.grabSample.released = this.grabReleased
    this.grabSample.interruption = this.grabInterruption
    this.grabReleased = 0
    this.grabInterruption = undefined
    return this.grabSample
  }

  readFight(): FightInput {
    const strike = this.strike
    const dodge = this.dodge
    this.strike = 0
    this.dodge = undefined
    const heldStrike = (this.keys.has(this.fightKeys.left) ? LEFT_GRAB : 0)
      | (this.keys.has(this.fightKeys.right) ? RIGHT_GRAB : 0)
    return { strike, heldStrike, dodge, brace: this.keys.has(this.fightKeys.brace), recover: this.keys.has(this.fightKeys.recover) }
  }

  readCarry(): CarryInput {
    this.carrySample.heldSeconds = this.carryPressedAt === null ? null : (performance.now() - this.carryPressedAt) / 1000
    this.carrySample.releasedSeconds = this.carryReleasedSeconds
    this.carrySample.cancelled = this.carryCancelled
    this.carryReleasedSeconds = null
    this.carryCancelled = false
    return this.carrySample
  }

  cancelCarryPress(onlyIfPressed = false) {
    if (onlyIfPressed && this.carryPressedAt === null && this.carryReleasedSeconds === null) return
    this.carryPressedAt = null
    this.carryReleasedSeconds = null
    this.carryCancelled = true
  }

  dispose() {
    this.listeners.abort()
    this.release()
  }
}
