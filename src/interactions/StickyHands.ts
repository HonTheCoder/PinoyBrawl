import type RAPIER from '@dimforge/rapier3d-compat'
import { MathUtils, Quaternion, Vector3 } from 'three'
import type { Vector3Like } from 'three'
import { LEFT_GRAB, RIGHT_GRAB } from '../input/PlaygroundInput.ts'
import type { GrabInput } from '../input/PlaygroundInput.ts'
import { applyPropImpulse, GRAVITY, STEP_SECONDS } from '../physics/playgroundPhysics.ts'
import type { GrabbableProp, GrabbableSurface } from '../physics/playgroundPhysics.ts'
import { closestContact, EYE_HEIGHT, GRAB_REACH_METERS, limitMagnitude, pickupDip, PropTargeting, shoulderOrigin, validProp, validSurface } from './PropTargeting.ts'
import type { ArmProfile, GrabTarget, HandTarget, InteractionPose, SurfaceTarget } from './PropTargeting.ts'
import { isCarryable, weightForMass } from './carryTuning.ts'
import { STICKY_TUNING as tuning } from './stickyTuning.ts'

export { GRAB_REACH_METERS } from './PropTargeting.ts'
export type { GrabTarget } from './PropTargeting.ts'

const UP = new Vector3(0, 1, 0)
const CLIMB_REACH = { minimumAimY: 0.24, minimumRise: 0.16, lipClearance: 0.025, steps: [0.54, 0.36, 0.20] } as const
// Leave room for the free elbow to bend and the loaded shoulder to swing
// while the wrist travels. A full-span rise can stall short of a real contact.
const JOINTED_CLIMB_STEPS = [0.36, 0.28, 0.20, 0.10, 0, -0.10, -0.20, -0.30, -0.36] as const

type HandPhase = 'free' | 'ready' | 'reaching' | 'attached' | 'released'
type ReleaseSource = 'Input' | 'Capture' | 'Player' | 'Physics' | 'Ownership' | 'Session'

export type HandGrabState = {
  phase: HandPhase
  target: HandTarget | null
  distance: number | null
  reachPoint: Vector3Like | null
  tension: number
  obstructed: boolean
  forceLimited: boolean
  torqueLimited: boolean
  liftingHands: number
  reason: string | null
  releaseSource: ReleaseSource | null
}

class Grip {
  readonly state: HandGrabState = {
    phase: 'free', target: null, distance: null, reachPoint: null, tension: 0, obstructed: false,
    forceLimited: false, torqueLimited: false, liftingHands: 0, reason: null, releaseSource: null,
  }
  readonly force = new Vector3()
  readonly origin = new Vector3()
  readonly reach = new Vector3()
  readonly worldPoint = new Vector3()
  readonly localPoint = new Vector3()
  readonly forcePoint = new Vector3()
  readonly restOffset = new Vector3()
  readonly goalOffset = new Vector3()
  readonly aim = new Vector3()
  initialYaw = 0
  initialElevation = 0
  currentYaw = 0
  torque = 0
  minimumInertia = 0
  body: GrabbableProp | null = null
  surface: SurfaceTarget | null = null
  aimedTarget: GrabbableProp | GrabbableSurface | null = null
  elapsed = 0
  higherSearch = 0
  missedAnchor: SurfaceTarget | null = null
  missedTime = 0
  cooldown = 0
  requiresRelease = false

  clear(reason: string, source: ReleaseSource) {
    if (this.body || this.surface) {
      this.state.reason = reason
      this.state.releaseSource = source
    }
    this.body = null
    this.surface = null
    this.aimedTarget = null
    this.elapsed = 0
    this.higherSearch = 0
    this.missedAnchor = null
    this.missedTime = 0
    this.force.set(0, 0, 0)
    this.state.phase = 'free'
    this.state.target = null
    this.state.distance = null
    this.state.reachPoint = null
    this.state.tension = 0
    this.state.obstructed = false
    this.state.forceLimited = false
    this.state.torqueLimited = false
    this.state.liftingHands = 0
    this.torque = 0
  }

