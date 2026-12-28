// node --experimental-strip-types tools/character-validator/check-integration.mjs --report
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { Box3, Vector3, Group } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import RAPIER from '@dimforge/rapier3d-compat'
import { PlayerController, WALK_SPEED } from '../../src/characters/PlayerController.ts'
import { PlaceholderRig } from '../../src/animation/PlaceholderRig.ts'
import { createPhysics, STEP_SECONDS as dt, FIXED_BOXES } from '../../src/physics/playgroundPhysics.ts'
import { runTiming } from '../../assets-source/characters/base_humanoid/animations/run.mjs'
import { createDraftHumanoid } from '../../assets-source/characters/base_humanoid/rig/draft-rig.mjs'
import { mount, sample } from './replay.mjs'

const bytes = await readFile(
  new URL('../../apps/client/public/assets/characters/base-humanoid.glb', import.meta.url),
)
const sha256 = createHash('sha256').update(bytes).digest('hex')
const expected = JSON.parse(
  await readFile(
    new URL('../../assets-source/characters/base_humanoid/handoff/asset-checks.json', import.meta.url),
  ),
)
assert.equal(sha256, expected.handoff.sha256)
const { scene, animations } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
const rig = mount(scene, animations)
const { regions, body: sourceBody } = createDraftHumanoid()
assert.deepEqual(sourceBody.geometry.attributes.position.array, rig.body.geometry.attributes.position.array)
assert.deepEqual(
  rig.soles.map((ids) => ids.length),
  [21, 21],
)
assert.equal(runTiming.travel / runTiming.duration, WALK_SPEED)
const round = (x) => Number(x.toFixed(6))
const xyz = (v) => v.toArray().map(round)
const worldPoint = (o) => o.getWorldPosition(new Vector3())
const mm = (n) => Number((n * 1000).toFixed(4))
const rest = new Box3().setFromObject(scene, true)
assert(Math.abs(rest.min.y) < 1e-6 && Math.abs(rest.max.y - 1.8) < 1e-5)
const placeholder = new PlaceholderRig()
const sides = ['left', 'right']
const grips = sides.map((side) => {
  const socket = rig.sockets[side],
    other = placeholder[side + 'Hand']
  assert.equal(socket.name, other.name)
  assert.equal(socket.parent, rig.joints[side + 'Hand'])
  const p = worldPoint(socket),
    q = worldPoint(other)
  return {
    side,
    local: xyz(socket.position),
    rest: xyz(p),
    placeholder: xyz(q),
    differenceMm: mm(p.distanceTo(q)),
  }
})
// Rigid one-hand test objects and a reference clone in the bind coordinate system.
// A two-hand hold needs constant spacing. Measure how far free swings depart from it.
const reference = mount(clone(scene), animations)
const tips = sides.map((side) => {
  const tip = new Group()
  tip.position.set(0, 0, 0.12)
  rig.sockets[side].add(tip)
  return tip
})
const spans = []
for (const clip of animations) {
  let min = Infinity,
    max = 0
  for (let i = 0; i <= 240; i++) {
    const time = (i * clip.duration) / 240
    const values = { [clip.name]: time },
      weight = { [clip.name]: 1 }
    reference.pose(values, weight)
    scene.position.set(2.2, -0.25, -4.3)
    scene.rotation.y = (2 * Math.PI * i) / 240
    rig.pose(values, weight)
    for (const [j, side] of sides.entries()) {
      const socket = reference.sockets[side]
      const expectedTip = scene.localToWorld(socket.localToWorld(new Vector3(0, 0, 0.12)))
      assert(expectedTip.distanceTo(worldPoint(tips[j])) < 1e-6)
    }
    const width = worldPoint(rig.sockets.left).distanceTo(worldPoint(rig.sockets.right))
    min = Math.min(min, width)
    max = Math.max(max, width)
  }
  spans.push({ clip: clip.name, minM: round(min), maxM: round(max) })
}
scene.position.set(0, 0, 0)
scene.rotation.y = 0
const floor = () => Math.min(...rig.soles.flat().map((id) => rig.vertex(id).y))
// Independent linear fades. Sweep both clips' start phases in both directions.
const fades = []
for (const name of ['Idle', 'Walk']) {
  for (const [from, to] of [
    [name, 'Run'],
    ['Run', name],
  ]) {
    for (const seconds of [0.1, 0.2, 0.3]) {
      let min = Infinity,
        worst
      for (let a = 0; a < 8; a++)
        for (let b = 0; b < 16; b++) {
          const times = {
            [name]: (animations.find((c) => c.name === name).duration * a) / 8,
            Run: (runTiming.duration * b) / 16,
          }
          for (let k = 0; k <= 48; k++) {
            const t = (seconds * k) / 48
            rig.pose({ [from]: times[from] + t, [to]: times[to] + t }, { [from]: 1 - k / 48, [to]: k / 48 })
            const y = floor()
            assert(Number.isFinite(y))
            if (y < min) {
              min = y
              worst = { otherPhase: a / 8, runPhase: b / 16, at: round(t) }
            }
          }
        }
      // Compare with a concrete same-foot mid-plant at the blend midpoint.
      // Idle holds both feet. Try both sides and eight independent Idle offsets.
      let aligned = Infinity
      for (const side of [0, 0.5])
        for (let i = 0; i < (name === 'Idle' ? 8 : 1); i++) {
          for (let k = 0; k <= 48; k++) {
            const t = seconds * (k / 48 - 0.5)
            rig.pose(
              {
                Idle: 3.2 * (1 + i / 8) + t,
                Walk: 0.96 * (1 + side) + 0.27 + t,
                Run: 0.5 * (1 + side) + 0.05 + t,
              },
              { [from]: 1 - k / 48, [to]: k / 48 },
            )
            aligned = Math.min(aligned, floor())
          }
        }
      fades.push({
        from,
        to,
        seconds,
        alignedMm: mm(Math.max(0, -aligned)),
        penetrationMm: mm(Math.max(0, -min)),
        ...worst,
      })
    }
  }
}
console.table(grips)
console.table(spans)
console.table(fades)

