import { SpectatorCamera } from '../camera/SpectatorCamera.ts'
import { RoundShow, record } from '../rendering/RoundShow.ts'
import { MathUtils, Quaternion, Vector3 } from 'three'
import { PlayerController } from '../characters/PlayerController.ts'
import { Fighter, MAX_HP } from '../combat/Fighter.ts'
import { Pose } from '../rendering/DuelView.ts'
import { HybridRagdollView } from '../rendering/HybridRagdollView.ts'
import { FurnitureDebris } from '../rendering/FurnitureDebris.ts'
import { fighterRig } from '../ui/Roster.ts'
import type { HumanoidRig } from '../animation/HumanoidRig.ts'
import type { Duel } from '../combat/Duel.ts'
import type { OrbitCamera } from '../camera/OrbitCamera.ts'
import type { PlaygroundView } from '../rendering/PlaygroundView.ts'
import type { DuelEffects } from '../rendering/DuelEffects.ts'
import type { PlaygroundInput } from '../input/PlaygroundInput.ts'
import type { Snapshot } from './Battle.ts'
import type { Room } from './Voice.ts'

const swatches = ['#54f6d3','#ff917a','#ffd854','#c8a6ff']
function slot(view: PlaygroundView, duel: Duel, index: number) {
  const actor = new PlayerController(duel.arena.world, false)
  actor.body.setEnabled(false)
  const physical = new HybridRagdollView(duel.you.actor.hybrid!)
  view.scene.add(physical.root)
  return { f: new Fighter(actor), physical, pose: new Pose(view.scene, index ? 0x75dfff : 0xffbe46),
    left: new Vector3(), right: new Vector3() }
}

export class RoomView {
  readonly hud = document.createElement('div')
  private readonly labels: HTMLElement[] = []
  private readonly scores: HTMLElement[] = []
  private readonly hint = document.createElement('aside')
  private readonly duel: Duel
  private readonly orbit: OrbitCamera
  private readonly effects: DuelEffects
  private readonly view: PlaygroundView
  private readonly debris: FurnitureDebris
  private readonly slots: ReturnType<typeof slot>[] = []
  private readonly speakers = new Map<Fighter, HumanoidRig>()
  private readonly rigs: HumanoidRig[] = []
  private readonly point = new Vector3()
  private readonly rotation = new Quaternion()
  private readonly old = new Map<number, number[]>()
  private readonly next = new Map<number, number[]>()
  private local = 0
  private at = 0
  private ticket = 0
  readonly spectator = new SpectatorCamera()
  private flying = false
  private watched = -1
  private previous?: Snapshot
  current?: Snapshot
  private drawn = 0
  private first = true
  readonly show: RoundShow
  constructor(container: HTMLElement, duel: Duel, view: PlaygroundView, effects: DuelEffects, orbit: OrbitCamera, show: RoundShow) {
    this.show = show
    this.view = view
    this.duel = duel
    this.orbit = orbit
    this.effects = effects
    this.debris = new FurnitureDebris(view.scene)
    this.hud.className = 'room-hud'
    this.hud.hidden = true
    const row = document.createElement('div')
    row.className = 'score-strip'
    for (const color of swatches) {
      const label = document.createElement('b')
      const score = document.createElement('span')
      for (const el of [label, score]) el.style.setProperty('--team', color)
      this.labels.push(label)
      this.scores.push(score)
      row.append(score)
      this.hud.append(label)
    }
    this.hud.append(row, this.hint)
    container.append(this.hud)
  }

  async load(room: Room, id: string) {
    this.clear()
    const ticket = this.ticket
    const rigs = await Promise.all(room.players.map(p => fighterRig(p.skin)))
    if (ticket !== this.ticket) { rigs.forEach(r => r.dispose()); return false }
    this.local = room.players.findIndex(p => p.id === id)
    this.rigs.push(...rigs)
    for (const [i, rig] of rigs.entries()) {
      const s = this.slots[i] ??= slot(this.view, this.duel, i)
      this.speakers.set(s.f, rig)
      this.view.scene.add(rig.root)
      rig.root.visible = false
      this.labels[i].textContent = room.players[i].name
      this.scores[i].hidden = false
    }
    return true
  }

