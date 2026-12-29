import RAPIER from '@dimforge/rapier3d-compat'
import { MathUtils, Quaternion, Vector3 } from 'three'
import type { Vector3Like } from 'three'
import { LEFT_GRAB, RIGHT_GRAB } from '../input/PlaygroundInput.ts'
import type { CarryInput } from '../input/PlaygroundInput.ts'
import { applyPropImpulse, GRAVITY, MELEE_GROUPS, PROP_GROUPS, PROP_MOTION_QUERY_GROUPS, STEP_SECONDS } from '../physics/playgroundPhysics.ts'
import type { GrabbableProp } from '../physics/playgroundPhysics.ts'
import { CARRY_TUNING as tuning, isCarryable, weightForMass } from './carryTuning.ts'
import type { WeightTuning } from './carryTuning.ts'
import { closestContact, EYE_HEIGHT, SHOULDER_HEIGHT, SHOULDER_OFFSET, limitMagnitude, pickupDip, PropTargeting, shoulderOrigin, validProp } from './PropTargeting.ts'
import type { ArmProfile, GrabTarget, InteractionPose } from './PropTargeting.ts'

export type CarryState = {
  prop: GrabbableProp | null
  weight: string | null
  charge: number
  ready: boolean
  obstructed: boolean
  releaseReason: string | null
  releaseSource: 'Input' | 'Player' | 'Physics' | 'Session' | null
  attachmentId: number | null
  capturePaused: boolean
  handStatus: number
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
  private readonly session: CarryState = {
    prop: null, weight: null, charge: 0, ready: false, obstructed: false, releaseReason: null,
    releaseSource: null, attachmentId: null, capturePaused: false, handStatus: 0,
    targetError: 0, appliedForce: 0, angularSpeed: 0,
  }
  readonly state: Readonly<CarryState> = this.session
  // Signed lateral path, in radians, supplied by the committed swing.
  swing = 0
  swingPhase = 0
  throwBlocked = false
  opponent?: RAPIER.RigidBody
  heading = 0
  private driveHeading = 0
  private nextAttachment = 1
  private turnRate = 0
  private skipRelease = false
  private snagTicks = 0
  private readonly arms?: ArmProfile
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
  private readonly handle = new Vector3()
  private lastPitch = 0
  private readonly gripOffset = new Vector3()
  private drawTicks = 0
  private readonly blade = new Vector3()
  private readonly rotation = new Quaternion()
  private readonly followOffset = new Vector3()
  private readonly previewRay = new RAPIER.Ray(new Vector3(), new Vector3())
  private readonly previewDelta = new Vector3()

  constructor(world: RAPIER.World, props: readonly GrabbableProp[], arms?: ArmProfile) {
    this.arms = arms
    this.world = world
    this.props = props
    this.targeting = new PropTargeting(world)
  }

  get reservedHands() {
    const prop = this.session.prop
    return !prop ? 0 : this.singleHand(prop) ? RIGHT_GRAB : tuning.hands
  }

  private singleHand(prop: GrabbableProp) {
    return !!prop.weapon
  }

  get meleeOnly() {
    return this.session.prop?.weapon === 'walis' || this.session.prop?.weapon === 'plank'
  }

  get leftTarget() {
    return this.hands[0].target
  }

  get rightTarget() {
    return this.hands[1].target
  }

  cancel(reason = 'Session ended', source: 'Player' | 'Session' = 'Session') {
    this.release(reason, source)
    this.skipRelease = false
  }

  step(input: CarryInput, active: boolean, occupiedHands: number, player: InteractionPose, aim: Vector3Like,
    interruption?: string) {
    const paused = !active || input.cancelled || interruption !== undefined
    this.throwBlocked = false
    const released = paused ? null : input.releasedSeconds
    const prop = this.session.prop
    if (!prop) {
      // Capture loss cancels the interrupted press, so no keyup is coming for it.
      if (input.cancelled) this.skipRelease = false
      if (released === null) return
      if (this.skipRelease) {
        this.skipRelease = false
        return
      }
      if (released < tuning.holdThreshold && !(occupiedHands & tuning.hands)) {
        const target = this.findPickup(player, aim)
        if (target) this.claim(target, player, aim)
      }
      return
    }

    const mass = this.mass(prop)
    if (!mass) {
      this.interrupt(input, validProp(prop) ? 'Prop is no longer carryable' : 'Prop removed or disabled')
      return
    }

    const weight = weightForMass(mass)
    this.session.capturePaused = paused
    const center = prop.body.worldCom()
    this.followOffset.copy(center).sub(player.position)
    const bearing = !prop.weapon && Math.hypot(this.followOffset.x, this.followOffset.z) > 0.16
      ? Math.atan2(this.followOffset.x, this.followOffset.z) : this.driveHeading
    const yaw = paused ? bearing : Math.atan2(aim.x, aim.z)
    // The camera can turn freely. The spring target can only lead the load around the body by a
    // bounded angle, so the target does not swing behind the player while its path is blocked.
    const lead = MathUtils.clamp(shortestAngle(yaw - bearing), -tuning.maxBearingLead, tuning.maxBearingLead)
    const turnError = shortestAngle(bearing + lead - this.driveHeading)
    const turnGoal = MathUtils.clamp(turnError * 5, -weight.turnRate, weight.turnRate)
    const turnStep = weight.turnAcceleration * STEP_SECONDS
    this.turnRate += MathUtils.clamp(turnGoal - this.turnRate, -turnStep, turnStep)
    this.driveHeading += this.turnRate * STEP_SECONDS
    this.heading += MathUtils.clamp(shortestAngle(bearing - this.heading),
      -tuning.facingRate * STEP_SECONDS, tuning.facingRate * STEP_SECONDS)
    if (released !== null) {
      const throwing = !this.meleeOnly && released >= tuning.holdThreshold
      // In the duel keep a blocked throw in hand. The input can be tried
      // again immediately after stepping clear of an obstacle.
      const charge = chargeAt(released)
      const impulse = throwing ? this.launchImpulse(prop, mass, charge, player, aim) : null
      if (throwing && this.opponent && !impulse) {
        this.throwBlocked = true
        this.session.obstructed = true
        this.session.ready = false
        this.session.charge = 0
        return
      }
      this.release(throwing ? 'Thrown with F' : 'Dropped with F', 'Input')
      if (throwing) this.session.releaseReason = this.throwProp(prop, impulse, charge, aim)
      return
    }

    this.setOrigins(player.position, this.heading, aim.y)
    this.session.obstructed = !this.updateHandTargets(prop)
    this.session.ready = !this.meleeOnly && !paused && input.heldSeconds !== null && input.heldSeconds >= tuning.holdThreshold
    this.session.charge = chargeAt(paused || this.meleeOnly ? 0 : input.heldSeconds ?? 0)
    const turning = MathUtils.smoothstep(Math.abs(this.turnRate) / weight.turnRate, 0.28, 0.95)
    const pitch = paused ? 0 : aim.y
    this.lastPitch = pitch
    let height = MathUtils.clamp(tuning.baseHeight + pitch * tuning.pitchHeight - turning * tuning.turnSag,
      tuning.minHeight, tuning.maxHeight)
    let reach = tuning.forwardOffset - turning * tuning.turnTuck
    if (this.arms) {
      // Keep the near face in reach while allowing room for the capsule.
      // Project against the real compound shape so broad objects stay farther out.
      const probe = this.handProbe.copy(center)
      probe.x -= Math.sin(bearing) * 1.5
      probe.z -= Math.cos(bearing) * 1.5
      const near = closestContact(prop, probe)
      const depth = near ? Math.hypot(center.x - near.x, center.z - near.z) : 0
      reach = Math.min(reach, depth + this.arms.span * (0.8 - 0.1 * Math.abs(pitch)))
      height = this.arms.height + 0.1 + pitch * this.arms.span * 0.63 - turning * tuning.turnSag
      // A broom's centre of mass is in the bristles. Keep the exported
      // handle at hand height and allow room for the shaft and player.
      if (prop.grip && near) {
        height -= near.y - center.y
        const handleDepth = (center.x - near.x) * Math.sin(bearing) + (center.z - near.z) * Math.cos(bearing)
        reach = Math.max(reach, .56 + handleDepth)
      }
    }
    const longHandle = prop.grip && (prop.span ?? 0) > .65
    const arc = this.driveHeading + this.swing * (longHandle ? .24 : this.singleHand(prop) ? .36 : 1)
    reach += (longHandle ? 0 : .16 * Math.abs(this.swing)) - .11 * this.session.charge
    height += 0.12 * this.session.charge
    const single = this.singleHand(prop)
    let lateral = 0
    if (longHandle && this.arms) {
      // Draw the right elbow back, drive the palm out in front, then
      // finish across the chest. The shaft has its own angular inertia.
      const load = Math.max(0, -this.swing), sweep = Math.max(0, this.swing)
      const extension = MathUtils.smoothstep(this.swingPhase, .30, .49) * (1 - MathUtils.smoothstep(this.swingPhase, .57, .74))
      reach = .36 - .12 * load + .115 * extension
      height = this.arms.height + .085 + pitch * .28 + .21 * load - .065 * sweep
      lateral = -.37 - .10 * load + .27 * sweep
    } else if (single) {
      reach = .46 - .16 * this.session.charge + .105 * Math.max(0, this.swing)
      const raised = prop.weapon === 'tsinelas' ? .14 * (1 - this.session.charge) : 0
      height = (this.arms?.height ?? 1) + .12 + raised + pitch * .22 + .32 * this.session.charge
      lateral = (prop.weapon === 'tsinelas' ? -.235 : -.34) - .105 * this.session.charge + .27 * Math.max(0, this.swing)
    }
    // A pickup may start behind the opposite hip. Draw the handle to the
    // glove as quickly as a swing, still using the swept physical drive.
    const fast = single && (this.drawTicks > 0 || this.swing !== 0)
    this.offsetDelta.set(Math.sin(arc) * reach + Math.cos(this.driveHeading) * lateral, height,
      Math.cos(arc) * reach - Math.sin(this.driveHeading) * lateral)
      .sub(this.offset).multiplyScalar(fast ? 27 : single ? 13 : 7)
    limitMagnitude(this.offsetDelta, fast ? 5 : weight.goalSpeed)
    this.offsetDelta.sub(this.offsetVelocity)
    limitMagnitude(this.offsetDelta, (fast ? 92 : weight.goalAcceleration) * STEP_SECONDS)
    this.offsetVelocity.add(this.offsetDelta)
    this.offset.addScaledVector(this.offsetVelocity, STEP_SECONDS)

    this.goal.copy(player.position).add(this.offset)
    if ((longHandle || single) && this.arms && prop.grip) {
      this.handle.copy(prop.grip).applyQuaternion(this.rotation.copy(prop.body.rotation()))
      this.handle.add(prop.body.translation()).sub(center)
      this.gripOffset.copy(this.handle)
      this.goal.sub(this.handle)
    }
    this.offsetDelta.copy(player.position).sub(player.previousPosition).multiplyScalar(1 / STEP_SECONDS)
    limitMagnitude(this.offsetDelta, tuning.maxGoalSpeed)
    this.offsetDelta.sub(this.followVelocity)
    limitMagnitude(this.offsetDelta, (prop.weapon ? 106 : weight.followAcceleration) * STEP_SECONDS)
    this.followVelocity.add(this.offsetDelta)
    this.goalVelocity.copy(this.followVelocity).addScaledVector(this.offsetVelocity, tuning.swingLead)
    if ((longHandle || single) && this.arms) {
      this.goalVelocity.sub(this.blade.copy(prop.body.angvel()).cross(this.handle))
    }
    limitMagnitude(this.goalVelocity, this.meleeOnly ? 10 : tuning.maxGoalSpeed)
    if (!this.drive(prop, mass, weight, turning, fast)) this.interrupt(input, 'Carry physics rejected the drive')
    if (this.drawTicks > 0 && !paused) this.drawTicks--
  }

  limitTravel(player: Vector3Like, movement: RAPIER.Vector) {
    const prop = this.session.prop
    if (!prop || !validProp(prop)) return
    // A long shaft can be pinned at its tip while the centre is still
    // near the player. Measure tension from the actual gripping shoulder
    // to the handle, leaving the free glove and tangential motion alone.
    const arm = this.opponent && prop.weapon && prop.grip && this.arms
    if (arm && prop.grip) {
      const handle = this.handle.copy(prop.grip).applyQuaternion(prop.body.rotation()).add(prop.body.translation())
      this.followOffset.set(player.x - Math.cos(this.heading) * arm.offset, player.y + arm.height,
        player.z + Math.sin(this.heading) * arm.offset).sub(handle)
    } else this.followOffset.copy(player).sub(prop.body.worldCom()).setY(0)
    const distance = this.followOffset.length()
    const soft = arm ? arm.span + .04 : tuning.followSoftDistance
    const hard = arm ? arm.span + .19 : tuning.followHardDistance
    if (distance <= soft) { this.snagTicks = 0; return }
    this.followOffset.multiplyScalar(1 / distance)
    const outward = Math.max(0, movement.x * this.followOffset.x + movement.z * this.followOffset.z)
    const restraint = MathUtils.smoothstep(distance, soft, hard)
    // Recover control if a carried load has been left on the far side of a
    // post. Only release on sustained outward input against a taut hold.
    const stuck = restraint > .88 && (outward > .009 || arm && this.session.obstructed && distance > hard)
    if (this.opponent && stuck && ++this.snagTicks >= (arm ? 10 : 15)) {
      this.release('Handle caught on an obstacle', 'Physics')
      return
    }
    if (!stuck) this.snagTicks = 0
    movement.x -= this.followOffset.x * outward * restraint
    movement.z -= this.followOffset.z * outward * restraint
  }

  // The kinematic owner already knows its next collision-resolved step.
  // Transfer its change in velocity once, before Rapier integrates the
  // handle. A blocked dodge therefore cannot launch the tool past a wall.
  followStep(owner: RAPIER.RigidBody) {
    const prop = this.session.prop
    if (!prop?.weapon || !owner.isEnabled()) return
    const delta = this.offsetDelta.copy(owner.nextTranslation()).sub(owner.translation())
      .multiplyScalar(1 / STEP_SECONDS).sub(this.followVelocity)
    limitMagnitude(delta, 2.4)
    if (delta.lengthSq() > .0001) {
      this.followVelocity.add(delta)
      applyPropImpulse(prop, delta.multiplyScalar(prop.body.mass()))
    }
  }

  private mass(prop: GrabbableProp) {
    if (!validProp(prop)) return 0
    const mass = prop.body.mass()
    return isCarryable(prop, mass) ? mass : 0
  }

  private setOrigins(position: Vector3Like, yaw: number, aimY: number, picking = false) {
    this.eye.set(position.x, position.y + EYE_HEIGHT, position.z)
    const dip = picking && this.opponent ? .36 : pickupDip(aimY)
    for (const hand of this.hands) shoulderOrigin(hand.origin, position, yaw, hand.side).y -= dip
  }

  // Use exactly the same ranking for the on-screen prompt and the tap.
  // A modest crouch reaches the floor even with the normal camera pitch.
  findPickup(player: InteractionPose, aim: Vector3Like) {
    this.setOrigins(player.position, player.heading, aim.y, true)
    const forwardX = Math.sin(player.heading)
    const forwardZ = Math.cos(player.heading)
    let aimed: GrabbableProp | null = null
    let facing: GrabbableProp | null = null
    let bestAimScore = -Infinity
    let bestFacingScore = -Infinity
    const direct = this.targeting.aimedBody(this.eye, aim)
    for (const prop of this.props) {
      if (prop.equipped || !validProp(prop)) continue
      const center = prop.body.worldCom()
      const dx = center.x - player.position.x
      const dz = center.z - player.position.z
      const range = Math.max(.001, Math.hypot(dx, dz))
      if (range > tuning.reach + .4 + (prop.span ?? 2) || !this.mass(prop)) continue
      const facingDot = (dx * forwardX + dz * forwardZ) / range
      const viewDot = (dx * aim.x + dz * aim.z) / (range * Math.max(.1, Math.hypot(aim.x, aim.z)))
      const alignment = this.opponent ? Math.max(viewDot, facingDot * .82) : facingDot
      if (this.opponent ? alignment < -.16 && range > .56 : alignment <= 0) continue
      let cameraScore = direct === prop.body ? 0.36 : 0
      let distance = 0
      for (const hand of this.hands) {
        if (this.singleHand(prop) && hand.mask === LEFT_GRAB) continue
        const point = this.targeting.reachable(prop, hand.origin, this.eye, tuning.reach)
        if (!point) {
          distance = Infinity
          break
        }
        distance = Math.max(distance, hand.origin.distanceTo(point))
        cameraScore += this.targeting.score(point, hand.origin, this.eye, aim, tuning.pickupCameraAlignment)
      }
      if (!Number.isFinite(distance)) continue
      if (cameraScore > bestAimScore) {
        bestAimScore = cameraScore
        aimed = prop
      }
      const facingScore = alignment - tuning.pickupDistancePenalty * distance / tuning.reach
        - (this.opponent ? .46 * range : 0)
      if ((this.opponent || alignment >= tuning.pickupFacingAlignment) && facingScore > bestFacingScore) {
        bestFacingScore = facingScore
        facing = prop
      }
    }
    return aimed ?? facing
  }

  canReachWeapon(player: InteractionPose, aim: Vector3Like, point: Vector3, prop: GrabbableProp) {
    this.setOrigins(player.position, player.heading, aim.y, true)
    const origin = this.hands[1].origin
    return origin.distanceToSquared(point) <= tuning.reach ** 2 && this.targeting.visible(origin, point, prop)
      && this.targeting.visible(this.eye, point, prop)
  }

  claim(selected: GrabbableProp, player: InteractionPose, aim: Vector3Like) {
    if (this.session.prop || selected.equipped || !this.mass(selected)) return false
    this.setOrigins(player.position, player.heading, aim.y, true)
    this.heading = player.heading
    if (!this.updateHandTargets(selected)) {
      this.release('Pickup contact unavailable', 'Input')
      return
    }
    this.session.prop = selected
    this.drawTicks = selected.weapon && this.arms ? 18 : 0
    this.snagTicks = 0
    if (selected.weapon) selected.equipped = true
    if (selected.weapon) selected.collider.setCollisionGroups(MELEE_GROUPS)
    this.session.attachmentId = this.nextAttachment++
    this.session.weight = weightForMass(selected.body.mass()).label
    this.session.releaseReason = null
    this.session.releaseSource = null
    this.offset.copy(selected.body.worldCom()).sub(player.position)
    if (this.arms && selected.grip && ((selected.span ?? 0) > .65 || this.singleHand(selected))) {
      this.offset.copy(selected.grip).applyQuaternion(this.rotation.copy(selected.body.rotation()))
        .add(selected.body.translation()).sub(player.position)
    }
    this.driveHeading = selected.weapon ? Math.atan2(aim.x, aim.z) : Math.atan2(this.offset.x, this.offset.z)
    this.heading = this.driveHeading
    this.offsetVelocity.set(0, 0, 0)
    this.followVelocity.copy(player.position).sub(player.previousPosition).multiplyScalar(1 / STEP_SECONDS)
    limitMagnitude(this.followVelocity, tuning.maxGoalSpeed)
    this.turnRate = 0
    return true
  }

  private updateHandTargets(prop: GrabbableProp) {
    const { body } = prop
    this.rotation.copy(body.rotation()).invert()
    const position = body.translation()
    const gripHeight = this.arms ? this.hands[0].origin.y + this.arms.height - SHOULDER_HEIGHT
      : body.worldCom().y + tuning.handContactHeight
    let allReachable = true
    this.session.handStatus = 0
    for (const hand of this.hands) {
      if (hand.mask === LEFT_GRAB && this.singleHand(prop)) {
        hand.target = null
        continue
      }
      const spread = hand.side * (this.arms ? this.arms.offset - SHOULDER_OFFSET : tuning.handProbeSpread)
      this.handProbe.set(hand.origin.x + Math.cos(this.heading) * spread, gripHeight,
        hand.origin.z - Math.sin(this.heading) * spread)
      const projected = closestContact(prop, this.handProbe)
      const point = projected && hand.origin.distanceTo(projected) <= tuning.reach
        && this.targeting.visible(hand.origin, projected, prop) && this.targeting.visible(this.eye, projected, prop)
        ? projected : this.targeting.reachable(prop, hand.origin, this.eye, tuning.reach)
      if (!point) {
        allReachable = false
        continue
      }
      hand.point.copy(point)
      hand.localPoint.copy(point).sub(position).applyQuaternion(this.rotation)
      if (prop.grip && this.singleHand(prop)) {
        // Bind the wrist to the exported handle instead of continuously
        // sliding to whichever face of the spinning mesh is now closest.
        hand.localPoint.copy(prop.grip)
        hand.point.copy(hand.localPoint).applyQuaternion(body.rotation()).add(position)
      }
      hand.target = { prop, point: hand.point, localPoint: hand.localPoint }
      this.session.handStatus |= hand.mask
    }
    return allReachable
  }

  private sweep(prop: GrabbableProp, direction: Vector3, distance: number, driving = false) {
    const { body } = prop
    // A cup resting on a heavy table should ride it. Keep actual collisions and throw checks.
    const minBlockingMass = body.mass() * 0.05
    const blocks = (candidate: RAPIER.Collider) => {
      const other = candidate.parent()
      return !other?.isDynamic() || other.mass() >= minBlockingMass
    }
    let closest = null
    for (let i = 0; i < body.numColliders(); i++) {
      const collider = body.collider(i)
      const throwBlocker = this.opponent
        ? (candidate: RAPIER.Collider) => candidate.parent()?.handle !== this.opponent?.handle
        : undefined
      const hit = this.world.castShape(collider.translation(), collider.rotation(), direction, collider.shape,
        tuning.sweepClearance, distance, false, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
        driving && prop.weapon ? MELEE_GROUPS : PROP_MOTION_QUERY_GROUPS, undefined, body, driving ? blocks : throwBlocker)
      if (hit && (!closest || hit.time_of_impact < closest.time_of_impact)) closest = hit
    }
    return closest
  }

  private drive(prop: GrabbableProp, mass: number, weight: WeightTuning, turning: number, fast: boolean) {
    const { body } = prop
    const center = body.worldCom()
    this.direction.copy(this.goal).sub(center)
    const distance = this.direction.length()
    this.session.targetError = distance
    if (distance > 0.001) {
      this.direction.multiplyScalar(1 / distance)
      const hit = this.sweep(prop, this.direction, distance, true)
      if (hit) {
        this.session.obstructed = true
        // Keep the tangential part of the drive so a load against a counter can still rise.
        const normal = hit.normal1
        const excess = (distance - hit.time_of_impact) * Math.min(0, this.direction.dot(normal))
        this.goal.addScaledVector(normal, -excess)
        this.goalVelocity.addScaledVector(normal, -Math.min(0, this.goalVelocity.dot(normal)))
      }
    }
    this.propVelocity.copy(body.linvel())
    const tool = !!prop.grip && (prop.span ?? 0) > .65
    const frequency = fast ? 25 : tool && this.arms ? 22
      : this.singleHand(prop) && this.arms ? 14 : weight.springFrequency
    this.force.copy(this.goal).sub(center).multiplyScalar(frequency ** 2)
      .addScaledVector(this.goalVelocity.sub(this.propVelocity), 2 * frequency * tuning.dampingRatio)
    const speed = this.propVelocity.length()
    if (speed > tuning.maxDrivenSpeed - weight.netAcceleration * STEP_SECONDS) {
      this.direction.copy(this.propVelocity).multiplyScalar(1 / speed)
      const along = this.force.dot(this.direction)
      const limit = Math.max(-weight.netAcceleration, (tuning.maxDrivenSpeed - speed) / STEP_SECONDS)
      if (along > limit) this.force.addScaledVector(this.direction, limit - along)
    }
    limitMagnitude(this.force, this.meleeOnly ? 122 : prop.weapon ? 74 : weight.netAcceleration)
    const support = tool || this.singleHand(prop) ? .91 : MathUtils.lerp(tuning.gravitySupport, tuning.turningGravitySupport, turning)
    this.force.y -= GRAVITY * support
    limitMagnitude(this.force.multiplyScalar(mass), tuning.maxForce)
    const spin = body.angvel()
    this.session.angularSpeed = Math.hypot(spin.x, spin.y, spin.z)
    this.angularAcceleration.copy(spin).multiplyScalar(-weight.angularDamping)
    if ((tool || this.singleHand(prop)) && prop.grip) {
      // Align the long end away from the hands. Drive torque, never the
      // transform, so a door frame or table can still stop the weapon.
      const slipper = prop.weapon === 'tsinelas'
      // Guide the long end through the horizontal plane. A single torque
      // toward the far shoulder takes a shortcut over the opponent's head.
      const t = this.swingPhase
      const sweep = tool ? -.82 - .98 * MathUtils.smootherstep(t, 0, .23)
        + 3.24 * MathUtils.smoothstep(t, .2, .61) - 2.26 * MathUtils.smootherstep(t, .68, 1)
        : slipper ? -1.03 : this.swing
      const yaw = this.driveHeading + sweep
      this.handle.copy(prop.grip).negate().applyQuaternion(this.rotation.copy(body.rotation())).normalize()
      const slash = MathUtils.smoothstep(t, .05, .36) * (1 - MathUtils.smoothstep(t, .57, .88))
      const rise = tool ? .86 - .96 * slash - .56 * MathUtils.smoothstep(-this.lastPitch, .48, .82) * slash
        : 2.5 - 2.28 * Math.max(0, this.swing)
      this.blade.set(Math.sin(yaw), rise, Math.cos(yaw)).normalize()
      const cutting = tool && t > .14 && t < .77
      this.angularAcceleration.copy(spin).multiplyScalar(cutting ? -18 : -12)
        .addScaledVector(this.handle.cross(this.blade), cutting ? 268 : 122)
      if (slipper) {
        // Present the broad face to the camera while the heel sits in the
        // right glove. Suppress rolling edge-on during the wrist snap.
        this.handle.set(0, 1, 0).applyQuaternion(this.rotation)
        this.blade.set(-Math.sin(this.driveHeading), .25, -Math.cos(this.driveHeading)).normalize()
        this.angularAcceleration.addScaledVector(this.handle.cross(this.blade), 42)
      }
    }
    const { x, y, z } = limitMagnitude(this.angularAcceleration, tool && this.swing ? 138 : prop.weapon ? 85 : tool ? 44 : weight.angularAcceleration)
    if (tool && this.arms) {
      // Keep the shaft pivot in the palms through reversals. The spring
      // tracks grip velocity, so subtract the handle's angular acceleration
      // and centripetal term from the centre-of-mass acceleration as well.
      this.handle.crossVectors(this.angularAcceleration, this.gripOffset)
      this.blade.crossVectors(spin, this.gripOffset)
      this.handle.add(this.direction.crossVectors(spin, this.blade))
      limitMagnitude(this.force.addScaledVector(this.handle, -mass), tuning.maxForce)
    }
    this.session.appliedForce = this.force.length()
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

  private launchImpulse(prop: GrabbableProp, mass: number, charge: number, player: InteractionPose, aim: Vector3Like) {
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
    if (this.sweep(prop, this.direction, tuning.throwClearance)) return null

    const impulse = this.goalVelocity.sub(prop.body.linvel()).multiplyScalar(mass)
    return limitMagnitude(impulse, Math.min(tuning.maxThrowImpulse, mass * tuning.maxThrowVelocityChange))
  }

  // Preview only the first part of the flight. Later bounces, changing
  // wind and moving blockers make a precise landing prediction unreliable.
  previewThrow(out: Vector3, player: InteractionPose, aim: Vector3Like) {
    const prop = this.session.prop
    if (!prop || !this.session.ready || !validProp(prop)) return null
    const mass = prop.body.mass()
    out.copy(prop.body.worldCom())
    const impulse = this.launchImpulse(prop, mass, this.session.charge, player, aim)
    if (!impulse) return 'blocked'
    const velocity = this.propVelocity.copy(prop.body.linvel()).addScaledVector(impulse, 1 / mass)
    const step = 0.075
    this.previewRay.origin = out
    for (let i = 0; i < 6; i++) {
      const delta = this.previewDelta.copy(velocity).multiplyScalar(step)
      delta.y += 0.5 * GRAVITY * step * step
      this.previewRay.dir = delta
      const hit = this.world.castRay(this.previewRay, 1, true,
        RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, PROP_MOTION_QUERY_GROUPS, undefined, prop.body)
      out.addScaledVector(delta, hit?.timeOfImpact ?? 1)
      if (hit) break
      velocity.y += GRAVITY * step
    }
    return 'clear'
  }

  private throwProp(prop: GrabbableProp, impulse: Vector3 | null, charge: number, aim: Vector3Like) {
    if (!impulse) return 'Dropped: throw path blocked'
    if (!applyPropImpulse(prop, impulse)) return 'Dropped: throw impulse rejected'
    if (prop.weapon === 'tsinelas') {
      // A fast end-over-end flip reads clearly even during a short flight.
      const yaw = Math.atan2(aim.x, aim.z)
      const spin = 12 + 16 * charge
      prop.body.setAngvel({ x: spin * Math.cos(yaw), y: 3, z: -spin * Math.sin(yaw) }, true)
    }
    return 'Thrown with F'
  }

  private interrupt(input: CarryInput, reason: string) {
    this.release(reason, 'Physics')
    this.skipRelease = input.heldSeconds !== null
  }

  private release(reason: string, source: NonNullable<CarryState['releaseSource']>) {
    this.throwBlocked = false
    if (this.session.prop) {
      if (this.session.prop.weapon) this.session.prop.equipped = false
      if (this.session.prop.weapon && this.session.prop.collider.isValid()) this.session.prop.collider.setCollisionGroups(PROP_GROUPS)
      this.session.releaseReason = reason
      this.session.releaseSource = source
    }
    this.swing = 0
    this.swingPhase = 0
    this.session.prop = null
    this.session.attachmentId = null
    this.session.capturePaused = false
    this.session.handStatus = 0
    this.session.weight = null
    this.session.charge = 0
    this.session.ready = false
    this.session.obstructed = false
    this.session.targetError = 0
    this.session.appliedForce = 0
    this.session.angularSpeed = 0
    this.turnRate = 0
    for (const hand of this.hands) hand.target = null
  }
}

function shortestAngle(angle: number) {
  return Math.atan2(Math.sin(angle), Math.cos(angle))
}
