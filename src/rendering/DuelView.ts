import { MAX_HP } from '../combat/Fighter.ts'
import { MathUtils, Quaternion, Vector3 } from 'three'
import type { Camera, Scene } from 'three'
import type { HumanoidRig } from '../animation/HumanoidRig.ts'
import type { Duel } from '../combat/Duel.ts'
import { MELEE_GROUPS } from '../physics/playgroundPhysics.ts'
import type { Fighter } from '../combat/Fighter.ts'
import { DODGE_COOLDOWN, DODGE_TICKS, STUMBLE_TICKS } from '../combat/Fighter.ts'
import type { FightKeys } from '../input/PlaygroundInput.ts'
import { keyLabel } from '../ui/MainMenu.ts'
import { HybridRagdollView } from './HybridRagdollView.ts'
import { DuelEffects, Ribbon } from './DuelEffects.ts'
import { FurnitureDebris } from './FurnitureDebris.ts'
import './duel.css'

export class Pose {
  private guard = 0
  private readonly trail: Ribbon
  private readonly edge: Ribbon
  private readonly point = new Vector3()
  private readonly handle = new Vector3()
  private readonly rotation = new Quaternion()
  private readonly adjustment = new Vector3()
  private stance = 0
  private phase = 0

  constructor(scene: Scene, color: number) {
    this.trail = new Ribbon(scene, color)
    this.edge = new Ribbon(scene, 0xff8236)
  }

  reset() { this.guard = this.stance = this.phase = 0; this.trail.clear(); this.edge.clear() }

  animate(rig: HumanoidRig, f: Fighter, dt: number, occupied: number, charge: number, distance: number) {
    if (f.actor.hybrid?.mode || f.actor.hang.ledgePhase) { this.guard = 0; return }
    const attack = f.attack
    this.phase += dt * 8.8
    const squared = (1 - MathUtils.smoothstep(distance, 1.9, 3.8)) * (1 - MathUtils.smoothstep(f.actor.speed, .35, 2.2))
    this.stance = MathUtils.damp(this.stance, f.actor.grounded && !f.dodge && !f.stumble && !f.grip ? squared : 0, 9, dt)
    const guard = f.guard || attack || f.followThrough || f.dodge || f.stumble ? 1 : Math.max(f.hitAge < 75 ? .73 : 0, .84 * this.stance)
    this.guard = MathUtils.damp(this.guard, guard, 24, dt)
    const t = f.progress
    const stretch = MathUtils.smootherstep(t, .2, .47) * (1 - MathUtils.smootherstep(t, .51, .87))
    const recoil = f.hitAge < 18 ? Math.sin(Math.PI * Math.sqrt(f.hitAge / 18)) : 0
    const release = !attack && f.followThrough ? 1 - MathUtils.smootherstep(19 - f.followThrough, 6, 19) : 0
    rig.combatPose(this.guard, recoil, attack?.hand ?? (release ? 2 : 0), f.arc + release * .41,
      Math.max(stretch, release), !!attack?.low, occupied, !!attack?.prop, charge, attack?.charge, attack?.chain)
    const long = attack?.prop?.weapon === 'plank' || attack?.prop?.weapon === 'walis'
    if (long) rig.swingPose(t, f.arc, occupied, attack.hand)
    else if (this.stance > .01) rig.fightingStance(this.stance, this.phase)
    if (f.stumble) rig.stumblePose(f.stumbleSide, 1 - f.stumble / STUMBLE_TICKS, occupied)
    if (f.flinch && f.hitAge < 23) rig.flinch(f.hitAge, Math.sign(f.flinch), Math.abs(f.flinch))
    if (!f.actor.grounded && !attack) rig.airPose(f.actor.resolvedVelocity.y, occupied)
    if (f.dodge) {
      const strength = Math.sin(Math.PI * Math.sqrt(1 - f.dodge / DODGE_TICKS))
      rig.dodgePose(f.dodgeDirection, strength)
    }
  }

