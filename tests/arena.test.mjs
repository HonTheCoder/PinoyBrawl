import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import R from '@dimforge/rapier3d-compat'
import { Box3, Group, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { REACH_MOTION } from '../src/animation/ArmReach.ts'
import { HUMANOID, HumanoidRig } from '../src/animation/HumanoidRig.ts'
import { PlaceholderRig } from '../src/animation/PlaceholderRig.ts'
import { BOOM, OrbitCamera } from '../src/camera/OrbitCamera.ts'
import { LEDGE_TUNING } from '../src/characters/LedgeStep.ts'
import { HYBRID_TUNING } from '../src/characters/HybridRagdoll.ts'
import { PlayerController } from '../src/characters/PlayerController.ts'
import { wallClimbIntent } from '../src/characters/SurfaceHang.ts'
import { PropCarry } from '../src/interactions/PropCarry.ts'
import { PropTargeting } from '../src/interactions/PropTargeting.ts'
import { StickyHands } from '../src/interactions/StickyHands.ts'
import { ArenaWind } from '../src/physics/ArenaWind.ts'
import { DEFAULT_WIND, Windstorm } from '../src/physics/Windstorm.ts'
import { createArenaProp, FURNISHED, loadArena, PROPS } from '../src/physics/BulaloArena.ts'
import { CAMERA_GROUPS, CAMERA_RADIUS, createPhysics, createWorld, STEP_SECONDS as dt, PLAYER_GROUPS, WORLD_GROUPS } from '../src/physics/playgroundPhysics.ts'
import { HybridRagdollView } from '../src/rendering/HybridRagdollView.ts'

await R.init()
// GLTFLoader decodes real geometry/skins/clips here. Chrome covers the image decoder and shaders.
globalThis.self = globalThis
globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} })
const parse = async file => {
  const bytes = await readFile(file)
  assert.equal(bytes.readUInt32LE(), 0x46546c67)
  assert.equal(bytes.readUInt32LE(4), 2)
  assert.equal(bytes.readUInt32LE(8), bytes.length)
  return new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
}
const cache = new Map()
async function model(url) {
  if (!cache.has(url.href)) cache.set(url.href, parse(url))
  return (await cache.get(url.href)).scene.clone(true)
}
const V = p => new Vector3().copy(p)
const at = node => node.getWorldPosition(new Vector3())
const idle = { forward: 0, right: 0, sprint: false, jump: false }
const look = (yaw, y) => new Vector3(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(Math.sqrt(1 - y * y)).setY(y)
const emptyF = { heldSeconds: null, releasedSeconds: null, cancelled: false }
const east = Math.PI / 2

async function game(t, start, hybrid = true, windConfig) {
  const arena = await loadArena(model)
  const { world, surfaces, props, spawns } = arena
  t.after(() => world.free())
  const player = new PlayerController(world, hybrid, start ?? spawns[0])
  const hands = new StickyHands(world, props, surfaces)
  const carry = new PropCarry(world, props)
  const body = player.hybrid
  const wind = windConfig ? new ArenaWind(new Windstorm(windConfig), world, props) : null
  world.step()
  let buttons = 0
  const max = { speed: 0, joint: 0, wrist: 0, force: 0, reaction: 0 }
  const tick = (held, pitch, yaw = start?.heading ?? east, input = idle, f = emptyF, pull = pitch) => {
    const aim = look(yaw, pitch)
    if (!body?.mode) carry.step(f, true, held | hands.occupiedHands, player, aim)
    const reaction = hands.step({ held, active: true, released: buttons & ~held }, player, aim,
      carry.reservedHands, carry.state.prop)
    buttons = held
    const facing = { active: !!held, pairedMass: hands.pairedLoadMass,
      bearing: hands.loadBearing(player), carrying: !!carry.reservedHands }
    const fixedHands = Number(!!hands.leftAnchor) | (Number(!!hands.rightAnchor) << 1)
    const gust = wind?.step(player.position.y, player.supportHands & fixedHands, hands.left, hands.right, carry.state.prop)
    player.move(input, yaw, reaction, hands.leftAnchor, hands.rightAnchor, pull, d => {
      hands.limitTravel(d)
      carry.limitTravel(player.position, d)
    }, facing, [hands.reachingPoint(1), hands.reachingPoint(2)], gust)
    if (body) hands.rejectSurfaceGrips(body.readRejectedGrips())
    world.step()
    player.capturePosition()
    if (body?.mode) {
      max.joint = Math.max(max.joint, body.articulationError())
      max.wrist = Math.max(max.wrist, body.wristError())
      max.speed = Math.max(max.speed, body.velocity.length())
    }
    max.force = Math.max(max.force, carry.state.appliedForce)
    max.reaction = Math.max(max.reaction, reaction.length())
  }
  const run = (n, ...args) => { for (let i = 0; i < n; ++i) tick(...args) }
  run(30, 0, 0)
  return { ...arena, player, hands, carry, body, max, run, tick, wind }
}

test('authored metre-scale skin, gait blend, no root drift and independent palm IK', async () => {
  const gltf = await parse(HUMANOID)
  const { scene, animations } = gltf
  assert.deepEqual(animations.map(c => c.name).sort(), ['Idle', 'Run', 'Walk'])
  const box = new Box3().setFromObject(scene, true)
  assert(Math.abs(box.min.y) < 0.002 && Math.abs(box.max.y - 1.8) < 0.002)
  const rig = new HumanoidRig(gltf)
  const bones = scene.getObjectByName('DraftBody').skeleton.bones
  assert.equal(bones.length, 20)
  assert.equal(rig.leftHand.parent.name, 'draft_leftHand')
  assert.equal(rig.rightHand.parent.name, 'draft_rightHand')
  rig.root.position.set(2, 0, 3)
  const left = new Vector3(2.32, 1.12, 3.38)
  const right = new Vector3(1.68, 1.16, 3.38)
  for (const [speed, clip] of [[0, 'Idle'], [0.7, 'Walk'], [3.8, 'Run'], [5.8, 'Run']]) {
    const samples = []
    for (let i = 0; i < 90; ++i) {
      rig.root.position.z += speed * dt
      left.z += speed * dt
      right.z += speed * dt
      rig.animate(dt, speed, true)
      rig.poseHands(dt, left, i < 45 ? null : right, undefined, 0, 3)
      samples.push(at(scene.getObjectByName('draft_leftShin')).z - rig.root.position.z)
      assert(bones.every(b => b.matrixWorld.elements.every(Number.isFinite)))
    }
    assert.equal(rig.animation, clip)
    if (speed) assert(Math.max(...samples) - Math.min(...samples) > 0.04)
    assert(at(rig.leftHand).distanceTo(left) < 0.005 && at(rig.rightHand).distanceTo(right) < 0.005)
    assert(at(scene.getObjectByName('draft_root')).distanceTo(rig.root.position) < 1e-6)
  }
  rig.dispose()
  assert.throws(() => new HumanoidRig({ scene: new Group(), animations }), /Invalid base/)
  const fallback = new PlaceholderRig()
  fallback.animate(dt, 0, true, false, 0, 0)
  fallback.poseHands(dt, new Vector3(0.4, 1, 0.5), null)
  assert(at(fallback.leftHand).z > at(fallback.rightHand).z)
})

test('furnished arena spawns, authored supports, road, floor, wall, sprint, jump, camera and respawn', async t => {
  const { player, world, props, run, tick, spawns, surfaces } = await game(t)
  assert.equal(spawns.length, 4)
  assert.equal(surfaces.length, 28)
  assert(player.grounded && Math.abs(player.position.y) < 0.01)
  assert.deepEqual(props.slice(0, PROPS.length).map(p => p.label), PROPS.map(p => p.label))
  for (const [i, prop] of props.entries()) {
    if (PROPS[i]) assert(Math.abs(prop.body.mass() - PROPS[i].kg) < 0.01)
    assert(prop.body.mass() > 0)
    assert(prop.body.principalInertia().x > 0)
    assert(Math.abs(prop.body.linvel().y) < 0.1)
  }
  assert(Math.abs(props[1].body.translation().y - 0.816) < 0.01)
  for (const z of [0, 6, 9]) {
    const floor = world.castRay(new R.Ray({ x: 0, y: 1, z }, { x: 0, y: -1, z: 0 }), 2, true, undefined, PLAYER_GROUPS)
    assert(Math.abs(floor.timeOfImpact - 1) < 0.012)
  }
  run(18, 0, 0, east, { ...idle, forward: 1 })
  assert(player.speed > 3.6)
  run(16, 0, 0, east, { ...idle, forward: 1, sprint: true })
  assert(player.speed > 5.6)
  tick(0, 0, east, { ...idle, jump: true })
  run(22, 0, 0)
  assert(player.position.y > 0.72)
  run(72, 0, 0)
  assert(player.grounded)
  const cam = new PerspectiveCamera()
  const orbit = new OrbitCamera()
  orbit.yaw = -east
  orbit.update(cam, world, new Vector3(4.65, 0, -7), dt)
  assert(cam.position.x > 4.65 && cam.position.x < 5.24)
  assert(orbit.aimDirection(new Vector3()).dot(cam.getWorldDirection(new Vector3())) > 0.999)
  player.position.y = -6
  assert(player.needsReset())
  player.reset()
  assert.equal(player.position.x, spawns[0].x)
  assert.equal(player.heading, spawns[0].heading)
})

test('independent free aim, fixed non-lip hang, camera orbit, physical skin and alternating ascent on Bahay', async t => {
  const { player, body, hands, max, run, tick } = await game(t, { x: 4.65, y: 0.001, z: -7, heading: east })
  const rig = new HumanoidRig(await parse(HUMANOID))
  const view = new HybridRagdollView(body)
  run(16, 1, 0.61)
  const anchor = hands.leftAnchor
  assert.equal(anchor.surface.label, 'Bahay')
  assert.equal(anchor.standTop, undefined)
  assert.deepEqual(body.grips, [true, false])
  const start = player.position.y
  run(126, 1, -0.88)
  const heights = [player.position.y]
  assert(heights[0] - start > 0.18)
  for (let i = 0; i < 20; i++) {
    rig.root.position.copy(player.position)
    rig.root.rotation.y = player.heading
    view.update(true, 1, player.heading, dt, null, 0, null)
    rig.animate(dt, player.speed, false)
    rig.poseHands(dt, anchor.point, null, view)
  }
  const socketError = at(rig.leftHand).distanceTo(anchor.point)
  assert(socketError < 0.06)
  assert(at(rig.root.getObjectByName('draft_pelvis')).distanceTo(body.pelvis.body.translation()) < 0.003)
  rig.dispose()
  for (const keep of [1, 2, 1]) {
    const locked = keep === 1 ? hands.leftAnchor : hands.rightAnchor
    tick(keep, 0.61)
    run(14, 3, 0.61)
    run(132, 3, -0.88)
    assert.equal(body.gripCount, 2)
    assert.equal(keep === 1 ? hands.leftAnchor : hands.rightAnchor, locked)
    heights.push(player.position.y)
  }
  assert(heights.at(-1) > heights[0] + 0.5)
  const fixed = [hands.leftAnchor.point.clone(), hands.rightAnchor.point.clone()]
  const orbit = new OrbitCamera()
  for (let i = 0; i < 90; i++) {
    orbit.look(35, 0)
    tick(3, -0.65, orbit.yaw)
    assert.deepEqual(body.grips, [true, true])
    assert(hands.leftAnchor.point.equals(fixed[0]) && hands.rightAnchor.point.equals(fixed[1]))
    assert(player.position.x < 5.4)
  }
  assert(max.joint < 0.11 && max.wrist < 0.07 && max.speed < 5.6)
  t.diagnostic(JSON.stringify({ heights, max, socketError }))
  hands.reset(3)
  player.reset()
  assert.equal(body.gripCount, 0)
  assert(body.parts.every(part => !part.body.isEnabled()))
  run(14, 3, 0.61)
  assert.equal(hands.occupiedHands, 0)
})

test('alternating after a free-look pause acquires real wrists and retains the loaded grip', async t => {
  const { player, body, hands, run } = await game(t, { x: 4.65, y: 0.001, z: -7, heading: east })
  const hold = (frames, mask, aim, pull = 0) => run(frames, mask, aim, east, idle, emptyF, pull)
  hold(12, 1, 0.61)
  hold(90, 1, -0.4, -1)
  hold(25, 1, -0.4)
  const start = player.position.y
  for (const keep of [1, 2, 1, 2, 1]) {
    const support = () => keep === 1 ? hands.leftAnchor : hands.rightAnchor
    const locked = support()
    assert(locked)
    hold(35, keep, -0.4)
    hold(12, 3, 0.61)
    hold(90, 3, -0.4, -1)
    hold(45, 3, -0.4)
    assert.equal(support(), locked)
    assert.deepEqual(body.grips, [true, true])
    assert(body.wristError() < 0.01)
  }
  assert(player.position.y > start + 0.9)
})

test('actual ramp retains a wrist, terrace lip transfers safely and wall occlusion includes its own mesh', async t => {
  const ramp = await game(t, { x: -5.6, y: 0.18, z: 3.2, heading: -east })
  ramp.run(16, 1, -0.949)
  assert(ramp.hands.leftAnchor.normal.y > 0.93 && ramp.hands.leftAnchor.normal.y < 0.96)
  ramp.run(36, 1, -0.94)
  assert(ramp.body.grips[0])
  const deck = await game(t, { x: -5.9, y: 0.001, z: 0, heading: -east })
  deck.run(10, 3, -0.876)
  assert(Math.abs(deck.hands.leftAnchor.standTop - 0.4) < 0.01)
  deck.run(200, 3, -0.65, -east, { ...idle, forward: 1 })
  assert.equal(deck.player.support, 'On ledge')
  assert(Math.abs(deck.player.position.y - 0.4) < 0.02 && deck.player.position.x < -6.7)
  const wall = deck.surfaces.find(s => s.label === 'Bahay')
  const targeting = new PropTargeting(deck.world)
  assert(!targeting.visible(new Vector3(4.8, 2, -7), new Vector3(5.7, 2, -7), wall))
})

test('a low free wrist can sweep up to the next hold without releasing the supporting hand', async t => {
  const { hands, body, run } = await game(t, { x: 4.65, y: 0.001, z: -7, heading: east })
  run(20, 1, 0.61)
  run(120, 1, -0.88)
  const left = hands.leftAnchor
  run(12, 3, 0.61)
  assert(!body.grips[1] && hands.rightAnchor.point.y > left.point.y + 0.2)
  run(125, 3, -0.88)
  assert.deepEqual(body.grips, [true, true])
  assert.equal(hands.leftAnchor, left)
  assert(body.wristError() < 0.02)
})

test('furnished placements appear once and the bike and foam advance only on world ticks', async t => {
  const { map, visuals, props, player, world, motion } = await game(t)
  const names = new Set()
  for (const root of [map, ...visuals.values()]) root.traverse(node => {
    if (!node.userData.kind) return
    assert(!names.has(node.name), node.name)
    names.add(node.name)
  })
  assert.equal(names.size, 232)
  assert(!props.some(prop => prop.grip))
  assert.equal(props.length, 55)
  assert(names.has('walis_tambo_01')) // The kitchen broom is a normal prop.
  assert(props.some(prop => visuals.get(prop).children[0].name === 'serving_tray_01'))
  const bike = map.getObjectByName('E_Bike')
  const wheel = bike.getObjectByName('Wheel_Front')
  const foam = map.getObjectByName('Kanal_Foam').geometry.attributes.position
  const water = map.getObjectByName('Kanal_Current').geometry.attributes.position
  const initial = [bike.position.x, foam.getX(0), water.getY(0)]
  const advance = n => {
    for (let i = 0; i < n; i++) {
      motion.step(player.position)
      world.step()
    }
    motion.render(1)
  }
  advance(30)
  assert(Math.abs(bike.position.x - initial[0] - 2) < 1e-5)
  assert(Math.abs(wheel.rotation.x * bike.userData.wheel_radius_m - 2) < 1e-5)
  assert(Math.abs(foam.getX(0) - initial[1] - 1.61) < 1e-4)
  assert.notEqual(water.getY(0), initial[2])
  const sample = [bike.position.x, foam.getX(0), water.getY(0)]
  motion.render(1)
  assert.deepEqual([bike.position.x, foam.getX(0), water.getY(0)], sample)
  const vehicle = world.castRay(new R.Ray({ x: bike.position.x, y: 3, z: bike.position.z },
    { x: 0, y: -1, z: 0 }), 2, true, undefined, PLAYER_GROUPS).collider.parent()
  assert(vehicle.isKinematic())
  assert(Math.abs(vehicle.translation().x - bike.position.x) < 1e-5)
  let wrapped = false
  for (let i = 0; i < 240; i++) {
    const x = bike.position.x
    advance(1)
    if (x > bike.position.x) wrapped = true
    assert(Math.abs(vehicle.linvel().x) < 4.01)
  }
  assert(wrapped)
  motion.reset()
  assert.deepEqual([bike.position.x, foam.getX(0), water.getY(0)], initial)
  assert.equal(wheel.rotation.x, 0)
})

test('canal flow, edge framing, and recovery distinguish the channel, a ledge grab and a fall', async t => {
  const { world, motion } = await game(t)
  const feet = new Vector3(0, -1.03, 10.2)
  const calm = new Vector3()
  assert(motion.waterForce(feet, 0, calm).x > 0)
  assert.equal(motion.waterForce(feet, 1, calm).length(), 0)
  assert.equal(motion.beyondRecovery(feet, 0), false)
  feet.z = 11.65
  assert.equal(motion.beyondRecovery(feet, 0), true)
  assert.equal(motion.beyondRecovery(feet, 2), false)
  feet.set(0, 0, 8.84)
  assert.equal(motion.waterForce(feet, 0, calm).length(), 0)
  const camera = new PerspectiveCamera(68, 16 / 9, .04, 90)
  const head = feet.clone().setY(1.45)
  const orbit = new OrbitCamera()
  for (let i = 0; i < 110; i++) {
    motion.step(feet)
    world.step()
    orbit.advanceLook(dt)
    orbit.follow(camera, world, feet, dt, head, null, null, false, motion.canalView(feet, 0))
    assert.equal(orbit.controlYaw, 0)
    assert(Math.abs(orbit.boomDistance - 4.6) < .001)
  }
  // At the default angle the street curb previously hid the water.
  const towardsWater = new Vector3(0, -.67, 10.88).sub(camera.position)
  const length = towardsWater.length()
  assert(!world.castRay(new R.Ray(camera.position, towardsWater.normalize()), length, true,
    R.QueryFilterFlags.ONLY_FIXED, CAMERA_GROUPS))
})

test('a knockdown across the kitchen counter can recover on the clear floor and walk away', async t => {
  const { player, body, run } = await game(t, { x: 4.63, y: .001, z: -5.96, heading: east })
  assert(player.knockDown({ x: 3.2, y: .72, z: 0 }))
  run(155, 0, 0)
  assert.equal(body.mode, null)
  assert(player.grounded && Math.abs(player.position.y) < .02)
  const before = V(player.position)
  run(30, 0, 0, east, { ...idle, forward: -1 })
  assert(before.distanceTo(player.position) > .3)
})

test('low wall grips plant the skinned shoes, high hangs leave them free and both release', async t => {
  for (const pitch of [0, .61]) {
    const { player, body, tick, hands } = await game(t, { x: 4.65, z: -7, y: .001, heading: east })
    const rig = new HumanoidRig(await parse(HUMANOID))
    const view = new HybridRagdollView(body)
    t.after(() => rig.dispose())
    let samples = 0
    for (let frame = 0; frame < 230; frame++) {
      tick(frame < 100 ? 3 : 0, pitch, east, idle, emptyF, 0)
      rig.root.position.copy(player.position)
      rig.root.rotation.y = player.heading
      const visible = view.update(!!body.mode, 1, player.heading, dt, player.recoveryPosition, body.recoveryBlend, null, true)
      rig.animate(dt, player.speed, player.grounded)
      rig.applyMotion(dt, player.resolvedAcceleration, player.speed, 0, player.landing, 0, body.mode === 'Hanging')
      rig.poseHands(dt, hands.leftAnchor?.point, hands.rightAnchor?.point, visible ? view : undefined,
        body.recoveryBlend, player.supportHands, body.postureActive)
      if (frame < 55 || frame >= 100 || (pitch && body.landed)) continue
      assert.equal(player.supportHands, 3)
      for (const side of ['left', 'right']) {
        const foot = rig.root.getObjectByName('draft_' + side + 'Foot')
        const sole = at(foot).y - .147
        if (!pitch) {
          assert(Math.abs(sole) < .015)
          assert(new Vector3(0, 1, 0).applyQuaternion(foot.getWorldQuaternion(new Quaternion())).y > .98)
        } else if (frame === 95) assert(sole > .1)
      }
      samples++
    }
    assert(samples > 20)
    assert(player.grounded && !body.mode)
  }
})

test('one and two hand manual crate, mass-limited reaction, no F theft, no flight or stuck grip', async t => {
  const { hands, run, tick, player, props, carry, max } = await game(t, { x: 6.59, z: 2.4, y: 0.001, heading: 0 })
  const crate = props.find(p => p.label === 'Plastic crate')
  run(15, 1, -0.84)
  assert.equal(hands.left.target.prop, crate)
  assert.equal(hands.occupiedHands, 1)
  tick(1, -0.84, 0, idle, { ...emptyF, releasedSeconds: 0.04 })
  assert.equal(carry.state.prop, null)
  run(16, 3, -0.84)
  assert.equal(hands.occupiedHands, 3)
  run(84, 3, 0.52)
  assert(crate.body.translation().y > 0.7)
  assert.equal(hands.pairedLoadMass, 6)
  run(18, 2, 0.42)
  assert.equal(hands.occupiedHands, 2)
  let fastest = 0
  for (let i = 0; i < 200; ++i) {
    tick(2, Math.sin(i * 0.16) * 0.96, i * 0.12)
    fastest = Math.max(fastest, V(crate.body.linvel()).length())
    assert(player.position.y < 0.1)
    assert.equal(hands.occupiedHands, 2)
  }
  assert(fastest < 9 && max.reaction <= 100.001)
  hands.step({ held: 0, released: 2, active: false }, player, look(0, 0))
  assert.equal(hands.occupiedHands, 0)
  t.diagnostic(JSON.stringify({ fastest, reaction: max.reaction }))
})

test('authored props keep local grips, resist single-hand lift by weight and lift together', async t => {
  const cases = [
    ['Dining table', -3.03, -2.53, -east, -0.5],
    ['Baso', -3.03, -2.15, -east, -0.34],
    ['Monobloc', -4.12, 1.57, Math.PI, -0.56],
    ['Plastic crate', 6.59, 2.4, 0, -0.84],
    ['Kaldero', -2.85, -4.85, Math.PI, -0.05],
    ['Water jug', 4.32, -4.5, Math.PI, -0.05],
  ]
  const results = []
  for (const [label, x, z, heading, aim] of cases) {
    const result = { label }
    for (const mask of [1, 3]) {
      const { player, hands, run, tick, props, max } = await game(t, { x, z, y: 0.001, heading })
      const { body } = props.find(p => p.label === label)
      const start = V(body.translation())
      run(16, mask, aim)
      const grips = mask === 1 ? [hands.left] : [hands.left, hands.right]
      const local = grips.map(hand => {
        assert.equal(hand.target?.prop?.label, label)
        return V(hand.target.localPoint)
      })
      run(24, mask, 0.55)
      if (mask === 3) result.early = body.translation().y - start.y
      run(81, mask, 0.55)
      const raised = V(body.translation())
      const rise = raised.y - start.y
      if (mask === 1) result.single = rise
      else result.pair = rise
      if (mask === 1 && body.mass() > 12) {
        assert(rise < 0.10, label)
        run(85, mask, 0.55, heading, { ...idle, forward: -1 })
        assert(Math.hypot(body.translation().x - raised.x, body.translation().z - raised.z) > 0.2, label)
      } else {
        assert(rise > 0.60, label)
        for (let i = 1; i <= 85; i++) {
          tick(mask, 0.55, heading + i * 0.018)
          assert(V(body.linvel()).length() < 7)
          assert.equal(hands.occupiedHands, mask)
          assert.equal(player.supportHands, 0)
        }
      }
      assert(max.reaction <= 100.001 && player.position.y < 0.1)
      for (const [i, hand] of grips.entries()) {
        assert.equal(hand.phase, 'attached')
        assert.equal(hand.target.prop.label, label)
        assert.deepEqual(V(hand.target.localPoint), local[i])
      }
      tick(0, 0)
      assert.equal(hands.occupiedHands, 0)
    }
    results.push(result)
  }
  assert(results[0].early < results[3].early)
  t.diagnostic(JSON.stringify(results))
})

test('weapon placements are absent from the arena, its physics and round resets', async t => {
  const { map, world, visuals, props, motion } = await game(t)
  const source = await model(FURNISHED)
  const weapons = source.children.filter(node => node.userData.weapon)
  assert.equal(weapons.length, 7)
  const check = () => {
    for (const node of weapons) {
      for (const root of [map, ...visuals.values()]) assert(!root.getObjectByName(node.name), node.name)
    }
    world.forEachRigidBody(body => {
      if (body.isDynamic() && body.isEnabled()) assert(props.some(prop => prop.body === body))
    })
  }
  check()
  motion.reset()
  world.step()
  check()
})

test('individual weapon fixtures retain their handle, lift and drop physics outside the spawn list', async t => {
  const rig = new HumanoidRig(await parse(HUMANOID))
  t.after(() => rig.dispose())
  for (const [id, x, z, yaw] of [
    ['hanger_01', 5.688, -4.193, 0], ['tsinelas_01', -5.698, 1.565, 0],
    ['walis_01', -3.498, -4.823, 3 * Math.PI / 4], ['walis_tingting_01', 6.452, 2.2, Math.PI / 4],
    ['dos_por_dos_01', -6.187, 1.574, Math.PI], ['sinturon_01', 3.208, 1.015, 0],
    ['tabo_01', 3.12, -4.819, 0],
  ]) {
    const { world, player } = await game(t, { x, y: .001, z, heading: yaw })
    const source = await model(FURNISHED)
    const { prop } = createArenaProp(world, source.getObjectByName(id))
    for (let i = 0; i < 32; ++i) world.step()
    const carry = new PropCarry(world, [prop], rig.arms)
    const tap = { ...emptyF, releasedSeconds: .08 }
    carry.step(tap, true, 0, player, look(yaw, -.95))
    assert(carry.state.prop === prop, id)
    assert(V(carry.leftTarget.localPoint).distanceTo(prop.grip) < .001)
    for (let i = 0; i < 100; i++) {
      carry.step(emptyF, true, 0, player, look(yaw, .28))
      world.step()
    }
    assert(prop.body.translation().y > .65 && carry.state.handStatus === 3, id)
    carry.step(tap, true, 0, player, look(yaw, .28))
    assert.equal(carry.reservedHands, 0)
  }
})

test('F can lift the compound table with a cup on top, swing and drop, charge cap and mass-dependent throws', async t => {
  async function launch(start, label, pitch, yaw, clearTable = false) {
    const { tick, run, carry, max, world, props, player } = await game(t, start)
    if (clearTable) world.removeRigidBody(props.find(prop => prop.label === 'Baso').body)
    const tap = { ...emptyF, releasedSeconds: 0.04 }
    tick(0, pitch, start.heading, idle, tap)
    const prop = carry.state.prop
    assert.equal(prop?.label, label)
    assert.equal(carry.reservedHands, 3)
    run(115, 0, 0.55)
    const first = V(prop.body.translation())
    assert(first.y > 1.12)
    run(115, 0, 0.28, yaw)
    assert(first.distanceTo(prop.body.translation()) > 0.6)
    assert.equal(carry.state.prop, prop)
    tick(0, 0.28, yaw, idle, { ...emptyF, heldSeconds: 3.1 })
    assert.equal(carry.state.charge, 1)
    const velocity = V(prop.body.linvel())
    const preview = new Vector3()
    const status = carry.previewThrow(preview, player, look(yaw, .28))
    assert.equal(status, label === 'Dining table' && !clearTable ? 'blocked' : 'clear')
    assert(Number.isFinite(preview.length()))
    assert(velocity.equals(prop.body.linvel()))
    tick(0, 0.28, yaw, idle, { ...emptyF, releasedSeconds: 3.2 })
    assert.equal(carry.reservedHands, 0)
    assert.equal(carry.previewThrow(preview, player, look(yaw, .28)), null)
    if (label === 'Dining table' && !clearTable) {
      assert.equal(carry.state.releaseReason, 'Dropped: throw path blocked')
      return 0
    }
    assert.equal(carry.state.releaseReason, 'Thrown with F')
    assert(max.force <= 1200.001)
    return V(prop.body.linvel()).length()
  }
  const table = { x: -3.03, y: 0.001, z: -2.41, heading: -east }
  await launch(table, 'Dining table', -0.45, 0.4)
  const heavy = await launch(table, 'Dining table', -0.45, 0.4, true)
  const light = await launch({ x: -4.12, y: 0.001, z: 1.57, heading: Math.PI }, 'Monobloc', -0.56, east)
  assert(light > heavy + 3 && light < 13.1)
  t.diagnostic(JSON.stringify({ heavy, light }))
  const { tick, run, carry } = await game(t, { x: -2.72, y: 0.001, z: -4.85, heading: Math.PI })
  const tap = { ...emptyF, releasedSeconds: 0.06 }
  tick(0, -0.05, Math.PI, idle, tap)
  const pot = carry.state.prop
  assert.equal(pot.label, 'Kaldero')
  run(115, 0, 0.58)
  assert(pot.body.translation().y > 1.38)
  tick(0, 0.58, Math.PI, idle, tap)
  assert.equal(carry.state.releaseReason, 'Dropped with F')
  assert(V(pot.body.linvel()).length() < 1)
})

test('clear-space free-hand aim responds independently to orbit with either or both buttons', async t => {
  const { tick, hands } = await game(t, { x: 0, y: 0.01, z: 0, heading: 0 })
  for (const mask of [1, 2, 3]) {
    const orbit = new OrbitCamera()
    tick(mask, 0.1, orbit.yaw)
    const side = mask === 2 ? hands.right : hands.left
    const before = V(side.reachPoint)
    orbit.look(-125, -260)
    tick(mask, orbit.aimDirection(new Vector3()).y, orbit.yaw)
    assert(side.reachPoint.y > before.y && side.reachPoint.x > before.x + 0.1)
    assert.equal(!!hands.left.reachPoint, Boolean(mask & 1))
    assert.equal(!!hands.right.reachPoint, Boolean(mask & 2))
    assert.equal(hands.occupiedHands, 0)
  }
})

test('inclined mid-face pulls both wrists up under load without a ledge or named wall', t => {
  const world = createWorld()
  t.after(() => world.free())
  world.createCollider(R.ColliderDesc.cuboid(10, 0.1, 10).setTranslation(0, -0.1, 0).setCollisionGroups(WORLD_GROUPS))
  const collider = world.createCollider(R.ColliderDesc.cuboid(3, 2, 0.1).setTranslation(0, 2, 1.03)
    .setRotation(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.26)).setCollisionGroups(WORLD_GROUPS))
  const player = new PlayerController(world, true)
  const hands = new StickyHands(world, [], [{ kind: 'Wall', label: '', climbable: true, probeFaces: true, maxFeetY: 4, collider }])
  world.step()
  let anchor
  for (let i = 0; i < 150; i++) {
    const pitch = i < 16 ? 0.55 : -0.88
    const force = hands.step({ held: 3, active: true, released: 0 }, player, look(0, pitch))
    player.move(idle, 0, force, hands.leftAnchor, hands.rightAnchor, pitch)
    world.step()
    player.capturePosition()
    if (i === 15) anchor = hands.leftAnchor
  }
  assert(anchor.normal.y > 0.25 && anchor.standTop === undefined)
  assert.deepEqual(player.hybrid.grips, [true, true])
  assert.equal(hands.leftAnchor, anchor)
  assert(player.position.y > 0.26 && player.hybrid.wristError() < 0.01)
  t.diagnostic('Incline elevation ' + player.position.y.toFixed(3) + ' m')
})

