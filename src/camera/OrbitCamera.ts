import RAPIER from '@dimforge/rapier3d-compat'
import { MathUtils, Vector3 } from 'three'
import type { PerspectiveCamera } from 'three'
import { CAMERA_GROUPS, CAMERA_RADIUS } from '../physics/playgroundPhysics.ts'

const ORBIT_DISTANCE = 5.2
const PIVOT_HEIGHT = 1.38
const OVERHEAD_BOOM = 1.85
const PLAYER_CLEARANCE = 0.48
// Keep raw input immediate. Only the rendered boom has inertia.
export const BOOM = { turnRate: 6, retractSpeed: 13, extendSpeed: 4, response: 24, recovery: 5 } as const
const SENSITIVITY = 0.0025
export const CAMERA_PITCH_LIMIT = MathUtils.degToRad(87)
const SHAPE_ROTATION = { x: 0, y: 0, z: 0, w: 1 }

export class OrbitCamera {
  yaw = 0
  private pitch = 0.32
  private followY: number | undefined
  private distance = ORBIT_DISTANCE
  private viewYaw = 0
  private viewPitch = 0
  private initialized = false
  private baseFov?: number
  private readonly trial = new Vector3()
  private readonly lastPivot = new Vector3()
  private readonly motion = new Vector3()
  private readonly sweepDirection = new Vector3()
  private readonly sweepPoint = new Vector3()
  private readonly sight = new Vector3()
  private readonly boomOffset = new Vector3()
  private readonly lastPosition = new Vector3()
  get boomDistance() { return this.distance }
  private readonly pivot = new Vector3()
  private readonly direction = new Vector3()
  private readonly probe = new RAPIER.Ball(CAMERA_RADIUS)
  private readonly up = new Vector3(0, 1, 0)

  reset(yaw: number) {
    this.yaw = yaw
    this.pitch = 0.32
    this.followY = undefined
    this.distance = ORBIT_DISTANCE
    this.initialized = false
  }

  look(deltaX: number, deltaY: number) {
    this.yaw -= deltaX * SENSITIVITY
    this.pitch = MathUtils.clamp(this.pitch + deltaY * SENSITIVITY, -CAMERA_PITCH_LIMIT, CAMERA_PITCH_LIMIT)
  }

  get aimPitch() { return -this.pitch }

  get aimDegrees() {
    return MathUtils.radToDeg(-this.pitch)
  }

  aimDirection(target: Vector3) {
    const horizontal = Math.cos(this.pitch)
    return target.set(Math.sin(this.yaw) * horizontal, -Math.sin(this.pitch), Math.cos(this.yaw) * horizontal)
  }

  private clear(world: RAPIER.World, yaw: number, pitch: number, dir: Vector3) {
    const horizontal = Math.cos(pitch)
    dir.set(-Math.sin(yaw) * horizontal, Math.sin(pitch), -Math.cos(yaw) * horizontal)
    const hit = world.castShape(this.pivot, SHAPE_ROTATION, dir, this.probe,
      0.05, ORBIT_DISTANCE, false, undefined, CAMERA_GROUPS)
    return hit ? Math.max(0, hit.time_of_impact) : ORBIT_DISTANCE
  }

  private outsidePlayer(position: Vector3, feet: Vector3) {
    const height = position.y - feet.y
    return height < -0.25 || height > 1.98
      || Math.hypot(position.x - feet.x, position.z - feet.z) >= PLAYER_CLEARANCE
  }