  render(rig: HumanoidRig, f: Fighter, time: number, camera: Camera, duel: Duel,
    weapon = f === duel.cpu ? duel.cpuCarry.state.prop : duel.manualHand ? null : duel.weapon) {
    const visual = weapon && duel.arena.visuals.get(weapon)
    if (weapon?.weapon && weapon.grip && visual && rig.rightReach.trackingContact && !f.actor.hybrid?.mode) {
      // IK stops at the elbow and shoulder limits. Seat the rendered
      // handle in the palm for the residual, without extending attack
      // reach or pushing the rigid body. Interpolation starts fresh next frame.
      const delta = rig.glove(2, this.adjustment).sub(visual.localToWorld(this.handle.copy(weapon.grip)))
      const gap = delta.length()
      if (gap > .001) {
        delta.divideScalar(gap)
        const amount = Math.min(gap, .18)
        const wall = duel.arena.world.castShape(visual.position, visual.quaternion, delta,
          weapon.collider.shape, 0, amount, false, undefined, MELEE_GROUPS, undefined, weapon.body)
        visual.position.addScaledVector(delta, wall ? Math.max(0, wall.time_of_impact - .002) : amount)
      }
    }
    const a = f.attack
    const long = a?.prop?.weapon === 'plank' || a?.prop?.weapon === 'walis'
    const trail = a && f.progress > (long ? .35 : .21) && f.progress < (long ? .765 : a.prop ? .89 : .58)
    const p = trail ? a.prop ? this.point.copy(a.prop.body.worldCom()) : rig.glove(a.hand, this.point) : null
    if (p && a?.prop?.grip && a.prop.span) {
      const pose = duel.arena.visuals.get(a.prop)
      const origin = pose?.position ?? a.prop.body.translation()
      this.rotation.copy(pose?.quaternion ?? a.prop.body.rotation())
      p.copy(a.prop.grip).negate().setLength(.48 * a.prop.span).applyQuaternion(this.rotation).add(origin)
      this.handle.copy(a.prop.grip).applyQuaternion(this.rotation).add(origin)
    }
    const skid = f.dodge > 4 ? this.point.copy(f.actor.position).setY(f.actor.position.y + .17) : null
    const heavy = !!a && (a.charge >= .6 || a.chain === 3)
    this.trail.sample(time, p ?? skid, camera, !!a?.prop || heavy, long && p ? this.handle : undefined)
    const edge = a?.prop?.weapon && a.prop.grip && a.prop.span && p ? p.lerp(this.handle, long ? -.09 : .36) : null
    this.edge.sample(time, edge ?? (heavy && p ? p.setY(p.y + .105) : null), camera)
  }
}

export class DuelView {
  readonly effects: DuelEffects
  rival: HumanoidRig
  private readonly physical: HybridRagdollView
  private readonly debris: FurnitureDebris
  private readonly duel: Duel
  private readonly flight: Ribbon
  private readonly thrown = new Vector3()
  private charge = 0
  private range = 0
  private readonly poses: Pose[]
  private readonly hud = document.createElement('div')
  private readonly timer: HTMLElement
  private readonly hint: HTMLElement
  private readonly rows: HTMLElement[]
  private readonly points = [new Vector3(), new Vector3()]

  constructor(duel: Duel, rival: HumanoidRig, scene: Scene, container: HTMLElement) {
    this.duel = duel
    this.rival = rival
    this.physical = new HybridRagdollView(duel.cpu.actor.hybrid!)
    this.debris = new FurnitureDebris(scene)
    this.effects = new DuelEffects(scene, duel)
    this.flight = new Ribbon(scene, 0xffe3a0)
    this.poses = [new Pose(scene, 0xffeb95), new Pose(scene, 0x8de8ff)]
    scene.add(rival.root, this.physical.root)
    const row = (name: string) => '<section><b>' + name + '</b><span></span><strong></strong><i></i><em></em></section>'
    this.hud.className = 'duel'
    this.hud.innerHTML = '<div>' + row('YOU') + '<time></time>' + row('CPU') + '</div><aside></aside>'
    this.rows = Array.from(this.hud.querySelectorAll('section'))
    this.timer = this.hud.querySelector('time')!
    this.hint = this.hud.querySelector('aside')!
    this.hud.append(this.effects.komiks.canvas)
    container.append(this.hud)
    this.hide()
  }

