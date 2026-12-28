const MOVEMENT_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight', 'Space'])

export type PlayerInput = {
  forward: number
  right: number
  sprint: boolean
  jump: boolean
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
  private readonly sample: PlayerInput = { forward: 0, right: 0, sprint: false, jump: false }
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
      this.jumpPressed = false
      this.grabReleased |= this.grabHeld
      this.grabHeld = 0
      this.grabBlocked = 0
      this.cancelCarryPress()
    }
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
    document.addEventListener('pointerlockchange', () => {
      const active = document.pointerLockElement === canvas
      this.grabSample.active = active
      if (!active) reset('Pointer lock lost')
      onCapture(active)
      if (!active && document.hasFocus() && !document.pointerLockElement) {
        captureButton.focus({ preventScroll: true })
      }
    }, options)
    document.addEventListener('pointerlockerror', onCaptureError, options)
    document.addEventListener('mousemove', (event) => {
      if (document.pointerLockElement === canvas) onLook(event.movementX, event.movementY)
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
    }, options)
    document.addEventListener('contextmenu', (event) => {
      if (document.pointerLockElement === canvas) event.preventDefault()
    }, options)
    window.addEventListener('keydown', (event) => {
      if (document.pointerLockElement !== canvas) return
      if (event.code === 'KeyK' && onTestKnockdown) {
        if (!event.repeat) onTestKnockdown()
        return
      }
      if (event.code === 'KeyF') {
        event.preventDefault()
        if (!event.repeat && this.carryPressedAt === null) this.carryPressedAt = performance.now()
        return
      }
      if (!MOVEMENT_KEYS.has(event.code)) return
      event.preventDefault()
      if (event.code === 'Space' && !event.repeat) this.jumpPressed = true
      this.keys.add(event.code)
    }, options)
    window.addEventListener('keyup', (event) => {
      this.keys.delete(event.code)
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

  private readonly release: () => void

  read(): PlayerInput {
    this.sample.forward = Number(this.keys.has('KeyW')) - Number(this.keys.has('KeyS'))
    this.sample.right = Number(this.keys.has('KeyD')) - Number(this.keys.has('KeyA'))
    this.sample.sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')
    this.sample.jump = this.jumpPressed
    this.jumpPressed = false
    return this.sample
  }

  readGrabs(reservedHands = 0): GrabInput {
    this.grabBlocked |= this.grabHeld & reservedHands
    this.grabSample.held = this.grabHeld & ~this.grabBlocked
    this.grabSample.released = this.grabReleased
    this.grabSample.interruption = this.grabInterruption
    this.grabReleased = 0
    this.grabInterruption = undefined
    return this.grabSample
  }

  readCarry(): CarryInput {
    this.carrySample.heldSeconds = this.carryPressedAt === null ? null : (performance.now() - this.carryPressedAt) / 1000
    this.carrySample.releasedSeconds = this.carryReleasedSeconds
    this.carrySample.cancelled = this.carryCancelled
    this.carryReleasedSeconds = null
    this.carryCancelled = false
    return this.carrySample
  }

  cancelCarryPress() {
    this.carryPressedAt = null
    this.carryReleasedSeconds = null
    this.carryCancelled = true
  }

  dispose() {
    this.listeners.abort()
    this.release()
  }
}
