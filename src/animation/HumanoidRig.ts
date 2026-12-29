import type { dressFace } from './Portrait.ts'
import RAPIER from '@dimforge/rapier3d-compat'
import { ArmReach } from './ArmReach.ts'
import { PLAYER_GROUPS } from '../physics/playgroundPhysics.ts'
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
    lastForearm: new Quaternion(), lastHand: new Quaternion(), active: false,
    plant: 0, floor: 0, contactAge: Infinity }
}

type Limb = ReturnType<typeof limb>

// One visual adapter. The physical coordinates always flow from Rapier to the skin.
export class HumanoidRig {
  readonly root = new Group()
  readonly arms: { height: number; offset: number; span: number }
  private readonly mixer: AnimationMixer
  private readonly actions
  private readonly signature?: ReturnType<AnimationMixer['clipAction']>
  face?: ReturnType<typeof dressFace>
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
  private readonly sideRay = new RAPIER.Ray(new Vector3(), new Vector3())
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

  // The head joint is at the neck. Follow the centre of the skinned head
  // in bone space so the clearance check also works when the body tips.
  headCenter(out: Vector3) {
    return this.head.localToWorld(out.set(0, 0.277, -0.004))
  }

  resetPose() {
    this.physicalWeight = 0
    this.trackDistance = false
    this.lastYaw = undefined
    this.lag = this.lean = this.roll = this.armLag = this.headLag = 0
    this.compression = this.load = this.mantle = this.airborne = 0
    this.hanging = false
    for (const arm of this.limbs) {
      arm.active = false
      arm.plant = 0
      arm.contactAge = Infinity
      arm.shrug.identity()
      arm.reach.reset()
    }
  }

  constructor({ scene, animations }: GLTF, signature?: string) {
    const rootBone = scene.getObjectByName('draft_root')
    const skin = scene.getObjectByProperty('isSkinnedMesh', true)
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
    const special = animations.find(clip => clip.name === signature)
    if (special) this.signature = this.mixer.clipAction(special)
    this.actions = ['Idle', 'Walk', 'Run'].map(name => {
      const clip = animations.find(clip => clip.name === name)?.clone()
      if (!clip) throw new Error('Missing clip ' + name)
      // Never allow animation tracks to move the controller or scene root.
      clip.tracks = clip.tracks.filter(t => t.name.startsWith('draft_') && !t.name.startsWith('draft_root.'))
      return this.mixer.clipAction(clip).setEffectiveWeight(name === 'Idle' ? 1 : 0).play()
    })
  }

  // Directions are relative to the actor, so the same blocking works
  // with every character's arm span, even as they turn to face a partner.
  argue(dt: number, turn: number, nod: number, lean: number, lift: number, point: number, sip: number) {
    this.animate(dt, 0, true)
    this.chest.rotateY(turn * .3)
    this.chest.rotateX(lean)
    this.head.rotateY(turn * .7)
    this.head.rotateX(nod)
    this.head.rotateZ(.07 * Math.sin(turn * 4 + nod * 3))
    for (const arm of this.limbs) {
      const sign = arm.sign
      const reach = sign > 0 ? point : 0
      const raise = sign < 0 ? lift : lift * .54
      const face = this.root.quaternion
      this.direction.set(sign * (.45 + .26 * raise + .55 * reach), -.94 + .83 * reach - .13 * sip + .32 * raise,
        .18 + .7 * sip + .38 * reach + .46 * raise).applyQuaternion(face)
      this.align(arm.upper, arm.forearm, this.direction, 1)
      this.direction.set(sign * (.12 - .91 * sip + .85 * reach), -.41 + 1.65 * raise + 1.11 * sip + .5 * reach,
        .81 + .25 * reach - .64 * sip).applyQuaternion(face)
      this.align(arm.forearm, arm.hand, this.direction, 1)
      this.align(arm.hand, arm.anchor, this.direction, 1)
    }
  }

  speak(open: number) {
    this.face?.speak(open)
  }

  preview(dt: number) {
    this.face?.tick(dt)
    if (!this.signature) return this.animate(dt, 0, true)
    this.actions.forEach(action => action.setEffectiveWeight(0))
    this.signature.play()
    this.mixer.update(dt)
  }