  clear() {
    this.show.clear()
    ++this.ticket
    this.first = true
    this.drawn = 0
    this.watched = -1
    this.spectator.reset()
    this.flying = false
    this.current = this.previous = undefined
    this.hud.hidden = true
    this.debris.reset()
    this.effects.reset()
    this.slots.forEach(s => s.pose.reset())
    this.speakers.clear()
    for (const rig of this.rigs.splice(0)) { rig.root.removeFromParent(); rig.dispose() }
    for (const el of [...this.scores, ...this.labels]) el.hidden = true
    this.old.clear()
    this.next.clear()
  }

  receive(state: Snapshot) {
    if (state.players.length !== this.rigs.length) return
    this.previous = this.current ?? state
    this.current = state
    if (state.players[this.local]?.pose.out) this.spectator.update(state)
    this.at = performance.now()
    const { arena, contact } = this.duel
    for (const [i, data] of this.next) this.old.set(i, data)
    for (const data of state.props) {
      const i = data[0]
      const prop = arena.props[i]
      this.next.set(i, data)
      if (data.length < 2) {
        prop.body.setEnabled(false)
        continue
      }
      prop.body.setEnabled(true)
      prop.body.setTranslation(this.point.fromArray(data, 1), false)
      prop.body.setRotation(this.rotation.fromArray(data, 4).normalize(), false)
    }
    arena.world.propagateModifiedBodyPositionsToColliders()
    state.events.forEach(e => contact.emit(e.type, this.point.fromArray(e.p), new Vector3().fromArray(e.d),
      e.force, this.slots[e.who]?.f, e.weapon, this.slots[e.attacker]?.f))
    if (contact.events.length > 48) contact.events.splice(0, contact.events.length - 48)
    state.drops.forEach((d,i) => {
      const item = this.duel.drops.items[i]
      item.start = d.start
      item.phase = d.phase
      item.center.fromArray(d.p)
      item.orientation.fromArray(d.q)
    })
    state.spills.forEach((p,i) => {
      const item = this.duel.spills.items[i]
      item.center.fromArray(p)
      item.radius = p[3]
    })
    state.broken.forEach((stage,i) => {
      const b = this.duel.breakables.items[i]
      if (b.stage !== stage) { b.stage = stage; b.lastHit = state.tick }
    })
  }

  summary(index: number) {
    const pose = this.current?.players[index]?.pose
    return pose ? record(pose, this.current!.tick) : []
  }

  controls(input: PlaygroundInput) {
    const move = input.read(true,false,0)
    const buttons = input.readFight()
    const grab = input.readGrabs()
    const carry = input.readCarry()
    const pitch = this.orbit.aimDirection(this.point, true).y
    return { type: 'input', forward: move.forward, right: move.right, sprint: move.sprint, jump: move.jump,
      ...buttons, dodge: !!buttons.dodge, held: grab.held, pickup: carry.heldSeconds !== null,
      released: carry.releasedSeconds !== null, yaw: this.orbit.controlYaw, pitch }
  }

  distance(i: number) {
    return this.rigs[i] && this.rigs[this.local] ? this.rigs[i].root.position.distanceTo(this.rigs[this.local].root.position) : Infinity
  }

