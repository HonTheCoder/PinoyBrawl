import RAPIER from '@dimforge/rapier3d-compat'
import { MathUtils, Quaternion, Vector3 } from 'three'
import type { Vector3Like } from 'three'
import { createArenaProp } from '../physics/BulaloArena.ts'
import type { loadArena } from '../physics/BulaloArena.ts'
import { PLAYER_GROUPS, PROP_GROUPS, STEP_SECONDS } from '../physics/playgroundPhysics.ts'
import type { GrabbableProp } from '../physics/playgroundPhysics.ts'

type Arena = Awaited<ReturnType<typeof loadArena>>
const weapons = ['tsinelas_01', 'walis_tingting_01', 'dos_por_dos_01', 'tabo_01']
const up = new Vector3(0, 1, 0)
const identity = new Quaternion()
const shortClearance = new RAPIER.Cylinder(.39, .36)
const broomClearance = new RAPIER.Cylinder(.62, .36)
const longClearance = new RAPIER.Cylinder(.39, .5)
const zero = new Vector3()

function prepare(level: Arena, name: string) {
  const marker = level.weapons.find(node => node.name === name)
  if (!marker) throw new Error('Missing pickup ' + name)
  const origin = marker.position.clone()
  // The original broom rests against the green railing. Leave enough
  // clearance for its bristles during a full revolution.
  if (name === 'walis_tingting_01') origin.x -= .52
  if (name === 'dos_por_dos_01') origin.x += .55
  // The fighter's oversized gloves cover the heel of a life-size slipper.
  // Scale before computing bounds, so grip, collision and skin agree.
  if (name === 'tsinelas_01') marker.scale.multiplyScalar(1.35)
  const clearance = name.startsWith('dos_por_dos') ? longClearance
    : name.startsWith('walis') ? broomClearance : shortClearance
  const item = createArenaProp(level.world, marker)!
  item.prop.weapon = name.startsWith('walis') ? 'walis' : name.startsWith('dos_por_dos') ? 'plank'
    : name.startsWith('tsinelas') ? 'tsinelas' : 'tabo'
  park(item.prop)
  level.props.push(item.prop)
  level.visuals.set(item.prop, item.visual)
  return { ...item, origin, clearance, rotation: item.visual.quaternion.clone(), center: new Vector3(),
    orientation: new Quaternion(), claimRotation: new Quaternion(),
    phase: 'hidden' as 'hidden' | 'warning' | 'hover' | 'taken', start: 0 }
}

// Keep the exported collider out of every query and solver group. Rapier
// otherwise defers re-enabling a disabled body's mass until the next step.
function park({ body, collider }: GrabbableProp) {
  collider.setCollisionGroups(0)
  collider.setSensor(true)
  body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, false)
}

export type Drop = ReturnType<typeof prepare>

export class WeaponDrops {
  readonly items: Drop[]
  private readonly world: RAPIER.World
  private readonly order: Drop[]
  private readonly turn = new Quaternion()
  private readonly handle = new Vector3()
  private readonly delta = new Vector3()
  private readonly random: () => number

  constructor(level: Arena, random = Math.random) {
    this.world = level.world
    this.items = weapons.map(name => prepare(level, name))
    this.order = []
    this.random = random
    this.shuffle()
  }

  private shuffle() {
    const previous = this.order.slice(0, 2)
    this.order.splice(0, this.order.length, ...this.items)
    for (let i = this.order.length - 1; i > 0; --i) {
      const j = Math.floor(this.random() * (i + 1))
      const temp = this.order[i]
      this.order[i] = this.order[j]
      this.order[j] = temp
    }
    if (previous.length && previous.every(item => this.order.indexOf(item) < 2)) {
      this.order.push(this.order.shift()!)
    }
  }

  reset() {
    this.shuffle()
    for (const item of this.items) {
      item.prop.equipped = false
      park(item.prop)
      item.phase = 'hidden'
      item.start = 0
    }
  }

