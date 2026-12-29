import { Vector3, type Vector3Like } from 'three'
import type RAPIER from '@dimforge/rapier3d-compat'
import { PlayerController } from '../characters/PlayerController.ts'
import { Duel } from '../combat/Duel.ts'
import { Fighter, DODGE_TICKS, STUMBLE_TICKS } from '../combat/Fighter.ts'
import { SlipperReturn } from '../combat/SlipperReturn.ts'
import { PropCarry } from '../interactions/PropCarry.ts'
import { StickyHands } from '../interactions/StickyHands.ts'
import type { ArmProfile } from '../interactions/PropTargeting.ts'
import type { GrabbableProp } from '../physics/playgroundPhysics.ts'
import { Windstorm, DEFAULT_WIND } from '../physics/Windstorm.ts'
import { ArenaWind } from '../physics/ArenaWind.ts'

export type Controls = {
  forward: number; right: number; sprint: boolean; jump: boolean
  strike: number; heldStrike: number; brace: boolean; recover: boolean; dodge: boolean
  held: number; pickup: boolean; released: boolean; yaw: number; pitch: number
}
function neutral(yaw: number): Controls {
  return { forward: 0, right: 0, sprint: false, jump: false, strike: 0, heldStrike: 0, brace: false,
    recover: false, dodge: false, held: 0, pickup: false, released: false, yaw, pitch: 0 }
}

type Arena = Duel['arena']
function entrant(f: Fighter, arena: Arena, arms: ArmProfile) {
  const carry = new PropCarry(arena.world, arena.props, arms)
  const hands = new StickyHands(arena.world, arena.props, arena.surfaces, arms)
  return { f, carry, hands, slipper: new SlipperReturn(), input: neutral(f.actor.heading), at: 0,
    pickupAt: -1, ignoreRelease: false, target: null as Fighter | null, offer: '', lost: false, charged: false }
}
type Seat = ReturnType<typeof entrant>
const round = (x: number) => Math.round(x * 1000) / 1000
const vec = (v: Vector3Like) => [round(v.x), round(v.y), round(v.z)]
function transform(body: RAPIER.RigidBody) {
  const q = body.rotation()
  return [...vec(body.translation()), ...vec(q), round(q.w)]
}

// One fixed-step world per room. All clients, including the creator,
// submit buttons and aim only. Never accept a client position or hit.
export class Battle {
  readonly duel: Duel
  readonly seats: Seat[]
  private readonly wind: ArenaWind
  private readonly flights = new Map<GrabbableProp, { owner: Fighter; end: number }>()
  private readonly sent = new Map<number, string>()
  finished = false
  constructor(arena: Arena, arms: ArmProfile, count: number) {
    const spawn = (x: number, z: number) => ({ x, y: .05, z, heading: Math.atan2(-x, -z) })
    const player = new PlayerController(arena.world, true, spawn(-1.5, 0))
    const duel = this.duel = new Duel(arena, player, spawn(1.5, 0), arms)
    const fighters = [duel.you, duel.cpu]
    for (const z of [2.2, -2.2].slice(0, count - 2)) {
      fighters.push(new Fighter(new PlayerController(arena.world, true, spawn(0, z))))
    }
    this.seats = fighters.map(f => entrant(f, arena, arms))
    this.wind = new ArenaWind(new Windstorm({ ...DEFAULT_WIND, scheduled: true, strength: .58, warning: 4 }), arena.world, arena.props)
    arena.world.step()
  }

