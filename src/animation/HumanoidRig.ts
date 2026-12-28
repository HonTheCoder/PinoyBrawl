import { ArmReach } from './ArmReach.ts'
import { AnimationMixer, Bone, Group, MathUtils, Mesh, Quaternion, SkinnedMesh, Vector3 } from 'three'
import type { Object3D } from 'three'
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js'
import type { HybridRagdollView } from '../rendering/HybridRagdollView.ts'

export const HUMANOID = new URL('../../apps/client/public/assets/characters/base-humanoid.glb', import.meta.url)

function requireBone(parent: Object3D, name: string) {
  const bone = parent.children.find(c => c.name === 'draft_' + name)
  if (!(bone instanceof Bone)) throw new Error('Missing joint ' + name + ' under ' + parent.name)
  return bone
}

function limb(side: 'left' | 'right', chest: Bone, pelvis: Bone) {
  const shoulder = requireBone(chest, side + 'Shoulder')
  const upper = requireBone(shoulder, side + 'UpperArm')
  const forearm = requireBone(upper, side + 'Forearm')
  const hand = requireBone(forearm, side + 'Hand')
  const thigh = requireBone(pelvis, side + 'Thigh')
  const shin = requireBone(thigh, side + 'Shin')
  const foot = requireBone(shin, side + 'Foot')
  const label = side === 'left' ? 'Left' : 'Right'
  const anchor = hand.children.find(c => c.name === label + 'HandAnchor')
  const sign = side === 'left' ? 1 : -1
  if (!anchor || sign * upper.position.x <= 0 || sign * thigh.position.x <= 0) {
    throw new Error('Invalid limb or hand socket ' + side)
  }
  return { shoulder, shrug: new Quaternion(), upper, forearm, hand, anchor, thigh, shin, foot, label, sign,
    reach: new ArmReach(forearm.position.length(), hand.position.length() + anchor.position.length(), sign),
    target: new Vector3(), rest: new Vector3(), lastUpper: new Quaternion(),
    lastForearm: new Quaternion(), lastHand: new Quaternion(), active: false }
}

type Limb = ReturnType<typeof limb>

// One visual adapter. The physical coordinates always flow from Rapier to the skin.
export class HumanoidRig {
  readonly root = new Group()
  readonly arms: { height: number; offset: number; span: number }
  private readonly mixer: AnimationMixer
  private readonly actions
  private readonly pelvis: Bone
  private readonly chest: Bone
  private readonly head: Bone
  private readonly limbs: [Limb, Limb]
  private readonly pose: { bone: Bone; p: Vector3; q: Quaternion }[] = []
  private readonly rotation = new Quaternion()
  private readonly parent = new Quaternion()
  private readonly direction = new Vector3()
  private readonly start = new Vector3()
  private readonly basis = new Quaternion()
  private readonly offset = new Vector3()
  private readonly axis = new Vector3()
  private lastYaw?: number
  private lag = 0
  private roll = 0
  private lean = 0
  private armLag = 0
  private headLag = 0
  private compression = 0
  private load = 0
  private mantle = 0
  private hanging = false
  private physicalWeight = 0
  private airborne = 0
  private readonly lastFeet = new Vector3()
  private trackDistance = false
  animation = 'Idle'

  get leftHand() { return this.limbs[0].anchor }
  get rightHand() { return this.limbs[1].anchor }
  get leftReach() { return this.limbs[0].reach }
  get rightReach() { return this.limbs[1].reach }
  get leftArmLimited() { return !!this.leftReach.reason }
  get rightArmLimited() { return !!this.rightReach.reason }

  resetPose() {
    this.physicalWeight = 0
    this.trackDistance = false
    this.lastYaw = undefined
    this.lag = this.lean = this.roll = this.armLag = this.headLag = 0
    this.compression = this.load = this.mantle = this.airborne = 0
    this.hanging = false
    for (const arm of this.limbs) {
      arm.active = false
      arm.shrug.identity()
      arm.reach.reset()
    }
  }

