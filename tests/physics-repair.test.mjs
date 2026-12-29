import assert from 'node:assert/strict'
import { test } from 'node:test'
import RAPIER from '@dimforge/rapier3d-compat'
import { PerspectiveCamera, Vector3 } from 'three'
import { ARM_LIMITS, PlaceholderRig } from '../src/animation/PlaceholderRig.ts'
import { BOOM, MOUSE_YAW_LEAD, OrbitCamera } from '../src/camera/OrbitCamera.ts'
import { PlayerController } from '../src/characters/PlayerController.ts'
import { PropCarry } from '../src/interactions/PropCarry.ts'
import { PropTargeting } from '../src/interactions/PropTargeting.ts'
import { StickyHands } from '../src/interactions/StickyHands.ts'
import { CAMERA_GROUPS, PROP_GROUPS, WORLD_GROUPS, createPhysics, createWorld, STEP_SECONDS } from '../src/physics/playgroundPhysics.ts'

await RAPIER.init()

const vector = (x, y, z) => new Vector3(x, y, z)
const noCarryInput = { heldSeconds: null, releasedSeconds: null, cancelled: false }
const heading = (angle, elevation) => {
  const horizontal = Math.sqrt(1 - elevation * elevation)
  return vector(Math.sin(angle) * horizontal, elevation, Math.cos(angle) * horizontal)
}

function trace(name, frames) {
  if (process.env.PINOY_PHYSICS_TRACE) console.log(JSON.stringify({ name, frames }))
}

test('F prefers a clear camera target, then falls back to character facing and rejects rear or blocked props', () => {
  for (const [aim, blocked, occupied, expected, rearOnly = false] of [
    [heading(Math.PI, 0), false, 0, 'Center crate'],
    [heading(0.60, -0.43), false, 0, 'Light crate'],
    [heading(Math.PI, -0.40), false, 1, null],
    [heading(0, -0.41), true, 0, null],
    [heading(Math.PI, -0.41), true, 0, null],
    [heading(Math.PI, -0.41), false, 0, null, true],
  ]) {
    const { world, props } = createPhysics()
    try {
      const center = props.find((item) => item.label === 'Center crate')
      const side = props.find((item) => item.label === 'Light crate')
      center.body.setTranslation(vector(-0.10, 0.5, rearOnly ? -1.1 : 1.15), true)
      side.body.setTranslation(vector(0.88, 0.48, 1.11), true)
      if (blocked) world.createCollider(RAPIER.ColliderDesc.cuboid(1.6, 1.5, 0.025)
        .setTranslation(0, 1.5, 0.46))
      world.step()
      const carry = new PropCarry(world, blocked || rearOnly ? [center] : [center, side])
      const player = { position: vector(0, 0, 0), previousPosition: vector(0, 0, 0), heading: 0 }
      carry.step({ ...noCarryInput, releasedSeconds: 0.04 }, true, occupied, player, aim)
      assert.equal(carry.state.prop?.label ?? null, expected)
    } finally {
      world.free()
    }
  }
})