  private clear(item: Drop, fighters: readonly Vector3Like[]) {
    const p = item.origin
    if (fighters.some(f => Math.hypot(f.x - p.x, f.z - p.z) < .67 && Math.abs(f.y - p.y) < 1.7)) return false
    const center = item.center.copy(p)
    center.y += .45
    const floor = this.world.castRayAndGetNormal(new RAPIER.Ray(center, { x: 0, y: -1, z: 0 }),
      .7, false, RAPIER.QueryFilterFlags.ONLY_FIXED, PLAYER_GROUPS)
    if (!floor || floor.normal.y < .84) return false
    p.y = center.y - floor.timeOfImpact
    center.y = p.y + .82
    return !this.world.intersectionWithShape(center, identity, item.clearance, undefined, PLAYER_GROUPS)
  }

  step(tick: number, fighters: readonly Vector3Like[]) {
    for (const [index, item] of this.order.entries()) {
      if (item.phase === 'taken') continue
      if (item.phase === 'hidden') {
        if (tick < (index < 2 ? 17 : 97) * 60 || tick >= (index < 2 ? 97 : 180) * 60) continue
        if (index >= 2 && this.order[index - 2].phase !== 'taken') continue
        if (tick % 6 || !this.clear(item, fighters)) continue
        item.start = tick + 180
        item.phase = 'warning'
      }
      if (item.phase === 'warning' && tick >= item.start) {
        if (tick >= 180 * 60) {
          item.phase = 'hidden'
          continue
        }
        if (!this.clear(item, fighters)) {
          item.start = tick + 12
          continue
        }
        item.phase = 'hover'
      }
      if (item.phase !== 'hover') continue
      const age = (tick - item.start) * STEP_SECONDS
      item.center.copy(item.origin)
      item.center.y += .58 + .27 * MathUtils.smootherstep(age, 0, .36) + .046 * Math.sin(age * 3.4)
      item.orientation.setFromAxisAngle(up, age * 1.08).multiply(item.rotation)
    }
  }

  // The hovering mesh can rotate away from a player. Orient the handle
  // for the proposed claim and check the resulting volume before offering F.
  offer(feet: Vector3Like, aim: Vector3Like, reachable?: (handle: Vector3, prop: GrabbableProp) => boolean) {
    let best: Drop | null = null
    let score = -Infinity
    for (const item of this.items) {
      if (item.phase !== 'hover') continue
      const delta = this.delta.subVectors(item.center, feet)
      const distance = Math.hypot(delta.x, delta.z)
      const dot = (delta.x * aim.x + delta.z * aim.z) / Math.max(.01, distance * Math.hypot(aim.x, aim.z))
      if (distance > 1.24 || distance > .7 && dot < -.12) continue
      const rank = dot * .32 - distance
      if (rank <= score) continue
      const rotation = item.claimRotation.copy(item.orientation)
      const handle = this.handle.setScalar(0)
      if (item.prop.grip) {
        handle.copy(item.prop.grip).applyQuaternion(rotation)
        const turn = Math.atan2(-delta.x, -delta.z) - Math.atan2(handle.x, handle.z)
        rotation.premultiply(this.turn.setFromAxisAngle(up, turn))
        handle.applyQuaternion(this.turn)
      }
      if (reachable && !reachable(handle.add(item.center), item.prop)) continue
      if (this.world.intersectionWithShape(item.center, rotation, item.prop.collider.shape, undefined, PLAYER_GROUPS)) continue
      best = item
      score = rank
    }
    return best
  }

  claim(feet: Vector3Like, aim: Vector3Like, attach: (prop: GrabbableProp) => boolean,
    reachable?: (handle: Vector3, prop: GrabbableProp) => boolean) {
    const item = this.offer(feet, aim, reachable)
    if (item) {
      const { body, collider } = item.prop
      const rotation = item.claimRotation
      body.setTranslation(item.center, true)
      body.setRotation(rotation, true)
      body.setLinvel(zero, true)
      body.setAngvel(zero, true)
      body.setBodyType(RAPIER.RigidBodyType.Dynamic, true)
      collider.setSensor(false)
      collider.setCollisionGroups(PROP_GROUPS)
      body.recomputeMassPropertiesFromColliders()
      this.world.propagateModifiedBodyPositionsToColliders()
      if (attach(item.prop)) {
        item.phase = 'taken'
        return item
      }
      park(item.prop)
    }
    return null
  }
}
