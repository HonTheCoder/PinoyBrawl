import RAPIER from '@dimforge/rapier3d-compat'
import { Box3, Group, Mesh, Quaternion, Vector3 } from 'three'
import { createWorld, PLAYER_GROUPS, PROP_GROUPS, WORLD_GROUPS } from './playgroundPhysics.ts'
import type { GrabbableProp, GrabbableSurface } from './playgroundPhysics.ts'

// The marker owns placement. All six exports use metres and a floor origin.
export const BLOCKOUT = new URL('../../apps/client/public/assets/maps/bulalord_breakdown_blockout.glb', import.meta.url)
export const PROPS = [
  { marker: 'Table_05', label: 'Dining table', kg: 38, shape: 'table',
    file: new URL('../../apps/client/public/assets/props/dining_table_intact.glb', import.meta.url) },
  { marker: 'baso_01', label: 'Baso', kg: 0.25, shape: 'round',
    file: new URL('../../apps/client/public/assets/props/baso.glb', import.meta.url) },
  { marker: 'Chair_01_A', label: 'Monobloc', kg: 4, shape: 'chair',
    file: new URL('../../apps/client/public/assets/props/monobloc_chair_intact.glb', import.meta.url) },
  { marker: 'plastic_crate_05', label: 'Plastic crate', kg: 6, shape: 'box',
    file: new URL('../../apps/client/public/assets/props/plastic_crate.glb', import.meta.url) },
  { marker: 'kaldero_01', label: 'Kaldero', kg: 18, shape: 'round',
    file: new URL('../../apps/client/public/assets/props/kaldero.glb', import.meta.url) },
  { marker: 'blue_jug_01', label: 'Water jug', kg: 21, shape: 'round',
    file: new URL('../../apps/client/public/assets/props/blue_jug.glb', import.meta.url) },
] as const

// Art layers in this export, never collision or support. Keep the solid behind each decal.
const DECORATION = /^(Bakod_|Banderitas_|Counter_edge|Damp_|Kahoy_|Kanal_|Mga_|Painted_|Palitada_|Pisara_|Window_|Worn_|Turo_turo_|Salamin_\|_silaw|Poste_\|_|7_Evelyn_\||Yero_\|_Jollikod_tarpaulin|Kalye_Mabini_\|_utility)/

function structures(world: RAPIER.World, map: Group) {
  const surfaces: GrabbableSurface[] = []
  map.updateMatrixWorld(true)
  map.traverse(mesh => {
    if (!(mesh instanceof Mesh) || DECORATION.test(mesh.name)) return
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

function registerProp(world: RAPIER.World, map: Group, model: Group, spec: typeof PROPS[number]) {
  const marker = map.getObjectByName(spec.marker)
  if (!marker?.userData.kind) throw new Error('Missing prop marker ' + spec.marker)
  const bounds = new Box3().setFromObject(model, true)
  const center = bounds.getCenter(new Vector3())
  const half = bounds.getSize(new Vector3()).multiplyScalar(0.5)
  const rotation = marker.getWorldQuaternion(new Quaternion())
  const position = marker.localToWorld(center.clone())
  position.y += spec.shape === 'round' ? 0.017 : 0.006
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setRotation(rotation)
    .setTranslation(position.x, position.y, position.z).setCcdEnabled(true).setAngularDamping(0.45))
  const { x, y, z } = half
  const pieces: [RAPIER.ColliderDesc, number][] = []
  if (spec.shape === 'round') {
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
  const prop: GrabbableProp = { label: spec.label, body, collider: colliders[0], carryable: true }
  const visual = new Group()
  model.position.sub(center)
  visual.add(model)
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
  const [map, ...models] = await Promise.all([BLOCKOUT, ...PROPS.map(p => p.file)].map(load))
  const world = createWorld()
  try {
    const surfaces = structures(world, map)
    const visuals = new Map<GrabbableProp, Group>()
    for (const [i, spec] of PROPS.entries()) {
      const { prop, visual } = registerProp(world, map, models[i], spec)
      visuals.set(prop, visual)
    }
    world.step()
    const spawns = findSpawns(world, map)
    return { world, surfaces, props: [...visuals.keys()], map, visuals, spawns }
  } catch (error) {
    world.free()
    throw error
  }
}
