import type { PlayerController } from '../characters/PlayerController.ts'
import type { CarryState } from '../interactions/PropCarry.ts'
import type { HandGrabState } from '../interactions/StickyHands.ts'
import { STEP_SECONDS } from '../physics/playgroundPhysics.ts'

function grabStatus(label: string, hand: HandGrabState, anchorTension: number) {
  const target = hand.target
  const name = target ? 'surface' in target ? `${target.surface.kind}: ${target.surface.label}` : `${target.prop.label} (prop)` : '—'
  const distance = hand.distance === null ? '—' : `${hand.distance.toFixed(2)} m`
  const tension = hand.phase === 'attached' && target && 'surface' in target && !hand.obstructed
    ? anchorTension : hand.tension
  const reason = hand.reason ? `\n          Released: ${hand.reason} [${hand.releaseSource}]` : ''
  const support = hand.obstructed ? ' / Blocked' : ''
  const mass = target && 'prop' in target && hand.phase === 'attached' && target.prop.body.isValid()
    ? ` / ${target.prop.body.mass().toFixed(1)} kg` : ''
  const lift = hand.liftingHands ? ` / ${hand.liftingHands}-hand lift` : ''
  const limits = `${hand.forceLimited ? ' / Force cap' : ''}${hand.torqueLimited ? ' / Torque cap' : ''}`
  return `${label} ${hand.phase} / ${hand.phase === 'attached' ? 'Grip on' : 'Grip off'}\n          ${name} / ${distance} / ${Math.round(tension)} N${support}${mass}${lift}${limits}${reason}`
}

export class PlaygroundHud {
  readonly captureButton: HTMLButtonElement
  private readonly notice: HTMLElement
  private readonly capture: HTMLElement
  private readonly stats: HTMLElement | null
  private readonly carryText: HTMLElement | null
  private readonly chargeBar: HTMLProgressElement | null
  private frames = 0
  private intervalStart = 0
  private readonly handPosition = new Vector3()

