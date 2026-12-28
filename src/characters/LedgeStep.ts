import { Vector3 } from 'three'
import type { Vector3Like } from 'three'
import type { PlayerInput } from '../input/PlaygroundInput.ts'
import { limitMagnitude } from '../interactions/PropTargeting.ts'
import type { SurfaceTarget } from '../interactions/PropTargeting.ts'
import { STEP_SECONDS } from '../physics/playgroundPhysics.ts'
import type { GrabbableSurface } from '../physics/playgroundPhysics.ts'

export const LEDGE_TUNING = {
  lipBand: 0.40,
  maxRise: 1.75,
  reelThreshold: -0.28,
  forwardThreshold: 0.45,
  deckInset: 0.54,
  liftClearance: 0.065,
  liftSpeed: 0.84,
  crossSpeed: 1.08,
  standingSpeed: 0.95,
  standingRadius: 0.24,
  settleSpeed: 0.48,
  tolerance: 0.012,
  blockedSeconds: 0.38,
  retrySeconds: 0.25,
  routeAcceleration: 3.6,
} as const

export type CheckLedgePath = (start: Vector3Like, raised: Vector3, landing: Vector3, deck: GrabbableSurface) => boolean

export class LedgeStep {
  phase: 'Rising' | 'Crossing' | 'Standing' | null = null
  private deck: GrabbableSurface | null = null
  private readonly raised = new Vector3()
  private readonly landing = new Vector3()
  private readonly direction = new Vector3()
  private readonly goal = new Vector3()
  private readonly previous = new Vector3()
  private readonly delta = new Vector3()
  private blockedTime = 0
  private retryTime = 0
  private routeSpeed = 0
  private startY = 0
  private crossingDistance = 0
  // Drive the kneel and step-over by distance along the checked route.
  // A blocked capsule must not finish its climb animation ahead of the body.
  progress = 0

  get blocked() { return this.retryTime > 0 }
  get standingDeck() { return this.phase === 'Standing' ? this.deck : null }

  move(input: PlayerInput, yaw: number, reelIntent: number, feet: Vector3Like,
    left: SurfaceTarget | null, right: SurfaceTarget | null, checkPath?: CheckLedgePath) {
    const dt = STEP_SECONDS
    this.direction.set(
      input.forward * Math.sin(yaw) - input.right * Math.cos(yaw), 0,
      input.forward * Math.cos(yaw) + input.right * Math.sin(yaw),
    )
    limitMagnitude(this.direction, 1)
    this.retryTime = this.direction.lengthSq() < 0.01 ? 0 : Math.max(0, this.retryTime - dt)
    if (this.deck && left?.surface !== this.deck && right?.surface !== this.deck) this.clear()
    if (!this.phase && !this.blocked && checkPath && left && right && left.surface === right.surface) {
      this.begin(left, right, feet, reelIntent, checkPath)
    }
    if (!this.phase) return null

    if (this.phase === 'Standing') {
      this.goal.copy(feet).addScaledVector(this.direction, LEDGE_TUNING.standingSpeed * dt)
        .sub(this.landing).setY(0)
      limitMagnitude(this.goal, LEDGE_TUNING.standingRadius)
      this.goal.add(this.landing).sub(feet).setY(-LEDGE_TUNING.settleSpeed * dt)
      limitMagnitude(this.direction.copy(this.goal).setY(0), LEDGE_TUNING.standingSpeed * dt)
      return this.delta.copy(this.direction).setY(this.goal.y)
    }

    if (this.phase === 'Rising' && feet.y >= this.raised.y - LEDGE_TUNING.tolerance) {
      this.phase = 'Crossing'
      this.routeSpeed = 0
    }
    this.delta.copy(this.phase === 'Rising' ? this.raised : this.landing).sub(feet)
    this.progress = this.phase === 'Rising'
      ? 0.5 * Math.max(0, (feet.y - this.startY) / (this.raised.y - this.startY))
      : 1 - 0.5 * Math.min(1, Math.hypot(this.delta.x, this.delta.z) / this.crossingDistance)
    if (this.phase === 'Crossing' && this.delta.lengthSq() < LEDGE_TUNING.tolerance ** 2) {
      this.progress = 1
      this.phase = 'Standing'
      return this.delta.set(0, -LEDGE_TUNING.settleSpeed * dt, 0)
    }
    const moved = this.previous.distanceToSquared(feet)
    this.previous.copy(feet)
    this.blockedTime = moved < 0.000003 ? this.blockedTime + dt : 0
    if (this.blockedTime >= LEDGE_TUNING.blockedSeconds) {
      this.clear()
      this.retryTime = LEDGE_TUNING.retrySeconds
      return null
    }
    const speedLimit = this.phase === 'Rising' ? LEDGE_TUNING.liftSpeed : LEDGE_TUNING.crossSpeed
    const targetSpeed = Math.min(speedLimit, Math.sqrt(2 * LEDGE_TUNING.routeAcceleration * this.delta.length()))
    const maxChange = LEDGE_TUNING.routeAcceleration * dt
    this.routeSpeed += Math.max(-maxChange, Math.min(maxChange, targetSpeed - this.routeSpeed))
    return limitMagnitude(this.delta, this.routeSpeed * dt)
  }

  clear() {
    this.progress = 0
    this.phase = null
    this.deck = null
    this.blockedTime = 0
    this.retryTime = 0
    this.routeSpeed = 0
  }

  private begin(left: SurfaceTarget, right: SurfaceTarget, feet: Vector3Like, reelIntent: number, checkPath: CheckLedgePath) {
    const deck = left.surface
    const top = left.standTop ?? deck.standTop
    if (deck.probeFaces && (right.standTop === undefined || top === undefined || Math.abs(top - right.standTop) > 0.04)) return
    if (top === undefined || top <= feet.y || top - feet.y > LEDGE_TUNING.maxRise
      || reelIntent > LEDGE_TUNING.reelThreshold
      || Math.min(left.point.y, right.point.y) < top - LEDGE_TUNING.lipBand
      || Math.abs(left.normal.y) > 0.25 || left.normal.dot(right.normal) < 0.9
      || this.direction.dot(left.normal) > -LEDGE_TUNING.forwardThreshold) return

    this.raised.copy(feet).setY(top + LEDGE_TUNING.liftClearance)
    this.landing.copy(left.point).lerp(right.point, 0.5)
      .addScaledVector(left.normal, -LEDGE_TUNING.deckInset)
      .setY(this.raised.y)
    if (!checkPath(feet, this.raised, this.landing, deck)) {
      this.retryTime = LEDGE_TUNING.retrySeconds
      return
    }
    this.startY = feet.y
    this.crossingDistance = Math.max(LEDGE_TUNING.tolerance, this.raised.distanceTo(this.landing))
    this.deck = deck
    this.previous.copy(feet)
    this.blockedTime = 0
    this.routeSpeed = 0
    this.phase = 'Rising'
  }
}