  rootCanvas() { this.hud.append(this.effects.komiks.canvas) }

  hide() {
    this.rival.root.visible = this.physical.root.visible = false
    this.hud.hidden = true
  }

  reset() {
    this.hide()
    this.rival.resetPose()
    this.effects.reset()
    this.debris.reset()
    this.flight.clear()
    for (const pose of this.poses) pose.reset()
  }

  private grip(f: Fighter, target: Fighter, hand: number) {
    if (!(f.grip & hand)) return null
    const yaw = f.actor.heading
    const side = hand === 1 ? 1 : -1
    const point = this.points[hand - 1].copy(target.actor.position)
    point.x += .2 * side * Math.cos(yaw) - .21 * Math.sin(yaw)
    point.z -= .2 * side * Math.sin(yaw) + .21 * Math.cos(yaw)
    point.y += .98
    return point
  }

  playerPose(rig: HumanoidRig, dt: number, busy: number, charge: number) {
    this.charge = charge
    const [p, q] = this.duel.positions
    this.range = Math.hypot(p.x - q.x, p.z - q.z)
    this.poses[0].animate(rig, this.duel.you, dt, busy | this.duel.you.grip, charge, this.range)
  }

  hand(mask: number) { return this.grip(this.duel.you, this.duel.cpu, mask) }

