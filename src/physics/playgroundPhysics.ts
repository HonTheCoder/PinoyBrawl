import RAPIER from '@dimforge/rapier3d-compat'

export const STEP_SECONDS = 1 / 60
export const GRAVITY = -9.81

const WORLD = 0b001
const PLAYER = 0b010
const PROP = 0b100
const groups = (membership: number, filter: number) => (membership << 16) | filter

export const PLAYER_GROUPS = groups(PLAYER, WORLD | PROP)
const WORLD_GROUPS = groups(WORLD, PLAYER | PROP)
const PROP_GROUPS = groups(PROP, WORLD | PLAYER | PROP)
export const CAMERA_GROUPS = groups(PLAYER, WORLD | PROP)
export const CAMERA_RADIUS = 0.18

type Box = {
  position: readonly [x: number, y: number, z: number]
  size: readonly [width: number, height: number, depth: number]
  color: number
}

export const FLOOR_SIZE = 40
export const FIXED_BOXES: readonly Box[] = [
  { position: [0, 1.5, 8], size: [5, 3, 0.65], color: 0x506c78 },
  { position: [0, 1.5, 20], size: [40, 3, 0.5], color: 0x506c78 },
  { position: [0, 1.5, -20], size: [40, 3, 0.5], color: 0x506c78 },
  { position: [20, 1.5, 0], size: [0.5, 3, 40], color: 0x506c78 },
  { position: [-20, 1.5, 0], size: [0.5, 3, 40], color: 0x506c78 },
]

export const PROP_BOXES: readonly Box[] = [
  { position: [0, 0.5, 3.25], size: [1, 1, 1], color: 0xe9a344 },
  { position: [2.5, 0.42, 4.25], size: [0.84, 0.84, 0.84], color: 0xe9a344 },
  { position: [2.5, 1.26, 4.25], size: [0.84, 0.84, 0.84], color: 0xe9a344 },
  { position: [-3, 0.45, 5.25], size: [1.35, 0.9, 0.9], color: 0xd0744b },
  { position: [-4.4, 0.32, 3.75], size: [0.64, 0.64, 0.64], color: 0xe9a344 },
]

function boxCollider([width, height, depth]: Box['size']) {
  return RAPIER.ColliderDesc.cuboid(width / 2, height / 2, depth / 2)
}

export function createPhysics() {
  const world = new RAPIER.World({ x: 0, y: GRAVITY, z: 0 })
  world.timestep = STEP_SECONDS
  world.createCollider(
    boxCollider([FLOOR_SIZE, 0.5, FLOOR_SIZE]).setTranslation(0, -0.25, 0)
      .setCollisionGroups(WORLD_GROUPS).setFriction(0.85),
  )
  for (const { position, size } of FIXED_BOXES) {
    world.createCollider(
      boxCollider(size).setTranslation(...position).setCollisionGroups(WORLD_GROUPS),
    )
  }
  const props = PROP_BOXES.map(({ position, size }) => {
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(...position).setCcdEnabled(true),
    )
    world.createCollider(
      boxCollider(size).setCollisionGroups(PROP_GROUPS).setDensity(25).setFriction(0.65),
      body,
    )
    return body
  })
  return { world, props }
}