  missed(target: HandTarget) {
    return this.missedTime > 0 && this.missedAnchor !== null && 'surface' in target
      && this.missedAnchor.surface === target.surface && this.missedAnchor.point.distanceTo(target.point) < 0.10
  }

  break(reason: string, source: ReleaseSource = 'Physics') {
    this.clear(reason, source)
    this.cooldown = tuning.regrabSeconds
    this.requiresRelease = true
    this.state.phase = 'released'
  }
}

export class StickyHands {
  private readonly leftGrip = new Grip()
  private readonly rightGrip = new Grip()
  readonly left: Readonly<HandGrabState> = this.leftGrip.state
  readonly right: Readonly<HandGrabState> = this.rightGrip.state
  private readonly eye = new Vector3()
  private readonly targeting: PropTargeting
  private readonly rotation = new Quaternion()
  private readonly bodyPosition = new Vector3()
  private readonly offset = new Vector3()
  private readonly relativeVelocity = new Vector3()
  private readonly goalDelta = new Vector3()
  private readonly torque = new Vector3()
  private readonly impulse = new Vector3()
  private readonly reaction = new Vector3()
  private readonly arms?: ArmProfile
  private readonly surfaces: Map<number, GrabbableSurface>

  constructor(
    world: RAPIER.World,
    props: readonly GrabbableProp[],
    surfaces: readonly GrabbableSurface[] = [],
    arms?: ArmProfile,
  ) {
    this.arms = arms
    this.targeting = new PropTargeting(world)
    this.props = props
    this.surfaces = new Map(surfaces.map((surface) => [surface.collider.handle, surface]))
  }

  private readonly props: readonly GrabbableProp[]

  swing = 0
  swingHand = 0

  get occupiedHands() {
    return (this.leftGrip.body || this.leftGrip.surface ? LEFT_GRAB : 0)
      | (this.rightGrip.body || this.rightGrip.surface ? RIGHT_GRAB : 0)
  }

  get leftAnchor() {
    return this.leftGrip.state.obstructed ? null : this.leftGrip.surface
  }

  get rightAnchor() {
    return this.rightGrip.state.obstructed ? null : this.rightGrip.surface
  }

  reachingPoint(button: number) {
    const hand = button === LEFT_GRAB ? this.left : this.right
    return hand.phase === 'reaching' || (hand.phase === 'attached' && hand.target && 'prop' in hand.target && !hand.obstructed)
      ? hand.target?.point ?? hand.reachPoint : hand.reachPoint
  }

  // Once a load is held, follow its physical bearing even if the camera looks away.
  loadBearing(player: InteractionPose) {
    const left = this.leftGrip.body
    const right = this.rightGrip.body
    if (!left && !right) return undefined
    const a = (left ?? right)!.body.translation()
    const b = right?.body.translation() ?? a
    const x = (a.x + b.x) / 2 - player.position.x
    const z = (a.z + b.z) / 2 - player.position.z
    return Math.hypot(x, z) < 0.16 ? player.heading : Math.atan2(x, z)
  }

  get pairedLoadMass() {
    const body = this.leftGrip.body
    return body && body === this.rightGrip.body && body.body.isValid()
      && !this.leftGrip.state.obstructed && !this.rightGrip.state.obstructed ? body.body.mass() : 0
  }

  reset(held = 0, reason = 'Player reset', source: ReleaseSource = 'Player') {
    this.leftGrip.clear(reason, source)
    this.rightGrip.clear(reason, source)
    this.leftGrip.cooldown = 0
    this.rightGrip.cooldown = 0
    this.leftGrip.requiresRelease = Boolean(held & LEFT_GRAB)
    this.rightGrip.requiresRelease = Boolean(held & RIGHT_GRAB)
    this.reaction.set(0, 0, 0)
  }

  rejectSurfaceGrips(hands: number) {
    for (const [mask, grip] of [[LEFT_GRAB, this.leftGrip], [RIGHT_GRAB, this.rightGrip]] as const) {
      if (!(hands & mask) || !grip.surface) continue
      // A wrist that never locked can try a new nearby contact while held.
      // Broken joints and capture interruptions still use the release gate.
      const missed = grip.surface
      grip.clear('Physical wrist could not reach anchor', 'Physics')
      grip.missedAnchor = missed
      grip.missedTime = 0.9
      grip.cooldown = tuning.regrabSeconds
    }
  }