  constructor({ scene, animations }: GLTF) {
    const rootBone = scene.getObjectByName('draft_root')
    const skin = scene.getObjectByName('DraftBody')
    if (!(rootBone instanceof Bone) || !(skin instanceof SkinnedMesh)) throw new Error('Invalid base humanoid')
    this.pelvis = requireBone(rootBone, 'pelvis')
    this.chest = requireBone(requireBone(this.pelvis, 'spine'), 'chest')
    this.head = requireBone(requireBone(this.chest, 'neck'), 'head')
    this.limbs = [limb('left', this.chest, this.pelvis), limb('right', this.chest, this.pelvis)]
    scene.traverse(node => {
      if (node instanceof Mesh) node.castShadow = true
      if (!(node instanceof Bone)) return
      if (!skin.skeleton.bones.includes(node)) throw new Error('Unbound bone ' + node.name)
      this.pose.push({ bone: node, p: node.position.clone(), q: node.quaternion.clone() })
    })
    const shoulder = this.limbs[0].upper.getWorldPosition(this.start)
    this.arms = { height: shoulder.y, offset: shoulder.x, span: this.leftReach.max }
    this.root.name = 'Base humanoid'
    this.root.add(scene) // The skin and its skeleton are siblings in the handoff.
    this.mixer = new AnimationMixer(scene)
    this.actions = ['Idle', 'Walk', 'Run'].map(name => {
      const clip = animations.find(clip => clip.name === name)?.clone()
      if (!clip) throw new Error('Missing clip ' + name)
      // Never allow animation tracks to move the controller or scene root.
      clip.tracks = clip.tracks.filter(t => t.name.startsWith('draft_') && !t.name.startsWith('draft_root.'))
      return this.mixer.clipAction(clip).setEffectiveWeight(name === 'Idle' ? 1 : 0).play()
    })
  }

  animate(dt: number, speed: number, grounded: boolean) {
    // Restore mixer output before advancing, including constant tracks.
    for (const { bone, p, q } of this.pose) {
      bone.position.copy(p)
      bone.quaternion.copy(q)
    }
    const moving = grounded ? MathUtils.smoothstep(speed, 0.04, 0.55) : 0
    const run = moving * MathUtils.smoothstep(speed, 1.45, 2.65)
    const weights = [1 - moving, moving - run, run]
    // Distance-match the 0.68 m Walk and 1.90 m Run cycles to interpolated motion.
    // Reject discontinuities on reset, impact or a new ground contact.
    const feet = this.root.position
    const travel = Math.hypot(feet.x - this.lastFeet.x, feet.z - this.lastFeet.z)
    const rate = grounded && this.trackDistance && dt > 0 && travel <= 6.5 * dt ? travel / dt : speed
    this.lastFeet.copy(feet)
    this.trackDistance = grounded
    this.actions[1].timeScale = MathUtils.clamp(rate * 0.96 / 0.68, 0, 2.2)
    this.actions[2].timeScale = MathUtils.clamp(rate * 0.5 / 1.90, 0, 1.6)
    this.actions.forEach((action, i) => action.setEffectiveWeight(MathUtils.damp(action.weight, weights[i], 12, dt)))
    this.mixer.update(dt)
    for (const { bone, p, q } of this.pose) {
      p.copy(bone.position)
      q.copy(bone.quaternion)
    }
    this.animation = !grounded ? 'Airborne' : moving < 0.5 ? 'Idle' : run > 0.5 ? 'Run' : 'Walk'
    this.airborne = MathUtils.damp(this.airborne, grounded ? 0 : 1, 12, dt)
    for (const leg of this.limbs) {
      leg.thigh.rotateX(this.airborne * (leg.sign === 1 ? -0.65 : -0.22))
      leg.shin.rotateX(this.airborne * 0.67)
    }
  }