test('the same 58 kg carry session survives repeated full yaw/pitch changes and capture interruption', () => {
  const { world, props } = createPhysics()
  const player = { position: vector(2, 0, 0.79), previousPosition: vector(2, 0, 0.79), heading: 0 }
  const carry = new PropCarry(world, props)
  try {
    world.step()
    carry.step({ ...noCarryInput, releasedSeconds: 0.035 }, true, 0, player, heading(0, -0.28))
    const heavy = props.find((item) => item.label === 'Heavy block')
    assert.equal(carry.state.prop, heavy)
    assert.equal(heavy.body.mass(), 58)
    const id = carry.state.attachmentId
    const frames = []
    let blocker = null
    for (let tick = 0; tick < 720; tick += 1) {
      if (tick === 345) {
        const center = heavy.body.worldCom()
        const angle = Math.atan2(center.x - player.position.x, center.z - player.position.z)
        blocker = world.createCollider(RAPIER.ColliderDesc.cuboid(0.9, 0.9, 0.04)
          .setTranslation((center.x + player.position.x) / 2, 1.0, (center.z + player.position.z) / 2)
          .setRotation({ x: 0, y: Math.sin(angle / 2), z: 0, w: Math.cos(angle / 2) }))
      }
      if (tick === 385 && blocker) world.removeCollider(blocker, true)
      const direction = tick < 360 ? 1 : -1
      const yaw = direction * (tick % 360) * Math.PI / 50
      const elevation = Math.sin(tick / 21) * 0.997
      const active = tick < 280 || tick > 305
      carry.step(noCarryInput, active, 0, player, heading(yaw, elevation))
      world.step()
      const center = heavy.body.worldCom()
      frames.push({ tick, id: carry.state.attachmentId, hands: carry.reservedHands,
        fitted: carry.state.handStatus, release: carry.state.releaseReason, height: center.y,
        radius: Math.hypot(center.x - player.position.x, center.z - player.position.z) })
      assert.equal(carry.state.prop, heavy)
      assert.equal(carry.state.appliedForce <= 1200.001, true)
    }
    assert(frames.some((frame) => frame.fitted !== 3), 'exercise the missing hand-fit case')
    assert(frames.slice(420).some((frame) => frame.fitted === 3), 'contacts recover once the blocker is removed')
    assert(frames.every((frame) => frame.id === id && frame.hands === 3 && !frame.release))
    assert(Math.max(...frames.map((frame) => frame.radius)) < 1.9)
    trace('heavy-carry', frames)
    carry.step({ ...noCarryInput, releasedSeconds: 0.04 }, true, 0, player, heading(0, 0))
    assert.equal(carry.state.prop, null)
    assert.equal(carry.state.releaseSource, 'Input')
    assert.equal(carry.state.releaseReason, 'Dropped with F')
  } finally {
    world.free()
  }
})

function scenario(x, z) {
  const { world, props, surfaces } = createPhysics()
  const player = new PlayerController(world)
  const hands = new StickyHands(world, props, surfaces)
  let body = null
  world.forEachRigidBody((candidate) => {
    if (candidate.isKinematic()) body = candidate
  })
  assert(body)
  body.setTranslation(vector(x, 0.92, z), true)
  body.setNextKinematicTranslation(vector(x, 0.92, z))
  world.step()
  player.capturePosition()
  Object.assign(player.previousPosition, player.position)
  return {
    world, player, body, hands,
    tick(held, elevation, right = 0, forward = 0) {
      const reaction = hands.step({ held, released: 0, active: true }, player, heading(0, elevation))
      player.move({ forward, right, jump: false, sprint: false }, 0, reaction,
        hands.leftAnchor, hands.rightAnchor, elevation)
      world.step()
      player.capturePosition()
    },
  }
}

test('one-hand dynamic wall hang pulls up, swings, lowers and returns to the walking body', () => {
  for (let round = 0; round < 3; round += 1) {
    const scene = scenario(1.5, 6.9)
    const { world, body, player, hands, tick } = scene
    try {
      for (let i = 0; i < 16; i += 1) tick(1, 0.72)
      assert.equal(hands.leftAnchor?.surface.kind, 'Wall')
      assert(body.isDynamic())
      const fixedPoint = hands.leftAnchor.point.clone()
      const samples = []
      for (let i = 0; i < 110; i += 1) {
        tick(1, -0.75, i >= 67 && i < 87 ? 1 : 0)
        assert(hands.leftAnchor?.point.equals(fixedPoint))
        samples.push({ step: i, x: player.position.x, y: player.position.y, vy: player.bodyVerticalVelocity })
      }
      const raised = player.position.y
      assert(raised > 0.20)
      assert(Math.max(...samples.map((frame) => Math.abs(frame.x - 1.5))) > 0.10)
      assert(samples.every((frame) => frame.y < 1.08 && Math.abs(frame.vy) < 3.8))
      for (let i = 0; i < 66; i += 1) tick(1, 0.75)
      assert(player.position.y < raised - 0.10)
      tick(0, 0)
      assert(body.isKinematic())
      for (let i = 0; i < 70; i += 1) tick(0, 0)
      assert.equal(player.support, 'Grounded')
      trace('one-hand-wall-' + round, samples)
    } finally {
      world.free()
    }
  }
})

