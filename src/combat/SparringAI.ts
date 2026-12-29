import { tactics, type Difficulty } from './Difficulty.ts'
import RAPIER from '@dimforge/rapier3d-compat'
import { Quaternion, Vector3, type Vector3Like } from 'three'
import type { FightInput, PlayerInput } from '../input/PlaygroundInput.ts'
import { PLAYER_GROUPS } from '../physics/playgroundPhysics.ts'
import type { Fighter } from './Fighter.ts'
import { DODGE_CLEARANCE } from './Fighter.ts'
import type { Contact } from './Contact.ts'

const probe = new RAPIER.Capsule(.45, .29)
const clearance = new RAPIER.Ball(.14)
const identity = new Quaternion()
const down = new Vector3(0, -1, 0)

// Choose inputs only. The same fighter, grab checks and movement solver
// decide whether the attempted action is legal and where it actually ends.
export class SparringAI {
  difficulty: Difficulty = 'Normal'
  get plan() { return tactics[this.difficulty] }
  readonly aim = new Vector3()
  readonly move: PlayerInput = { forward: 0, right: 0, jump: false, sprint: false }
  readonly input: FightInput = { strike: 0, brace: false, recover: true }
  hands = 0
  lowStrike = false
  private readonly world: RAPIER.World
  private readonly origin = new Vector3()
  private readonly destination = new Vector3()
  private readonly direction = new Vector3()
  private actionAt = 0
  private warmup = 140
  private defendUntil = 0
  private retreatUntil = 0
  private gripUntil = 0
  private routeUntil = 0
  private jumpAt = 0
  private crossingUntil = 0
  private grabbedFor = 0
  private escapeAt = 0
  private side = 1
  private strikes = 0
  private releaseAt = 0
  private reacted?: Fighter['attack']

  constructor(world: RAPIER.World) { this.world = world }

  get waiting() { return this.warmup > 0 }

  reset() {
    this.warmup = 140
    this.actionAt = 0
    this.defendUntil = this.retreatUntil = this.gripUntil = this.routeUntil = this.strikes = this.hands = 0
    this.jumpAt = this.crossingUntil = this.grabbedFor = this.escapeAt = 0
    this.side = 1
    this.releaseAt = 0
    this.reacted = null
  }

  private safe(feet: Vector3Like, forward: number, right: number, distance: number, radius: number) {
    const { aim, origin, direction, destination, world } = this
    direction.set(aim.x * forward - aim.z * right, 0, aim.z * forward + aim.x * right).normalize()
    destination.copy(feet).addScaledVector(direction, distance)
    if (Math.abs(destination.x) > 9.35 || destination.z < -9.35 || destination.z > 9
      || Math.hypot(destination.x, destination.z) > radius) return false
    origin.copy(feet).y += .94
    if (world.castShape(origin, identity, direction, probe, 0, distance, false,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, PLAYER_GROUPS)) return false
    destination.y += .38
    const hit = world.castRayAndGetNormal(new RAPIER.Ray(destination, down), .85, false,
      RAPIER.QueryFilterFlags.ONLY_FIXED, PLAYER_GROUPS)
    return !!hit && hit.normal.y > .72
  }

