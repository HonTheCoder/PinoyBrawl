import { MathUtils, Vector3 } from 'three'
import { PlayerController } from '../characters/PlayerController.ts'
import type { CarryInput, FightInput, GrabInput, PlayerInput } from '../input/PlaygroundInput.ts'
import { PropCarry } from '../interactions/PropCarry.ts'
import type { ArmProfile } from '../interactions/PropTargeting.ts'
import type { StickyHands, HandGrabState } from '../interactions/StickyHands.ts'
import type { loadArena } from '../physics/BulaloArena.ts'
import type { GrabbableProp } from '../physics/playgroundPhysics.ts'
import type { Windstorm } from '../physics/Windstorm.ts'
import { DODGE_TICKS, Fighter, STUMBLE_TICKS } from './Fighter.ts'
import { SlipperReturn } from './SlipperReturn.ts'
import { SparringAI } from './SparringAI.ts'
import { Contact, along } from './Contact.ts'
import { WeaponDrops } from './WeaponDrops.ts'
import { Breakables } from './Breakables.ts'
import { WeaponTactics } from './WeaponTactics.ts'
import { Spills } from './Spills.ts'

type Arena = Awaited<ReturnType<typeof loadArena>>
const held = (hand: HandGrabState) => hand.phase === 'attached' && hand.target && 'prop' in hand.target ? hand.target.prop : null
const zero = new Vector3()

export class Duel {
  readonly you: Fighter
  readonly cpu: Fighter
  readonly contact: Contact
  readonly drops: WeaponDrops
  readonly breakables: Breakables
  readonly arena: Arena
  readonly positions: readonly [PlayerController['position'], PlayerController['position']]
  readonly flights = new Map<GrabbableProp, { victim: Fighter; end: number }>()
  readonly cpuCarry: PropCarry
  readonly spills: Spills
  readonly slipper = new SlipperReturn()
  readonly cpuSlipper = new SlipperReturn()
  private quickThrow = false
  private readonly warned = new Map<Fighter, number>()
  private readonly struck = new Map<Fighter, number>()
  private readonly tactics = new WeaponTactics()
  private carried: GrabbableProp | null = null
  private left: GrabbableProp | null = null
  private right: GrabbableProp | null = null
  private readonly ai: SparringAI
  private readonly wind = new Vector3()
  private readonly closeAim = new Vector3()
  pickup: GrabbableProp | null = null
  private pickupUntil = 0
  private pickingUp = false
  blockedThrowTicks = 0
  readonly pickupPoint = new Vector3()
  tick = 0
  result = ''

  constructor(level: Arena, player: PlayerController, rivalStart = level.spawns[1], arms?: ArmProfile) {
    this.arena = level
    this.you = new Fighter(player)
    this.cpu = new Fighter(new PlayerController(level.world, true, rivalStart))
    player.opponent = this.cpu.actor
    this.cpu.actor.opponent = player
    this.positions = [player.position, this.cpu.actor.position]
    this.contact = new Contact(level.world)
    this.ai = new SparringAI(level.world)
    this.drops = new WeaponDrops(level)
    this.breakables = new Breakables(level, this.contact.events)
    this.cpuCarry = new PropCarry(level.world, level.props, arms)
    this.spills = new Spills(level, this.contact.events)
    level.motion.enableTraffic()
  }

  reset() {
    this.you.reset()
    this.cpu.reset()
    this.cpuCarry.cancel()
    this.slipper.cancel()
    this.cpuSlipper.cancel()
    this.quickThrow = false
    this.warned.clear()
    this.struck.clear()
    this.tactics.reset()
    this.spills.reset()
    this.drops.reset()
    this.breakables.reset()
    this.contact.events.length = 0
    this.flights.clear()
    this.tick = 0
    this.blockedThrowTicks = 0
    this.ai.reset()
    this.carried = this.left = this.right = null
    this.pickup = null
    this.cancelPickup()
    this.result = ''
  }

  get seconds() { return this.tick / 60 }
  cancelPickup() {
    this.pickupUntil = 0
    this.pickingUp = false
    this.pickup = null
  }
  get weapon() { return this.carried ?? this.left ?? this.right }
  get manualHand() { return this.carried ? 0 : this.left ? 1 : this.right ? 2 : 0 }
  get safeRadius() { return Math.max(0, 12 - Math.max(0, this.seconds - 185) * .18) }