test('two hands hand off to a clearance-checked deck route and an overhead blocker prevents the same route', () => {
  for (const blocked of [false, true]) {
    const { world, body, player, hands, tick } = scenario(9.5, 5.76)
    try {
      if (blocked) {
        world.createCollider(RAPIER.ColliderDesc.cuboid(0.65, 0.10, 0.65).setTranslation(9.5, 2.12, 6.05))
        world.step()
      }
      for (let i = 0; i < 16; i += 1) tick(3, 0.23)
      assert(body.isDynamic())
      assert.equal(hands.occupiedHands, 3)
      const samples = []
      for (let i = 0; i < 270; i += 1) {
        tick(3, -0.88, 0, 1)
        samples.push({ step: i, y: player.position.y, z: player.position.z, dynamic: body.isDynamic(),
          stage: player.hang.pulling, grips: hands.occupiedHands })
      }
      if (blocked) {
        assert(samples.every((frame) => frame.stage !== 'Climbing' && frame.y < 0.90))
      } else {
        assert(samples.some((frame) => frame.stage === 'Climbing' && !frame.dynamic))
        assert.equal(player.support, 'On ledge')
        assert(Math.abs(player.position.y - 1.55) < 0.05)
        assert(samples.every((frame) => frame.grips === 3))
        assert(samples.slice(1).every((frame, i) => Math.abs(frame.y - samples[i].y) < 0.075))
      }
      trace('ledge-' + (blocked ? 'blocked' : 'clear'), samples)
    } finally {
      world.free()
    }
  }
})

test('higher re-grab assistance respects arm reach and clips against an intervening solid', () => {
  const { world, surfaces } = createPhysics()
  try {
    const targeting = new PropTargeting(world)
    const surface = surfaces.find((item) => item.label === 'Climbing block')
    const anchor = { surface, point: vector(13.33, 1.85, 6.6), normal: vector(0, 0, -1) }
    const origin = vector(12.67, 1.80, 5.8)
    const partner = vector(13.33, 1.80, 5.8)
    const eye = vector(13, 1.92, 5.8)
    const aim = heading(0, 0.61)
    const findHigher = () => targeting.adjacentSurface(origin, eye, aim, partner, anchor, 0.54)
    world.step()
    assert(Math.abs(findHigher()?.point.y - 2.39) < 0.01)
    origin.z = 5.3
    partner.z = 5.3
    assert.equal(findHigher(), null)
    origin.z = partner.z = 5.8
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.32, 0.15, 0.02).setTranslation(12.72, 2.22, 6.25))
    world.step()
    assert.equal(findHigher(), null)
  } finally {
    world.free()
  }
})

test('alternating independent anchors lift the capsule repeatedly and reach a second clearance-checked deck', () => {
  const { world, body, player, hands, tick } = scenario(13, 5.85)
  try {
    const front = 6.6
    const samples = []
    const advance = (frames, held, elevation, forward = 0) => {
      for (let i = 0; i < frames; i += 1) {
        tick(held, elevation, 0, forward)
        const { x, y, z } = player.position
        if (forward && i % 30 === 0) trace('deck-check', { i, y, z, phase: player.hang.ledgePhase,
          blocked: player.hang.ledgeBlocked, left: hands.leftAnchor?.point.toArray(), right: hands.rightAnchor?.point.toArray() })
        assert(Number.isFinite(x + y + z))
        if (y < 3.35) assert(z < front - 0.30, `capsule crossed face at y=${y}, z=${z}`)
        assert(player.hang.velocity.length() < 3.6)
        assert(player.hang.tension <= (player.hang.count === 2 ? 1320 : 780) + 0.001)
      }
    }
    advance(14, 1, 0.61)
    assert.equal(hands.leftAnchor?.surface.label, 'Climbing block')
    const firstHold = hands.leftAnchor
    advance(85, 1, -0.88)
    assert(body.isDynamic())
    assert(player.position.y > 0.25)
    samples.push({ cycle: 0, feet: player.position.y, left: hands.leftAnchor.point.y })
    trace('climb-cycle', samples.at(-1))
    advance(40, 1, -0.88)
    assert.equal(hands.leftAnchor, firstHold)
    assert(Math.abs(player.position.y - samples[0].feet) < 0.12, 'pulling the same anchor does not keep climbing')

    for (const [index, keep] of [1, 2, 1, 2].entries()) {
      const support = keep === 1 ? hands.leftAnchor : hands.rightAnchor
      const released = keep === 1 ? hands.rightAnchor : hands.leftAnchor
      assert(support)
      advance(1, keep, 0.61)
      assert.equal(keep === 1 ? hands.rightAnchor : hands.leftAnchor, null)
      assert.equal(keep === 1 ? hands.leftAnchor : hands.rightAnchor, support)
      advance(12, 3, 0.61)
      const newAnchor = keep === 1 ? hands.rightAnchor : hands.leftAnchor
      assert.equal(keep === 1 ? hands.leftAnchor : hands.rightAnchor, support)
      assert(newAnchor && newAnchor !== released)
      assert(newAnchor.point.y > support.point.y + (index < 3 ? 0.10 : 0.05))
      advance(90, 3, -0.88)
      samples.push({ cycle: index + 1, feet: player.position.y,
        left: hands.leftAnchor?.point.y, right: hands.rightAnchor?.point.y })
      trace('climb-cycle', { ...samples.at(-1), x: player.position.x, z: player.position.z, bias: player.hang.loadBias })
      assert(samples.at(-1).feet - samples.at(-2).feet > 0.10)
    }
    advance(290, 3, -0.88, 1)
    assert.equal(player.support, 'On ledge')
    assert(Math.abs(player.position.y - 3.4) < 0.05)
    assert.equal(hands.occupiedHands, 3)
    trace('alternating-climb', { samples, deckFeet: player.position.y })
    advance(1, 2, -0.88)
    assert.equal(hands.occupiedHands, 2)
    advance(70, 0, 0)
    assert.equal(player.support, 'Grounded')
    assert(Math.abs(player.position.y - 3.4) < 0.05)
  } finally {
    world.free()
  }
})

