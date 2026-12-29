import RAPIER from '@dimforge/rapier3d-compat'

export const STEP_SECONDS = 1 / 60
export const GRAVITY = -9.81

const WORLD = 0b001
const PLAYER = 0b010
const PROP = 0b100
const groups = (membership: number, filter: number) => (membership << 16) | filter

export const PLAYER_GROUPS = groups(PLAYER, WORLD | PROP)
export const WORLD_GROUPS = groups(WORLD, PLAYER | PROP)
export const TRAFFIC_GROUPS = groups(WORLD, PROP)
export const PROP_GROUPS = groups(PROP, WORLD | PLAYER | PROP)
// Equipped weapons hit fighters through the active strike or throw sweep.
// The locomotion capsule must not push its own handle out of reach.
export const MELEE_GROUPS = groups(PROP, WORLD | PROP)
export const PROP_MOTION_QUERY_GROUPS = PROP_GROUPS
export const CAMERA_GROUPS = groups(PLAYER, WORLD | PROP)
export const GRAB_QUERY_GROUPS = groups(PLAYER, WORLD | PROP)
export const CAMERA_RADIUS = 0.18

type Box = {
  position: readonly [x: number, y: number, z: number]
  size: readonly [width: number, height: number, depth: number]
  color: number
  grip?: { label: string; kind: 'Wall' | 'Ledge' | 'Railing'; maxFeetY: number; climbable?: boolean; standTop?: number }
}

export type GrabbableSurface = NonNullable<Box['grip']> & {
  collider: RAPIER.Collider
  // A single structural mesh can contain several faces and different deck heights.
  probeFaces?: boolean
}

export const FLOOR_SIZE = 40
export const FIXED_BOXES: readonly Box[] = [
  { position: [0, 1.5, 8], size: [5, 3, 0.65], color: 0x506c78,
    grip: { label: 'Practice wall', kind: 'Wall', maxFeetY: 2.32, climbable: true } },
  { position: [0, 1.5, 20], size: [40, 3, 0.5], color: 0x506c78 },
  { position: [0, 1.5, -20], size: [40, 3, 0.5], color: 0x506c78 },
  { position: [20, 1.5, 0], size: [0.5, 3, 40], color: 0x506c78 },
  { position: [-20, 1.5, 0], size: [0.5, 3, 40], color: 0x506c78 },
  { position: [6, 2.15, 4.7], size: [2.5, 0.35, 0.55], color: 0x8b6650,
    grip: { label: 'Practice ledge', kind: 'Ledge', maxFeetY: 1.17 } },
  { position: [7.12, 0.99, 4.7], size: [0.22, 1.98, 0.45], color: 0x506c78 },
  { position: [4.88, 0.99, 4.7], size: [0.22, 1.98, 0.45], color: 0x506c78 },
  { position: [-7, 1.8, 5], size: [2.3, 0.18, 0.2], color: 0x8b6650,
    grip: { label: 'Practice railing', kind: 'Railing', maxFeetY: 0.88 } },
  { position: [-8.02, 0.855, 5], size: [0.16, 1.71, 0.18], color: 0x506c78 },
  { position: [-5.98, 0.855, 5], size: [0.16, 1.71, 0.18], color: 0x506c78 },
  { position: [9.5, 0.775, 8], size: [2.6, 1.55, 2.8], color: 0x587b75,
    grip: { label: 'Step-up platform', kind: 'Ledge', maxFeetY: 0.78, standTop: 1.55 } },
  { position: [13, 1.7, 8], size: [3, 3.4, 2.8], color: 0x506c78,
    grip: { label: 'Climbing block', kind: 'Wall', maxFeetY: 2.72, climbable: true, standTop: 3.4 } },
]

type PropBox = Box & { label: string; mass?: number; carryable?: boolean }

export const PROP_BOXES: readonly PropBox[] = [
  { label: 'Center crate', position: [0, 0.5, 3.25], size: [1, 1, 1], color: 0xe9a344 },
  { label: 'Lower stacked crate', position: [2.5, 0.42, 4.25], size: [0.84, 0.84, 0.84], color: 0xe9a344 },
  { label: 'Upper stacked crate', position: [2.5, 1.26, 4.25], size: [0.84, 0.84, 0.84], color: 0xe9a344 },
  { label: 'Wide crate', position: [-3, 0.45, 5.25], size: [1.35, 0.9, 0.9], color: 0xd0744b },
  { label: 'Small crate', position: [-4.4, 0.32, 3.75], size: [0.64, 0.64, 0.64], color: 0xe9a344 },
  { label: 'Light crate', position: [-2, 0.48, 1.8], size: [0.8, 0.96, 0.8], color: 0x669ada, mass: 8 },
  { label: 'Heavy block', position: [2, 0.55, 1.8], size: [1.1, 1.1, 1.1], color: 0x8c768d, mass: 58 },
  { label: 'Far-side crate', position: [0, 0.48, 8.85], size: [0.8, 0.96, 0.8], color: 0x669ada, mass: 16 },
]

export type GrabbableProp = {
  label: string
  body: RAPIER.RigidBody
  collider: RAPIER.Collider
  carryable?: boolean
  /** Longest dimension in metres, independent of how the player swings it. */
  span?: number
  /** Authored handle in rigid-body space, when the asset supplies one. */
  grip?: RAPIER.Vector
  weapon?: 'tsinelas' | 'walis' | 'plank' | 'tabo'
  equipped?: boolean
}

export function applyPropImpulse(prop: GrabbableProp, impulse: RAPIER.Vector, point?: RAPIER.Vector) {
  if (!Number.isFinite(impulse.x) || !Number.isFinite(impulse.y) || !Number.isFinite(impulse.z)) return false
  try {
    if (point) prop.body.applyImpulseAtPoint(impulse, point, true)
    else prop.body.applyImpulse(impulse, true)
    return true
  } catch {
    return false
  }
}

function boxCollider([width, height, depth]: Box['size']) {
  return RAPIER.ColliderDesc.cuboid(width / 2, height / 2, depth / 2)
}

export function createWorld() {
  const world = new RAPIER.World({ x: 0, y: GRAVITY, z: 0 })
  world.timestep = STEP_SECONDS
  return world
}

export function createPhysics() {
  const world = createWorld()
  world.createCollider(
    boxCollider([FLOOR_SIZE, 0.5, FLOOR_SIZE]).setTranslation(0, -0.25, 0)
      .setCollisionGroups(WORLD_GROUPS).setFriction(0.85),
  )
  const surfaces: GrabbableSurface[] = []
  for (const { position, size, grip } of FIXED_BOXES) {
    const collider = world.createCollider(
      boxCollider(size).setTranslation(...position).setCollisionGroups(WORLD_GROUPS),
    )
    surfaces.push(grip ? { ...grip, collider } : {
      label: 'Fixed structure', kind: 'Wall', climbable: true, collider,
      maxFeetY: position[1] + size[1] / 2 - 0.68,
    })
  }
  const props: GrabbableProp[] = PROP_BOXES.map(({ position, size, label, mass, carryable = true }) => {
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(...position).setCcdEnabled(true),
    )
    const desc = boxCollider(size).setCollisionGroups(PROP_GROUPS).setFriction(0.65)
    if (mass === undefined) desc.setDensity(25)
    else desc.setMass(mass).setFriction(mass >= 50 ? 0.22 : 0.35)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
    const collider = world.createCollider(desc, body)
    return { label, body, collider, carryable, span: Math.max(...size) }
  })
  return { world, props, surfaces }
}
