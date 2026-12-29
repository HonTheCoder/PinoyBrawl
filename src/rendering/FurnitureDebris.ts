import RAPIER from '@dimforge/rapier3d-compat'
import { BufferGeometry, DoubleSide, MathUtils, Mesh, MeshStandardMaterial, Quaternion, Vector3 } from 'three'
import type { Group, Scene } from 'three'
import type { Breakable } from '../combat/Breakables.ts'
import type { Duel } from '../combat/Duel.ts'
import { PLAYER_GROUPS } from '../physics/playgroundPhysics.ts'

const down = new Vector3(0, -1, 0)

// Split the original triangles along two uneven seams. Retain the local
// textures, vertex colours and profiles of the legs, seat and backrest.
function split(marker: Mesh<BufferGeometry, MeshStandardMaterial>) {
  const source = marker.geometry
  const vertices = source.getAttribute('position')
  const indices: number[][] = [[], [], [], []]
  const at = (i: number) => source.index ? source.index.getX(i) : i
  const count = source.index?.count ?? vertices.count
  const p = new Vector3(), centroid = new Vector3()
  marker.updateMatrix()
  for (let i = 0; i < count; i += 3) {
    centroid.setScalar(0)
    for (let j = 0; j < 3; j++) centroid.add(p.fromBufferAttribute(vertices, at(i + j)))
    centroid.multiplyScalar(1 / 3).applyMatrix4(marker.matrix)
    const { x, y, z } = centroid
    const cut = x + .24 * z > .03 * Math.sin(27 * z) ? 1 : 0
    const cross = marker.userData.kind === 'chair' ? y - .12 * x : z - .2 * x
    indices[cut + (cross > .02 * Math.cos(x * 36) ? 2 : 0)].push(at(i), at(i + 1), at(i + 2))
  }
  const material = marker.material.clone()
  material.side = DoubleSide
  material.emissiveIntensity = 0
  material.color.multiplyScalar(.8)
  return indices.filter(part => part.length).map(part => {
    const geometry = new BufferGeometry()
    for (const [key, attr] of Object.entries(source.attributes)) geometry.setAttribute(key, attr)
    geometry.setIndex(part)
    // Only duplicate attributes for the selected triangles, never the textures.
    const chunk = geometry.toNonIndexed().applyMatrix4(marker.matrix)
    chunk.computeBoundingBox()
    const offset = chunk.boundingBox!.getCenter(new Vector3())
    chunk.translate(-offset.x, -offset.y, -offset.z)
    const mesh = new Mesh(chunk, material)
    mesh.castShadow = true
    mesh.receiveShadow = true
    return { mesh, offset, velocity: new Vector3() }
  })
}

class Fracture {
  private readonly marker: Mesh<BufferGeometry, MeshStandardMaterial>
  private readonly layers: number
  private readonly visual: Group
  private readonly item: Breakable
  private readonly shards: ReturnType<typeof split>
  private readonly origin = new Vector3()
  private readonly rotation = new Quaternion()
  private floor = 0
  private broken = false

  constructor(item: Breakable, visual: Group, scene: Scene) {
    this.item = item
    this.visual = visual
    this.marker = visual.children[0] as Mesh<BufferGeometry, MeshStandardMaterial>
    this.layers = this.marker.layers.mask
    this.shards = split(this.marker)
    for (const { mesh } of this.shards) scene.add(mesh)
  }

  reset() {
    this.marker.layers.mask = this.layers
    for (const { mesh } of this.shards) mesh.visible = false
    this.broken = false
  }

  render(world: RAPIER.World, tick: number) {
    const item = this.item
    const age = (tick - item.lastHit) / 60
    this.marker.layers.mask = 0
    if (item.stage === 'broken' && !this.broken) {
      this.broken = true
      const body = item.prop.body
      this.origin.copy(body.translation())
      this.rotation.copy(body.rotation())
      const ground = world.castRay(new RAPIER.Ray(this.origin, down), 5, false,
        RAPIER.QueryFilterFlags.ONLY_FIXED, PLAYER_GROUPS)
      this.floor = this.origin.y - (ground?.timeOfImpact ?? 5)
      for (const [i, shard] of this.shards.entries()) {
        shard.velocity.copy(shard.offset).applyQuaternion(this.rotation).setY(0).normalize()
          .multiplyScalar(1.3 + i * .17).addScaledVector(item.direction, .75).setY(1.55 + (i % 3) * .56)
      }
    }
    if (!this.broken) {
      this.origin.copy(this.visual.position)
      this.rotation.copy(this.visual.quaternion)
    }
    for (const [i, { mesh, velocity, offset }] of this.shards.entries()) {
      mesh.visible = !this.broken || age < .93
      if (!mesh.visible) continue
      mesh.position.copy(offset).multiplyScalar(1.055).applyQuaternion(this.rotation).add(this.origin)
      mesh.quaternion.copy(this.rotation)
      mesh.scale.setScalar(1)
      const spin = i % 2 ? -1 : 1
      if (!this.broken) {
        mesh.rotateZ(spin * (.036 + .07 * Math.exp(-age * 15)))
        continue
      }
      // Cosmetic chunks never obstruct a dodge or register a second hit.
      const height = Math.max(0, mesh.position.y - this.floor)
      const landing = (velocity.y + Math.sqrt(velocity.y ** 2 + 23 * height)) / 11.5
      const slide = Math.max(0, age - landing)
      const time = Math.min(age, landing) + .18 * (1 - Math.exp(-slide * 6))
      mesh.position.x += time * velocity.x
      mesh.position.z += time * velocity.z
      mesh.position.y = this.floor + Math.max(0, height + velocity.y * age - 5.75 * age * age)
        + Math.max(0, .94 * slide - 5 * slide * slide)
      mesh.rotateX(spin * time * 6)
      mesh.rotateZ((i < 2 ? 1 : -1) * time * 3.8)
      mesh.scale.setScalar(1 - MathUtils.smootherstep(age, .51, .93))
    }
  }
}

export class FurnitureDebris {
  private readonly pieces = new Map<Breakable, Fracture>()
  private readonly scene: Scene
  constructor(scene: Scene) { this.scene = scene }

  render(duel: Duel) {
    for (const item of duel.breakables.items) {
      if (item.stage === 'intact') continue
      let fracture = this.pieces.get(item)
      if (!fracture) {
        fracture = new Fracture(item, duel.arena.visuals.get(item.prop)!, this.scene)
        this.pieces.set(item, fracture)
      }
      fracture.render(duel.arena.world, duel.tick)
    }
  }

  reset() {
    for (const fracture of this.pieces.values()) fracture.reset()
  }
}
