import type { PlayerController } from '../characters/PlayerController.ts'
import { STEP_SECONDS } from '../physics/playgroundPhysics.ts'

export class PlaygroundHud {
  readonly captureButton: HTMLButtonElement
  private readonly notice: HTMLElement
  private readonly capture: HTMLElement
  private readonly stats: HTMLElement | null
  private frames = 0
  private intervalStart = 0

  constructor(privateContainer: HTMLElement) {
    privateContainer.innerHTML = `
      <header class="playground-heading">
        <p>Pinoy Brawl</p>
        <h1>Physics Playground</h1>
      </header>
      <div class="playground-capture">
        <p role="status">Loading physics…</p>
        <button type="button" disabled>Click to play</button>
      </div>
      <p class="playground-controls">
        <span><kbd>WASD</kbd> Move</span>
        <span><kbd>Mouse</kbd> Look</span>
        <span><kbd>Shift</kbd> Sprint</span>
        <span><kbd>Space</kbd> Jump</span>
        <span><kbd>Esc</kbd> Release mouse</span>
      </p>
      ${import.meta.env.DEV ? '<pre class="playground-stats" aria-label="Physics diagnostics"></pre>' : ''}
    `
    this.capture = privateContainer.querySelector<HTMLElement>('.playground-capture')!
    this.captureButton = this.capture.querySelector('button')!
    this.notice = this.capture.querySelector('[role="status"]')!
    this.stats = privateContainer.querySelector('.playground-stats')
  }

  ready() {
    this.captureButton.disabled = false
    this.notice.textContent = ''
  }

  setCaptured(active: boolean) {
    this.capture.hidden = active
    this.notice.textContent = ''
  }

  captureError() {
    this.notice.textContent = 'Mouse capture was blocked. Click to try again.'
  }

  startupError() {
    this.captureButton.hidden = true
    this.notice.textContent = 'The playground could not start. Reload in a desktop browser with WebGL 2.'
  }

  update(now: number, player: PlayerController) {
    if (!this.stats) return
    this.intervalStart ||= now
    this.frames += 1
    const elapsed = now - this.intervalStart
    if (elapsed < 125) return

    const { x, y, z } = player.position
    const height = Math.abs(y) < 0.005 ? 0 : y
    const fps = Math.round(this.frames * 1000 / elapsed)
    this.stats.textContent = [
      `FPS       ${fps}`,
      `Position  ${x.toFixed(2)}, ${height.toFixed(2)}, ${z.toFixed(2)}`,
      `Speed     ${player.speed.toFixed(2)} m/s`,
      `Grounded  ${player.grounded ? 'Yes' : 'No'}`,
      `Physics   Rapier / ${Math.round(1 / STEP_SECONDS)} Hz`,
    ].join('\n')
    this.intervalStart = now
    this.frames = 0
  }
}
