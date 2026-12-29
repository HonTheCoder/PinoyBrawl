import { MathUtils, Vector3 } from 'three'
import type { CarryInput } from '../input/PlaygroundInput.ts'
import type { PropCarry } from '../interactions/PropCarry.ts'
import type { GrabbableProp } from '../physics/playgroundPhysics.ts'
import type { Duel } from './Duel.ts'
import type { SparringAI } from './SparringAI.ts'
import type { Drop } from './WeaponDrops.ts'

// The bot has to walk up to a visible item, turn to it and win the same
// pickup check as the player. Give up on an obstructed route and re-engage.
export class WeaponTactics {
  private goal?: Drop
  private deadline = 0
  private searchAt = 0
  private attackAt = 0
  private charge = 0
  private side = 1
  private readonly destination = new Vector3()
  private readonly eye = new Vector3()
  private readonly aim = new Vector3()
  readonly button: CarryInput = { heldSeconds: null, releasedSeconds: null, cancelled: false }

  reset() {
    this.goal = undefined
    this.deadline = this.searchAt = this.attackAt = this.charge = 0
    this.side = 1
  }

  private visibleItem(d: Duel, item: Drop) {
    const { prop, phase } = item
    const p = d.cpu.actor.position
    if (phase === 'hover') this.destination.copy(item.center)
    else if (phase === 'taken' && !prop.equipped && !d.controlled(prop) && prop.body.isEnabled()
      && prop.body.isDynamic() && prop.body.linvel().y < .1 && prop.body.linvel().y > -.1) {
      this.destination.copy(prop.body.translation())
    } else return false
    const { x, y, z } = this.destination
    if (Math.abs(x) > 9.1 || Math.abs(z) > 8.7 || Math.hypot(x, z) > d.safeRadius - .9
      || Math.abs(p.y - y) > 1.3 || d.spills.contains(this.destination, true)) return false
    return d.contact.clear(this.eye.copy(p).setY(p.y + 1.2), this.destination, prop.body)
  }

  private pursue(d: Duel, ai: SparringAI, distance: number) {
    const p = d.cpu.actor.position
    if (d.tick < this.searchAt || d.you.critical || d.cpu.counter || d.cpu.protection && distance < 1.8) return
    if (this.goal && (d.tick >= this.deadline || !this.visibleItem(d, this.goal))) {
      this.goal = undefined
      this.searchAt = d.tick + 100
      return
    }
    if (!this.goal) {
      let nearest: number = ai.plan.seek
      for (const item of d.drops.items) {
        if (!this.visibleItem(d, item)) continue
        const range = Math.hypot(this.destination.x - p.x, this.destination.z - p.z)
        if (range > nearest || range > 1.2 && distance < 1.45 && !d.you.actor.hybrid?.mode) continue
        if (item.phase === 'taken' && range > 2.8) continue
        this.goal = item
        nearest = range
      }
      if (!this.goal) { this.searchAt = d.tick + (ai.difficulty === 'Easy' ? 40 : 18); return }
      this.deadline = d.tick + 160
      this.visibleItem(d, this.goal)
    }
    if (distance < 1 && d.you.attack) return
    const dir = this.aim.subVectors(this.destination, p).setY(0)
    const range = dir.length()
    if (range > .02) ai.aim.copy(dir.normalize())
    ai.move.forward = MathUtils.clamp((range - .63) * 2.4, 0, 1)
    ai.move.right = d.cpu.actor.collisionBlocked && range > 1.15 ? this.side * .67 : 0
    ai.move.sprint = range > 2
    ai.move.jump = false
    ai.hands = ai.input.strike = 0
    if (range > 1.05 || !d.cpu.actor.grounded) return
    const actor = d.cpu.actor
    d.cpuCarry.opponent = d.you.actor.body
    const claim = (prop: GrabbableProp) => prop === this.goal?.prop && !!d.cpuCarry.claim(prop, actor, ai.aim)
    let success: boolean
    if (this.goal.phase === 'hover') success = !!d.drops.claim(p, ai.aim, claim, (_, prop) => prop === this.goal?.prop)
    else {
      ai.aim.setY(-2.7).normalize()
      success = claim(this.goal.prop)
    }
    if (!success) return
    d.contact.emit('pickup', this.destination, ai.aim, 28)
    this.attackAt = d.tick + ai.plan.pickup
    this.goal = undefined
  }

