import { MathUtils, Vector3 } from 'three'

// Shoulder-local coordinates keep a walking player's translation out of the
// acceleration budget. Contact points themselves always belong to physics.
export const REACH_MOTION = {
  speed: 3.6, acceleration: 52, response: 20, swivel: 7.5,
  minimumFlex: 0.12, maximumFlex: 2.43, blendSeconds: 0.16,
} as const

export class ArmReach {
  readonly point = new Vector3()
  readonly velocity = new Vector3()
  readonly elbow = new Vector3()
  private readonly goal = new Vector3()
  private readonly delta = new Vector3()
  private readonly axis = new Vector3()
  private readonly bend = new Vector3()
  private readonly pole = new Vector3()
  private readonly cross = new Vector3()
  readonly max: number
  private readonly min: number
  private readonly upper: number
  private readonly distal: number
  private readonly side: number
  private following = false
  get trackingContact() { return this.following }
  amount = 0
  reason = ''
  gap = 0

  constructor(upper: number, distal: number, side: number) {
    this.upper = upper
    this.distal = distal
    this.side = side
    const span = (angle: number) => Math.sqrt(upper ** 2 + distal ** 2 + 2 * upper * distal * Math.cos(angle))
    this.max = span(REACH_MOTION.minimumFlex)
    this.min = span(REACH_MOTION.maximumFlex)
  }

  reset() {
    this.following = false
    this.velocity.setScalar(0)
    this.amount = this.gap = 0
    this.reason = ''
  }

  private constrain(p: Vector3, weapon = false) {
    // A palm can come inward in front of the chest, never behind or across it.
    if (p.lengthSq() < 1e-7) p.set(0, -1, 0)
    p.clampLength(this.min, this.max)
    p.z = Math.max(weapon && this.side * p.x > -.06 ? -.16 : -.045, p.z)
    const inward = 0.045 + (weapon ? .43 : .155) * MathUtils.smoothstep(p.z, 0.03, weapon ? .18 : .25)
    p.x = this.side * Math.max(-inward, this.side * p.x)
    if (p.lengthSq() < this.min ** 2) {
      const outward = Math.sqrt(Math.max(0, this.min ** 2 - p.y ** 2 - p.z ** 2))
      if (p.x * this.side < 0) p.z = Math.sqrt(Math.max(0, this.min ** 2 - p.y ** 2 - p.x ** 2))
      else p.x = this.side * outward
    }
  }

  update(dt: number, target: Vector3 | null, rest: Vector3, locked: boolean, weapon = false) {
    const tuning = REACH_MOTION
    if (!this.amount) {
      this.point.copy(rest)
      this.constrain(this.point)
      this.bend.set(this.side, -0.6, -0.3).normalize()
    }
    this.goal.copy(target ?? rest)
    const distance = this.goal.length()
    this.constrain(this.goal, weapon)
    this.gap = target ? this.goal.distanceTo(target) : 0
    this.reason = this.gap < 0.003 ? '' : distance > this.max ? 'Reach limit'
      : distance < this.min ? 'Elbow limit' : 'Shoulder limit'
    // Substep large render intervals. The response is critically damped when
    // unsaturated, with independent acceleration and speed bounds per arm.
    for (let remaining = Math.min(dt, 0.12); remaining > 1e-8;) {
      const step = Math.min(remaining, 1 / 120)
      remaining -= step
      this.amount = MathUtils.clamp(this.amount + (target ? step : -step) / tuning.blendSeconds, 0, 1)
      // A new lock can be far away even at full IK weight (e.g. a prop
      // crossing an empty reach). Finish accelerating into it before tracking.
      const gap = this.point.distanceTo(this.goal)
      if (weapon && locked && this.amount === 1) {
        // The weapon is already interpolated. Follow its handle through
        // the fast part of a swing without adding another spring delay.
        this.following = true
        this.point.lerp(this.goal, Math.min(1, 16 * step / Math.max(.001, gap)))
        this.velocity.setScalar(0)
        continue
      }
      this.following = locked && this.amount === 1 && gap <= tuning.speed * (this.following ? dt * 2 : dt)
      if (this.following) {
        // The latched contact already has physics interpolation. Catch up
        // at a bounded rate, then follow it without adding gait-dependent lag.
        this.delta.subVectors(this.goal, this.point).clampLength(0, step * tuning.speed)
        this.point.add(this.delta)
        this.velocity.copy(this.delta).divideScalar(step)
        continue
      }
      this.delta.subVectors(this.goal, this.point).multiplyScalar(tuning.response ** 2)
        .addScaledVector(this.velocity, -2 * tuning.response).clampLength(0, tuning.acceleration)
      this.velocity.addScaledVector(this.delta, step).clampLength(0, tuning.speed)
      this.point.addScaledVector(this.velocity, step)
      this.constrain(this.point)
    }
    if (!this.amount) return this.reset()

    const d = this.point.length()
    this.axis.copy(this.point).divideScalar(d)
    // Transport the old elbow plane through vertical aim before steering it
    // towards a preferred outward pole. Never pick a fresh side at a pole.
    this.bend.addScaledVector(this.axis, -this.bend.dot(this.axis))
    this.pole.set(this.side, -0.65, -0.32)
    this.pole.addScaledVector(this.axis, -this.pole.dot(this.axis))
    if (this.bend.lengthSq() < 1e-5) this.bend.copy(this.pole)
    this.bend.normalize()
    if (this.pole.lengthSq() > 0.01) {
      this.pole.normalize()
      const angle = Math.atan2(this.cross.crossVectors(this.bend, this.pole).dot(this.axis), this.bend.dot(this.pole))
      const turn = tuning.swivel * Math.min(dt, 0.12)
      this.bend.applyAxisAngle(this.axis, MathUtils.clamp(angle, -turn, turn))
    }
    const along = (d * d + this.upper ** 2 - this.distal ** 2) / (2 * d)
    this.elbow.copy(this.axis).multiplyScalar(along)
      .addScaledVector(this.bend, Math.sqrt(Math.max(0, this.upper ** 2 - along ** 2)))
  }
}