test('ordinary perimeter, railing, beyond-reach rejection and camera under an overhang', t => {
  const { world, surfaces } = createPhysics()
  t.after(() => world.free())
  const targeting = new PropTargeting(world)
  const fixed = new Map(surfaces.map(s => [s.collider.handle, s]))
  world.createCollider(R.ColliderDesc.cuboid(2, 0.05, 2).setTranslation(0, 1.65, 0).setCollisionGroups(WORLD_GROUPS))
  world.step()
  const find = (x, y, z) => targeting.surfaceAlong(new Vector3(x, y, z), new Vector3(x, y + 0.1, z), look(0, 0), fixed)
  assert.equal(find(-7, 1.8, 4).surface.kind, 'Railing')
  assert.equal(find(0, 1.5, 19).surface.label, 'Fixed structure')
  assert.equal(find(0, 1.5, 18), null)
  const orbit = new OrbitCamera()
  const camera = new PerspectiveCamera()
  orbit.look(0, 12000)
  orbit.update(camera, world, new Vector3(0, 0.45, 0), dt)
  assert(camera.position.y < 1.6 && camera.position.z < -1)
  assert.equal(Math.round(orbit.aimDegrees), -87)
})

test('fixed-length palm IK limits distant goals, smooths rapid aim and releases each arm independently', async t => {
  const gltf = await parse(HUMANOID)
  const rig = new HumanoidRig(gltf)
  t.after(() => rig.dispose())
  const bone = name => gltf.scene.getObjectByName('draft_' + name)
  const shoulder = bone('leftUpperArm')
  const elbow = bone('leftForearm')
  const wrist = bone('leftHand')
  const bind = [elbow, wrist, rig.leftHand, bone('rightForearm'), bone('rightHand'), rig.rightHand]
    .map(node => [node, node.position.clone()])
  const length = bind.slice(0, 3).reduce((sum, [, position]) => sum + position.length(), 0)
  assert(Math.abs(length - 0.58923) < 0.0001)
  const target = new Vector3()
  let last, lastElbow, lastDrive
  let maxTarget = 0
  let maxSpeed = 0, maxAccel = 0, maxStep = 0, maxElbow = 0, maxLengthError = 0
  const velocity = new Vector3()
  for (let frame = 0; frame < 660; frame++) {
    rig.animate(dt, 0, true)
    const angle = frame < 210 ? frame * 0.025 : Math.floor(frame / 14) * 2.9
    target.set(0.28 + 0.55 * Math.sin(angle), 1.08 + Math.sin(angle * 1.7), 0.48 * Math.cos(angle))
    if (frame >= 460) target.set(0.34, 1.26, 0.73) // old test required this impossible contact
    rig.poseHands(dt, target, frame < 420 ? new Vector3(-0.3, 1.1, 0.38) : null)
    const palm = at(rig.leftHand)
    const joint = at(elbow)
    assert(palm.distanceTo(at(shoulder)) <= length + 1e-6)
    assert(palm.x > 0 && joint.x > 0 && at(wrist).x > 0)
    if (last) {
      maxStep = Math.max(maxStep, palm.distanceTo(last))
      maxElbow = Math.max(maxElbow, joint.distanceTo(lastElbow))
    }
    last = palm
    lastElbow = joint
    for (const [node, p] of bind) {
      maxLengthError = Math.max(maxLengthError, node.position.distanceTo(p))
      assert.equal(node.scale.distanceTo(new Vector3(1, 1, 1)), 0)
    }
    const drive = rig.leftReach
    if (lastDrive) maxTarget = Math.max(maxTarget, drive.point.distanceTo(lastDrive))
    lastDrive = drive.point.clone()
    maxSpeed = Math.max(maxSpeed, drive.velocity.length())
    maxAccel = Math.max(maxAccel, velocity.distanceTo(drive.velocity) / dt)
    velocity.copy(drive.velocity)
  }
  // Include the 3 mm IK diagnostic tolerance for projection onto a joint limit.
  assert(maxTarget <= REACH_MOTION.speed * dt + 0.003)
  t.diagnostic(JSON.stringify({ maxTarget, maxLengthError, maxStep, maxElbow, maxSpeed, maxAccel }))
  assert(maxStep < 0.12 && maxElbow < 0.055)
  assert(maxLengthError < 1e-6 && maxSpeed <= 3.60001 && maxAccel <= 52.001)
  assert.equal(rig.leftReach.reason, 'Reach limit')
  assert(rig.leftReach.gap > 0.1 && !rig.rightReach.amount)
  for (let i = 0; i < 65; i++) {
    rig.animate(dt, 0, true)
    rig.poseHands(dt, null, null)
  }
  assert(!rig.leftReach.amount && !rig.leftArmLimited)
})

