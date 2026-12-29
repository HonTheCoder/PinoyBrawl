import type RAPIER from '@dimforge/rapier3d-compat'
import { Vector3, type Vector3Like } from 'three'
import type { GrabbableProp } from '../physics/playgroundPhysics.ts'
import type { loadArena } from '../physics/BulaloArena.ts'
import type { Attack, Effect } from './Fighter.ts'

// Loose dining furniture, the chairs at the narrow terrace entrances
// and floor crates. Keep the terrace tables and permanent supports intact.
const markers = new Set([
  'Table_01', 'Table_02', 'Table_04', 'Table_05',
  'Chair_01_A', 'Chair_01_C', 'Chair_02_B', 'Chair_02_C', 'Chair_03_A', 'Chair_06_B',
  'plastic_crate_02', 'plastic_crate_05',
])

export type Breakable = {
  prop: GrabbableProp
  stage: 'intact' | 'damaged' | 'broken'
  strength: number
  damage: number
  lastHit: number
  velocity: Vector3
  direction: Vector3
}

export class Breakables {
  readonly items: Breakable[] = []
  private readonly targets = new Map<number, Breakable>()
  private readonly events: Effect[]
  private readonly delta = new Vector3()
  private readonly point = new Vector3()
  private tick = 0
  private readonly spent = new WeakSet<Attack>()

  constructor(arena: Awaited<ReturnType<typeof loadArena>>, events: Effect[]) {
    this.events = events
    for (const [prop, visual] of arena.visuals) {
      const marker = visual.children[0]
      if (!markers.has(marker.name)) continue
      const strength = marker.name.startsWith('Table') ? 105 : marker.name.startsWith('Chair') ? 55 : 48
      const item: Breakable = { prop, strength, stage: 'intact', damage: 0, lastHit: -60,
        velocity: new Vector3(), direction: new Vector3() }
      this.items.push(item)
      for (let i = 0; i < prop.body.numColliders(); i++) this.targets.set(prop.body.collider(i).handle, item)
    }
  }

  reset() {
    this.tick = 0
    for (const item of this.items) {
      if (item.stage === 'broken') item.prop.body.setEnabled(true)
      item.stage = 'intact'
      item.damage = 0
      item.lastHit = -60
      item.velocity.setScalar(0)
    }
  }

  private damage(item: Breakable, strength: number, point: Vector3Like, direction: Vector3Like) {
    if (item.stage === 'broken' || this.tick - item.lastHit < 14 || strength < 18) return
    item.damage += strength
    item.lastHit = this.tick
    item.direction.copy(direction).normalize()
    const broken = item.damage >= item.strength
    item.stage = broken ? 'broken' : 'damaged'
    this.events.push({ type: broken ? 'break' : 'crack', force: Math.min(strength, 80),
      point: new Vector3().copy(point), direction: item.direction.clone() })
    if (broken) item.prop.body.setEnabled(false)
  }

  punch(collider: RAPIER.Collider, attack: Attack) {
    const item = this.targets.get(collider.handle)
    if (!item || item.prop === attack.prop) return false
    const direction = this.delta.set(Math.sin(attack.yaw), -.16, Math.cos(attack.yaw))
    const strength = (attack.counter ? 46 : attack.hand === 1 ? 23 : 32) + attack.charge * 34
    item.prop.body.applyImpulseAtPoint(direction.multiplyScalar(Math.min(item.prop.body.mass() * .9, 6)),
      attack.point, true)
    this.damage(item, strength, attack.point, direction)
    return true
  }

  beforeStep(tick: number) {
    this.tick = tick
    for (const item of this.items) {
      if (item.stage !== 'broken') item.velocity.copy(item.prop.body.linvel())
    }
  }

  // A resting contact, even under a heavy stack, is never an impact.
  // Inspect the change in velocity normal to a real contact after CCD.
  afterStep(world: RAPIER.World, first: Attack | null, held: (p: GrabbableProp) => boolean, ...others: (Attack | null)[]) {
    const swings = [first, ...others]
    for (const item of this.items) {
      const { prop, velocity } = item
      const { body } = prop
      if (item.stage === 'broken' || held(prop) || this.tick - item.lastHit < 14) continue
      for (const attack of swings) {
        const tool = attack?.prop
        if (!attack || !tool || tool === prop || attack.spent || this.spent.has(attack)
          || attack.age < attack.duration * .29 || attack.age > attack.duration * .81) continue
        const contact = this.swingContact(body, tool.body)
        if (contact) {
          this.spent.add(attack)
          const power = tool.weapon === 'plank' ? 76 : tool.weapon === 'walis' ? 58
            : tool.weapon ? 23 : 26 + Math.min(40, tool.body.mass() * 3)
          this.damage(item, power, contact, this.delta)
          break
        }
      }
      if (item.lastHit === this.tick) continue
      if (body.isSleeping()) continue
      this.delta.copy(body.linvel()).sub(velocity)
      if (this.delta.lengthSq() < 3.5 ** 2) continue
      let impact = 0
      for (let i = 0; i < body.numColliders(); i++) {
        const part = body.collider(i)
        world.contactPairsWith(part, other => {
          const contact = part.contactCollider(other, .045)
          if (!contact) return
          const speed = Math.abs(this.delta.dot(contact.normal1))
          if (speed > impact) {
            impact = speed
            this.point.copy(contact.point1)
          }
        })
      }
      if (impact >= 3.5) this.damage(item, (impact - 2) * 12, this.point, this.delta)
    }
  }

  private swingContact(body: RAPIER.RigidBody, tool: RAPIER.RigidBody) {
    if (this.delta.copy(body.translation()).distanceToSquared(tool.translation()) > 4) return null
    for (let i = 0; i < body.numColliders(); i++) {
      for (let j = 0; j < tool.numColliders(); j++) {
        const hit = body.collider(i).contactCollider(tool.collider(j), .024)
        if (!hit) continue
        this.delta.copy(tool.velocityAtPoint(hit.point2)).sub(body.velocityAtPoint(hit.point1))
        if (this.delta.lengthSq() > .8 ** 2) return hit.point1
      }
    }
    return null
  }
}
