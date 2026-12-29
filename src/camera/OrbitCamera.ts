import RAPIER from '@dimforge/rapier3d-compat'
import { MathUtils, Vector3 } from 'three'
import type { PerspectiveCamera, Vector3Like } from 'three'
import type { GrabbableProp } from '../physics/playgroundPhysics.ts'
import { CAMERA_GROUPS, CAMERA_RADIUS } from '../physics/playgroundPhysics.ts'

const ORBIT_DISTANCE = 4.6
const PIVOT_HEIGHT = 1.38
const CHEST_HEIGHT = 1.2
const STANDING_HEIGHT = 1.8
const FOCUS_HEIGHT = 1.16
const PLAYER_CLEARANCE = 0.38
const SHOULDER_RADIUS = 0.40
const LENS_SPEED = 34
const HEAD_CLEARANCE = 0.63
const CLOSE_RANGE = 2.35
const SIDE_DISTANCE = 1.85
const TIGHT_SIDE_DISTANCE = 1.1
const MAX_VIEW_PITCH = MathUtils.degToRad(38)
const FRAMING_TURN_RATE = 5
const POINTER_RATE = 14
const MAX_AIM_OFFSET = 0.38
const RECOVERY_DELAY = 0.12
const MIN_ORBIT_RANGE = 1.25
const MAX_PULL_IN_SPEED = 7
const MAX_LIFT_RATE = 1.6
const DOWN = new Vector3(0, -1, 0)
const COVER_RANGE = 3.35
const COVER_SLOPE = 0.72
const RAIL_HEIGHT = 1.4
const COVER_DIRECTIONS = Array.from({ length: 8 }, (_, i) =>
  new Vector3(Math.sin(i * Math.PI / 4), 0, Math.cos(i * Math.PI / 4)))
// Bound a single batch of pointer events, including pointer-lock spikes.
export const MOUSE_YAW_LEAD = Math.PI / 2
const MOUSE_PITCH_LEAD = 1.2
const MAX_SWEEP_ANGLE = 0.1
const VIEW_TILT = 0.23
const VIEW_TILT_SCALE = 0.26
// Keep raw input immediate. Only the rendered boom has inertia.
export const BOOM = { turnRate: 6, retractSpeed: 13, extendSpeed: 4, response: 24, recovery: 5 } as const
const SENSITIVITY = 0.0025
export const CAMERA_PITCH_LIMIT = MathUtils.degToRad(87)
const SHAPE_ROTATION = { x: 0, y: 0, z: 0, w: 1 }

export class OrbitCamera {
  yaw = 0
  // The duel starts higher so a second fighter and the contact space
  // between the gloves remain readable. The aim pitch stays independent.
  duel = false
  private pitch = 0.32
  private followY: number | undefined
  private distance = ORBIT_DISTANCE
  private viewYaw = 0
  private appliedPitch = 0.32
  private turnYaw = 0
  private turnPitch = 0
  private initialized = false
  private mouseFrame = false
  private pendingX = 0
  private pendingY = 0
  private frameShift = 0
  private shoulderAngle = 0
  private duelLift = 0
  private overlook = 0
  private airborneLift = 0
  private coverSlope = 0
  private lowCover = false
  private recoveryDelay = 0
  private pointerTurn = 0
  private constrained = false
  private orbitDistance = ORBIT_DISTANCE
  private firstLoad?: RAPIER.RigidBody
  private secondLoad?: RAPIER.RigidBody
  private readonly excludeSecond = (collider: RAPIER.Collider) => collider.parent()?.handle !== this.secondLoad?.handle
  private readonly trial = new Vector3()
  private readonly lastPivot = new Vector3()
  private readonly lastFeet = new Vector3()
  private readonly sweepDirection = new Vector3()
  private readonly sweepPoint = new Vector3()
  private readonly sight = new Vector3()
  private readonly chest = new Vector3()
  private readonly boomOffset = new Vector3()
  private readonly lastPosition = new Vector3()
  private readonly tangent = new Vector3()
  get boomDistance() { return this.distance }
  private readonly pivot = new Vector3()
  private readonly direction = new Vector3()
  private readonly probe = new RAPIER.Ball(CAMERA_RADIUS)
  private readonly sightProbe = new RAPIER.Ball(0.012)
  private readonly upperChest = new Vector3()
  private readonly coverRay = new RAPIER.Ray(new Vector3(), new Vector3())
  private readonly up = new Vector3(0, 1, 0)