  // Layer these deltas on the freshly sampled mixer pose. Do not feed them
  // back to the mixer, the controller, grip selection or rigid bodies.
  applyMotion(dt: number, acceleration: Vector3, speed: number, mass: number, landing: number,
    mantleProgress: number, hanging: boolean) {
    const yaw = this.root.rotation.y
    const delta = yaw - (this.lastYaw ?? yaw)
    this.lastYaw = yaw
    const turn = Math.atan2(Math.sin(delta), Math.cos(delta))
    const sin = Math.sin(yaw), cos = Math.cos(yaw)
    const forward = (acceleration.x * sin + acceleration.z * cos) / 26
    const side = (acceleration.x * cos - acceleration.z * sin) / 26
    const running = MathUtils.smoothstep(speed, 0.3, 5.8) * (1 - this.airborne)
    const stride = 1 - this.airborne
    const jog = MathUtils.smoothstep(speed, 3.5, 5.8)
    const walking = MathUtils.smoothstep(speed, 0.15, 2.8) * (1 - jog) * stride
    const shift = Math.sin(this.actions[1].time * 2 * Math.PI / 0.96) * walking * 0.74
      + Math.sin(this.actions[2].time * 2 * Math.PI / 0.5) * running * jog
    this.load = MathUtils.damp(this.load, MathUtils.smoothstep(mass, 0, 60), 8, dt)
    this.lag = MathUtils.damp(MathUtils.clamp(this.lag - turn, -0.38, 0.38), 0, 9, dt)
    this.roll = MathUtils.damp(this.roll, -side * 0.15 + shift * 0.065, 10, dt)
    this.lean = MathUtils.damp(this.lean, forward * 0.18 + running * 0.055 + walking * 0.036 - this.load * 0.11, 12, dt)
    this.compression = MathUtils.damp(this.compression, landing, 22, dt)
    this.armLag = MathUtils.damp(this.armLag, this.lean, 7, dt)
    this.headLag = MathUtils.damp(this.headLag, this.lean, 5, dt)
    const tuck = MathUtils.smoothstep(mantleProgress, 0, 0.34)
      * (1 - MathUtils.smoothstep(mantleProgress, 0.54, 1))
    this.mantle = MathUtils.damp(this.mantle, tuck, 20, dt)
    const sit = this.mantle * 0.19 + this.compression * 0.095 + this.load * 0.023
    this.pelvis.position.y -= sit
    this.pelvis.position.x += shift * 0.025
    this.pelvis.rotateY(this.lag)
    this.pelvis.rotateZ(0.34 * this.roll)
    this.pelvis.rotateX(this.lean * 0.28)
    this.chest.rotateY(-0.64 * this.lag)
    this.chest.rotateZ(0.66 * this.roll)
    this.chest.rotateX(0.72 * this.lean + this.mantle * 0.64 + this.compression * 0.15)
    this.head.rotateX(0.36 * this.headLag - 0.72 * this.lean - this.mantle * 0.44)
    this.head.rotateZ(-0.55 * this.roll)
    this.head.rotateY(-0.20 * this.lag)
    for (const arm of this.limbs) {
      arm.upper.rotateX(this.armLag - this.lean * 1.75 + arm.sign * (this.lag * 0.38 + shift * 0.07))
      arm.upper.rotateZ(-this.roll * 0.7)
      const bend = this.compression * 0.53 + this.load * 0.17
      // Stagger the knees as weight shifts over the lip. Cancel the
      // generic airborne pose while traversing the verified deck route.
      const lead = arm.sign === 1
      const lift = this.mantle * (lead ? 1.18 : 0.74)
      arm.thigh.rotateX(-bend - lift + this.mantle * this.airborne * (lead ? 0.65 : 0.22))
      arm.shin.rotateX(2 * bend + this.mantle * (1.83 - this.airborne * 0.67))
      arm.foot.rotateX(-bend - this.mantle * (1.83 - (lead ? 1.18 : 0.74)))
    }
    this.hanging = hanging
  }

  private orient(bone: Bone, world: Quaternion, weight: number) {
    bone.parent!.getWorldQuaternion(this.parent).invert()
    bone.quaternion.slerp(this.parent.multiply(world), weight)
  }

  private align(bone: Bone, child: Object3D, direction: Vector3, weight: number) {
    bone.parent!.getWorldQuaternion(this.parent).invert()
    this.axis.copy(direction).applyQuaternion(this.parent).normalize()
    this.rotation.setFromUnitVectors(this.offset.copy(child.position).normalize(), this.axis)
    bone.quaternion.slerp(this.rotation, weight)
  }

  private physical(view: HybridRagdollView, weight: number, active: boolean) {
    this.animation = 'Physical'
    const hips = view.pose('Pelvis')
    const chest = view.pose('Torso')
    this.pelvis.position.lerp(this.pelvis.parent!.worldToLocal(this.offset.copy(hips.position)), weight)
    this.orient(this.pelvis, hips.quaternion, weight)
    this.orient(this.chest, chest.quaternion, weight)
    this.orient(this.head, view.pose('Head').quaternion, weight)
    for (const limb of this.limbs) {
      this.segment(view, limb.label + ' thigh', limb.thigh, limb.shin, weight)
      this.segment(view, limb.label + ' shin', limb.shin, limb.foot, weight)
      // Give bent knees a little clearance while the feet trail the hips.
      if (this.hanging) {
        limb.thigh.rotateX(-0.19 * weight)
        limb.shin.rotateX(0.36 * weight)
      }
      if (active) {
        // The arena proxy ends at the shin. Use a bounded ankle target
        // for the skin, with the sole following shin pitch during descent.
        const rotation = view.pose(limb.label + ' shin').quaternion
        this.direction.set(0, -1, 0).applyQuaternion(rotation)
        const yaw = this.root.rotation.y
        const forward = this.direction.x * Math.sin(yaw) + this.direction.z * Math.cos(yaw)
        const flex = MathUtils.clamp(Math.atan2(forward, -this.direction.y), -0.38, 0.38)
        limb.foot.rotateX((flex - (this.hanging ? 0.12 : 0)) * weight)
      }
      this.segment(view, limb.label + ' upper arm', limb.upper, limb.forearm, weight)
      this.segment(view, limb.label + ' forearm', limb.forearm, limb.hand, weight)
    }
  }