test('active support owns one or two wrists, passive knockdown restores the animated bind lengths', async t => {
  const { player, body, hands, tick } = await game(t, { x: 4.65, y: 0.001, z: -7, heading: east })
  const rig = new HumanoidRig(await parse(HUMANOID))
  t.after(() => rig.dispose())
  const view = new HybridRagdollView(body)
  const bones = rig.root.getObjectByName('DraftBody').skeleton.bones
  const offsets = bones.filter(b => b.name !== 'draft_pelvis').map(b => [b, b.position.clone()])
  const states = new Set([player.state])
  const pos = new Vector3()
  let maxError = 0
  let tilt = 0
  let headTilt = 0
  function advance(buttons, intent, count) {
    for (let i = 0; i < count; ++i) {
      tick(buttons, intent)
      states.add(player.state)
      rig.root.position.copy(player.position)
      rig.root.rotation.y = player.heading
      view.update(!!body.mode, 0.5, player.heading, dt, player.recoveryPosition, body.recoveryBlend, null)
      rig.animate(dt, player.speed, player.grounded)
      rig.poseHands(dt, hands.leftAnchor?.point, hands.rightAnchor?.point, body.mode ? view : undefined,
        body.recoveryBlend, player.supportHands)
      for (const [bone, bind] of offsets) assert(bone.position.distanceTo(bind) < 1e-6)
      if (body.mode) maxError = Math.max(maxError, body.articulationError())
      if (player.supportHands) {
        assert(body.mode === 'Hanging' && !player.sprinting)
        const up = pos.set(0, 1, 0).applyQuaternion(body.head.body.rotation()).y
        headTilt = Math.max(headTilt, Math.acos(Math.min(1, up)) * 180 / Math.PI)
        for (const part of [body.torso, body.pelvis]) {
          const y = pos.set(0, 1, 0).applyQuaternion(part.body.rotation()).y
          tilt = Math.max(tilt, Math.acos(Math.min(1, y)) * 180 / Math.PI)
        }
      }
    }
  }
  advance(1, 0.61, 9)
  advance(1, 0, 70)
  const lock = hands.leftAnchor
  assert.equal(player.state, 'ANCHORED_HANG')
  advance(1, -1, 85)
  assert.equal(player.state, 'ACTIVE_CLIMB')
  advance(3, 0.61, 14)
  advance(3, -0.88, 123)
  assert.equal(player.supportHands, 3)
  assert.equal(hands.leftAnchor, lock)
  assert(tilt > 1 && tilt < 50)
  assert(headTilt < 55)
  advance(2, 0, 10)
  assert.equal(player.supportHands, 2)
  advance(0, 0, 220)
  assert(states.has('AIRBORNE_ACTIVE'))
  assert(states.has('STUMBLE') && states.has('RECOVERY'))
  assert.equal(player.state, 'GROUNDED_ACTIVE')
  assert(player.knockDown({ x: -1.5, y: 0.4, z: 0 }))
  assert.equal(player.state, 'FULL_RAGDOLL')
  assert(!body.postureActive)
  assert(!player.acceptsGrips)
  advance(0, 0, 260)
  assert.equal(player.state, 'GROUNDED_ACTIVE')
  assert.equal(rig.animation, 'Idle')
  assert(player.acceptsGrips && maxError < 0.09)
  t.diagnostic(JSON.stringify({ states: [...states], tilt, headTilt, maxError }))
})

