import RAPIER from '@dimforge/rapier3d-compat'
import { MathUtils, Quaternion, Vector3 } from 'three'
import type { Vector3Like } from 'three'
import { applyPropImpulse, PLAYER_GROUPS, STEP_SECONDS } from '../physics/playgroundPhysics.ts'
import type { GrabbableProp } from '../physics/playgroundPhysics.ts'
import type { Attack, Effect, Fighter } from './Fighter.ts'
import type { Breakables } from './Breakables.ts'

const identity = new Quaternion()
const glove = new RAPIER.Ball(.165)
const standing = new RAPIER.Capsule(.52, .35)
const prone = new RAPIER.Ball(.42)
const zero = new Vector3()

export function along(out: Vector3, feet: Vector3Like, yaw: number, lateral: number, height: number, reach: number) {
  const sin = Math.sin(yaw), cos = Math.cos(yaw)
  return out.set(feet.x + lateral * cos + reach * sin, feet.y + height, feet.z - lateral * sin + reach * cos)
}

export class Contact {
  private readonly world: RAPIER.World
  readonly events: Effect[] = []
  private readonly target = new Vector3()
  private readonly delta = new Vector3()
  private readonly origin = new Vector3()
  private readonly point = new Vector3()

  constructor(world: RAPIER.World) { this.world = world }

  emit(type: Effect['type'], point: Vector3Like, direction: Vector3Like, force: number,
    fighter?: Fighter, weapon?: Effect['weapon'], attacker?: Fighter) {
    this.events.push({ type, point: new Vector3().copy(point), direction: new Vector3().copy(direction), force, fighter, weapon, attacker })
  }

  clear(a: Vector3Like, b: Vector3Like, ignore?: RAPIER.RigidBody) {
    const delta = this.delta.subVectors(b, a)
    return delta.lengthSq() < .0001 || !this.world.castRay(new RAPIER.Ray(a, delta), .995, true,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, PLAYER_GROUPS, undefined, ignore)
  }

  private shape(victim: Fighter) {
    const body = victim.actor.hybrid
    if (body?.mode) {
      this.target.copy(body.torso.body.translation())
      return prone
    }
    this.target.copy(victim.actor.position).y += .92
    return standing
  }

  private hit(victim: Fighter, point: Vector3, direction: Vector3, strength: number, weapon: boolean, counter = false,
    punch?: Attack, item?: Effect['weapon'], attacker?: Fighter) {
    if (counter) strength *= 1.24
    const response = victim.hit(strength, direction, weapon || strength >= 32, attacker)
    const impact = punch?.chain === 3 || punch?.stepIn ? 'finisher' : punch && punch.charge >= .55 ? 'heavy'
      : counter ? 'counter' : weapon ? 'weapon' : 'punch'
    if (response) this.emit(response === 'guard' ? victim.counter === 27 ? 'parry' : 'guard' : impact,
      point, direction, strength, victim, item, attacker)
    if (response === 'fall') this.emit('fall', victim.actor.position, direction, strength)
    return response
  }

  // The grip springs follow the arm arc. A short tangential impulse at
  // the handle supplies angular momentum during the committed downswing.
  swing(attack: Attack) {
    const prop = attack.prop
    const t = attack.age / attack.duration
    if (!prop || t < .25 || t > .61) return
    // Long tools already have a torque-driven arc around the palm.
    if (prop.weapon || prop.grip && (prop.span ?? 0) > .65) return
    const body = prop.body
    const point = this.point.copy(body.worldCom())
    if (prop.grip) point.copy(prop.grip).applyQuaternion(new Quaternion().copy(body.rotation())).add(body.translation())
    const velocity = body.velocityAtPoint(point)
    const tangent = this.delta.set(Math.cos(attack.yaw), 0, -Math.sin(attack.yaw))
    const mass = body.mass()
    const impulse = Math.sin((t - .25) * Math.PI / .36) * Math.min(46, 8 * mass ** .76)
    const side = attack.hand === 1 ? -1 : 1
    const speed = side * tangent.dot(velocity)
    if (speed < 4.4) {
      const dv = Math.min((4.4 - speed) * mass, impulse * STEP_SECONDS * 3)
      applyPropImpulse(prop, tangent.multiplyScalar(side * dv), point)
    }
  }

