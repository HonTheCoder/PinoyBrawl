import RAPIER from '@dimforge/rapier3d-compat'
import { MathUtils, Quaternion, Vector3 } from 'three'
import type { Vector3Like } from 'three'
import { LEFT_GRAB, RIGHT_GRAB } from '../input/PlaygroundInput.ts'
import type { CarryInput } from '../input/PlaygroundInput.ts'
import { applyPropImpulse, GRAVITY, PROP_MOTION_QUERY_GROUPS, STEP_SECONDS } from '../physics/playgroundPhysics.ts'
import type { GrabbableProp } from '../physics/playgroundPhysics.ts'
import { CARRY_TUNING as tuning, isCarryable, weightForMass } from './carryTuning.ts'
import type { WeightTuning } from './carryTuning.ts'
import { EYE_HEIGHT, limitMagnitude, PropTargeting, shoulderOrigin, validProp } from './PropTargeting.ts'
import type { GrabTarget, InteractionPose } from './PropTargeting.ts'

export type CarryState = {
  prop: GrabbableProp | null
  weight: string | null
  charge: number
  ready: boolean
  obstructed: boolean
  releaseReason: string | null
  targetError: number
  appliedForce: number
  angularSpeed: number
}

class CarryHand {
  readonly origin = new Vector3()
  readonly point = new Vector3()
  readonly localPoint = new Vector3()
  target: GrabTarget | null = null
  readonly mask: number
  readonly side: number

  constructor(mask: number, side: number) {
    this.mask = mask
    this.side = side
  }
}

function chargeAt(seconds: number) {
  return MathUtils.clamp((seconds - tuning.holdThreshold) / (tuning.maxChargeTime - tuning.holdThreshold), 0, 1)
}

export class PropCarry {
  readonly state: CarryState = {
    prop: null, weight: null, charge: 0, ready: false, obstructed: false, releaseReason: null,
    targetError: 0, appliedForce: 0, angularSpeed: 0,
  }
  heading = 0
  private turnRate = 0
  private skipRelease = false
  private readonly hands = [new CarryHand(LEFT_GRAB, 1), new CarryHand(RIGHT_GRAB, -1)]
  private readonly world: RAPIER.World
  private readonly props: readonly GrabbableProp[]
  private readonly targeting: PropTargeting
  private readonly eye = new Vector3()
  private readonly handProbe = new Vector3()
  private readonly offset = new Vector3()
  private readonly offsetDelta = new Vector3()
  private readonly offsetVelocity = new Vector3()
  private readonly followVelocity = new Vector3()
  private readonly goal = new Vector3()
  private readonly goalVelocity = new Vector3()
  private readonly direction = new Vector3()
  private readonly force = new Vector3()
  private readonly propVelocity = new Vector3()
  private readonly torque = new Vector3()
  private readonly angularAcceleration = new Vector3()
  private readonly rotation = new Quaternion()
  private readonly followOffset = new Vector3()

  constructor(world: RAPIER.World, props: readonly GrabbableProp[]) {
    this.world = world
    this.props = props
    this.targeting = new PropTargeting(world)
  }

  get reservedHands() {
    return this.state.prop ? tuning.hands : 0
  }

  get leftTarget() {
    return this.hands[0].target
  }

  get rightTarget() {
    return this.hands[1].target
  }

  cancel(reason = 'Session ended') {
    this.release(reason)
    this.skipRelease = false
  }

