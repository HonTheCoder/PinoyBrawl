import R from '@dimforge/rapier3d-compat'
import { Vector3 } from 'three'
import { WORLD_GROUPS, PROP_GROUPS } from '../physics/playgroundPhysics.ts'

export type Block = {
  kind: 'floor' | 'wall' | 'box' | 'rail' | 'boundary'
  start: Vector3
  size: Vector3
  body: R.RigidBody
  previous: Vector3
}

export function course(world: R.World) {
  const blocks: Block[] = []
  function box(
    kind: Block['kind'],
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
    depth: number,
    mass = 0,
  ) {
    const desc = mass
      ? R.RigidBodyDesc.dynamic().setCcdEnabled(true).setAngularDamping(1)
      : R.RigidBodyDesc.fixed()
    const body = world.createRigidBody(desc.setTranslation(x, y, z))
    const collider = R.ColliderDesc.cuboid(width / 2, height / 2, depth / 2)
      .setCollisionGroups(mass ? PROP_GROUPS : WORLD_GROUPS)
      .setFriction(0.65)
    if (mass) collider.setMass(mass)
    world.createCollider(collider, body)
    const start = new Vector3(x, y, z)
    blocks.push({ kind, body, size: new Vector3(width, height, depth), start, previous: start.clone() })
  }
  box('floor', 0, -0.2, 0, 22, 0.4, 22)
  box('wall', 0, 1.9, 4.5, 6.4, 3.8, 1)
  box('rail', 5.6, 1.68, 4.2, 3.6, 0.22, 0.4)
  for (const x of [4, 7.2]) box('rail', x, 1.68, 7.25, 0.16, 0.18, 5.7)
  box('wall', -5.6, 0.68, 4.5, 3.6, 1.36, 1)
  for (const side of [-1, 1]) {
    box('boundary', 10.5 * side, 1, 0, 1, 2, 22)
    box('boundary', 0, 1, 10.5 * side, 20, 2, 1)
    box('box', side * 3.5, 0.46, 0.55, 0.92, 0.92, 0.92, side === 1 ? 8 : 24)
  }
  return blocks
}
