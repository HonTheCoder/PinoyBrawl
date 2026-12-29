import RAPIER from '@dimforge/rapier3d-compat'
import { Box3, Group, Mesh, Quaternion, Vector3 } from 'three'
import type { Object3D } from 'three'
import { BulaloMotion } from './BulaloMotion.ts'
import { createWorld, PLAYER_GROUPS, PROP_GROUPS, WORLD_GROUPS } from './playgroundPhysics.ts'
import type { GrabbableProp, GrabbableSurface } from './playgroundPhysics.ts'

export const FURNISHED = new URL('../../apps/client/public/assets/maps/bulalord_breakdown_furnished.glb', import.meta.url)

// Keep the original playable objects first for saved scenarios and diagnostics.
type PropSpec = { marker: string; label: string; kg: number; shape: 'chair' | 'table' | 'round' | 'box' }
export const PROPS: readonly PropSpec[] = [
  { marker: 'Table_05', label: 'Dining table', kg: 38, shape: 'table' },
  { marker: 'baso_01', label: 'Baso', kg: 0.25, shape: 'round' },
  { marker: 'Chair_01_A', label: 'Monobloc', kg: 4, shape: 'chair' },
  { marker: 'plastic_crate_05', label: 'Plastic crate', kg: 6, shape: 'box' },
  { marker: 'kaldero_01', label: 'Kaldero', kg: 18, shape: 'round' },
  { marker: 'blue_jug_01', label: 'Water jug', kg: 21, shape: 'round' },
]

// Art layers in this export, never collision or support. Keep the solid behind each decal.
const DECORATION = /^(Bakod_|Banderitas_|Counter_edge|Damp_|Kahoy_|Kanal_|Mga_|Painted_|Palitada_|Pisara_|Window_|Worn_|Turo_turo_|Salamin_\|_silaw|Poste_\|_|7_Evelyn_\||Yero_\|_Jollikod_tarpaulin|Kalye_Mabini_\|_utility)/

function structures(world: RAPIER.World, map: Group) {
  const surfaces: GrabbableSurface[] = []
  map.updateMatrixWorld(true)
  map.traverse(mesh => {
    if (!(mesh instanceof Mesh) || mesh.parent !== map || mesh.userData.kind || DECORATION.test(mesh.name)) return
    const geometry = mesh.geometry
    const positions = geometry.getAttribute('position')
    const vertices = new Float32Array(positions.count * 3)
    const point = new Vector3()
    let highest = -Infinity
    for (let i = 0; i < positions.count; ++i) {
      point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld).toArray(vertices, i * 3)
      highest = Math.max(highest, point.y)
    }
    const indices = geometry.index ? new Uint32Array(geometry.index.array)
      : Uint32Array.from({ length: positions.count }, (_, i) => i)
    // One immutable collision mesh per structural batch, preserving openings, rails and ramps.
    const collider = world.createCollider(RAPIER.ColliderDesc.trimesh(vertices, indices,
      RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES_TWO_SIDED).setCollisionGroups(WORLD_GROUPS).setFriction(0.72))
    mesh.receiveShadow = true
    surfaces.push({ collider, kind: 'Wall', label: mesh.name.split(/[+|]/)[0].replaceAll('_', ' ').trim(),
      maxFeetY: highest, climbable: true, probeFaces: true })
  })
  return surfaces
}

// Loose set pieces and weapons have their own bodies. Small articles in
// a rack, crate or table setting follow their support as a single load.
function propSpec(marker: Object3D): PropSpec | undefined {
  const { kind, displayName, support, weapon } = marker.userData
  const spec = PROPS.find(item => item.marker === marker.name)
  if (spec) return spec
  const label = displayName ?? kind.replaceAll('_', ' ')
  const item = (kg: number, shape: PropSpec['shape'] = 'box') => ({ marker: marker.name, label, kg, shape })
  if (weapon) return item(kind === 'dos_por_dos' ? 2.3 : kind.startsWith('walis') ? 0.75 : 0.35)
  if (kind === 'table' || kind === 'table_mantel') return item(38, 'table')
  if (kind === 'chair') return item(4, 'chair')
  if (kind.startsWith('stool_')) return item(2, 'round')
  if (kind === 'blue_jug' || kind === 'water_jug') return item(21, 'round')
  if (kind === 'plastic_crate') return item(6)
  if (kind === 'kaldero') return item(18, 'round')
  if (kind === 'serving_tray') return item(0.65)
  if (kind === 'water_pitcher') return item(1.5, 'round')
  if (kind === 'frying_pan' || kind === 'takure') return item(2, 'round')
  if (kind === 'rice_cooker') return item(4, 'round')
  if (kind.startsWith('kaha_')) return item(9)
  if (kind === 'plant') return item(8, 'round')
  if (support === 'floor' || support === 'terrace') return item(kind === 'stand_fan' ? 5 : 1)
  return undefined
}