  decide(tick: number, radius: number, cpu: Fighter, player: Fighter, contact: Contact, gust: boolean) {
    const { move, input, aim, plan } = this
    const easy = this.difficulty === 'Easy', hard = this.difficulty === 'Hard'
    move.forward = move.right = this.hands = input.strike = 0
    move.jump = move.sprint = input.brace = false
    this.lowStrike = false
    input.dodge = undefined
    input.heldStrike = cpu.winding && tick < this.releaseAt ? cpu.attack!.hand : 0
    const p = cpu.actor.position, q = player.actor.position
    const distance = aim.subVectors(q, p).setY(0).length()
    aim.normalize()
    const edge = Math.abs(p.x) > 9.3 || p.z > 8.7 || p.z < -9.1
    const towardSafety = Math.abs(q.x) <= Math.max(9, Math.abs(p.x)) && q.z <= Math.max(8.6, p.z)
      && q.z >= Math.min(-9, p.z)
    const danger = (edge && (!towardSafety || hard)) || Math.hypot(p.x, p.z) > radius - .65
    if (danger) aim.set(-p.x, 0, -p.z).normalize()
    if (this.warmup) this.warmup--
    this.grabbedFor = player.grip ? this.grabbedFor + 1 : 0
    if (!cpu.ready || this.warmup > 40) {
      this.gripUntil = 0
      return
    }
    const close = distance < 1.08 && Math.abs(q.y - p.y) < 1.1
    const visible = !danger && distance < 2.3 && contact.clear(this.origin.copy(p).setY(p.y + 1.05),
      this.destination.copy(q).setY(q.y + 1.05))
    const stalled = cpu.actor.collisionBlocked && cpu.actor.speed < 1.5
    // Stay out of the get-up space. A protected opponent cannot be
    // attacked yet, so take an angle instead of running into their chest.
    if (!danger && !cpu.attack && !cpu.grip && !player.critical
      && (player.actor.hybrid?.mode || player.protection) && distance < 1.65) {
      if (distance < 1.27 && this.safe(p, -1, 0, .82, radius)) move.forward = -.46
      else if (this.safe(p, 0, this.side, .76, radius)) move.right = this.side * .4
      this.gripUntil = 0
      input.brace = gust
      return
    }
    move.forward = danger ? .94 : !cpu.attack ? Math.max(0, Math.min(.85, (distance - .79) * 1.7)) : 0
    move.sprint = distance > 4.5 || danger
    // A table can block the hips while leaving the chest sightline open.
    // Cross a low obstruction only with a clear overhead path and a
    // supported destination. Avoid oscillating between the table legs.
    if (!danger && cpu.actor.collisionBlocked && distance > 1.1 && cpu.actor.grounded
      && !cpu.attack && !cpu.grip && !this.warmup && tick >= this.actionAt) {
      this.origin.copy(p).y += .54
      const blocker = this.world.castShape(this.origin, identity, aim, clearance, 0, .62, true,
        RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, PLAYER_GROUPS)
      const body = blocker?.collider.parent()
      if (body?.isDynamic()) {
        const center = this.destination.copy(body.worldCom()).sub(p).setY(0)
        if (center.dot(aim) > 0) {
          aim.lerp(center.normalize(), .55).normalize()
          this.lowStrike = true
          input.strike = 2
          move.forward = 0
          this.actionAt = tick + 36
          return
        }
      }
    }
    if (stalled && visible && distance > 1.15 && tick >= this.jumpAt && cpu.actor.grounded
      && Math.abs(q.y - p.y) < .5 && Math.abs(q.x) < 9.6 && q.z < 8.8 && q.z > -9.6) {
      this.origin.copy(p).y += 1.03
      const clear = !this.world.castShape(this.origin, identity, aim, clearance,
        0, distance, false, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, PLAYER_GROUPS)
      this.origin.y = p.y + .65
      const obstacle = this.world.castRay(new RAPIER.Ray(this.origin, aim), 1, true,
        RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, PLAYER_GROUPS)
      this.origin.y = p.y + 2.43
      const roof = this.world.castShape(this.origin, identity, aim, probe, 0, distance, false,
        RAPIER.QueryFilterFlags.ONLY_FIXED, PLAYER_GROUPS)
      if (clear && obstacle && !roof && player.actor.grounded) {
        move.jump = true
        this.jumpAt = tick + 98
        this.crossingUntil = tick + 38
        this.routeUntil = 0
      }
    }
    if (tick >= this.crossingUntil && (stalled || tick < this.routeUntil || (!visible && distance < 2.2 && !danger))) {
      if (tick >= this.routeUntil) {
        if (!this.safe(p, .2, this.side, .9, radius)) this.side *= -1
        this.routeUntil = tick + 26
      }
      move.right = .83 * this.side
      move.forward *= .44
    }
    if (danger) {
      // At the rim an opponent can stand directly on the route back.
      // Step around them instead of sprinting into the same capsule.
      if (distance < 1.16 && (q.x - p.x) * aim.x + (q.z - p.z) * aim.z > .22) {
        if (tick >= this.routeUntil) {
          if (!this.safe(p, .28, this.side, .85, radius)) this.side *= -1
          this.routeUntil = tick + 22
        }
        move.sprint = false
        move.forward = .28
        move.right = this.side * .85
        if (close && tick >= this.actionAt && !cpu.attack && !this.warmup && !player.protection &&
          contact.clear(this.origin.copy(p).setY(p.y + 1.06), this.destination.copy(q).setY(q.y + 1.06))) {
          aim.subVectors(q, p).setY(0).normalize()
          input.strike = cpu.nextHand
          this.actionAt = tick + 48
        }
      }
      input.brace = gust
      return
    }
    if (tick < this.gripUntil && visible && distance < 1.4) {
      this.hands = 3
      move.forward = move.right = 0
      return
    }
    if (cpu.grip || cpu.attack) return
    if (visible && player.grip && close && !cpu.blocked && this.grabbedFor >= plan.grabRead && tick >= this.escapeAt) {
      // Counter-grabbing takes time and cannot escape every consecutive lift.
      input.brace = true
      this.hands = 3
      this.gripUntil = tick + 17
      this.escapeAt = tick + plan.grabRest
      return
    }
    const attack = player.attack
    if (visible && attack && attack !== this.reacted && !attack.spent && (attack.age >= plan.reaction || attack.winding && attack.charge > (hard ? .37 : easy ? .88 : .61))
      && player.progress < .54 && distance < (attack.prop ? 1.86 : 1.18) && !cpu.stun) {
      this.reacted = attack
      if (!easy && (attack.prop || attack.winding) && !cpu.dodgeCooldown && cpu.actor.grounded) {
        const side = this.safe(p, 0, this.side, DODGE_CLEARANCE, radius) ? this.side
          : this.safe(p, 0, -this.side, DODGE_CLEARANCE, radius) ? -this.side : 0
        if (side) {
          input.dodge = { forward: 0, right: side }
          this.side = -side
          this.actionAt = tick + 23
          return
        }
      }
      if (cpu.balance < 48 || attack.prop || this.strikes % 3 === 1 || hard && this.strikes % 4 !== 3)
        this.defendUntil = tick + (easy ? 8 : 13)
    }
    input.brace = (gust || tick < this.defendUntil) && !cpu.counter
    if (close && visible && !cpu.counter && cpu.balance < 55 && tick + 16 >= this.actionAt
      && tick + 4 < this.actionAt && !player.grip) input.brace = true
    if (input.brace) return
    // Approach from the inside at the road or boundary. Probe both
    // routes before committing to avoid stepping into a rail or a void.
    if (hard && distance > 1.18 && distance < 2.65 && !stalled && !cpu.grip && !player.grip
      && tick >= this.routeUntil && tick >= this.crossingUntil && (p.z > 5.4 || Math.hypot(p.x,p.z) > 7.2)) {
      const side = p.x * aim.z - p.z * aim.x > 0 ? 1 : -1
      if (this.safe(p, .46, side, 1.04, radius)) {
        move.right = side * .64
        move.forward = Math.min(move.forward, .58)
      }
    }
    if (visible && close && !player.grip && !player.guard && !cpu.combo && !cpu.counter &&
      tick + 12 < this.actionAt && this.safe(p, -.38, this.side, .74, radius)) {
      move.forward = -.26
      move.right = .45 * this.side
      return
    }
    const follow = cpu.combo > 0 && cpu.combo < plan.combos && !player.guard && cpu.balance > (hard ? 29 : 42)
      && (hard || this.strikes % 5 < 3) && distance < 1.24
    const opening = !!cpu.counter || !!player.critical || (!easy && (player.stumble > 12
      || !!attack && !attack.spent && player.progress > .65 || hard && !!player.stun && cpu.balance > 35))
    if (!opening && !follow && tick < this.retreatUntil && !player.grip && !stalled) {
      move.forward = distance < 1.75 && this.safe(p, -1, 0, .85, radius) ? -.52 : 0
      move.right = this.safe(p, 0, this.side, .7, radius) ? this.side * .42 : 0
      return
    }
    if (!visible || !close && !follow || (player.actor.hybrid?.mode && !player.critical) || player.protection) return
    if (this.warmup || tick < this.actionAt && !opening && !follow) return
    if (!opening && !cpu.blocked && (player.guard || !easy && this.strikes % 5 === 2)) {
      if (distance >= 1) { move.forward = .65; return }
      this.hands = 3
      this.gripUntil = tick + 33
      this.actionAt = tick + 83
      this.strikes++
      return
    }
    input.strike = follow ? cpu.nextHand : opening || player.balance < 35 || this.strikes % 2 ? 2 : 1
    if (!easy && !follow && !opening && this.strikes % 5 === 4 && !player.grip && !attack) {
      input.heldStrike = input.strike
      this.releaseAt = tick + 39
    }
    this.strikes++
    this.actionAt = tick + plan.pause + (opening ? 56 : this.strikes % 2 ? 42 : 78)
      + (cpu.balance < 40 ? 13 : player.balance < 36 ? -8 : 0)
    if (this.strikes % 2 === 0 && !player.critical) {
      this.retreatUntil = tick + (hard ? 35 : easy ? 70 : 56)
      this.side *= -1
    }
  }
}
