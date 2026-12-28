import assert from 'node:assert/strict'
import { test } from 'node:test'
import RAPIER from '@dimforge/rapier3d-compat'
import { Vector3 } from 'three'
import { ArenaWind } from '../src/physics/ArenaWind.ts'
import { DEFAULT_WIND, WIND, Windstorm, windConfig, windVelocityDelta } from '../src/physics/Windstorm.ts'
import { resolveWindSupport, supportedPropCapacity } from '../src/physics/WindSupport.ts'
import { createWorld, STEP_SECONDS, PROP_GROUPS, WORLD_GROUPS } from '../src/physics/playgroundPhysics.ts'
import { PlayerController } from '../src/characters/PlayerController.ts'

await RAPIER.init()

const dt = STEP_SECONDS
const idle = { forward: 0, right: 0, sprint: false, jump: false }
const empty = { phase: 'free', target: null }
const V = (x, y, z) => new Vector3(x, y, z)
const horizontal = V(1, 0, 0)
const canPush = { ...DEFAULT_WIND, interval: [3.1, 3.1], duration: [5, 5], direction: horizontal }

test('configurable random cycle retains its warning, smooth ramps, and 3D directions', () => {
  let seed = 80333
  const random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32)
  const storm = new Windstorm({ ...DEFAULT_WIND, interval: [15, 25] }, random)
  let lastStart = 0, lastWarning = 0, lastStrength = 0, peak = 0, events = 0
  const directions = new Set(), intervals = new Set(), durations = new Set()
  for (let frame = 1; events < 240; frame++) {
    const previous = storm.phase
    storm.step()
    assert(storm.intensity >= 0 && storm.intensity <= 1)
    assert(Math.abs(storm.intensity - lastStrength) < 0.031)
    lastStrength = storm.intensity
    if (previous !== 'warning' && storm.phase === 'warning') lastWarning = frame
    if (previous !== 'gust' && storm.phase === 'gust') {
      const interval = (frame - lastStart) * dt
      intervals.add(interval.toFixed(1))
      assert(interval >= 15 - dt && interval <= 25 + dt)
      assert(Math.abs((frame - lastWarning) * dt - 3) <= dt + 1e-7)
      const { x, y, z } = storm.direction
      directions.add(Math.abs(y) > .99 ? (y > 0 ? 'up' : 'down') : Math.abs(y) > 0.1 ? 'diagonal3d'
        : Math.abs(x) > .1 && Math.abs(z) > .1 ? 'diagonal' : x > .9 ? 'right' : x < -.9 ? 'left' : 'side')
      assert(Math.abs(storm.direction.length() - 1) < 1e-10)
      lastStart = frame
      peak = 0
    }
    peak = Math.max(peak, storm.intensity)
    if (previous === 'gust' && storm.phase !== 'gust') {
      const duration = (frame - lastStart) * dt
      durations.add(duration.toFixed(1))
      assert(duration >= 5 - dt && duration <= 8 + dt && peak === 1)
      events++
    }
  }
  assert(intervals.size > 30 && durations.size > 20)
  for (const direction of ['left', 'right', 'diagonal', 'diagonal3d', 'up', 'down']) assert(directions.has(direction))
  storm.reset()
  assert.equal(storm.phase, 'calm')
  assert.equal(storm.intensity, 0)
  assert(storm.secondsLeft >= 12 && storm.secondsLeft <= 22)
  const config = windConfig(new URLSearchParams('windDir=1,2,3&windInterval=4&windDuration=6&windStrength=12'))
  assert.deepEqual(config.interval, [4, 4])
  assert.deepEqual(config.duration, [6, 6])
  assert(Math.abs(new Vector3().copy(config.direction).length() - 1) < 1e-10)
  assert.equal(config.strength, 1.35)
})

