import R from '@dimforge/rapier3d-compat'
import { MathUtils, Quaternion, Vector3 } from 'three'
import type { Vector3Like } from 'three'
import { GRAVITY, PLAYER_GROUPS, STEP_SECONDS as dt } from '../physics/playgroundPhysics.ts'
import type { PlayerInput } from '../input/PlaygroundInput.ts'
import { course } from './Course.ts'
import type { Block } from './Course.ts'

const V = Vector3
const UP = new V(0, 1, 0),
  DOWN = new V(0, -1, 0),
  X = new V(1, 0, 0)
const { clamp, damp, smoothstep } = MathUtils
export const dimensions = {
  hips: 0.567,
  thigh: 0.198,
  shin: 0.207,
  arm: 0.231136,
  distal: 0.358094,
  glove: 0.078,
  shoulder: 0.279,
  height: 0.413,
}
const { hips, arm, distal, glove, thigh, shin } = dimensions
const PALM = new V(0, -distal / 2 + glove, 0)
const IDENTITY = new Quaternion()
const at = (body: R.RigidBody, point: Vector3Like) =>
  new V().copy(point).applyQuaternion(body.rotation()).add(body.translation())
const local = (body: R.RigidBody, point: Vector3) =>
  point.clone().sub(body.translation()).applyQuaternion(new Quaternion().copy(body.rotation()).invert())
const angle = (x: number) => Math.atan2(Math.sin(x), Math.cos(x))
const axis = (a: Vector3, t: number) => new Quaternion().setFromAxisAngle(a, t)

export type Controls = PlayerInput & { held: number; yaw: number; pitch: number; reel: number; released?: number }

export type Part = {
  body: R.RigidBody
  previous: Vector3
  rotation: Quaternion
  start: Vector3
}

type Grip = { joint: R.ImpulseJoint; target: Block; point: Vector3; socket: Vector3; elevation: number }
type Hand = {
  bit: number
  sign: number
  socket: Vector3
  upper: Part
  lower: Part
  elbow: R.RevoluteImpulseJoint
  grip: Grip | null
  amount: number
  yaw: number
  pitch: number
}

export class ActiveBody {
  readonly world = new R.World(new V(0, GRAVITY, 0))
  readonly blocks = course(this.world)
  readonly parts: Part[] = []
  readonly pelvis: Part
  readonly chest: Part
  readonly head: Part
  readonly hands: Hand[] = []
  readonly legs: {
    sign: number
    thigh: Part
    shin: Part
    foot: Part
    hip: R.RevoluteImpulseJoint
    knee: R.RevoluteImpulseJoint
    ankle: R.RevoluteImpulseJoint
  }[] = []
  readonly mass: number
  readonly velocity = new V()
  heading = 0
  grounded = false
  private readonly swingInput = new V()
  private suspension = 0
  private flight = 0
  speed = 0
  private phase = 0
  private stride = 0
  private lean = 0
  private takeoff = 0
  private readonly groundRay = new R.Ray(new V(), DOWN)
  private readonly links: { joint: R.ImpulseJoint; a: Part; b: Part }[] = []