  step(input: CarryInput, active: boolean, occupiedHands: number, player: InteractionPose, aim: Vector3Like,
    interruption?: string) {
    if (!active || input.cancelled) {
      this.cancel(interruption ?? (!active ? 'Pointer lock lost' : 'Carry input interrupted'))
      return
    }
    const released = input.releasedSeconds
    const prop = this.state.prop
    if (!prop) {
      if (released === null) return
      if (this.skipRelease) {
        this.skipRelease = false
        return
      }
      if (released < tuning.holdThreshold && !(occupiedHands & tuning.hands)) this.pickup(player, aim)
      return
    }

    const mass = this.mass(prop)
    if (!mass) {
      this.interrupt(input, validProp(prop) ? 'Prop is no longer carryable' : 'Prop removed or disabled')
      return
    }

    const weight = weightForMass(mass)
    const yaw = Math.atan2(aim.x, aim.z)
    const turnError = MathUtils.euclideanModulo(yaw - this.heading + Math.PI, 2 * Math.PI) - Math.PI
    const turnGoal = MathUtils.clamp(turnError * 5, -weight.turnRate, weight.turnRate)
    const turnStep = weight.turnAcceleration * STEP_SECONDS
    this.turnRate += MathUtils.clamp(turnGoal - this.turnRate, -turnStep, turnStep)
    this.heading += this.turnRate * STEP_SECONDS
    if (released !== null) {
      this.release(released < tuning.holdThreshold ? 'Dropped with F' : 'Thrown with F')
      if (released >= tuning.holdThreshold) this.state.releaseReason = this.throwProp(prop, mass, chargeAt(released), player, aim)
      return
    }

    this.setOrigins(player.position, this.heading)
    this.state.obstructed = !this.updateHandTargets(prop)
    this.state.ready = input.heldSeconds !== null && input.heldSeconds >= tuning.holdThreshold
    this.state.charge = chargeAt(input.heldSeconds ?? 0)
    const turning = MathUtils.smoothstep(Math.abs(this.turnRate) / weight.turnRate, 0.28, 0.95)
    const height = MathUtils.clamp(tuning.baseHeight + aim.y * tuning.pitchHeight - turning * tuning.turnSag,
      tuning.minHeight, tuning.maxHeight)
    const reach = tuning.forwardOffset - turning * tuning.turnTuck
    this.offsetDelta.set(Math.sin(this.heading) * reach, height, Math.cos(this.heading) * reach)
      .sub(this.offset).multiplyScalar(7)
    limitMagnitude(this.offsetDelta, weight.goalSpeed)
    this.offsetDelta.sub(this.offsetVelocity)
    limitMagnitude(this.offsetDelta, weight.goalAcceleration * STEP_SECONDS)
    this.offsetVelocity.add(this.offsetDelta)
    this.offset.addScaledVector(this.offsetVelocity, STEP_SECONDS)

    this.goal.copy(player.position).add(this.offset)
    this.offsetDelta.copy(player.position).sub(player.previousPosition).multiplyScalar(1 / STEP_SECONDS)
    limitMagnitude(this.offsetDelta, tuning.maxGoalSpeed)
    this.offsetDelta.sub(this.followVelocity)
    limitMagnitude(this.offsetDelta, weight.followAcceleration * STEP_SECONDS)
    this.followVelocity.add(this.offsetDelta)
    this.goalVelocity.copy(this.followVelocity).addScaledVector(this.offsetVelocity, tuning.swingLead)
    limitMagnitude(this.goalVelocity, tuning.maxGoalSpeed)
    if (!this.drive(prop, mass, weight, turning)) this.interrupt(input, 'Carry physics rejected the drive')
  }

  limitTravel(player: Vector3Like, movement: RAPIER.Vector) {
    const prop = this.state.prop
    if (!prop || !validProp(prop)) return
    this.followOffset.copy(player).sub(prop.body.worldCom()).setY(0)
    const distance = this.followOffset.length()
    if (distance <= tuning.followSoftDistance) return
    this.followOffset.multiplyScalar(1 / distance)
    const outward = Math.max(0, movement.x * this.followOffset.x + movement.z * this.followOffset.z)
    const restraint = MathUtils.smoothstep(distance, tuning.followSoftDistance, tuning.followHardDistance)
    movement.x -= this.followOffset.x * outward * restraint
    movement.z -= this.followOffset.z * outward * restraint
  }

  private mass(prop: GrabbableProp) {
    if (!validProp(prop)) return 0
    const mass = prop.body.mass()
    return isCarryable(prop, mass) ? mass : 0
  }