  input(index: number, data: Partial<Controls>) {
    const s = this.seats[index]
    if (!s || !data || s.f.out) return
    const n = s.input
    const axis = (a: unknown) => a === 1 || a === -1 ? a : 0
    n.forward = axis(data.forward)
    n.right = axis(data.right)
    for (const k of ['sprint', 'brace', 'recover', 'pickup'] as const) n[k] = data[k] === true
    for (const k of ['dodge', 'jump', 'released'] as const) n[k] ||= data[k] === true
    if (data.strike === 1 || data.strike === 2) n.strike = data.strike
    n.held = typeof data.held === 'number' ? data.held & 3 : 0
    n.heldStrike = typeof data.heldStrike === 'number' ? data.heldStrike & 3 : 0
    if (Number.isFinite(data.yaw)) n.yaw = data.yaw! % (Math.PI * 2)
    if (Number.isFinite(data.pitch)) n.pitch = Math.max(-.98, Math.min(.98, data.pitch!))
    s.at = this.duel.tick
  }

  clear(index: number) {
    const s = this.seats[index]
    if (!s) return
    s.input = neutral(s.input.yaw)
    s.pickupAt = -1
    s.ignoreRelease = false
    s.f.cancelPunch()
  }

  private occupied = (p: GrabbableProp) => this.seats.some(s => s.carry.state.prop === p || s.slipper.prop === p)
  private targets(s: Seat) {
    const p = s.f.actor.position
    const score = ({ f }: Seat) => {
      const v = new Vector3().subVectors(f.actor.position, p)
      return v.length() - .58 * v.normalize().dot(s.f.aim)
    }
    return this.seats.filter(r => r !== s && !r.f.out).sort((a, b) => score(a) - score(b))
  }

  private prepare(s: Seat) {
    const { f, input: n, hands, carry, slipper } = s
    const { tick, contact, arena, drops } = this.duel
    const actor = f.actor
    const foes = this.targets(s)
    const target = f.grip && s.target && !s.target.out ? s.target : foes[0]?.f
    if (!target) return
    s.target = target
    actor.opponent = target.actor
    actor.opponents = foes.map(r => r.f.actor)
    carry.opponent = target.actor.body
    if (actor.hybrid?.mode === 'Knockdown') {
      if (carry.state.prop) slipper.disarm(carry, tick)
      hands.reset()
    }
    if (slipper.prop && n.released) slipper.cancel()
    slipper.step(tick, f, carry, arena.world, contact)
    const prior = carry.state.prop
    const free = f.ready && !f.attack && !f.grip && !hands.occupiedHands && !slipper.prop
    const quick = prior?.weapon === 'tsinelas' && free && n.strike === 2 && !n.brace && !n.pickup && !n.released
    const item = free && !prior ? drops.offer(actor.position, f.aim,
      (point, p) => carry.canReachWeapon(actor, f.aim, point, p)) : null
    const loose = free && !prior && !item ? carry.findPickup(actor, f.aim) : null
    s.offer = item?.prop.label ?? (loose && !this.occupied(loose) ? loose.label : '')
    if ((n.pickup || n.released) && s.pickupAt < 0 && !s.ignoreRelease) {
      if (free && !prior) {
        if (item) drops.claim(actor.position, f.aim, p => !!carry.claim(p, actor, f.aim),
          (point, p) => carry.canReachWeapon(actor, f.aim, point, p))
        else if (loose && !this.occupied(loose)) carry.claim(loose, actor, f.aim)
        s.ignoreRelease = !!carry.state.prop
      } else if (free && prior) s.pickupAt = tick
    }
    const charge = s.pickupAt < 0 ? null : (tick - s.pickupAt) / 60
    const release = quick ? .7 : n.released && !s.ignoreRelease ? charge : null
    if (!n.pickup || n.released) { s.pickupAt = -1; s.ignoreRelease = false }
    if (f.grip & n.strike) { f.blocked |= n.strike; f.grip &= ~n.strike }
    this.duel.grapple(f, target, n.held, hands.occupiedHands | carry.reservedHands | n.strike | (slipper.prop ? 2 : 0))
    const prop = carry.state.prop
    f.begin(hands.occupiedHands | (slipper.prop ? 2 : 0), carry.reservedHands & 1 ? prop : null, prop,
      charge !== null || release !== null, f.aim.y < -.6 || !!target.critical)
    carry.swing = prop && f.attack?.prop === prop ? f.arc : 0
    carry.swingPhase = prop && f.attack?.prop === prop ? f.progress : 0
    if (!actor.hybrid?.mode) carry.step({ heldSeconds: charge, releasedSeconds: release, cancelled: false },
      true, 3, actor, f.aim)
    if (prior && !carry.state.prop && carry.state.releaseReason === 'Thrown with F') {
      this.flights.set(prior, { owner: f, end: tick + 120 })
      f.followThrough = 19
      contact.emit('throw', prior.body.worldCom(), f.aim, 32, f, prior.weapon)
      if (quick) slipper.reserve(prior, tick)
    }
    if (!prior && prop) contact.emit('pickup', prop.body.worldCom(), f.aim, 24)
    if (f.attack?.prop && f.attack.prop !== carry.state.prop) f.attack = null
    if (f.attack?.winding && f.attack.charge >= 1 && !s.charged) {
      contact.emit('loaded', actor.position, f.aim, 12, f)
      s.charged = true
    }
    if (!f.attack?.winding) s.charged = false
    if (f.dodge === DODGE_TICKS) contact.emit('dodge', actor.position, f.dodgeDirection, 18)
    if (f.stumble === STUMBLE_TICKS) contact.emit('whiff', actor.position, f.aim, 18, f)
    if (f.attack?.prop) contact.swing(f.attack)
    contact.strike(f, target, this.duel.breakables)
  }

