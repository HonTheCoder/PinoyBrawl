import RAPIER from '@dimforge/rapier3d-compat'
import { MathUtils, Vector3 } from 'three'
import type { Vector3Like } from 'three'
import { GRAVITY, PLAYER_GROUPS, STEP_SECONDS } from '../physics/playgroundPhysics.ts'
import type { GrabbableProp, GrabbableSurface } from '../physics/playgroundPhysics.ts'
import type { PlayerInput } from '../input/PlaygroundInput.ts'
import type { SurfaceTarget } from '../interactions/PropTargeting.ts'
import { WIND, windVelocityDelta } from '../physics/Windstorm.ts'
import { HANG_TUNING, SurfaceHang } from './SurfaceHang.ts'
import { HybridRagdoll, HYBRID_TUNING } from './HybridRagdoll.ts'

export const WALK_SPEED = 3.8
export const SPRINT_SPEED = 5.8
const RADIUS = 0.32
const HALF_SEGMENT = 0.58
const SKIN = 0.02
const CENTER_ABOVE_FEET = HALF_SEGMENT + RADIUS + SKIN
const SPAWN_Y = 0.05
const GRAB_REACTION_MOBILITY = 0.005
const JUMP_SPEED = Math.sqrt(2 * -GRAVITY * 0.9)
// At 60 Hz the launch tick moves before the first gravity step. Keep the
// same 90 cm clearance while shortening the arc in a live fight.
const DUEL_RISE = 19
const DUEL_FALL = 25
const DUEL_JUMP = Math.sqrt(2 * DUEL_RISE * .9) - DUEL_RISE * STEP_SECONDS / 2
const JUMP_BUFFER_SECONDS = 0.12
const GROUND_SNAP = 0.14
const AIM_TURN_RATE = 5
const ANCHOR_TURN_RATE = 2.8
const ROTATION = { x: 0, y: 0, z: 0, w: 1 }
const NO_REACTION = { x: 0, y: 0, z: 0 }
const RECOVERY_DIRECTIONS = Array.from({ length: 8 }, (_, index) => new Vector3(
  Math.cos(index * Math.PI / 4), 0, Math.sin(index * Math.PI / 4),
))
const ESCAPE_DIRECTIONS = Array.from({ length: 16 }, (_, index) => new Vector3(
  Math.cos(index * Math.PI / 8), 0, Math.sin(index * Math.PI / 8),
))

export type ManualFacing = { active: boolean; pairedMass: number; carrying?: boolean; bearing?: number }
type Spawn = Vector3Like & { heading: number }

function moveToward(current: number, target: number, limit: number) {
  return current + Math.max(-limit, Math.min(limit, target - current))
}

// The body owner comes from the actual handoff. A checked ledge transfer
// uses the capsule even in an otherwise articulated climb.
export type CharacterState = 'GROUNDED_ACTIVE' | 'AIRBORNE_ACTIVE' | 'REACHING' | 'ANCHORED_HANG'
  | 'ACTIVE_CLIMB' | 'STUMBLE' | 'FULL_RAGDOLL' | 'RECOVERY'

export class PlayerController {
  // Duel impulses share the normal capsule sweep, including walls and steps.
  readonly externalVelocity = new Vector3()
  opponent?: PlayerController
  opponents?: PlayerController[]
  recoveryLock = 0
  recoveryDuration: number = HYBRID_TUNING.recoveryTime
  private reaching = false
  private reeling = false

  get state(): CharacterState {
    const mode = this.hybrid?.mode
    if (mode === 'Knockdown') return 'FULL_RAGDOLL'
    if (mode === 'Recovering') return 'RECOVERY'
    if (mode === 'Falling') return this.hybrid?.landed ? 'STUMBLE' : 'AIRBORNE_ACTIVE'
    if (this.hang.ledgePhase || (this.supportHands && this.reeling)) return 'ACTIVE_CLIMB'
    if (this.supportHands) return 'ANCHORED_HANG'
    if (this.reaching || mode === 'Hanging') return 'REACHING'
    return this.grounded ? 'GROUNDED_ACTIVE' : 'AIRBORNE_ACTIVE'
  }

  get acceptsGrips() {
    if (this.hybrid?.mode === 'Falling') return false
    const state = this.state
    return state !== 'FULL_RAGDOLL' && state !== 'STUMBLE' && state !== 'RECOVERY'
  }