test('reset while suspended restores kinematic ownership and gates the still-held buttons', () => {
  const { world, body, player, hands, tick } = scenario(1.5, 6.9)
  try {
    for (let i = 0; i < 16; i += 1) tick(3, 0.72)
    for (let i = 0; i < 90; i += 1) tick(3, -0.75)
    assert(body.isDynamic())
    assert.equal(hands.occupiedHands, 3)
    hands.reset(3)
    player.reset()
    assert(body.isKinematic())
    assert.equal(hands.left.releaseSource, 'Player')
    assert.equal(hands.right.releaseSource, 'Player')
    for (let i = 0; i < 20; i += 1) tick(3, -0.75)
    assert.equal(hands.occupiedHands, 0)
    assert.equal(player.support, 'Grounded')
    assert(Math.abs(player.position.x) < 0.02 && Math.abs(player.position.z) < 0.02)
  } finally {
    world.free()
  }
})

test('arms reach both aim poles while the view stays within its pitch limits', () => {
  const { world } = createPhysics()
  try {
    world.step()
    for (const y of [-0.32, 0, 0.62, 1.55]) {
      const camera = new PerspectiveCamera()
      const orbit = new OrbitCamera()
      for (const direction of [-1, 1]) {
        orbit.look(0, direction * 10000)
        orbit.update(camera, world, vector(9.5, y, 3), STEP_SECONDS)
        const desired = orbit.aimDirection(new Vector3())
        assert(Math.abs(desired.y) > 0.997)
        // Raw aim changes on the input event. The rendered boom traverses
        // the arc between poles instead of jumping across the character.
        for (let i = 0; i < 60; i++) {
          const before = camera.getWorldDirection(new Vector3())
          orbit.update(camera, world, vector(9.5, y, 3), STEP_SECONDS)
          assert(before.angleTo(camera.getWorldDirection(new Vector3())) <= BOOM.turnRate * STEP_SECONDS + 1e-6)
          assert(camera.position.y > 0.15)
          assert(orbit.aimDirection(new Vector3()).equals(desired))
        }
        assert(orbit.aimDirection(new Vector3(), true).dot(desired) > 0.999)
        const view = camera.getWorldDirection(new Vector3())
        const degrees = Math.asin(view.y) * 180 / Math.PI
        assert(direction < 0 ? degrees > 8 && degrees < 11 : degrees > -37 && degrees < -34)
        assert(camera.position.y > 0.15)
      }
    }
  } finally {
    world.free()
  }
})

