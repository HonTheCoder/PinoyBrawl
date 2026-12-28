import type RAPIER from '@dimforge/rapier3d-compat'
import { MathUtils, Vector3 } from 'three'
import type { Vector3Like } from 'three'
import type { PlayerInput } from '../input/PlaygroundInput.ts'
import { limitMagnitude, shoulderOrigin } from '../interactions/PropTargeting.ts'
import type { InteractionPose, SurfaceTarget } from '../interactions/PropTargeting.ts'
import { GRAVITY, STEP_SECONDS } from '../physics/playgroundPhysics.ts'
import { LedgeStep } from './LedgeStep.ts'
import type { CheckLedgePath } from './LedgeStep.ts'

export const HANG_TUNING = {
  mass: 65,
  oneHandForce: 780,
  twoHandForce: 1320,
  oneHandPullSpeed: 0.55,
  twoHandPullSpeed: 0.92,
  lowerSpeed: 0.82,
  minimumLength: 0.41,
  maximumLength: 1.16,
  minShoulderDrop: 0.68,
  directionThreshold: 0.12,
  inputAcceleration: 7,
  speedLimit: 3.3,
  singleSwingDamping: 0.32,
  pairedSwingDamping: 0.58,
  verticalDamping: 0.7,
  reelAcceleration: 7.2,
  faceClearance: 0.39,
  faceAcceleration: 4.0,
  stiffnessPerMass: 86,
  dampingRatio: 0.85,
  cableSlack: 0.025,
  ceilingBraking: 0.23,
  staggeredAnchorHeight: 0.14,
  upperHandLoadHeight: 0.40,
} as const

// Lean into a held wall and look down to pull with the locked wrists.
// Shift drag remains an explicit override, including controlled lowering.
export function wallClimbIntent(input: PlayerInput, yaw: number, aimY: number, lockedHands: number,
  left: SurfaceTarget | null, right: SurfaceTarget | null) {
  if (!(lockedHands && input.forward > 0.25 && aimY < -0.16)) return 0
  const length = Math.max(1, Math.hypot(input.forward, input.right))
  const x = (input.forward * Math.sin(yaw) - input.right * Math.cos(yaw)) / length
  const z = (input.forward * Math.cos(yaw) + input.right * Math.sin(yaw)) / length
  const facingWall = (anchor: SurfaceTarget | null) => anchor?.surface.climbable
    && (anchor.normal.y > 0.98 && anchor.standTop !== undefined
      || Math.abs(anchor.normal.y) < 0.82 && x * anchor.normal.x + z * anchor.normal.z < -0.47)
  if (!((lockedHands & 1 && facingWall(left)) || (lockedHands & 2 && facingWall(right)))) return 0
  return -MathUtils.smoothstep(-aimY, 0.16, 0.48)
}

class Line {
  target: SurfaceTarget | null = null
  length = 1
  faceClearance = 0
  load = 0
  readonly side: number

  constructor(side: number) {
    this.side = side
  }
}

export class SurfaceHang {
  readonly velocity = new Vector3()
  count = 0
  tension = 0
  pullAssistance = 0
  pulling: 'Pulling' | 'Lowering' | 'Holding' | 'Climbing' | 'Standing' | '—' = '—'
  private readonly ledge = new LedgeStep()
  private readonly left = new Line(1)
  private readonly right = new Line(-1)
  private readonly lines = [this.left, this.right]
  private readonly shoulder = new Vector3()
  private readonly direction = new Vector3()
  private readonly face = new Vector3()
  private readonly cableForce = new Vector3()
  private readonly steering = new Vector3()
  private readonly impulse = new Vector3()
  private reelSpeed = 0

  get mantleProgress() { return this.ledge.progress }
  get ledgePhase() { return this.ledge.phase }
  get supportHands() { return Number(!!this.left.target) | (Number(!!this.right.target) << 1) }
  get ledgeBlocked() { return this.ledge.blocked }
  get standingDeck() { return this.ledge.standingDeck }
  get loadBias() { return (this.left.load - this.right.load) / Math.max(1, this.left.load + this.right.load) }