  setDifficulty(level: SparringAI['difficulty']) {
    this.ai.difficulty = level
  }

  private spar() {
    const { ai, tick, cpu, you } = this
    const gust = this.seconds >= 54 && this.seconds < 59 || this.seconds >= 134 && this.seconds < 139
    ai.decide(tick, this.seconds < 180 ? Infinity : this.safeRadius, cpu, you, this.contact, gust)
    if (!this.cpuSlipper.prop) this.tactics.decide(this, ai)
    else {
      ai.hands &= 1
      if (ai.input.strike === 2) ai.input.strike = 1
    }
    const carry = this.cpuCarry
    const load = carry.state.prop
    if (load) ai.input.heldStrike = 0
    cpu.step(ai.input, ai.aim)
    this.grapple(cpu, you, ai.hands, carry.reservedHands | (this.cpuSlipper.prop ? 2 : 0))
    cpu.begin(0, carry.reservedHands & 1 ? load : null, load, !!this.tactics.button.heldSeconds,
      !!you.critical || ai.lowStrike)
    this.tactics.drive(this, carry)
    if (load && !carry.state.prop && this.tactics.button.releasedSeconds !== null) {
      if (carry.state.releaseReason === 'Thrown with F') this.launch(load, cpu, you)
      if (load.weapon === 'tsinelas') this.cpuSlipper.reserve(load, tick)
    }
  }

  private launch(prop: GrabbableProp, owner: Fighter, victim: Fighter) {
    owner.followThrough = 19
    this.flights.set(prop, { victim, end: this.tick + 120 })
    this.contact.emit('throw', prop.body.worldCom(), owner.aim, 32, owner, prop.weapon)
  }

  grapple(a: Fighter, b: Fighter, held: number, busy: number) {
    a.blocked &= held
    const first = a.actor.position, second = b.actor.position
    const diff = new Vector3().subVectors(second, first)
    const distance = Math.hypot(diff.x, diff.z)
    const available = held & ~busy & ~a.blocked & ~(a.attack?.hand ?? 0)
    const line = (a.grip || available) && distance < (a.grip ? 1.42 : 1.02) && Math.abs(diff.y) < .84
      && this.contact.clear(along(new Vector3(), first, 0, 0, 1.08, 0), along(new Vector3(), second, 0, 0, 1.08, 0))
    if (!a.ready || !line || (!b.ready && !b.stun && !b.stumble) || b.protection) {
      a.blocked |= a.grip & held
      a.grip = a.lift = a.strain = a.releaseWindow = 0
      return
    }
    const aligned = (diff.x * a.aim.x + diff.z * a.aim.z) > distance * .69 && Math.abs(a.aim.y) < .72
    const before = a.grip
    a.grip = available & (aligned ? 3 : before)
    if (a.grip && !before) a.grabs++
    // Most pairs of mouse buttons are released on adjacent physics ticks.
    if (before === 3 && a.lift >= 24 && a.grip !== 3) a.releaseWindow = 7
    if (before && !a.grip && a.releaseWindow && !b.grip && !b.guard) {
      a.releaseWindow = 0
      a.followThrough = 19
      const direction = a.aim.clone().setY(0).normalize()
      b.hit(65, direction, true, a)
      this.contact.emit('throw', second, direction, 60)
    }
    a.lift = a.grip === 3 && !b.grip && !b.guard ? Math.min(48, a.lift + 1) : 0
    if (!a.grip) { a.strain = 0; return }
    const paired = a.grip === 3
    const desired = a.aim.clone().setY(0).normalize().multiplyScalar(.72)
    const pull = desired.sub(diff.setY(0)).multiplyScalar(paired ? 8 : 5).clampLength(0, 3.9)
    b.drive.addScaledVector(pull, b.guard ? .24 : 1)
    a.drive.addScaledVector(pull, paired ? -.18 : -.36)
    if (a.lift) {
      const height = .43 * MathUtils.smoothstep(a.lift, 0, 25)
      b.drive.y = MathUtils.clamp((first.y + height - second.y) * 12, .001, 3)
    }
    a.strain = Math.max(0, a.strain + (b.grip || b.guard || distance > 1.06 ? 1 : -.5))
    if (a.strain >= (paired ? 47 : 28)) {
      a.blocked |= a.grip
      a.grip = a.lift = a.strain = 0
    }
  }