test('shoulder targets sweeping behind the torso keep the displayed arms forward and separate', () => {
  const rig = new PlaceholderRig()
  const left = rig.leftHand.parent
  const right = rig.rightHand.parent
  const torso = left.parent
  const point = new Vector3()
  for (let i = 0; i < 180; i += 1) {
    const angle = i * Math.PI / 64
    const target = vector(Math.sin(angle) * 1.6, 1.3 + Math.sin(angle * 2), Math.cos(angle) * 1.6)
    rig.poseHands(STEP_SECONDS, target, target)
    for (const [arm, hand, side] of [[left, rig.leftHand, 1], [right, rig.rightHand, -1]]) {
      torso.worldToLocal(hand.getWorldPosition(point))
      assert(point.x * side > 0.12)
      assert(point.z >= -0.002)
      assert(point.distanceTo(arm.position) <= ARM_LIMITS.maxReach + 0.001)
    }
  }
})

test('fast mouse bursts take a bounded view turn and leave no queued full rotations', t => {
  const world = createWorld()
  t.after(() => world.free())
  const camera = new PerspectiveCamera()
  const orbit = new OrbitCamera()
  const feet = vector(0, 0, 0)
  orbit.update(camera, world, feet, STEP_SECONDS)
  const originalYaw = orbit.yaw
  orbit.look(NaN, 50)
  orbit.look(50, Infinity)
  assert.equal(orbit.yaw, originalYaw)
  // Several mouse events land before a render frame, as on a slow frame
  // following a flick. Only the final view direction matters.
  for (let i = 0; i < 20; i++) orbit.look(Math.PI / .0025, 0)
  orbit.look(Math.PI / 2 / .0025, 0)
  const desired = orbit.aimDirection(new Vector3())
  let turn = 0
  for (let i = 0; i < 45; i++) {
    const previous = camera.quaternion.clone()
    orbit.update(camera, world, feet, STEP_SECONDS)
    const step = previous.angleTo(camera.quaternion)
    assert(step <= BOOM.turnRate * STEP_SECONDS + 1e-6)
    turn += step
  }
  assert(camera.getWorldDirection(new Vector3()).dot(desired) > .9999)
  assert(turn < Math.PI)

  orbit.look(-550, 300)
  orbit.update(camera, world, feet, STEP_SECONDS)
  orbit.settleLook()
  const released = camera.quaternion.clone()
  for (let i = 0; i < 60; i++) orbit.update(camera, world, feet, STEP_SECONDS)
  assert(released.angleTo(camera.quaternion) < .00001)
})

test('a mouse flick gives the same turn at different frame rates and on a diagonal', t => {
  const world = createWorld()
  t.after(() => world.free())
  world.step()
  const feet = new Vector3()
  const head = new Vector3(0, 1.43, 0)
  for (const fps of [30, 60, 120, 240]) {
    for (const dy of [0, -160]) {
      const view = new PerspectiveCamera(68, 16 / 9, .04, 90)
      const orbit = new OrbitCamera()
      orbit.update(view, world, feet, 1 / fps, head)
      const start = view.position.clone()
      // The same fast swipe, pause and reversal, split into device events.
      for (const sign of [1, -1]) {
        for (let frame = 0; frame < fps / 10; frame++) {
          for (let packet = 0; packet < 4; packet++) orbit.lookPointer(sign * 1250 / fps, sign * dy * 2.5 / fps)
          orbit.update(view, world, feet, 1 / fps, head)
          assert(Math.abs(view.rotation.y - Math.PI - orbit.controlYaw) < 1e-6)
        }
        assert(Math.abs(orbit.controlYaw - (sign === 1 ? -1.25 : 0)) < 1e-6)
        assert(Math.abs(orbit.aimPitch + .32 + (sign === 1 ? dy * .0025 : 0)) < 1e-6)
        const stopped = view.quaternion.clone()
        for (let i = 0; i < 12; i++) orbit.update(view, world, feet, 1 / fps, head)
        assert(stopped.angleTo(view.quaternion) < 1e-6)
      }
      assert(view.position.distanceTo(start) < 1e-5)
    }
  }
})