  readonly body: RAPIER.RigidBody
  private readonly collider: RAPIER.Collider
  private readonly character: RAPIER.KinematicCharacterController
  private readonly world: RAPIER.World
  private readonly spawn: Spawn
  private readonly reactionImpulse = new Vector3()
  private readonly windVelocity = new Vector3()
  private readonly windImpulse = new Vector3()
  private liftedByWind = false
  private readonly probeStart = new Vector3()
  private readonly probeDirection = new Vector3()
  private readonly recoveryRay = new RAPIER.Ray(new Vector3(), new Vector3())
  private readonly downRay = new RAPIER.Ray(new Vector3(), { x: 0, y: -1, z: 0 })
  private readonly desired = { x: 0, y: 0, z: 0 }
  private readonly next = { x: 0, y: 0, z: 0 }
  private velocityX = 0
  private velocityZ = 0
  private verticalSpeed = 0
  private jumpBuffer = 0
  private assistsWithPropPush = true
  private physicalHang = false
  private readonly hangEntryVelocity = new Vector3()
  readonly hybrid: HybridRagdoll | null
  private readonly physicalPose = { left: new Vector3(), right: new Vector3(), eye: new Vector3(), reach: HYBRID_TUNING.reach, locked: 0 }
  private readonly recoveryFeet = new Vector3()
  private readonly recoveryProbe = new Vector3()
  private readonly recoveryDestination = new Vector3()
  private recoveryProbeTime = -Infinity
  private recoveryHasDestination = false
  private recoveringBesideEdge = false
  private readonly impacts = new Map<number, Vector3>()
  private readonly impactPlayerVelocity = new Vector3()
  private readonly impact = new Vector3()
  readonly hang = new SurfaceHang()
  readonly hangAcceleration = new Vector3()
  // Actual motion after contacts and travel limits, sampled at 60 Hz.
  readonly resolvedVelocity = new Vector3()
  readonly resolvedAcceleration = new Vector3()
  private readonly priorVelocity = new Vector3()
  landing = 0
  private trackedGround = false

  readonly position = { x: 0, y: SPAWN_Y, z: 0 }
  readonly previousPosition = { ...this.position }
  heading = 0
  previousHeading = 0
  grounded = false
  wet = false
  support: 'Grounded' | 'Airborne' | 'Braced' | 'Suspended' | 'On ledge' = 'Airborne'
  speed = 0
  accelerationX = 0
  accelerationZ = 0
  sprinting = false
  bodyVerticalVelocity = 0
  collisionBlocked = false

  get isPhysicalHanging() { return this.physicalHang || this.hybrid?.mode === 'Hanging' }
  get supportHands() {
    if (this.hybrid?.mode) return this.hybrid.mode === 'Hanging' ? this.hybrid.supportHands : 0
    // The checked mantle takes over from the wrist joints as soon as
    // the second contact locks. Keep reporting the load-bearing hands
    // through the rise and crossing until the feet take the load.
    const transferring = this.hang.ledgePhase && !this.hang.standingDeck
    return this.physicalHang || transferring ? this.hang.supportHands : 0
  }
  get recoveryPosition() { return this.hybrid?.mode === 'Recovering' ? this.recoveryFeet : null }
  get gripPose() {
    if (this.hybrid?.mode !== 'Hanging') return null
    this.hybrid.shoulder(1, this.physicalPose.left)
    this.hybrid.shoulder(-1, this.physicalPose.right)
    this.hybrid.eye(this.physicalPose.eye)
    const [left, right] = this.hybrid.grips
    this.physicalPose.locked = Number(left) | (Number(right) << 1)
    return this.physicalPose
  }