test('airborne state and delayed ledge entry require verified ground and upward intent', async t => {
  const { player, hands, run, tick } = await game(t, { x: -5.9, y: 0.001, z: 0, heading: -east })
  tick(0, 0, -east, { ...idle, jump: true })
  assert.equal(player.state, 'AIRBORNE_ACTIVE')
  run(75, 0, 0)
  assert.equal(player.state, 'GROUNDED_ACTIVE')
  run(10, 3, -0.876)
  const support = hands.leftAnchor
  const forward = { ...idle, forward: 1 }
  run(70, 3, 0, -east, forward)
  assert.equal(player.supportHands, 3)
  assert.equal(player.state, 'ANCHORED_HANG')
  assert.equal(player.hang.ledgePhase, null)
  assert.equal(player.hang.pullAssistance, 0)
  assert.equal(hands.leftAnchor, support)
  run(90, 3, -1, -east, forward)
  run(110, 3, 0, -east, forward)
  assert.equal(player.hang.ledgePhase, 'Standing')
  assert(Math.abs(player.position.y - 0.4) < 0.01)
})

// Fixed 60 Hz replay with the real mesh and the production controller/view handoff.
test('Bahay load transfer keeps physical and authored joints continuous', async t => {
  const { player, body, hands, tick } = await game(t, { x: 4.65, y: 0.001, z: -7, heading: east })
  const rig = new HumanoidRig(await parse(HUMANOID))
  t.after(() => rig.dispose())
  const view = new HybridRagdollView(body)
  const bone = name => rig.root.getObjectByName('draft_left' + name)
  const links = [bone('UpperArm'), bone('Forearm'), bone('Hand'), rig.leftHand]
  const bind = links.slice(1).map(b => b.position.length())
  const tilt = part => Math.acos(Math.min(1, new Vector3(0, 1, 0).applyQuaternion(part.body.rotation()).y)) * 180 / Math.PI
  const stats = { torso: 0, pelvis: 0, head: 0, wrist: 0, joint: 0, upper: 0, forearm: 0, step: 0, speed: 0 }
  let last
  const advance = (count, held, aim, pull = 0, right = 0) => {
    for (let frame = 0; frame < count; ++frame) {
      tick(held, aim, east, { ...idle, right }, emptyF, pull)
      rig.root.position.copy(player.position)
      rig.root.rotation.y = player.heading
      view.update(!!body.mode, 1, player.heading, dt, null, 0, null)
      rig.animate(dt, player.speed, player.grounded)
      rig.applyMotion(dt, player.resolvedAcceleration, player.speed, 0, player.landing, player.hang.mantleProgress, body.mode === 'Hanging')
      rig.poseHands(dt, hands.leftAnchor?.point ?? hands.reachingPoint(1), hands.rightAnchor?.point ?? hands.reachingPoint(2),
        body.mode ? view : undefined, 0, player.supportHands)
      const [upper, elbow, wrist, palm] = links.map(at)
      stats.upper = Math.max(stats.upper, Math.abs(upper.distanceTo(elbow) - bind[0]))
      stats.forearm = Math.max(stats.forearm, Math.abs(elbow.distanceTo(wrist) - bind[1]))
      if (last) stats.step = Math.max(stats.step, last.distanceTo(palm))
      last = palm
      if (!body.mode) continue
      if (frame >= 12) assert(body.grips[0])
      stats.torso = Math.max(stats.torso, tilt(body.torso))
      stats.pelvis = Math.max(stats.pelvis, tilt(body.pelvis))
      stats.head = Math.max(stats.head, tilt(body.head))
      stats.wrist = Math.max(stats.wrist, body.wristError())
      stats.joint = Math.max(stats.joint, body.articulationError())
      stats.speed = Math.max(stats.speed, body.velocity.length())
    }
  }
  advance(24, 0, 0)
  advance(120, 1, 0.61)
  const fixed = hands.leftAnchor
  stats.neutralGap = last.distanceTo(fixed.point)
  const start = player.position.y
  advance(90, 1, -0.4, -1)
  stats.rise = player.position.y - start
  stats.pulledGap = last.distanceTo(fixed.point)
  advance(12, 3, 0.61)
  advance(100, 3, -0.4, -1)
  assert.deepEqual(body.grips, [true, true])
  const z = player.position.z
  advance(18, 3, 0, 0, 1)
  stats.swing = Math.abs(player.position.z - z)
  advance(50, 3, 0)
  advance(20, 1, 0)
  assert.equal(hands.leftAnchor, fixed)
  assert.deepEqual(body.grips, [true, false])
  // The 1F hand suite permits 12 cm per frame. A settled glove should
  // fit within one physical forearm radius, a wrist within the lock band.
  assert(stats.step < 0.12 && stats.neutralGap < 0.06 && stats.pulledGap < 0.005)
  assert(stats.upper < 1e-6 && stats.forearm < 1e-6)
  assert(stats.joint < 0.06 && stats.wrist < HYBRID_TUNING.gripLockDistance)
  assert(stats.torso < 50 && stats.pelvis < 50 && stats.head < 55)
  assert(stats.rise > 0.18 && stats.swing > 0.06 && stats.speed < 5.6)
  t.diagnostic(JSON.stringify(stats))
})