test('camera limits a flick into a right-angle corner and recovers on the way out', t => {
  const world = createWorld()
  t.after(() => world.free())
  world.createCollider(RAPIER.ColliderDesc.cuboid(.15, 2, 8).setTranslation(.6, 2, 0).setCollisionGroups(WORLD_GROUPS))
  world.createCollider(RAPIER.ColliderDesc.cuboid(8, 2, .15).setTranslation(0, 2, -.6).setCollisionGroups(WORLD_GROUPS))
  world.step()
  const view = new PerspectiveCamera(68, 16 / 9, .04, 90)
  const probe = new RAPIER.Ball(.18)
  for (const fps of [30, 60, 120]) {
    const orbit = new OrbitCamera()
    orbit.reset(Math.PI / 2)
    const feet = new Vector3()
    const head = new Vector3(0, 1.43, 0)
    orbit.update(view, world, feet, 1 / fps, head)
    const open = orbit.boomDistance
    for (let i = 0; i < fps; i++) {
      const previous = view.rotation.y
      orbit.lookPointer(480, 0)
      orbit.update(view, world, feet, 1 / fps, head)
      assert(view.rotation.y <= previous + 1e-6)
      assert(!world.intersectionWithShape(view.position, { x: 0, y: 0, z: 0, w: 1 }, probe, undefined, CAMERA_GROUPS))
    }
    const stopped = view.rotation.y
    assert(orbit.boomDistance < open - 1)
    for (let i = 0; i < fps / 2; i++) {
      orbit.update(view, world, feet, 1 / fps, head)
      assert(Math.abs(view.rotation.y - stopped) < .001)
    }
    orbit.lookPointer(-40, 0)
    orbit.update(view, world, feet, 1 / fps, head)
    assert(view.rotation.y > stopped + .015)
    const aim = orbit.aimDirection(new Vector3())
    for (let i = 0; i < fps * 4; i++) {
      const separation = Math.min(6, 3 * i / fps)
      feet.set(-separation, 0, separation)
      head.copy(feet).setY(1.43)
      const previous = view.rotation.y
      orbit.update(view, world, feet, 1 / fps, head)
      assert(Math.abs(view.rotation.y - previous) <= 5.01 / fps)
      assert(orbit.aimDirection(new Vector3()).equals(aim))
      assert.equal(view.fov, 68)
      assert(!world.intersectionWithShape(view.position, { x: 0, y: 0, z: 0, w: 1 }, probe, undefined, CAMERA_GROUPS))
    }
    assert(Math.abs(orbit.boomDistance - open) < .02)
    assert(Math.abs(view.rotation.y - Math.PI - orbit.controlYaw) < .001)
  }
})

test('camera gives a broad load room without pumping when the load swings across the boom', t => {
  const world = createWorld()
  t.after(() => world.free())
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setGravityScale(0))
  const collider = world.createCollider(RAPIER.ColliderDesc.cuboid(.8, .25, .25).setCollisionGroups(PROP_GROUPS), body)
  const load = { body, collider, span: 1.6 }
  const camera = new PerspectiveCamera(68, 16 / 9, .04, 90)
  const orbit = new OrbitCamera()
  const feet = new Vector3()
  const head = new Vector3(0, 1.43, 0)
  orbit.update(camera, world, feet, STEP_SECONDS, head)
  const aim = orbit.aimDirection(new Vector3())
  const normal = orbit.boomDistance
  for (let i = 0; i < 360; i++) {
    const carrying = i < 180
    body.setTranslation(vector(Math.sin(i * .14) * 1.6, 2.1, carrying ? -1.3 : 1.3), true)
    world.step()
    const previous = orbit.boomDistance
    orbit.advanceLook(STEP_SECONDS)
    orbit.follow(camera, world, feet, STEP_SECONDS, head, carrying ? load : null)
    assert(Math.abs(orbit.boomDistance - previous) <= .025)
    assert(carrying ? orbit.boomDistance >= previous - 1e-6 : orbit.boomDistance <= previous + .001)
    if (i === 179) assert(orbit.boomDistance > normal + .4)
    assert.equal(camera.fov, 68)
    assert(orbit.aimDirection(new Vector3()).equals(aim))
  }
  assert(Math.abs(orbit.boomDistance - normal) < .005)
})

test('a pointer burst steers the current physics tick and is consumed only once before rendering', t => {
  const world = createWorld()
  t.after(() => world.free())
  const view = new PerspectiveCamera(68, 1.6, .04, 90)
  const orbit = new OrbitCamera()
  const feet = new Vector3()
  world.step()
  orbit.update(view, world, feet, STEP_SECONDS)
  orbit.lookPointer(150, -115)
  orbit.advanceLook(STEP_SECONDS)
  const yaw = orbit.controlYaw
  const aim = orbit.aimDirection(new Vector3(), true)
  assert(yaw < 0 && aim.x < 0 && aim.y > -Math.sin(.32))
  orbit.follow(view, world, feet, STEP_SECONDS)
  assert(Math.abs(view.rotation.y - Math.PI - yaw) < 1e-6)
  orbit.update(view, world, feet, STEP_SECONDS)
  assert.equal(orbit.controlYaw, yaw)
  assert(orbit.aimDirection(new Vector3(), true).equals(aim))
})