  step(input: GrabInput, player: InteractionPose, aim: Vector3Like, reservedHands = 0,
    carriedProp: GrabbableProp | null = null, acceptsGrips = true): Vector3Like {
    if (!input.active || input.interruption) {
      this.reset(input.held, input.interruption ?? 'Pointer lock lost', 'Capture')
      return this.reaction
    }

    // Mouseup is sampled just once, even during a fall or recovery. Only
    // buttons held continuously since the reset still need a fresh press.
    const continuous = input.held & ~input.released
    this.leftGrip.requiresRelease &&= Boolean(continuous & LEFT_GRAB)
    this.rightGrip.requiresRelease &&= Boolean(continuous & RIGHT_GRAB)
    if (!acceptsGrips) return this.reaction.set(0, 0, 0)

    const { position, heading } = player
    const physicalPose = player.gripPose
    if (physicalPose) {
      this.eye.copy(physicalPose.eye)
      this.leftGrip.origin.copy(physicalPose.left)
      this.rightGrip.origin.copy(physicalPose.right)
    } else {
      this.eye.set(position.x, position.y + EYE_HEIGHT, position.z)
      shoulderOrigin(this.leftGrip.origin, position, heading, 1)
      shoulderOrigin(this.rightGrip.origin, position, heading, -1)
      // Dip the shoulders slightly for low contacts. The same reach and two LOS checks still apply.
      const dip = pickupDip(aim.y)
      if (!this.leftGrip.surface) this.leftGrip.origin.y -= dip
      if (!this.rightGrip.surface) this.rightGrip.origin.y -= dip
    }
    const left = this.leftGrip
    const right = this.rightGrip
    // Constrain only the free arm, never edit a locked contact or the orbit itself.
    const yaw = Math.atan2(aim.x, aim.z)
    const delta = Math.atan2(Math.sin(yaw - heading), Math.cos(yaw - heading))
    const horizontal = Math.hypot(aim.x, aim.z)
    for (const grip of [left, right]) {
      const side = grip === left ? 1 : -1
      const angle = heading + side * MathUtils.clamp(side * delta, -0.62, 1.52)
      grip.aim.set(Math.sin(angle) * horizontal, aim.y, Math.cos(angle) * horizontal)
    }
    if (reservedHands & LEFT_GRAB) left.clear('Hand reserved by carry', 'Ownership')
    else this.updateHand(left, right, LEFT_GRAB, input, player, left.aim, carriedProp, physicalPose?.reach)
    if (reservedHands & RIGHT_GRAB) right.clear('Hand reserved by carry', 'Ownership')
    else this.updateHand(right, left, RIGHT_GRAB, input, player, right.aim, carriedProp, physicalPose?.reach)

    const lift = MathUtils.smoothstep(aim.y, tuning.liftStart, tuning.liftFull)
    const paired = this.pairedLoadMass > 0
    const mass = paired && left.body ? left.body.body.mass() : 0
    const liftAcceleration = MathUtils.lerp(tuning.lightLiftAcceleration, tuning.heavyLiftAcceleration,
      MathUtils.smoothstep(mass, tuning.lightMass, tuning.heavyMass))
    const pairedLimit = left.body && paired && isCarryable(left.body, mass)
      ? MathUtils.lerp(tuning.combinedForce,
        Math.min(tuning.pairedLiftForce, mass * (-GRAVITY + liftAcceleration)), lift)
      : tuning.combinedForce
    if (left.body && !left.state.obstructed) this.drive(left, left.body, player, yaw, aim.y, lift, paired, pairedLimit)
    if (right.body && !right.state.obstructed) this.drive(right, right.body, player, yaw, aim.y, lift, paired, pairedLimit)

    const total = left.force.length() + right.force.length()
    let maximum: number = tuning.combinedForce
    if (left.body && paired) {
      maximum = Math.min(pairedLimit, mass * tuning.propAcceleration)
    }
    const scale = total > maximum ? maximum / total : 1
    let leverScale = 1
    if (paired) {
      const torque = (left.torque + right.torque) * scale
      const torqueLimit = Math.min(tuning.bodyTorque, left.minimumInertia * tuning.angularAcceleration)
      if (torque > torqueLimit) leverScale = torqueLimit / torque
    }
    this.applyGrip(left, scale, leverScale)
    this.applyGrip(right, scale, leverScale)
    this.extendIfEmpty(left, input.held & ~reservedHands & LEFT_GRAB, left.aim)
    this.extendIfEmpty(right, input.held & ~reservedHands & RIGHT_GRAB, right.aim)
    this.reaction.addVectors(left.force, right.force).multiplyScalar(-scale)
    limitMagnitude(this.reaction, tuning.playerReaction)
    return this.reaction
  }

