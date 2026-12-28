import { BoxGeometry, Group, MathUtils, Mesh, MeshStandardMaterial, Quaternion, SphereGeometry, Vector3 } from 'three'
import type { Material, Vector3Like } from 'three'
import { SPRINT_SPEED, WALK_SPEED } from '../characters/PlayerController.ts'

function joint(parent: Group, x: number, y: number, z = 0) {
  const group = new Group()
  group.position.set(x, y, z)
  parent.add(group)
  return group
}

const ARM_LENGTH = 0.55
const ARM_DOWN = new Vector3(0, -1, 0)
export const ARM_LIMITS = {
  inwardYaw: MathUtils.degToRad(11),
  outwardYaw: MathUtils.degToRad(87),
  downPitch: MathUtils.degToRad(84),
  upPitch: MathUtils.degToRad(74),
  maxRise: 0.96,
  maxDrop: 0.9,
  minReach: 0.12,
  maxReach: 1.12,
  softZone: MathUtils.degToRad(8),
  angleDamping: 15,
  angularSpeed: 8,
  lengthDamping: 18,
  releaseDamping: 16,
} as const

const reachPose = () => ({
  aim: new Quaternion(), yaw: 0, pitch: -ARM_LIMITS.downPitch, length: ARM_LENGTH,
  blend: 0, limited: false,
})

function softLimit(value: number, low: number, high: number) {
  const width = ARM_LIMITS.softZone
  if (value < low + width) {
    const t = MathUtils.clamp((value - low) / width, 0, 1)
    return low + width * t * t * (2 - t)
  }
  if (value > high - width) {
    const t = MathUtils.clamp((high - value) / width, 0, 1)
    return high - width * t * t * (2 - t)
  }
  return value
}

export class PlaceholderRig {
  readonly root = new Group()
  private readonly hips = joint(this.root, 0, 0.78)
  private readonly torso = joint(this.hips, 0, 0.09)
  private readonly head = joint(this.torso, 0, 0.52)
  private readonly leftArm = joint(this.torso, 0.34, 0.39)
  private readonly rightArm = joint(this.torso, -0.34, 0.39)
  private readonly leftLeg = joint(this.hips, 0.15, 0)
  private readonly rightLeg = joint(this.hips, -0.15, 0)
  readonly leftHand = joint(this.leftArm, 0, -ARM_LENGTH)
  readonly rightHand = joint(this.rightArm, 0, -ARM_LENGTH)
  private readonly leftReach = reachPose()
  private readonly rightReach = reachPose()
  private readonly direction = new Vector3()
  private phase = 0
  private gait = 0
  private sprintBlend = 0
  private lastHeading = 0
  private turnLag = 0
  private load = 0
  private suspendedBlend = 0
  private legSwing = 0
  private legSwingVelocity = 0
  private legSway = 0
  private legSwayVelocity = 0
  private hipLag = 0
  private gripLean = 0

  get leftArmLimited() { return this.leftReach.limited }
  get rightArmLimited() { return this.rightReach.limited }