  render(room: Room, now: number, dt: number, input: PlaygroundInput, speaking: (id: string) => boolean) {
    const { current: state, previous: before, duel, view, orbit, rigs, local, slots } = this
    if (!state || !before || !rigs.length) return
    if (room.phase === 'countdown') {
      this.show.intro(rigs, now, dt, true)
      return
    }
    if (room.phase === 'results') {
      this.hud.hidden = true
      this.show.victory(rigs, room.players.findIndex(p => !p.out), now, dt, local)
      return
    }
    const { camera } = view
    const { arena } = duel
    const alpha = MathUtils.clamp((now - this.at) / 50, 0, 1)
    duel.tick = MathUtils.lerp(before.tick, state.tick, alpha)
    const me = state.players[local]
    const director = this.spectator
    const focus = me.pose.out && director.focus >= 0 ? director.focus : local
    const cinematic = me.pose.out && director.mode === 'Cinematic'
    const fly = !!me.pose.out && director.mode === 'Free'
    if (this.first) {
      this.first = false
      view.titleLight.visible = false
      camera.clearViewOffset()
      camera.fov = 68
      camera.updateProjectionMatrix()
      this.hud.append(this.effects.komiks.canvas)
      this.hud.hidden = false
    }
    if (!fly && (this.flying || this.watched !== focus)) {
      orbit.reset(me.pose.out ? orbit.controlYaw : state.players[focus].yaw)
      this.watched = focus
    }
    if (fly && !this.flying) camera.updateProjectionMatrix()
    this.flying = fly
    if (!cinematic) orbit.advanceLook(dt)
    arena.motion.renderOnline(duel.tick)
    for (const [i, data] of this.next) {
      const prop = arena.props[i]
      const visual = arena.visuals.get(prop)!
      visual.visible = data.length > 1
      if (!visual.visible) continue
      const prev = this.old.get(i)
      visual.position.fromArray(data,1)
      visual.quaternion.fromArray(data,4).normalize()
      if (prev && prev.length > 1 && visual.position.distanceToSquared(this.point.fromArray(prev,1)) < 1) {
        visual.position.lerp(this.point, 1 - alpha)
        visual.quaternion.slerp(this.rotation.fromArray(prev,4).normalize(), 1 - alpha)
      }
    }
    const gear = state.players.map((p,i) => {
      const rig = rigs[i], f = slots[i].f, actor = f.actor
      const prev = before.players[i]
      Object.assign(f, p.pose)
      const prop = arena.props[p.carry] ?? null
      const t = p.attack
      f.attack = t && { ...t, prop: t.hand === 2 || prop && !prop.weapon ? prop : null, last: new Vector3(), point: new Vector3() }
      if (f.attack && prev.attack && prev.attack.age <= f.attack.age && prev.attack.hand === f.attack.hand)
        f.attack.age = MathUtils.lerp(prev.attack.age, f.attack.age, alpha)
      f.dodgeDirection.fromArray(p.dir)
      rig.root.visible = !p.pose.out
      rig.root.position.fromArray(prev.p).lerp(this.point.fromArray(p.p), alpha)
      Object.assign(actor.position, rig.root.position)
      const delta = p.yaw - prev.yaw
      actor.heading = rig.root.rotation.y = prev.yaw + Math.atan2(Math.sin(delta), Math.cos(delta)) * alpha
      actor.resolvedVelocity.fromArray(p.v)
      actor.resolvedAcceleration.copy(actor.resolvedVelocity).sub(this.point.fromArray(prev.v)).multiplyScalar(20).clampLength(0, 26)
      actor.speed = p.speed
      actor.landing = p.land
      actor.wet = p.wet
      actor.grounded = p.ground
      return { f, rig, prop, charge: p.charge }
    })
    for (const [i, { f, rig, prop, charge }] of gear.entries()) {
      if (f.out) continue
      const { pose, physical, left, right } = slots[i]
      const p = state.players[i]
      const target = rigs[p.target]
      const mass = prop?.body.mass() ?? 0
      const busy = f.grip | (prop ? prop.weapon ? 2 : 3 : 0) | (p.hands[0] ? 1 : 0) | (p.hands[1] ? 2 : 0)
      rig.weaponHands = prop?.weapon ? 2 : 0
      rig.animate(dt, p.speed, p.ground)
      rig.applyMotion(dt, f.actor.resolvedAcceleration, p.speed, mass, p.land, 0, false)
      if (!p.body) pose.animate(rig, f, dt, busy, charge, target ? rig.root.position.distanceTo(target.root.position) : 10)
      const hand = (v: Vector3, side: number) => {
        if (prop) {
          const visual = arena.visuals.get(prop)!
          if (!prop.weapon) return v.copy(visual.position).addScaledVector(this.point.set(side ? -.16 : .16,0,0).applyQuaternion(rig.root.quaternion),1)
          if (side && prop.grip) return visual.localToWorld(v.copy(prop.grip))
        }
        if (f.grip & (1<<side) && target) return v.set(side ? -.2 : .2, .98, -.21).applyQuaternion(rig.root.quaternion).add(target.root.position)
        const anchor = p.hands[side]
        return anchor ? v.fromArray(anchor) : null
      }
      p.body?.forEach((data,j) => {
        const part = physical.root.children[j]
        const old = before.players[i].body?.[j] ?? data
        part.position.fromArray(old).lerp(this.point.fromArray(data),alpha)
        part.quaternion.fromArray(old,3).normalize().slerp(this.rotation.fromArray(data,3).normalize(),alpha)
      })
      rig.poseHands(dt, hand(left,0), hand(right,1), p.body ? physical : undefined, p.blend, busy)
    }
    const watch = gear[focus]
    const feet = watch.rig.root.position
    const rival = rigs[cinematic ? director.partner : state.players[focus].target]?.root.position
    if (fly) director.fly(camera, arena.world, orbit, input.spectatorMove(), dt)
    else {
      const pivot = cinematic ? director.compose(orbit, arena.world, feet, rival, dt) : feet
      orbit.follow(camera, arena.world, pivot, dt, watch.rig.headCenter(this.point), watch.prop, null, !cinematic && !!watch.prop,
        arena.motion.canalView(pivot, orbit.controlYaw), rival)
    }
    arena.motion.frameTraffic(camera.position, feet, dt)
    camera.updateMatrixWorld()
    for (const [i, { f, rig, prop }] of gear.entries()) {
      slots[i].pose.render(rig, f, duel.seconds, camera, duel, prop)
      const player = room.players[i]
      const name = (speaking(player.id) ? '◖)) ' : '') + player.name
      const tag = this.labels[i]
      const score = this.scores[i]
      const pos = rig.headCenter(this.point)
      pos.y += .49
      pos.project(camera)
      tag.hidden = i === local || !!f.out || Math.abs(pos.z) > 1 || Math.abs(pos.x) > 1
      if (!tag.hidden) {
        tag.style.left = (pos.x + 1) * 50 + '%'
        tag.style.top = (1 - pos.y) * 50 + '%'
        if (tag.textContent !== name) tag.textContent = name
      }
      const text = (i === local ? '★ ' : '') + name + (f.out ? ' · OUT' : ' · ' + Math.ceil(f.consciousness) + ' HP')
      if (score.textContent !== text) score.textContent = text
      score.style.setProperty('--hp', f.consciousness / MAX_HP * 100 + '%')
      score.style.setProperty('--balance', f.balance + '%')
    }
    this.debris.render(duel)
    this.effects.render(duel, camera, me.charge, rigs[local], rigs[local ? 0 : 1], { speakers: this.speakers, gear })
    const w = duel.seconds
    const remaining = w < 59 ? 55 - w : 135 - w
    const tip = me.pose.out ? director.hint(room.players[focus].name)
      : me.pose.critical > 0 ? 'Bagsak!  /  ' + Math.ceil(me.pose.critical / 60) + 's' : me.body && !me.hands.some(Boolean) ? 'Bumangon!'
      : w >= 180 ? 'Pumunta sa gitna!' : remaining <= 4 && remaining > -4 ? remaining > 0 ? 'Hangin sa ' + Math.ceil(remaining) + '…' : 'Kumapit!'
      : gear[local].prop ? gear[local].prop.label + '   ·   F  Bitaw' : me.offer ? 'F   Kunin ang ' + me.offer
      : w < 8 ? 'Q / E   Suntok     ·     V   Iwas     ·     Esc   Room' : ''
    if (this.hint.textContent !== tip) this.hint.textContent = tip
    if (room.phase !== 'paused' || !this.drawn) view.render(now)
    this.drawn++
  }
}