  prepare(input: FightInput, grip: GrabInput, pickup: CarryInput, aim: Vector3, carry: PropCarry, hands: StickyHands) {
    const { you, cpu } = this
    this.tick++
    this.drops.step(this.tick, this.positions)
    this.spills.step(this.tick, this.held)
    for (const fighter of [you, cpu]) {
      const actor = fighter.actor
      actor.wet = actor.grounded && this.spills.contains(actor.position)
    }
    this.quickThrow = false
    if (this.slipper.prop) {
      if (pickup.releasedSeconds !== null) this.slipper.cancel()
      pickup.heldSeconds = pickup.releasedSeconds = null
      grip.held &= 1
      if (input.strike === 2) input = { ...input, strike: 0 }
    }
    this.carried = carry.state.prop
    if (this.carried?.weapon === 'tsinelas' && input.strike === 2 && !you.attack && you.ready
      && !input.brace && !input.dodge && pickup.heldSeconds === null && pickup.releasedSeconds === null) {
      // The equipped hand can flick the slipper immediately. Holding F
      // still selects a deliberate, aimed throw and tapping F drops it.
      pickup.releasedSeconds = .7
      this.quickThrow = true
      input = { ...input, strike: 0 }
    }
    if (hands.occupiedHands || cpu.grip || carry.state.prop && !carry.state.prop.weapon
      || pickup.heldSeconds !== null || pickup.releasedSeconds !== null) input = { ...input, dodge: undefined }
    // A glove that is holding the rival can let go to punch. Require a
    // new mouse press before reattaching, even during a buffered combo.
    if (input.strike && you.ready && (you.grip & input.strike)) {
      you.blocked |= input.strike
      you.grip &= ~input.strike
      you.lift = you.releaseWindow = 0
    }
    const playerCharge = you.attack?.charge, cpuCharge = cpu.attack?.charge
    const punching = you.winding || input.strike && !(carry.reservedHands & input.strike)
    you.step(input, punching && !input.dodge && !input.brace ? this.punchAim(aim) : aim)
    this.spar()
    for (const f of [you, cpu]) {
      if (f.dodge === DODGE_TICKS) this.contact.emit('dodge', f.actor.position, f.dodgeDirection, 18)
      if (f.stumble === STUMBLE_TICKS) this.contact.emit('whiff', f.actor.position, f.aim, 18, f)
      if (f.winding && f.attack?.charge === 1 && (f === you ? playerCharge : cpuCharge) !== 1) {
        this.contact.emit('loaded', f.actor.position, f.aim, 12)
      }
    }
    for (const [flight, fighter, owner] of [[this.slipper, you, carry], [this.cpuSlipper, cpu, this.cpuCarry]] as const) {
      flight.step(this.tick, fighter, owner, this.arena.world, this.contact)
    }
    if (you.dodge) grip.held = 0
    carry.opponent = cpu.actor.body
    const free = grip.held & ~hands.occupiedHands & ~you.grip & ~you.blocked
    const available = you.ready && !carry.state.prop && !this.slipper.prop && !you.attack && !you.grip
      && !hands.occupiedHands && !grip.interruption && grip.active && !pickup.cancelled
    // With empty hands F responds on the first simulation tick. Consume
    // the matching release so a long pickup cannot become a throw.
    if (pickup.cancelled || !grip.active || grip.interruption) this.cancelPickup()
    if (this.pickingUp) {
      if (pickup.heldSeconds === null) this.pickingUp = false
      pickup.heldSeconds = pickup.releasedSeconds = null
    } else if (available && !grip.held && !input.strike &&
      (pickup.heldSeconds !== null || pickup.releasedSeconds !== null)) {
      this.pickingUp = pickup.heldSeconds !== null
      this.pickupUntil = this.tick + 9
      pickup.heldSeconds = pickup.releasedSeconds = null
    }
    if (!available || grip.held || input.strike) this.pickupUntil = 0
    const tap = this.pickupUntil >= this.tick
    if (!available || input.strike || tap || grip.held) this.pickup = null
    if (available && !input.strike) {
      const reachable = (point: Vector3, prop: GrabbableProp) => carry.canReachWeapon(you.actor, aim, point, prop)
      if (free || tap) {
        const claimed = this.drops.claim(you.actor.position, aim, prop => !!carry.claim(prop, you.actor, aim), reachable)
        const loose = tap && !claimed ? carry.findPickup(you.actor, aim) : null
        if (claimed || loose && carry.claim(loose, you.actor, aim)) {
          this.pickupUntil = 0
          grip.held = 0
          this.contact.emit('pickup', claimed?.center ?? carry.state.prop!.body.worldCom(), aim, claimed ? 28 : 15)
        }
      } else if (this.tick % 3 === 0 && !grip.held) {
        const item = this.drops.offer(you.actor.position, aim, reachable)
        this.pickup = item?.prop ?? carry.findPickup(you.actor, aim)
        if (this.pickup) this.pickupPoint.copy(item?.center ?? this.pickup.body.worldCom())
      }
    }
    this.grapple(you, cpu, grip.held, hands.occupiedHands | carry.reservedHands | input.strike)
    grip.held &= ~you.blocked
    const aiming = pickup.heldSeconds !== null || pickup.releasedSeconds !== null
    this.left = held(hands.left)
    this.right = held(hands.right)
    const leftLoad = carry.reservedHands & 1 ? carry.state.prop : this.left
    const rightLoad = carry.reservedHands & 2 ? carry.state.prop : this.right
    you.begin(hands.occupiedHands | (this.slipper.prop ? 2 : 0), leftLoad, rightLoad, aiming, !!cpu.critical || aim.y < -.6)
    if (!you.ready || you.attack) {
      pickup.heldSeconds = pickup.releasedSeconds = null
    }
    carry.swing = this.carried && you.attack?.prop === this.carried ? you.arc : 0
    carry.swingPhase = you.attack?.prop === carry.state.prop ? you.progress : 0
    hands.swing = you.attack?.prop && !carry.swing ? you.arc : 0
    hands.swingHand = you.attack?.hand ?? 0
    if (you.attack && !you.attack.prop) grip.held &= ~you.attack.hand
    if (you.stun || you.stumble) grip.held &= hands.occupiedHands
    if (you.attack?.prop && !you.attack.spent) this.contact.swing(you.attack)
    this.contact.strike(you, cpu, this.breakables)
    this.contact.strike(cpu, you, this.breakables)
  }