  limitTravel(movement: RAPIER.Vector) {
    this.limitTravelFor(this.leftGrip, movement)
    this.limitTravelFor(this.rightGrip, movement)
  }

  private limitTravelFor(grip: Grip, movement: RAPIER.Vector) {
    const distance = grip.state.distance ?? 0
    if ((!grip.body && !grip.surface) || distance <= GRAB_REACH_METERS) return
    this.offset.copy(grip.origin).sub(grip.surface?.point ?? grip.worldPoint)
    this.offset.y = 0
    this.offset.normalize()
    const outward = Math.max(0, movement.x * this.offset.x + movement.z * this.offset.z)
    const restraint = MathUtils.smoothstep(distance, GRAB_REACH_METERS,
      grip.surface ? tuning.surfaceTravelStop : tuning.propTravelStop)
    movement.x -= this.offset.x * outward * restraint
    movement.z -= this.offset.z * outward * restraint
  }

  private extendIfEmpty(grip: Grip, held: number, aim: Vector3Like) {
    grip.state.reachPoint = held && !grip.state.target
      ? this.targeting.reachAlong(grip.reach, grip.origin, aim, tuning.emptyReach, tuning.reachClearance)
      : null
  }

  private updateHand(grip: Grip, partner: Grip, button: number, input: GrabInput, player: InteractionPose, aim: Vector3Like,
    carriedProp: GrabbableProp | null, jointedReach?: number) {
    const held = Boolean(input.held & button)
    grip.cooldown = Math.max(0, grip.cooldown - STEP_SECONDS)
    grip.missedTime = Math.max(0, grip.missedTime - STEP_SECONDS)
    if (!held || (input.released & button)) {
      grip.clear('Mouse button released', 'Input')
    }
    if (held && (grip.requiresRelease || grip.cooldown > 0)) {
      grip.state.phase = 'released'
      return
    }
    if (grip.body) {
      if (grip.body === carriedProp) grip.break('Prop ownership changed', 'Ownership')
      else this.updateAttachment(grip, grip.body)
      return
    }
    if (grip.surface) {
      this.updateSurface(grip, grip.surface, player.position.y, Boolean((player.gripPose?.locked ?? 0) & button))
      return
    }

    const prop = this.findTarget(grip, aim, carriedProp)
    let surface = this.surfaces.size ? this.targeting.surfaceAlong(grip.origin, this.eye, aim, this.surfaces, jointedReach, player.position.y) : null
    if (!surface && held && !prop && !partner.surface && this.surfaces.size) {
      surface = this.targeting.lowEdge(grip.origin, this.eye, aim, this.surfaces,
        jointedReach ?? GRAB_REACH_METERS, player.position.y)
    }
    const direct = surface && !grip.missed(surface) && (!prop || grip.origin.distanceTo(surface.point) < grip.origin.distanceTo(prop.point))
      ? surface : prop
    const support = held && !partner.state.obstructed ? partner.surface : null
    const candidate = this.reachCandidate(grip, partner, aim, support, direct, jointedReach)
    grip.state.target = candidate
    grip.state.distance = candidate ? grip.origin.distanceTo(candidate.point) : null
    grip.state.phase = held ? 'reaching' : candidate ? 'ready' : 'free'

    if (!held || !candidate) {
      grip.aimedTarget = null
      grip.elapsed = 0
      return
    }
    const owner = 'surface' in candidate ? candidate.surface : candidate.prop
    if (grip.aimedTarget !== owner) {
      grip.aimedTarget = owner
      grip.elapsed = 0
    }
    grip.elapsed += STEP_SECONDS
    if (grip.elapsed + Number.EPSILON < tuning.acquireSeconds) return
    grip.state.reason = null
    grip.state.releaseSource = null
    if ('surface' in candidate) {
      grip.surface = candidate
      this.updateSurface(grip, candidate, player.position.y)
      return
    }

    this.attach(grip, candidate, player, aim)
  }