  private setOrigins(position: Vector3Like, yaw: number) {
    this.eye.set(position.x, position.y + EYE_HEIGHT, position.z)
    for (const hand of this.hands) shoulderOrigin(hand.origin, position, yaw, hand.side)
  }

  private pickup(player: InteractionPose, aim: Vector3Like) {
    this.setOrigins(player.position, player.heading)
    let selected: GrabbableProp | null = null
    let bestScore = -Infinity
    for (const prop of this.props) {
      if (!this.mass(prop)) continue
      let score = 0
      for (const hand of this.hands) {
        if (!(tuning.hands & hand.mask)) continue
        const point = this.targeting.reachable(prop, hand.origin, this.eye, tuning.reach)
        score += point ? this.targeting.score(point, hand.origin, this.eye, aim) : -Infinity
      }
      if (score <= bestScore) continue
      bestScore = score
      selected = prop
    }
    if (!selected) return
    this.heading = player.heading
    if (!this.updateHandTargets(selected)) {
      this.release('Pickup contact unavailable')
      return
    }
    this.state.prop = selected
    this.state.weight = weightForMass(selected.body.mass()).label
    this.state.releaseReason = null
    this.offset.copy(selected.body.worldCom()).sub(player.position)
    this.offsetVelocity.set(0, 0, 0)
    this.followVelocity.copy(player.position).sub(player.previousPosition).multiplyScalar(1 / STEP_SECONDS)
    limitMagnitude(this.followVelocity, tuning.maxGoalSpeed)
    this.turnRate = 0
  }

  private updateHandTargets(prop: GrabbableProp) {
    const { body } = prop
    this.rotation.copy(body.rotation()).invert()
    const position = body.translation()
    const gripHeight = body.worldCom().y + tuning.handContactHeight
    let allReachable = true
    for (const hand of this.hands) {
      if (!(tuning.hands & hand.mask)) continue
      const spread = hand.side * tuning.handProbeSpread
      this.handProbe.set(hand.origin.x + Math.cos(this.heading) * spread, gripHeight,
        hand.origin.z - Math.sin(this.heading) * spread)
      const projected = prop.collider.projectPoint(this.handProbe, false)?.point
      const point = projected && hand.origin.distanceTo(projected) <= tuning.reach
        && this.targeting.visible(hand.origin, projected, prop) && this.targeting.visible(this.eye, projected, prop)
        ? projected : this.targeting.reachable(prop, hand.origin, this.eye, tuning.reach)
      if (!point) {
        allReachable = false
        continue
      }
      hand.point.copy(point)
      hand.localPoint.copy(point).sub(position).applyQuaternion(this.rotation)
      hand.target = { prop, point: hand.point, localPoint: hand.localPoint }
    }
    return allReachable
  }

  private sweep(prop: GrabbableProp, direction: Vector3, distance: number) {
    const { body, collider } = prop
    return this.world.castShape(collider.translation(), collider.rotation(), direction, collider.shape,
      tuning.sweepClearance, distance, false, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      PROP_MOTION_QUERY_GROUPS, undefined, body)
  }