  private punchAim(aim: Vector3) {
    const a = this.you.actor.position, b = this.cpu.actor.position
    const x = b.x - a.x, z = b.z - a.z
    const distance = Math.hypot(x, z)
    if (aim.y < -.6 || Math.abs(b.y - a.y) > .85 || distance > 1.14 || distance < .01) return aim
    const angle = Math.atan2(aim.z * x - aim.x * z, aim.x * x + aim.z * z)
    if (Math.abs(angle) > 1.05) return aim
    // Help only the glove across the last few degrees. Contact still
    // checks the active window, actual facing and blockers. No camera turn.
    const turn = MathUtils.clamp(angle, -.44, .44) * (1 - MathUtils.smoothstep(distance, .86, 1.14))
    return this.closeAim.set(aim.x * Math.cos(turn) + aim.z * Math.sin(turn), aim.y,
      aim.z * Math.cos(turn) - aim.x * Math.sin(turn))
  }

  move(controls: PlayerInput, carry: PropCarry, hands: StickyHands, storm?: Windstorm) {
    const { you, cpu, ai: { move: cpuMove } } = this
    if (carry.throwBlocked) this.blockedThrowTicks = 45
    else if (!carry.state.prop || carry.state.ready) this.blockedThrowTicks = 0
    else if (this.blockedThrowTicks) this.blockedThrowTicks--
    if (this.carried && !carry.state.prop) {
      if (carry.state.releaseReason === 'Thrown with F') this.launch(this.carried, you, cpu)
      if (this.quickThrow && this.carried.weapon === 'tsinelas') this.slipper.reserve(this.carried, this.tick)
    }
    this.carried = carry.state.prop
    this.left = held(hands.left)
    this.right = held(hands.right)
    if (this.weapon || !you.ready || you.attack || you.grip) this.pickup = null
    for (const [prop, { victim, end }] of this.flights) {
      if (end <= this.tick || !prop.body.isEnabled() || this.held(prop)
        || this.contact.prop(prop, victim, undefined, victim === this.you ? this.cpu : this.you)) this.flights.delete(prop)
    }
    if (cpu.actor.hybrid?.mode && this.cpuCarry.state.prop) this.cpuSlipper.disarm(this.cpuCarry, this.tick)
    if (you.attack?.prop && ![held(hands.left), held(hands.right), carry.state.prop].includes(you.attack.prop)) you.attack = null
    you.move(controls)
    cpu.move(cpuMove)
    const yaw = Math.atan2(cpu.aim.x, cpu.aim.z)
    const gust = storm?.acceleration(this.wind, 0).multiplyScalar(cpu.guard ? .44 : 1)
    const force = this.arena.motion.waterForce(cpu.actor.position, 0, gust ?? zero)
    const impact = cpu.actor.propImpact()
    if (impact) cpu.actor.knockDown(impact)
    cpu.actor.sampleImpacts(this.arena.props, this.controlled)
    cpu.actor.move(cpuMove, yaw, zero, null, null, 0, this.limitCpuTravel,
      { active: true, pairedMass: 0, bearing: cpu.stumble ? cpu.stumbleYaw : cpu.attack?.yaw ?? yaw, carrying: !!this.cpuCarry.reservedHands },
      [null, null], force)
    this.cpuCarry.followStep(cpu.actor.body)
    this.breakables.beforeStep(this.tick)
  }