  render(model: HumanoidRig, alpha: number, dt: number, camera: Camera, keys: FightKeys, paused: boolean) {
    const { you, cpu, seconds } = this.duel
    const actor = cpu.actor, rig = this.rival, body = actor.hybrid!
    const recovery = actor.recoveryPosition
    rig.root.visible = true
    rig.root.position.lerpVectors(actor.previousPosition, actor.position, alpha)
    if (recovery) rig.root.position.lerp(recovery, body.recoveryBlend)
    const carry = this.duel.cpuCarry
    const weapon = carry.state.prop
    const mass = weapon?.body.mass() ?? 0
    const busy = cpu.grip | carry.reservedHands
    rig.weaponHands = carry.reservedHands
    rig.root.rotation.y = MathUtils.lerp(actor.previousHeading, actor.heading, alpha)
    if (weapon) rig.root.rotation.y = carry.heading
    rig.animate(dt, actor.speed, actor.grounded)
    rig.applyMotion(dt, actor.resolvedAcceleration, actor.speed, mass, actor.landing, 0, false)
    this.poses[1].animate(rig, cpu, dt, busy, carry.state.charge, this.range)
    if (!body.mode && !weapon) rig.guardSides(this.duel.arena.world, busy | (cpu.attack?.hand ?? 0))
    const physical = this.physical.update(!!body.mode, alpha, actor.heading, dt, recovery, body.recoveryBlend, null, true)
    const visual = weapon && this.duel.arena.visuals.get(weapon)
    const handPoint = (mask: number) => {
      const target = mask === 1 ? carry.leftTarget : carry.rightTarget
      return target?.localPoint && visual ? visual.localToWorld(this.points[mask - 1].copy(target.localPoint)) : this.grip(cpu, you, mask)
    }
    rig.poseHands(dt, handPoint(1), handPoint(2), physical ? this.physical : undefined,
      body.recoveryBlend, busy, body.postureActive)
    this.physical.root.visible = false
    this.poses[0].render(model, you, seconds, camera, this.duel)
    this.poses[1].render(rig, cpu, seconds, camera, this.duel)
    const projectile = this.duel.flights.keys().next().value
    const fast = projectile && this.thrown.copy(projectile.body.linvel()).lengthSq() > 16
    this.flight.sample(seconds, fast ? this.thrown.copy(projectile.body.worldCom()) : null, camera, projectile?.weapon === 'tsinelas')
    this.debris.render(this.duel)
    this.effects.render(this.duel, camera, this.charge, model, rig)
    this.hud.hidden = paused || !!this.duel.result
    if (this.hud.hidden) return
    const set = (el: Element, value: string) => { if (el.textContent !== value) el.textContent = value }
    for (const [i, f] of [you, cpu].entries()) {
      const row = this.rows[i]
      const action = f.critical ? 'Finish · ' + Math.ceil(f.critical / 60) : f.actor.hybrid?.mode === 'Knockdown'
        ? 'Down' : f.dodge ? 'Dodge' : f.counter ? 'Counter' : f.guard ? 'Brace' : f.grip ? 'Grip'
          : f.stun ? 'Stagger' : f.stumble ? 'Off balance' : f.winding ? Math.floor(f.attack!.charge * 100) + '% power'
          : f.combo > 1 ? f.combo + ' hits' : f.actor.wet ? 'Slipping' : f.consciousness < 26 ? 'Dazed' : 'Balance'
      set(row.children[1], Math.ceil(f.consciousness) + ' HP · ' + action)
      row.style.setProperty('--hp', f.consciousness / MAX_HP * 100 + '%')
      row.style.setProperty('--balance', f.balance + '%')
      row.style.setProperty('--dodge', String(1 - f.dodgeCooldown / DODGE_COOLDOWN))
      row.classList.toggle('cooldown', !!f.dodgeCooldown)
      row.classList.toggle('danger', f.balance <= 30 || f.consciousness < 26)
    }
    set(this.timer, Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0'))
    const held = this.duel.weapon
    const hand = this.duel.manualHand
    const binding = keyLabel(hand === 1 ? keys.left : keys.right)
    const hint = seconds >= 180 ? 'Chaos Finale  /  Move toward the center'
      : you.critical ? 'Knocked out  /  Survive the finisher window'
      : you.actor.hybrid?.mode === 'Knockdown' ? 'Hold ' + keyLabel(keys.recover) + ' to get up'
      : you.lift >= 24 ? 'Release both grips to throw'
      : you.counter ? 'Perfect brace   /   Release ' + keyLabel(keys.brace) + ' and strike to counter'
      : this.duel.blockedThrowTicks ? 'Throw blocked    /    Step clear and try again'
      : you.combo && you.nextHand === 2 && !hand && (held?.weapon === 'plank' || held?.weapon === 'walis')
        ? keyLabel(keys.right) + '  Step in and swing'
      : this.duel.slipper.prop ? 'Tsinelas returning    /    F  Let go'
      : held?.weapon === 'tsinelas' ? 'Tsinelas    /    ' + binding + '  Throw & return    /    Hold F  Throw away'
      : held?.weapon ? held.label + '    /    ' + binding + (held.weapon === 'tabo' ? '  Slap' : '  Swing')
        + '    /    ' + keyLabel(hand === 1 ? keys.right : keys.left) + '  Punch'
        + (hand ? '    /    Release grip to drop' : held.weapon === 'tabo' ? '    /    Hold F  Throw' : '    /    F  Drop')
      : held && !hand ? held.label + '    /    F  Drop    /    Hold F  Throw'
      : this.duel.pickup ? ''
      : this.duel.drops.items.some(d => d.phase === 'warning') ? 'Weapons incoming  /  Watch for gold rings'
      : seconds < 6 ? keyLabel(keys.left) + ' · ' + keyLabel(keys.right) + '   Punch or hold for power     /     '
        + keyLabel(keys.brace) + '   Brace     /     ' + keyLabel(keys.dodge) + '   Dodge     /     F   Pick up' : ''
    set(this.hint, hint)
  }

  dispose() { this.effects.dispose(); this.rival.dispose(); this.hud.remove() }
}
