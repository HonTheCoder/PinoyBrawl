import type RAPIER from '@dimforge/rapier3d-compat'
import type { Vector3Like } from 'three'
import { GRAVITY } from './playgroundPhysics.ts'
import { WIND } from './Windstorm.ts'

export type SupportNode = {
  id: number
  // Demand and ground capacity are measured in newtons along the wind.
  load: number
  groundCapacity: number
}
export type SupportLink = { from: number; to: number; capacity: number }

type Edge = { to: number; capacity: number; peak: number; reverse: number }

// Route all players' loads through the same graph. Each support and each
// grip has one capacity, including when several players share the same path.
export function resolveWindSupport(nodes: readonly SupportNode[], links: readonly SupportLink[]) {
  const index = new Map(nodes.map((node, i) => [node.id, i]))
  const source = nodes.length
  const sink = source + 1
  const graph: Edge[][] = Array.from({ length: sink + 1 }, () => [])
  function edge(from: number, to: number, capacity: number) {
    const forward = { to, capacity, peak: capacity, reverse: graph[to].length }
    const reverse = { to: from, capacity: 0, peak: 0, reverse: graph[from].length }
    graph[from].push(forward)
    graph[to].push(reverse)
    return forward
  }
  const incoming = nodes.map((node, i) => edge(source, i, node.load))
  const ground = nodes.map((node, i) => edge(i, sink, node.groundCapacity))
  const routed = links.map(link => {
    const from = index.get(link.from), to = index.get(link.to)
    return from === undefined || to === undefined || from === to || link.capacity <= 0
      ? null : edge(from, to, link.capacity)
  })
  // Augment short paths first. Reverse edges permit redistribution when a
  // player has another route to the ground and a teammate has only one.
  while (true) {
    const previous = new Int32Array(graph.length).fill(-1)
    const path: (Edge | undefined)[] = []
    const queue = [source]
    previous[source] = source
    for (let i = 0; i < queue.length && previous[sink] === -1; i++) {
      const from = queue[i]
      for (const next of graph[from]) {
        if (next.capacity <= 1e-6 || previous[next.to] !== -1) continue
        previous[next.to] = from
        path[next.to] = next
        queue.push(next.to)
      }
    }
    if (previous[sink] === -1) break
    let load = Infinity
    for (let to = sink; to !== source; to = previous[to]) load = Math.min(load, path[to]!.capacity)
    for (let to = sink; to !== source; to = previous[to]) {
      const next = path[to]!
      next.capacity -= load
      graph[to][next.reverse].capacity += load
    }
  }
  return {
    relieved: new Map(nodes.map((node, i) => [node.id, incoming[i].peak - incoming[i].capacity])),
    groundLoad: new Map(nodes.map((node, i) => [node.id, ground[i].peak - ground[i].capacity])),
    linkLoads: routed.map(item => item ? item.peak - item.capacity : 0),
  }
}

// A substantial prop needs a real load-bearing contact with fixed geometry.
// Use the smaller friction coefficient and deduct the prop's own gust load.
export function supportedPropCapacity(world: RAPIER.World, body: RAPIER.RigidBody, ownForce: Vector3Like,
  direction: Vector3Like) {
  if (!body.isValid() || !body.isEnabled() || !body.isDynamic()) return 0
  const mass = body.mass()
  const velocity = body.linvel(), spin = body.angvel()
  if (mass < WIND.heavyMass || Math.hypot(velocity.x, velocity.y, velocity.z) > 0.85
    || Math.hypot(spin.x, spin.y, spin.z) > 1.35) return 0
  let gripFriction = 0
  for (let i = 0; i < body.numColliders(); i++) {
    const foot = body.collider(i)
    world.contactPairsWith(foot, other => {
      if (other.isSensor() || (other.parent() && !other.parent()!.isFixed())) return
      world.contactPair(foot, other, (manifold, flipped) => {
        if (manifold.normal().y * (flipped ? 1 : -1) < 0.74) return
        for (let j = 0; j < manifold.numContacts(); j++) {
          if (manifold.contactDist(j) <= 0.008) {
            gripFriction = Math.max(gripFriction, Math.min(foot.friction(), other.friction()))
            break
          }
        }
      })
    })
  }
  if (!gripFriction) return 0
  const weight = Math.max(0, -GRAVITY * mass - ownForce.y)
  const horizontal = Math.hypot(direction.x, direction.z)
  const grip = Math.max(0, gripFriction * weight - Math.hypot(ownForce.x, ownForce.z))
  // Upward load also unloads the floor contact and reduces friction.
  return Math.min(420, grip / Math.max(1e-6, horizontal + gripFriction * Math.max(0, direction.y)),
    direction.y > 0 ? weight / direction.y : Infinity)
}
