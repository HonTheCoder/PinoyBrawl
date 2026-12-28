import RAPIER from '@dimforge/rapier3d-compat'
import { MathUtils, Vector3 } from 'three'
import type { PerspectiveCamera } from 'three'
import { CAMERA_GROUPS, CAMERA_RADIUS } from '../physics/playgroundPhysics.ts'

const ORBIT_DISTANCE = 5.2
const PIVOT_HEIGHT = 1.38
const OVERHEAD_BOOM = 1.85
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
    return hit ? Math.max(0.015, hit.time_of_impact) : ORBIT_DISTANCE
  }

  update(camera: PerspectiveCamera, world: RAPIER.World, feet: Vector3, dt: number) {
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
    const yawError = Math.atan2(Math.sin(this.yaw - this.viewYaw), Math.cos(this.yaw - this.viewYaw))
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
    camera.position.copy(this.pivot).addScaledVector(this.direction, distance)
    if (!first) {
      // Test travel between poses too. A thin post can separate two clear rays.
      this.motion.subVectors(camera.position, this.lastPosition)
      const span = this.motion.length()
      if (span > CAMERA_RADIUS && this.lastPivot.distanceToSquared(this.pivot) < CAMERA_RADIUS ** 2) {
        const hit = world.castShape(this.lastPosition, SHAPE_ROTATION, this.motion.divideScalar(span),
          this.probe, 0, span, false, undefined, CAMERA_GROUPS)
        if (hit) {
          this.trial.copy(this.lastPosition).addScaledVector(this.motion, Math.max(0, hit.time_of_impact - 0.02)).sub(this.pivot)
          const length = this.trial.length()
          const yaw = Math.atan2(-this.trial.x, -this.trial.z)
          const angle = Math.atan2(this.trial.y, Math.hypot(this.trial.x, this.trial.z))
          // Retract along the clear ray to avoid retrying the same blocked chord.
          distance = Math.min(length, Math.max(0.015, retract), this.clear(world, yaw, angle, this.direction))
          this.viewYaw = yaw
          this.viewPitch = angle
          camera.position.copy(this.pivot).addScaledVector(this.direction, distance)
        }
      }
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
    camera.lookAt(this.pivot)
  }
}