  move(input: PlayerInput, yaw: number, reelIntent: number, pose: InteractionPose,
    left: SurfaceTarget | null, right: SurfaceTarget | null, checkLedgePath?: CheckLedgePath, lockedHands = 3) {
    this.setLine(this.left, left, pose)
    this.setLine(this.right, right, pose)
    this.count = Number(Boolean(left)) + Number(Boolean(right))
    const step = this.ledge.move(input, yaw, reelIntent, pose.position,
      lockedHands & 1 ? left : null, lockedHands & 2 ? right : null, checkLedgePath)
    if (step) {
      this.left.load = 0
      this.right.load = 0
      this.pulling = this.ledge.phase === 'Standing' ? 'Standing' : 'Climbing'
      this.tension = this.pulling === 'Standing' ? 0 : HANG_TUNING.mass * -GRAVITY
      this.pullAssistance = step.y > 0 ? Math.max(0, this.forceBudget() - this.tension) : 0
      return step
    }

    const dt = STEP_SECONDS
    const pullSpeed = this.count === 2 ? HANG_TUNING.twoHandPullSpeed : HANG_TUNING.oneHandPullSpeed
    const threshold = HANG_TUNING.directionThreshold
    const shorten = MathUtils.smoothstep(-reelIntent, threshold, 0.7) * pullSpeed
    const lengthen = MathUtils.smoothstep(reelIntent, threshold, 0.7) * HANG_TUNING.lowerSpeed
    const reelStep = HANG_TUNING.reelAcceleration * dt
    if (!shorten && !lengthen) this.reelSpeed = 0
    else this.reelSpeed += MathUtils.clamp(lengthen - shorten - this.reelSpeed, -reelStep, reelStep)
    this.pulling = 'Holding'
    for (const line of this.lines) {
      if (!line.target) continue
      const next = MathUtils.clamp(line.length + this.reelSpeed * dt, HANG_TUNING.minimumLength, HANG_TUNING.maximumLength)
      if (next < line.length) this.pulling = 'Pulling'
      else if (next > line.length) this.pulling = 'Lowering'
      line.length = next
    }
    return null
  }

