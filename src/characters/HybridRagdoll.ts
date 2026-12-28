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
  reach: ARM_LENGTH * 2 - 0.026,
  gripLockDistance: 0.055,
  wristOffset: 0.045,
  gripLockSpeed: 2.3,
  gripTimeout: 1.4,
  gripLoadRamp: 0.13,
  initialGripDistance: 0.075,
  reachImpulse: 3.8,
  reachSpeed: 3.2,
  shoulderCone: Math.PI * 0.87,
  torsoTorque: 42,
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
  load = 0
  seekingTime = 0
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
  recoveryBlend = 0
  readonly velocity = new Vector3()
  readonly feet = new Vector3()
  private readonly hands: [PhysicalHand, PhysicalHand]
  private rejectedGrips = 0
  private readonly joints: Joint[] = []
  private readonly stabilizers: { parent: RAPIER.RigidBody; child: RAPIER.RigidBody; torque: number }[] = []
  private readonly legs: { upper: PhysicalPart; lower: PhysicalPart; hip: Vector3 }[] = []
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
      this.hinge(upper, lower, new Vector3(0, -0.18, 0), new Vector3(0, 0.175, 0), -0.09, 2.5, 12)
      this.legs.push({ upper, lower, hip })
    }
  }

  get gripCount() { return this.hands.reduce((sum, hand) => sum + Number(Boolean(hand.support)), 0) }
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

    for (const { upper, lower, hip } of this.legs) {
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

  step(input: PlayerInput, yaw: number, facing: number, elevation: number, targets: Grips, reach: PointPair) {
    this.elapsed += STEP_SECONDS
    this.stabilizeJoints(this.mode === 'Hanging' ? 1 : 0.30)
    for (const hand of this.hands) this.limitShoulder(hand)
    if (this.mode !== 'Hanging') return
    for (let i = 0; i < this.hands.length; i += 1) {
      const hand = this.hands[i]
      const target = targets[i]
      this.target(hand, target && validSurface(target.surface) ? target : null)
      if (hand.target && !hand.support) {
        this.tryLock(hand, HYBRID_TUNING.gripLockDistance, HYBRID_TUNING.gripLockSpeed)
        hand.seekingTime += STEP_SECONDS
        if (!hand.support && hand.seekingTime >= HYBRID_TUNING.gripTimeout) {
          this.rejectedGrips |= hand.side === 1 ? LEFT_GRAB : RIGHT_GRAB
          this.target(hand, null)
        }
      }
      if (!hand.support && (hand.target || reach[i])) this.seek(hand, hand.target ? hand.socketPoint : reach[i]!)
    }
    if (!this.hands.some((hand) => hand.target)) {
      this.fall()
      return
    }

    const count = this.gripCount
    const lift = MathUtils.smoothstep(-elevation, 0.12, 0.70)
    const reaching = this.hands.some((hand, index) => !hand.support && (hand.target || reach[index]))
    const lower = reaching ? 0 : MathUtils.smoothstep(elevation, 0.12, 0.70)
    const reelRate = lower * HANG_TUNING.lowerSpeed - lift
      * (count === 2 ? HANG_TUNING.twoHandPullSpeed : HANG_TUNING.oneHandPullSpeed)
    this.pulling = 'Holding'
    let total = 0
    const heights = this.hands.map((hand) => hand.support ? hand.target?.point.y ?? -Infinity : -Infinity)
    const highest = Math.max(...heights)
    const staggered = count === 2 && highest - Math.min(...heights) >= HANG_TUNING.staggeredAnchorHeight
    for (const hand of this.hands) {
      hand.load = 0
      if (!hand.support || !hand.target) continue
      hand.lockedTime += STEP_SECONDS
      const loadRamp = MathUtils.smoothstep(hand.lockedTime, 0, HYBRID_TUNING.gripLoadRamp)
      this.point(this.torso.body, hand.socket, hand.shoulder)
      this.point(hand.lower.body, WRIST, hand.wrist)
      const nextLength = MathUtils.clamp(hand.length + reelRate * STEP_SECONDS, HYBRID_TUNING.minimumPullLength, ARM_LENGTH * 2)
      if (nextLength !== hand.length) this.pulling = nextLength < hand.length ? 'Pulling' : 'Lowering'
      hand.length = nextLength
      this.direction.copy(hand.wrist).sub(hand.shoulder)
      const distance = this.direction.length()
      const weight = staggered ? Number(hand.target.point.y === highest) : 1 / count
      if (distance > hand.length - 0.018 && this.direction.y > 0.028) {
        hand.pull.copy(this.direction).multiplyScalar(1 / distance)
        const normal = hand.target.normal
        if (Math.abs(normal.y) < 0.35) {
          const depth = this.scratch.copy(hand.shoulder).sub(hand.wrist).dot(normal)
          const influence = 1 - MathUtils.smoothstep(depth, 0.16, 0.55)
          hand.pull.addScaledVector(normal, -Math.min(0, hand.pull.dot(normal)) * influence).normalize()
        }
        const speed = this.scratch.copy(this.torso.body.velocityAtPoint(hand.shoulder)).dot(hand.pull)
        const preLoad = -GRAVITY * HANG_TUNING.mass * 0.87 * weight * lift
        hand.load = MathUtils.clamp(3100 * (distance - hand.length) - 360 * speed + preLoad,
          0, HANG_TUNING.oneHandForce * loadRamp)
        total += hand.load
      }
      hand.elbow.configureMotorPosition(lift * loadRamp * 1.62 + 0.12, 9, 2.5)
    }
    const scale = total > HANG_TUNING.twoHandForce ? HANG_TUNING.twoHandForce / total : 1
    let verticalSupport = 0
    for (const hand of this.hands) {
      hand.load *= scale
      if (!hand.load) continue
      verticalSupport += hand.pull.y * hand.load
      this.impulse.copy(hand.pull).multiplyScalar(hand.load * STEP_SECONDS)
      this.scratch.copy(this.torso.body.worldCom()).lerp(hand.shoulder, 0.28)
      this.torso.body.applyImpulseAtPoint(this.impulse, this.scratch, true)
      hand.lower.body.applyImpulseAtPoint(this.impulse.negate(), hand.wrist, true)
    }
    this.pullAssistance = Math.max(0, verticalSupport + GRAVITY * HANG_TUNING.mass)

    this.swing(input, yaw)
    this.balance(facing)
  }

  fall() {
    this.releaseHands()
    this.mode = 'Falling'
    this.elapsed = 0
  }

  knockdown(velocity: Vector3Like) {
    this.releaseHands()
    this.mode = 'Knockdown'
    this.elapsed = 0
    this.impulse.copy(velocity).clampLength(0, HYBRID_TUNING.knockdownSpeed)
    for (const part of this.parts) part.body.applyImpulse(this.scratch.copy(this.impulse).multiplyScalar(part.body.mass()), true)
  }

  readyToRecover() {
    return this.elapsed >= HYBRID_TUNING.fallTime
      && this.velocity.lengthSq() < HYBRID_TUNING.maxRecoverySpeed ** 2
  }

  startRecovery() {
    this.mode = 'Recovering'
    this.elapsed = 0
  }

  shiftForRecovery(destination: Vector3Like) {
    this.steering.copy(destination).sub(this.pelvis.body.translation()).setY(0).multiplyScalar(4).clampLength(0, 0.55)
    this.scratch.copy(this.pelvis.body.linvel()).setY(0)
    this.steering.sub(this.scratch).clampLength(0, 0.20)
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
    this.feet.copy(this.pelvis.body.translation()).addScaledVector(UP, -PELVIS_HEIGHT)
    this.velocity.copy(this.pelvis.body.linvel())
    if (this.mode === 'Recovering') this.recoveryBlend = MathUtils.smoothstep(this.elapsed, 0, HYBRID_TUNING.recoveryTime)
  }

  stop() {
    if (!this.mode) return
    this.releaseHands()
    for (const part of this.parts) part.body.setEnabled(false)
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
    for (const { parent, child, torque } of this.stabilizers) {
      this.relative.copy(parent.rotation()).multiply(this.rotation.copy(child.rotation()).invert())
      const sign = this.relative.w >= 0 ? 1 : -1
      this.impulse.set(this.relative.x, this.relative.y, this.relative.z).multiplyScalar(torque * sign * 1.3)
      this.impulse.addScaledVector(this.scratch.copy(parent.angvel()).sub(child.angvel()), torque * 0.08)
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
    if (hand.wrist.distanceTo(hand.socketPoint) > tolerance
      || this.scratch.copy(hand.lower.body.velocityAtPoint(hand.wrist)).lengthSq() > speed ** 2) return
    this.point(this.torso.body, hand.socket, hand.shoulder)
    hand.length = MathUtils.clamp(hand.wrist.distanceTo(hand.shoulder), HYBRID_TUNING.minimumPullLength, ARM_LENGTH * 2)
    hand.support = this.world.createImpulseJoint(
      RAPIER.JointData.spherical(hand.socketPoint, WRIST), this.fixture, hand.lower.body, true,
    )
  }

  private seek(hand: PhysicalHand, goal: Vector3Like) {
    this.point(hand.lower.body, WRIST, hand.wrist)
    this.point(this.torso.body, hand.socket, hand.shoulder)
    this.face.copy(FORWARD).applyQuaternion(this.rootRotation).negate()
    this.armGoals(hand.side, hand.shoulder, this.destination.copy(goal), hand.target?.normal ?? this.face)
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

  private swing(input: PlayerInput, yaw: number) {
    const sin = Math.sin(yaw)
    const cos = Math.cos(yaw)
    const gain = 4.4 / Math.max(1, Math.hypot(input.forward, input.right))
    const v = this.pelvis.body.linvel()
    this.steering.set((input.forward * sin - input.right * cos) * gain - v.x * 0.8, 0,
      (input.forward * cos + input.right * sin) * gain - v.z * 0.8)
    for (const hand of this.hands) {
      if (!hand.support || !hand.target || Math.abs(hand.target.normal.y) > 0.5) continue
      const normal = hand.target.normal
      const depth = this.scratch.copy(this.pelvis.body.translation()).sub(hand.target.point).dot(normal)
      if (depth < 0.40) {
        const outward = MathUtils.clamp((0.40 - depth) * 40 - this.scratch.copy(v).dot(normal) * 5, 0, 4)
        this.steering.addScaledVector(normal, outward / this.gripCount)
      }
    }
    limitMagnitude(this.steering, 6)
    this.impulse.copy(this.steering).multiplyScalar(this.pelvis.body.mass() * STEP_SECONDS)
    this.pelvis.body.applyImpulse(this.impulse, true)
    this.torso.body.applyImpulse(this.impulse.multiplyScalar(0.75), true)
  }

  private balance(facing: number) {
    this.rootRotation.setFromAxisAngle(UP, facing)
    this.rotation.copy(this.torso.body.rotation())
    this.direction.copy(UP).addScaledVector(this.steering, 0.027).normalize()
    this.scratch.copy(UP).applyQuaternion(this.rotation)
    this.impulse.crossVectors(this.scratch, this.direction).multiplyScalar(65)
    this.face.copy(FORWARD).applyQuaternion(this.rootRotation)
    this.other.copy(FORWARD).applyQuaternion(this.rotation)
    this.impulse.y += this.other.cross(this.face).y * 22
    this.impulse.addScaledVector(this.torso.body.angvel(), -7)
    limitMagnitude(this.impulse, HYBRID_TUNING.torsoTorque)
    this.torso.body.applyTorqueImpulse(this.impulse.multiplyScalar(STEP_SECONDS), true)
  }
}