function physics(t) {
  const world = createWorld()
  t.after(() => world.free())
  const floor = world.createCollider(RAPIER.ColliderDesc.cuboid(100, .25, 100)
    .setTranslation(0, -.25, 0).setCollisionGroups(WORLD_GROUPS).setFriction(.85))
  const prop = (mass, z, y = .5) => {
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, y, z).setCcdEnabled(true))
    const collider = world.createCollider(RAPIER.ColliderDesc.cuboid(.5, .5, .5)
      .setCollisionGroups(PROP_GROUPS).setMass(mass).setFriction(.55), body)
    return { label: mass + ' kg', body, collider }
  }
  return { world, floor, prop }
}

test('real contact gates heavy support, lightweight props move, and released wrists restore the full force', t => {
  const { world, floor, prop } = physics(t)
  const light = prop(1, 8)
  const heavy = prop(38, -8)
  const airborne = prop(38, 12, 8)
  for (let i = 0; i < 48; i++) world.step()
  assert.equal(supportedPropCapacity(world, light.body, V(0, 0, 0), horizontal), 0)
  assert(supportedPropCapacity(world, heavy.body, V(0, 0, 0), horizontal) > 185)
  assert.equal(supportedPropCapacity(world, airborne.body, V(0, 0, 0), horizontal), 0)

  const storm = new Windstorm(canPush)
  const wind = new ArenaWind(storm, world, [light, heavy, airborne])
  const wall = { phase: 'attached', target: { surface: { collider: floor } } }
  const held = prop => ({ phase: 'attached', target: { prop } })
  const sample = (mask = 0, left = empty, right = empty, carried = null) =>
    wind.step(0, mask, left, right, carried).length()
  for (let i = 0; i < 255; i++) storm.step()
  assert.equal(storm.intensity, 1)
  const full = sample()
  assert(full > 20)
  assert.equal(sample(0, held(light)), full)
  assert.equal(sample(0, held(airborne)), full)
  const braced = sample(0, held(heavy))
  assert(braced < full && braced > full * .55)
  assert.equal(sample(0, held(heavy), empty, heavy), full)
  assert.equal(sample(0, wall), full)
  const one = sample(1, wall)
  const two = sample(3, wall, wall)
  assert(two < one && one < full && two > 0)
  assert.equal(sample(0, wall, wall), full)
  wind.reset()
  assert.equal(wind.support, 0)
  assert.equal(storm.phase, 'calm')
})

test('support chains share the anchor budget and lose support when the ground link is removed', t => {
  const { world } = physics(t)
  const parts = [1, 2, 3].map((id) => {
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(id, 1, 0).setGravityScale(0))
    world.createCollider(RAPIER.ColliderDesc.ball(.3).setMass(3), body)
    return { id, body }
  })
  const link = RAPIER.JointData.spherical(V(.5, 0, 0), V(-.5, 0, 0))
  const fixture = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, 1, 0))
  world.createImpulseJoint(link, fixture, parts[0].body, true)
  const joint = world.createImpulseJoint(link, parts[0].body, parts[1].body, true)
  world.createImpulseJoint(link, parts[1].body, parts[2].body, true)
  const nodes = parts.map(({ id }) => ({ id, load: 0, groundCapacity: 0 }))
  nodes[2].load = 400
  nodes[1].load = 300
  nodes.push({ id: 4, load: 0, groundCapacity: 520 })
  const path = [
    { from: 3, to: 2, capacity: 500 }, { from: 2, to: 1, capacity: 500 },
    { from: 1, to: 4, capacity: 520 },
  ]
  const result = resolveWindSupport(nodes, path)
  assert.equal(result.groundLoad.get(4), 500)
  assert.equal(result.relieved.get(2), 300)
  assert.equal(result.relieved.get(3), 200)
  assert.deepEqual(result.linkLoads, [200, 500, 500])
  const push = result => {
    for (const { id, body } of parts) {
      const pending = nodes[id - 1].load - result.relieved.get(id)
      const impulse = windVelocityDelta(new Vector3(), V(pending / body.mass(), 0, 0), body.linvel(), WIND.playerSpeed, 3)
      body.applyImpulse(impulse.multiplyScalar(body.mass()), true)
    }
    world.step()
  }
  for (let i = 0; i < 45; i++) push(result)
  assert(Math.abs(parts[2].body.translation().x - 3) < .1)
  world.removeImpulseJoint(joint, true)
  assert.equal(joint.isValid(), false)
  const broken = resolveWindSupport(nodes, [path[0], path[2]])
  assert.equal(broken.relieved.get(2), 0)
  assert.equal(broken.relieved.get(3), 0)
  for (let i = 0; i < 45; i++) push(broken)
  assert(parts[2].body.translation().x > 6)
  const cycle = resolveWindSupport(nodes, [path[0], { from: 2, to: 3, capacity: 500 }])
  assert.equal(cycle.relieved.get(3), 0)
})

