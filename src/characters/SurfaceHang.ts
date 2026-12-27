import { MathUtils, Vector3 } from 'three'
import type { Vector3Like } from 'three'
import type { PlayerInput } from '../input/PlaygroundInput.ts'
import { limitMagnitude, shoulderOrigin, SHOULDER_HEIGHT } from '../interactions/PropTargeting.ts'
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
  minimumLength: 0.46,
  maximumLength: 1.16,
  minShoulderDrop: 0.68,
  directionThreshold: 0.12,
  inputAcceleration: 7,
  speedLimit: 3.3,
  singleSwingDamping: 0.32,
  pairedSwingDamping: 0.58,
  verticalDamping: 0.7,
  reelAcceleration: 7.2,
  iterations: 3,
  faceClearance: 0.39,
} as const

class Line {
  target: SurfaceTarget | null = null
  length = 1
  minimum = 1
  allowance = 0
  faceClearance = 0
  readonly side: number

  constructor(side: number) {
    this.side = side
  }
}

export class SurfaceHang {
  readonly velocity = new Vector3()
  readonly desired = new Vector3()
  count = 0
  tension = 0
  pullAssistance = 0
  pulling: 'Pulling' | 'Lowering' | 'Holding' | 'Climbing' | 'Standing' | '—' = '—'
  private readonly ledge = new LedgeStep()
  private readonly left = new Line(1)
  private readonly right = new Line(-1)
  private readonly proposed = new Vector3()
  private readonly shoulder = new Vector3()
  private readonly offset = new Vector3()
  private readonly unconstrained = new Vector3()
  private readonly face = new Vector3()
  private reelSpeed = 0

  get ledgePhase() { return this.ledge.phase }
  get ledgeBlocked() { return this.ledge.blocked }

