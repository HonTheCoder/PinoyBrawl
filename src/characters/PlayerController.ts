import RAPIER from '@dimforge/rapier3d-compat'
import { MathUtils, Vector3 } from 'three'
import type { Vector3Like } from 'three'
import { GRAVITY, PLAYER_GROUPS, STEP_SECONDS } from '../physics/playgroundPhysics.ts'
import type { GrabbableSurface } from '../physics/playgroundPhysics.ts'
import type { PlayerInput } from '../input/PlaygroundInput.ts'
import type { SurfaceTarget } from '../interactions/PropTargeting.ts'
import { HANG_TUNING, SurfaceHang } from './SurfaceHang.ts'

export const WALK_SPEED = 3.8
export const SPRINT_SPEED = 5.8
const RADIUS = 0.32
const HALF_SEGMENT = 0.58
const SKIN = 0.02
const CENTER_ABOVE_FEET = HALF_SEGMENT + RADIUS + SKIN
const SPAWN_Y = 0.05
const GRAB_REACTION_MOBILITY = 0.005
const JUMP_SPEED = Math.sqrt(2 * -GRAVITY * 0.9)
const JUMP_BUFFER_SECONDS = 0.12
const GROUND_SNAP = 0.14
const AIM_TURN_RATE = 5
const ANCHOR_TURN_RATE = 2.8
const ROTATION = { x: 0, y: 0, z: 0, w: 1 }

export type ManualFacing = { active: boolean; pairedMass: number; carrying?: boolean }

function moveToward(current: number, target: number, limit: number) {
  return current + Math.max(-limit, Math.min(limit, target - current))
}

export class PlayerController {
  private readonly body: RAPIER.RigidBody
  private readonly collider: RAPIER.Collider
  private readonly character: RAPIER.KinematicCharacterController
  private readonly world: RAPIER.World
  private readonly probeStart = new Vector3()
  private readonly probeDirection = new Vector3()
  private readonly downRay = new RAPIER.Ray(new Vector3(), { x: 0, y: -1, z: 0 })
  private readonly desired = { x: 0, y: 0, z: 0 }
  private readonly next = { x: 0, y: 0, z: 0 }
  private velocityX = 0
  private velocityZ = 0
  private verticalSpeed = 0
  private jumpBuffer = 0
  private assistsWithPropPush = true
  readonly hang = new SurfaceHang()

  readonly position = { x: 0, y: SPAWN_Y, z: 0 }
  readonly previousPosition = { ...this.position }
  heading = 0
  previousHeading = 0
  grounded = false
  support: 'Grounded' | 'Airborne' | 'Braced' | 'Suspended' | 'On ledge' = 'Airborne'
  speed = 0
  accelerationX = 0
  accelerationZ = 0
  sprinting = false
  bodyVerticalVelocity = 0
  collisionBlocked = false