  step() {
    if (this.finished) return
    const { duel, seats } = this
    const { arena, contact } = duel
    const tick = ++duel.tick
    const live = seats.filter(s => !s.f.out)
    const positions = live.map(s => s.f.actor.position)
    duel.drops.step(tick, positions)
    duel.spills.step(tick, this.occupied)
    for (const s of live) {
      if (tick - s.at > 24) this.clear(seats.indexOf(s))
      const { f, input: n } = s
      const flat = Math.sqrt(1 - n.pitch ** 2)
      f.actor.wet = f.actor.grounded && duel.spills.contains(f.actor.position)
      const dodge = n.dodge && !n.pickup && !s.hands.occupiedHands ? { forward: n.forward, right: n.right } : undefined
      f.step({ ...n, dodge }, { x: flat * Math.sin(n.yaw), y: n.pitch, z: flat * Math.cos(n.yaw) })
    }
    for (const s of live) this.prepare(s)
    for (const [prop, shot] of this.flights) {
      if (tick >= shot.end || !prop.body.isEnabled() || seats.some(s => s.carry.state.prop === prop)
        || live.some(s => s.f !== shot.owner && contact.prop(prop, s.f, undefined, shot.owner))) this.flights.delete(prop)
    }
    const first = live[0]
    if (first) this.wind.step(first.f.actor.position.y, 0, first.hands.left, first.hands.right,
      first.carry.state.prop, tick, positions)
    for (const s of live) {
      const { input: n, f, carry, hands } = s
      const actor = f.actor
      const held = n.held & ~f.grip & ~f.blocked & ~(f.attack?.hand ?? 0)
      const reaction = hands.step({ held, released: 0, active: true }, actor, f.aim,
        carry.reservedHands | f.grip, carry.state.prop, actor.acceptsGrips)
      const move = { forward: n.forward, right: n.right, jump: n.jump, sprint: n.sprint }
      f.move(move)
      const push = this.wind.storm.acceleration(new Vector3(), 0).multiplyScalar(f.guard ? .44 : 1)
      const force = arena.motion.waterForce(actor.position, actor.supportHands, push)
      actor.move(move, n.yaw, reaction, hands.leftAnchor, hands.rightAnchor, n.forward, m => {
        hands.limitTravel(m)
        carry.limitTravel(actor.position, m)
      }, { active: !!(f.attack || f.guard || f.dodge || f.stumble || f.grip), pairedMass: hands.pairedLoadMass,
        bearing: f.stumble ? f.stumbleYaw : f.attack?.yaw ?? n.yaw, carrying: !!carry.reservedHands },
      [hands.reachingPoint(1), hands.reachingPoint(2)], force)
      carry.followStep(actor.body)
      if (actor.hybrid) hands.rejectSurfaceGrips(actor.hybrid.readRejectedGrips())
      n.jump = n.dodge = n.released = false
      n.strike = 0
    }
    duel.breakables.beforeStep(tick)
    arena.motion.step(duel.you.actor.position)
    arena.world.step()
    duel.breakables.afterStep(arena.world, null, this.occupied, ...live.map(s => s.f.attack))
    for (const s of live) {
      const { f } = s, actor = f.actor
      actor.capturePosition()
      duel.traffic(f)
      if (s.lost) f.out = 'Disconnected'
      else if (actor.needsReset() || arena.motion.beyondRecovery(actor.position, actor.supportHands)) f.out = 'Ring out'
      else if (tick >= 11100 && Math.hypot(actor.position.x, actor.position.z) > duel.safeRadius) f.out = 'Finale'
      if (f.out) {
        f.recordExit(tick)
        s.carry.cancel()
        s.hands.reset()
        s.slipper.cancel()
        actor.hybrid?.stop()
        actor.body.setEnabled(false)
      }
    }
    this.finished = seats.filter(s => !s.f.out).length <= 1
  }