  constructor() {
    this.root.name = 'PlaceholderHumanoid'
    this.leftHand.name = 'LeftHandAnchor'
    this.rightHand.name = 'RightHandAnchor'
    const cube = new BoxGeometry()
    const sphere = new SphereGeometry(0.5, 16, 12)
    const shirt = new MeshStandardMaterial({ color: 0x148782 })
    const shorts = new MeshStandardMaterial({ color: 0x2d3a4b })
    const shoes = new MeshStandardMaterial({ color: 0xeaa34a })
    const skin = new MeshStandardMaterial({ color: 0xcb8c58 })
    const dark = new MeshStandardMaterial({ color: 0x292827 })
    function part(parent: Group, material: Material, x: number, y: number, z: number,
      width: number, height: number, depth: number, round = false) {
      const mesh = new Mesh(round ? sphere : cube, material)
      mesh.position.set(x, y, z)
      mesh.scale.set(width, height, depth)
      mesh.castShadow = true
      parent.add(mesh)
    }
    part(this.hips, shorts, 0, 0.02, 0, 0.51, 0.26, 0.33)
    part(this.torso, shirt, 0, 0.24, 0, 0.58, 0.49, 0.36)
    part(this.torso, shoes, 0, 0.34, 0.185, 0.18, 0.06, 0.02)
    part(this.head, skin, 0, 0.19, 0.018, 0.38, 0.41, 0.36, true)
    part(this.head, dark, 0, 0.329, -0.014, 0.37, 0.20, 0.35, true)
    for (const side of [-1, 1]) {
      part(this.head, dark, 0.08 * side, 0.212, 0.181, 0.03, 0.048, 0.03, true)
    }
    for (const [arm, hand] of [[this.leftArm, this.leftHand], [this.rightArm, this.rightHand]]) {
      part(arm, shirt, 0, -0.09, 0, 0.18, 0.24, 0.21)
      part(arm, skin, 0, -0.31, 0, 0.14, 0.31, 0.16)
      part(hand, skin, 0, 0.03, 0, 0.16, 0.16, 0.17, true)
    }
    for (const leg of [this.leftLeg, this.rightLeg]) {
      part(leg, shorts, 0, -0.26, 0, 0.21, 0.57, 0.23)
      part(leg, skin, 0, -0.59, 0, 0.15, 0.21, 0.15)
      part(leg, shoes, 0, -0.71, 0.07, 0.21, 0.14, 0.36)
    }
  }