  constructor() {
    this.world.timestep = dt
    this.world.numSolverIterations = 20
    this.world.maxCcdSubsteps = 4
    const cube = R.ColliderDesc.cuboid
    this.pelvis = this.part(new V(0, hips, 0), cube(0.18, 0.105, 0.14), 16)
    this.chest = this.part(new V(0, hips + 0.29, 0), cube(0.213, 0.165, 0.15), 17)
    this.head = this.part(new V(0, hips + 0.89, 0), R.ColliderDesc.ball(0.259), 6)
    this.ball(this.pelvis, this.chest, new V(0, 0.135, 0), new V(0, -0.155, 0))
    this.ball(this.chest, this.head, new V(0, 0.24, 0), new V(0, -0.36, 0))
    const limb = (length: number, radius: number) => R.ColliderDesc.capsule(length / 2 - radius, radius)
    for (const sign of [1, -1]) {
      const x = sign * 0.136,
        top = hips - 0.019
      const a = this.part(new V(x, top - thigh / 2, 0), limb(thigh, 0.076), 4)
      const b = this.part(new V(x, top - thigh - shin / 2, 0), limb(shin, 0.068), 2)
      const foot = this.part(new V(x, top - thigh - shin - 0.079, 0.043), cube(0.085, 0.067, 0.121), 2)
      const hip = this.hinge(this.pelvis, a, new V(x, -0.019, 0), new V(0, thigh / 2, 0), -1.65, 1, 68)
      const knee = this.hinge(a, b, new V(0, -thigh / 2, 0), new V(0, shin / 2, 0), 0, 2.38, 48)
      const ankle = this.hinge(b, foot, new V(0, -shin / 2, 0), new V(0, 0.079, -0.043), -0.95, 0.95, 24)
      this.legs.push({ sign, thigh: a, shin: b, foot, hip, knee, ankle })

      const socket = new V(sign * dimensions.shoulder, dimensions.height - 0.29, 0)
      const shoulder = at(this.chest.body, socket)
      const upper = this.part(shoulder.clone().addScaledVector(DOWN, arm / 2), limb(arm, 0.064), 2)
      const lower = this.part(shoulder.clone().addScaledVector(DOWN, arm + distal / 2), limb(distal, glove), 3)
      this.ball(this.chest, upper, socket, new V(0, arm / 2, 0))
      const elbow = this.hinge(upper, lower, new V(0, -arm / 2, 0), new V(0, distal / 2, 0), -2.42, -0.04, 22)
      this.hands.push({
        bit: sign === 1 ? 1 : 2,
        sign,
        socket,
        upper,
        lower,
        elbow,
        amount: 0,
        pitch: 0,
        yaw: 0,
        grip: null,
      })
    }
    this.mass = this.parts.reduce((sum, p) => sum + p.body.mass(), 0)
    this.world.step()
  }