  claim(button: number, prop: GrabbableProp, player: InteractionPose, aim: Vector3Like) {
    const grip = button === LEFT_GRAB ? this.leftGrip : this.rightGrip
    if (prop.equipped || prop.weapon === 'tsinelas' || this.occupiedHands & button || grip.requiresRelease || grip.cooldown > 0) return false
    shoulderOrigin(grip.origin, player.position, player.heading, button === LEFT_GRAB ? 1 : -1)
    this.eye.copy(player.position).y += EYE_HEIGHT
    const point = this.targeting.reachable(prop, grip.origin, this.eye, GRAB_REACH_METERS)
    if (!point) return false
    this.attach(grip, { prop, point }, player, aim)
    return grip.body === prop
  }

  private attach(grip: Grip, candidate: GrabTarget, player: InteractionPose, aim: Vector3Like) {
    const { body } = candidate.prop
    this.rotation.copy(body.rotation()).invert()
    grip.localPoint.copy(candidate.point).sub(body.translation()).applyQuaternion(this.rotation)
    grip.restOffset.copy(candidate.point).sub(grip.origin)
    limitMagnitude(grip.restOffset, tuning.restDistance)
    grip.restOffset.add(grip.origin).sub(player.position)
    grip.goalOffset.copy(grip.restOffset)
    grip.initialYaw = Math.atan2(aim.x, aim.z)
    grip.currentYaw = grip.initialYaw
    grip.initialElevation = aim.y
    grip.body = candidate.prop
    this.updateAttachment(grip, candidate.prop)
  }

  private reachCandidate(grip: Grip, partner: Grip, aim: Vector3Like, support: SurfaceTarget | null,
    direct: HandTarget | null, jointedReach?: number) {
    if (!support) {
      grip.higherSearch = 0
      return direct
    }
    if (this.aimingUpWall(support, aim)) {
      const higher = this.higherSurface(grip, partner, aim, support, direct, jointedReach)
      if (higher) return higher
      // Give an upward reach a chance before settling for a same-height
      // brace, for example when the free shoulder is still swinging up.
      if (jointedReach && (!direct || 'surface' in direct && direct.surface === support.surface
          && direct.point.y < support.point.y + CLIMB_REACH.minimumRise)) {
        grip.higherSearch += STEP_SECONDS
        if (grip.higherSearch < 0.27) return null
      }
    } else grip.higherSearch = 0
    // As the torso dips under one wrist, a steep second ray can land
    // well below the lip. Probe the same face at the locked hand's height.
    if (jointedReach && direct && 'surface' in direct && direct.surface === support.surface
      && support.standTop !== undefined && support.standTop - support.point.y < 0.08
      && direct.point.y < support.point.y - 0.12 && aim.y < -0.42) {
      const ray = direct.point.clone().setY(support.point.y).sub(grip.origin)
      const rim = this.targeting.surfaceAlong(grip.origin, this.eye, ray, this.surfaces, jointedReach)
      if (rim?.surface === support.surface && !grip.missed(rim) && rim.point.distanceTo(support.point) > 0.22) return rim
    }
    // When the torso leans against a face the free shoulder can be much
    // closer than the usual prop standoff. The physical wrist still has
    // to reach the visible contact before it takes any load.
    if (direct && ('surface' in direct || grip.origin.distanceTo(direct.point) > 0.21)
      && (!('surface' in direct) || direct.point.distanceTo(support.point) > 0.22)) return direct
    const nearby = this.targeting.adjacentSurface(grip.origin, this.eye, aim, partner.origin, support, undefined,
      jointedReach, this.surfaces)
    if (nearby && !grip.missed(nearby) && nearby.point.distanceTo(support.point) > 0.22) return nearby
    if (nearby && grip.missed(nearby)) {
      const lower = this.targeting.adjacentSurface(grip.origin, this.eye, aim, partner.origin, support, -0.16,
        jointedReach, this.surfaces)
      if (lower && !grip.missed(lower) && lower.point.distanceTo(support.point) > 0.22) return lower
    }
    return null
  }