  private readonly limitCpuTravel = (motion: { x: number; y: number; z: number }) =>
    this.cpuCarry.limitTravel(this.cpu.actor.position, motion)
  private readonly held = (p: GrabbableProp) => p === this.carried || p === this.left || p === this.right || p === this.cpuCarry.state.prop
  readonly controlled = (p: GrabbableProp) => this.flights.has(p) || this.held(p)
    || this.slipper.prop === p || this.cpuSlipper.prop === p

  traffic(fighter: Fighter) {
    const motion = this.arena.motion
    if (this.struck.get(fighter) === motion.pass) return
    const p = fighter.actor.position, bike = motion.bikePosition
    const dx = p.x - bike.x, dz = p.z - bike.z, dy = p.y - bike.y
    if (dx < -1.25 || dx > 5.4 || Math.abs(dz) > 1.45 || dy > 1.61 || dy < -.8) return
    const direction = new Vector3(.81, 0, dz < 0 ? -.59 : .59)
    if (dx > 1.25 && this.warned.get(fighter) !== motion.pass) {
      if (![...this.warned.values()].includes(motion.pass)) this.contact.emit('horn', bike, direction, 16)
      this.warned.set(fighter, motion.pass)
    }
    // Rounded corners of the bike box against the standing capsule.
    const gap = Math.hypot(Math.max(0, Math.abs(dx) - .94), Math.max(0, Math.abs(dz) - .52), Math.max(0, dy + .32 - 1.61))
    if (gap > .32 || dx < -.92) return
    this.struck.set(fighter, motion.pass)
    const result = fighter.hit(54, direction, false)
    if (!result) return
    // Clear the lane through the normal capsule sweep. A nearby wall
    // still stops the shove and the vehicle cannot keep pushing.
    if (result === 'hit') fighter.push.z += Math.sign(direction.z) * 3.65
    this.contact.emit(result === 'guard' ? 'guard' : 'bike', new Vector3().copy(p).setY(p.y + .85), direction, 54, fighter)
    if (result === 'fall') this.contact.emit('fall', p, direction, 54)
  }

  finish() {
    this.breakables.afterStep(this.arena.world, this.you.attack, this.held, this.cpu.attack)
    this.cpu.actor.capturePosition()
    for (const fighter of [this.you, this.cpu]) {
      this.traffic(fighter)
      const actor = fighter.actor
      if (actor.needsReset() || this.arena.motion.beyondRecovery(actor.position, actor.supportHands)) fighter.out = 'Ring out'
      if (this.seconds >= 185 && Math.hypot(actor.position.x, actor.position.z) > this.safeRadius) fighter.out = 'Finale'
    }
    if (this.you.out || this.cpu.out) {
      this.you.recordExit(this.tick)
      this.cpu.recordExit(this.tick)
      this.result = this.you.out && this.cpu.out ? 'Draw' : this.you.out ? 'CPU wins' : 'You win'
    }
  }
}