export function createArenaProp(world: RAPIER.World, marker: Object3D) {
  const spec = propSpec(marker)
  if (!spec) return
  // Multi-material pickups (the belt and buckle) arrive as a group.
  const rotation = marker.getWorldQuaternion(new Quaternion())
  const origin = marker.getWorldPosition(new Vector3())
  marker.removeFromParent()
  marker.position.setScalar(0)
  marker.quaternion.identity()
  const bounds = new Box3().setFromObject(marker)
  const center = bounds.getCenter(new Vector3())
  const half = bounds.getSize(new Vector3()).multiplyScalar(0.5)
  const position = center.clone().applyQuaternion(rotation).add(origin)
  position.y += spec.shape === 'round' ? 0.017 : 0.006
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setRotation(rotation)
    .setTranslation(position.x, position.y, position.z).setCcdEnabled(true).setAngularDamping(0.45))
  const { x, y, z } = half.clampScalar(0.012, Infinity)
  const pieces: [RAPIER.ColliderDesc, number][] = []
  if (marker instanceof Mesh && marker.userData.kind.startsWith('walis')) {
    // The flared bristles are much wider than the handle. A box blocks
    // empty air around the shaft and prevents reaching a neighbouring prop.
    const points = marker.geometry.getAttribute('position')
    const vertices = new Float32Array(points.count * 3)
    const point = new Vector3()
    for (let i = 0; i < points.count; i++) {
      point.fromBufferAttribute(points, i).multiply(marker.scale).sub(center).toArray(vertices, i * 3)
    }
    const hull = RAPIER.ColliderDesc.convexHull(vertices)
    if (!hull) throw new Error('Invalid broom geometry ' + marker.name)
    pieces.push([hull, 1])
  } else if (spec.shape === 'round') {
    pieces.push([RAPIER.ColliderDesc.cylinder(y, Math.min(x, z)), 1])
  } else if (spec.shape === 'table') {
    pieces.push([RAPIER.ColliderDesc.cuboid(x, 0.045, z).setTranslation(0, y - 0.045, 0), 0.6])
    for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
      pieces.push([RAPIER.ColliderDesc.cuboid(0.045, y - 0.045, 0.045)
        .setTranslation(dx * (x - 0.09), -0.045, dz * (z - 0.09)), 0.1])
    }
  } else if (spec.shape === 'chair') {
    pieces.push([RAPIER.ColliderDesc.cuboid(x, y / 2, z).setTranslation(0, -y / 2, 0), 0.72])
    pieces.push([RAPIER.ColliderDesc.cuboid(x, y / 2, 0.055).setTranslation(0, y / 2, -z + 0.055), 0.28])
  } else pieces.push([RAPIER.ColliderDesc.cuboid(x, y, z), 1])

  // Rapier derives the combined centre of mass and inertia from the weighted pieces.
  const colliders = pieces.map(([desc, fraction]) => world.createCollider(desc.setCollisionGroups(PROP_GROUPS)
    .setMass(spec.kg * fraction).setFriction(0.55).setRestitution(0.015), body))
  const prop: GrabbableProp = {
    label: spec.label, body, collider: colliders[0], carryable: true, span: 2 * Math.max(x, y, z),
  }
  if (marker.userData.weapon && marker.userData.grip) {
    prop.grip = new Vector3().fromArray(marker.userData.grip).multiply(marker.scale).sub(center)
  }
  const visual = new Group()
  visual.position.copy(position)
  visual.quaternion.copy(rotation)
  // The export shares mesh materials. Highlighting one pickup must not
  // change every matching instance or the scenery.
  marker.traverse(mesh => {
    if (mesh instanceof Mesh) mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map(m => m.clone()) : mesh.material.clone()
  })
  marker.position.copy(center).negate()
  visual.add(marker)
  return { prop, visual }
}

function findSpawns(world: RAPIER.World, map: Group) {
  const starts = []
  for (const name of ['Spawn_01', 'Spawn_02', 'Spawn_03', 'Spawn_04']) {
    const marker = map.getObjectByName(name)
    if (!marker) continue
    const p = marker.getWorldPosition(new Vector3())
    const direction = marker.getWorldDirection(new Vector3())
    p.y += 0.25
    const hit = world.castRayAndGetNormal(new RAPIER.Ray(p, { x: 0, y: -1, z: 0 }), 0.5, true,
      RAPIER.QueryFilterFlags.ONLY_FIXED, PLAYER_GROUPS)
    if (!hit || hit.normal.y < 0.8) continue
    p.y += 0.05 - hit.timeOfImpact
    if (!world.intersectionWithShape({ x: p.x, y: p.y + 0.92, z: p.z }, new Quaternion(),
      new RAPIER.Capsule(0.58, 0.32), undefined, PLAYER_GROUPS)) {
      starts.push({ x: p.x, y: p.y, z: p.z, heading: Math.atan2(direction.x, direction.z) })
    }
  }
  if (!starts.length) throw new Error('No clear Bulalo spawn')
  return starts
}

export async function loadArena(load: (file: URL) => Promise<Group>) {
  const map = await load(FURNISHED)
  const world = createWorld()
  try {
    // Weapon placements in the furnished export are for asset review.
    // Remove the whole node (including multi-mesh items) before building
    // any colliders, pickup targets or round-reset snapshots.
    const weapons: Object3D[] = []
    map.traverse(node => {
      if (node.userData.weapon) weapons.push(node)
    })
    for (const weapon of weapons) weapon.removeFromParent()
    const surfaces = structures(world, map)
    const visuals = new Map<GrabbableProp, Group>()
    const placements = new Map<string, Object3D>()
    map.traverse(node => {
      if (node.userData.kind) placements.set(node.name, node)
    })
    const order = new Set([...PROPS.map(p => p.marker), ...placements.keys()])
    const movable = new Set<string>()
    for (const name of order) {
      const marker = placements.get(name)
      if (!marker) throw new Error('Missing furnished prop ' + name)
      const created = createArenaProp(world, marker)
      if (!created) continue
      const { prop, visual } = created
      visuals.set(prop, visual)
      movable.add(name)
    }
    for (const [name, node] of placements) {
      if (movable.has(name)) continue
      const support = placements.get(node.userData.support)
      if (support) support.attach(node)
    }
    const motion = new BulaloMotion(map, world)
    world.step()
    const spawns = findSpawns(world, map)
    return { world, surfaces, props: [...visuals.keys()], map, visuals, spawns, motion, weapons }
  } catch (error) {
    world.free()
    throw error
  }
}