test('walking beneath an awning changes lens clearance without moving the view angles', t => {
  const world = createWorld()
  t.after(() => world.free())
  world.createCollider(RAPIER.ColliderDesc.cuboid(9, .2, 9).setTranslation(0, -.2, 0)
    .setCollisionGroups(WORLD_GROUPS))
  world.createCollider(RAPIER.ColliderDesc.cuboid(1.6, .10, 1.8).setTranslation(3.5, 2.14, 0)
    .setCollisionGroups(WORLD_GROUPS))
  world.createCollider(RAPIER.ColliderDesc.cuboid(1.6, 1.04, .12).setTranslation(3.5, 1.04, -1.25)
    .setCollisionGroups(WORLD_GROUPS))
  world.step()
  const orbit = new OrbitCamera()
  const camera = new PerspectiveCamera()
  const feet = vector(0, 0, 0)
  orbit.look(0, 235)
  orbit.update(camera, world, feet, STEP_SECONDS)
  const initial = camera.quaternion.clone()
  const probe = new RAPIER.Ball(.17)
  const fullDistance = orbit.boomDistance
  let shortest = fullDistance
  for (let i = 0; i < 180; i++) {
    feet.x = i < 90 ? i * .063 : (180 - i) * .063
    orbit.update(camera, world, feet, STEP_SECONDS)
    assert(initial.angleTo(camera.quaternion) < .00001)
    assert(!world.intersectionWithShape(camera.position, { x: 0, y: 0, z: 0, w: 1 }, probe, undefined, CAMERA_GROUPS))
    shortest = Math.min(shortest, orbit.boomDistance)
  }
  assert(shortest < fullDistance - 2)
})

test('looking at a prop leaves the hand relaxed until its grab button is held', t => {
  const { world, props } = createPhysics()
  t.after(() => world.free())
  const crate = props.find(prop => prop.label === 'Center crate')
  crate.body.setTranslation(vector(0, .5, 1.07), true)
  world.step()
  const hands = new StickyHands(world, [crate])
  const player = { position: vector(0, 0, 0), previousPosition: vector(0, 0, 0), heading: 0 }
  const aim = heading(0, -.41)
  hands.step({ held: 0, released: 0, active: true }, player, aim)
  assert.equal(hands.left.phase, 'ready')
  assert.equal(hands.reachingPoint(1), null)
  hands.step({ held: 1, released: 0, active: true }, player, aim)
  assert(hands.reachingPoint(1))
  hands.step({ held: 0, released: 1, active: true }, player, aim)
  assert.equal(hands.reachingPoint(1), null)
})

test('live mouse bursts cannot reverse yaw, queue spins, or drive the lens into the head', t => {
  const world = createWorld()
  t.after(() => world.free())
  world.createCollider(RAPIER.ColliderDesc.cuboid(12, .15, 12).setTranslation(0, -.15, 0)
    .setCollisionGroups(WORLD_GROUPS))
  world.createCollider(RAPIER.ColliderDesc.cuboid(.6, 1.4, .18).setTranslation(0, 1.4, 1.9)
    .setCollisionGroups(WORLD_GROUPS))
  world.step()
  const orbit = new OrbitCamera(), camera = new PerspectiveCamera()
  const feet = vector(0, 0, 0)
  const head = vector(0.14, 1.56, -.10)
  orbit.reset(.7)
  for (let i = 0; i < 16; i++) orbit.lookPointer(1800, -1000)
  assert(Math.abs(orbit.yaw - .7) <= MOUSE_YAW_LEAD + 1e-8)
  orbit.reset(0)
  orbit.update(camera, world, feet, STEP_SECONDS, head)
  const start = orbit.controlYaw
  const rest = camera.quaternion.clone()
  orbit.lookPointer(1800, -1400)
  orbit.lookPointer(-1800, 1400)
  orbit.update(camera, world, feet, STEP_SECONDS, head)
  assert(rest.angleTo(camera.quaternion) < .00001)
  assert.equal(orbit.controlYaw, start)
  let previous = start
  for (let frame = 0; frame < 46; frame++) {
    // A 240 Hz mouse can deliver several coalesced deltas per render.
    for (let event = 0; event < 8; event++) orbit.lookPointer(750, frame % 2 ? 900 : -900)
    orbit.update(camera, world, feet, STEP_SECONDS, head)
    assert(orbit.controlYaw <= previous + 1e-8)
    assert(previous - orbit.controlYaw <= MOUSE_YAW_LEAD + 1e-8)
    assert(Math.abs(orbit.yaw - orbit.controlYaw) <= MOUSE_YAW_LEAD + 1e-8)
    assert(camera.position.distanceTo(head) >= .63 - 1e-6)
    previous = orbit.controlYaw
  }
  assert(orbit.controlYaw < start - 1)
  for (let frame = 0; frame < 45; frame++) orbit.update(camera, world, feet, STEP_SECONDS, head)
  assert(Math.abs(previous - orbit.controlYaw) < 1e-7)
  const settled = camera.quaternion.clone()
  for (let frame = 0; frame < 100; frame++) orbit.update(camera, world, feet, STEP_SECONDS, head)
  assert(settled.angleTo(camera.quaternion) < .001)
})

