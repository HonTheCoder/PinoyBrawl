import assert from 'node:assert/strict'
import { test } from 'node:test'
import RAPIER from '@dimforge/rapier3d-compat'
import { Vector3 } from 'three'
import { PlayerController } from '../src/characters/PlayerController.ts'
import { StickyHands } from '../src/interactions/StickyHands.ts'
import { createPhysics } from '../src/physics/playgroundPhysics.ts'

await RAPIER.init()

const vector = (x, y, z) => new Vector3(x, y, z)
const idle = { forward: 0, right: 0, sprint: false, jump: false }
const zero = vector(0, 0, 0)
const aim = (y, yaw = 0) => vector(Math.sin(yaw) * Math.sqrt(1 - y ** 2), y, Math.cos(yaw) * Math.sqrt(1 - y ** 2))

function scene(x = 0, z = 0) {
  const { world, surfaces, props } = createPhysics()
  const player = new PlayerController(world, true)
  const hands = new StickyHands(world, props, surfaces)
  let capsule
  world.forEachRigidBody((body) => { if (body.isKinematic()) capsule = body })
  assert(capsule)
  capsule.setTranslation(vector(x, 0.92, z), true)
  capsule.setNextKinematicTranslation(vector(x, 0.92, z))
  world.step()
  player.capturePosition()
  Object.assign(player.previousPosition, player.position)
  return {
    world, props, surfaces, player, capsule, hybrid: player.hybrid, hands,
    tick(held, elevation, movement = idle, yaw = 0) {
      const force = hands.step({ held, released: 0, active: true }, player, aim(elevation, yaw))
      player.move(movement, yaw, force, hands.leftAnchor, hands.rightAnchor, elevation, undefined, undefined,
        [hands.reachingPoint(1), hands.reachingPoint(2)])
      hands.rejectSurfaceGrips(player.hybrid.readRejectedGrips())
      world.step()
      player.capturePosition()
    },
  }
}

function sample({ player, hybrid, hands }) {
  const torso = hybrid.torso.body.rotation()
  const lean = vector(0, 1, 0).applyQuaternion(torso).x
  return {
    x: player.position.x, y: player.position.y, z: player.position.z, lean,
    mode: hybrid.mode, hands: hybrid.grips, wrist: hybrid.wristError(), joint: hybrid.articulationError(),
    tension: hybrid.tension, torso: hybrid.torso.body.translation(),
    anchorY: [hands.leftAnchor?.point.y, hands.rightAnchor?.point.y],
    pending: [hands.left.phase, hands.right.phase], distance: [hands.left.distance, hands.right.distance],
  }
}

const trace = (data) => { if (process.env.PINOY_HYBRID_TRACE) console.log(JSON.stringify(data)) }

test('active prototype hands off the capsule, holds one wrist, pulls and swings, then falls and recovers', () => {
  const game = scene(1.5, 6.91)
  const { world, player, hybrid, capsule, hands, tick } = game
  try {
    assert.equal(hybrid.parts.length, 11)
    assert(capsule.isEnabled())
    for (let i = 0; i < 16; i += 1) tick(1, 0.72)
    const first = sample(game)
    trace({ first })
    assert.equal(hybrid.mode, 'Hanging')
    assert.equal(capsule.isEnabled(), false)
    assert.equal(hybrid.gripCount, 1)
    const anchor = hands.leftAnchor
    for (let i = 0; i < 105; i += 1) {
      tick(1, -0.88)
      if (i % 15 === 0) trace({ pull: i, state: sample(game) })
    }
    const pulled = sample(game)
    trace({ pulled })
    assert.equal(hands.leftAnchor, anchor)
    assert(pulled.y > first.y + 0.18)
    for (let i = 0; i < 22; i += 1) tick(1, -0.88, { ...idle, right: 1 })
    const swung = sample(game)
    trace({ swung })
    assert(Math.abs(swung.x - pulled.x) > 0.05)
    assert(Math.abs(swung.lean - first.lean) > 0.12)
    assert(swung.joint < 0.08 && swung.wrist < 0.08)
    for (let i = 0; i < 25; i += 1) tick(1, -0.88, idle, 2 * Math.PI * i / 24)
    assert.equal(hands.leftAnchor, anchor)
    assert.equal(hybrid.gripCount, 1)
    tick(0, 0)
    assert.equal(hybrid.mode, 'Falling')
    for (let i = 0; i < 200 && hybrid.mode; i += 1) tick(0, 0)
    trace(sample(game))
    assert.equal(hybrid.mode, null)
    assert(capsule.isEnabled())
    const before = player.position.x
    for (let i = 0; i < 22; i += 1) tick(0, 0, { ...idle, right: -1 })
    assert(player.position.x > before + 0.5)
  } finally {
    world.free()
  }
})

