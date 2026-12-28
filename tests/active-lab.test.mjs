import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import R from '@dimforge/rapier3d-compat'
import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { BOOM, OrbitCamera } from '../src/camera/OrbitCamera.ts'
import { CAMERA_RADIUS, PLAYER_GROUPS, STEP_SECONDS as dt } from '../src/physics/playgroundPhysics.ts'
import { ActiveBody } from '../src/lab/ActiveBody.ts'
import { Skin, SKIN_URL } from '../src/lab/Skin.ts'

await R.init()

function fixture(t) {
  const lab = new ActiveBody()
  t.after(() => lab.world.free())
  const pos = () => lab.pelvis.body.translation()
  const peak = { tilt: 0, gap: 0 }
  function run(count, controls = {}) {
    const input = {
      held: 0,
      yaw: 0,
      pitch: 0,
      forward: 0,
      right: 0,
      jump: false,
      sprint: false,
      reel: 0,
      ...controls,
    }
    for (let i = 0; i < count; i++) {
      lab.step(input)
      const up = new Vector3(0, 1, 0).applyQuaternion(lab.chest.body.rotation())
      peak.tilt = Math.max(peak.tilt, (Math.acos(Math.min(1, up.y)) * 180) / Math.PI)
      peak.gap = Math.max(peak.gap, lab.jointError)
      assert.ok(Number.isFinite(lab.speed) && lab.speed < 10)
    }
  }
  return { lab, pos, peak, run }
}

test('Lab | motor gait, sprint, turn, jump and regain standing balance', (t) => {
  const { lab, pos, run, peak } = fixture(t)
  assert.equal(lab.mass, 65)
  assert.ok(lab.parts.every((p) => p.body.isDynamic()))
  run(90)
  const walk = { forward: 1, yaw: Math.PI / 2 }
  run(56, walk)
  assert.ok(lab.speed > 3 && lab.speed < 4.1)
  run(60, { ...walk, sprint: true })
  assert.ok(lab.speed > 5 && pos().x > 7)
  assert.ok(peak.gap < 0.01)
  run(90)
  run(1, { jump: true })
  run(22)
  assert.ok(!lab.grounded && pos().y > 1.1)
  run(100)
  assert.ok(lab.grounded && lab.speed < 0.1 && peak.tilt < 30)
})

test('Lab | real GLB arm lengths survive independent physical reach and release', async (t) => {
  globalThis.self = globalThis
  globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} })
  const data = await readFile(SKIN_URL)
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(data).buffer, '')
  const { lab, run } = fixture(t)
  const skin = new Skin(scene, lab)
  const point = (name) => scene.getObjectByName('draft_left' + name).getWorldPosition(new Vector3())
  const lengths = () => [
    point('UpperArm').distanceTo(point('Forearm')),
    point('Forearm').distanceTo(point('Hand')),
  ]
  const bind = lengths()
  run(90)
  for (const held of [1, 3, 2, 0]) {
    run(70, { held, pitch: 0.8, yaw: 0.36 })
    skin.update(0.5)
    for (const h of lab.hands) {
      assert.equal(lab.palm(h).y > 1, !!(held & h.bit))
      assert.equal(h.grip, null)
    }
    lengths().forEach((n, i) => assert.ok(Math.abs(n - bind[i]) < 1e-5))
  }
})

test('Lab | persistent local anchors, four handoffs and load transfer while climbing', (t) => {
  const { lab, pos, run, peak } = fixture(t)
  for (const pitch of [0.8, 0.92, 1.07]) {
    lab.reset()
    run(90)
    run(75, { forward: 1, held: 1, pitch })
    run(48, { held: 1, pitch })
    assert.equal(lab.support, 1)
    const start = pos().y
    run(60, { held: 1, pitch, reel: -1 })
    assert.ok(!lab.grounded && pos().y > start + 0.2)
    for (const held of [1, 2, 1, 2]) {
      const retained = lab.hands[held - 1]
      const anchor = lab.anchor(retained)
      run(30, { held, pitch: 0.89 })
      assert.equal(lab.support, held)
      run(85, { held: 3, pitch: 0.89 })
      assert.equal(lab.support, 3)
      run(60, { held: 3, pitch: 0.89, reel: -1 })
      assert.ok(lab.anchor(retained).distanceTo(anchor) < 0.001 && lab.gripError(retained) < 0.02)
    }
    assert.ok(pos().y > start + 1)
    assert.ok(peak.tilt < 50, 'Peak tilt ' + peak.tilt)
    assert.ok(peak.gap < 0.04, 'Peak joint separation ' + peak.gap)
    run(60, { held: 3, yaw: 2, pitch: -0.8 })
    assert.equal(lab.held, 3)
    lab.reset()
    assert.equal(lab.held, 0)
  }
})

