import RAPIER from '@dimforge/rapier3d-compat'
import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import type { Vector3Like } from 'three'
import { LEFT_GRAB, RIGHT_GRAB } from '../input/PlaygroundInput.ts'
import type { PlayerInput } from '../input/PlaygroundInput.ts'
import { limitMagnitude, validSurface } from '../interactions/PropTargeting.ts'
import type { SurfaceTarget } from '../interactions/PropTargeting.ts'
import { GRAVITY, PLAYER_GROUPS, STEP_SECONDS } from '../physics/playgroundPhysics.ts'
import { HANG_TUNING } from './SurfaceHang.ts'

const X = new Vector3(1, 0, 0)
const UP = new Vector3(0, 1, 0)
const DOWN = new Vector3(0, -1, 0)
const FORWARD = new Vector3(0, 0, 1)
const PELVIS_HEIGHT = 0.78
const ARM_LENGTH = 0.57
const WRIST = new Vector3(0, -ARM_LENGTH / 2, 0)
const HALVES = [1, -1] as const

export const HYBRID_TUNING = {
  solverIterations: 8,
  minimumPullLength: 0.32,
  // Reserve space for the palm offset and compliant spring deflection.
  supportSpan: 0.52,
  loadLever: 0.21,
  catchSlack: 0.018,
  steeringGain: 15,
  steeringLimit: 14,
  reach: ARM_LENGTH * 2 - 0.026,
  gripLockDistance: 0.055,
  catchDistance: 0.045,
  catchSpeed: 3.2,
  wristOffset: 0.045,
  gripLockSpeed: 2.3,
  gripTimeout: 1.4,
  extendedReachTimeout: 2.0,
  gripLoadRamp: 0.11,
  initialGripDistance: 0.075,
  reachImpulse: 3.8,
  reachSpeed: 3.2,
  sweepForward: 0.46,
  sweepHeight: 0.25,
  sweepElbowShare: 0.55,
  shoulderCone: Math.PI * 0.87,
  neckTorque: 34,
  torsoTorque: 77,
  torsoBalance: 178,
  torsoDamping: 18,
  pelvisBalance: 106,
  pelvisDamping: 10,
  pelvisTorque: 36,
  jointDamping: 0.115,
  legBraceHeight: 0.44,
  legSpring: 1750,
  legDamping: 65,
  legForce: 260,
  holdSupport: 0.73,
  pullSupport: 0.90,
  armSpring: 3600,
  armDamping: 440,
  wallAssistDepth: 0.86,
  shoulderTorque: 25,
  maxRecoverySpeed: 0.75,
  fallTime: 0.38,
  recoveryTime: 0.27,
  knockdownSpeed: 4.5,
  impactMinMass: 8,
  impactMinPropSpeed: 2.6,
  impactMinClosingSpeed: 3.0,
} as const

export type PhysicalMode = 'Hanging' | 'Falling' | 'Knockdown' | 'Recovering'
type Shape = { kind: 'box'; width: number; height: number; depth: number }
  | { kind: 'limb'; length: number; radius: number } | { kind: 'head'; radius: number }
type Joint = { joint: RAPIER.ImpulseJoint; a: RAPIER.RigidBody; b: RAPIER.RigidBody }
type Grips = readonly [SurfaceTarget | null, SurfaceTarget | null]
type PointPair = readonly [Vector3Like | null, Vector3Like | null]

export type PhysicalPart = {
  name: string
  body: RAPIER.RigidBody
  shape: Shape
  color: number
  previous: Vector3
  previousRotation: Quaternion
}

class PhysicalHand {
  readonly side: number
  readonly upper: PhysicalPart
  readonly lower: PhysicalPart
  readonly elbow: RAPIER.RevoluteImpulseJoint
  readonly socket: Vector3
  target: SurfaceTarget | null = null
  support: RAPIER.ImpulseJoint | null = null
  length = 1
  restLimit = 1
  load = 0
  seekingTime = 0
  initialGap = 0
  lockedTime = 0
  readonly shoulder = new Vector3()
  readonly wrist = new Vector3()
  readonly socketPoint = new Vector3()
  readonly pull = new Vector3()

  constructor(side: number, upper: PhysicalPart, lower: PhysicalPart, elbow: RAPIER.RevoluteImpulseJoint, socket: Vector3) {
    this.side = side
    this.upper = upper
    this.lower = lower
    this.elbow = elbow
    this.socket = socket
  }
}

export class HybridRagdoll {
  private readonly world: RAPIER.World
  readonly parts: PhysicalPart[] = []
  readonly pelvis: PhysicalPart
  readonly torso: PhysicalPart
  readonly head: PhysicalPart
  mode: PhysicalMode | null = null
  pulling: 'Pulling' | 'Lowering' | 'Holding' = 'Holding'
  pullAssistance = 0
  elapsed = 0
  recoveryDuration: number = HYBRID_TUNING.recoveryTime
  recoveryBlend = 0
  private loadedSide = 0
  landed = false
  readonly footContacts: (number | null)[] = [null, null]
  private groundHeight = 0
  private active = false
  get postureActive() { return this.active && this.mode !== null }
  readonly velocity = new Vector3()
  readonly feet = new Vector3()
  private readonly hands: [PhysicalHand, PhysicalHand]
  private rejectedGrips = 0
  private readonly joints: Joint[] = []
  private readonly stabilizers: { parent: RAPIER.RigidBody; child: RAPIER.RigidBody; torque: number }[] = []
  private readonly legs: { upper: PhysicalPart; lower: PhysicalPart; hip: Vector3; knee: RAPIER.RevoluteImpulseJoint }[] = []
  private readonly fixture: RAPIER.RigidBody
  private readonly rotation = new Quaternion()
  private readonly rootRotation = new Quaternion()
  private readonly relative = new Quaternion()
  private readonly basis = new Matrix4()
  private readonly start = new Vector3()
  private readonly destination = new Vector3()
  private readonly direction = new Vector3()
  private readonly bend = new Vector3()
  private readonly axis = new Vector3()
  private readonly scratch = new Vector3()
  private readonly other = new Vector3()
  private readonly impulse = new Vector3()
  private readonly steering = new Vector3()
  private readonly swingInput = new Vector3()
  private readonly face = new Vector3()
  private readonly neck = new Vector3(0, 0.255, 0)
  private readonly elbowGoal = new Vector3()
  private readonly elbowPoint = new Vector3()
  private readonly reachReaction = new Vector3()
  private readonly spine = new Vector3(0, 0.13, 0)
  private readonly torsoBase = new Vector3(0, -0.20, 0)
  private readonly headBase = new Vector3(0, -0.16, 0)