  animate(dt: number, speed: number, grounded: boolean, sprinting: boolean,
    accelerationX: number, accelerationZ: number, hangVelocity: Vector3Like | null = null,
    heldMass = 0, climbing = false, suspendedAcceleration: Vector3Like | null = null, gripLoadBias = 0) {
    const follow = 1 - Math.exp(-10 * dt)
    this.gait += ((grounded ? Math.min(1, speed / WALK_SPEED) : 0) - this.gait) * follow
    this.sprintBlend += ((grounded && sprinting ? Math.min(1, speed / SPRINT_SPEED) : 0)
      - this.sprintBlend) * follow
    this.phase = (this.phase + speed * dt * 2.7) % (2 * Math.PI)
    const stride = Math.sin(this.phase)
    const delayedStride = Math.sin(this.phase - 0.65)
    const swing = this.gait * (0.55 + this.sprintBlend * 0.32)
    const sway = stride * this.gait * (0.07 + this.sprintBlend * 0.09)
    const heading = this.root.rotation.y
    const turnDelta = heading - this.lastHeading
    this.lastHeading = heading
    const turnSpeed = dt > 0 ? Math.atan2(Math.sin(turnDelta), Math.cos(turnDelta)) / dt : 0
    this.turnLag = MathUtils.damp(this.turnLag, MathUtils.clamp(turnSpeed * 0.035, -0.18, 0.18), 6, dt)
    this.load = MathUtils.damp(this.load, MathUtils.smoothstep(heldMass, 5, 65), 5, dt)
    const sin = Math.sin(heading)
    const cos = Math.cos(heading)
    const forwardAcceleration = accelerationX * sin + accelerationZ * cos
    const sideAcceleration = accelerationX * cos - accelerationZ * sin
    const hangForward = hangVelocity ? hangVelocity.x * sin + hangVelocity.z * cos : 0
    const hangSide = hangVelocity ? hangVelocity.x * cos - hangVelocity.z * sin : 0
    const hangAccelForward = suspendedAcceleration ? suspendedAcceleration.x * sin + suspendedAcceleration.z * cos : 0
    const hangAccelSide = suspendedAcceleration ? suspendedAcceleration.x * cos - suspendedAcceleration.z * sin : 0
    const hangAccelY = suspendedAcceleration?.y ?? 0
    const swingPitch = MathUtils.clamp(hangForward * 0.08, -0.18, 0.18)
    const swingRoll = MathUtils.clamp(-hangSide * 0.11, -0.22, 0.22)
    this.suspendedBlend = MathUtils.damp(this.suspendedBlend, hangVelocity ? 1 : 0, 9, dt)
    this.hipLag = MathUtils.damp(this.hipLag, MathUtils.clamp(hangSide * -0.035, -0.085, 0.085), 4.5, dt)
    this.gripLean = MathUtils.damp(this.gripLean, gripLoadBias, 5, dt)
    // Visual pendulums only. Collision-resolved movement excites them and damping settles them
    // under the pelvis when the suspended player stops moving.
    const pendulumDecay = Math.exp(-4.6 * dt)
    this.legSwingVelocity = (this.legSwingVelocity
      + (MathUtils.clamp(-hangForward * 0.19 - hangAccelForward * 0.014, -0.44, 0.44) - this.legSwing) * 36 * dt)
      * pendulumDecay
    this.legSwayVelocity = (this.legSwayVelocity
      + (MathUtils.clamp(hangSide * 0.17 + hangAccelSide * 0.012, -0.38, 0.38) - this.legSway) * 36 * dt)
      * pendulumDecay
    this.legSwing = MathUtils.clamp(this.legSwing + this.legSwingVelocity * dt, -0.56, 0.56)
    this.legSway = MathUtils.clamp(this.legSway + this.legSwayVelocity * dt, -0.49, 0.49)

    this.hips.position.y = MathUtils.damp(this.hips.position.y, 0.78 + Math.abs(stride) * swing * 0.055
      - this.load * 0.045 - (climbing ? 0.05 : 0), 9, dt)
    this.hips.position.x = MathUtils.damp(this.hips.position.x,
      sway * 0.29 - sideAcceleration * 0.0018 + this.hipLag + this.gripLean * 0.036, 7, dt)
    this.hips.rotation.z = MathUtils.damp(this.hips.rotation.z, -this.legSway * 0.29, 5, dt)
    this.hips.rotation.y = MathUtils.damp(this.hips.rotation.y, sway * 0.8 - this.turnLag * 0.45, 7, dt)
    this.torso.rotation.x += (Math.max(-0.20, Math.min(0.20, forwardAcceleration * 0.008))
      + this.sprintBlend * 0.09 + swingPitch + this.load * 0.10 + (climbing ? 0.10 : 0) - this.torso.rotation.x) * follow
    this.torso.rotation.z += (sway - sideAcceleration * 0.005 + swingRoll - this.gripLean * 0.09 - this.torso.rotation.z) * follow
    this.head.rotation.x = MathUtils.damp(this.head.rotation.x,
      Math.cos(this.phase - 0.35) * swing * 0.09 - this.torso.rotation.x * 0.45
      + MathUtils.clamp(hangAccelY * 0.006 - hangAccelForward * 0.006, -0.12, 0.12), 8, dt)
    this.head.rotation.z = MathUtils.damp(this.head.rotation.z, -sway * 0.58 - swingRoll * 0.30
      + MathUtils.clamp(hangAccelSide * 0.007, -0.10, 0.10), 8, dt)
    this.head.rotation.y = MathUtils.damp(this.head.rotation.y, -this.turnLag * 0.55, 8, dt)
    const leftStride = stride * swing - (climbing ? 0.42 : grounded ? 0 : 0.22)
    const rightStride = -stride * swing + (climbing ? 0.12 : grounded ? 0 : 0.29)
    const suspended = climbing ? this.suspendedBlend * 0.45 : this.suspendedBlend
    this.leftLeg.rotation.x = MathUtils.damp(this.leftLeg.rotation.x,
      MathUtils.lerp(leftStride, this.legSwing - 0.09, suspended), 18, dt)
    this.rightLeg.rotation.x = MathUtils.damp(this.rightLeg.rotation.x,
      MathUtils.lerp(rightStride, this.legSwing + 0.09, suspended), 18, dt)
    this.leftLeg.rotation.z = MathUtils.damp(this.leftLeg.rotation.z, (this.legSway + 0.06) * suspended, 12, dt)
    this.rightLeg.rotation.z = MathUtils.damp(this.rightLeg.rotation.z, (this.legSway - 0.06) * suspended, 12, dt)
    this.leftArm.rotation.x = -delayedStride * swing * 0.77 - (grounded ? 0 : 0.28)
    this.rightArm.rotation.x = delayedStride * swing * 0.77 - (grounded ? 0 : 0.28)
    this.leftArm.rotation.z = 0.12 + Math.abs(sway) * 0.45
    this.rightArm.rotation.z = -0.12 - Math.abs(sway) * 0.45
  }

