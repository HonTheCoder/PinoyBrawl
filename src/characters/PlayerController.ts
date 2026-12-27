import RAPIER from '@dimforge/rapier3d-compat'
import { GRAVITY, PLAYER_GROUPS, STEP_SECONDS } from '../physics/playgroundPhysics.ts'
import type { PlayerInput } from '../input/PlaygroundInput.ts'

export const WALK_SPEED = 3.8
export const SPRINT_SPEED = 5.8
const RADIUS = 0.32
const HALF_SEGMENT = 0.58
const SKIN = 0.02
const CENTER_ABOVE_FEET = HALF_SEGMENT + RADIUS + SKIN
const JUMP_SPEED = Math.sqrt(2 * -GRAVITY * 0.9)
const JUMP_BUFFER_SECONDS = 0.12

function moveToward(current: number, target: number, limit: number) {
  return current + Math.max(-limit, Math.min(limit, target - current))
}

export class PlayerController {
  private readonly body: RAPIER.RigidBody
  private readonly collider: RAPIER.Collider
  private readonly character: RAPIER.KinematicCharacterController
  private readonly desired = { x: 0, y: 0, z: 0 }
  private readonly next = { x: 0, y: 0, z: 0 }
  private velocityX = 0
  private velocityZ = 0
  private verticalSpeed = 0
  private jumpBuffer = 0

  readonly position = { x: 0, y: 0.05, z: 0 }
  readonly previousPosition = { ...this.position }
  heading = 0
  previousHeading = 0
  grounded = false
  speed = 0
  accelerationX = 0
  accelerationZ = 0
  sprinting = false

  constructor(world: RAPIER.World) {
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, CENTER_ABOVE_FEET + this.position.y, 0),
    )
    this.collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(HALF_SEGMENT, RADIUS).setCollisionGroups(PLAYER_GROUPS),
      this.body,
    )
    this.character = world.createCharacterController(SKIN)
    this.character.enableSnapToGround(0.14)
    this.character.setApplyImpulsesToDynamicBodies(true)
    this.character.setCharacterMass(65)
  }

  move(input: PlayerInput, cameraYaw: number) {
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
    const acceleration = (moving ? 22 : 26) * (this.grounded ? 1 : 0.4)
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

    this.desired.x = this.velocityX * dt
    this.desired.y = this.verticalSpeed * dt
    this.desired.z = this.velocityZ * dt
    this.character.computeColliderMovement(this.collider, this.desired, undefined, PLAYER_GROUPS)
    const movement = this.character.computedMovement()
    this.grounded = this.verticalSpeed <= 0 && this.character.computedGrounded()
    if (this.grounded || (this.verticalSpeed > 0 && movement.y < this.desired.y - 0.001)) {
      this.verticalSpeed = 0
    }
    const position = this.body.translation()
    this.next.x = position.x + movement.x
    this.next.y = position.y + movement.y
    this.next.z = position.z + movement.z
    this.body.setNextKinematicTranslation(this.next)

    this.speed = Math.hypot(movement.x, movement.z) / dt
    this.previousHeading = this.heading
    if (this.speed > 0.15) {
      const angle = Math.atan2(movement.x, movement.z) - this.heading
      this.heading += Math.atan2(Math.sin(angle), Math.cos(angle)) * (1 - Math.exp(-14 * dt))
    }
  }

  capturePosition() {
    Object.assign(this.previousPosition, this.position)
    const { x, y, z } = this.body.translation()
    this.position.x = x
    this.position.y = y - CENTER_ABOVE_FEET
    this.position.z = z
  }
}