  constructor(world: RAPIER.World) {
    this.world = world
    this.fixture = world.createRigidBody(RAPIER.RigidBodyDesc.fixed())
    this.pelvis = this.part('Pelvis', { kind: 'box', width: 0.40, height: 0.24, depth: 0.30 }, 15, 0x2d3a4b)
    this.torso = this.part('Torso', { kind: 'box', width: 0.53, height: 0.46, depth: 0.31 }, 22, 0x148782)
    this.head = this.part('Head', { kind: 'head', radius: 0.17 }, 4, 0xcb8c58)
    this.socketJoint(this.pelvis, this.torso, this.spine, this.torsoBase, 38)
    this.socketJoint(this.torso, this.head, this.neck, this.headBase, 8)
    const createHand = (side: 1 | -1) => {
      const label = side === 1 ? 'Left' : 'Right'
      const socket = new Vector3(0.32 * side, 0.15, 0)
      const upper = this.part(label + ' upper arm', { kind: 'limb', length: ARM_LENGTH, radius: 0.065 }, 3, 0x148782)
      const lower = this.part(label + ' forearm', { kind: 'limb', length: ARM_LENGTH, radius: 0.06 }, 2, 0xcb8c58)
      this.connect(this.torso, upper, RAPIER.JointData.spherical(socket, new Vector3(0, ARM_LENGTH / 2, 0)))
      const elbow = this.hinge(upper, lower, WRIST, new Vector3(0, ARM_LENGTH / 2, 0), -0.06, 2.66, 25)
      return new PhysicalHand(side, upper, lower, elbow, socket)
    }
    this.hands = [createHand(1), createHand(-1)]
    for (const side of HALVES) {
      const label = side === 1 ? 'Left' : 'Right'
      const hip = new Vector3(side * 0.145, -0.06, 0)
      const upper = this.part(label + ' thigh', { kind: 'limb', length: 0.36, radius: 0.085 }, 5, 0x2d3a4b)
      const lower = this.part(label + ' shin', { kind: 'limb', length: 0.35, radius: 0.075 }, 2, 0xcb8c58)
      this.socketJoint(this.pelvis, upper, hip, new Vector3(0, 0.18, 0), 14)
      const knee = this.hinge(upper, lower, new Vector3(0, -0.18, 0), new Vector3(0, 0.175, 0), -0.09, 2.5, 12)
      this.legs.push({ upper, lower, hip, knee })
    }
  }

  get gripCount() { return this.hands.reduce((sum, hand) => sum + Number(Boolean(hand.support)), 0) }
  get supportHands() { return (this.hands[0].support ? LEFT_GRAB : 0) | (this.hands[1].support ? RIGHT_GRAB : 0) }
  get tension() { return this.hands[0].load + this.hands[1].load }
  get grips(): readonly [boolean, boolean] { return [Boolean(this.hands[0].support), Boolean(this.hands[1].support)] }

  wristLoad(side: 1 | -1) { return this.hands[side === 1 ? 0 : 1].load }

  readRejectedGrips() {
    const rejected = this.rejectedGrips
    this.rejectedGrips = 0
    return rejected
  }

  shoulder(side: 1 | -1, out: Vector3) {
    return this.point(this.torso.body, this.hands[side === 1 ? 0 : 1].socket, out)
  }

  eye(out: Vector3) {
    return this.point(this.head.body, this.other.set(0, 0.015, 0.11), out)
  }

  wrist(side: 1 | -1, out: Vector3) {
    return this.point(this.hands[side === 1 ? 0 : 1].lower.body, WRIST, out)
  }