await RAPIER.init()
assert.equal(dt, 1 / 60)
const wall = FIXED_BOXES.find((box) => box.position[2] < -15)
const wallZ = wall.position[2] + wall.size[2] / 2
function record(id, label, change) {
  const { world } = createPhysics()
  try {
    const player = new PlayerController(world)
    world.step()
    function step(forward, yaw = Math.PI) {
      player.move({ forward, right: 0, sprint: false, jump: false }, yaw, { x: 0, y: 0, z: 0 })
      world.step()
      player.capturePosition()
    }
    // Approach an empty lane to settle the initial heading before recording.
    for (let i = 0; i < 60; i++) step(0)
    for (let i = 0; i < 45; i++) step(1)
    for (let i = 0; i < 45; i++) step(0)
    const rows = []
    const start = 0.5
    const release = id === 'wall' ? 5.75 : 3
    let distance = 0,
      wallHit = null
    const first = player.position.z
    for (let k = 0; k <= Math.round((release + 1) * 60); k++) {
      const t = k * dt
      if (k > 0) step(t > start && t <= release ? 1 : 0, t > 1.75 ? change : Math.PI)
      const { x, y, z } = player.position
      if (k > 0) distance += Math.hypot(x - rows.at(-1)[0], z - rows.at(-1)[2])
      assert(player.grounded)
      assert(z >= wallZ)
      if (id === 'wall' && wallHit === null && z - wallZ < 0.345) wallHit = t
      rows.push([x, y, z, player.heading, distance, player.speed])
    }
    if (id === 'wall') assert(wallHit > start && wallHit < release)
    assert(player.speed < 0.01)
    if (id === 'turn') assert(player.position.x > 3)
    if (id === 'reverse') assert(player.position.z > first - 1)
    if (id === 'straight') assert(player.position.z < first - 8)
    return {
      id,
      label,
      dt,
      start,
      stop: wallHit ?? release,
      release,
      wallZ,
      fade: 0.2,
      duration: runTiming.duration,
      travel: runTiming.travel,
      rows,
    }
  } finally {
    world.free()
  }
}
const paths = [
  record('straight', 'Start and stop', Math.PI),
  record('turn', '90° turn', Math.PI / 2),
  record('reverse', '180° reversal', 0),
  record('wall', 'Wall stop', Math.PI),
]