  private higherSurface(grip: Grip, partner: Grip, aim: Vector3Like, support: SurfaceTarget,
    direct: HandTarget | null, jointedReach?: number) {
    if (direct && (!('surface' in direct) || direct.surface !== support.surface
      || direct.point.y >= support.point.y + CLIMB_REACH.minimumRise)) return null
    let overheadBlocked = false
    for (const rise of jointedReach ? JOINTED_CLIMB_STEPS : CLIMB_REACH.steps) {
      const target = this.targeting.adjacentSurface(grip.origin, this.eye, aim, partner.origin, support, rise, jointedReach, this.surfaces)
      if (!target || grip.missed(target)) continue
      if (!jointedReach) return target
      if (!this.targeting.clearClimbApproach(target)) {
        overheadBlocked = true
        continue
      }
      // A tight brace must leave room for the elbow to fold. In a
      // confined corner try the next lower visible point instead.
      if (rise <= 0 && grip.origin.distanceTo(target.point) < 0.33) continue
      // A low beam can occlude every higher ray before the approach
      // test runs. Verify that obstruction from the visible brace too.
      if (rise > 0 || overheadBlocked
        || !this.targeting.clearClimbApproach(target, JOINTED_CLIMB_STEPS[0] - rise)) return target
    }
    const top = support.standTop ?? support.surface.standTop
    if (top !== undefined && top - support.point.y <= CLIMB_REACH.steps[2]) {
      const rise = Math.max(0, top - CLIMB_REACH.lipClearance - support.point.y)
      return this.targeting.adjacentSurface(grip.origin, this.eye, aim, partner.origin, support, rise, jointedReach)
    }
    return null
  }

  private aimingUpWall(support: SurfaceTarget, aim: Vector3Like) {
    return support.surface.climbable && aim.y >= CLIMB_REACH.minimumAimY && Math.abs(support.normal.y) <= 0.96
      && support.normal.x * aim.x + support.normal.z * aim.z <= -0.25 * Math.hypot(aim.x, aim.z)
  }

  private findTarget(grip: Grip, aim: Vector3Like, carriedProp: GrabbableProp | null): GrabTarget | null {
    let selected: GrabbableProp | null = null
    let bestScore = -Infinity
    const aimed = this.targeting.aimedBody(this.eye, aim)
    for (const prop of this.props) {
      if (prop === carriedProp || prop.equipped || prop.weapon === 'tsinelas' || !validProp(prop)) continue
      if (prop.weapon && (grip === this.leftGrip ? this.rightGrip : this.leftGrip).body === prop) continue
      // Cull distant furniture before projecting against every table leg
      // or broom hull for both hands, including the idle highlight pass.
      if (prop.span && grip.origin.distanceToSquared(prop.body.translation()) > (GRAB_REACH_METERS + prop.span) ** 2) continue
      const point = closestContact(prop, grip.origin)
      if (!point) continue
      const distance = grip.origin.distanceTo(point)
      if (!(distance <= GRAB_REACH_METERS)) continue
      const score = this.targeting.score(point, grip.origin, this.eye, aim)
        + (aimed === prop.body ? 0.18 : 0)
      if (score <= bestScore || !this.targeting.visible(grip.origin, point, prop)
        || !this.targeting.visible(this.eye, point, prop)) continue
      bestScore = score
      selected = prop
      grip.worldPoint.copy(point)
    }
    return selected ? { prop: selected, point: grip.worldPoint } : null
  }