  begin(mode: 'Hanging' | 'Knockdown', feet: Vector3Like, heading: number, velocity: Vector3Like,
    targets: Grips, lean?: Vector3Like) {
    this.swingInput.setScalar(0)
    this.loadedSide = 0
    this.landed = false
    this.setPassive(mode === 'Knockdown')
    this.mode = mode
    this.elapsed = 0
    this.rejectedGrips = 0
    this.pullAssistance = 0
    const speed = this.velocity.copy(velocity).clampLength(0, HYBRID_TUNING.knockdownSpeed)
    this.rootRotation.setFromAxisAngle(UP, heading)
    this.rotation.setFromUnitVectors(UP, this.direction.set(
      (lean?.x ?? 0) * 0.008, 1, (lean?.z ?? 0) * 0.008,
    ).normalize()).multiply(this.rootRotation)
    this.place(this.pelvis, this.start.copy(feet).addScaledVector(UP, PELVIS_HEIGHT), this.rotation, speed)
    this.point(this.pelvis.body, this.spine, this.start)
    this.destination.copy(this.torsoBase).applyQuaternion(this.rotation)
    this.place(this.torso, this.start.sub(this.destination), this.rotation, speed)
    this.point(this.torso.body, this.neck, this.start)
    this.destination.copy(this.headBase).applyQuaternion(this.rotation)
    this.place(this.head, this.start.sub(this.destination), this.rotation, speed)

    for (const { upper, lower, hip, knee } of this.legs) {
      if (mode === 'Hanging') knee.configureMotorPosition(0.16, 18, 3.5)
      this.point(this.pelvis.body, hip, this.start)
      this.place(upper, this.start.add(this.destination.set(0, -0.18, 0).applyQuaternion(this.rotation)), this.rotation, speed)
      this.place(lower, this.start.add(this.destination.set(0, -0.355, 0).applyQuaternion(this.rotation)), this.rotation, speed)
    }
    for (let i = 0; i < this.hands.length; i += 1) {
      const hand = this.hands[i]
      const target = targets[i]
      this.point(this.torso.body, hand.socket, this.start)
      this.target(hand, target)
      if (target) this.destination.copy(hand.socketPoint)
      else this.destination.copy(this.start).add(this.direction.set(0.10 * hand.side, -1, 0.12).applyQuaternion(this.rootRotation))
      this.placeArm(hand, speed, target?.normal)
      if (target) this.tryLock(hand, HYBRID_TUNING.initialGripDistance)
    }
    this.recoveryBlend = 0
    this.readPosition()
  }

  step(input: PlayerInput, yaw: number, facing: number, reelIntent: number, targets: Grips, reach: PointPair) {
    this.elapsed += STEP_SECONDS
    this.stabilizeJoints(this.active ? 1 : 0.18)
    if (this.postureActive && this.mode !== 'Hanging') {
      this.driveLanding(facing)
      if (this.mode === 'Falling' && !this.landed) this.steerAirborne(input, yaw)
    }
    for (const hand of this.hands) this.limitShoulder(hand)
    if (this.mode !== 'Hanging') return
    for (let i = 0; i < this.hands.length; i += 1) {
      const hand = this.hands[i]
      const target = targets[i]
      this.target(hand, target && validSurface(target.surface) ? target : null)
      if (hand.target && !hand.support) {
        this.tryLock(hand, HYBRID_TUNING.gripLockDistance, HYBRID_TUNING.gripLockSpeed)
        if (!hand.seekingTime) hand.initialGap = hand.wrist.distanceTo(hand.socketPoint)
        hand.seekingTime += STEP_SECONDS
        const approaching = hand.initialGap - hand.wrist.distanceTo(hand.socketPoint) > 0.55
          && hand.shoulder.distanceTo(hand.socketPoint) <= ARM_LENGTH * 2
        const timeout = approaching ? HYBRID_TUNING.extendedReachTimeout : HYBRID_TUNING.gripTimeout
        if (!hand.support && hand.seekingTime >= timeout) {
          this.rejectedGrips |= hand.side === 1 ? LEFT_GRAB : RIGHT_GRAB
          this.target(hand, null)
        }
      }
      if (!hand.support && (hand.target || reach[i])) this.seek(hand, hand.target ? hand.socketPoint : reach[i]!)
      // Rest with a bent free arm. Keep the wrist off the straight down singularity.
      else if (!hand.support) hand.elbow.configureMotorPosition(0.55, 12, 2.5)
    }
    if (!this.hands.some((hand) => hand.target)) {
      this.fall()
      this.driveLanding(facing)
      return
    }

    const count = this.gripCount
    const lift = MathUtils.smoothstep(-reelIntent, 0.12, 0.70)
    const lower = MathUtils.smoothstep(reelIntent, 0.12, 0.70)
    const reelRate = lower * HANG_TUNING.lowerSpeed - lift
      * (count === 2 ? HANG_TUNING.twoHandPullSpeed : HANG_TUNING.oneHandPullSpeed)
    this.pulling = 'Holding'
    let total = 0
    const leftY = this.hands[0].support ? targets[0]!.point.y : -Infinity
    const rightY = this.hands[1].support ? targets[1]!.point.y : -Infinity
    let leftShare = Number(this.hands[0].support !== null)
    if (count === 2) {
      const difference = leftY - rightY
      const preferred = 0.5 + 0.5 * Math.sign(difference)
        * MathUtils.smoothstep(Math.abs(difference), 0.035, HANG_TUNING.staggeredAnchorHeight + 0.06)
      const leftTime = this.hands[0].lockedTime
      const rightTime = this.hands[1].lockedTime
      const transfer = MathUtils.smoothstep(Math.min(leftTime, rightTime), 0, HYBRID_TUNING.gripLoadRamp)
      const previous = leftTime === rightTime ? 0.5 : Number(leftTime > rightTime)
      leftShare = MathUtils.lerp(previous, preferred, transfer)
    }
    this.loadedSide = MathUtils.damp(this.loadedSide, count ? leftShare * 2 - 1 : 0, 10, STEP_SECONDS)
    for (const hand of this.hands) {
      hand.load = 0
      if (!hand.support || !hand.target) continue
      hand.lockedTime += STEP_SECONDS
      const loadRamp = MathUtils.smoothstep(hand.lockedTime, 0, HYBRID_TUNING.gripLoadRamp)
      this.point(this.torso.body, hand.socket, hand.shoulder)
      this.point(hand.lower.body, WRIST, hand.wrist)
      const nextLength = MathUtils.clamp(hand.length + reelRate * STEP_SECONDS, HYBRID_TUNING.minimumPullLength, hand.restLimit)
      if (nextLength !== hand.length) this.pulling = nextLength < hand.length ? 'Pulling' : 'Lowering'
      hand.length = nextLength
      this.direction.copy(hand.wrist).sub(hand.shoulder)
      const distance = this.direction.length()
      const weight = hand.side === 1 ? leftShare : 1 - leftShare
      if (distance > hand.length - 0.018 && this.direction.y > 0.028) {
        hand.pull.copy(this.direction).multiplyScalar(1 / distance)
        const normal = hand.target.normal
        if (Math.abs(normal.y) < 0.96) {
          const depth = this.scratch.copy(hand.shoulder).sub(hand.wrist).dot(normal)
          // Keep a settled, outstretched arm from spending its force budget
          // pressing into the wall. A distant grip still pulls toward the face.
          const influence = 1 - MathUtils.smoothstep(depth, 0.16, HYBRID_TUNING.wallAssistDepth)
          hand.pull.addScaledVector(normal, -Math.min(0, hand.pull.dot(normal)) * influence).normalize()
        }
        const speed = this.scratch.copy(this.torso.body.velocityAtPoint(hand.shoulder)).dot(hand.pull)
        // Brace a taut arm against gravity even with a neutral camera. Slack
        // arms and lower grips cannot add a second copy of the player's weight.
        const taut = MathUtils.smoothstep(distance - hand.length, -0.018, 0.02)
        const support = MathUtils.lerp(HYBRID_TUNING.holdSupport * taut * (1 - lower), HYBRID_TUNING.pullSupport, lift)
        const preLoad = -GRAVITY * HANG_TUNING.mass * weight * support
        hand.load = MathUtils.clamp(HYBRID_TUNING.armSpring * (distance - hand.length) - HYBRID_TUNING.armDamping * speed + preLoad,
          0, HANG_TUNING.oneHandForce * loadRamp)
        total += hand.load
      }
      const bend = MathUtils.smoothstep(ARM_LENGTH * 2 - hand.length, 0, 0.82)
      hand.elbow.configureMotorPosition(Math.max(lift, bend) * loadRamp * 1.62 + 0.12, 11, 3.2)
    }
    const scale = total > HANG_TUNING.twoHandForce ? HANG_TUNING.twoHandForce / total : 1
    let verticalSupport = 0
    for (const hand of this.hands) {
      hand.load *= scale
      if (!hand.load) continue
      verticalSupport += hand.pull.y * hand.load
      this.impulse.copy(hand.pull).multiplyScalar(hand.load * STEP_SECONDS)
      this.scratch.copy(this.torso.body.worldCom()).lerp(hand.shoulder, HYBRID_TUNING.loadLever)
      this.torso.body.applyImpulseAtPoint(this.impulse, this.scratch, true)
      hand.lower.body.applyImpulseAtPoint(this.impulse.negate(), hand.wrist, true)
    }
    this.pullAssistance = lift ? Math.max(0, verticalSupport + GRAVITY * HANG_TUNING.mass) : 0

    this.swing(input, yaw, lift > 0.1)
    this.balance(facing)
    if (count) {
      // A low handhold should bend the arms while the legs are planted.
      // Keep the legs under the hips for the free hand to join the brace.
      const braced = this.landed && Math.max(leftY, rightY) - this.feet.y < 1.48
      // Let the trailing leg tuck into a swing while the loaded side
      // remains extended. The rigid bodies still take the contact load.
      const velocity = this.pelvis.body.linvel()
      const swing = Math.min(1, Math.hypot(velocity.x, velocity.z) / 2.1)
      for (const [index, { knee }] of this.legs.entries()) {
        const trailing = 0.5 * (1 - this.loadedSide * HALVES[index])
        knee.configureMotorPosition(0.16 + 0.16 * lift + 0.16 * swing * trailing, braced ? 1900 : 24, braced ? 76 : 4.8)
      }
      this.braceLegs()
    }
  }