  // A clear boom ray does not guarantee a clear chord from the old lens.
  // When the chord is blocked, come inward before orbiting around the corner.
  private followLens(camera: PerspectiveCamera, world: RAPIER.World, feet: Vector3, maxStep: number) {
    const previous = this.lastPosition
    const goal = camera.position
    if (goal.distanceToSquared(previous) < 1e-6) return

    const tryStep = (target: Vector3, complete = false) => {
      const direction = this.sweepDirection.subVectors(target, previous)
      const length = direction.length()
      if (length < 0.001) return false
      direction.divideScalar(length)
      const limit = Math.min(length, maxStep)
      const hit = world.castShape(previous, SHAPE_ROTATION, direction, this.probe,
        0, limit, false, undefined, CAMERA_GROUPS)
      if (complete && hit) return false
      const travel = hit ? Math.max(0, hit.time_of_impact - 0.006) : limit
      if (travel < 0.001) return false
      this.sweepPoint.copy(previous).addScaledVector(direction, travel)
      if (!this.lensClear(world, this.sweepPoint, feet)) return false
      goal.copy(this.sweepPoint)
      return true
    }

    if (tryStep(goal, true)) return

    // Try the intended boom at shorter lengths. This clears a post while
    // giving the controller a way back onto the desired orbit.
    const span = this.boomOffset.subVectors(goal, this.pivot).length()
    for (const fraction of [0.72, 0.45, 0.25]) {
      if (span * fraction < PLAYER_CLEARANCE) continue
      this.trial.copy(this.pivot).addScaledVector(this.boomOffset, fraction)
      if (tryStep(this.trial, true)) return
    }

    // Back along the previous line of sight so the next frame has a
    // different approach. A linear sweep toward the goal alone can stall
    // forever against the same collider.
    const radius = Math.hypot(previous.x - this.pivot.x, previous.z - this.pivot.z)
    const inset = radius > 0.58 ? Math.min(0.3, 1 - 0.55 / radius) : 0
    if (inset > 0) {
      this.trial.copy(previous).lerp(this.pivot, inset)
      if (tryStep(this.trial, true)) return
    }

    if (tryStep(goal)) return
    // If walking past a corner cut off the old lens entirely, recover on
    // the current clear boom instead of leaving the camera behind the wall.
    if (this.lensClear(world, previous, feet)) goal.copy(previous)
  }

  private lensClear(world: RAPIER.World, position: Vector3, feet: Vector3) {
    if (!this.outsidePlayer(position, feet) || world.intersectionWithShape(position, SHAPE_ROTATION,
      this.probe, undefined, CAMERA_GROUPS)) return false
    const direction = this.sight.subVectors(position, this.pivot)
    const distance = direction.length()
    if (distance <= 0.015) return true
    return !world.castShape(this.pivot, SHAPE_ROTATION, direction.divideScalar(distance), this.probe,
      0, distance - 0.015, false, undefined, CAMERA_GROUPS)
  }