  move(input: PlayerInput, yaw: number, elevation: number, pose: InteractionPose,
    left: SurfaceTarget | null, right: SurfaceTarget | null, checkLedgePath?: CheckLedgePath) {
    const dt = STEP_SECONDS
    if (!this.count) {
      this.velocity.copy(pose.position).sub(pose.previousPosition).multiplyScalar(1 / dt)
      limitMagnitude(this.velocity, HANG_TUNING.speedLimit)
    }
    this.setLine(this.left, left, pose)
    this.setLine(this.right, right, pose)
    this.count = Number(Boolean(left)) + Number(Boolean(right))
    const paired = this.count === 2
    const force = paired ? HANG_TUNING.twoHandForce : HANG_TUNING.oneHandForce
    const step = this.ledge.move(input, yaw, elevation, pose.position, left, right, checkLedgePath)
    if (step) {
      this.pulling = this.ledge.phase === 'Standing' ? 'Standing' : 'Climbing'
      this.tension = this.pulling === 'Standing' ? 0 : HANG_TUNING.mass * -GRAVITY
      this.pullAssistance = step.y > 0 ? force - this.tension : 0
      return step
    }
    const pullSpeed = paired ? HANG_TUNING.twoHandPullSpeed : HANG_TUNING.oneHandPullSpeed
    const damping = paired ? HANG_TUNING.pairedSwingDamping : HANG_TUNING.singleSwingDamping
    const threshold = HANG_TUNING.directionThreshold
    const shorten = MathUtils.smoothstep(-elevation, threshold, 0.7) * pullSpeed
    const lengthen = MathUtils.smoothstep(elevation, threshold, 0.7) * HANG_TUNING.lowerSpeed
    const reelGoal = lengthen - shorten
    const reelStep = HANG_TUNING.reelAcceleration * dt
    this.reelSpeed += MathUtils.clamp(reelGoal - this.reelSpeed, -reelStep, reelStep)
    this.pulling = 'Holding'
    let reelTravel = 0
    for (const line of [this.left, this.right]) {
      if (!line.target) continue
      const length = MathUtils.clamp(line.length + this.reelSpeed * dt, line.minimum, HANG_TUNING.maximumLength)
      if (length < line.length) {
        this.pulling = 'Pulling'
        reelTravel = Math.max(reelTravel, line.length - length)
      }
      else if (length > line.length) this.pulling = 'Lowering'
      line.length = length
    }

    const sin = Math.sin(yaw)
    const cos = Math.cos(yaw)
    const magnitude = Math.max(1, Math.hypot(input.forward, input.right))
    const acceleration = HANG_TUNING.inputAcceleration / magnitude
    const swingDecay = Math.exp(-damping * dt)
    this.velocity.x = this.velocity.x * swingDecay + (input.forward * sin - input.right * cos) * acceleration * dt
    this.velocity.z = this.velocity.z * swingDecay + (input.forward * cos + input.right * sin) * acceleration * dt
    this.velocity.y = this.velocity.y * Math.exp(-HANG_TUNING.verticalDamping * dt) + GRAVITY * dt
    limitMagnitude(this.velocity, HANG_TUNING.speedLimit)

    this.unconstrained.copy(pose.position).addScaledVector(this.velocity, dt)
    this.proposed.copy(this.unconstrained)
    let ceiling = Infinity
    for (const anchor of [left, right]) {
      if (anchor) ceiling = Math.min(ceiling, anchor.surface.maxFeetY, anchor.point.y - HANG_TUNING.minShoulderDrop)
    }
    const upper = Math.max(ceiling, pose.position.y)
    const support = force / HANG_TUNING.mass * dt * dt
    // Cable shortening has its own travel budget, independent of the gravity support correction.
    const budget = (support + reelTravel) / this.count
    this.left.allowance = budget
    this.right.allowance = budget
    for (let pass = 0; pass < HANG_TUNING.iterations; pass += 1) {
      for (const line of [this.left, this.right]) {
        if (!line.target || line.allowance <= 0) continue
        shoulderOrigin(this.shoulder, this.proposed, pose.heading, line.side)
        this.offset.copy(this.shoulder).sub(line.target.point)
        let length = line.length
        if (line.faceClearance) {
          this.face.copy(line.target.normal).setY(0).normalize()
          const depth = this.offset.dot(this.face)
          // At the wall, solve the cable's circle in the clearance plane. An inward correction
          // would otherwise spend the pull budget on movement that the wall cancels.
          if (depth <= line.faceClearance + line.allowance) {
            const clearance = Math.max(depth, line.faceClearance)
            this.proposed.addScaledVector(this.face, clearance - depth)
            this.offset.addScaledVector(this.face, -depth)
            length = Math.sqrt(Math.max(0, length ** 2 - clearance ** 2))
          }
        }
        const distance = this.offset.length()
        if (distance <= length) continue
        const correction = Math.min(distance - length, line.allowance)
        this.proposed.addScaledVector(this.offset, -correction / distance)
        line.allowance -= correction
      }
    }
    for (const line of [this.left, this.right]) {
      if (!line.target || !line.faceClearance) continue
      this.face.copy(line.target.normal).setY(0).normalize()
      shoulderOrigin(this.shoulder, this.proposed, pose.heading, line.side)
      const distance = this.offset.copy(this.shoulder).sub(line.target.point).dot(this.face)
      if (distance < line.faceClearance) this.proposed.addScaledVector(this.face, line.faceClearance - distance)
    }
    this.proposed.y = Math.min(this.proposed.y, upper)
    this.tension = Math.min(force, this.unconstrained.distanceTo(this.proposed) * HANG_TUNING.mass / (dt * dt))
    this.pullAssistance = reelTravel > 0 ? MathUtils.clamp(
      HANG_TUNING.mass * ((this.proposed.y - this.unconstrained.y) / (dt * dt) + GRAVITY),
      0, force,
    ) : 0
    return limitMagnitude(this.desired.copy(this.proposed).sub(pose.position), HANG_TUNING.speedLimit * dt)
  }

  // Keep only motion Rapier allowed, so a blocked correction cannot accumulate hidden velocity.
  accept(movement: Vector3Like) {
    this.velocity.copy(movement).multiplyScalar(1 / STEP_SECONDS)
  }

  clear() {
    this.left.target = null
    this.right.target = null
    this.count = 0
    this.pulling = '—'
    this.tension = 0
    this.pullAssistance = 0
    this.reelSpeed = 0
    this.velocity.set(0, 0, 0)
    this.ledge.clear()
  }

  private setLine(line: Line, target: SurfaceTarget | null, pose: InteractionPose) {
    if (line.target === target) return
    line.target = target
    if (!target) return
    shoulderOrigin(this.shoulder, pose.position, pose.heading, line.side)
    this.face.copy(target.normal).setY(0).normalize()
    line.faceClearance = Math.abs(target.normal.y) < 0.6
      ? MathUtils.clamp(this.offset.copy(this.shoulder).sub(target.point).dot(this.face), 0, HANG_TUNING.faceClearance)
      : 0
    const drop = Math.max(HANG_TUNING.minShoulderDrop, target.point.y - target.surface.maxFeetY)
    // Convert the world-space feet ceiling into a minimum feasible line length at the shoulder.
    line.minimum = MathUtils.clamp(drop - SHOULDER_HEIGHT, HANG_TUNING.minimumLength, HANG_TUNING.maximumLength)
    line.length = MathUtils.clamp(this.shoulder.distanceTo(target.point), line.minimum, HANG_TUNING.maximumLength)
  }
}