  fall() {
    this.releaseHands()
    this.landed = false
    this.mode = 'Falling'
    this.elapsed = 0
  }

  knockdown(velocity: Vector3Like) {
    this.releaseHands()
    this.landed = false
    this.setPassive(true)
    this.mode = 'Knockdown'
    this.elapsed = 0
    this.impulse.copy(velocity).clampLength(0, HYBRID_TUNING.knockdownSpeed)
    for (const part of this.parts) part.body.applyImpulse(this.scratch.copy(this.impulse).multiplyScalar(part.body.mass()), true)
  }

  private setPassive(passive: boolean) {
    this.active = !passive
    for (const { body } of [this.pelvis, this.torso]) body.setAngularDamping(passive ? 1.8 : 8)
    for (const { knee } of this.legs) knee.setMotorMaxForce(passive ? 0 : 12)
    for (const { elbow } of this.hands) elbow.setMotorMaxForce(passive ? 0 : 25)
  }

  readyToRecover() {
    return this.elapsed >= HYBRID_TUNING.fallTime
      && this.velocity.lengthSq() < HYBRID_TUNING.maxRecoverySpeed ** 2
  }

  startRecovery() {
    this.setPassive(false)
    this.mode = 'Recovering'
    this.elapsed = 0
  }

  shiftForRecovery(destination: Vector3Like) {
    this.steering.copy(destination).sub(this.pelvis.body.translation()).setY(0).multiplyScalar(4).clampLength(0, 0.55)
    this.scratch.copy(this.pelvis.body.linvel()).setY(0)
    this.steering.sub(this.scratch).clampLength(0, 0.20)
    // A shin or shoulder can catch on the counter when only the pelvis is
    // nudged. Once settled, share the same horizontal correction by mass.
    // A clear nearby standing position must still exist on this tick.
    if (this.elapsed > 1.25) {
      this.steering.clampLength(0, 6 * STEP_SECONDS)
      for (const { body } of this.parts) {
        body.applyImpulse(this.impulse.copy(this.steering).multiplyScalar(body.mass()), true)
      }
      return
    }
    this.pelvis.body.applyImpulse(this.impulse.copy(this.steering).multiplyScalar(this.pelvis.body.mass()), true)
    this.torso.body.applyImpulse(this.impulse.copy(this.steering).multiplyScalar(this.torso.body.mass()), true)
  }