  decide(d: Duel, ai: SparringAI) {
    const { cpu, you, cpuCarry: carry, tick } = d
    const { input, move, aim } = ai
    const prop = carry.state.prop
    const p = cpu.actor.position, q = you.actor.position
    const distance = Math.hypot(p.x - q.x, p.z - q.z)
    const button = this.button
    button.heldSeconds = button.releasedSeconds = null
    button.cancelled = false
    if (prop) ai.hands = 0
    const danger = Math.hypot(p.x, p.z) > d.safeRadius - .65 || Math.abs(p.x) > 9.3 || Math.abs(p.z) > 8.7
    if (ai.waiting || !cpu.ready || cpu.attack || cpu.grip || you.grip || input.dodge || input.brace || danger) {
      if (prop && (tick < this.attackAt || !carry.meleeOnly)) input.strike = 0
      this.charge = 0
      return
    }
    if (!prop) {
      this.charge = 0
      if (!cpu.combo) this.pursue(d, ai, distance)
      return
    }
    if (ai.lowStrike && carry.meleeOnly && tick >= this.attackAt) {
      aim.setY(-1.35).normalize()
      this.attackAt = tick + 62
      return
    }
    input.strike = 0
    const clear = d.contact.clear(this.eye.copy(p).setY(p.y + 1.14),
      this.destination.copy(q).setY(q.y + .95), prop.body)
    if (!clear || you.protection || you.actor.hybrid?.mode && !you.critical) {
      this.charge = 0
      return
    }
    if (carry.meleeOnly || prop.weapon === 'tabo' && distance < 1.22 && !this.charge) {
      const reach = carry.meleeOnly ? cpu.combo ? 1.64 : 1.37 : 1
      if (distance > reach || Math.abs(p.y - q.y) > 1) return
      move.forward = Math.min(.32, Math.max(0, distance - reach + .2))
      if (tick >= this.attackAt) {
        // A short lead jab buys room for the shaft. Only advance into
        // a longer follow-up when the jab actually connects.
        const jab = ai.difficulty !== 'Easy' && carry.meleeOnly && !cpu.combo && distance < .94 && this.side < 0
        input.strike = jab ? 1 : 2
        this.side = jab || cpu.combo ? 1 : -this.side
        this.attackAt = tick + (jab ? 20 : (prop.weapon === 'plank' ? 73 : 61) + ai.plan.weaponPause)
      }
      return
    }
    if (distance > 6 || tick < this.attackAt) { this.charge = 0; return }
    move.forward = move.right = 0
    move.jump = move.sprint = false
    // Telegraph a throw. Lead only a short distance, with a capped arc
    // and the actual launch sweep still deciding whether it can leave.
    const windup = Math.round(MathUtils.clamp(19 + distance * 10, 26, 79))
    const speed = 4 + 7 * (windup - 12) / 78
    const travel = Math.min(.64, distance / speed)
    const target = this.destination.copy(q).addScaledVector(you.actor.resolvedVelocity, Math.min(ai.plan.lead, travel * .65))
    const launch = prop.body.worldCom()
    const arc = Math.atan2(q.y + 1 - launch.y + 4.905 * travel * travel, Math.max(.5, distance)) - .17
    aim.subVectors(target, p).setY(0).normalize().setY(Math.tan(MathUtils.clamp(arc, -.35, .46))).normalize()
    if (++this.charge < windup) button.heldSeconds = this.charge / 60
    else {
      button.releasedSeconds = this.charge / 60
      this.charge = 0
      this.attackAt = tick + 73 + ai.plan.weaponPause
      this.searchAt = tick + 145
    }
  }

  drive(d: Duel, carry: PropCarry) {
    const { cpu, you } = d
    if (!carry.state.prop) return
    if (cpu.actor.hybrid?.mode) {
      d.cpuSlipper.disarm(carry, d.tick)
      return
    }
    carry.opponent = you.actor.body
    carry.swing = cpu.attack?.prop ? cpu.arc : 0
    carry.swingPhase = cpu.attack?.prop ? cpu.progress : 0
    carry.step(this.button, true, 0, cpu.actor, cpu.aim)
  }
}