  animate(dt: number, speed: number, grounded: boolean) {
    if (this.signature?.isRunning()) {
      this.signature.stop()
      this.actions[0].setEffectiveWeight(1)
    }
    this.face?.tick(dt)
    this.striking = 0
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

  // This skin has shorter legs than the simulation. Only lower the
  // visual hips where a shin is bearing weight. Let free legs swing.
  private brace(view: HybridRagdollView, dt: number, hipY: number) {
    let drop = 0
    for (const [i, leg] of this.limbs.entries()) {
      const floor = view.footContacts[i]
      leg.contactAge += dt
      if (floor !== null) {
        leg.contactAge = 0
        leg.floor = floor
      }
      const height = hipY - leg.floor
      const supported = leg.contactAge < 0.09 && height > 0.3 && height < 0.81
      leg.plant = MathUtils.damp(leg.plant, supported ? 1 : 0, 26, dt)
      drop = Math.max(drop, MathUtils.clamp(height - 0.54, 0, 0.24) * leg.plant)
    }
    return drop
  }

  private plantShoe(leg: Limb, weight: number) {
    const upper = leg.shin.position.length()
    const lower = leg.foot.position.length()
    const height = MathUtils.clamp(leg.thigh.getWorldPosition(this.start).y - leg.floor - 0.147,
      0.14, upper + lower - 0.001)
    const down = (height * height + upper * upper - lower * lower) / (2 * height)
    const forward = Math.sqrt(Math.max(0, upper * upper - down * down))
    this.direction.set(0, -down, forward).applyQuaternion(this.root.quaternion)
    this.align(leg.thigh, leg.shin, this.direction, weight)
    this.direction.set(0, down - height, -forward).applyQuaternion(this.root.quaternion)
    this.align(leg.shin, leg.foot, this.direction, weight)
    this.orient(leg.foot, this.root.quaternion, weight)
  }

  // The gloves swing wider than the movement capsule. Fold the free
  // elbow inward beside a wall without pushing or steering the player.
  guardSides(world: RAPIER.World, busy: number) {
    const ray = this.sideRay
    ray.origin = this.start.copy(this.root.position)
    this.start.y += 0.76
    for (const arm of this.limbs) {
      if ((busy & (arm.sign === 1 ? 1 : 2)) || arm.reach.amount > 0) continue
      ray.dir = this.direction.set(arm.sign, 0, 0).applyQuaternion(this.root.quaternion)
      const hit = world.castRay(ray, 0.75, true, RAPIER.QueryFilterFlags.ONLY_FIXED, PLAYER_GROUPS)
      if (!hit) continue
      const tuck = 1 - MathUtils.smoothstep(hit.timeOfImpact, 0.4, 0.75)
      this.direction.set(-arm.sign * 0.25, -1, 0.08).applyQuaternion(this.root.quaternion)
      this.align(arm.upper, arm.forearm, this.direction, tuck)
      this.direction.set(-arm.sign * 0.25, -0.25, 1).applyQuaternion(this.root.quaternion)
      this.align(arm.forearm, arm.hand, this.direction, tuck)
      this.align(arm.hand, arm.anchor, this.direction, tuck)
    }
  }

  private physical(view: HybridRagdollView, weight: number, active: boolean, dt: number) {
    this.animation = 'Physical'
    const hips = view.pose('Pelvis')
    const chest = view.pose('Torso')
    this.offset.copy(hips.position)
    if (active) this.offset.y -= this.brace(view, dt, hips.position.y)
    this.pelvis.position.lerp(this.pelvis.parent!.worldToLocal(this.offset), weight)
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
        if (limb.plant > 0.001) this.plantShoe(limb, limb.plant * weight)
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
    if (!view || !active) {
      for (const limb of this.limbs) {
        limb.plant = 0
        limb.contactAge = Infinity
      }
    }
    if (view) this.physical(view, MathUtils.smoothstep(this.physicalWeight, 0, 1) * (1 - recovery), active, dt)
    this.poseArm(this.limbs[0], left, dt, !!(locked & 1))
    this.poseArm(this.limbs[1], right, dt, !!(locked & 2))
  }

  private striking = 0
  weaponHands = 0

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
    const weapon = !!(this.weaponHands & (arm.sign === 1 ? 1 : 2))
    arm.shrug.rotateTowards(this.rotation, (weapon ? 7.6 : 2.8) * dt)
    arm.shoulder.quaternion.premultiply(arm.shrug)
    const solving = !!goal || reach.amount > 0
    if (solving) {
      upper.getWorldPosition(this.start)
      // Weapon targets travel relative to the planted stance. Applying
      // the chest's follow-through to the reach limits a second time
      // wrongly clamps a forward grip behind the shoulder on a cross.
      if (weapon) this.root.getWorldQuaternion(this.basis)
      else upper.parent!.getWorldQuaternion(this.basis)
      this.rotation.copy(this.basis).invert()
      anchor.getWorldPosition(arm.rest).sub(this.start).applyQuaternion(this.rotation)
      if (goal) arm.target.copy(goal).sub(this.start).applyQuaternion(this.rotation)
      reach.update(dt, goal ? arm.target : null, arm.rest, locked, weapon)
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
      const committed = !solving && this.striking === (arm.sign === 1 ? 1 : 2)
      const gripping = locked && reach.trackingContact && (this.weaponHands & (arm.sign === 1 ? 1 : 2))
      // The weapon solver already limits palm travel. On hit, the chest
      // can recoil faster than the local joint limits, pulling a solved
      // glove off the handle for one frame. Preserve the solved contact.
      const fraction = gripping ? 1 : Math.min(1, (committed ? 2.5 : 1) * dt / Math.max(1e-6, upperAngle / 10, elbowAngle / 13, wristAngle / 14,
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

  // Layer the attack over the locomotion mixer. Shoulder, elbow and wrist
  // rotate about their bind pivots. A loaded or anchored arm stays on IK.
  combatPose(guard: number, recoil: number, hand: number, arc: number, extension: number,
    low: boolean, busy: number, loaded: boolean, charge: number, power = 0, chain = 1) {
    this.striking = loaded ? 0 : hand
    const side = hand === 1 ? 1 : -1
    const crouch = low ? extension : 0
    const coil = Math.max(0, arc * side) * power
    const hook = chain === 3 ? Math.sin(extension * Math.PI) : 0
    const twist = arc * (loaded ? .34 : .32 + power * .18) - side * (.14 * extension + .19 * hook) + charge * .22
    this.chest.rotateY(twist)
    this.chest.rotateX(.12 * guard + (.19 + .12 * power) * extension + .54 * crouch - .28 * recoil - .12 * charge - .19 * coil)
    this.chest.rotateZ(side * (.18 * coil - .12 * extension * power))
    this.head.rotateY(-twist * .7)
    this.head.rotateX(-.06 * guard - .16 * recoil)
    this.pelvis.rotateY(.33 * twist)
    this.pelvis.position.y -= .034 * guard + .065 * crouch + .028 * recoil + .058 * coil + (loaded ? .046 * Math.abs(arc) : 0)
    for (const [index, arm] of this.limbs.entries()) {
      if (coil) {
        arm.thigh.rotateX(-.41 * coil)
        arm.shin.rotateX(.82 * coil)
        arm.foot.rotateX(-.41 * coil)
      }
      if (busy & (1 << index)) continue
      const attacking = hand === 1 << index && !loaded
      const reach = attacking ? extension : 0
      const weight = Math.max(guard, reach)
      if (!weight) continue
      const s = arm.sign
      const windup = attacking ? Math.max(0, arc * side) : 0
      const orient = (bone: Bone, child: Object3D, x: number, y: number, z: number) => {
        this.direction.set(x, y, z).normalize().applyQuaternion(this.root.quaternion)
        this.align(bone, child, this.direction, weight)
      }
      orient(arm.upper, arm.forearm, s * (.24 + .31 * windup - .37 * reach + (attacking ? .53 * hook : 0)),
        -.82 + 1.26 * reach - 1.42 * crouch + .63 * windup * power, .29 - (.52 + .48 * power) * windup + .7 * reach)
      orient(arm.forearm, arm.hand, -s * (.23 + .09 * reach),
        .86 - .58 * reach - 1.06 * crouch, .57 + .43 * reach)
      orient(arm.hand, arm.anchor, -s * .17, .44 - .36 * reach - .87 * crouch, 1)
    }
  }

  fightingStance(weight: number, phase: number) {
    const beat = Math.sin(phase)
    const bend = (.26 + .085 * beat) * weight
    this.pelvis.position.y -= (.021 + .014 * beat) * weight
    this.chest.rotateZ(.041 * Math.cos(phase * .5) * weight)
    this.head.rotateZ(-.029 * Math.cos(phase * .5) * weight)
    for (const leg of this.limbs) {
      const step = .132 * leg.sign * weight
      leg.thigh.rotateX(-bend - step)
      leg.shin.rotateX(2 * bend)
      leg.foot.rotateX(step - bend)
    }
  }

  swingPose(t: number, arc: number, busy: number, hand: number) {
    // Load the rear leg, plant and transfer weight. The tool arm still
    // follows its physical handle. The free glove balances the rotation.
    const side = hand === 2 ? 1 : -1
    const windup = Math.max(0, -arc)
    const across = Math.max(0, arc)
    const plant = MathUtils.smoothstep(t, .21, .47) * (1 - MathUtils.smoothstep(t, .64, .98))
    const weight = Math.sin(t * Math.PI)
    const unwind = Math.sin(Math.PI * MathUtils.smoothstep(t, .58, .96))
    this.head.rotateX(-.11 * windup + .18 * plant - .09 * unwind)
    this.pelvis.rotateY(side * arc * .21)
    this.chest.rotateY(side * arc * .18)
    this.chest.rotateX(-.14 * windup + .11 * across)
    this.chest.rotateZ(side * (.14 * windup - .19 * across))
    this.head.rotateY(-side * arc * .25)
    this.head.rotateZ(side * .14 * across)
    this.pelvis.position.y -= .024 * weight
    for (const [i, limb] of this.limbs.entries()) {
      const lead = side === limb.sign
      const bend = .25 * weight + .25 * (lead ? plant : windup)
      const step = (lead ? -.23 : .13) * plant
      limb.thigh.rotateX(-bend + step)
      limb.shin.rotateX(2 * bend)
      limb.foot.rotateX(-bend - step + (lead ? 0 : .26 * across))
      if (!lead) limb.foot.rotateY(side * (.34 * plant - .16 * unwind))
      if (busy & (1 << i)) continue
      this.direction.set(.68 * limb.sign, -.38, .75 * windup - .44 * across)
        .normalize().applyQuaternion(this.root.quaternion)
      this.align(limb.upper, limb.forearm, this.direction, .86 * weight)
      this.direction.set(-.3 * limb.sign, .53 + .44 * across, .93 - .62 * across)
        .normalize().applyQuaternion(this.root.quaternion)
      this.align(limb.forearm, limb.hand, this.direction, .76 * weight)
    }
  }

  stumblePose(side: number, t: number, busy: number) {
    // Carry the extension across the body, catch the weight on one foot,
    // then take a smaller compensating step. The head settles last.
    const fade = 1 - MathUtils.smootherstep(t, .57, 1)
    const weight = MathUtils.smoothstep(t, -.1, .2) * fade
    const tip = Math.sin(Math.PI * MathUtils.smoothstep(t, -.15, .56))
    const catchStep = Math.sin(Math.PI * MathUtils.smoothstep(t, .38, .93))
    const sway = side * (tip - .62 * catchStep)
    this.chest.rotateX(.75 * tip - .24 * catchStep)
    this.chest.rotateZ(.45 * sway)
    this.chest.rotateY(-side * (.61 * (1 - MathUtils.smootherstep(t, .08, .52)) - .25 * catchStep))
    this.head.rotateX(-.36 * tip + .15 * catchStep)
    this.head.rotateZ(-.29 * sway + side * .13 * Math.sin(15 * t) * fade)
    this.pelvis.rotateY(-.26 * sway)
    this.pelvis.position.y -= .09 * tip + .04 * catchStep
    for (const [index, limb] of this.limbs.entries()) {
      const trailing = limb.sign === side
      const lift = trailing ? tip : .65 * catchStep
      const bend = trailing ? .29 * catchStep : .53 * tip
      limb.thigh.rotateX(-bend + .43 * lift)
      limb.shin.rotateX(2 * bend + .78 * lift)
      limb.foot.rotateX(-bend - .19 * lift)
      if (busy & (1 << index)) continue
      const sweep = trailing ? 1.3 - 4 * t : 4 * t - .54
      this.direction.set(limb.sign, .79 * Math.sin(sweep), Math.cos(sweep) * (trailing ? 1 : -1))
        .normalize().applyQuaternion(this.root.quaternion)
      this.align(limb.upper, limb.forearm, this.direction, weight)
      this.direction.set(limb.sign * .63, .65 * Math.sin(sweep + .86), .84 * Math.cos(sweep))
        .normalize().applyQuaternion(this.root.quaternion)
      this.align(limb.forearm, limb.hand, this.direction, weight)
    }
  }

  airPose(vertical: number, busy: number) {
    // Fold the front knee on takeoff, then open both legs to catch the
    // floor. The mixer fades this pose out through the landing squash.
    const tuck = MathUtils.smoothstep(vertical, -.75, 4.1) * this.airborne
    const drop = MathUtils.smoothstep(-vertical, .6, 5.4) * this.airborne
    this.chest.rotateX(.11 * tuck - .08 * drop)
    this.head.rotateX(-.14 * tuck + .19 * drop)
    for (const [i, leg] of this.limbs.entries()) {
      leg.thigh.rotateX((i ? .1 : -.23) * tuck + (i ? -.04 : .31) * drop)
      leg.shin.rotateX(.23 * tuck - .34 * drop)
      leg.foot.rotateX(.26 * tuck - .12 * drop)
      if (!(busy & 1 << i)) leg.upper.rotateZ(leg.sign * (.33 * tuck + .49 * drop))
    }
  }

  flinch(age: number, side: number, force: number) {
    // The head overtakes the shoulders, checks back, then settles.
    const t = age / 23
    const whip = Math.sin(t * 2.75 * Math.PI) * (1 - t) ** 2 * force
    this.head.rotateZ(-side * .38 * whip)
    this.head.rotateY(side * .45 * whip)
    this.chest.rotateZ(side * .19 * whip)
    this.pelvis.rotateY(side * .14 * whip)
    // A late knee buckle catches the weight after the chin snaps back.
    const catchWeight = Math.sin(Math.PI * MathUtils.smootherstep(t, .06, .88)) * Math.min(1, force)
    this.pelvis.position.y -= .059 * catchWeight
    for (const leg of this.limbs) {
      const bend = catchWeight * (leg.sign === side ? .36 : .19)
      leg.thigh.rotateX(-bend)
      leg.shin.rotateX(2 * bend)
      leg.foot.rotateX(-bend)
    }
  }

  dodgePose(direction: Vector3, weight: number) {
    const yaw = this.root.rotation.y
    const side = direction.x * Math.cos(yaw) - direction.z * Math.sin(yaw)
    const forward = direction.x * Math.sin(yaw) + direction.z * Math.cos(yaw)
    // Plant the leading shoe and leave the trailing leg extended.
    // An occupied arm softens the lean but still gets the same footwork.
    for (const leg of this.limbs) {
      const lead = leg.sign * (side + .42 * forward)
      const bend = (.31 + .15 * lead) * weight
      leg.thigh.rotateX(-bend - .27 * forward * leg.sign * weight)
      leg.shin.rotateX(2 * bend)
      leg.foot.rotateX(-bend + .18 * forward * leg.sign * weight)
      leg.thigh.rotateZ(side * (.09 + .18 * lead) * weight)
      leg.foot.rotateZ(-side * .11 * weight)
    }
    this.pelvis.position.y -= .045 * weight
    if (this.weaponHands) weight *= .52
    this.chest.rotateZ(-side * .42 * weight)
    this.chest.rotateX((.16 + .28 * forward) * weight)
    this.head.rotateZ(side * .24 * weight)
    this.pelvis.rotateY(side * .22 * weight)
    this.pelvis.position.y -= .065 * weight
  }

  glove(hand: number, out: Vector3) {
    return this.limbs[hand === 1 ? 0 : 1].anchor.getWorldPosition(out)
  }

  dispose() {
    this.face?.dispose()
    this.mixer.stopAllAction()
    this.mixer.uncacheRoot(this.mixer.getRoot())
  }
}