  private drive(prop: GrabbableProp, mass: number, weight: WeightTuning, turning: number) {
    const { body } = prop
    const center = body.worldCom()
    this.direction.copy(this.goal).sub(center)
    const distance = this.direction.length()
    this.state.targetError = distance
    if (distance > 0.001) {
      this.direction.multiplyScalar(1 / distance)
      const hit = this.sweep(prop, this.direction, distance)
      if (hit) {
        this.state.obstructed = true
        this.goal.copy(center).addScaledVector(this.direction, hit.time_of_impact)
        const towardBlock = Math.max(0, this.goalVelocity.dot(this.direction))
        this.goalVelocity.addScaledVector(this.direction, -towardBlock)
      }
    }
    this.propVelocity.copy(body.linvel())
    this.force.copy(this.goal).sub(center).multiplyScalar(weight.springFrequency ** 2)
      .addScaledVector(this.goalVelocity.sub(this.propVelocity), 2 * weight.springFrequency * tuning.dampingRatio)
    const speed = this.propVelocity.length()
    if (speed > tuning.maxDrivenSpeed - weight.netAcceleration * STEP_SECONDS) {
      this.direction.copy(this.propVelocity).multiplyScalar(1 / speed)
      const along = this.force.dot(this.direction)
      const limit = Math.max(-weight.netAcceleration, (tuning.maxDrivenSpeed - speed) / STEP_SECONDS)
      if (along > limit) this.force.addScaledVector(this.direction, limit - along)
    }
    limitMagnitude(this.force, weight.netAcceleration)
    const support = MathUtils.lerp(tuning.gravitySupport, tuning.turningGravitySupport, turning)
    this.force.y -= GRAVITY * support
    limitMagnitude(this.force.multiplyScalar(mass), tuning.maxForce)
    this.state.appliedForce = this.force.length()
    const spin = body.angvel()
    this.state.angularSpeed = Math.hypot(spin.x, spin.y, spin.z)
    this.angularAcceleration.copy(spin).multiplyScalar(-weight.angularDamping)
    const { x, y, z } = limitMagnitude(this.angularAcceleration, weight.angularAcceleration)
    const inertia = body.effectiveAngularInertia()
    this.torque.set(inertia.m11 * x + inertia.m12 * y + inertia.m13 * z,
      inertia.m21 * x + inertia.m22 * y + inertia.m23 * z,
      inertia.m31 * x + inertia.m32 * y + inertia.m33 * z)
    limitMagnitude(this.torque, tuning.maxTorque)
    if (!Number.isFinite(this.force.lengthSq()) || !Number.isFinite(this.torque.lengthSq())) return false
    if (!applyPropImpulse(prop, this.force.multiplyScalar(STEP_SECONDS))) return false
    try {
      body.applyTorqueImpulse(this.torque.multiplyScalar(STEP_SECONDS), true)
      return true
    } catch {
      return false
    }
  }

  private throwProp(prop: GrabbableProp, mass: number, charge: number, player: InteractionPose, aim: Vector3Like) {
    const pitch = MathUtils.clamp(Math.asin(MathUtils.clamp(aim.y, -1, 1)) + tuning.throwLift,
      tuning.minThrowPitch, tuning.maxThrowPitch)
    const yaw = Math.atan2(aim.x, aim.z)
    this.direction.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
    const weight = weightForMass(mass)
    const speed = MathUtils.lerp(weight.minimumThrowSpeed, weight.fullThrowSpeed, charge)
    this.goalVelocity.copy(player.position).sub(player.previousPosition).multiplyScalar(tuning.momentumShare / STEP_SECONDS)
    limitMagnitude(this.goalVelocity, tuning.maxInheritedSpeed)
    this.goalVelocity.addScaledVector(this.direction, speed)
    limitMagnitude(this.goalVelocity, tuning.maxLaunchSpeed)
    this.direction.copy(this.goalVelocity).normalize()
    if (this.sweep(prop, this.direction, tuning.throwClearance)) return 'Dropped: throw path blocked'

    const impulse = this.goalVelocity.sub(prop.body.linvel()).multiplyScalar(mass)
    limitMagnitude(impulse, Math.min(tuning.maxThrowImpulse, mass * tuning.maxThrowVelocityChange))
    return applyPropImpulse(prop, impulse) ? 'Thrown with F' : 'Dropped: throw impulse rejected'
  }

  private interrupt(input: CarryInput, reason: string) {
    this.release(reason)
    this.skipRelease = input.heldSeconds !== null
  }

  private release(reason: string) {
    if (this.state.prop) this.state.releaseReason = reason
    this.state.prop = null
    this.state.weight = null
    this.state.charge = 0
    this.state.ready = false
    this.state.obstructed = false
    this.state.targetError = 0
    this.state.appliedForce = 0
    this.state.angularSpeed = 0
    this.turnRate = 0
    for (const hand of this.hands) hand.target = null
  }
}
