import { BoxGeometry, Group, Mesh, MeshStandardMaterial, SphereGeometry } from 'three'
import type { Material } from 'three'
import { SPRINT_SPEED, WALK_SPEED } from '../characters/PlayerController.ts'

function joint(parent: Group, x: number, y: number, z = 0) {
  const group = new Group()
  group.position.set(x, y, z)
  parent.add(group)
  return group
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
  readonly leftHand = joint(this.leftArm, 0, -0.55)
  readonly rightHand = joint(this.rightArm, 0, -0.55)
  private phase = 0
  private gait = 0
  private sprintBlend = 0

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
    accelerationX: number, accelerationZ: number) {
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
    const sin = Math.sin(heading)
    const cos = Math.cos(heading)
    const forwardAcceleration = accelerationX * sin + accelerationZ * cos
    const sideAcceleration = accelerationX * cos - accelerationZ * sin

    this.hips.position.y = 0.78 + Math.abs(stride) * swing * 0.055
    this.hips.rotation.y = sway * 0.8
    this.torso.rotation.x += (Math.max(-0.20, Math.min(0.20, forwardAcceleration * 0.008))
      + this.sprintBlend * 0.09 - this.torso.rotation.x) * follow
    this.torso.rotation.z += (sway - sideAcceleration * 0.005 - this.torso.rotation.z) * follow
    this.head.rotation.x = Math.cos(this.phase - 0.35) * swing * 0.09 - this.torso.rotation.x * 0.45
    this.head.rotation.z = -sway * 0.58
    this.leftLeg.rotation.x = stride * swing - (grounded ? 0 : 0.22)
    this.rightLeg.rotation.x = -stride * swing + (grounded ? 0 : 0.29)
    this.leftArm.rotation.x = -delayedStride * swing * 0.77 - (grounded ? 0 : 0.28)
    this.rightArm.rotation.x = delayedStride * swing * 0.77 - (grounded ? 0 : 0.28)
    this.leftArm.rotation.z = 0.12 + Math.abs(sway) * 0.45
    this.rightArm.rotation.z = -0.12 - Math.abs(sway) * 0.45
  }
}