test('orbit through a building corner and back under an eave keeps the view continuous', async t => {
  const { world } = await game(t)
  const cam = new PerspectiveCamera(68, 1.5, 0.05, 100)
  const orbit = new OrbitCamera()
  const feet = new Vector3(4.65, 0, -7)
  const stats = { turn: 0, rapid: 0, roof: 0, recover: 0, intersections: 0, shortest: 10 }
  const probe = new R.Ball(CAMERA_RADIUS)
  function sample(mode, count, dx = 0, dy = 0) {
    for (let i = 0; i < count; i++) {
      const before = cam.position.clone()
      orbit.look(dx, dy)
      const aim = orbit.aimDirection(new Vector3())
      orbit.update(cam, world, feet, dt)
      assert(orbit.aimDirection(new Vector3()).equals(aim))
      stats[mode] = Math.max(stats[mode], cam.position.distanceTo(before))
      if (world.intersectionWithShape(cam.position, new Quaternion(), probe, R.QueryFilterFlags.ONLY_FIXED, PLAYER_GROUPS)) stats.intersections++
      stats.shortest = Math.min(stats.shortest, orbit.boomDistance)
    }
  }
  orbit.reset(east)
  orbit.update(cam, world, feet, dt)
  const fullBoom = orbit.boomDistance
  sample('turn', 240, 11)
  sample('recover', 90)
  orbit.reset(east)
  feet.set(5.04, 1.64, -7)
  orbit.update(cam, world, feet, dt)
  sample('roof', 60, 0, 10)
  sample('roof', 80, -20)
  sample('roof', 100, 0, -12)
  // At a stationary pivot, bound a camera step by the arc at full boom
  // plus radial retraction. Sample the actual lens sphere at each step.
  const limit = (BOOM.turnRate * fullBoom + BOOM.retractSpeed) * dt
  assert(stats.turn < limit && stats.roof < limit && stats.recover < limit)
  assert.equal(stats.intersections, 0)
  assert(stats.shortest < 0.75) // The camera did enter the obstructed range.
  orbit.reset(east)
  feet.set(4.65, 0, -7)
  orbit.update(cam, world, feet, dt)
  const clear = orbit.boomDistance
  orbit.look(Math.PI / 0.0025, 0)
  sample('rapid', 90)
  assert(stats.rapid < limit && !stats.intersections)
  assert(orbit.boomDistance < 0.75)
  orbit.look(-Math.PI / 0.0025, 0)
  for (let i = 0; i < 150; ++i) {
    const previous = orbit.boomDistance
    orbit.update(cam, world, feet, dt)
    assert(orbit.boomDistance - previous <= BOOM.extendSpeed * dt + 1e-6)
  }
  assert(Math.abs(orbit.boomDistance - clear) < 0.02)
  t.diagnostic(JSON.stringify(stats))
})

test('terrace pull and mantle progress without stepping through the deck', async t => {
  const { player, body, hands, tick } = await game(t, { x: -5.9, y: 0.001, z: 0, heading: -east })
  const rig = new HumanoidRig(await parse(HUMANOID))
  t.after(() => rig.dispose())
  const view = new HybridRagdollView(body)
  const pelvis = rig.root.getObjectByName('draft_pelvis')
  const phases = new Set()
  let lastHip, lastHand
  const stats = { delta: 0, hip: 0, palm: 0, rise: 0 }
  let start
  for (let i = 0; i < 280; i++) {
    tick(3, i < 10 ? -0.876 : 0, -east, i < 10 ? idle : { ...idle, forward: 1 }, emptyF, i >= 80 && i < 170 ? -1 : 0)
    rig.root.position.copy(player.position)
    rig.root.rotation.y = player.heading
    const phase = player.hang.ledgePhase
    const active = view.update(!!body.mode, 1, player.heading, dt, null, 0, phase && rig.root.position, true)
    rig.animate(dt, player.speed, player.grounded)
    rig.applyMotion(dt, player.resolvedAcceleration, player.speed, 0, player.landing, player.hang.mantleProgress, body.mode === 'Hanging')
    rig.poseHands(dt, hands.leftAnchor?.point, hands.rightAnchor?.point, active ? view : undefined,
      body.mode ? 0 : view.ledgeBlend, 3)
    const hip = at(pelvis), hand = at(rig.leftHand)
    if (i === 79) start = player.position.y
    if (phase) {
      phases.add(phase)
      stats.delta = Math.max(stats.delta, V(player.position).distanceTo(player.previousPosition))
      stats.hip = Math.max(stats.hip, lastHip.distanceTo(hip))
      stats.palm = Math.max(stats.palm, lastHand.distanceTo(hand))
    }
    lastHip = hip
    lastHand = hand
  }
  stats.rise = player.position.y - start
  assert.deepEqual([...phases], ['Rising', 'Crossing', 'Standing'])
  assert(stats.delta <= LEDGE_TUNING.crossSpeed * dt + 1e-6)
  assert(stats.palm < 0.12 && stats.hip < LEDGE_TUNING.liftClearance)
  assert(stats.rise > 0.4 && Math.abs(player.position.y - 0.4) < 0.01)
  assert(Math.cos(player.heading + east) > 0.99)
  t.diagnostic(JSON.stringify({ ...stats, phases: [...phases] }))
})

test('resolved acceleration, turn inertia, landing and load affect the GLB without moving its root', async t => {
  const { player, tick } = await game(t)
  const rig = new HumanoidRig(await parse(HUMANOID))
  t.after(() => rig.dispose())
  const hips = rig.root.getObjectByName('draft_pelvis')
  const chest = rig.root.getObjectByName('draft_chest')
  const head = rig.root.getObjectByName('draft_head')
  let lean = 0, lag = 0, inertia = 0, compression = 0, loaded = 0
  for (let i = 0; i < 220; i++) {
    tick(0, 0, i < 18 ? east : 0, { ...idle, forward: i < 42 ? 1 : 0, sprint: true, jump: i === 36 })
    assert(player.resolvedVelocity.distanceTo(V(player.position).sub(player.previousPosition).divideScalar(dt)) < 1e-5)
    rig.root.position.copy(player.position)
    rig.root.rotation.y = player.heading
    rig.animate(dt, player.speed, player.grounded)
    const hipPose = hips.quaternion.clone(), chestPose = chest.quaternion.clone()
    const headPose = head.quaternion.clone(), height = hips.position.y
    rig.applyMotion(dt, player.resolvedAcceleration, player.speed, i >= 160 ? 58 : 0, player.landing, 0, false)
    rig.poseHands(dt, null, null)
    assert(rig.root.position.equals(player.position))
    if (i < 18) lean = Math.max(lean, chestPose.angleTo(chest.quaternion))
    if (i >= 18 && i < 36) lag = Math.max(lag, hipPose.angleTo(hips.quaternion))
    inertia = Math.max(inertia, headPose.angleTo(head.quaternion))
    if (i >= 160) loaded = Math.max(loaded, height - hips.position.y)
    else compression = Math.max(compression, height - hips.position.y)
  }
  // Motion must exceed numerical noise without compressing the hips by a shin length.
  assert(lean > 0.01 && lag > 0.01 && inertia > 0.01)
  assert(compression > loaded && loaded > 0.01 && compression < 0.2067)
  t.diagnostic(JSON.stringify({ lean, lag, inertia, compression, loaded }))
})

function sampleFlicks(orbit, camera, world, feet, frame, stats, probe) {
  if (frame % 49 === 2) orbit.look((frame % 98 === 2 ? 1 : -1) * Math.PI / 0.0025, 0)
  if (frame % 89 === 46) orbit.look(2 * Math.PI / 0.0025, (frame % 178 === 46 ? 1 : -1) * 1600)
  const aim = orbit.aimDirection(new Vector3())
  const rotation = camera.quaternion.clone()
  const position = camera.position.clone()
  orbit.update(camera, world, feet, dt)
  assert(orbit.aimDirection(new Vector3()).equals(aim))
  assert(!world.intersectionWithShape(camera.position, new Quaternion(), probe,
    R.QueryFilterFlags.EXCLUDE_SENSORS, PLAYER_GROUPS))
  const distance = Math.hypot(camera.position.x - feet.x, camera.position.z - feet.z)
  assert(distance >= 0.38 || camera.position.y - feet.y >= 1.92 || camera.position.y < feet.y - 0.22,
    JSON.stringify({ frame, feet: feet.toArray(), camera: camera.position.toArray(), distance, boom: orbit.boomDistance }))
  stats.turn = Math.max(stats.turn, rotation.angleTo(camera.quaternion))
  stats.travel = Math.max(stats.travel, position.distanceTo(camera.position))
}
test('Bulalo | rapid 180 and 360 degree flicks at Bahay and beneath the eave', async t => {
  const { world } = await game(t)
  const camera = new PerspectiveCamera(68, 1.6, .04, 90)
  const orbit = new OrbitCamera()
  const probe = new R.Ball(CAMERA_RADIUS)
  for (const feet of [new Vector3(4.65, 0, -7), new Vector3(5.04, 1.64, -7)]) {
    const stats = { turn: 0, travel: 0 }
    orbit.reset(east)
    orbit.update(camera, world, feet, dt)
    for (let frame = 0; frame < 1500; frame++) sampleFlicks(orbit, camera, world, feet, frame, stats, probe)
    assert(stats.turn <= BOOM.turnRate * dt + 1e-6 && stats.travel < .65)
    t.diagnostic(JSON.stringify({ feet: feet.toArray(), ...stats }))
  }
})