  prepareStep() {
    if (!this.mode) return
    for (const { body, previous, previousRotation } of this.parts) {
      previous.copy(body.translation())
      previousRotation.copy(body.rotation())
    }
  }

  readPosition() {
    this.footContacts.fill(null)
    if (this.postureActive) {
      this.landed = false
      for (const [index, { lower }] of this.legs.entries()) {
        const foot = lower.body.collider(0)
        this.world.contactPairsWith(foot, other => {
          if (other.isSensor()) return
          this.world.contactPair(foot, other, (manifold, flipped) => {
            if (manifold.numContacts() && manifold.contactDist(0) <= 0.008 && manifold.normal().y * (flipped ? 1 : -1) > 0.65) {
              this.landed = true
              // The shin centreline can be several cm above a sloping
              // contact. Retarget the shoe to the actual support plane.
              const point = flipped ? manifold.localContactPoint1(0) : manifold.localContactPoint2(0)
              if (point) this.footContacts[index] = this.scratch.copy(point)
                .applyQuaternion(this.rotation.copy(other.rotation())).y + other.translation().y
              this.groundHeight = this.point(lower.body, this.scratch.set(0, -0.175, 0), this.other).y
            }
          })
        })
      }
    }
    this.feet.copy(this.pelvis.body.translation()).addScaledVector(UP, -PELVIS_HEIGHT)
    this.velocity.copy(this.pelvis.body.linvel())
    if (this.mode === 'Recovering') this.recoveryBlend = MathUtils.smoothstep(this.elapsed, 0, this.recoveryDuration)
  }

  stop() {
    if (!this.mode) return
    this.releaseHands()
    for (const part of this.parts) part.body.setEnabled(false)
    this.landed = false
    this.mode = null
    this.recoveryBlend = 0
  }

  wristError() {
    let error = 0
    for (const hand of this.hands) {
      if (hand.support && hand.target) {
        error = Math.max(error, this.point(hand.lower.body, WRIST, this.scratch).distanceTo(hand.socketPoint))
      }
    }
    return error
  }

  articulationError() {
    let error = 0
    for (const { joint, a, b } of this.joints) {
      const p1 = this.point(a, joint.anchor1(), this.scratch)
      const p2 = this.point(b, joint.anchor2(), this.other)
      error = Math.max(error, p1.distanceTo(p2))
    }
    return error
  }