  private part(start: Vector3, shape: R.ColliderDesc, kg: number) {
    const body = this.world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(...start.toArray())
        .setAngularDamping(1.6)
        .setCcdEnabled(true)
        .setCanSleep(false),
    )
    this.world.createCollider(shape.setMass(kg).setCollisionGroups(PLAYER_GROUPS).setFriction(0.24), body)
    const p = { body, previous: start.clone(), rotation: new Quaternion(), start }
    this.parts.push(p)
    return p
  }

  private ball(a: Part, b: Part, pa: Vector3, pb: Vector3) {
    const joint = this.world.createImpulseJoint(R.JointData.spherical(pa, pb), a.body, b.body, true)
    this.links.push({ joint, a, b })
  }

  private hinge(a: Part, b: Part, pa: Vector3, pb: Vector3, min: number, max: number, cap: number) {
    const joint = this.world.createImpulseJoint(
      R.JointData.revolute(pa, pb, X),
      a.body,
      b.body,
      true,
    ) as R.RevoluteImpulseJoint
    joint.setLimits(min, max)
    joint.setMotorMaxForce(cap)
    this.links.push({ joint, a, b })
    return joint
  }

  get support() {
    return this.hands.reduce((mask, h) => mask | (h.grip?.target.body.isFixed() ? h.bit : 0), 0)
  }
  get held() {
    return this.hands.reduce((mask, h) => mask | (h.grip ? h.bit : 0), 0)
  }
  get jointError() {
    let error = 0
    for (const { joint, a, b } of this.links) {
      error = Math.max(error, at(a.body, joint.anchor1()).distanceTo(at(b.body, joint.anchor2())))
    }
    return error
  }

  palm(h: Hand) {
    return at(h.lower.body, PALM)
  }
  anchor(h: Hand) {
    return h.grip ? at(h.grip.target.body, h.grip.point) : null
  }
  gripError(h: Hand) {
    return h.grip ? at(h.lower.body, h.grip.socket).distanceTo(this.anchor(h)!) : 0
  }

  private release(h: Hand) {
    if (h.grip?.joint.isValid()) this.world.removeImpulseJoint(h.grip.joint, true)
    h.grip = null
  }

  reset(position = new V()) {
    for (const h of this.hands) {
      this.release(h)
      h.amount = h.pitch = h.yaw = 0
    }
    this.velocity.setScalar(0)
    this.speed = this.heading = this.phase = this.stride = this.lean = this.takeoff = 0
    this.grounded = false
    this.swingInput.setScalar(0)
    this.suspension = this.flight = 0
    for (const part of [...this.parts, ...this.blocks.filter((b) => b.kind === 'box')]) {
      if (!part.body.isValid()) continue
      part.previous.copy(part.start)
      if ('rotation' in part) {
        part.previous.add(position)
        part.rotation.identity()
      }
      part.body.setTranslation(part.previous, true)
      part.body.setRotation(IDENTITY, true)
      part.body.setLinvel(this.velocity, true)
      part.body.setAngvel(this.velocity, true)
    }
    this.world.step()
  }

  // Axis-angle spring with angular damping. The impulse scales with the
  // segment's reference inertia. Limb drives also react against the chest.
  private motor(part: Part, goal: Quaternion, inertia: number, rate: number, cap: number, parent?: Part) {
    const body = part.body
    const q = goal.clone().multiply(new Quaternion().copy(body.rotation()).invert())
    const error = new V(q.x, q.y, q.z)
    const theta = 2 * Math.atan2(error.length(), Math.abs(q.w))
    const core = part === this.chest || part === this.pelvis
    const braced = core && !!this.support
    const velocity = body.angvel()
    const excess = Math.max(0, Math.hypot(velocity.x, velocity.y, velocity.z) - 1.8)
    const impulse = error
      .normalize()
      .multiplyScalar(Math.sign(q.w || 1) * Math.min(theta, core ? 0.8 : Math.PI) * rate ** 2)
      .addScaledVector(velocity, -(braced ? 1.95 + Math.min(0.4, excess * 0.22) : 1.65) * rate)
      .multiplyScalar(inertia)
      .clampLength(0, cap)
      .multiplyScalar(dt)
    body.applyTorqueImpulse(impulse, true)
    parent?.body.applyTorqueImpulse(impulse.negate(), true)
  }

  private tryGrip(h: Hand) {
    const center = this.palm(h)
    const origin = at(this.chest.body, h.socket)
    let distance = glove + 0.022
    let candidate: Block | undefined
    const point = new V()
    for (const block of this.blocks) {
      if (
        block.kind === 'floor' ||
        block.kind === 'boundary' ||
        !block.body.isValid() ||
        !block.body.isEnabled() ||
        !block.body.numColliders()
      )
        continue
      const collider = block.body.collider(0)
      if (!collider.isEnabled()) continue
      const projection = collider.projectPoint(center, false)
      if (!projection) continue
      const contact = new V().copy(projection.point)
      // Avoid catching a low surface with the back of a rising hand.
      if (
        Math.abs(h.pitch) > 0.2 &&
        (contact.y - origin.y) * Math.sign(h.pitch) < Math.sin(Math.abs(h.pitch)) * 0.33
      )
        continue
      const gap = contact.distanceTo(center)
      if (gap > distance || contact.distanceTo(origin) > arm + distal + 0.022) continue
      const dir = contact.clone().sub(origin)
      const length = dir.length()
      if (
        length < 0.12 ||
        this.world.castRay(
          new R.Ray(origin, dir.normalize()),
          length - 0.012,
          true,
          R.QueryFilterFlags.EXCLUDE_SENSORS,
          PLAYER_GROUPS,
        )
      )
        continue
      distance = gap
      point.copy(contact)
      candidate = block
    }
    if (!candidate) return
    const socket = local(h.lower.body, point)
    const anchor = local(candidate.body, point)
    const joint = this.world.createImpulseJoint(
      R.JointData.spherical(socket, anchor),
      h.lower.body,
      candidate.body,
      true,
    )
    // Only the joined pair skips contacts. The friction solver otherwise
    // fights the wrist anchor as the forearm pivots under body weight.
    joint.setContactsEnabled(false)
    const elevation = point.y - this.pelvis.body.translation().y
    h.grip = { target: candidate, point: anchor, socket, joint, elevation: clamp(elevation, 0.38, 0.88) }
  }

  private driveArm(h: Hand, input: Controls, wave: number) {
    const reaching = !!(input.held & h.bit)
    h.amount = damp(h.amount, reaching ? 1 : 0, 15, dt)
    // A loaded arm follows the socket. Track only the free arm with the mouse.
    const support = h.grip?.target.body.isFixed()
    const yaw = this.heading + clamp(angle(input.yaw - this.heading), -1.15, 1.15) * h.amount
    if (!support) {
      h.yaw += clamp(angle(yaw - h.yaw), -6 * dt, 6 * dt)
      h.pitch += clamp(input.pitch - h.pitch, -5 * dt, 5 * dt)
    }
    const shoulder = at(this.chest.body, h.socket)
    let bend = 0.54 - 0.33 * h.amount
    let elevation = MathUtils.lerp(-1.48 - wave * 0.48, h.pitch, h.amount)
    let bearing = h.yaw
    if (!support && reaching && h.pitch > 0.25) {
      const palm = this.palm(h)
      const facing = new V(Math.sin(bearing), 0, Math.cos(bearing))
      const wall = this.world.castRay(
        new R.Ray(shoulder, facing),
        0.57,
        true,
        R.QueryFilterFlags.ONLY_FIXED,
        PLAYER_GROUPS,
      )
      if (wall) {
        const depth = clamp(wall.timeOfImpact - glove, 0.12, 0.49)
        const rise = Math.sqrt(Math.max(0, (arm + distal - glove) ** 2 - depth ** 2))
        elevation = Math.min(elevation, Math.atan2(rise, depth))
        bend = 0.25 + 1.95 * (1 - smoothstep(palm.y - shoulder.y, -0.12, 0.27))
      }
    }
    if (support) {
      const diff = this.anchor(h)!.sub(shoulder)
      const length = diff.length()
      elevation = Math.atan2(diff.y, Math.hypot(diff.x, diff.z))
      // A nearly vertical load has no reliable azimuth. Avoid flipping
      // the elbow plane by 180 degrees as the shoulder crosses the hold.
      h.yaw += clamp(angle(Math.atan2(diff.x, diff.z) - h.yaw), -5 * dt, 5 * dt)
        * smoothstep(Math.hypot(diff.x, diff.z), 0.03, 0.13)
      bearing = h.yaw
      bend = clamp(Math.acos(clamp((length ** 2 - arm ** 2 - distal ** 2) / (2 * arm * distal), -1, 1)), 0.16, 2.3)
    }
    // Rotate the hinge plane before flexing. The elbow trails the glove.
    const rot = axis(UP, bearing).multiply(axis(X, -Math.PI / 2 - elevation + bend * 0.61))
    this.motor(h.upper, rot, 0.064, support ? 10 : 18, 14, this.chest)
    h.elbow.configureMotorPosition(-bend, support ? 180 : 550, 28)
    if (!support && h.amount > 0.03) {
      const forward = new V(
        Math.sin(bearing) * Math.cos(elevation),
        Math.sin(elevation),
        Math.cos(bearing) * Math.cos(elevation),
      )
      const palm = this.palm(h)
      const desired = shoulder.addScaledVector(forward, arm + distal - glove - 0.01)
      if (bend > 1) desired.addScaledVector(new V(Math.sin(bearing), 0, Math.cos(bearing)), -0.1 * bend)
      const relative = new V().copy(h.lower.body.velocityAtPoint(palm)).sub(this.chest.body.linvel())
      const impulse = desired
        .sub(palm)
        .multiplyScalar(340)
        .addScaledVector(relative, -37)
        .clampLength(0, 116)
        .multiplyScalar(dt * h.amount)
      h.lower.body.applyImpulseAtPoint(impulse, palm, true)
      this.chest.body.applyImpulse(impulse.negate(), true)
    }
  }

  private pull(h: Hand, input: Controls, share: number) {
    const grip = h.grip!
    const point = this.anchor(h)!
    grip.elevation = clamp(grip.elevation + dt * input.reel * 0.61, 0.37, 0.88)
    const dy = point.y - this.pelvis.body.translation().y - grip.elevation
    // The loaded wrist reacts to every supporting impulse. Slack arms
    // below the shoulder cannot generate a climbing force.
    const extension = point.y - this.pelvis.body.translation().y
    const load = smoothstep(extension, 0.28, 0.49)
    const accel = clamp(-GRAVITY + 95 * dy - 14 * this.velocity.y, 0, share === 1 ? 13.6 : 18)
    const push = new V(0, accel * this.mass * dt * share * load, 0)
    this.chest.body.applyImpulse(push.clone().multiplyScalar(0.65), true)
    this.pelvis.body.applyImpulse(push.clone().multiplyScalar(0.35), true)
    h.lower.body.applyImpulseAtPoint(push.negate(), point, true)
  }

  step(input: Controls) {
    for (const part of this.parts) {
      part.previous.copy(part.body.translation())
      part.rotation.copy(part.body.rotation())
    }
    for (const b of this.blocks) if (b.kind === 'box' && b.body.isValid()) b.previous.copy(b.body.translation())
    for (const h of this.hands) {
      if (
        !(input.held & h.bit) ||
        (input.released ?? 0) & h.bit ||
        (h.grip &&
          (!h.grip.joint.isValid() ||
            !h.grip.target.body.isValid() ||
            !h.grip.target.body.isEnabled() ||
            !h.grip.target.body.numColliders() ||
            !h.grip.target.body.collider(0).isEnabled()))
      )
        this.release(h)
      else if (!h.grip && h.amount > 0.65) this.tryGrip(h)
    }
    const support = this.support
    const pos = this.pelvis.previous
    this.groundRay.origin = pos
    const ground = this.world.castRayAndGetNormal(
      this.groundRay,
      hips + 0.09,
      true,
      R.QueryFilterFlags.ONLY_FIXED,
      PLAYER_GROUPS,
    )
    this.takeoff = Math.max(0, this.takeoff - dt)
    this.grounded = !!ground && ground.normal.y > 0.7 && !this.takeoff && this.velocity.y < 1.6
    const jump = input.jump && this.grounded && !support
    if (jump) {
      this.takeoff = 0.19
      this.grounded = false
      for (const { body } of this.parts) body.applyImpulse(new V(0, body.mass() * 4.05, 0), true)
    }
    const sin = Math.sin(input.yaw),
      cos = Math.cos(input.yaw)
    const move = new V(
      input.forward * sin - input.right * cos,
      0,
      input.forward * cos + input.right * sin,
    ).clampLength(0, 1)
    if (support) move.copy(this.swingInput.lerp(move, 1 - Math.exp(-9 * dt)))
    else this.swingInput.setScalar(0)
    const moving = move.lengthSq() > 0.01
    if (!support && moving)
      this.heading += clamp(angle(Math.atan2(move.x, move.z) - this.heading), -6 * dt, 6 * dt)
    const targetSpeed = support ? 1.7 : input.sprint ? 5.8 : 3.8
    const accel = move
      .multiplyScalar(targetSpeed)
      .sub(this.velocity)
      .setY(0)
      .multiplyScalar(support ? 6 : this.grounded ? 10 : 1.3)
      .clampLength(0, support ? 10 : this.grounded ? 21 : 4)
    this.lean = damp(
      this.lean,
      (accel.z * Math.cos(this.heading) + accel.x * Math.sin(this.heading)) * 0.009,
      9,
      dt,
    )
    if (this.grounded && ground && !support) {
      accel.y = clamp(-GRAVITY + 240 * (hips - ground.timeOfImpact) - 23 * this.velocity.y, 0, 24)
    }
    // Spread part of the drive across the chain so light feet don't
    // whip backwards under the entire change in trunk velocity.
    const distributed = this.grounded && !support ? 0.58 : 0
    const impulse = new V()
    if (distributed)
      for (const { body } of this.parts) {
        body.applyImpulse(
          impulse
            .copy(accel)
            .setY(0)
            .multiplyScalar(distributed * body.mass() * dt),
          true,
        )
      }
    accel.x *= 1 - distributed
    accel.z *= 1 - distributed
    impulse.copy(accel).multiplyScalar(this.mass * dt)
    this.pelvis.body.applyImpulse(impulse.clone().multiplyScalar(0.56), true)
    this.chest.body.applyImpulse(impulse.multiplyScalar(0.44), true)

    this.stride = damp(this.stride, this.grounded && !support ? smoothstep(this.speed, 0.08, 2.9) : 0, 14, dt)
    this.phase += dt * Math.min(2.65, this.speed / 1.68) * 2 * Math.PI
    const wave = Math.sin(this.phase) * this.stride
    const facing = axis(UP, this.heading)
    this.motor(
      this.pelvis,
      facing
        .clone()
        .multiply(axis(UP, 0.12 * wave))
        .multiply(axis(X, this.lean * 0.34))
        .multiply(axis(new V(0, 0, 1), wave * 0.085)),
      0.84,
      15,
      78,
    )
    this.motor(
      this.chest,
      facing
        .clone()
        .multiply(axis(UP, -0.12 * wave))
        .multiply(axis(X, this.lean + 0.045 * this.stride)),
      1.14,
      support ? 15 : 14,
      support ? 125 : 100,
    )
    this.motor(this.head, facing, 0.21, 16, 28)
    // Blend the active flexion targets across release and first contact.
    this.suspension = damp(this.suspension, support ? 1 : 0, 16, dt)
    this.flight = damp(this.flight, !support && !this.grounded ? 1 : 0, 18, dt)
    for (const leg of this.legs) {
      const swing = leg.sign * wave
      const flight = Math.max(0, leg.sign * Math.cos(this.phase)) * this.stride
      const airborne = this.flight * (1 - this.stride)
      const hang = this.suspension
      const knee = 0.16 + 0.87 * flight + 0.28 * airborne + 0.14 * hang
      const hip = -0.08 - 0.56 * swing - 0.53 * flight - 0.18 * airborne - 0.12 * hang
      leg.hip.configureMotorPosition(hip, 4300 + 1300 * hang, 100 + 25 * hang)
      leg.knee.configureMotorPosition(knee, 5100 + 1100 * hang, 104 + 21 * hang)
      const shinAxis = new V().copy(DOWN).applyQuaternion(leg.shin.body.rotation())
      const slope = Math.atan2(
        -shinAxis.z * Math.cos(this.heading) - shinAxis.x * Math.sin(this.heading),
        -shinAxis.y,
      )
      leg.ankle.configureMotorPosition(clamp(-slope, -0.9, 0.9), 6500, 100)
    }
    // Hand off the weight to the higher grip as the lower elbow folds.
    let leftShare = 1
    if (support === 3) {
      const height = this.anchor(this.hands[0])!.y - this.anchor(this.hands[1])!.y
      leftShare = smoothstep(height, -0.2, 0.2)
    }
    for (const h of this.hands) {
      this.driveArm(h, input, wave * h.sign)
      if (support & h.bit) this.pull(h, input, support === 3 ? (h.bit === 1 ? leftShare : 1 - leftShare) : 1)
    }

    this.world.step()
    this.velocity.setScalar(0)
    for (const { body } of this.parts) this.velocity.addScaledVector(body.linvel(), body.mass() / this.mass)
    this.speed = Math.hypot(this.velocity.x, this.velocity.z)
    if (pos.y < -4 || !Number.isFinite(this.velocity.lengthSq())) this.reset()
  }
}