  update(camera: PerspectiveCamera, world: RAPIER.World, feet: Vector3, dt: number) {
    // A stalled render frame must not consume an entire mouse flick.
    dt = MathUtils.clamp(dt, 0, 1 / 30)
    const first = !this.initialized
    this.followY = MathUtils.damp(this.followY ?? feet.y, feet.y, 12, dt)
    // Return the focus towards the middle of the body as the lens comes in.
    const close = 1 - MathUtils.smoothstep(this.distance, 1.4, 3.6)
    const pivotY = MathUtils.clamp(this.followY, feet.y - 0.45, feet.y + 0.35) + PIVOT_HEIGHT - 0.27 * close
    this.pivot.set(feet.x, feet.y + 0.78, feet.z)
    const overhead = world.castShape(this.pivot, SHAPE_ROTATION, this.up, this.probe,
      0.06, pivotY - this.pivot.y + OVERHEAD_BOOM, false, RAPIER.QueryFilterFlags.ONLY_FIXED, CAMERA_GROUPS)
    const ceiling = overhead ? this.pivot.y + overhead.time_of_impact : Infinity
    const targetY = Math.min(pivotY, Math.max(this.pivot.y, ceiling - 0.16))
    this.pivot.y = first ? targetY : Math.min(ceiling - 0.04, MathUtils.damp(this.lastPivot.y, targetY, 24, dt))
    const pitch = Math.min(this.pitch, Math.asin(MathUtils.clamp((ceiling - this.pivot.y) / OVERHEAD_BOOM, 0, 1)))
    if (first) {
      this.viewYaw = this.yaw
      this.viewPitch = pitch
    }
    const yawError = this.yaw - this.viewYaw
    const pitchError = pitch - this.viewPitch
    const fraction = Math.min(1 - Math.exp(-BOOM.response * dt),
      BOOM.turnRate * dt / Math.max(1e-6, Math.hypot(yawError, pitchError)))
    const dy = yawError * fraction, dp = pitchError * fraction
    const desired = this.clear(world, this.viewYaw + dy, this.viewPitch + dp, this.direction)
    const retract = this.distance - BOOM.retractSpeed * dt
    let distance = first || desired <= this.distance ? desired
      : Math.min(this.distance + BOOM.extendSpeed * dt, MathUtils.damp(this.distance, desired, BOOM.recovery, dt))
    let step = 1
    // A tangent ray can change from 5 m to 1 m in one pixel. Bring the
    // lens in along a clear part of the arc before crossing that corner.
    if (!first && desired < retract) {
      let lo = 0, hi = 1
      for (let i = 0; i < 4; i++) {
        const mid = (lo + hi) / 2
        if (this.clear(world, this.viewYaw + dy * mid, this.viewPitch + dp * mid, this.trial) >= retract) lo = mid
        else hi = mid
      }
      step = lo
      distance = Math.min(retract, this.clear(world, this.viewYaw + dy * step, this.viewPitch + dp * step, this.direction))
    }
    this.viewYaw += dy * step
    this.viewPitch += dp * step
    // In a tight orbit, follow the outside of the avatar along the wall.
    // Start at the previous azimuth so a pole crossing cannot swap shoulders.
    camera.position.copy(this.pivot).addScaledVector(this.direction, distance)
    const horizontal = distance * Math.cos(this.viewPitch)
    if (distance < 2.6 || !this.outsidePlayer(camera.position, feet)) {
      const radius = Math.max(PLAYER_CLEARANCE, MathUtils.lerp(0.68, horizontal,
        MathUtils.smoothstep(distance, 1.8, 2.6)))
      const previous = this.motion.subVectors(this.lastPosition, this.lastPivot)
      const start = first ? this.viewYaw : Math.atan2(-previous.x, -previous.z)
      const delta = Math.atan2(Math.sin(this.viewYaw - start), Math.cos(this.viewYaw - start))
      const limit = first ? Math.PI : 12 * dt
      const turn = MathUtils.clamp(delta, -limit, limit)
      if (horizontal < radius || Math.abs(delta) > limit || !this.outsidePlayer(camera.position, feet)) {
        const y = Math.min(this.direction.y * distance, ceiling - this.pivot.y - 0.06)
        const offsets = first ? [0, 1.56, -1.56, Math.PI] : [turn, turn / 2, 0, limit, -limit, -limit * 1.5, limit * 1.5]
        const reach = Math.max(radius, Math.min(0.68, horizontal))
        const clearOffset = (bearing: number, height: number) => {
          this.motion.set(-Math.sin(bearing) * reach, height, -Math.cos(bearing) * reach)
          const span = this.motion.length()
          if (world.castShape(this.pivot, SHAPE_ROTATION, this.motion.normalize(), this.probe,
            0.001, span, true, undefined, CAMERA_GROUPS)) return false
          camera.position.copy(this.pivot).addScaledVector(this.motion, span)
          return true
        }
        if (!offsets.some(shift => clearOffset(start + shift, y)) && !this.outsidePlayer(camera.position, feet)) {
          // At an overhang the nominal height can be blocked on both sides.
          // Try the previous side at pivot height before changing azimuth.
          for (const shift of [0, 0.4, -0.4, 0.8, -0.8, 1.56, -1.56, Math.PI]) {
            if (clearOffset(start + shift, 0)) break
          }
        }
      }
    }
    if (!first) {
      this.followLens(camera, world, feet,
        (BOOM.turnRate * distance + BOOM.retractSpeed) * dt + this.pivot.distanceTo(this.lastPivot))
    }
    // In a tight passage leave room for the head and feet. Never change
    // input pitch or yaw, or the field of view of the title shot.
    this.baseFov ??= camera.fov
    const framing = 1 - MathUtils.smoothstep(distance, 1.4, 2.35)
    const fov = MathUtils.damp(camera.fov, this.baseFov + 15 * framing, 8, dt)
    if (Math.abs(fov - camera.fov) > 0.001) {
      camera.fov = fov
      camera.updateProjectionMatrix()
    }
    this.distance = distance
    this.lastPosition.copy(camera.position)
    this.lastPivot.copy(this.pivot)
    this.initialized = true
    camera.rotation.set(-this.viewPitch, this.viewYaw + Math.PI, 0, 'YXZ')
  }
}