test('jointed wall hang transfers onto higher wrist anchors and climbs toward the deck', () => {
  const game = scene(13, 5.85)
  const { world, player, hybrid, hands, tick } = game
  try {
    const maxima = { joint: 0, wrist: 0, penetration: 0, speed: 0 }
    const wall = game.surfaces.find((item) => item.label === 'Climbing block').collider
    const advance = (count, held, pitch, movement = idle) => {
      for (let i = 0; i < count; i += 1) {
        tick(held, pitch, movement)
        if (hybrid.mode) {
          maxima.joint = Math.max(maxima.joint, hybrid.articulationError())
          maxima.wrist = Math.max(maxima.wrist, hybrid.wristError())
          maxima.speed = Math.max(maxima.speed, hybrid.velocity.length())
          for (const { body } of hybrid.parts) {
            const contact = body.collider(0).contactCollider(wall, 0)
            maxima.penetration = Math.max(maxima.penetration, -(contact?.distance ?? 0))
          }
        }
      }
    }
    advance(16, 1, 0.61)
    assert.equal(hybrid.gripCount, 1)
    advance(126, 1, -0.88)
    const heights = [player.position.y]
    trace({ cycle: 0, state: sample(game) })
    for (const [index, keep] of [1, 2, 1, 2, 1, 2].entries()) {
      const supporting = keep === 1 ? hands.leftAnchor : hands.rightAnchor
      assert(supporting)
      advance(1, keep, 0.61)
      advance(14, 3, 0.61)
      trace({ reaching: index + 1, state: sample(game) })
      advance(140, 3, -0.88)
      trace({ cycle: index + 1, state: sample(game) })
      assert.equal(hybrid.gripCount, 2)
      assert.equal(keep === 1 ? hands.leftAnchor : hands.rightAnchor, supporting)
      heights.push(player.position.y)
      if (Math.min(hands.leftAnchor.point.y, hands.rightAnchor.point.y) > 3.0 && player.position.y > 1.65) break
    }
    trace({ heights })
    assert(heights.at(-1) - heights[0] > 0.85)
    advance(340, 3, -0.88, { ...idle, forward: 1 })
    trace({ deck: sample(game), maxima })
    assert.equal(player.support, 'On ledge')
    assert(Math.abs(player.position.y - 3.4) < 0.055)
    assert(maxima.joint < 0.10 && maxima.wrist < 0.10)
    assert(maxima.penetration < 0.05 && maxima.speed < 5.5)
  } finally {
    world.free()
  }
})

test('fast actual prop contact can trigger the prototype knockdown', () => {
  const game = scene()
  const { world, player, props, hybrid, tick } = game
  try {
    const crate = props.find((item) => item.label === 'Light crate')
    crate.body.setTranslation(vector(0, 0.50, 2.15), true)
    crate.body.setLinvel(vector(0, 0, -7.5), true)
    let impact = null
    for (let i = 0; i < 45 && !impact; i += 1) {
      player.sampleImpacts(props)
      tick(0, 0)
      impact = player.propImpact()
    }
    assert(impact && impact.z < -2)
    assert(player.knockDown(impact))
    assert.equal(hybrid.mode, 'Knockdown')
    assert(hybrid.pelvis.body.linvel().z < -2)
  } finally {
    world.free()
  }
})

test('a wrist that cannot settle clears its pending grip while the other wrist remains attached', () => {
  const game = scene(13, 5.85)
  const { world, player, hybrid, hands, tick } = game
  try {
    for (let i = 0; i < 16; i += 1) tick(1, 0.61)
    const left = hands.leftAnchor
    assert(left && hybrid.grips[0])
    const unavailable = { ...left, point: left.point.clone().add(vector(0, 4, 0)) }
    let rejected = 0
    for (let i = 0; i < 100 && !rejected; i += 1) {
      hybrid.step(idle, 0, player.heading, -0.88, [left, unavailable], [null, null])
      world.step()
      player.capturePosition()
      rejected = hybrid.readRejectedGrips()
    }
    assert.equal(rejected, 2)
    assert.deepEqual(hybrid.grips, [true, false])
    assert.equal(hands.leftAnchor, left)
  } finally {
    world.free()
  }
})

test('knockdown carries momentum into eleven bodies and safely returns to walking across repeated trials', () => {
  const game = scene()
  const { world, player, hybrid, capsule, tick } = game
  try {
    let maxError = 0
    for (let round = 0; round < 3; round += 1) {
      for (let i = 0; i < 20; i += 1) tick(0, 0, { ...idle, forward: 1 })
      const entry = player.position.z
      assert(player.speed > 3)
      assert(player.knockDown(vector(0.8, 0.30, -1.5)))
      assert.equal(hybrid.mode, 'Knockdown')
      assert(!capsule.isEnabled())
      let modes = new Set()
      for (let i = 0; i < 220 && hybrid.mode; i += 1) {
        modes.add(hybrid.mode)
        tick(0, 0)
        if (hybrid.mode) maxError = Math.max(maxError, hybrid.articulationError())
      }
      trace({ round, modes: [...modes], maxError, state: sample(game) })
      assert.equal(hybrid.mode, null)
      assert(modes.has('Recovering'))
      assert(capsule.isEnabled() && player.grounded)
      assert(Math.abs(player.position.z - entry) > 0.10)
      assert(maxError < 0.09)
    }
  } finally {
    world.free()
  }
})