  private updateAttachment(grip: Grip, prop: GrabbableProp) {
    if (!validProp(prop)) {
      grip.break('Prop removed or disabled')
      return
    }
    this.rotation.copy(prop.body.rotation())
    this.bodyPosition.copy(prop.body.translation())
    const point = grip.worldPoint.copy(grip.localPoint).applyQuaternion(this.rotation).add(this.bodyPosition)
    const distance = grip.origin.distanceTo(point)
    if (!Number.isFinite(distance)) {
      grip.break('Invalid prop transform')
      return
    }
    grip.state.phase = 'attached'
    grip.state.distance = distance
    grip.state.target = { prop, point, localPoint: grip.localPoint }
    this.setObstructed(grip, !this.targeting.visible(grip.origin, point, prop))
  }

  private updateSurface(grip: Grip, target: SurfaceTarget, feetY: number, locked = false) {
    if (!validSurface(target.surface)) {
      grip.break('Surface removed or disabled')
      return
    }
    const separation = this.offset.copy(grip.origin).sub(target.point)
    const distance = separation.length()
    if (!Number.isFinite(distance)) {
      grip.break('Invalid anchor transform')
      return
    }
    grip.state.phase = 'attached'
    grip.state.distance = distance
    grip.state.target = target
    const top = target.standTop ?? target.surface.standTop
    const aboveDeck = top !== undefined && feetY >= top - 0.025
    // A physical elbow can bend around a corner. The wrist joint and limb collisions
    // own an acquired grip, even when the straight shoulder ray briefly hits trim.
    this.setObstructed(grip, !locked && !aboveDeck && (separation.dot(target.normal) < -0.025
      || !this.targeting.visible(grip.origin, target.point, target.surface)))
  }

  private setObstructed(grip: Grip, obstructed: boolean) {
    grip.state.obstructed = obstructed
    if (!obstructed) return
    grip.force.set(0, 0, 0)
    grip.torque = 0
    grip.state.tension = 0
    grip.state.forceLimited = false
    grip.state.torqueLimited = false
    grip.state.liftingHands = 0
  }