test('Bulalo | active grip release with both wrists and each wrist independently', async t => {
  for (const held of [1, 2, 3]) {
    const { player, body, hands, run, tick } = await game(t, { x: 4.65, y: 0.001, z: -7, heading: east })
    run(16, held, .61)
    run(126, held, -.88)
    const anchors = [hands.leftAnchor, hands.rightAnchor]
    const stats = { spin: 0, wrist: 0, knee: 0, airborne: 0, grounded: 0 }
    for (let i = 0; i < 420; i++) {
      const yaw = east + (i % 40 < 20 ? Math.PI * i / 10 : -Math.PI * i / 10)
      tick(held, Math.sin(i * .2), yaw, { ...idle, right: Math.sin(i / 18), forward: Math.cos(i / 24) },
        emptyF, Math.sign(Math.sin(i / 22)))
      assert.equal(body.supportHands, held)
      assert.deepEqual([hands.leftAnchor, hands.rightAnchor], anchors)
      assert(body.postureActive)
      for (const part of [body.torso, body.pelvis]) stats.spin = Math.max(stats.spin, V(part.body.angvel()).length())
      stats.wrist = Math.max(stats.wrist, body.wristError())
    }
    for (let frame = 0; frame < 150 && body.mode; frame++) {
      tick(0, 0)
      assert.equal(body.supportHands, 0)
      assert.notEqual(player.state, 'FULL_RAGDOLL')
      if (!body.mode) break
      assert(body.postureActive)
      if (player.state === 'AIRBORNE_ACTIVE') stats.airborne++
      if (body.landed) stats.grounded++
      for (const { upper, lower } of body.legs) {
        stats.knee = Math.max(stats.knee, new Quaternion().copy(upper.body.rotation())
          .angleTo(new Quaternion().copy(lower.body.rotation())))
      }
    }
    assert(stats.airborne > 0 && stats.grounded > 0)
    assert(stats.spin < 4.5 && stats.wrist < .006 && stats.knee < 1.4)
    assert.equal(player.state, 'GROUNDED_ACTIVE')
    const before = player.position.z
    run(24, 0, 0, east, { ...idle, right: 1 })
    assert(player.position.z > before + .3)
    t.diagnostic(JSON.stringify({ held, ...stats }))
  }
})

test('Bulalo grips survive strong outward, diagonal, up and down gusts with live Rapier joints', async t => {
  const scenarios = [
    [1, new Vector3(-1, 0, 0)], [1, new Vector3(0, -1, 0)],
    [3, new Vector3(1, 1, 1).normalize()], [3, new Vector3(0, 1, 0)],
  ]
  for (const [held, direction] of scenarios) {
    const match = await game(t, { x: 4.65, y: .001, z: -7, heading: east }, true, {
      ...DEFAULT_WIND, interval: [5, 5], duration: [8, 8], direction, strength: 1.35,
    })
    const { tick, run, hands, player, wind, max } = match
    run(16, held, .61)
    run(82, held, -.88)
    assert.equal(player.supportHands, held)
    const anchors = [hands.leftAnchor?.point.clone(), hands.rightAnchor?.point.clone()]
    let peak = 0
    let gustFrames = 0
    for (let i = 0; i < 685; i++) {
      tick(held, 0, east, idle, emptyF, 0)
      assert.equal(player.supportHands, held)
      assert.deepEqual([hands.leftAnchor?.point, hands.rightAnchor?.point], anchors)
      peak = Math.max(peak, player.resolvedVelocity.length())
      if (wind.storm.intensity === 1) gustFrames++
    }
    assert(gustFrames > 350 && peak < 9 && max.wrist < .03 && max.joint < .07)
    t.diagnostic(JSON.stringify({ held, direction: direction.toArray(), peak, jointError: max.joint, wristError: max.wrist }))
  }
})

test('Bulalo | sustained wall turns stop at cover and respond immediately to reversal', async t => {
  const { world } = await game(t)
  const probe = new R.Ball(CAMERA_RADIUS - .005)
  for (const [x, z, heading] of [[0, -4.84, Math.PI], [9.2, 1, east], [6.6, 1, east], [4.65, -7, east]]) {
    const camera = new PerspectiveCamera(68, 1.86, .04, 90)
    const orbit = new OrbitCamera()
    const feet = new Vector3(x, 0, z)
    const head = new Vector3(x, 1.6, z)
    const chest = new Vector3(x, 1.18, z)
    orbit.reset(heading)
    let offscreen = 0
    for (let frame = 0; frame < 320; frame++) {
      const previous = camera.rotation.y
      const turning = frame > 2 && frame < 250
      if (turning) orbit.lookPointer(frame < 130 ? 72 : -72, frame % 60 < 30 ? 24 : -24)
      orbit.update(camera, world, feet, dt, head)
      camera.updateMatrixWorld()
      const focus = chest.clone().project(camera)
      if (focus.z > 1 || Math.abs(focus.x) > 1 || Math.abs(focus.y) > 1) offscreen++
      const turn = camera.rotation.y - previous
      // It is valid to stop at a solid wall. Routing all the way around
      // the fighter in the opposite direction makes the view spin.
      if (turning) assert(frame < 130 ? turn <= .0001 : turn >= -.0001)
      if (frame === 3 || frame === 130) assert(Math.abs(turn) > .025, 'unresponsive mouse at x=' + x)
      if (frame >= 250) assert(Math.abs(turn) < .01)
      assert(!world.intersectionWithShape(camera.position, new Quaternion(), probe, undefined, PLAYER_GROUPS))
      assert(camera.position.distanceTo(head) >= .63)
    }
    assert.equal(offscreen, 0, 'Lost framing at x=' + x)
    // Track the upper torso through rapid vertical reversals at 30 fps.
    // The close shoulder view can crop the top of the head.
    orbit.reset(heading)
    head.y = 1.7
    const torso = new Vector3(x, 1.34, z)
    for (let frame = 0; frame < 250; frame++) {
      const previous = camera.rotation.y
      const dx = frame % 24 < 12 ? 800 : -800
      if (frame > 2) orbit.lookPointer(dx, frame % 60 < 30 ? -420 : 420)
      orbit.update(camera, world, feet, 1 / 30, head)
      camera.updateMatrixWorld()
      const focus = torso.clone().project(camera)
      assert(focus.z < 1 && Math.abs(focus.x) <= 1 && Math.abs(focus.y) <= 1,
        JSON.stringify({ x, frame, focus }))
      if (frame > 2) {
        const turn = camera.rotation.y - previous
        assert(turn * Math.sign(dx) <= .0001)
        assert(Math.abs(turn) <= .47)
        if (frame % 12 === 0) assert(Math.abs(turn) > .025)
      }
    }
  }
})

function checkSightline(world, camera, feet) {
  // Projection alone misses an opaque obstacle between lens and fighter.
  for (const height of [1.2, 1.45]) {
    const ray = feet.clone().setY(feet.y + height).sub(camera.position)
    const distance = ray.length()
    const hit = world.castRay(new R.Ray(camera.position, ray.normalize()), distance - .01,
      true, R.QueryFilterFlags.ONLY_FIXED, CAMERA_GROUPS)
    assert(!hit, JSON.stringify({ lens: camera.position, feet, height }))
  }
}

test('Bulalo | flicks near corners preserve direction, framing and field of view', async t => {
  const { world } = await game(t)
  const lens = new R.Ball(CAMERA_RADIUS)
  const rotation = new Quaternion()
  for (const [x, y, z] of [[5.04, 0, -7], [4.65, 1.35, -7], [6.73, 0, -.1], [6.6, 0, 1], [-1.55, 0, -4.93]]) {
    for (const fps of [30, 60, 120]) {
      const view = new PerspectiveCamera(68, 16 / 9, .04, 90)
      const orbit = new OrbitCamera()
      orbit.reset(east)
      const feet = new Vector3(x, y, z)
      const head = feet.clone().setY(y + 1.43)
      let height = 0
      for (let i = 0; i < 60; i++) {
        const dx = i > 0 && i <= 22 ? 550 : i > 25 && i < 45 ? -550 : 0
        const before = view.rotation.y
        const previous = orbit.boomDistance
        if (dx) orbit.lookPointer(dx, 0)
        orbit.update(view, world, feet, 1 / fps, head)
        view.updateMatrixWorld()
        const turn = view.rotation.y - before
        const top = feet.clone().setY(y + 1.8).project(view)
        const bottom = feet.clone().project(view)
        const screenHeight = (top.y - bottom.y) / 2
        const sample = JSON.stringify({ x, y, fps, i, turn, previous, screenHeight })
        if (i) {
          assert(Math.abs(turn) <= 14.01 / fps && turn * Math.sign(dx) <= .0001, sample)
          if (!dx) assert(Math.abs(turn) < .001, sample)
          assert(previous - orbit.boomDistance <= 8.01 / fps, sample)
          assert(orbit.boomDistance - previous <= 4.01 / fps, sample)
          assert(Math.abs(screenHeight - height) <= 3.2 / fps, sample)
        }
        height = screenHeight
        assert.equal(view.fov, 68)
        checkSightline(world, view, feet)
        assert(!world.intersectionWithShape(view.position, rotation, lens, undefined, CAMERA_GROUPS))
      }
    }
  }
})

test('carrying clears the throw line without steering input or rotating after a stopped flick', async t => {
  const { world, props } = await game(t)
  const load = props.find(prop => prop.label === 'Plastic crate')
  const view = new PerspectiveCamera(68, 16 / 9, .04, 90)
  const orbit = new OrbitCamera()
  const feet = new Vector3(6.59, 0, 2.4)
  const head = feet.clone().setY(1.46)
  const aim = new Vector3()
  const frame = (carrying, dx = 0) => {
    if (dx) orbit.lookPointer(dx, 0)
    orbit.advanceLook(dt)
    orbit.follow(view, world, feet, dt, head, carrying ? load : null, null, carrying)
    view.updateMatrixWorld()
  }
  frame(false)
  orbit.aimDirection(aim, true)
  const before = head.clone().project(view)
  for (let i = 0; i < 75; i++) {
    const old = view.position.clone()
    frame(true)
    assert(view.position.distanceTo(old) < .1)
    assert(orbit.aimDirection(new Vector3(), true).equals(aim))
  }
  const after = head.clone().project(view)
  assert(after.x < before.x - .2)
  assert(feet.clone().add(new Vector3(0, .6, 3)).project(view).x - after.x > .08)
  for (const sign of [1, -1]) {
    for (let i = 0; i < 18; i++) frame(true, sign * 500)
    const yaw = view.rotation.y
    for (let i = 0; i < 12; i++) {
      frame(true)
      assert(Math.abs(view.rotation.y - yaw) < .001)
      checkSightline(world, view, feet)
      assert.equal(view.fov, 68)
    }
  }
})

