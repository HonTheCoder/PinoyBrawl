import RAPIER from '@dimforge/rapier3d-compat'
import { MathUtils, Vector3 } from 'three'
import type { PerspectiveCamera, Vector3Like } from 'three'
import { CAMERA_GROUPS, CAMERA_RADIUS } from '../physics/playgroundPhysics.ts'

const ORBIT_DISTANCE = 5.2
const PIVOT_HEIGHT = 1.38
const PLAYER_CLEARANCE = 0.38
const SHOULDER_RADIUS = 0.40
const LENS_SPEED = 34
const HEAD_CLEARANCE = 0.63
export const MOUSE_YAW_LEAD = 0.42
const MOUSE_PITCH_LEAD = 0.62
const VIEW_TILT = 0.23
const VIEW_TILT_SCALE = 0.26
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
  private appliedPitch = 0.32
  private initialized = false
  private mouseFrame = false
  private pendingX = 0
  private pendingY = 0
  private frameShift = 0
  private baseFov?: number
  private readonly trial = new Vector3()
  private readonly lastPivot = new Vector3()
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
    this.mouseFrame = false
    this.pendingX = this.pendingY = 0
    this.distance = ORBIT_DISTANCE
    this.viewYaw = yaw
    this.appliedPitch = this.pitch
    this.initialized = false
  }

  look(deltaX: number, deltaY: number) {
    if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY)) return
    this.yaw -= deltaX * SENSITIVITY
    this.pitch = MathUtils.clamp(this.pitch + deltaY * SENSITIVITY, -CAMERA_PITCH_LIMIT, CAMERA_PITCH_LIMIT)
  }

  // Device events can arrive in a burst between two render frames. Keep a
  // short lead in the mouse direction and drop excess rather than wrapping
  // it around the character or playing it back after the mouse stops.
  lookPointer(deltaX: number, deltaY: number) {
    if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY)) return
    this.mouseFrame = true
    // Sum signed movement before limiting. A fast out-and-back stroke
    // within one frame must cancel, even if the first event hit the cap.
    this.pendingX += deltaX * SENSITIVITY
    this.pendingY += deltaY * SENSITIVITY
    this.yaw = this.viewYaw - MathUtils.clamp(this.pendingX, -MOUSE_YAW_LEAD, MOUSE_YAW_LEAD)
    const tilt = MathUtils.clamp(this.pendingY, -MOUSE_PITCH_LEAD, MOUSE_PITCH_LEAD)
    this.pitch = MathUtils.clamp(this.appliedPitch + tilt, -CAMERA_PITCH_LIMIT, CAMERA_PITCH_LIMIT)
  }

  get controlYaw() { return this.initialized ? this.viewYaw : this.yaw }

  settleLook() {
    this.mouseFrame = false
    this.pendingX = this.pendingY = 0
    this.yaw = this.viewYaw
    this.pitch = this.appliedPitch
  }

  get aimPitch() { return -this.pitch }

  get aimDegrees() {
    return MathUtils.radToDeg(-this.pitch)
  }

  aimDirection(target: Vector3, applied = false) {
    const yaw = applied ? this.controlYaw : this.yaw
    const pitch = applied && this.initialized ? this.appliedPitch : this.pitch
    const horizontal = Math.cos(pitch)
    return target.set(Math.sin(yaw) * horizontal, -Math.sin(pitch), Math.cos(yaw) * horizontal)
  }

  private outsidePlayer(position: Vector3, feet: Vector3, head?: Vector3Like) {
    if (head && Math.hypot(position.x - head.x, position.y - head.y, position.z - head.z) < HEAD_CLEARANCE) return false
    const height = position.y - feet.y
    return height < -0.25 || height > 1.98
      || Math.hypot(position.x - feet.x, position.z - feet.z) >= PLAYER_CLEARANCE
  }

  // A clear boom ray does not guarantee a clear chord from the old lens.
  // When the chord is blocked, come inward before orbiting around the corner.
  private followLens(camera: PerspectiveCamera, world: RAPIER.World, feet: Vector3, maxStep: number, yaw: number, head?: Vector3Like) {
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
      if (!this.lensClear(world, this.sweepPoint, feet, head)) return false
      goal.copy(this.sweepPoint)
      return true
    }

    if (tryStep(goal, true)) return
    // Near a post, take a short arc before retreating along the old boom.
    if (goal.y < this.pivot.y && Math.hypot(previous.x - this.pivot.x, previous.z - this.pivot.z) < 1.7) {
      const angle = Math.atan2(this.pivot.x - previous.x, this.pivot.z - previous.z)
      const side = MathUtils.clamp(Math.atan2(Math.sin(yaw - angle), Math.cos(yaw - angle)), -0.3, 0.3)
      for (const amount of [1, 0.5, 0]) {
        const bearing = angle + side * amount
        this.trial.set(this.pivot.x - Math.sin(bearing) * SHOULDER_RADIUS,
          this.pivot.y + this.shoulderHeight(head), this.pivot.z - Math.cos(bearing) * SHOULDER_RADIUS)
        if (tryStep(this.trial, true)) return
      }
    }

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

    // A straight chord to the opposite shoulder intersects the head.
    // Walk the lens around the outside of the head instead of freezing
    // at the inner radius with the view pointing away from the player.
    const bearing = Math.atan2(this.pivot.x - previous.x, this.pivot.z - previous.z)
    const delta = MathUtils.euclideanModulo(yaw - bearing + Math.PI, Math.PI * 2) - Math.PI
    const arc = MathUtils.clamp(delta, -maxStep, maxStep)
    const shoulder = this.shoulderHeight(head)
    for (const [radius, height] of [
      [0.68, 0], [0.68, 0.75], [SHOULDER_RADIUS, shoulder], [SHOULDER_RADIUS, 0.52],
    ]) {
      this.trial.set(this.pivot.x - Math.sin(bearing + arc) * radius,
        this.pivot.y + height, this.pivot.z - Math.cos(bearing + arc) * radius)
      if (tryStep(this.trial, true)) return
    }

    if (tryStep(goal)) return
    this.trial.set(previous.x, this.pivot.y + shoulder, previous.z)
    if (tryStep(this.trial, true)) return
    // If walking past a corner cut off the old lens entirely, recover on
    // the current clear boom instead of leaving the camera behind the wall.
    if (this.lensClear(world, previous, feet, head)) goal.copy(previous)
  }

  private levelShoulder(head?: Vector3Like) {
    return head ? Math.min(0, head.y - this.pivot.y - 0.36) : 0
  }

  private shoulderHeight(head?: Vector3Like) {
    // Keep the chosen shoulder above or below the head through a tight turn.
    // Flipping sides halfway would send the swept lens through the skull.
    if (!head) return 0
    const near = this.initialized && this.lastPosition.distanceToSquared(this.lastPivot) < 1
    const high = near ? this.lastPosition.y > head.y : this.appliedPitch > 0.26
    return head.y - this.pivot.y + (high ? 0.61 : -0.60)
  }

  private lensClear(world: RAPIER.World, position: Vector3, feet: Vector3, head?: Vector3Like) {
    if (!this.outsidePlayer(position, feet, head) || world.intersectionWithShape(position, SHAPE_ROTATION,
      this.probe, undefined, CAMERA_GROUPS)) return false
    const direction = this.sight.subVectors(position, this.pivot)
    const distance = direction.length()
    if (distance <= 0.015) return true
    return !world.castShape(this.pivot, SHAPE_ROTATION, direction.divideScalar(distance), this.probe,
      0, distance - 0.015, false, undefined, CAMERA_GROUPS)
  }

  update(camera: PerspectiveCamera, world: RAPIER.World, feet: Vector3, dt: number, head?: Vector3Like) {
    dt = MathUtils.clamp(dt, 0, 1 / 30)
    const first = !this.initialized
    if (first) {
      this.viewYaw = this.yaw
      this.appliedPitch = this.pitch
    }
    const yawError = Math.atan2(Math.sin(this.yaw - this.viewYaw), Math.cos(this.yaw - this.viewYaw))
    const pitchError = this.pitch - this.appliedPitch
    const turn = Math.min(this.mouseFrame ? 1 : 1 - Math.exp(-BOOM.response * dt),
      BOOM.turnRate * dt / Math.max(1e-6, Math.hypot(yawError, pitchError)))
    this.viewYaw += yawError * turn
    this.appliedPitch += pitchError * turn
    // Consume a pointer burst once. No extra rotation after the last
    // event, even when rendering slows down under the stall roof.
    if (this.mouseFrame) this.settleLook()

    // One orbit drives both the lens and the view. The hands keep full
    // vertical reach while the view stays in a shallow third-person arc.
    // A turn at 30 fps can cross both sides of a thin rail in one sweep.
    // Resolve the intervening pose, consuming the mouse event only once.
    const steps = Math.hypot(yawError, pitchError) * turn > BOOM.turnRate / 60 + 1e-6 ? 2 : 1
    for (let i = steps - 1; i >= 0; i--) {
      this.placeLens(camera, world, feet, dt / steps, this.viewYaw - yawError * turn * i / steps,
        this.appliedPitch - pitchError * turn * i / steps, head)
    }
  }

  private placeLens(camera: PerspectiveCamera, world: RAPIER.World, feet: Vector3, dt: number,
    yaw: number, tilt: number, head?: Vector3Like) {
    const first = !this.initialized
    const pitch = VIEW_TILT + VIEW_TILT_SCALE * tilt
    this.followY = MathUtils.damp(this.followY ?? feet.y, feet.y, 14, dt)
    const targetY = MathUtils.clamp(this.followY, feet.y - 0.32, feet.y + 0.25) + PIVOT_HEIGHT
    this.pivot.set(feet.x, feet.y + 0.78, feet.z)
    const overhead = world.castShape(this.pivot, SHAPE_ROTATION, this.up, this.probe,
      0.045, Math.max(0, targetY - this.pivot.y) + 1.7, false, RAPIER.QueryFilterFlags.ONLY_FIXED, CAMERA_GROUPS)
    const ceiling = overhead ? this.pivot.y + overhead.time_of_impact - 0.04 : Infinity
    this.pivot.y = Math.min(targetY, ceiling)
    // Flatten the boom under a ceiling. The lens keeps the same look axis.
    const boomPitch = Math.min(pitch, Math.asin(MathUtils.clamp((ceiling - this.pivot.y) / 1.8, 0, 1)))
    const horizontal = Math.cos(boomPitch)
    this.direction.set(-Math.sin(yaw) * horizontal, Math.sin(boomPitch), -Math.cos(yaw) * horizontal)
    const wall = world.castShape(this.pivot, SHAPE_ROTATION, this.direction, this.probe,
      0.05, ORBIT_DISTANCE, false, undefined, CAMERA_GROUPS)
    const clear = wall ? Math.max(0, wall.time_of_impact) : ORBIT_DISTANCE
    const distance = first || clear < this.distance ? clear
      : Math.min(this.distance + BOOM.extendSpeed * dt, MathUtils.damp(this.distance, clear, BOOM.recovery, dt))
    camera.position.copy(this.pivot).addScaledVector(this.direction, distance)
    if (clear < 1 || !this.outsidePlayer(camera.position, feet, head)) {
      // Find a shoulder position on the requested axis first. Low rails
      // can be cleared above, and a tight wall may allow a lower lens.
      const shoulder = this.shoulderHeight(head)
      const reach = MathUtils.lerp(1.7, 0.8, MathUtils.smoothstep(pitch, 0.14, 0.42))
      for (const [radius, height] of [
        [reach, 0.5], [reach, 0.66], [reach, 0.74],
        [0.53, this.levelShoulder(head)], [0.62, shoulder], [SHOULDER_RADIUS, shoulder],
      ]) {
        if (radius === SHOULDER_RADIUS && this.outsidePlayer(camera.position, feet, head)) break
        this.trial.set(this.pivot.x - Math.sin(yaw) * radius, this.pivot.y + height,
          this.pivot.z - Math.cos(yaw) * radius)
        if (this.lensClear(world, this.trial, feet, head)) {
          camera.position.copy(this.trial)
          break
        }
      }
    }
    if (!this.outsidePlayer(camera.position, feet, head)) {
      // Search outward from the requested bearing. Starting at the old
      // position can trap the lens on the wrong side of the player.
      for (const offset of [
        0.18, -0.18, 0.34, -0.34, 0.56, -0.56, 0.78, -0.78, 1, -1, 1.3, -1.3, Math.PI / 2, -Math.PI / 2, Math.PI,
      ]) {
        const bearing = yaw + offset
        this.trial.set(this.pivot.x - Math.sin(bearing) * SHOULDER_RADIUS,
          this.pivot.y + this.shoulderHeight(head), this.pivot.z - Math.cos(bearing) * SHOULDER_RADIUS)
        if (this.lensClear(world, this.trial, feet, head)) {
          camera.position.copy(this.trial)
          break
        }
      }
    }
    if (!first) {
      this.followLens(camera, world, feet,
        LENS_SPEED * dt + this.pivot.distanceTo(this.lastPivot), yaw, head)
    }
    // In a tight passage leave room for the head and feet. Never change
    // input pitch or yaw, or the field of view of the title shot.
    this.baseFov ??= camera.fov
    const framingDistance = Math.min(distance, camera.position.distanceTo(this.pivot))
    const framing = 1 - MathUtils.smoothstep(framingDistance, 1.4, 2.35)
    const fov = MathUtils.damp(camera.fov, this.baseFov + 15 * framing, 8, dt)
    if (Math.abs(fov - camera.fov) > 0.001) {
      camera.fov = fov
      camera.updateProjectionMatrix()
    }
    this.distance = Math.min(distance, camera.position.distanceTo(this.pivot))
    this.lastPosition.copy(camera.position)
    this.lastPivot.copy(this.pivot)
    this.initialized = true
    camera.rotation.set(-pitch, yaw + Math.PI, 0, 'YXZ')
    // A shoulder boom cannot always fit both the head and the waist.
    // Shift the framing vertically only when the upper body would pass
    // the edge. Input, movement and camera rotation remain independent.
    const setback = (feet.x - camera.position.x) * Math.sin(yaw) + (feet.z - camera.position.z) * Math.cos(yaw)
    const rise = feet.y + 1.28 - camera.position.y
    const depth = setback * Math.cos(pitch) - rise * Math.sin(pitch)
    const vertical = rise * Math.cos(pitch) + setback * Math.sin(pitch)
    const offset = vertical / (Math.max(depth, 0.1) * Math.tan(camera.fov * Math.PI / 360))
    const desired = MathUtils.clamp(offset - MathUtils.clamp(offset, -0.20, 0.20), -1.9, 1.9)
    const previous = this.frameShift
    // A hit retracts the lens immediately. Correct only the part needed
    // to keep the focus inside the frame, then ease the rest back.
    const eased = first ? desired : MathUtils.clamp(MathUtils.damp(previous, desired, 24, dt),
      previous - 10 * dt, previous + 10 * dt)
    const shift = MathUtils.clamp(MathUtils.clamp(eased, offset - 0.69, offset + 0.69), -2.2, 2.2)
    this.frameShift = shift
    if (camera.projectionMatrix.elements[9] !== shift) {
      camera.projectionMatrix.elements[9] = shift
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    }
  }
}