  private drive(grip: Grip, prop: GrabbableProp, player: InteractionPose, yaw: number, elevation: number,
    lift: number, paired: boolean, pairedLimit: number) {
    const { body } = prop
    const mass = body.mass()
    if (!(mass > 0) || !Number.isFinite(mass)) {
      grip.break('Invalid prop mass')
      return
    }
    const weight = weightForMass(mass)
    // Each grip may be driving a different body.
    this.bodyPosition.copy(body.translation())
    const bearing = Math.atan2(this.bodyPosition.x - player.position.x, this.bodyPosition.z - player.position.z)
    const lead = Math.atan2(Math.sin(yaw - bearing), Math.cos(yaw - bearing))
    const goalYaw = bearing + MathUtils.clamp(lead, -0.85, 0.85)
    const yawError = MathUtils.euclideanModulo(goalYaw - grip.currentYaw + Math.PI, 2 * Math.PI) - Math.PI
    grip.currentYaw += MathUtils.clamp(yawError, -weight.turnRate * STEP_SECONDS, weight.turnRate * STEP_SECONDS)
    this.goalDelta.copy(grip.restOffset).applyAxisAngle(UP, grip.currentYaw - grip.initialYaw)
    if (this.swing && (paired || (this.swingHand === LEFT_GRAB) === (grip === this.leftGrip))) {
      this.goalDelta.applyAxisAngle(UP, this.swing)
    }
    this.goalDelta.y += tuning.pitchHeight * (elevation - grip.initialElevation) + tuning.liftHeight * lift
    this.goalDelta.add(player.position).sub(grip.origin)
    if (this.arms) {
      // Bring a lifted prop into the hand's working volume using the existing
      // force-limited spring. Acquisition still uses the approved reach tests.
      const side = grip === this.leftGrip ? 1 : -1
      this.offset.set(player.position.x + Math.cos(player.heading) * this.arms.offset * side,
        player.position.y + this.arms.height, player.position.z - Math.sin(player.heading) * this.arms.offset * side)
      this.goalDelta.add(grip.origin).sub(this.offset)
      limitMagnitude(this.goalDelta, MathUtils.lerp(GRAB_REACH_METERS, this.arms.span * 0.92, lift))
      this.goalDelta.add(this.offset).sub(grip.origin)
    }
    limitMagnitude(this.goalDelta, GRAB_REACH_METERS)
    this.goalDelta.add(grip.origin).sub(player.position).sub(grip.goalOffset)
    limitMagnitude(this.goalDelta, weight.goalSpeed * STEP_SECONDS)
    grip.goalOffset.add(this.goalDelta)

    const center = body.worldCom()
    grip.forcePoint.copy(grip.worldPoint).lerp(center, lift * tuning.liftLeverReduction)
    this.relativeVelocity.copy(player.position).sub(player.previousPosition).add(this.goalDelta)
      .multiplyScalar(1 / STEP_SECONDS).sub(body.velocityAtPoint(grip.forcePoint))
    const loadMass = paired ? mass / 2 : mass
    const dampingMass = MathUtils.lerp(mass, loadMass, lift)
    const spring = Math.min(tuning.spring, dampingMass * 100)
    const damping = 2 * tuning.dampingRatio * Math.sqrt(spring * dampingMass)
    const point = grip.worldPoint
    grip.force.copy(grip.goalOffset).add(player.position).sub(point).multiplyScalar(spring)
      .addScaledVector(this.relativeVelocity, damping)
    const carryable = isCarryable(prop, mass)
    if (carryable) grip.force.y -= GRAVITY * loadMass * tuning.gravityAssist * lift
    else grip.force.y = Math.min(0, grip.force.y)
    if (!Number.isFinite(grip.force.lengthSq())) {
      grip.break('Invalid grip force')
      return
    }
    let handLimit: number = paired && carryable ? Math.max(tuning.handForce, pairedLimit / 2) : tuning.handForce
    const dragging = !paired && carryable && mass * -GRAVITY > tuning.handForce
    if (dragging) {
      // A single grip on a heavy load needs traction. Reserve horizontal force
      // even when looking up, without letting one hand lift the full weight.
      handLimit = MathUtils.lerp(tuning.handForce, tuning.dragForce,
        MathUtils.smoothstep(mass, tuning.handForce / -GRAVITY, tuning.heavyMass))
      grip.force.y = Math.min(grip.force.y, handLimit * tuning.dragVerticalShare)
    }
    const forceLimit = Math.min(handLimit, mass * tuning.propAcceleration)
    grip.state.forceLimited = grip.force.lengthSq() > forceLimit ** 2
    grip.state.liftingHands = lift > 0 && carryable && !dragging ? paired ? 2 : 1 : 0
    limitMagnitude(grip.force, forceLimit)
    this.offset.copy(grip.forcePoint).sub(center)
    const torqueMagnitude = this.torque.crossVectors(this.offset, grip.force).length()
    const inertia = body.principalInertia()
    grip.minimumInertia = Math.min(inertia.x, inertia.y, inertia.z)
    // Shorten the lever only when it would accelerate an already spinning load.
    // Collision spin and opposing torques remain physical.
    const spin = body.angvel()
    const brake = this.torque.dot(spin) > 0
      ? MathUtils.smoothstep(Math.hypot(spin.x, spin.y, spin.z), tuning.spinBrakeStart, tuning.spinBrakeEnd) : 0
    const torqueLimit = Math.min(tuning.handTorque, grip.minimumInertia * tuning.angularAcceleration) * (1 - brake)
    grip.state.torqueLimited = torqueMagnitude > torqueLimit
    if (torqueMagnitude > torqueLimit) grip.forcePoint.lerp(center, 1 - torqueLimit / torqueMagnitude)
    grip.torque = Math.min(torqueMagnitude, torqueLimit)
  }

  private applyGrip(grip: Grip, scale: number, leverScale: number) {
    if (!grip.body || grip.force.lengthSq() === 0) return
    this.impulse.copy(grip.force).multiplyScalar(scale * STEP_SECONDS)
    if (leverScale < 1) grip.forcePoint.lerp(grip.body.body.worldCom(), 1 - leverScale)
    grip.state.tension = grip.force.length() * scale
    grip.state.forceLimited ||= scale < 1
    grip.state.torqueLimited ||= leverScale < 1
    if (!applyPropImpulse(grip.body, this.impulse, grip.forcePoint)) grip.break('Prop impulse rejected')
  }
}