test('Bulalo | camera clears the low fence and post from above without an automatic turn', async t => {
  const { world } = await game(t)
  const lens = new R.Ball(CAMERA_RADIUS)
  const rotation = new Quaternion()
  for (const fps of [30, 60, 120]) {
    for (const [z, tilt] of [[-.1, .32], [1, .32], [2, .32], [-.1, -1.51], [-.1, 1.51]]) {
      const view = new PerspectiveCamera(68, 1914 / 872, .04, 90)
      const orbit = new OrbitCamera()
      orbit.reset(-east)
      orbit.look(0, (tilt - .32) / .0025)
      const aim = orbit.aimDirection(new Vector3())
      const previous = new Vector3()
      for (let i = 0; i <= fps * 2.5; i++) {
        const time = i / fps
        const feet = new Vector3(.93 + 5.8 * Math.min(time, 1, 2.5 - time), 0, z)
        orbit.update(view, world, feet, 1 / fps, feet.clone().setY(1.43))
        view.updateMatrixWorld()
        const top = feet.clone().setY(1.8).project(view)
        const bottom = feet.clone().project(view)
        // A straight-down shot can keep the head centred while hiding the entire body.
        assert(top.y - bottom.y > .35 && top.y < .95 && bottom.y > -.95)
        if (!i) assert(orbit.boomDistance >= 4.5 && view.fov === 68)
        else assert(view.position.distanceTo(previous) <= 13.81 / fps)
        assert(Math.abs(view.rotation.y - (Math.PI - east)) < .001)
        if (tilt === .32) assert(Math.abs(orbit.boomDistance - 4.6) < .025)
        if (time === 1) {
          assert(view.position.x > 7.5 && view.position.y > 3.5)
          assert(orbit.boomDistance > 4.45)
        }
        checkSightline(world, view, feet)
        assert(!world.intersectionWithShape(view.position, rotation, lens, undefined, CAMERA_GROUPS))
        assert(orbit.aimDirection(new Vector3()).equals(aim))
        previous.copy(view.position)
      }
    }
  }
})

test('Bulalo | strafing past the green post and gusts against the rail preserve camera yaw', async t => {
  for (const gust of [false, true]) {
    const { world, player, tick } = await game(t, {
      x: gust ? 3 : 6.73, z: gust ? 1.8 : 2, y: .001, heading: -east,
    }, true, gust ? { ...DEFAULT_WIND, direction: { x: 1, y: 0, z: 0 },
      interval: [.85, .85], warning: .6, duration: [2, 2] } : undefined)
    const orbit = new OrbitCamera()
    const view = new PerspectiveCamera(68, 1816 / 915, .04, 90)
    orbit.reset(-east)
    let passedPost = false, reversed = false
    for (let frame = 0; frame < 180; ++frame) {
      const input = gust ? idle : { ...idle, right: frame < 50 || frame >= 112 ? 1 : -1 }
      tick(0, 0, -east, input)
      const feet = V(player.position)
      const previous = view.position.clone()
      orbit.update(view, world, feet, dt, feet.clone().setY(1.43))
      passedPost ||= feet.z < -.5
      reversed ||= passedPost && feet.z > 1
      if (frame) assert(view.position.distanceTo(previous) < .24)
      assert(Math.abs(view.rotation.y - east) < .001)
      assert.equal(orbit.controlYaw, -east)
      assert(Math.abs(orbit.boomDistance - 4.6) < .025)
      checkSightline(world, view, feet)
    }
    if (gust) assert(player.position.x > 6.7)
    else assert(reversed)
  }
})

test('Bulalo | sprint jumping and reversing at the green rail keeps a clear full-length shot', async t => {
  const { world, player, tick } = await game(t, { x: 6.73, y: .001, z: 2, heading: -east })
  const orbit = new OrbitCamera()
  const view = new PerspectiveCamera(68, 16 / 9, .04, 90)
  orbit.reset(-east)
  let peak = 0
  for (let frame = 0; frame < 168; frame++) {
    tick(0, 0, -east, { ...idle, sprint: true, right: frame < 50 ? 1 : frame < 90 ? -1 : 0, jump: frame === 28 })
    const feet = V(player.position)
    peak = Math.max(peak, feet.y)
    orbit.update(view, world, feet, dt, feet.clone().setY(feet.y + 1.43))
    assert(Math.abs(orbit.boomDistance - 4.6) < .025)
    assert(Math.abs(view.rotation.y - east) < .001)
    checkSightline(world, view, feet)
  }
  assert(peak > .8 && player.grounded)
})

test('free gloves tuck inside the green fence on either side without moving the body', async t => {
  const { world } = await game(t)
  const rig = new HumanoidRig(await parse(HUMANOID))
  t.after(() => rig.dispose())
  for (const yaw of [0, Math.PI]) {
    rig.resetPose()
    rig.root.rotation.y = yaw
    for (let i = 0; i < 41; i++) {
      const feet = new Vector3(6.775, 0, 1.2 - i * .061)
      rig.root.position.copy(feet)
      rig.animate(dt, 3.8, true)
      rig.applyMotion(dt, new Vector3(), 3.8, 0, 0, 0, false)
      rig.guardSides(world, 0)
      rig.poseHands(dt, null, null)
      assert(rig.root.position.equals(feet))
      const glove = at(yaw ? rig.rightHand : rig.leftHand)
      assert(glove.x < 7.02, JSON.stringify({ yaw, i, glove }))
    }
  }
})

test('Bulalo | the wall and counter view clears the fighter and eases back after reversing', async t => {
  const { world } = await game(t)
  const lens = new R.Ball(CAMERA_RADIUS)
  const rotation = new Quaternion()
  for (const [x, z, yaw, approach, tilt = .32] of [
    [5.04, -7, -east, 3], [5.04, -7, -east, 3, 1.51],
    [0, -4.93, 0, 4.5], [-1.55, -4.93, 0, 3.7],
  ]) {
    for (const fps of [30, 60, 120]) {
      const view = new PerspectiveCamera(68, 16 / 9, .04, 90)
      const orbit = new OrbitCamera()
      orbit.reset(yaw)
      orbit.look(0, (tilt - .32) / .0025)
      const start = new Vector3()
      const forward = new Vector3(Math.sin(yaw), 0, Math.cos(yaw))
      for (let i = 0; i <= 4 * fps; i++) {
        const time = i / fps
        const gap = Math.min(approach, Math.max(0, approach - 5 * time, (time - 2) * 5))
        const feet = new Vector3(x, 0, z).addScaledVector(forward, gap)
        const before = view.position.clone()
        orbit.update(view, world, feet, 1 / fps, feet.clone().setY(1.43))
        view.updateMatrixWorld()
        if (i === 0) start.copy(view.position)
        else assert(before.distanceTo(view.position) <= 13.01 / fps)
        assert(!world.intersectionWithShape(view.position, rotation, lens, undefined, CAMERA_GROUPS))
        assert.equal(orbit.controlYaw, yaw)
        for (const point of [feet.clone().setY(1.8), feet]) {
          const p = point.project(view)
          assert(Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) <= 1, JSON.stringify({ x, fps, i, p }))
        }
        checkSightline(world, view, feet)
        if (i === 2 * fps) assert(orbit.boomDistance > 1 && orbit.boomDistance < 2)
      }
      assert(view.position.distanceTo(start) < .03, JSON.stringify({ x, fps, start, end: view.position }))
    }
  }
})

test('Bulalo | turning away from Bahay at contact keeps the animated head and chest in view', async t => {
  const { player, world, tick } = await game(t, { x: 4.65, y: .001, z: -7, heading: east })
  const rig = new HumanoidRig(await parse(HUMANOID))
  t.after(() => rig.dispose())
  const orbit = new OrbitCamera()
  orbit.reset(east)
  const view = new PerspectiveCamera(68, 16 / 9, .04, 90)
  const head = rig.root.getObjectByName('draft_head')
  const chest = rig.root.getObjectByName('draft_chest')
  const center = new Vector3()
  const probe = new R.Ball(CAMERA_RADIUS)
  const rotation = new Quaternion()
  for (let frame = 0; frame < 320; frame++) {
    // Walk flush against the wall, turn 180 degrees and stop. The old
    // lens stayed beside the wall with the player behind it indefinitely.
    if (frame >= 60 && frame < 92) orbit.lookPointer(Math.PI / (32 * .0025), 0)
    if (frame >= 160) orbit.lookPointer(frame < 245 ? -36 : 36, frame % 80 < 40 ? 40 : -40)
    orbit.advanceLook(dt)
    tick(0, 0, orbit.controlYaw, { ...idle, forward: frame < 35 ? 1 : 0, jump: frame === 172 })
    if (frame === 60) assert(player.position.x > 5.03)
    rig.root.position.copy(player.position)
    rig.root.rotation.y = player.heading
    rig.animate(dt, player.speed, player.grounded)
    rig.applyMotion(dt, player.resolvedAcceleration, player.speed, 0, player.landing, 0, false)
    rig.poseHands(dt, null, null)
    const previous = view.quaternion.clone()
    orbit.follow(view, world, rig.root.position, dt, rig.headCenter(center))
    view.updateMatrixWorld()
    assert(!world.intersectionWithShape(view.position, rotation, probe, undefined, PLAYER_GROUPS))
    assert(view.position.distanceTo(center) >= .63)
    if (frame) assert(previous.angleTo(view.quaternion) < .19, 'sudden camera rotation on frame ' + frame)
    for (const point of [center.clone(), head.localToWorld(new Vector3(0, .637, 0)), at(chest)]) {
      const p = point.project(view)
      assert(Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) <= 1, JSON.stringify({ frame, p }))
    }
  }
})

test('Bulalo | close turns between a wall and a low roof retain the player at 30, 60 and 120 fps', async t => {
  const { world } = await game(t)
  const probe = new R.Ball(CAMERA_RADIUS)
  const rotation = new Quaternion()
  for (const [x, y] of [[5.04, 0], [5.04, 1.3], [4.65, 1.35]]) {
    for (const fps of [30, 60, 120]) {
      const feet = new Vector3(x, y, -7)
      const camera = new PerspectiveCamera(68, 1.6, .04, 90)
      const orbit = new OrbitCamera()
      orbit.reset(east)
      for (let i = 0; i < 3 * fps; i++) {
        const head = new Vector3(x + .08 * Math.sin(i * .1), y + 1.43 + .035 * Math.cos(i * .12),
          feet.z + .055 * Math.cos(i * .09))
        const previous = camera.position.clone()
        // Identical angular velocity at every refresh rate.
        if (i) orbit.lookPointer((i < fps * 1.85 ? 2100 : -2200) / fps, (i % fps < fps / 2 ? -1900 : 1900) / fps)
        orbit.update(camera, world, feet, 1 / fps, head)
        camera.updateMatrixWorld()
        assert(Math.abs(camera.rotation.x) <= 38 * Math.PI / 180 + 1e-6)
        assert(camera.fov <= 75)
        if (i) assert(previous.distanceTo(camera.position) <= 34 / fps + .001)
        assert(camera.position.distanceTo(head) >= .63)
        assert(!world.intersectionWithShape(camera.position, rotation, probe, undefined, PLAYER_GROUPS))
        for (const point of [head, new Vector3(x, y + 1, feet.z)]) {
          const p = point.project(camera)
          assert(Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) <= 1, JSON.stringify({ x, y, fps, i, p }))
        }
      }
    }
  }
})

