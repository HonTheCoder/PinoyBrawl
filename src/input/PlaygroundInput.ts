const MOVEMENT_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight', 'Space'])

export type PlayerInput = {
  forward: number
  right: number
  sprint: boolean
  jump: boolean
}

export class PlaygroundInput {
  private readonly listeners = new AbortController()
  private readonly keys = new Set<string>()
  private readonly sample: PlayerInput = { forward: 0, right: 0, sprint: false, jump: false }
  private jumpPressed = false

  constructor(
    canvas: HTMLCanvasElement,
    captureButton: HTMLButtonElement,
    onLook: (x: number, y: number) => void,
    onCapture: (active: boolean) => void,
    onCaptureError: () => void,
  ) {
    const options = { signal: this.listeners.signal }
    const reset = () => {
      this.keys.clear()
      this.jumpPressed = false
    }
    this.release = () => {
      if (document.pointerLockElement === canvas) document.exitPointerLock()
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
      if (!active) reset()
      onCapture(active)
      if (!active && document.hasFocus() && !document.pointerLockElement) {
        captureButton.focus({ preventScroll: true })
      }
    }, options)
    document.addEventListener('pointerlockerror', onCaptureError, options)
    document.addEventListener('mousemove', (event) => {
      if (document.pointerLockElement === canvas) onLook(event.movementX, event.movementY)
    }, options)
    window.addEventListener('keydown', (event) => {
      if (document.pointerLockElement !== canvas || !MOVEMENT_KEYS.has(event.code)) return
      event.preventDefault()
      if (event.code === 'Space' && !event.repeat) this.jumpPressed = true
      this.keys.add(event.code)
    }, options)
    window.addEventListener('keyup', (event) => this.keys.delete(event.code), options)
    window.addEventListener('blur', reset, options)
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) reset()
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

  dispose() {
    this.listeners.abort()
    this.release()
  }
}