  reset(yaw: number) {
    this.yaw = yaw
    this.pitch = 0.32
    this.followY = undefined
    this.mouseFrame = false
    this.pendingX = this.pendingY = 0
    this.distance = this.orbitDistance = ORBIT_DISTANCE
    this.pointerTurn = this.recoveryDelay = 0
    this.constrained = false
    this.viewYaw = yaw
    this.appliedPitch = this.pitch
    this.turnYaw = this.turnPitch = this.frameShift = 0
    this.duelLift = this.shoulderAngle = this.overlook = this.coverSlope = 0
    this.lowCover = false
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

  // A spectator pan has its own angular budget. Pointer motion is never
  // queued during a directed shot or carried into manual control.
  direct(yaw: number, pitch: number, dt: number) {
    this.settleLook()
    const turn = Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw))
    const d = Math.min(dt, 1 / 30)
    this.turnYaw = MathUtils.clamp(turn * (1 - Math.exp(-2.3 * d)), -d, d)
    this.turnPitch = MathUtils.clamp(pitch - this.pitch, -.34 * d, .34 * d)
    this.pointerTurn = 0
    this.yaw = this.viewYaw += this.turnYaw
    this.pitch = this.appliedPitch += this.turnPitch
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
  private followLens(camera: PerspectiveCamera, world: RAPIER.World, feet: Vector3, maxStep: number, yaw: number,
    head: Vector3Like | undefined, dt: number) {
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

    const bearing = Math.atan2(this.pivot.x - previous.x, this.pivot.z - previous.z)
    const radius = Math.hypot(previous.x - this.pivot.x, previous.z - this.pivot.z)
    if (tryStep(goal, true)) return
    // Near a post, take a short arc before retreating along the old boom.
    if (goal.y < this.pivot.y && radius < 1.7) {
      const side = MathUtils.clamp(Math.atan2(Math.sin(yaw - bearing), Math.cos(yaw - bearing)), -0.3, 0.3)
      for (const amount of [1, 0.5, 0]) {
        const angle = bearing + side * amount
        this.trial.set(this.pivot.x - Math.sin(angle) * SHOULDER_RADIUS,
          this.pivot.y + this.shoulderHeight(head), this.pivot.z - Math.cos(angle) * SHOULDER_RADIUS)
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
    const inset = radius > 0.58 ? Math.min(0.3, 1 - 0.55 / radius) : 0
    if (inset > 0) {
      this.trial.copy(previous).lerp(this.pivot, inset)
      if (tryStep(this.trial, true)) return
    }

    // A straight chord to the opposite shoulder intersects the head.
    // Walk the lens around the outside of the head instead of freezing
    // at the inner radius with the view pointing away from the player.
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
    else if (head) this.slideCorner(goal, world, feet, head, dt)
  }

  // At a convex corner the old sightline can become blocked by a few
  // millimetres of player travel. Search the tangent of that same shot
  // before falling back to a different shoulder. Only the lens slides.
  private slideCorner(goal: Vector3, world: RAPIER.World, feet: Vector3, head: Vector3Like, dt: number) {
    const offset = this.boomOffset.subVectors(this.lastPosition, this.lastPivot)
    const radius = offset.length()
    if (radius < 1 || !dt) return false
    const tangent = this.tangent.set(-offset.z, 0, offset.x).normalize()
    const move = this.sweepDirection.subVectors(feet, this.lastFeet)
    const step = move.length() + dt * 7
    if (move.dot(tangent) > 0) tangent.negate()
    const inset = Math.min(dt * MAX_PULL_IN_SPEED, radius * .04)
    const accept = (narrowSight = false) => {
      if (!this.lensClear(world, this.trial, feet, head, narrowSight)) return false
      const ray = this.sweepDirection.subVectors(this.trial, this.lastPosition)
      if (world.castShape(this.lastPosition, SHAPE_ROTATION, ray, this.probe,
        0, 1, false, undefined, CAMERA_GROUPS)) return false
      goal.copy(this.trial)
      this.recoveryDelay = RECOVERY_DELAY
      return true
    }
    for (const amount of [.5, 1, 2, 3]) {
      for (const sign of [1, -1]) {
        this.trial.copy(offset).addScaledVector(tangent, amount * step * sign)
          .setLength(radius - inset).add(this.pivot)
        if (accept()) return true
      }
    }
    // The awnings meet the poles at a right angle. A horizontal slide
    // alone can leave no legal candidate when jumping or carrying here.
    // Try the same-radius arc above and below before a hard retraction.
    if (this.duel) {
      for (const amount of [1, -1, 2, -2]) for (const side of [0, 1, -1]) {
        this.trial.copy(offset).addScaledVector(this.up, amount * step).addScaledVector(tangent, side * step)
          .setLength(radius - inset).add(this.pivot)
        if (accept()) return true
      }
      // When a fighter brushes a post the clearance margin at their
      // chest can disappear in one tick, even with a clear view. Test
      // the two sightlines separately from the swept lens. Keep the
      // lens at full size and retreat gradually while rounding the post.
      const retreat = Math.min(radius * .08, MAX_PULL_IN_SPEED * dt)
      for (const side of [0, 1, -1, 2, -2]) for (const lift of [0, 1, -1]) {
        this.trial.copy(offset).addScaledVector(tangent, side * step).addScaledVector(this.up, lift * step)
          .setLength(radius - retreat).add(this.pivot)
        if (accept(true)) return true
      }
    }
    return false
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

  private lensClear(world: RAPIER.World, position: Vector3, feet: Vector3, head?: Vector3Like, narrowSight = false) {
    if (!this.outsidePlayer(position, feet, head) || world.intersectionWithShape(position, SHAPE_ROTATION,
      this.probe, undefined, CAMERA_GROUPS)) return false
    if (head) {
      // A rail may hide the lower chest for a few frames. Keep the
      // view above its cap if both the upper chest and pivot are clear.
      const anchor = narrowSight ? this.upperChest.copy(this.chest).setY(
        MathUtils.clamp(this.pivot.y - .14, this.chest.y, feet.y + RAIL_HEIGHT + .1)) : this.chest
      const ray = this.sight.subVectors(position, anchor)
      const length = ray.length()
      const clearance = this.lowCover || narrowSight ? this.sightProbe : this.probe
      if (length > 0.01 && world.castShape(anchor, SHAPE_ROTATION, ray.divideScalar(length), clearance,
        0, length - 0.01, false, RAPIER.QueryFilterFlags.ONLY_FIXED, CAMERA_GROUPS)) return false
    }
    const direction = this.sight.subVectors(position, this.pivot)
    const distance = direction.length()
    if (distance <= 0.015) return true
    // Loose props crossing the boom are transient. Keep the full lens
    // volume and both fixed-world sightlines, but do not zoom through
    // the fighter because a thrown chair crossed the middle of a shot.
    return !world.castShape(this.pivot, SHAPE_ROTATION, direction.divideScalar(distance), narrowSight ? this.sightProbe : this.probe,
      0, distance - 0.015, false, this.duel ? RAPIER.QueryFilterFlags.ONLY_FIXED : undefined, CAMERA_GROUPS, undefined, this.firstLoad,
      this.secondLoad ? this.excludeSecond : undefined)
  }

  private sidePoint(angle: number, radius: number) {
    this.trial.set(this.pivot.x - Math.sin(angle) * radius, this.pivot.y,
      this.pivot.z - Math.cos(angle) * radius)
  }

  private setDirection(yaw: number, pitch: number) {
    const horizontal = Math.cos(pitch)
    this.direction.set(-Math.sin(yaw) * horizontal, Math.sin(pitch), -Math.cos(yaw) * horizontal)
  }

  private armLength(world: RAPIER.World, yaw: number, pitch: number) {
    this.setDirection(yaw, pitch)
    const hit = world.castShape(this.pivot, SHAPE_ROTATION, this.direction, this.probe,
      0.05, this.orbitDistance, false, undefined, CAMERA_GROUPS, undefined, this.firstLoad,
      this.secondLoad ? this.excludeSecond : undefined)
    return hit ? Math.max(0, hit.time_of_impact) : this.orbitDistance
  }

  // A level side view preserves the fighter's silhouette when a full-height
  // wall leaves no room behind them. Prefer the existing side through turns.
  private shoulderView(world: RAPIER.World, goal: Vector3, feet: Vector3, head: Vector3Like,
    yaw: number, radius: number, clear: number) {
    const previous = Math.atan2(feet.x - this.lastPosition.x, feet.z - this.lastPosition.z)
    const previousSide = this.initialized ? Math.sin(previous - yaw) : 0
    const sign = previousSide < 0 ? -1 : 1
    // If a second wall is beside the camera, shorten this shoulder
    // before trying the opposite one. This avoids crossing the fighter.
    const toSide = this.armLength(world, yaw + sign * Math.PI / 2, 0)
    radius = Math.min(radius, Math.max(TIGHT_SIDE_DISTANCE, clear, toSide - 0.04))
    const increment = Math.PI / 12
    // Give the current shoulder a small advantage to prevent toggling
    // between equally good views at the middle of a flat wall.
    const preference = Math.abs(previousSide) > 0.35 ? 3 : 1
    // Let the lens ease inward as the requested orbit turns into a
    // wall. A fixed radius pins it to a single tangent point for much
    // of a swipe.
    const candidate = (angle: number) => {
      const weight = Math.abs(angle - yaw) / Math.PI
      this.sidePoint(angle, MathUtils.lerp(radius, 1.05, weight))
      return this.lensClear(world, this.trial, feet, head)
    }
    for (let i = 0; i <= 12; i++) {
      for (let direction = 0; direction < 2; direction++) {
        const side = direction ? -sign : sign
        const index = direction ? i - preference : i
        if (direction && index <= 0) continue
        let angle = yaw + side * index * increment
        if (!candidate(angle)) continue
        goal.copy(this.trial)
        if (!index) return true
        // Refine the boundary so slow pans slide along it continuously.
        for (let step = increment / 2; step > 0.01; step /= 2) {
          if (candidate(angle - side * step)) {
            angle -= side * step
            goal.copy(this.trial)
          }
        }
        return true
      }
    }
    return false
  }

  update(camera: PerspectiveCamera, world: RAPIER.World, feet: Vector3, dt: number, head?: Vector3Like) {
    this.advanceLook(dt)
    this.follow(camera, world, feet, dt, head)
  }

  // Resolve this frame's input before fixed steps so movement, grips and
  // a throw released on the same frame all use the same input bearing.
  advanceLook(dt: number) {
    dt = MathUtils.clamp(dt, 0, 1 / 30)
    if (!this.initialized && !this.mouseFrame) {
      this.viewYaw = this.yaw
      this.appliedPitch = this.pitch
    }
    const yawError = Math.atan2(Math.sin(this.yaw - this.viewYaw), Math.cos(this.yaw - this.viewYaw))
    const pitchError = this.pitch - this.appliedPitch
    // Normal strokes keep their angular displacement. Limit only peak
    // speed on a flick, independently on each axis, with no queued tail.
    const limit = POINTER_RATE * dt
    this.pointerTurn = this.mouseFrame ? MathUtils.clamp(yawError, -limit, limit) : 0
    if (this.mouseFrame) {
      this.turnYaw = this.pointerTurn
      this.turnPitch = MathUtils.clamp(pitchError, -limit, limit)
      if (this.constrained && this.turnYaw) {
        // A blocked turn must never wind multiple turns into the aim.
        // Only limit movement further into the wall. Reverse immediately.
        const offset = this.lensOffset(this.lastPosition, this.lastFeet, this.viewYaw + this.shoulderAngle)
        const sign = Math.sign(this.turnYaw)
        const available = Math.max(0, MAX_AIM_OFFSET + sign * offset)
        this.turnYaw = sign * Math.min(Math.abs(this.turnYaw), available)
      }
    } else {
      const turn = Math.min(1 - Math.exp(-BOOM.response * dt),
        BOOM.turnRate * dt / Math.max(1e-6, Math.hypot(yawError, pitchError)))
      this.turnYaw = yawError * turn
      this.turnPitch = pitchError * turn
    }
    this.viewYaw += this.turnYaw
    this.appliedPitch += this.turnPitch
    // Consume a pointer burst once. No extra rotation after the last
    // event, even when rendering slows down under the stall roof.
    if (this.mouseFrame) this.settleLook()
  }

  follow(camera: PerspectiveCamera, world: RAPIER.World, feet: Vector3, dt: number, head?: Vector3Like,
    left?: GrabbableProp | null, right?: GrabbableProp | null, carrying = false, edge = 0, rival?: Vector3Like) {
    dt = MathUtils.clamp(dt, 0, 1 / 30)
    // A swinging prop can pass through the boom. Exclude it only for
    // distance checks. The physical lens still collides with it.
    this.firstLoad = left?.body ?? right?.body
    this.secondLoad = left && right && left !== right ? right.body : undefined
    const loadSpan = Math.max(left?.span ?? 0, right?.span ?? 0)
    const extraRoom = 0.45 * MathUtils.smoothstep(loadSpan, 0.6, 1.5)
    this.orbitDistance = MathUtils.damp(this.orbitDistance, ORBIT_DISTANCE + extraRoom, 3, dt)
    this.chest.set(feet.x, feet.y + CHEST_HEIGHT, feet.z)
    this.lowCover = false
    const cover = head ? this.lowCoverSlope(world, feet) : 0
    this.coverSlope = this.initialized
      ? MathUtils.clamp(cover, this.coverSlope - MAX_LIFT_RATE * dt, this.coverSlope + MAX_LIFT_RATE * dt) : cover
    // Read a close exchange over the player's head. Ease only the
    // elevation, so circling an opponent never steers the mouse bearing.
    const range = rival ? Math.hypot(rival.x - feet.x, rival.z - feet.z) : Infinity
    const close = this.duel && rival && Math.abs(feet.y - rival.y) < 1.4 ? 1 - MathUtils.smoothstep(range, 1.1, 3.4) : 0
    this.duelLift = MathUtils.damp(this.duelLift, close * .13, 4.5, dt)
    // Move the lens to the right of the throw line. Preserve the input
    // bearing and give up the offset before it crowds a wall or a post.
    if (!this.constrained || this.turnYaw || feet.distanceToSquared(this.lastFeet) > 1e-6) {
      const groundAim = this.duel ? MathUtils.smoothstep(this.appliedPitch, .47, .86) : 0
      const desired = Math.max(carrying ? .37 : 0, .44 * groundAim)
      const shoulder = desired && this.initialized && this.distance > 3
        && [0, .5, 1].every(f => this.clearDistance(world, this.viewYaw + desired * f,
          Math.max(.2, this.coverSlope), true) > 3.5) ? desired : 0
      this.shoulderAngle = MathUtils.clamp(MathUtils.damp(this.shoulderAngle, shoulder, 7, dt),
        this.shoulderAngle - 1.15 * dt, this.shoulderAngle + 1.15 * dt)
    }
    this.overlook = MathUtils.damp(this.overlook, edge * MathUtils.smoothstep(this.appliedPitch, -0.4, 0.3), 5, dt)
    // Split the physical sweep, never the clock. A large mouse packet
    // must not advance camera recovery or collision response by extra time.
    const swipe = this.pointerTurn || this.turnYaw
    const arc = Math.hypot(swipe, this.turnPitch * VIEW_TILT_SCALE)
    const steps = Math.max(1, Math.ceil(arc / MAX_SWEEP_ANGLE - 1e-6))
    for (let i = steps - 1; i >= 0; i--) {
      this.placeLens(camera, world, feet, dt / steps, swipe / steps,
        this.viewYaw + this.shoulderAngle - this.turnYaw * i / steps, this.appliedPitch - this.turnPitch * i / steps, head)
    }
  }

  // Sample around the fighter, independent of body heading. A sidestep
  // or a turn across a fence post should not switch shoulders. Only lift
  // for a waist-high obstruction with open space above it.
  private lowCoverSlope(world: RAPIER.World, feet: Vector3) {
    const ray = this.coverRay
    // Reference the floor during a hop. Sampling at airborne chest height
    // loses the rail at takeoff and forces a hard retraction on landing.
    ray.origin = this.trial.copy(feet).setY(feet.y + 0.06)
    ray.dir = DOWN
    const floor = world.castRay(ray, 1.45, false, RAPIER.QueryFilterFlags.ONLY_FIXED, CAMERA_GROUPS)
    const base = floor ? Math.min(feet.y, feet.y + 0.06 - floor.timeOfImpact) : feet.y
    this.airborneLift = feet.y - base
    // Start checking before the leading edge of the swept lens reaches it.
    const range = this.orbitDistance + CAMERA_RADIUS + 0.1
    let nearest = range
    let facing = 0
    for (const direction of COVER_DIRECTIONS) {
      ray.dir = direction
      // Sample the continuous top rail first. Chest-height rays alone
      // alternate between balusters and empty gaps during a strafe.
      ray.origin = this.trial.copy(feet).setY(base + RAIL_HEIGHT)
      let hit = world.castRay(ray, nearest, true, RAPIER.QueryFilterFlags.ONLY_FIXED, CAMERA_GROUPS)
      if (!hit) {
        ray.origin = this.trial.copy(feet).setY(base + CHEST_HEIGHT)
        hit = world.castRay(ray, nearest, true, RAPIER.QueryFilterFlags.ONLY_FIXED, CAMERA_GROUPS)
      }
      if (!hit) continue
      ray.origin = this.trial.copy(feet).setY(base + STANDING_HEIGHT - CAMERA_RADIUS)
      if (world.castRay(ray, hit.timeOfImpact + CAMERA_RADIUS, true,
        RAPIER.QueryFilterFlags.ONLY_FIXED, CAMERA_GROUPS)) continue
      nearest = hit.timeOfImpact
      facing = direction.x * Math.sin(this.viewYaw) + direction.z * Math.cos(this.viewYaw)
    }
    // A fence in front of the fighter cannot block the lens behind them.
    const behind = 1 - MathUtils.smoothstep(facing, 0, 0.9)
    this.lowCover = nearest < range && behind > 0
    return COVER_SLOPE * behind * (1 - MathUtils.smoothstep(nearest, 0.48, COVER_RANGE))
  }

  private clearDistance(world: RAPIER.World, yaw: number, slope: number, trackHead: boolean) {
    const clear = this.armLength(world, yaw, slope)
    if (!trackHead) return clear
    // Keep the conservative shoulder clearance in confined spaces.
    // With a clear boom, test the actual sightline over a fence instead
    // of treating a horizontal hit below the camera as a full wall.
    if (this.lowCover) {
      this.sight.subVectors(this.pivot, this.chest).addScaledVector(this.direction, clear)
      const length = this.sight.length()
      if (length < 0.01 || !world.castShape(this.chest, SHAPE_ROTATION, this.sight.divideScalar(length),
        this.sightProbe, 0, length, false, RAPIER.QueryFilterFlags.ONLY_FIXED, CAMERA_GROUPS)) return clear
    }
    this.sight.set(-Math.sin(yaw), 0, -Math.cos(yaw))
    const wall = world.castShape(this.chest, SHAPE_ROTATION, this.sight, this.probe,
      0.05, clear, false, RAPIER.QueryFilterFlags.ONLY_FIXED, CAMERA_GROUPS)
    return wall ? Math.max(0, wall.time_of_impact) : clear
  }

  private followDistance(clear: number, dt: number, trackHead: boolean) {
    if (!this.initialized) return clear
    if (trackHead) {
      if (clear < this.distance - 0.015) this.recoveryDelay = RECOVERY_DELAY
      else this.recoveryDelay = Math.max(0, this.recoveryDelay - dt)
      if (this.recoveryDelay > 0 && clear > this.distance) return this.distance
    }
    return Math.min(this.distance + BOOM.extendSpeed * dt, MathUtils.damp(this.distance, clear, BOOM.recovery, dt), clear)
  }

  // Orbit from the current shoulder in the direction of the mouse. If
  // the next angle is blocked, spend the frame moving inward along the
  // clear side of that arc. Never route around the opposite side.
  private sweepOrbit(goal: Vector3, world: RAPIER.World, feet: Vector3, head: Vector3Like,
    yaw: number, swipe: number, slope: number, target: number, dt: number) {
    const offset = this.lensOffset(this.lastPosition, this.lastFeet, yaw)
    const step = MathUtils.clamp(-offset, Math.min(0, swipe), Math.max(0, swipe))
    const minRange = Math.min(this.distance, MIN_ORBIT_RANGE)
    // Limit the fractional size change as well as metres per second.
    const inward = Math.max(minRange, this.distance * Math.exp(-2.4 * dt), this.distance - MAX_PULL_IN_SPEED * dt)
    const range = Math.max(target, inward)
    const lift = slope * MathUtils.smoothstep(range, SIDE_DISTANCE, 2.8)
    const previousLift = Math.asin(MathUtils.clamp((this.lastPosition.y - this.lastPivot.y) / Math.max(0.001, this.distance), -1, 1))
    const angle = MathUtils.clamp(lift, previousLift - MAX_LIFT_RATE * dt, previousLift + MAX_LIFT_RATE * dt)
    const tryArc = (fraction: number, radius: number, elevation: number) => {
      this.setDirection(yaw + offset + step * fraction, elevation)
      this.trial.copy(this.pivot).addScaledVector(this.direction, radius)
      const delta = this.sweepDirection.subVectors(this.trial, this.lastPosition)
      const length = delta.length()
      if (length > 0.001 && world.castShape(this.lastPosition, SHAPE_ROTATION, delta.divideScalar(length),
        this.probe, 0, length, false, undefined, CAMERA_GROUPS)) return false
      if (!this.lensClear(world, this.trial, feet, head)) return false
      goal.copy(this.trial)
      return true
    }
    if (tryArc(1, range, angle)) return true
    // If the intended chord runs into a corner, first retract along
    // the previous clear ray, even when the far end of the turn is open.
    // Keep a clear chest ray over a rail, or duck under a projecting
    // roof. Every option includes the sweep from the previous lens.
    const lifts = [angle, previousLift, previousLift + 0.9 * dt,
      previousLift - Math.min(0.05, 0.12 / Math.max(this.distance, 0.01))]
    const elevation = lifts.find(lift => tryArc(0, inward, lift))
    if (elevation === undefined) return tryArc(0, this.distance, previousLift)
      || this.slideCorner(goal, world, feet, head, dt)
    this.recoveryDelay = RECOVERY_DELAY
    if (!step || (this.distance <= minRange && this.constrained && !this.turnYaw)) return true
    let low = 0, high = 1
    for (let i = 0; i < 5; i++) {
      const mid = (low + high) / 2
      if (tryArc(mid, inward, elevation)) low = mid
      else high = mid
    }
    return true
  }

  private placeLens(camera: PerspectiveCamera, world: RAPIER.World, feet: Vector3, dt: number,
    swipe: number, yaw: number, tilt: number, head?: Vector3Like) {
    const first = !this.initialized
    const down = MathUtils.smoothstep(tilt, 0.6, 1.4)
    const basePitch = this.duel
      ? .61 + (tilt - .32) * (tilt < .32 ? .41 : .12) + .4 * MathUtils.smoothstep(tilt, .51, 1.18)
      : VIEW_TILT + VIEW_TILT_SCALE * tilt + .16 * down
    const inputPitch = Math.min(this.duel ? 1.12 : VIEW_TILT + VIEW_TILT_SCALE * CAMERA_PITCH_LIMIT,
      basePitch + .32 * this.overlook + this.duelLift * MathUtils.smoothstep(tilt, -.2, .32))
    // From above a rail the fighter has room to rise inside the frame.
    // Absorb the arc of a jump instead of driving the lens up into the eave.
    const cushion = head ? Math.min(0.64, this.airborneLift * 0.68) * MathUtils.smoothstep(this.coverSlope, 0.3, 0.7) : 0
    const target = feet.y - cushion
    this.followY = MathUtils.damp(this.followY ?? target, target, 14, dt)
    const targetY = MathUtils.clamp(this.followY, target - 0.32, feet.y + 0.25) + PIVOT_HEIGHT
    this.pivot.set(feet.x, feet.y + 0.78, feet.z)
    const height = Math.max(0, targetY - this.pivot.y) + 1.7
    let overhead = world.castShape(this.pivot, SHAPE_ROTATION, this.up, this.probe,
      0.045, height, false, RAPIER.QueryFilterFlags.ONLY_FIXED, CAMERA_GROUPS)
    // When rolling along a railing the wide upward sweep can graze
    // its side below shoulder level. Verify that a low ceiling actually
    // covers the pivot. Only the pivot uses this smaller probe.
    if (this.duel && overhead && overhead.time_of_impact < STANDING_HEIGHT - .78) {
      overhead = world.castShape(this.pivot, SHAPE_ROTATION, this.up, this.sightProbe,
        0, height, false, RAPIER.QueryFilterFlags.ONLY_FIXED, CAMERA_GROUPS)
    }
    const ceiling = overhead ? this.pivot.y + overhead.time_of_impact - 0.04 : Infinity
    const lowRoof = !!head && ceiling < head.y + HEAD_CLEARANCE + 0.035
    // Start on the fighter's side of obstacles. A high sweep from above
    // the head can clear a rail or shop window while hiding the fighter.
    this.pivot.y = Math.min(lowRoof ? feet.y + 1.18 : targetY + (head ? STANDING_HEIGHT - PIVOT_HEIGHT : 0), ceiling)
    // Lift the lens first, preserving upward aim as long as the player
    // fits in frame. The angle of the boom and camera pitch are separate.
    const cover = head && !Number.isFinite(ceiling) ? this.coverSlope : 0
    const minPitch = VIEW_TILT - VIEW_TILT_SCALE * CAMERA_PITCH_LIMIT
    const pitch = Math.max(inputPitch, MathUtils.lerp(minPitch, COVER_SLOPE + 0.09, cover / COVER_SLOPE))
    const slope = lowRoof ? 0 : Math.min(head ? Math.max(cover, pitch - 0.09) : pitch,
      Math.asin(MathUtils.clamp((ceiling - this.pivot.y) / 1.8, 0, 1)))
    // When a wall forced the lens off axis, releasing the mouse must
    // also stop the shoulder change. Only resume orbiting on fresh
    // movement, or if something blocks the current shot.
    const stationary = !first && !swipe && !this.turnPitch
      && feet.distanceToSquared(this.lastFeet) < 1e-6
    const hold = !!head && stationary && this.constrained
      && this.lensClear(world, this.lastPosition, feet, head)
    if (hold) {
      camera.position.copy(this.lastPosition)
      this.framePlayer(camera, feet, yaw, pitch, dt, true, true)
      return
    }
    const clear = this.clearDistance(world, yaw, slope, !!head)
    const distance = this.followDistance(clear, dt, !!head)
    if (!first && head && (swipe || this.turnPitch)) {
      if (this.sweepOrbit(camera.position, world, feet, head, yaw, swipe, slope, distance, dt)) {
        this.finishLens(camera, feet, yaw, pitch, dt, head, swipe)
        return
      }
      // Player motion or a moving object blocked the old shot. Discard
      // the last trial direction before finding a new clear shoulder.
      this.setDirection(yaw, slope)
    }
    camera.position.copy(this.pivot).addScaledVector(this.direction, distance)
    const sideDistance = lowRoof ? TIGHT_SIDE_DISTANCE : SIDE_DISTANCE
    const adjusted = head && clear < sideDistance &&
      this.shoulderView(world, camera.position, feet, head, yaw, sideDistance, clear)
    if (!adjusted && (clear < 1 || !this.outsidePlayer(camera.position, feet, head))) {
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
    if (head && clear >= sideDistance && distance < 2.6) {
      const lift = MathUtils.smoothstep(distance, sideDistance, 2.6)
      // Flatten by rotating the arm. Shortening it here would consume the
      // extension on the next frame, especially at high frame rates.
      this.trial.subVectors(camera.position, this.pivot)
      this.trial.y *= lift
      this.trial.setLength(distance).add(this.pivot)
      if (this.lensClear(world, this.trial, feet, head)) camera.position.copy(this.trial)
    }
    if (!first) {
      // A full-length orbit needs more linear speed than a close-up.
      // Limit the chord by the previous radius to avoid snapping overhead.
      const radius = this.lastPosition.distanceTo(this.lastPivot)
      const turnRate = Math.min(BOOM.turnRate, Math.hypot(this.turnYaw, this.turnPitch) / Math.max(0.001, dt))
      const speed = head ? MathUtils.clamp(radius * turnRate * 1.35, 8, LENS_SPEED) : LENS_SPEED
      this.followLens(camera, world, feet, speed * dt + feet.distanceTo(this.lastFeet), yaw, head, dt)
    }
    this.finishLens(camera, feet, yaw, pitch, dt, head, swipe, distance)
  }

  private finishLens(camera: PerspectiveCamera, feet: Vector3, yaw: number, pitch: number, dt: number,
    head: Vector3Like | undefined, swipe: number, distance = Infinity) {
    this.distance = head ? camera.position.distanceTo(this.pivot) : Math.min(distance, camera.position.distanceTo(this.pivot))
    this.constrained = !!head && Math.abs(this.lensOffset(camera.position, feet, yaw)) > 0.01
    this.lastPosition.copy(camera.position)
    this.lastPivot.copy(this.pivot)
    this.lastFeet.copy(feet)
    this.framePlayer(camera, feet, yaw, pitch, dt, !!head, false, swipe)
    this.initialized = true
  }

  private lensOffset(position: Vector3, feet: Vector3, yaw: number) {
    const dx = feet.x - position.x
    const dz = feet.z - position.z
    return Math.atan2(dx * Math.cos(yaw) - dz * Math.sin(yaw), dx * Math.sin(yaw) + dz * Math.cos(yaw))
  }

  private framePlayer(camera: PerspectiveCamera, feet: Vector3, yaw: number, pitch: number, dt: number,
    trackHead: boolean, hold: boolean, swipe = 0) {
    const dx = feet.x - camera.position.x
    const dz = feet.z - camera.position.z
    const offsetYaw = this.lensOffset(camera.position, feet, yaw)
    // Small lateral corrections on a post should not twitch the aim.
    // Pan towards the fighter only as the shoulder moves farther aside.
    const correction = MathUtils.smoothstep(Math.abs(offsetYaw), 0.015, 0.09)
      * (offsetYaw - MathUtils.clamp(offsetYaw * 0.42, -0.3, 0.3))
    const targetYaw = (trackHead ? yaw + correction : yaw) - this.shoulderAngle
    const oldYaw = camera.rotation.y - Math.PI
    const difference = Math.atan2(Math.sin(targetYaw - oldYaw), Math.cos(targetYaw - oldYaw))
    const snap = !this.initialized || !trackHead
    // On foot a departing corner needs only a gentle pan. Allow faster
    // reframing if the shoulder would otherwise leave the safe frame.
    const panRate = this.duel ? MathUtils.lerp(1.25, FRAMING_TURN_RATE,
      MathUtils.smoothstep(Math.abs(difference), .24, .51)) : FRAMING_TURN_RATE
    const autoStep = panRate * dt
    const turn = swipe ? MathUtils.clamp(difference, Math.min(0, swipe), Math.max(0, swipe))
      : MathUtils.clamp(difference, -autoStep, autoStep)
    const bearing = snap ? targetYaw : hold ? oldYaw : oldYaw + turn
    const setback = dx * Math.sin(bearing) + dz * Math.cos(bearing)
    const rise = feet.y + FOCUS_HEIGHT - camera.position.y
    const close = trackHead ? 1 - MathUtils.smoothstep(setback, 1.34, CLOSE_RANGE) : 0
    const highAim = this.duel ? MathUtils.smoothstep(this.appliedPitch, .51, 1.18)
      * MathUtils.smoothstep(this.distance, 2.4, 4.3) : 0
    const targetPitch = Math.min(MAX_VIEW_PITCH + .46 * highAim,
      MathUtils.lerp(pitch, Math.atan2(-rise, Math.max(0.01, setback)), close))
    const pitchStep = BOOM.turnRate * dt
    const viewPitch = snap ? targetPitch : hold ? -camera.rotation.x
      : MathUtils.clamp(targetPitch, -camera.rotation.x - pitchStep, -camera.rotation.x + pitchStep)
    camera.rotation.set(-viewPitch, bearing + Math.PI, 0, 'YXZ')
    // A shoulder boom cannot always fit both the head and the waist.
    // Shift the framing vertically only when the upper body would pass
    // the edge. Input, movement and camera rotation remain independent.
    const sin = Math.sin(viewPitch), cos = Math.cos(viewPitch)
    const tan = Math.tan(camera.fov * Math.PI / 360)
    const depth = setback * cos - rise * sin
    const vertical = rise * cos + setback * sin
    const offset = vertical / (Math.max(depth, 0.1) * tan)
    const desired = MathUtils.clamp(offset - MathUtils.clamp(offset, -0.20, 0.20), -0.85, 0.85)
    const previous = this.frameShift
    // A hit retracts the lens immediately. Correct only the part needed
    // to keep the focus inside the frame, then ease the rest back.
    const eased = !this.initialized ? desired : MathUtils.clamp(MathUtils.damp(previous, desired, 24, dt),
      previous - 10 * dt, previous + 10 * dt)
    let shift = MathUtils.clamp(eased, offset - 0.69, offset + 0.69)
    if (trackHead) {
      // Keep the full standing height in the safe frame whenever it fits.
      // Give the top edge priority if a narrow gap forces a closer shot.
      const edge = (dy: number) => (vertical + dy * cos) / (Math.max(depth - dy * sin, 0.1) * tan)
      shift = Math.max(edge(STANDING_HEIGHT - FOCUS_HEIGHT) - 0.87, Math.min(shift, edge(-FOCUS_HEIGHT) + 0.93))
    }
    shift = MathUtils.clamp(shift, -0.85, 0.85)
    this.frameShift = shift
    if (camera.projectionMatrix.elements[9] !== shift) {
      camera.projectionMatrix.elements[9] = shift
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    }
  }
}