  constructor(privateContainer: HTMLElement, hybrid = false) {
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
        <span><kbd>Hold LMB / RMB</kbd> Left / right grab</span>
        <span><kbd>F</kbd> Pick up / drop · hold to charge</span>
        <span><kbd>Esc</kbd> Release mouse</span>
        ${hybrid ? '<span><kbd>K</kbd> Test knockdown</span>' : ''}
      </p>
      ${import.meta.env.DEV ? `
        <aside class="playground-stats" aria-label="Physics diagnostics">
          <pre class="playground-physics-readout"></pre>
          <div class="playground-carry">
            <span>Carry empty</span>
            <progress max="1" value="0" aria-label="Throw charge"></progress>
          </div>
        </aside>
      ` : ''}
    `
    this.capture = privateContainer.querySelector<HTMLElement>('.playground-capture')!
    this.captureButton = this.capture.querySelector('button')!
    this.notice = this.capture.querySelector('[role="status"]')!
    this.stats = privateContainer.querySelector('.playground-physics-readout')
    this.carryText = privateContainer.querySelector('.playground-carry span')
    this.chargeBar = privateContainer.querySelector('.playground-carry progress')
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

  update(now: number, player: PlayerController, leftHand: HandGrabState, rightHand: HandGrabState,
    carry: CarryState, pitch: number, rig: PlaceholderRig) {
    if (this.carryText && this.chargeBar) {
      const percent = Math.floor(carry.charge * 100)
      const mass = carry.prop?.body.isValid() ? ` · ${carry.prop.body.mass().toFixed(1)} kg` : ''
      const detail = carry.prop
        ? `Carrying ${carry.prop.label} · ${carry.weight}${mass}\n${percent}% · ${carry.capturePaused ? 'Aim paused' : carry.ready ? 'Release to throw' : 'Hold F to charge'}${carry.obstructed ? ' · Blocked' : ''}`
        : carry.releaseReason ? `Carry empty\nLast release: ${carry.releaseReason} [${carry.releaseSource}]` : 'Carry empty'
      if (this.carryText.textContent !== detail) this.carryText.textContent = detail
      if (this.chargeBar.value !== carry.charge) this.chargeBar.value = carry.charge
    }
    if (!this.stats) return
    this.intervalStart ||= now
    this.frames += 1
    const elapsed = now - this.intervalStart
    if (elapsed < 125) return

    const { x, y, z } = player.position
    const height = Math.abs(y) < 0.005 ? 0 : y
    const fps = Math.round(this.frames * 1000 / elapsed)
    const { hang } = player
    const physical = player.hybrid?.mode ? player.hybrid : null
    const anchorTension = hang.count ? hang.tension / hang.count : 0
    this.stats.textContent = [
      `FPS       ${fps}`,
      `Position  ${x.toFixed(2)}, ${height.toFixed(2)}, ${z.toFixed(2)}`,
      `Speed     ${player.speed.toFixed(2)} m/s`,
      `Grounded  ${player.grounded ? 'Yes' : 'No'}`,
      `Physics   Rapier / ${Math.round(1 / STEP_SECONDS)} Hz`,
      grabStatus('Left      ', leftHand, physical?.wristLoad(1) ?? anchorTension),
      grabStatus('Right     ', rightHand, physical?.wristLoad(-1) ?? anchorTension),
      `Hanging   ${hang.count ? `${hang.count} hand(s) / ${hang.pulling}` : 'No'}`,
      `Support   ${player.support}`,
      `Body      ${player.hybrid?.mode ? 'Jointed ' + player.hybrid.mode.toLowerCase()
        : player.isPhysicalHanging ? 'Dynamic hang' : 'Kinematic controller'}`,
      ...(player.hybrid ? [`Hybrid    ${player.hybrid.gripCount} physical wrist(s) / joint error ${player.hybrid.mode
        ? player.hybrid.articulationError().toFixed(3) : '—'} m`] : []),
      `Swing     ${hang.velocity.length().toFixed(2)} m/s`,
      `Pull aid  ${Math.round(hang.pullAssistance)} N`,
      `Aim pitch ${pitch.toFixed(0)}°`,
      `Facing    ${((player.heading * 180 / Math.PI % 360 + 360) % 360).toFixed(0)}°`,
      `Ledge     ${hang.ledgePhase ?? (hang.ledgeBlocked ? 'Path blocked' : '—')}`,
      `Vertical  ${player.bodyVerticalVelocity.toFixed(2)} m/s`,
      `Movement  ${player.collisionBlocked ? 'Collision limited' : 'Clear'}`,
      ...(carry.prop ? [
        `Carry #${carry.attachmentId}  ${carry.obstructed ? 'Obstructed' : 'Weighted'} / error ${carry.targetError.toFixed(2)} m`,
        `Hand fit  ${carry.handStatus & 1 ? 'L' : '—'} / ${carry.handStatus & 2 ? 'R' : '—'}`,
        `Drive     ${Math.round(carry.appliedForce)} N / spin ${carry.angularSpeed.toFixed(2)} rad/s`,
      ] : []),
      physical ? `L wrist   ${this.coords(physical.wrist(1, this.handPosition))}`
        : `L arm     ${rig.leftArmLimited ? 'At limit' : 'Free'} / ${this.coords(rig.leftHand.getWorldPosition(this.handPosition))}`,
      physical ? `R wrist   ${this.coords(physical.wrist(-1, this.handPosition))}`
        : `R arm     ${rig.rightArmLimited ? 'At limit' : 'Free'} / ${this.coords(rig.rightHand.getWorldPosition(this.handPosition))}`,
    ].join('\n')
    this.intervalStart = now
    this.frames = 0
  }

  private coords(point: Vector3) {
    return `${point.x.toFixed(2)}, ${point.y.toFixed(2)}, ${point.z.toFixed(2)}`
  }
}
import { Vector3 } from 'three'
import type { PlaceholderRig } from '../animation/PlaceholderRig.ts'