  constructor(world: RAPIER.World, enableHybrid = false, spawn: Spawn = { x: 0, y: SPAWN_Y, z: 0, heading: 0 }) {
    this.world = world
    this.spawn = spawn
    this.position.x = spawn.x
    this.position.y = spawn.y
    this.position.z = spawn.z
    Object.assign(this.previousPosition, this.position)
    this.heading = this.previousHeading = spawn.heading
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(spawn.x, CENTER_ABOVE_FEET + spawn.y, spawn.z)
        .lockRotations().setCcdEnabled(true),
    )
    this.collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(HALF_SEGMENT, RADIUS).setCollisionGroups(PLAYER_GROUPS).setMass(HANG_TUNING.mass),
      this.body,
    )
    this.character = world.createCharacterController(SKIN)
    this.character.enableSnapToGround(GROUND_SNAP)
    this.character.setApplyImpulsesToDynamicBodies(true)
    this.character.setCharacterMass(HANG_TUNING.mass)
    this.hybrid = enableHybrid ? new HybridRagdoll(world) : null
  }

  move(input: PlayerInput, cameraYaw: number, grabReaction: RAPIER.Vector = NO_REACTION,
    leftAnchor: SurfaceTarget | null = null, rightAnchor: SurfaceTarget | null = null,
    reelIntent = 0, limitTravel?: (movement: RAPIER.Vector) => void, facing?: ManualFacing,
    reach: readonly [Vector3Like | null, Vector3Like | null] = [null, null], wind?: Vector3Like) {
    this.reaching = !!(facing?.active || facing?.carrying || reach[0] || reach[1])
    this.reeling = Math.abs(reelIntent) > HANG_TUNING.directionThreshold
    this.previousHeading = this.heading
    this.usePropPush(!leftAnchor && !rightAnchor && !facing?.carrying && facing?.bearing === undefined)
    this.reactionImpulse.copy(grabReaction).multiplyScalar(STEP_SECONDS)
    if (this.hybrid && (this.hybrid.mode || (leftAnchor || rightAnchor) && !this.hang.ledgePhase)) {
      if (this.moveHybrid(this.hybrid, input, cameraYaw, reelIntent, leftAnchor, rightAnchor, reach)) {
        this.applyDynamicWind(wind)
        return
      }
    }
    if (leftAnchor || rightAnchor) {
      if (!this.hang.count) {
        this.character.disableSnapToGround()
      }
      this.faceAnchors(leftAnchor, rightAnchor)
      const desired = this.hang.move(input, cameraYaw, reelIntent, this, leftAnchor, rightAnchor, this.checkLedgePath)
      this.useHangingBody(!desired)
      if (desired) {
        const applied = this.moveCapsule(desired)
        this.hang.accept(applied)
        const deck = this.hang.standingDeck
        this.grounded = Boolean(deck && this.deckBelow(this.position, deck, 0.06, applied))
        this.support = this.grounded ? 'On ledge' : 'Suspended'
      } else {
        this.hang.applyPhysical(this.body, this, input, cameraYaw)
        if (this.reactionImpulse.lengthSq()) this.body.applyImpulse(this.reactionImpulse, true)
      }
      this.sprinting = false
      this.accelerationX = 0
      this.accelerationZ = 0
      this.applyDynamicWind(wind)
      return
    }
    if (this.hang.count) {
      this.useHangingBody(false)
      this.velocityX = this.hang.velocity.x
      this.velocityZ = this.hang.velocity.z
      this.verticalSpeed = this.hang.velocity.y
      this.jumpBuffer = 0
      this.hang.clear()
      this.character.enableSnapToGround(GROUND_SNAP)
    }
    const dt = STEP_SECONDS
    const magnitude = Math.max(1, Math.hypot(input.forward, input.right))
    const sin = Math.sin(cameraYaw)
    const cos = Math.cos(cameraYaw)
    const moving = input.forward !== 0 || input.right !== 0
    this.sprinting = this.grounded && input.sprint && moving
    const keepSprint = this.opponent && !this.grounded && input.sprint && Math.hypot(this.velocityX, this.velocityZ) > WALK_SPEED
    const targetSpeed = this.sprinting || keepSprint ? SPRINT_SPEED : WALK_SPEED
    const targetX = (input.forward * sin - input.right * cos) * targetSpeed / magnitude
    const targetZ = (input.forward * cos + input.right * sin) * targetSpeed / magnitude
    if (this.collisionBlocked) this.clipWallVelocity(targetX, targetZ)
    const deltaX = targetX - this.velocityX
    const deltaZ = targetZ - this.velocityZ
    const change = Math.hypot(deltaX, deltaZ)
    const heavy = MathUtils.smoothstep(facing?.pairedMass ?? 0, 25, 75)
    const traction = this.wet && this.grounded ? this.sprinting ? .24 : .34 : 1
    const reversing = targetX * this.velocityX + targetZ * this.velocityZ < 0
    const response = this.opponent ? reversing ? 43 : moving ? 30 : 36 : moving ? 22 : 26
    const acceleration = response * (this.grounded ? 1 : 0.4) * (1 - 0.42 * heavy) * traction
    const fraction = change > 0 ? Math.min(1, acceleration * dt / change) : 0
    this.accelerationX = moveToward(this.accelerationX, deltaX * fraction / dt, 180 * dt)
    this.accelerationZ = moveToward(this.accelerationZ, deltaZ * fraction / dt, 180 * dt)
    this.velocityX += deltaX * fraction
    this.velocityZ += deltaZ * fraction

    this.jumpBuffer = input.jump ? JUMP_BUFFER_SECONDS : Math.max(0, this.jumpBuffer - dt)
    if (this.grounded && this.jumpBuffer > 0) {
      this.verticalSpeed = this.opponent ? DUEL_JUMP : JUMP_SPEED
      this.jumpBuffer = 0
    } else {
      // Reaction is capped below body weight, so a loose prop cannot sustain flight.
      const gravity = !this.opponent || wind && wind.y > 0 ? GRAVITY
        : this.verticalSpeed > 0 ? -DUEL_RISE : -DUEL_FALL
      this.verticalSpeed += (gravity + grabReaction.y / HANG_TUNING.mass) * dt
    }

    if (wind) this.integrateWind(wind)
    this.desired.x = (this.velocityX + grabReaction.x * GRAB_REACTION_MOBILITY + this.windVelocity.x + this.externalVelocity.x) * dt
    if (this.externalVelocity.y > 0) this.verticalSpeed = this.externalVelocity.y
    this.desired.y = this.verticalSpeed * dt
    this.desired.z = (this.velocityZ + grabReaction.z * GRAB_REACTION_MOBILITY + this.windVelocity.z + this.externalVelocity.z) * dt
    if (this.windVelocity.lengthSq()) {
      const length = Math.hypot(this.desired.x, this.desired.z)
      const limit = 9.5 * dt
      if (length > limit) {
        this.desired.x *= limit / length
        this.desired.z *= limit / length
      }
    }
    limitTravel?.(this.desired)
    if (this.opponents) for (const other of this.opponents) this.limitApproach(other)
    else if (this.opponent) this.limitApproach(this.opponent)
    const movement = this.moveCapsule(this.desired, this.grounded && moving && this.verticalSpeed <= 0)
    if (this.windVelocity.lengthSq() && this.collisionBlocked) this.windVelocity.multiplyScalar(0.78)
    this.grounded = this.verticalSpeed <= 0 && this.character.computedGrounded()
    this.support = this.grounded ? 'Grounded' : 'Airborne'
    if (this.grounded || (this.verticalSpeed > 0 && movement.y < this.desired.y - 0.001)) {
      this.verticalSpeed = 0
    }
    if (facing?.active && facing.bearing !== undefined) {
      this.turnToward(facing.bearing, AIM_TURN_RATE * (1 - 0.42 * heavy))
    } else if (this.speed > 0.15 && (moving || Math.hypot(this.velocityX, this.velocityZ) > 0.15)) {
      // Stepping up can push the capsule backwards for a frame or two.
      // A separation correction isn't a request to turn around.
      if (this.collisionBlocked && movement.x * this.velocityX + movement.z * this.velocityZ < 0) return
      const angle = Math.atan2(movement.x, movement.z) - this.heading
      this.heading += Math.atan2(Math.sin(angle), Math.cos(angle)) * (1 - Math.exp(-14 * dt))
    }
  }

  // Kinematic fighters do not resolve against one another in Rapier.
  // Each gets half the remaining approach distance, after input, lunge
  // and wind have all been added. Keep tangential and outward travel.
  private limitApproach(other: PlayerController) {
    // Reserve the get-up spot during the blend. Waiting until the last
    // frame can materialise the new capsule inside a standing opponent.
    const recovery = other.recoveryPosition
    const point = recovery ?? other.position
    if (other.hybrid?.mode && !recovery || Math.abs(point.y - this.position.y) > 1.45) return
    const dx = point.x - this.position.x, dz = point.z - this.position.z
    const distance = Math.hypot(dx, dz)
    if (distance > 1.15) return
    const x = distance > .0001 ? dx / distance : this.body.handle < other.body.handle ? 1 : -1
    const z = distance > .0001 ? dz / distance : 0
    const along = this.desired.x * x + this.desired.z * z
    const allowed = Math.max(-.044, (distance - .76) * (recovery ? 1 : .5))
    if (along <= allowed) return
    this.desired.x -= (along - allowed) * x
    this.desired.z -= (along - allowed) * z
    // Do not bank sprint velocity while blocked. A reversal or sidestep
    // should start on the very next tick, even in front of a wall.
    const inward = Math.max(0, this.velocityX * x + this.velocityZ * z - Math.max(0, allowed) / STEP_SECONDS)
    this.velocityX -= x * inward
    this.velocityZ -= z * inward
  }

  // Keep driving into a step while forward is held. When the input turns
  // away, don't spend time braking speed the wall already stopped last tick.
  private clipWallVelocity(targetX: number, targetZ: number) {
    for (let i = 0; i < this.character.numComputedCollisions(); i++) {
      const hit = this.character.computedCollision(i)
      if (!hit?.collider || Math.abs(hit.normal1.y) > 0.25) continue
      if (hit.collider.parent()?.isDynamic() && (!this.opponent || this.speed > .55)) continue
      const { x, z } = hit.normal1
      const into = this.velocityX * x + this.velocityZ * z
      if (into >= 0 || targetX * x + targetZ * z < 0) continue
      const projection = into / (x * x + z * z)
      this.velocityX -= x * projection
      this.velocityZ -= z * projection
    }
  }

  private integrateWind(wind: Vector3Like) {
    this.windVelocity.x += wind.x * STEP_SECONDS
    this.windVelocity.z += wind.z * STEP_SECONDS
    this.windVelocity.multiplyScalar(Math.exp(-(wind.x || wind.z ? 2.2 : 5.4) * STEP_SECONDS))
      .clampLength(0, WIND.playerSpeed)
    if (this.windVelocity.lengthSq() < 1e-6) this.windVelocity.setScalar(0)
    if (wind.y) {
      const vertical = this.verticalSpeed + wind.y * STEP_SECONDS
      this.verticalSpeed = wind.y > 0 ? Math.min(vertical, Math.max(this.verticalSpeed, WIND.verticalSpeed))
        : Math.max(vertical, Math.min(this.verticalSpeed, -7.5))
    }
    const lifting = wind.y > -GRAVITY && this.verticalSpeed > 0
    if (lifting !== this.liftedByWind) {
      this.liftedByWind = lifting
      if (lifting) this.character.disableSnapToGround()
      else this.character.enableSnapToGround(GROUND_SNAP)
    }
  }

  private applyDynamicWind(wind: Vector3Like | undefined) {
    this.windVelocity.setScalar(0)
    if (this.liftedByWind) {
      this.liftedByWind = false
      if (!this.hybrid?.mode && !this.physicalHang) this.character.enableSnapToGround(GROUND_SNAP)
    }
    if (!wind || !(wind.x || wind.y || wind.z)) return
    const hybrid = this.hybrid
    const root = hybrid?.mode ? hybrid.pelvis.body : this.body
    if (!root.isDynamic()) return
    windVelocityDelta(this.windImpulse, wind, root.linvel(), WIND.playerSpeed, WIND.verticalSpeed)
    // Mass-weight a common impulse across the articulated body to avoid
    // spinning the pelvis by accelerating one segment ahead of its joints.
    if (hybrid?.mode) {
      const { x, y, z } = this.windImpulse
      for (const { body } of hybrid.parts) body.applyImpulse(
        this.windImpulse.set(x, y, z).multiplyScalar(body.mass()), true)
    } else root.applyImpulse(this.windImpulse.multiplyScalar(root.mass()), true)
  }

  private moveHybrid(hybrid: HybridRagdoll, input: PlayerInput, yaw: number, reelIntent: number,
    left: SurfaceTarget | null, right: SurfaceTarget | null, reach: readonly [Vector3Like | null, Vector3Like | null]) {
    if (!hybrid.mode) {
      this.faceAnchors(left, right)
      this.entryVelocity()
      hybrid.begin('Hanging', this.position, this.heading, this.hangEntryVelocity, [left, right],
        { x: this.accelerationX, y: 0, z: this.accelerationZ })
      this.body.setEnabled(false)
      this.character.disableSnapToGround()
    }
    this.sprinting = false
    this.accelerationX = 0
    this.accelerationZ = 0
    hybrid.recoveryDuration = this.recoveryDuration
    hybrid.prepareStep()
    if (hybrid.mode === 'Hanging') {
      this.faceAnchors(left, right)
      const [leftLocked, rightLocked] = hybrid.grips
      // When bent knees put the proxy feet below the ground, start the
      // checked rise from the actual supporting surface under the pelvis.
      const feet = this.recoveryFeet.copy(this.position)
      if (reelIntent < -0.12 && (leftLocked || rightLocked)) {
        this.downRay.origin = this.probeStart.copy(feet).addScaledVector(this.downRay.dir, -0.52)
        const floor = this.world.castRayAndGetNormal(this.downRay, 0.52, true,
          RAPIER.QueryFilterFlags.ONLY_FIXED, PLAYER_GROUPS)
        if (floor && floor.normal.y > 0.7) feet.y += 0.52 - floor.timeOfImpact + 0.012
        // The articulated hips can rest inside the skin of the larger
        // standing capsule. Resolve only shallow face overlap before the
        // ledge sweeps, retaining the physical pose when no path is clear.
        const brace = leftLocked ? left : right
        if (brace && Math.abs(brace.normal.y) < 0.25 && brace.standTop !== undefined) {
          const gap = this.probeDirection.copy(feet).sub(brace.point).dot(brace.normal)
          if (gap < RADIUS + 0.07 && gap > RADIUS - 0.075) {
            feet.addScaledVector(brace.normal, RADIUS + 0.07 - gap)
          }
        }
      }
      const desired = this.hang.move(input, yaw, reelIntent, { position: feet, previousPosition: this.previousPosition, heading: this.heading }, left, right,
        leftLocked || rightLocked ? this.checkLedgePath : undefined, Number(leftLocked) | (Number(rightLocked) << 1))
      if (desired) {
        this.resumeCapsule(feet, false)
        this.hang.accept(this.moveCapsule(desired))
        return true
      }
      hybrid.step(input, yaw, this.heading, reelIntent, [left, right], reach)
      if (this.reactionImpulse.lengthSq()) hybrid.torso.body.applyImpulse(this.reactionImpulse, true)
      this.hang.tension = hybrid.tension
      this.hang.pullAssistance = hybrid.pullAssistance
      this.hang.pulling = hybrid.pulling
      if (hybrid.mode !== 'Hanging') {
        this.hang.clear()
        this.recoveryProbeTime = -Infinity
      }
      return true
    }

    hybrid.step(input, yaw, this.heading, reelIntent, [null, null], [null, null])
    if (hybrid.mode === 'Recovering' && !(this.recoveringBesideEdge
      ? this.clearRecoveryStep(hybrid.pelvis.body.translation())
      : this.findRecovery(hybrid.pelvis.body.translation()))) {
      hybrid.fall()
      this.recoveryProbeTime = -Infinity
    }
    if (hybrid.mode !== 'Recovering' && this.recoveryLock <= 0 && hybrid.readyToRecover()) this.prepareRecovery(hybrid)
    if (hybrid.mode === 'Recovering' && hybrid.elapsed >= this.recoveryDuration) {
      this.resumeCapsule(this.recoveryFeet, true)
      return false
    }
    return true
  }

  knockDown(impact: Vector3Like) {
    if (!this.hybrid || this.hybrid.mode === 'Knockdown' || this.hybrid.mode === 'Recovering') return false
    if (this.hybrid.mode) this.hybrid.knockdown(impact)
    else {
      this.entryVelocity().add(impact).clampLength(0, HYBRID_TUNING.knockdownSpeed)
      this.hybrid.begin('Knockdown', this.position, this.heading, this.hangEntryVelocity, [null, null],
        { x: this.accelerationX, y: 0, z: this.accelerationZ })
      this.body.setEnabled(false)
    }
    this.hang.clear()
    this.recoveryProbeTime = -Infinity
    this.usePropPush(false)
    return true
  }

  sampleImpacts(props: readonly GrabbableProp[], ignore?: (prop: GrabbableProp) => boolean) {
    this.impacts.clear()
    if (!this.hybrid || this.hybrid.mode) return
    this.impactPlayerVelocity.copy(this.resolvedVelocity)
    for (const prop of props) {
      if (ignore?.(prop) || !prop.body.isValid() || !prop.body.isEnabled() || !prop.collider.isValid() || prop.body.mass() < HYBRID_TUNING.impactMinMass) continue
      const velocity = this.probeDirection.copy(prop.body.linvel())
      if (velocity.lengthSq() < HYBRID_TUNING.impactMinPropSpeed ** 2) continue
      const impact = velocity.clone()
      for (let i = 0; i < prop.body.numColliders(); i++) {
        this.impacts.set(prop.body.collider(i).handle, impact)
      }
    }
  }

  propImpact() {
    if (!this.hybrid || this.hybrid.mode || !this.impacts.size) return null
    this.impact.set(0, 0, 0)
    this.world.contactPairsWith(this.collider, (collider) => {
      const velocity = this.impacts.get(collider.handle)
      if (!velocity || velocity.lengthSq() <= this.impact.lengthSq()) return
      // Nearby colliders can share a broad-phase pair without touching.
      // Measure approach along the actual contact normal before the bounce.
      this.world.contactPair(this.collider, collider, (manifold, flipped) => {
        if (!manifold.numSolverContacts()) return
        const normal = manifold.normal()
        const closing = (velocity.dot(normal) - this.impactPlayerVelocity.dot(normal)) * (flipped ? 1 : -1)
        if (closing > HYBRID_TUNING.impactMinClosingSpeed) this.impact.copy(velocity)
      })
    })
    return this.impact.lengthSq() ? this.impact.multiplyScalar(0.57) : null
  }

  private entryVelocity() {
    return this.hangEntryVelocity.copy(this.position).sub(this.previousPosition).multiplyScalar(1 / STEP_SECONDS)
      .clampLength(0, HANG_TUNING.speedLimit)
  }

  private prepareRecovery(hybrid: HybridRagdoll) {
    const pelvis = hybrid.pelvis.body.translation()
    this.recoveringBesideEdge = false
    if (this.findRecovery(pelvis)) {
      hybrid.startRecovery()
      return
    }
    if (hybrid.elapsed - this.recoveryProbeTime >= 0.12) {
      this.recoveryProbeTime = hybrid.elapsed
      this.recoveryHasDestination = this.findRecoveryNearby(pelvis, hybrid.elapsed > 1.25)
    }
    if (!this.recoveryHasDestination) return
    if (hybrid.elapsed > 1.25 && this.clearRecoveryStep(pelvis)) {
      this.recoveringBesideEdge = true
      hybrid.startRecovery()
      return
    }
    hybrid.shiftForRecovery(this.recoveryDestination)
  }

  // A limb caught on trim can prevent the last few centimetres of settling.
  // Allow a short get-up step only with a clear path and a supported capsule.
  // Revalidate the same destination throughout the existing recovery blend.
  private clearRecoveryStep(pelvis: Vector3Like) {
    const destination = this.recoveryDestination
    if (Math.hypot(destination.x - pelvis.x, destination.z - pelvis.z) > 0.24
      || !this.findRecovery(destination) || Math.abs(this.recoveryFeet.y - destination.y) > 0.04) return false
    return this.clearRecoveryPath(pelvis)
  }

  private clearRecoveryPath(pelvis: Vector3Like) {
    this.probeDirection.copy(this.recoveryFeet).y += 0.78
    this.probeDirection.sub(pelvis)
    const distance = this.probeDirection.length()
    if (distance < 0.001) return true
    this.recoveryRay.origin = this.probeStart.copy(pelvis)
    this.recoveryRay.dir = this.probeDirection.multiplyScalar(1 / distance)
    const hit = this.world.castRay(this.recoveryRay, distance, true,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, PLAYER_GROUPS, this.collider, this.body)
    return !hit
  }

  private findRecoveryNearby(pelvis: Vector3Like, trapped: boolean) {
    // A body wedged between the kitchen counter and stock can have no
    // standing room within 40 cm. Widen only the steering search. The
    // final get-up step stays capped at 24 cm and is rechecked every tick.
    for (const distance of trapped ? [.20, .40, .6, .82, 1] : [.20, .40]) {
      for (const direction of trapped ? ESCAPE_DIRECTIONS : RECOVERY_DIRECTIONS) {
        this.recoveryProbe.copy(pelvis).addScaledVector(direction, distance)
        // A body draped over a counter can be above the standing probe's
        // range. Steer towards a clear lower floor, never into a higher lip.
        // Include the 15 cm ray offset above a pelvis resting on the
        // 1.13 m counter. The capsule and get-up path must still be clear.
        if (!this.findRecovery(this.recoveryProbe, 1.35)
          || this.recoveryFeet.y > pelvis.y + 0.03 || trapped && !this.clearRecoveryPath(pelvis)) continue
        this.recoveryDestination.copy(this.recoveryFeet)
        return true
      }
    }
    return false
  }

  private findRecovery(origin: Vector3Like, depth = 0.94) {
    this.downRay.origin = this.probeStart.copy(origin).addScaledVector(this.downRay.dir, -0.15)
    const floor = this.world.castRayAndGetNormal(this.downRay, depth, true,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, PLAYER_GROUPS, this.collider, this.body)
    if (!floor || floor.normal.y < 0.68) return false
    this.recoveryFeet.copy(this.probeStart).addScaledVector(this.downRay.dir, floor.timeOfImpact - 0.018)
    // The two kinematic capsules ignore each other in the world query.
    // Reject occupied get-up spots so the nearby-floor search can pick
    // another one. The first fighter to start rising reserves the spot.
    if (this.opponent) for (const other of this.opponents ?? [this.opponent]) {
      const reserved = other.recoveryPosition ?? (other.hybrid?.mode ? null : other.position)
      if (reserved && Math.abs(reserved.y - this.recoveryFeet.y) < 1.45 &&
        Math.hypot(reserved.x - this.recoveryFeet.x, reserved.z - this.recoveryFeet.z) < 2 * (RADIUS + SKIN)) return false
    }
    this.probeDirection.copy(this.recoveryFeet).y += CENTER_ABOVE_FEET
    return !this.world.intersectionWithShape(this.probeDirection, ROTATION, this.collider.shape,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, PLAYER_GROUPS, this.collider, this.body)
  }

  private resumeCapsule(feet: Vector3Like, recovering: boolean) {
    this.hybrid?.stop()
    Object.assign(this.position, feet)
    Object.assign(this.previousPosition, feet)
    this.next.x = feet.x
    this.next.y = feet.y + CENTER_ABOVE_FEET
    this.next.z = feet.z
    this.body.setTranslation(this.next, true)
    this.body.setNextKinematicTranslation(this.next)
    this.body.setEnabled(true)
    this.velocityX = 0
    this.velocityZ = 0
    this.verticalSpeed = 0
    this.jumpBuffer = 0
    if (recovering) {
      this.grounded = true
      this.character.enableSnapToGround(GROUND_SNAP)
      this.usePropPush(true)
    }
  }

  private useHangingBody(active: boolean) {
    if (this.physicalHang === active) return
    this.physicalHang = active
    this.hangAcceleration.set(0, 0, 0)
    if (active) {
      this.hangEntryVelocity.copy(this.position).sub(this.previousPosition).multiplyScalar(1 / STEP_SECONDS)
      this.hangEntryVelocity.clampLength(0, HANG_TUNING.speedLimit)
      this.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true)
      this.collider.setFriction(0.04)
      this.collider.setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
      this.body.setLinvel(this.hangEntryVelocity, true)
      return
    }
    this.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true)
    this.body.setNextKinematicTranslation(this.body.translation())
    this.collider.setFriction(0.5)
    this.collider.setFrictionCombineRule(RAPIER.CoefficientCombineRule.Average)
  }

  private usePropPush(active: boolean) {
    if (active === this.assistsWithPropPush) return
    this.assistsWithPropPush = active
    this.character.setApplyImpulsesToDynamicBodies(active)
  }

  private turnToward(yaw: number, rate: number) {
    const error = yaw - this.heading
    const shortest = Math.atan2(Math.sin(error), Math.cos(error))
    const step = shortest * (1 - Math.exp(-12 * STEP_SECONDS))
    this.heading += MathUtils.clamp(step, -rate * STEP_SECONDS, rate * STEP_SECONDS)
  }

  private faceAnchors(left: SurfaceTarget | null, right: SurfaceTarget | null) {
    const anchor = left ?? right
    if (!anchor) return
    const targetX = right && left ? (right.point.x + left.point.x) * 0.5 : anchor.point.x
    const targetZ = right && left ? (right.point.z + left.point.z) * 0.5 : anchor.point.z
    const x = targetX - this.position.x
    const z = targetZ - this.position.z
    const intoFace = Math.hypot(anchor.normal.x, anchor.normal.z) > 0.3
    const toward = Math.atan2(x, z)
    // On the way across, the hands pass behind the hips. Turning to face
    // them would spin the character back towards the drop.
    if (intoFace && this.hang.ledgePhase) {
      this.turnToward(Math.atan2(-anchor.normal.x, -anchor.normal.z), ANCHOR_TURN_RATE)
      return
    }
    if (!intoFace) {
      if (Math.hypot(x, z) > 0.16) this.turnToward(toward, ANCHOR_TURN_RATE)
      return
    }
    const wall = Math.atan2(-anchor.normal.x, -anchor.normal.z)
    const offset = MathUtils.euclideanModulo(toward - wall + Math.PI, 2 * Math.PI) - Math.PI
    this.turnToward(wall + MathUtils.clamp(offset, -0.85, 0.85), ANCHOR_TURN_RATE)
  }

  private readonly checkLedgePath = (start: Vector3Like, raised: Vector3, landing: Vector3, deck: GrabbableSurface) => {
    if (!this.clearSegment(start, raised) || !this.clearSegment(raised, landing)) return false
    return this.deckBelow(landing, deck, 0.2)
  }

  private deckBelow(feet: Vector3Like, deck: GrabbableSurface, distance: number, movement?: Vector3Like) {
    this.probeStart.copy(feet).addScaledVector(this.downRay.dir, -0.03)
    if (movement) this.probeStart.add(movement)
    this.downRay.origin = this.probeStart
    const floor = this.world.castRay(this.downRay, distance, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      PLAYER_GROUPS, this.collider, this.body)
    return floor?.collider.handle === deck.collider.handle
  }

  private clearSegment(start: Vector3Like, end: Vector3Like) {
    this.probeDirection.copy(end).sub(start)
    const distance = this.probeDirection.length()
    if (distance < 0.001) return true
    this.probeStart.copy(start)
    this.probeStart.y += CENTER_ABOVE_FEET
    const hit = this.world.castShape(this.probeStart, ROTATION, this.probeDirection.multiplyScalar(1 / distance),
      this.collider.shape, 0.012, distance, false, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      PLAYER_GROUPS, this.collider, this.body)
    return !hit
  }

  private moveCapsule(desired: RAPIER.Vector, stepLow = false) {
    if (stepLow !== this.character.autostepEnabled()) {
      if (stepLow) this.character.enableAutostep(0.43, 0.27, false)
      else this.character.disableAutostep()
    }
    // On a second step attempt give the capsule 1 mm of separation. The
    // default nudge can leave it repeatedly catching the same triangle edge.
    const retryStep = stepLow && this.collisionBlocked
    const nudge = retryStep ? this.character.normalNudgeFactor() : 0
    if (retryStep) this.character.setNormalNudgeFactor(0.001)
    this.character.computeColliderMovement(this.collider, desired, undefined, PLAYER_GROUPS)
    if (retryStep) this.character.setNormalNudgeFactor(nudge)
    const movement = this.character.computedMovement()
    const position = this.body.translation()
    this.next.x = position.x + movement.x
    this.next.y = position.y + movement.y
    this.next.z = position.z + movement.z
    this.body.setNextKinematicTranslation(this.next)
    this.speed = Math.hypot(movement.x, movement.z) / STEP_SECONDS
    this.bodyVerticalVelocity = movement.y / STEP_SECONDS
    this.collisionBlocked = Math.hypot(desired.x - movement.x, desired.z - movement.z) > 0.005
      || (desired.y > 0.003 && desired.y - movement.y > 0.004)
    return movement
  }

  capturePosition() {
    this.priorVelocity.copy(this.resolvedVelocity)
    this.readBody()
    this.resolvedVelocity.subVectors(this.position, this.previousPosition).multiplyScalar(1 / STEP_SECONDS)
    this.resolvedAcceleration.subVectors(this.resolvedVelocity, this.priorVelocity)
      .multiplyScalar(1 / STEP_SECONDS).setY(0).clampLength(0, 26)
    this.landing *= Math.exp(-10 * STEP_SECONDS)
    if (this.grounded && !this.trackedGround && !this.hang.count) {
      this.landing = MathUtils.smoothstep(-this.priorVelocity.y, 0.8, JUMP_SPEED)
    }
    this.trackedGround = this.grounded
  }

  private readBody() {
    Object.assign(this.previousPosition, this.position)
    if (this.hybrid?.mode) {
      this.hybrid.readPosition()
      Object.assign(this.position, this.hybrid.feet)
      const velocity = this.hybrid.velocity
      this.hangAcceleration.copy(velocity).sub(this.hang.velocity).multiplyScalar(1 / STEP_SECONDS).clampLength(0, 16)
      this.hang.velocity.copy(velocity)
      this.speed = Math.hypot(velocity.x, velocity.z)
      this.bodyVerticalVelocity = velocity.y
      this.grounded = false
      this.support = this.hybrid.mode === 'Hanging' ? 'Suspended' : 'Airborne'
      return
    }
    const { x, y, z } = this.body.translation()
    this.position.x = x
    this.position.y = y - CENTER_ABOVE_FEET
    this.position.z = z
    if (this.physicalHang) {
      const velocity = this.body.linvel()
      this.hangAcceleration.copy(velocity).sub(this.hang.velocity).multiplyScalar(1 / STEP_SECONDS).clampLength(0, 16)
      this.hang.velocity.copy(velocity)
      this.speed = Math.hypot(velocity.x, velocity.z)
      this.bodyVerticalVelocity = velocity.y
      this.downRay.origin = this.probeStart.set(x, this.position.y + 0.045, z)
      const floor = this.world.castRayAndGetNormal(this.downRay, 0.075, true,
        RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, PLAYER_GROUPS, this.collider, this.body)
      this.grounded = velocity.y < 0.16 && Boolean(floor && floor.normal.y > 0.65)
      this.support = this.grounded ? 'Braced' : 'Suspended'
      this.collisionBlocked = false
    }
  }

  needsReset() {
    const { x, y, z } = this.position
    return y < -5 || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)
  }

  plantForDodge() {
    // Replace locomotion only. Wind and external impacts still go through the capsule.
    this.velocityX = this.velocityZ = this.jumpBuffer = 0
  }

  reset() {
    this.wet = false
    this.externalVelocity.setScalar(0)
    this.recoveryLock = 0
    this.reaching = this.reeling = false
    this.windVelocity.setScalar(0)
    this.liftedByWind = false
    this.hybrid?.stop()
    this.body.setEnabled(true)
    this.useHangingBody(false)
    this.hang.clear()
    this.character.enableSnapToGround(GROUND_SNAP)
    this.usePropPush(true)
    this.next.x = this.spawn.x
    this.next.y = CENTER_ABOVE_FEET + this.spawn.y
    this.next.z = this.spawn.z
    this.body.setTranslation(this.next, true)
    this.body.setNextKinematicTranslation(this.next)
    this.capturePosition()
    Object.assign(this.previousPosition, this.position)
    this.velocityX = 0
    this.velocityZ = 0
    this.verticalSpeed = 0
    this.jumpBuffer = 0
    this.heading = this.previousHeading = this.spawn.heading
    this.impacts.clear()
    this.resolvedAcceleration.setScalar(0)
    this.resolvedVelocity.setScalar(0)
    this.trackedGround = false
    this.landing = 0
    this.grounded = false
    this.support = 'Airborne'
    this.speed = 0
    this.accelerationX = 0
    this.accelerationZ = 0
    this.sprinting = false
    this.bodyVerticalVelocity = 0
    this.collisionBlocked = false
  }
}