  snapshot(full = false) {
    const { duel, seats } = this
    const props: number[][] = []
    duel.arena.props.forEach(({ body }, i) => {
      const data = body.isEnabled() && body.isDynamic() ? transform(body) : []
      const key = data.join(',')
      if (full || this.sent.get(i) !== key) props.push([i, ...data])
      this.sent.set(i, key)
    })
    return {
      tick: duel.tick, props,
      broken: duel.breakables.items.map(b => b.stage),
      spills: duel.spills.items.map(s => [...vec(s.center), round(s.radius)]),
      drops: duel.drops.items.map(d => ({ phase: d.phase, start: d.start, p: vec(d.center), q: d.orientation.toArray() })),
      events: duel.contact.events.splice(0).map(e => ({ type: e.type, p: vec(e.point), d: vec(e.direction), force: e.force,
        who: seats.findIndex(s => s.f === e.fighter), attacker: seats.findIndex(s => s.f === e.attacker), weapon: e.weapon })),
      players: seats.map(({ f, carry, hands, offer, target }) => {
        const { actor: a, attack: hit } = f
        const prop = carry.state.prop
        const { balance, critical, dodge, dodgeCooldown, grip, guard, followThrough, flinch, hitAge, stumble, stumbleSide, out, stun } = f
        return { p: vec(a.position), yaw: round(prop ? carry.heading : a.heading), speed: round(a.speed), ground: a.grounded,
          v: vec(a.resolvedVelocity), land: round(a.landing), wet: a.wet, offer, carry: prop ? duel.arena.props.indexOf(prop) : -1,
          charge: round(carry.state.charge), target: seats.findIndex(s => s.f === target),
          pose: { balance, consciousness: f.consciousness, grabs: f.grabs, eliminations: f.eliminations, survived: f.survived, critical, dodge, dodgeCooldown, grip, guard, followThrough, flinch, hitAge, stumble, stumbleSide, out, stun },
          dir: vec(f.dodgeDirection), hands: [hands.left, hands.right].map(h => h.target ? vec(h.target.point) : null),
          body: a.hybrid?.mode ? a.hybrid.parts.map(part => transform(part.body)) : null, blend: a.hybrid?.recoveryBlend ?? 0,
          attack: hit && { hand: hit.hand, age: hit.age, duration: hit.duration, yaw: hit.yaw, low: hit.low, chain: hit.chain,
            stepIn: hit.stepIn, winding: hit.winding, charge: hit.charge, counter: hit.counter, spent: hit.spent },
        }
      }),
    }
  }

  dispose() { this.duel.arena.world.free() }
}
export type Snapshot = ReturnType<Battle['snapshot']>