  applyPhysical(body: RAPIER.RigidBody, pose: InteractionPose, input: PlayerInput, yaw: number) {
    this.velocity.copy(body.linvel())
    const mass = body.mass()
    const budget = this.forceBudget()
    const stiffness = mass * HANG_TUNING.stiffnessPerMass / this.count
    const damping = 2 * HANG_TUNING.dampingRatio * Math.sqrt(stiffness * mass / this.count)
    let ceiling = Infinity
    let climbingCeiling = -Infinity
    const canClimb = this.left.target?.surface.climbable || this.right.target?.surface.climbable
    const lineBudget = canClimb ? HANG_TUNING.oneHandForce : budget / this.count
    const highestAnchor = Math.max(this.left.target?.point.y ?? -Infinity, this.right.target?.point.y ?? -Infinity)
    const heightDifference = Math.abs((this.left.target?.point.y ?? 0) - (this.right.target?.point.y ?? 0))
    const loadTransfer = canClimb && this.count === 2
      ? MathUtils.smoothstep(heightDifference, HANG_TUNING.staggeredAnchorHeight, HANG_TUNING.upperHandLoadHeight) : 0
    this.cableForce.set(0, 0, 0)
    this.steering.set(0, 0, 0)
    this.tension = 0
    for (const line of this.lines) {
      line.load = 0
      const anchor = line.target
      if (!anchor) continue
      const anchorCeiling = Math.min(anchor.surface.maxFeetY, anchor.point.y - HANG_TUNING.minShoulderDrop)
      if (anchor.surface.climbable) climbingCeiling = Math.max(climbingCeiling, anchorCeiling)
      else ceiling = Math.min(ceiling, anchorCeiling)
      shoulderOrigin(this.shoulder, pose.position, pose.heading, line.side)
      this.direction.copy(this.shoulder).sub(anchor.point)
      // The lower hand stays latched as the body moves above it. It can catch a fall again.
      if (canClimb && this.direction.y > 0 && highestAnchor - anchor.point.y > HANG_TUNING.staggeredAnchorHeight) continue
      let length = line.length
      if (line.faceClearance > 0) {
        this.face.copy(anchor.normal).setY(0).normalize()
        const shoulderDepth = this.direction.dot(this.face)
        const depth = (pose.position.x - anchor.point.x) * this.face.x + (pose.position.z - anchor.point.z) * this.face.z
        const approach = this.velocity.dot(this.face)
        if (depth < line.faceClearance + 0.10) {
          const outward = MathUtils.clamp((line.faceClearance - depth) * 54 - approach * 9,
            0, HANG_TUNING.faceAcceleration)
          this.steering.addScaledVector(this.face, outward / this.count)
          const blend = 1 - MathUtils.smoothstep(depth, line.faceClearance, line.faceClearance + 0.10)
          // Near the wall, the cable pulls along its circle in the clearance plane.
          this.direction.addScaledVector(this.face, -shoulderDepth * blend)
          length = Math.sqrt(Math.max(0.06 ** 2, length ** 2 - (shoulderDepth * blend) ** 2))
        }
      }
      const distance = this.direction.length()
      if (distance < 0.0001 || distance < length - HANG_TUNING.cableSlack) continue
      this.direction.multiplyScalar(1 / distance)
      const taut = MathUtils.smoothstep(distance - length, -HANG_TUNING.cableSlack, 0)
      const weightShare = (1 + (anchor.point.y === highestAnchor ? loadTransfer : -loadTransfer)) / this.count
      const weight = Math.max(0, -this.direction.y) * mass * -GRAVITY * weightShare
      const outwardSpeed = this.velocity.dot(this.direction)
      line.load = MathUtils.clamp(stiffness * (distance - length) + damping * outwardSpeed + weight * taut, 0, lineBudget)
      this.cableForce.addScaledVector(this.direction, -line.load)
      this.tension += line.load
    }
    if (this.tension > budget) {
      const scale = budget / this.tension
      this.cableForce.multiplyScalar(scale)
      this.left.load *= scale
      this.right.load *= scale
      this.tension = budget
    }

    const decay = this.count === 2 ? HANG_TUNING.pairedSwingDamping : HANG_TUNING.singleSwingDamping
    const magnitude = Math.max(1, Math.hypot(input.forward, input.right))
    const acceleration = HANG_TUNING.inputAcceleration / magnitude
    const sin = Math.sin(yaw)
    const cos = Math.cos(yaw)
    this.steering.x += (input.forward * sin - input.right * cos) * acceleration - this.velocity.x * decay
    this.steering.z += (input.forward * cos + input.right * sin) * acceleration - this.velocity.z * decay
    const feetLimit = canClimb ? climbingCeiling : ceiling
    const top = MathUtils.smoothstep(pose.position.y, feetLimit - HANG_TUNING.ceilingBraking, feetLimit)
    const weight = mass * -GRAVITY
    this.cableForce.y -= Math.max(0, this.cableForce.y - weight) * top
    this.steering.y = -this.velocity.y * HANG_TUNING.verticalDamping
      - Math.max(0, this.velocity.y) * top * 9
    this.pullAssistance = this.pulling === 'Pulling' ? Math.max(0, this.cableForce.y - mass * -GRAVITY) : 0
    limitMagnitude(this.steering, HANG_TUNING.inputAcceleration)
    if (this.velocity.length() > HANG_TUNING.speedLimit) {
      this.steering.addScaledVector(this.velocity, -2.6)
      limitMagnitude(this.steering, HANG_TUNING.inputAcceleration)
    }
    this.impulse.copy(this.steering).multiplyScalar(mass).add(this.cableForce).multiplyScalar(STEP_SECONDS)
    if (Number.isFinite(this.impulse.lengthSq())) body.applyImpulse(this.impulse, true)
  }

  accept(movement: Vector3Like) {
    this.velocity.copy(movement).multiplyScalar(1 / STEP_SECONDS)
  }

  clear() {
    this.left.target = null
    this.right.target = null
    this.left.load = 0
    this.right.load = 0
    this.count = 0
    this.pulling = '—'
    this.tension = 0
    this.pullAssistance = 0
    this.reelSpeed = 0
    this.velocity.set(0, 0, 0)
    this.ledge.clear()
  }

  private forceBudget() {
    return this.count === 2 ? HANG_TUNING.twoHandForce : HANG_TUNING.oneHandForce
  }

  private setLine(line: Line, target: SurfaceTarget | null, pose: InteractionPose) {
    if (line.target === target) return
    line.target = target
    if (!target) return
    shoulderOrigin(this.shoulder, pose.position, pose.heading, line.side)
    this.face.copy(target.normal).setY(0).normalize()
    line.faceClearance = Math.abs(target.normal.y) < 0.6
      ? MathUtils.clamp(this.direction.copy(this.shoulder).sub(target.point).dot(this.face), 0, HANG_TUNING.faceClearance)
      : 0
    line.length = MathUtils.clamp(this.shoulder.distanceTo(target.point), HANG_TUNING.minimumLength, HANG_TUNING.maximumLength)
  }
}