  strike(fighter: Fighter, victim: Fighter, arena?: Breakables) {
    const a = fighter.attack
    if (!a || a.spent || a.winding) return
    const t = fighter.progress
    const side = a.hand === 1 ? 1 : -1
    const feet = fighter.actor.position
    a.last.copy(a.point)
    if (a.prop) a.point.copy(a.prop.body.worldCom())
    else {
      const extension = MathUtils.smootherstep(t, .22, .48) * (1 - MathUtils.smootherstep(t, .51, .91))
      const hook = a.chain === 3 ? .13 * Math.sin(extension * Math.PI) : 0
      along(a.point, feet, a.yaw, side * (.32 + hook - extension * .235),
        .94 + extension * (a.low ? -.64 : .18 + hook), .3 + .41 * extension)
    }
    const long = a.prop?.weapon === 'plank' || a.prop?.weapon === 'walis'
    if (a.age === Math.round(a.duration * (long ? .26 : .23))) {
      this.emit(long ? 'sweep' : 'swing', a.point, fighter.aim, a.prop ? 40 : 20 + a.charge * 38, fighter, a.prop?.weapon)
    }
    if (t < (a.prop ? .29 : .31) || t > (a.prop ? .81 : .54)) return
    // A fast camera reversal cannot instantly turn a fist behind the body.
    if (Math.cos(a.yaw - fighter.actor.heading) < .56) return
    if (a.prop) {
      a.spent = this.prop(a.prop, victim, fighter)
      return
    }
    const origin = along(this.origin, feet, a.yaw, .25 * side, 1.02, .05)
    const path = this.delta.subVectors(a.point, origin)
    const wall = this.world.castShape(origin, identity, path, glove, .002, 1, true,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, PLAYER_GROUPS)
    if (wall) {
      a.spent = true
      a.point.copy(origin).addScaledVector(path, wall.time_of_impact)
      if (!arena?.punch(wall.collider, a)) this.emit('wall', a.point, fighter.aim, 15)
      return
    }
    const shape = this.shape(victim)
    const sweep = this.delta.subVectors(a.point, a.last)
    if (!glove.castShape(a.last, identity, sweep, shape, this.target, identity, zero, 0, 1, true)) return
    if (!this.clear(a.point, this.target)) return
    const direction = new Vector3(Math.sin(a.yaw), 0, Math.cos(a.yaw))
    const closing = direction.dot(fighter.actor.resolvedVelocity) - direction.dot(victim.actor.resolvedVelocity)
    const bonus = a.chain === 3 ? 18 : a.chain === 2 ? 3 : 0
    const power = (a.low ? 36 : a.hand === 1 ? 26 : 32) + bonus + 34 * a.charge + MathUtils.clamp(closing * 1.8, -6, 9)
    a.spent = true
    const response = this.hit(victim, a.point, direction, power, false, a.counter, a, undefined, fighter)
    if (response === 'hit' || response === 'fall') fighter.confirmPunch(a)
  }

  // Use each actual collider (including chair backs and broom hulls).
  // The velocity at the contact includes rotation about the centre of mass.
  prop(prop: GrabbableProp, victim: Fighter, attacker?: Fighter, owner = attacker) {
    const body = prop.body
    if (!body.isEnabled() || attacker && prop.weapon === 'tsinelas') return false
    const shape = this.shape(victim)
    const velocity = body.linvel()
    const travel = new Vector3().copy(velocity).multiplyScalar(STEP_SECONDS)
    const other = victim.actor.resolvedVelocity
    for (let i = 0; i < body.numColliders(); ++i) {
      const collider = body.collider(i)
      const hit = collider.castShape(velocity, shape, this.target, identity, other, prop.weapon === 'tsinelas' ? .065 : .035, STEP_SECONDS, true)
      if (!hit) continue
      const blocker = this.world.castShape(collider.translation(), collider.rotation(), travel, collider.shape,
        0, 1, false, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, PLAYER_GROUPS, undefined, body)
      if (blocker && blocker.time_of_impact * STEP_SECONDS < hit.time_of_impact) return false
      const point = this.point.copy(collider.projectPoint(this.target, true)!.point)
      if (!this.clear(point, this.target, body)) continue
      if (attacker) {
        const origin = this.origin.copy(attacker.actor.position)
        origin.y += 1.18
        if (!this.clear(origin, point, body)) continue
      }
      const relative = new Vector3().copy(body.velocityAtPoint(point)).sub(other)
      const direction = new Vector3().subVectors(this.target, attacker?.actor.position ?? body.worldCom()).setY(0).normalize()
      const closing = Math.max(0, relative.dot(direction))
      const speed = attacker ? .55 * relative.length() + .45 * closing : closing
      if (speed < (attacker ? .65 : 2.2)) continue
      const mass = Math.min(18, body.mass())
      const base = !attacker ? 4 : prop.weapon === 'walis' ? 40 : prop.weapon === 'plank' ? 45
        : 13 + Math.min(17, mass * 2.2)
      const power = base + Math.min(60, speed * (2.3 + Math.sqrt(mass) * 1.85))
      this.hit(victim, point, direction, power, true, attacker?.attack?.counter,
        attacker?.attack?.stepIn ? attacker.attack : undefined, prop.weapon, owner)
      return true
    }
    return false
  }
}