test('Lab | both box masses move, neither grants support, target removal releases joints', (t) => {
  const { lab, run } = fixture(t)
  for (const x of [3.5, -3.5]) {
    lab.reset(new Vector3(x, 0, -0.63))
    run(60)
    run(25, { held: 3, pitch: -0.57, forward: 1 })
    run(30, { held: 3, pitch: -0.57 })
    assert.equal(lab.held, 3)
    const box = lab.hands[0].grip.target
    assert.equal(box.body.mass(), x > 0 ? 8 : 24)
    run(75, { held: 3, pitch: 0.45, reel: -1 })
    assert.ok(box.body.translation().y > box.start.y + 0.08)
    assert.equal(lab.support, 0)
    run(1, { held: 3, released: 1 })
    assert.equal(lab.held, 2)
    lab.world.removeRigidBody(box.body)
    run(5, { held: 3 })
    assert.equal(lab.held, 0)
  }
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
  assert(distance >= 0.38 || camera.position.y - feet.y >= 1.92 || camera.position.y < feet.y - 0.22)
  stats.turn = Math.max(stats.turn, rotation.angleTo(camera.quaternion))
  stats.travel = Math.max(stats.travel, position.distanceTo(camera.position))
}
test('Lab | full-yaw flicks and pole changes beside the wall keep the lens clear', t => {
  const { lab } = fixture(t)
  const feet = new Vector3(0, 0, 3.74)
  const camera = new PerspectiveCamera(68, 1.6, .04, 90)
  const orbit = new OrbitCamera()
  const stats = { turn: 0, travel: 0 }
  const probe = new R.Ball(CAMERA_RADIUS)
  orbit.update(camera, lab.world, feet, dt)
  for (let frame = 0; frame < 1500; frame++) sampleFlicks(orbit, camera, lab.world, feet, frame, stats, probe)
  assert(stats.turn <= BOOM.turnRate * dt + 1e-6 && stats.travel < .6)
  t.diagnostic(JSON.stringify(stats))
})

test('Lab | loaded left, right and paired wrist joints retain anchors through flicks and active drop', t => {
  for (const held of [1, 2, 3]) {
    const { lab, run, pos } = fixture(t)
    run(90)
    run(75, { forward: 1, held, pitch: .92 })
    run(48, { held, pitch: .92 })
    run(60, { held, pitch: .92, reel: -1 })
    const anchors = lab.hands.map(h => lab.anchor(h))
    const stats = { spin: 0, wrist: 0, knee: 0 }
    for (let i = 0; i < 420; i++) {
      run(1, { held, pitch: Math.sin(i * .2), yaw: i % 40 < 20 ? Math.PI * i / 10 : -Math.PI * i / 10,
        right: Math.sin(i / 18), forward: Math.cos(i / 24), reel: Math.sign(Math.sin(i / 22)) })
      assert.equal(lab.support, held)
      for (const [index, hand] of lab.hands.entries()) {
        assert.deepEqual(lab.anchor(hand), anchors[index])
        stats.wrist = Math.max(stats.wrist, lab.gripError(hand))
      }
      for (const part of [lab.chest, lab.pelvis]) stats.spin = Math.max(stats.spin,
        new Vector3().copy(part.body.angvel()).length())
    }
    run(1)
    assert.equal(lab.held, 0)
    assert(!lab.grounded)
    for (let frame = 0; frame < 120 && !lab.grounded; frame++) {
      run(1)
      for (const leg of lab.legs) {
        assert(leg.hip.isValid() && leg.knee.isValid() && leg.ankle.isValid())
        stats.knee = Math.max(stats.knee, new Quaternion().copy(leg.thigh.body.rotation())
          .angleTo(new Quaternion().copy(leg.shin.body.rotation())))
      }
    }
    assert(lab.grounded && stats.spin < 4 && stats.knee < 1.1 && stats.wrist < .002)
    const before = pos().x
    run(40, { forward: 1, yaw: Math.PI / 2 })
    assert(pos().x > before + 0.5)
    t.diagnostic(JSON.stringify({ held, ...stats }))
  }
})