  constructor(world: RAPIER.World) {
    this.world = world
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, CENTER_ABOVE_FEET + this.position.y, 0),
    )
    this.collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(HALF_SEGMENT, RADIUS).setCollisionGroups(PLAYER_GROUPS),
      this.body,
    )
    this.character = world.createCharacterController(SKIN)
    this.character.enableSnapToGround(GROUND_SNAP)
    this.character.setApplyImpulsesToDynamicBodies(true)
    this.character.setCharacterMass(HANG_TUNING.mass)
  }

  move(input: PlayerInput, cameraYaw: number, grabReaction: RAPIER.Vector,
    leftAnchor: SurfaceTarget | null = null, rightAnchor: SurfaceTarget | null = null,
    aimElevation = 0, limitTravel?: (movement: RAPIER.Vector) => void, facing?: ManualFacing) {
    this.previousHeading = this.heading
    this.usePropPush(!leftAnchor && !rightAnchor && !facing?.carrying)
    if (leftAnchor || rightAnchor) {
      if (!this.hang.count) {
        this.character.disableSnapToGround()
      }
      this.faceAnchors(leftAnchor, rightAnchor)
      const desired = this.hang.move(input, cameraYaw, aimElevation, this, leftAnchor, rightAnchor, this.checkLedgePath)
      const applied = this.moveCapsule(desired)
      this.hang.accept(applied)
      const touchingGround = applied.y <= 0 && this.character.computedGrounded()
      const transferring = this.hang.ledgePhase === 'Rising' || this.hang.ledgePhase === 'Crossing'
      this.grounded = touchingGround && !transferring
      this.support = this.grounded ? this.hang.ledgePhase === 'Standing' ? 'On ledge' : 'Braced' : 'Suspended'
      this.sprinting = false
      this.accelerationX = 0
      this.accelerationZ = 0
      return
    }
    if (this.hang.count) {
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
    this.sprinting = input.sprint && moving
    const targetSpeed = this.sprinting ? SPRINT_SPEED : WALK_SPEED
    const targetX = (input.forward * sin - input.right * cos) * targetSpeed / magnitude
    const targetZ = (input.forward * cos + input.right * sin) * targetSpeed / magnitude
    const deltaX = targetX - this.velocityX
    const deltaZ = targetZ - this.velocityZ
    const change = Math.hypot(deltaX, deltaZ)
    const heavy = MathUtils.smoothstep(facing?.pairedMass ?? 0, 25, 75)
    const acceleration = (moving ? 22 : 26) * (this.grounded ? 1 : 0.4) * (1 - 0.42 * heavy)
    const fraction = change > 0 ? Math.min(1, acceleration * dt / change) : 0
    this.accelerationX = moveToward(this.accelerationX, deltaX * fraction / dt, 180 * dt)
    this.accelerationZ = moveToward(this.accelerationZ, deltaZ * fraction / dt, 180 * dt)
    this.velocityX += deltaX * fraction
    this.velocityZ += deltaZ * fraction

    this.jumpBuffer = input.jump ? JUMP_BUFFER_SECONDS : Math.max(0, this.jumpBuffer - dt)
    if (this.grounded && this.jumpBuffer > 0) {
      this.verticalSpeed = JUMP_SPEED
      this.jumpBuffer = 0
    } else {
      this.verticalSpeed += GRAVITY * dt
    }

    this.desired.x = (this.velocityX + grabReaction.x * GRAB_REACTION_MOBILITY) * dt
    this.desired.y = this.verticalSpeed * dt
    this.desired.z = (this.velocityZ + grabReaction.z * GRAB_REACTION_MOBILITY) * dt
    limitTravel?.(this.desired)
    const movement = this.moveCapsule(this.desired)
    this.grounded = this.verticalSpeed <= 0 && this.character.computedGrounded()
    this.support = this.grounded ? 'Grounded' : 'Airborne'
    if (this.grounded || (this.verticalSpeed > 0 && movement.y < this.desired.y - 0.001)) {
      this.verticalSpeed = 0
    }
    if (facing?.active) {
      this.turnToward(cameraYaw, AIM_TURN_RATE * (1 - 0.42 * heavy))
    } else if (this.speed > 0.15 && (moving || Math.hypot(this.velocityX, this.velocityZ) > 0.15)) {
      const angle = Math.atan2(movement.x, movement.z) - this.heading
      this.heading += Math.atan2(Math.sin(angle), Math.cos(angle)) * (1 - Math.exp(-14 * dt))
    }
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
    if (!intoFace || this.hang.ledgePhase === 'Standing') {
      if (Math.hypot(x, z) > 0.16) this.turnToward(toward, ANCHOR_TURN_RATE)
      return
    }
    const wall = Math.atan2(-anchor.normal.x, -anchor.normal.z)
    const offset = MathUtils.euclideanModulo(toward - wall + Math.PI, 2 * Math.PI) - Math.PI
    this.turnToward(wall + MathUtils.clamp(offset, -0.85, 0.85), ANCHOR_TURN_RATE)
  }

  private readonly checkLedgePath = (start: Vector3Like, raised: Vector3, landing: Vector3, deck: GrabbableSurface) => {
    if (!this.clearSegment(start, raised) || !this.clearSegment(raised, landing)) return false
    this.probeStart.copy(landing).addScaledVector(this.downRay.dir, -0.03)
    this.downRay.origin = this.probeStart
    const floor = this.world.castRay(this.downRay, 0.2, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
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

  private moveCapsule(desired: RAPIER.Vector) {
    this.character.computeColliderMovement(this.collider, desired, undefined, PLAYER_GROUPS)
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
    Object.assign(this.previousPosition, this.position)
    const { x, y, z } = this.body.translation()
    this.position.x = x
    this.position.y = y - CENTER_ABOVE_FEET
    this.position.z = z
  }

  needsReset() {
    const { x, y, z } = this.position
    return y < -5 || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)
  }

  reset() {
    this.hang.clear()
    this.character.enableSnapToGround(GROUND_SNAP)
    this.usePropPush(true)
    this.next.x = 0
    this.next.y = CENTER_ABOVE_FEET + SPAWN_Y
    this.next.z = 0
    this.body.setTranslation(this.next, true)
    this.body.setNextKinematicTranslation(this.next)
    this.capturePosition()
    Object.assign(this.previousPosition, this.position)
    this.velocityX = 0
    this.velocityZ = 0
    this.verticalSpeed = 0
    this.jumpBuffer = 0
    this.heading = 0
    this.previousHeading = 0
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