test('Bulalo | releasing the mouse during a blocked turn stops the visible camera yaw', async t => {
  const { world } = await game(t)
  for (const [x, y, turns, z = -7] of [
    [5.04, 0, 32], [5.04, 0, 36], [4.65, 1.35, 36], [4.85, 1.6, 42], [5.04, 1.3, 42],
    [6.73, 0, 32, -.1], [-1.55, 0, 20, -4.93],
  ]) {
    const feet = new Vector3(x, y, z)
    const head = new Vector3(x, y + 1.43, z)
    const camera = new PerspectiveCamera(68, 1.6, .04, 90)
    const orbit = new OrbitCamera()
    orbit.reset(east)
    orbit.update(camera, world, feet, dt, head)
    for (let i = 0; i < turns; i++) {
      orbit.lookPointer(50, 0)
      orbit.update(camera, world, feet, dt, head)
    }
    const yaw = orbit.controlYaw
    const stopped = camera.rotation.y
    for (let i = 0; i < 120; i++) {
      orbit.update(camera, world, feet, dt, head)
      camera.updateMatrixWorld()
      const p = head.clone().project(camera)
      assert(Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) < 1, JSON.stringify({ x, y, i, p }))
      assert.equal(orbit.controlYaw, yaw)
      assert(Math.abs(camera.rotation.y - stopped) < .001, JSON.stringify({ x, y, i, stopped, now: camera.rotation.y }))
    }
    const settled = camera.position.clone()
    for (let i = 0; i < 30; i++) {
      orbit.update(camera, world, feet, dt, head)
      assert.equal(orbit.controlYaw, yaw)
      assert(camera.position.distanceTo(settled) < .001)
    }
    orbit.reset(east)
    orbit.update(camera, world, new Vector3(0, 0, 0), dt)
    assert.equal(camera.fov, 68)
  }
})

test('Bulalo camera returns to the requested orbit after pillars and awnings block the lens', async t => {
  const { world } = await game(t)
  const lens = new R.Ball(CAMERA_RADIUS)
  const view = new PerspectiveCamera(68, 1.6, .04, 90)
  const orbit = new OrbitCamera()
  const maxFrameTravel = (5.2 * BOOM.turnRate + BOOM.retractSpeed) * dt
  for (const [x, z, startYaw] of [
    [-2, -4, Math.PI / 2],
    [0, -4, Math.PI * 7 / 4],
    [-2, 2, Math.PI * 3 / 4],
    [4, 2, 0],
  ]) {
    const feet = new Vector3(x, 0, z)
    orbit.reset(startYaw)
    orbit.update(view, world, feet, dt)
    orbit.look(Math.PI / .0025, 0)
    const aim = orbit.aimDirection(new Vector3())
    let maxTravel = 0
    for (let frame = 0; frame < 150; frame++) {
      const previous = view.position.clone()
      orbit.update(view, world, feet, dt)
      maxTravel = Math.max(maxTravel, previous.distanceTo(view.position))
      assert(!world.intersectionWithShape(view.position, new Quaternion(), lens,
        R.QueryFilterFlags.EXCLUDE_SENSORS, PLAYER_GROUPS))
    }
    assert(maxTravel <= maxFrameTravel + 1e-6)
    assert(orbit.aimDirection(new Vector3()).equals(aim))
    assert(view.getWorldDirection(new Vector3()).dot(aim) > .999)
    const focus = feet.clone().add(new Vector3(0, 1.38, 0))
    const toPlayer = focus.sub(view.position)
    // Require the lens to reach the requested side as well as turning
    // toward it. A frozen lens can still report the correct orientation.
    const alignment = toPlayer.clone().normalize().dot(aim)
    assert(toPlayer.length() >= 3 && alignment > .998,
      JSON.stringify({ x, z, startYaw, alignment, position: view.position.toArray() }))
    t.diagnostic(JSON.stringify({ x, z, maxTravel, alignment }))
  }
})

test('Bulalo | W and looking down pull on locked wrists, allow a higher regrip and finish clear ledges', async t => {
  const forward = { ...idle, forward: 1 }
  const facade = await game(t, { x: 4.65, y: .001, z: -7, heading: east })
  const step = (game, count, buttons, pitch, yaw) => {
    for (let i = 0; i < count; i++) {
      const { player, hands } = game
      const pull = wallClimbIntent(forward, yaw, pitch, player.supportHands, hands.leftAnchor, hands.rightAnchor)
      game.tick(buttons, pitch, yaw, forward, emptyF, pull)
    }
  }
  facade.run(16, 1, .61)
  const left = facade.hands.leftAnchor.point.clone()
  const start = facade.player.position.y
  step(facade, 105, 1, -.6, east)
  assert(facade.player.position.y - start > .27)
  assert(facade.hands.leftAnchor.point.equals(left))
  step(facade, 65, 3, .61, east)
  assert.equal(facade.player.supportHands, 3)
  assert(facade.hands.rightAnchor.point.y > left.y + .16)
  const handoff = facade.player.position.y
  step(facade, 100, 3, -.6, east)
  assert(facade.player.position.y > handoff + .2)
  assert(facade.body.wristError() < .015)
  assert.equal(wallClimbIntent(idle, east, -.6, 3, facade.hands.leftAnchor, facade.hands.rightAnchor), 0)
  assert.equal(wallClimbIntent(forward, -east, -.6, 3, facade.hands.leftAnchor, facade.hands.rightAnchor), 0)
  assert.equal(wallClimbIntent(forward, east, -.6, 0, facade.hands.leftAnchor, facade.hands.rightAnchor), 0)

  const lip = await game(t, { x: -5.9, y: .001, z: 0, heading: -east })
  lip.run(20, 3, -.876)
  assert.equal(lip.player.supportHands, 3)
  step(lip, 170, 3, -.6, -east)
  assert.equal(lip.player.hang.ledgePhase, 'Standing')
  assert(Math.abs(lip.player.position.y - .4) < .02)
})

test('Bulalo terrace can be climbed from one low handhold with W and look down', async t => {
  const { body, hands, player, run, tick } = await game(t, { x: -5.9, y: .001, z: 0, heading: -east })
  run(22, 1, -.876)
  const anchor = hands.leftAnchor
  assert(anchor)
  assert.equal(body.supportHands, 1)
  assert.equal(hands.rightAnchor, null)
  const forward = { ...idle, forward: 1 }
  for (let frame = 0; frame < 175; frame++) {
    const pull = wallClimbIntent(forward, -east, -.62, player.supportHands, hands.leftAnchor, hands.rightAnchor)
    tick(1, -.62, -east, forward, emptyF, pull)
  }
  assert.equal(hands.leftAnchor, anchor)
  assert.equal(player.hang.ledgePhase, 'Standing')
  assert(Math.abs(player.position.y - .4) < .02)
})

test('Bulalo | a held second wrist joins the low terrace rim and narrow perimeter before climbing', async t => {
  for (const [x, z, heading, pitch, top] of [[-5.9, 0, -east, -.88, .4], [9.1, 1, east, .07, 1.35]]) {
    const { player, hands, run, tick } = await game(t, { x, y: .001, z, heading })
    run(21, 1, pitch)
    const first = hands.leftAnchor
    assert.equal(player.supportHands, 1)
    run(110, 3, pitch)
    assert.equal(hands.leftAnchor, first)
    assert.equal(player.supportHands, 3)
    assert(Math.abs(hands.rightAnchor.point.y - top) < .2)
    const forward = { ...idle, forward: 1 }
    for (let frame = 0; frame < 185; frame++) {
      const pull = wallClimbIntent(forward, heading, -.6, player.supportHands, hands.leftAnchor, hands.rightAnchor)
      tick(3, -.6, heading, forward, emptyF, pull)
    }
    assert.equal(player.hang.ledgePhase, 'Standing')
    assert(Math.abs(player.position.y - top) < .03)
  }
})

test('Bulalo | walking into the terrace steps up, and a running grab finds both sides of the perimeter lip', async t => {
  const terrace = await game(t, { x: -4.7, y: .001, z: 0, heading: -east })
  const forward = { ...idle, forward: 1 }
  terrace.run(76, 0, -.3, -east, forward)
  assert(terrace.player.grounded && Math.abs(terrace.player.position.y - .4) < .025)
  const { player, tick, hands } = await game(t, { x: 8, y: .001, z: 1, heading: east })
  let single = false
  let paired = false
  for (let frame = 0; frame < 310; frame++) {
    const buttons = frame < 31 ? 0 : frame < 56 ? 1 : 3
    const pitch = frame < 94 ? -.32 : -.65
    const pull = wallClimbIntent(forward, east, pitch, player.supportHands, hands.leftAnchor, hands.rightAnchor)
    tick(buttons, pitch, east, forward, emptyF, pull)
    if (player.supportHands === 1) single = true
    if (player.supportHands === 3) paired = true
  }
  assert(single && paired)
  assert.equal(player.hang.ledgePhase, 'Standing')
  assert(Math.abs(player.position.y - 1.35) < .03)
})

test('Bulalo | reversing the mouse during a moving orbit clears both sides of the house and railing', async t => {
  const { world } = await game(t)
  const probe = new R.Ball(CAMERA_RADIUS - .005)
  for (const [x, z] of [[4.65, -7], [6.6, 1]]) {
    const orbit = new OrbitCamera()
    const camera = new PerspectiveCamera(68, 1.86, .04, 90)
    orbit.reset(east)
    const feet = new Vector3(), head = new Vector3()
    for (let frame = 0; frame < 415; frame++) {
      const time = frame * dt
      feet.set(x + .19 * Math.sin(3 * time), Math.max(0, Math.sin(1.8 * time)) * .92, z + .31 * Math.cos(2 * time))
      head.set(feet.x + .14 * Math.sin(5 * time), feet.y + 1.58 + .19 * Math.sin(time * 6), feet.z + .09 * Math.cos(5 * time))
      const old = camera.position.clone()
      if (frame > 2) orbit.lookPointer(frame % 83 < 50 ? 135 : -260, frame % 64 < 30 ? 70 : -93)
      orbit.update(camera, world, feet, dt, head)
      camera.updateMatrixWorld()
      assert(!world.intersectionWithShape(camera.position, new Quaternion(), probe, undefined, PLAYER_GROUPS))
      assert(camera.position.distanceTo(head) >= .63)
      if (frame > 2) {
        assert(camera.position.distanceTo(old) > .0001)
        const chest = feet.clone().setY(feet.y + 1.28).project(camera)
        assert(chest.z < 1 && Math.abs(chest.x) <= 1 && Math.abs(chest.y) <= 1, JSON.stringify({ x, frame, chest }))
      }
    }
  }
})