  poseHands(dt: number, left: Vector3 | null, right: Vector3 | null) {
    this.poseArm(this.leftArm, this.leftHand, this.leftReach, left, 1, dt)
    this.poseArm(this.rightArm, this.rightHand, this.rightReach, right, -1, dt)
  }

  private poseArm(arm: Group, hand: Group, reach: ReturnType<typeof reachPose>,
    target: Vector3 | null, side: number, dt: number) {
    if (target) {
      const direction = this.torso.worldToLocal(this.direction.copy(target)).sub(arm.position)
      const length = direction.length()
      // Use the forward half-plane so a rear target never wraps through ±π.
      const yaw = Math.atan2(direction.x * side, Math.max(0.001, Math.abs(direction.z)))
      const pitch = Math.atan2(direction.y, Math.hypot(direction.x, direction.z))
      const targetYaw = softLimit(yaw, -ARM_LIMITS.inwardYaw, ARM_LIMITS.outwardYaw)
      const targetPitch = softLimit(pitch, -ARM_LIMITS.downPitch, ARM_LIMITS.upPitch)
      const targetLength = MathUtils.clamp(length, ARM_LIMITS.minReach, ARM_LIMITS.maxReach)
      reach.limited = direction.z < 0 || Math.abs(targetYaw - yaw) > 0.005 || Math.abs(targetPitch - pitch) > 0.005
        || length > ARM_LIMITS.maxReach || direction.y > ARM_LIMITS.maxRise || direction.y < -ARM_LIMITS.maxDrop
      const maxTurn = ARM_LIMITS.angularSpeed * dt
      const blend = 1 - Math.exp(-ARM_LIMITS.angleDamping * dt)
      reach.yaw += MathUtils.clamp((targetYaw - reach.yaw) * blend, -maxTurn, maxTurn)
      reach.pitch += MathUtils.clamp((targetPitch - reach.pitch) * blend, -maxTurn, maxTurn)
      reach.length = MathUtils.damp(reach.length, targetLength, ARM_LIMITS.lengthDamping, dt)
      const elevation = Math.sin(reach.pitch)
      const verticalLimit = elevation > 0 ? ARM_LIMITS.maxRise : ARM_LIMITS.maxDrop
      const allowedLength = Math.min(reach.length, verticalLimit / Math.max(0.001, Math.abs(elevation)))
      const horizontal = Math.cos(reach.pitch)
      direction.set(side * Math.sin(reach.yaw) * horizontal, elevation, Math.cos(reach.yaw) * horizontal)
      reach.aim.setFromUnitVectors(ARM_DOWN, direction)
      reach.blend = 1
      arm.quaternion.copy(reach.aim)
      arm.scale.y = allowedLength / ARM_LENGTH
    } else {
      reach.limited = false
      reach.yaw = MathUtils.damp(reach.yaw, 0, ARM_LIMITS.releaseDamping, dt)
      reach.pitch = MathUtils.damp(reach.pitch, -ARM_LIMITS.downPitch, ARM_LIMITS.releaseDamping, dt)
      reach.length = MathUtils.damp(reach.length, ARM_LENGTH, ARM_LIMITS.releaseDamping, dt)
      reach.blend = MathUtils.damp(reach.blend, 0, ARM_LIMITS.releaseDamping, dt)
      arm.quaternion.slerp(reach.aim, reach.blend)
      const elevation = Math.abs(Math.sin(reach.pitch))
      const limit = reach.pitch > 0 ? ARM_LIMITS.maxRise : ARM_LIMITS.maxDrop
      arm.scale.y = 1 + (Math.min(reach.length, limit / Math.max(0.001, elevation)) / ARM_LENGTH - 1) * reach.blend
    }
    hand.scale.y = 1 / arm.scale.y
  }
}
