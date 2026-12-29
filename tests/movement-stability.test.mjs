import assert from 'node:assert/strict'
import { test } from 'node:test'
import RAPIER from '@dimforge/rapier3d-compat'
import { PlayerController } from '../src/characters/PlayerController.ts'
import { createPhysics, createWorld, WORLD_GROUPS } from '../src/physics/playgroundPhysics.ts'

await RAPIER.init()

const idle = { forward: 0, right: 0, jump: false, sprint: false }
const spawn = { x: 0, y: 0, z: 0, heading: 0 }

for (const [label, x, z, speed, hit] of [
  ['passing with an 8 cm gap', 0.8, 2.15, -7.5, false],
  ['moving away after release', 0, 0.73, 7.5, false],
  ['striking the player head-on', 0, 2.15, -7.5, true],
]) {
  test(`knockdown requires a closing contact | crate ${label}`, t => {
    const { world, props } = createPhysics()
    t.after(() => world.free())
    const player = new PlayerController(world, true, spawn)
    world.step()
    player.capturePosition()
    const crate = props.find(prop => prop.label === 'Light crate')
    crate.body.setTranslation({ x, y: 0.5, z }, true)
    crate.body.setLinvel({ x: 0, y: 0, z: speed }, true)
    let impact = null
    for (let tick = 0; tick < 28 && !impact; tick++) {
      player.sampleImpacts([crate])
      player.move(idle, 0)
      world.step()
      player.capturePosition()
      impact = player.propImpact()
    }
    assert.equal(Boolean(impact), hit)
    if (hit) assert(impact.z < -2)
  })
}

test('a sprint blocked by a wall can reverse immediately and slide along it', t => {
  const world = createWorld()
  t.after(() => world.free())
  world.createCollider(RAPIER.ColliderDesc.cuboid(10, 0.2, 10).setTranslation(0, -0.2, 0)
    .setCollisionGroups(WORLD_GROUPS))
  world.createCollider(RAPIER.ColliderDesc.cuboid(8, 2, 0.4).setTranslation(0, 2, 2.4)
    .setCollisionGroups(WORLD_GROUPS))
  const player = new PlayerController(world, true, spawn)
  world.step()
  const walk = (forward, right, frames) => {
    for (let tick = 0; tick < frames; tick++) {
      player.move({ ...idle, forward, right, sprint: true }, 0)
      world.step()
      player.capturePosition()
    }
  }
  walk(1, 0, 60)
  const atWall = player.position.z
  assert(Math.abs(atWall - 1.66) < 0.02)
  walk(-1, 0, 5)
  assert(player.position.z < atWall - 0.07, 'no stored sprint velocity pressing into the wall')
  walk(1, 1, 60)
  assert(Math.abs(player.position.z - atWall) < 0.02)
  assert(player.position.x < -2.5, 'sliding keeps tangential speed')
  assert(player.grounded)
})

test('stepping up a 40 cm curb does not turn the player back toward the approach', t => {
  const world = createWorld()
  t.after(() => world.free())
  world.createCollider(RAPIER.ColliderDesc.cuboid(30, 0.2, 30).setTranslation(0, -0.2, 0)
    .setCollisionGroups(WORLD_GROUPS))
  world.createCollider(RAPIER.ColliderDesc.cuboid(4, 0.2, 3).setTranslation(0, 0.2, 5)
    .setCollisionGroups(WORLD_GROUPS))
  const player = new PlayerController(world, true, spawn)
  world.step()
  for (let frame = 0; frame < 60; frame++) {
    player.move({ ...idle, forward: 1, sprint: true }, 0)
    world.step()
    player.capturePosition()
    assert(Math.abs(player.heading) < 0.05, `heading changed at frame ${frame}`)
  }
  assert(player.grounded && Math.abs(player.position.y - 0.4) < 0.02)
})