  private part(name: string, shape: Shape, mass: number, color: number): PhysicalPart {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setEnabled(false).setCanSleep(false)
      .setCcdEnabled(true).setAdditionalSolverIterations(HYBRID_TUNING.solverIterations)
      .setLinearDamping(0.15).setAngularDamping(1.8))
    const desc = shape.kind === 'box' ? RAPIER.ColliderDesc.cuboid(shape.width / 2, shape.height / 2, shape.depth / 2)
      : shape.kind === 'head' ? RAPIER.ColliderDesc.ball(shape.radius)
      : RAPIER.ColliderDesc.capsule(shape.length / 2 - shape.radius - 0.025, shape.radius)
    this.world.createCollider(desc.setMass(mass).setFriction(0.28).setCollisionGroups(PLAYER_GROUPS), body)
    const part = { name, shape, body, color, previous: new Vector3(), previousRotation: new Quaternion() }
    this.parts.push(part)
    return part
  }

  private connect(a: PhysicalPart, b: PhysicalPart, data: RAPIER.JointData) {
    const joint = this.world.createImpulseJoint(data, a.body, b.body, true)
    joint.setContactsEnabled(false)
    this.joints.push({ joint, a: a.body, b: b.body })
    return joint
  }

  private socketJoint(a: PhysicalPart, b: PhysicalPart, aPoint: Vector3, bPoint: Vector3, torque: number) {
    this.connect(a, b, RAPIER.JointData.spherical(aPoint, bPoint))
    this.stabilizers.push({ parent: a.body, child: b.body, torque })
  }

  private stabilizeJoints(strength: number) {
    for (const { parent, child, torque: passive } of this.stabilizers) {
      const leg = parent === this.pelvis.body && child !== this.torso.body
      const torque = this.active && child === this.head.body ? HYBRID_TUNING.neckTorque
        : leg && this.active && this.mode !== 'Hanging' ? 36 : passive
      this.relative.copy(parent.rotation()).multiply(this.rotation.copy(child.rotation()).invert())
      const sign = this.relative.w >= 0 ? 1 : -1
      this.impulse.set(this.relative.x, this.relative.y, this.relative.z).multiplyScalar(torque * sign * 1.3)
      const damping = this.active ? HYBRID_TUNING.jointDamping : 0.08
      this.impulse.addScaledVector(this.scratch.copy(parent.angvel()).sub(child.angvel()), torque * damping)
      limitMagnitude(this.impulse, torque * strength)
      child.applyTorqueImpulse(this.impulse.multiplyScalar(STEP_SECONDS), true)
      parent.applyTorqueImpulse(this.impulse.negate(), true)
    }
  }

  private hinge(a: PhysicalPart, b: PhysicalPart, aPoint: Vector3, bPoint: Vector3, min: number, max: number, torque: number) {
    const joint = this.connect(a, b, RAPIER.JointData.revolute(aPoint, bPoint, X)) as RAPIER.RevoluteImpulseJoint
    joint.setLimits(min, max)
    joint.setMotorMaxForce(torque)
    joint.configureMotorPosition(0.13, torque * 0.30, torque * 0.10)
    return joint
  }

  private point(body: RAPIER.RigidBody, local: Vector3Like, out: Vector3) {
    return out.copy(local).applyQuaternion(this.rotation.copy(body.rotation())).add(body.translation())
  }

  private place(part: PhysicalPart, position: Vector3, rotation: Quaternion, velocity: Vector3) {
    part.body.setEnabled(true)
    part.body.setTranslation(position, true)
    part.body.setRotation(rotation, true)
    part.body.setLinvel(velocity, true)
    part.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
    part.previous.copy(position)
    part.previousRotation.copy(rotation)
  }

  private placeArm(hand: PhysicalHand, speed: Vector3, normal?: Vector3Like) {
    this.armGoals(hand.side, this.start, this.destination, normal ?? FORWARD)
    this.scratch.copy(this.elbowGoal).sub(this.start).normalize()
    this.other.copy(this.destination).sub(this.elbowGoal).normalize()
    this.axis.crossVectors(this.scratch, this.other).normalize()
    this.boneRotation(this.scratch)
    this.place(hand.upper, this.start.lerp(this.elbowGoal, 0.5), this.rotation, speed)
    this.boneRotation(this.other)
    this.place(hand.lower, this.destination.lerp(this.elbowGoal, 0.5), this.rotation, speed)
  }

  private armGoals(side: number, shoulder: Vector3, goal: Vector3, pole: Vector3Like) {
    this.direction.copy(goal).sub(shoulder)
    const length = MathUtils.clamp(this.direction.length(), 0.33, ARM_LENGTH * 2 - 0.012)
    if (this.direction.lengthSq() < 1e-6) this.direction.copy(DOWN)
    this.direction.normalize()
    goal.copy(shoulder).addScaledVector(this.direction, length)
    this.bend.copy(pole).addScaledVector(this.direction, -this.direction.dot(pole))
    if (this.bend.lengthSq() < 0.01) this.bend.set(side, 0, 0).addScaledVector(this.direction, -side * this.direction.x)
    this.bend.normalize()
    const height = Math.sqrt(ARM_LENGTH ** 2 - (length * 0.5) ** 2)
    this.elbowGoal.copy(shoulder).addScaledVector(this.direction, length * 0.5).addScaledVector(this.bend, height)
  }

  private boneRotation(direction: Vector3) {
    this.bend.crossVectors(direction, this.axis)
    this.basis.makeBasis(this.axis, direction.negate(), this.bend)
    this.rotation.setFromRotationMatrix(this.basis)
  }

  private target(hand: PhysicalHand, target: SurfaceTarget | null) {
    if (hand.target === target) return
    if (hand.support) this.world.removeImpulseJoint(hand.support, true)
    hand.support = null
    hand.target = target
    if (target) hand.socketPoint.copy(target.point).addScaledVector(target.normal, HYBRID_TUNING.wristOffset)
    hand.load = 0
    hand.seekingTime = 0
    hand.lockedTime = 0
    hand.elbow.configureMotorPosition(0.18, 4, 1.8)
  }

  private tryLock(hand: PhysicalHand, tolerance: number, speed = Infinity) {
    if (!hand.target || hand.support) return
    this.point(hand.lower.body, WRIST, hand.wrist)
    const gap = hand.wrist.distanceTo(hand.socketPoint)
    // Catch a wrist that is already at the surface even during a swing.
    // The original distance and speed gates still apply outside this band.
    const permittedSpeed = gap <= HYBRID_TUNING.catchDistance ? Math.max(speed, HYBRID_TUNING.catchSpeed) : speed
    if (gap > tolerance || this.scratch.copy(hand.lower.body.velocityAtPoint(hand.wrist)).lengthSq() > permittedSpeed ** 2) return
    this.point(this.torso.body, hand.socket, hand.shoulder)
    // At a high catch retain the vertical separation. The arm can brace the
    // torso against sag without reeling the player up to an overhead grip.
    hand.restLimit = Math.min(ARM_LENGTH * 2, Math.max(HYBRID_TUNING.supportSpan,
      hand.wrist.y - hand.shoulder.y + HYBRID_TUNING.catchSlack))
    hand.length = MathUtils.clamp(hand.wrist.distanceTo(hand.shoulder), HYBRID_TUNING.minimumPullLength, hand.restLimit)
    hand.support = this.world.createImpulseJoint(
      RAPIER.JointData.spherical(hand.socketPoint, WRIST), this.fixture, hand.lower.body, true,
    )
  }

  private seek(hand: PhysicalHand, goal: Vector3Like) {
    this.point(hand.lower.body, WRIST, hand.wrist)
    this.point(this.torso.body, hand.socket, hand.shoulder)
    this.face.copy(FORWARD).applyQuaternion(this.rootRotation).negate()
    this.armGoals(hand.side, hand.shoulder, this.destination.copy(goal), hand.target?.normal ?? this.face)
    // A straight arm pointing opposite its goal has almost no moment arm.
    // Route the wrist out to its own side until the elbow can flex, preserving
    // the speed, impulse, reaction and actual contact checks below.
    const down = hand.shoulder.y - hand.wrist.y
    // Lift a free wrist clear of a low lip before driving it inward. The
    // actual lock still requires contact with the selected socket.
    const target = hand.target
    const lowRim = target?.standTop !== undefined && target.standTop - target.point.y <= 0.08
      && goal.y < hand.shoulder.y - 0.32
    if (target && (target.normal.y > 0.98 || lowRim) && goal.y > hand.wrist.y + 0.035) {
      const above = MathUtils.smoothstep(goal.y - hand.wrist.y, 0.035, 0.20)
      this.scratch.copy(hand.shoulder).sub(goal).setY(0).normalize()
      if (lowRim) this.elbowGoal.y += 0.22 * above
      this.destination.addScaledVector(this.scratch, 0.22 * above)
      this.destination.y += 0.12 * above
    }
    if (down > 0.88 && (hand.target ? goal.y > hand.shoulder.y - 0.30 : this.destination.y > hand.shoulder.y + 0.25)) {
      const sweep = MathUtils.smoothstep(down, 0.88, 1.06)
      hand.elbow.configureMotorPosition(1.75, 18, 2.5)
      this.scratch.copy(X).applyQuaternion(this.rootRotation).multiplyScalar(hand.side)
      this.scratch.y = HYBRID_TUNING.sweepHeight
      this.scratch.addScaledVector(this.face, -HYBRID_TUNING.sweepForward)
      this.elbowGoal.addScaledVector(this.scratch, HYBRID_TUNING.sweepElbowShare * sweep)
      this.destination.lerp(this.scratch.add(hand.shoulder), sweep)
    } else hand.elbow.configureMotorPosition(0.18, 4, 1.8)
    this.impulse.copy(this.destination).sub(hand.wrist).multiplyScalar(27).clampLength(0, HYBRID_TUNING.reachSpeed)
      .sub(hand.lower.body.velocityAtPoint(hand.wrist)).multiplyScalar(0.85)
    limitMagnitude(this.impulse, HYBRID_TUNING.reachImpulse)
    hand.lower.body.applyImpulseAtPoint(this.impulse, hand.wrist, true)
    this.reachReaction.copy(this.impulse)
    this.point(hand.upper.body, WRIST, this.elbowPoint)
    this.impulse.copy(this.elbowGoal).sub(this.elbowPoint).multiplyScalar(14)
      .addScaledVector(hand.upper.body.velocityAtPoint(this.elbowPoint), -0.45)
    limitMagnitude(this.impulse, 1.8)
    hand.upper.body.applyImpulseAtPoint(this.impulse, this.elbowPoint, true)
    this.torso.body.applyImpulse(this.reachReaction.add(this.impulse).negate(), true)
  }

  private releaseHands() {
    for (const hand of this.hands) this.target(hand, null)
  }

  private driveLanding(facing: number) {
    // Preserve the release velocity. Only posture torques act in free flight.
    this.steering.setScalar(0)
    this.balance(facing)
    const settle = this.mode === 'Recovering' ? this.recoveryBlend : 0
    if (this.mode === 'Recovering' && this.recoveryDuration > HYBRID_TUNING.recoveryTime) {
      // A longer combat get-up starts only on a verified floor. Bleed
      // residual slide across the whole chain so the pelvis doesn't drift
      // off its clear standing spot while the planted legs straighten.
      const brake = 1 - Math.exp(-10 * STEP_SECONDS)
      for (const { body } of this.parts) {
        const v = body.linvel()
        body.applyImpulse(this.impulse.set(-v.x, 0, -v.z).multiplyScalar(brake * body.mass()), true)
      }
    }
    for (const { knee } of this.legs) {
      knee.setMotorMaxForce(62)
      knee.configureMotorPosition(0.24 - 0.11 * settle, 3200, 95)
    }
    if (this.landed) {
      this.braceLegs()
      // Absorb downward momentum across the trunk while the planted shins
      // take load. The floor supplies the reaction only after foot contact.
      const speed = this.pelvis.body.linvel().y
      const height = this.pelvis.body.translation().y - this.groundHeight
      const lift = MathUtils.clamp(-GRAVITY + 230 * (0.73 - height) - speed * 23, 0, 68)
      for (const { body } of [this.pelvis, this.torso]) {
        body.applyImpulse(this.impulse.set(0, body.mass() * lift * STEP_SECONDS, 0), true)
      }
    }
  }

  private steerAirborne(input: PlayerInput, yaw: number) {
    const sin = Math.sin(yaw), cos = Math.cos(yaw)
    this.direction.set(input.forward * sin - input.right * cos, 0, input.forward * cos + input.right * sin)
      .clampLength(0, 1).multiplyScalar(1.8 * STEP_SECONDS)
    if (!this.direction.lengthSq()) return
    for (const { body } of this.parts) {
      body.applyImpulse(this.impulse.copy(this.direction).multiplyScalar(body.mass()), true)
    }
  }

  private limitShoulder(hand: PhysicalHand) {
    this.direction.copy(DOWN).applyQuaternion(this.rotation.copy(hand.upper.body.rotation()))
    this.other.copy(DOWN).applyQuaternion(this.rotation.copy(this.torso.body.rotation()))
    const angle = this.direction.angleTo(this.other)
    if (angle < HYBRID_TUNING.shoulderCone) return
    this.impulse.crossVectors(this.direction, this.other).normalize()
      .multiplyScalar(Math.min(HYBRID_TUNING.shoulderTorque, (angle - HYBRID_TUNING.shoulderCone) * 100) * STEP_SECONDS)
    hand.upper.body.applyTorqueImpulse(this.impulse, true)
    this.torso.body.applyTorqueImpulse(this.impulse.negate(), true)
  }

  private swing(input: PlayerInput, yaw: number, lifting: boolean) {
    const sin = Math.sin(yaw)
    const cos = Math.cos(yaw)
    const gain = HYBRID_TUNING.steeringGain / Math.max(1, Math.hypot(input.forward, input.right))
    const v = this.pelvis.body.linvel()
    this.scratch.set(input.forward * sin - input.right * cos, 0, input.forward * cos + input.right * sin)
    this.scratch.multiplyScalar(gain)
    const redirecting = this.swingInput.lengthSq() > 0.01 && this.scratch.dot(this.swingInput) < 0.95
      * Math.sqrt(this.scratch.lengthSq() * this.swingInput.lengthSq())
    this.swingInput.lerp(this.scratch, redirecting ? 1 - Math.exp(-8 * STEP_SECONDS) : 1)
    this.steering.copy(this.swingInput).addScaledVector(v, -0.8).setY(0)
    for (const hand of this.hands) {
      if (!hand.support || !hand.target || Math.abs(hand.target.normal.y) > 0.5) continue
      const normal = hand.target.normal
      const depth = this.scratch.copy(this.pelvis.body.translation()).sub(hand.target.point).dot(normal)
      // Low lip contacts need room for the standing capsule. Brake into
      // the face before the hips can slide inside the checked mantle path.
      const lip = hand.target.standTop ?? hand.target.surface.standTop
      const atLip = lip !== undefined && lip - hand.target.point.y <= 0.4
      const clearance = atLip ? 0.49 : 0.40
      // Forward input requests an ascent in the bracing zone. Leave room
      // for the wrist and torso instead of pinning the hips to the wall.
      if ((lifting || atLip) && depth < clearance + 0.12) {
        this.steering.addScaledVector(normal, -Math.min(0, this.steering.dot(normal)))
      }
      if (depth < clearance) {
        const approach = this.scratch.copy(v).dot(normal)
        const outward = MathUtils.clamp((clearance - depth) * (atLip ? 90 : 40)
          - approach * (atLip ? 12 : 5), 0, atLip ? 10 : 4)
        this.steering.addScaledVector(normal, outward / this.gripCount)
      }
    }
    limitMagnitude(this.steering, HYBRID_TUNING.steeringLimit)
    this.impulse.copy(this.steering).multiplyScalar(this.pelvis.body.mass() * STEP_SECONDS)
    this.pelvis.body.applyImpulse(this.impulse, true)
    this.torso.body.applyImpulse(this.impulse.multiplyScalar(0.75), true)
  }

  private braceLegs() {
    // A compressed leg can brace against the floor. The opposing impulses
    // cannot lift the centre of mass in midair. Leave extended legs free to swing.
    const pelvis = this.pelvis.body
    const height = pelvis.translation().y
    const velocity = pelvis.linvel().y
    for (const { lower } of this.legs) {
      const shin = lower.body
      const compression = HYBRID_TUNING.legBraceHeight - (height - shin.translation().y)
      if (compression <= 0) continue
      const speed = velocity - shin.linvel().y
      const force = MathUtils.clamp(compression * HYBRID_TUNING.legSpring - speed * HYBRID_TUNING.legDamping,
        0, HYBRID_TUNING.legForce)
      pelvis.applyImpulse(this.impulse.set(0, force * STEP_SECONDS, 0), true)
      shin.applyImpulse(this.impulse.negate(), true)
    }
  }

  // Separate the twist about world up from swing. A cross product alone
  // loses the restoring moment at a half turn. Facing comes from the grip.
  private upright(body: RAPIER.RigidBody, up: Vector3, facing: number, stiffness: number,
    damping: number, yawGain: number) {
    this.rotation.copy(body.rotation())
    this.scratch.copy(UP).applyQuaternion(this.rotation)
    this.impulse.crossVectors(this.scratch, up).multiplyScalar(stiffness)
    const omega = body.angvel()
    this.impulse.addScaledVector(omega, -damping)
    const twist = facing - 2 * Math.atan2(this.rotation.y, this.rotation.w)
    const error = Math.atan2(Math.sin(twist), Math.cos(twist))
    this.impulse.y = MathUtils.clamp(error, -1.25, 1.25) * yawGain - omega.y * damping * 1.35
    // Brake bursts from contact and sudden changes of load before the
    // regular spring saturates. The same torque budget covers both terms.
    const speed = this.other.copy(omega).length()
    if (speed > 1.8) this.impulse.addScaledVector(omega, -damping * (speed - 1.8))
  }

  private balance(facing: number) {
    this.rootRotation.setFromAxisAngle(UP, facing)
    const lean = this.mode === 'Hanging' ? this.loadedSide * 0.13 : 0
    this.direction.copy(UP).addScaledVector(this.steering, 0.027)
    this.direction.x += Math.cos(facing) * lean
    this.direction.z -= Math.sin(facing) * lean
    this.direction.normalize()
    this.upright(this.torso.body, this.direction, facing, HYBRID_TUNING.torsoBalance,
      HYBRID_TUNING.torsoDamping, 45)
    // Scale the drive with the supported mass, then respect the existing
    // torque ceilings. Keep some roll from the loaded shoulder.
    this.impulse.multiplyScalar(this.torso.body.mass() / 22)
    limitMagnitude(this.impulse, HYBRID_TUNING.torsoTorque)
    this.torso.body.applyTorqueImpulse(this.impulse.multiplyScalar(STEP_SECONDS), true)
    // Independent pelvic balance allows the hips and legs to lag behind steering.
    const hips = this.pelvis.body
    this.upright(hips, UP, facing, HYBRID_TUNING.pelvisBalance, HYBRID_TUNING.pelvisDamping, 21)
    this.impulse.multiplyScalar(hips.mass() / 15)
    limitMagnitude(this.impulse, HYBRID_TUNING.pelvisTorque)
    hips.applyTorqueImpulse(this.impulse.multiplyScalar(STEP_SECONDS), true)
  }
}