  private segment(view: HybridRagdollView, name: string, bone: Bone, child: Bone, weight: number) {
    this.direction.set(0, -1, 0).applyQuaternion(view.pose(name).quaternion)
    this.align(bone, child, this.direction, weight)
  }

  poseHands(dt: number, left: Vector3 | null, right: Vector3 | null, view?: HybridRagdollView, recovery = 0, locked = 0, active = false) {
    this.physicalWeight = view ? Math.min(1, this.physicalWeight + dt / 0.22) : 0
    if (view) this.physical(view, MathUtils.smoothstep(this.physicalWeight, 0, 1) * (1 - recovery), active)
    this.poseArm(this.limbs[0], left, dt, !!(locked & 1))
    this.poseArm(this.limbs[1], right, dt, !!(locked & 2))
  }

  private poseArm(arm: Limb, goal: Vector3 | null, dt: number, locked: boolean) {
    const { upper, forearm, hand, anchor, reach } = arm
    // Let the authored clavicle share a high or forward reach. Its pivot
    // and length remain fixed, including during transition back to the mixer.
    if (goal && locked) {
      upper.getWorldPosition(this.start)
      this.chest.getWorldQuaternion(this.basis).invert()
      this.direction.copy(goal).sub(this.start).applyQuaternion(this.basis)
      const extension = MathUtils.smoothstep(this.direction.length(), reach.max - 0.045, reach.max + 0.135)
      this.direction.x = 0
      this.direction.z = Math.max(0, this.direction.z)
      this.direction.y = Math.max(0, this.direction.y)
      const length = this.direction.length()
      this.axis.set(arm.sign, 0, 0)
      this.direction.multiplyScalar(Math.min(1, extension * 0.81 / Math.max(length, 1e-5)))
        .add(this.axis).normalize()
      this.rotation.setFromUnitVectors(this.axis, this.direction)
    } else this.rotation.identity()
    arm.shrug.rotateTowards(this.rotation, 2.8 * dt)
    arm.shoulder.quaternion.premultiply(arm.shrug)
    const solving = !!goal || reach.amount > 0
    if (solving) {
      upper.getWorldPosition(this.start)
      upper.parent!.getWorldQuaternion(this.basis)
      this.rotation.copy(this.basis).invert()
      anchor.getWorldPosition(arm.rest).sub(this.start).applyQuaternion(this.rotation)
      if (goal) arm.target.copy(goal).sub(this.start).applyQuaternion(this.rotation)
      reach.update(dt, goal ? arm.target : null, arm.rest, locked)
      const weight = MathUtils.smoothstep(reach.amount, 0, 1)
      this.direction.copy(reach.elbow).applyQuaternion(this.basis)
      this.align(upper, forearm, this.direction, weight)
      this.direction.subVectors(reach.point, reach.elbow).applyQuaternion(this.basis)
      this.align(forearm, hand, this.direction, weight)
      this.align(hand, anchor, this.direction, weight)
    }
    // Rate-limit the rotation as well as the target, including ownership
    // changes and the instant a nearly straight arm reverses direction.
    if (arm.active) {
      // Three individually legal rotations can still move the glove too
      // fast when their arcs add. Bound the combined shoulder-local path.
      const upperAngle = arm.lastUpper.angleTo(upper.quaternion)
      const elbowAngle = arm.lastForearm.angleTo(forearm.quaternion)
      const wristAngle = arm.lastHand.angleTo(hand.quaternion)
      const arc = upperAngle * this.arms.span + elbowAngle * (hand.position.length() + anchor.position.length())
        + wristAngle * anchor.position.length()
      const fraction = Math.min(1, dt / Math.max(1e-6, upperAngle / 10, elbowAngle / 13, wristAngle / 14,
        reach.trackingContact ? 0 : arc / (locked ? 6 : 4.5)))
      upper.quaternion.slerp(arm.lastUpper, 1 - fraction)
      forearm.quaternion.slerp(arm.lastForearm, 1 - fraction)
      hand.quaternion.slerp(arm.lastHand, 1 - fraction)
    }
    arm.lastUpper.copy(upper.quaternion)
    arm.lastForearm.copy(forearm.quaternion)
    arm.lastHand.copy(hand.quaternion)
    arm.active = true
  }

  dispose() {
    this.mixer.stopAllAction()
    this.mixer.uncacheRoot(this.mixer.getRoot())
  }
}