test('Rapier capsule and props respond to bounded wind without changing camera-relative controls', t => {
  const { world, prop } = physics(t)
  const light = prop(1, 8), heavy = prop(38, -8)
  const player = new PlayerController(world, true, { x: 0, y: .01, z: 0, heading: 0 })
  const wind = new ArenaWind(new Windstorm(canPush), world, [light, heavy])
  let peak = 0
  for (let i = 0; i < 480; i++) {
    const force = wind.step(player.position.y, 0, empty, empty, null)
    player.move(idle, i * .4, undefined, null, null, 0, undefined, undefined, undefined, force)
    world.step()
    player.capturePosition()
    peak = Math.max(peak, player.resolvedVelocity.length())
    assert(Number.isFinite(player.position.y))
  }
  assert(player.position.x > 15 && Math.abs(player.position.z) < .025)
  assert(light.body.translation().x > 8 && Math.abs(heavy.body.translation().x) < .25)
  assert(peak < WIND.playerSpeed + .1)
  wind.reset()
  player.reset()
  assert.equal(player.position.x, 0)

  const impulse = windVelocityDelta(new Vector3(), V(30, 15, 0), V(8, 5, 0), 7, 3)
  assert.equal(impulse.lengthSq(), 0)
  assert(windVelocityDelta(new Vector3(), V(-30, -15, 0), V(8, 5, 0), 7, 3).length() < 0.6)
  t.diagnostic(JSON.stringify({ peak, lightX: light.body.translation().x, heavyX: heavy.body.translation().x }))
})

test('updraft lifts and releases the capsule, downdraft remains collidable against the floor', t => {
  for (const sign of [1, -1]) {
    const { world } = physics(t)
    const player = new PlayerController(world, true, { x: 0, y: .01, z: 0, heading: 0 })
    const config = { ...canPush, direction: V(0, sign, 0) }
    const wind = new ArenaWind(new Windstorm(config), world, [])
    let high = 0
    for (let i = 0; i < 570; i++) {
      player.move(idle, 0, undefined, null, null, 0, undefined, undefined, undefined,
        wind.step(player.position.y, 0, empty, empty, null))
      world.step()
      player.capturePosition()
      high = Math.max(high, player.position.y)
      assert(player.position.y > -.04)
    }
    assert(sign > 0 ? high > .55 && high < 2.1 : high < .1)
    assert(player.grounded && player.position.y < .05)
    t.diagnostic(JSON.stringify({ sign, high }))
  }
})

test('Bulalo starts a gust every 20 seconds with three seconds of warning', () => {
  const storm = new Windstorm(DEFAULT_WIND)
  const starts = [], warnings = []
  for (let frame = 1; frame <= 4801; frame++) {
    const previous = storm.phase
    storm.step()
    if (previous !== storm.phase && storm.phase === 'warning') warnings.push(frame * dt)
    if (previous !== storm.phase && storm.phase === 'gust') starts.push(frame * dt)
  }
  assert.deepEqual(starts.map(Math.round), [20, 40, 60, 80])
  assert(starts.every((time, i) => Math.abs(time - warnings[i] - 3) <= dt + 1e-6))
})