test('grounded walking steps up a low curb and respects a taller obstruction', t => {
  const world = createWorld()
  t.after(() => world.free())
  world.createCollider(RAPIER.ColliderDesc.cuboid(5, .2, 8).setTranslation(0, -.2, 0)
    .setCollisionGroups(WORLD_GROUPS))
  world.createCollider(RAPIER.ColliderDesc.cuboid(1.6, .11, 2).setTranslation(0, .11, 2.8)
    .setCollisionGroups(WORLD_GROUPS))
  world.createCollider(RAPIER.ColliderDesc.cuboid(1.6, .3, .25).setTranslation(0, .52, 3.5)
    .setCollisionGroups(WORLD_GROUPS))
  world.step()
  const player = new PlayerController(world, true, { x: 0, y: .02, z: 0, heading: 0 })
  const controls = { forward: 1, right: 0, sprint: false, jump: false }
  for (let i = 0; i < 100; i++) {
    player.move(controls, 0)
    world.step()
    player.capturePosition()
  }
  assert(Math.abs(player.position.y - .22) < .025)
  assert(player.position.z > 2 && player.position.z < 3.24)
  assert(player.grounded)
})

test('a free wrist can catch the neighbouring panel while the first wrist carries the body', t => {
  const world = createWorld()
  t.after(() => world.free())
  world.createCollider(RAPIER.ColliderDesc.cuboid(6, .2, 6).setTranslation(0, -.2, 0)
    .setCollisionGroups(WORLD_GROUPS))
  const panels = [-.5, .5].map((x, index) => ({
    label: 'Panel ' + index, kind: 'Wall', climbable: true, probeFaces: true, maxFeetY: 1.76,
    collider: world.createCollider(RAPIER.ColliderDesc.cuboid(.499, .88, .2)
      .setTranslation(x, .88, 1.1).setCollisionGroups(WORLD_GROUPS)),
  }))
  const player = new PlayerController(world, true, { x: 0, y: .015, z: .28, heading: 0 })
  const hands = new StickyHands(world, [], panels)
  const idle = { forward: 0, right: 0, sprint: false, jump: false }
  const run = (count, held, angle) => {
    for (let i = 0; i < count; i++) {
      const reaction = hands.step({ active: true, held, released: 0 }, player, heading(0, angle))
      player.move(idle, 0, reaction, hands.leftAnchor, hands.rightAnchor, 0, undefined, undefined,
        [hands.reachingPoint(1), hands.reachingPoint(2)])
      hands.rejectSurfaceGrips(player.hybrid.readRejectedGrips())
      world.step()
      player.capturePosition()
    }
  }
  world.step()
  run(26, 1, .36)
  const first = hands.leftAnchor
  assert.equal(player.supportHands, 1)
  assert.equal(first.surface, panels[1])
  run(125, 3, .92)
  assert.equal(player.supportHands, 3)
  assert.equal(hands.leftAnchor, first)
  assert.equal(hands.rightAnchor.surface, panels[0])
  assert(player.hybrid.wristError() < .01)
})