function evaluate(path, clock) {
  const duration = (path.rows.length - 1) * dt
  let min = Infinity,
    maxHeading = 0,
    wallDepth = 0,
    wallAt = 0,
    wallVertex = null,
    restDepth = 0
  const up = new Vector3(0, 1, 0)
  for (let k = 0; k <= Math.round(duration * 120); k++) {
    const s = sample(rig, path, k / 120, clock)
    const root = rig.joints.root
    assert(worldPoint(root).distanceTo(scene.position) < 1e-6)
    const forward = root.getWorldDirection(new Vector3())
    assert(forward.distanceTo(new Vector3(0, 0, 1).applyAxisAngle(up, s.heading)) < 1e-6)
    if (path.id === 'wall' && s.z - path.wallZ < 1) {
      for (let j = 0; j < rig.body.geometry.attributes.position.count; j++) {
        const depth = path.wallZ - rig.vertex(j).z
        if (k === Math.round(duration * 120)) restDepth = Math.max(depth, restDepth)
        if (depth > wallDepth) {
          wallDepth = depth
          wallAt = k / 120
          wallVertex = j
        }
      }
    }
    min = Math.min(min, floor())
    if (s.speed > 0.2) {
      const i = Math.max(1, Math.ceil(k / 2))
      const a = path.rows[i - 1],
        b = path.rows[i]
      const movement = new Vector3(b[0] - a[0], 0, b[2] - a[2])
      if (movement.length() > 0.003) maxHeading = Math.max(maxHeading, forward.angleTo(movement))
    }
  }
  // Solve exact contact boundaries on the piecewise linear trace. Sample
  // intermediates and every tick, excluding contacts cut off by the fades.
  const cycleAt = (t) => sample(rig, path, t, clock).cycles
  const begin = path.start + path.fade,
    end = path.stop
  const lo = cycleAt(begin),
    hi = cycleAt(end)
  function instant(cycle) {
    let low = begin,
      high = end
    for (let k = 0; k < 40; k++) {
      const mid = (low + high) / 2
      if (cycleAt(mid) < cycle) low = mid
      else high = mid
    }
    return high
  }
  const contacts = []
  for (let n = Math.ceil(lo * 2); n / 2 + runTiming.stance <= hi; n++) {
    const start = instant(n / 2),
      stop = instant(n / 2 + runTiming.stance)
    const ids = rig.soles[n % 2]
    sample(rig, path, start, clock)
    const marks = ids.map((i) => rig.vertex(i, new Vector3()))
    const times = Array.from({ length: 101 }, (_, i) => start + ((stop - start) * i) / 100)
    for (let j = Math.ceil(start / dt); j * dt < stop; j++) times.push(j * dt)
    let peak = -1,
      at,
      mark,
      point,
      vertexId
    for (const t of times) {
      const s = sample(rig, path, t, clock)
      assert(s.mix > 0.99999)
      for (const [k, index] of ids.entries()) {
        const p = rig.vertex(index),
          origin = marks[k]
        const slip = Math.hypot(p.x - origin.x, p.z - origin.z)
        if (slip > peak) {
          peak = slip
          at = t
          mark = xyz(origin)
          point = xyz(p)
          vertexId = index
        }
      }
    }
    contacts.push({ side: sides[n % 2], mark, point, vertexId, start, stop, at, peakMm: mm(peak) })
  }
  assert(contacts.length >= 6)
  const worst = contacts.reduce((a, b) => (a.peakMm > b.peakMm ? a : b))
  const hit = wallVertex === null ? null : regions.find((r) => wallVertex >= r.start && wallVertex < r.end)
  return {
    clock,
    contacts,
    worst,
    wallDepthMm: mm(wallDepth),
    wallAt,
    wallVertex,
    wallPart: hit?.role,
    finalDepthMm: mm(restDepth),
    penetrationMm: mm(Math.max(0, -min)),
    maxHeadingLagDeg: round((maxHeading * 180) / Math.PI),
  }
}
for (const path of paths) {
  path.tests = Object.fromEntries(['distance', 'elapsed'].map((clock) => [clock, evaluate(path, clock)]))
  console.log(
    path.id,
    ...Object.values(path.tests).map((r) => [
      r.clock,
      r.worst.peakMm,
      r.penetrationMm,
      r.maxHeadingLagDeg,
      r.wallDepthMm,
    ]),
  )
}
const result = { sha256, grips, spans, fades, paths }
for (const path of paths)
  for (const test of Object.values(path.tests)) {
    const w = test.worst
    sample(rig, path, w.start, test.clock)
    assert(rig.vertex(w.vertexId).distanceTo(new Vector3(...w.mark)) < 0.000002)
    sample(rig, path, w.at, test.clock)
    assert(rig.vertex(w.vertexId).distanceTo(new Vector3(...w.point)) < 0.000002)
  }
assert(paths[0].tests.distance.worst.peakMm < 0.5)
assert(paths[0].tests.distance.worst.peakMm < paths[0].tests.elapsed.worst.peakMm)
if (process.argv.includes('--report'))
  await writeFile(new URL('./integration.json', import.meta.url), JSON.stringify(result) + '\n')
