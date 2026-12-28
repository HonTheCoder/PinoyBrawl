// Independent Three.js review. Reads the Phase 14 handoff and original traces.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { Vector3, Plane } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { mount, sample } from './replay.mjs'
import { contactStudy, showStudy } from './contact-study.mjs'
import * as nani from '../../assets-source/characters/nani_pakyaw/wardrobe.mjs'
import * as buni from '../../assets-source/characters/buni_fouler/wardrobe.mjs'
import * as nice from '../../assets-source/characters/nice_gondo/wardrobe.mjs'
const { paths, sha256 } = JSON.parse(await readFile(new URL('./integration.json', import.meta.url)))
const read = (key) => readFile(resolve(process.argv[2], key))
const roster = JSON.parse(await read('reports/roster.json'))
const mm = (x) => +(x * 1000).toFixed(6)
async function load(key) {
  const bytes = await read(key)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), roster.assetHashes[key])
  return new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
}
const base = await load('assets/characters/base-humanoid.glb')
assert.equal(sha256, roster.assetHashes['assets/characters/base-humanoid.glb'])
const fresh = () => mount(clone(base.scene), base.animations)
const source = fresh(),
  rig = fresh(),
  rest = fresh()
const actors = [{ id: 'base', rig, meshes: [rig.body], shoes: [rig.body] }]
for (const [i, f] of roster.fighters.entries()) {
  const w = [nani, buni, nice][i],
    main = await load(f.mainFile),
    extras = await load(f.extraFile)
  const slots = w.wardrobe(main.scene, extras.scene)
  const joints = Object.fromEntries(slots[w.defaultKit.body].skeleton.bones.map((b) => [b.name.slice(6), b]))
  actors.push({
    id: f.id,
    rig: { scene: main.scene, joints },
    meshes: Object.values(slots),
    shoes: f.choices.feet.map((name) => slots[name]),
  })
}
const shoes = actors.flatMap((a) =>
  a.shoes.map((mesh) => {
    const pos = mesh.geometry.attributes.position
    const ids = [[], []]
    for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getY(i)) < 1e-6) ids[pos.getX(i) > 0 ? 0 : 1].push(i)
    assert.deepEqual(
      ids.map((g) => g.length),
      [21, 21],
    )
    return { mesh, ids }
  }),
)
const vertex = (mesh, i) => mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld)
const points = (i) => shoes.flatMap(({ mesh, ids }) => ids[i].map((j) => vertex(mesh, j)))
const delta = (p, q) => Math.hypot(p.x - q.x, p.z - q.z)
const results = []
for (const path of paths) {
  const correct = contactStudy(rest)
  const wall = path.id === 'wall' ? new Plane(new Vector3(0, 0, 1), -path.wallZ) : null
  const duration = (path.rows.length - 1) * path.dt
  const contacts = path.tests.distance.contacts
  const times = new Set(Array.from({ length: Math.round(duration * 120) + 1 }, (_, k) => k / 120))
  for (const c of contacts)
    for (let k = 0; k <= 100; k++) times.add(k === 100 ? c.stop : c.start + ((c.stop - c.start) * k) / 100)
  let slip = 0,
    depth = 0,
    vertical = 0,
    baseline = 0,
    drop = 0,
    checks = 0,
    deepAt,
    wallDepth = 0
  const walls = actors.map((a) => ({ id: a.id, clearance: Infinity, meshes: a.meshes.length }))
  for (const t of [...times].sort((a, b) => a - b)) {
    const state = sample(source, path, t, 'distance')
    const frame = correct(source, { ...state, time: t, wall })
    const lower = source.joints.pelvis.position.y - frame.pos.y
    if (lower > drop) {
      drop = lower
      deepAt = t
    }
    for (const actor of actors) showStudy(actor.rig, source, frame)
    assert(rig.scene.matrixWorld.equals(source.scene.matrixWorld))
    assert(rig.joints.root.matrixWorld.equals(source.joints.root.matrixWorld))
    const feet = [points(0), points(1)]
    for (const p of feet.flat()) depth = Math.max(depth, -p.y)
    const c = contacts.find((c) => t >= c.start && t <= c.stop)
    if (c) {
      const side = c.side === 'left' ? 0 : 1
      const pts = feet[side]
      const before = source.soles[side].map((i) => source.vertex(i, new Vector3()))
      if (t === c.start) {
        c.marks = pts
        c.initial = before
      }
      for (const [j, p] of before.entries()) baseline = Math.max(baseline, delta(p, c.initial[j]))
      for (const [j, p] of pts.entries()) {
        const d = delta(p, c.marks[j])
        if (d > slip) {
          slip = d
        }
        vertical = Math.max(vertical, Math.abs(p.y))
        checks++
      }
    }
    if (wall && state.z - path.wallZ < 1.25) {
      for (let j = 0; j < source.body.geometry.attributes.position.count; j++)
        wallDepth = Math.max(wallDepth, -wall.distanceToPoint(source.vertex(j)))
      for (const [i, a] of actors.entries())
        for (const m of a.meshes) {
          const w = walls[i]
          for (let j = 0; j < m.geometry.attributes.position.count; j++) {
            const z = wall.distanceToPoint(vertex(m, j))
            if (z < w.clearance) {
              w.clearance = z
              w.mesh = m.name
              w.time = t
            }
          }
        }
    }
  }
  assert(Math.abs(mm(baseline) - path.tests.distance.worst.peakMm) < 0.001)
  const row = {
    id: path.id,
    contacts: contacts.length,
    checks,
    baselineMm: mm(baseline),
    slipMm: mm(slip),
    floorDepthMm: mm(depth),
    supportHeightErrorMm: mm(vertical),
    maxAdditionalCrouchMm: mm(drop),
    deepAt,
  }
  if (wall) {
    row.beforeWallMm = mm(wallDepth)
    assert(Math.abs(row.beforeWallMm - path.tests.distance.wallDepthMm) < 0.001)
    assert(walls.every((w) => w.clearance > 0 && Number.isFinite(w.clearance)))
  }
  if (wall) row.wall = walls.map(({ clearance, ...w }) => ({ ...w, clearanceMm: mm(clearance) }))
  console.log(JSON.stringify(row))
  results.push(row)
}
import RAPIER from '@dimforge/rapier3d-compat'
import { PlayerController } from '../../src/characters/PlayerController.ts'
import { createPhysics } from '../../src/physics/playgroundPhysics.ts'
import { runTiming } from '../../assets-source/characters/base_humanoid/animations/run.mjs'

// Reproduce the original lane fixture, preserving every offset, sample and tick.
await RAPIER.init()
function lane(yaw) {
  const { world } = createPhysics()
  try {
    const player = new PlayerController(world)
    world.step()
    const tick = (forward) => {
      player.move({ forward, right: 0, sprint: false, jump: false }, yaw, { x: 0, y: 0, z: 0 })
      world.step()
      player.capturePosition()
      return { ...player.position, heading: player.heading }
    }
    for (let k = 0; k < 60; k++) tick(0)
    for (let k = 0; k < 60; k++) tick(1)
    return Array.from({ length: 181 }, () => tick(1))
  } finally {
    world.free()
  }
}
// A separate, fixed-rate sweep with no inserted boundary samples.
const schedules = []
for (const hz of [24, 30, 60, 120, 144, 240]) {
  let drift = 0,
    drop = 0,
    depth = 0,
    largestCorrectionStep = 0,
    peakBefore = 0,
    peakAfter = 0
  for (const path of paths) {
    const solve = contactStudy(rest)
    const wall = path.id === 'wall' ? new Plane(new Vector3(0, 0, 1), -path.wallZ) : null
    const marks = new Map()
    let last, prevA, prevB
    for (let i = 0; i / hz <= path.dt * (path.rows.length - 1); i++) {
      const t = i / hz,
        state = sample(source, path, t, 'distance')
      const frame = solve(source, { ...state, time: t, wall })
      showStudy(rig, source, frame)
      drop = Math.max(drop, source.joints.pelvis.position.y - frame.pos.y)
      const residual = [],
        a = [],
        b = []
      for (const side of [0, 1]) {
        const c = path.tests.distance.contacts.find(
          (c) => t >= c.start && t <= c.stop && side === (c.side === 'left' ? 0 : 1),
        )
        const pts = rig.soles[side].map((j) => rig.vertex(j, new Vector3()))
        if (c && !marks.has(c)) marks.set(c, pts)
        for (const [j, p] of pts.entries()) {
          depth = Math.max(depth, -p.y)
          if (c) drift = Math.max(drift, delta(p, marks.get(c)[j]))
          a.push(source.vertex(rig.soles[side][j], new Vector3()))
          b.push(p)
          residual.push(p.clone().sub(a.at(-1)))
        }
      }
      if (last)
        for (let j = 0; j < last.length; j++) {
          const change = residual[j].distanceTo(last[j])
          peakBefore = Math.max(peakBefore, a[j].distanceTo(prevA[j]))
          peakAfter = Math.max(peakAfter, b[j].distanceTo(prevB[j]))
          largestCorrectionStep = Math.max(largestCorrectionStep, change)
        }
      last = residual
      prevA = a
      prevB = b
    }
    assert.equal(marks.size, path.tests.distance.contacts.length)
  }
  const row = {
    hz,
    slipMm: mm(drift),
    depthMm: mm(depth),
    maxAdditionalCrouchMm: mm(drop),
    maxChangeInSoleCorrectionMm: mm(largestCorrectionStep),
    peakSoleStepMm: [mm(peakBefore), mm(peakAfter)],
  }
  console.log(JSON.stringify(row))
  schedules.push(row)
}
const lanes = []
for (const [id, angle, expected] of [
  ['+X', Math.PI / 2, 0.65216],
  ['-X', -Math.PI / 2, 0.521984],
  ['-Z', Math.PI, 0.454378],
]) {
  const ticks = lane(angle),
    clock = [0]
  const { travel, duration, stance } = runTiming
  for (let j = 1; j < ticks.length; j++) {
    const a = ticks[j - 1],
      b = ticks[j]
    clock.push(clock.at(-1) + Math.hypot(b.x - a.x, b.z - a.z) / travel)
  }
  let before = 0,
    after = 0,
    plants = 0
  for (let j = 0; j < 16; j++) {
    const offset = j / 16
    const solve = contactStudy(rest)
    let k = 0
    for (let n = offset >= 0.5 ? -1 : 0; n / 2 + offset + stance <= clock.at(-1) + 1e-9; n++) {
      const start = n / 2 + offset,
        side = (n + 2) % 2
      const times = Array.from({ length: 101 }, (_, i) => start + (stance * i) / 100)
      times.push(...clock.filter((t) => t > start && t < start + stance))
      let marks
      for (const t of times.sort((a, b) => a - b)) {
        while (k + 2 < ticks.length && clock[k + 1] <= t) k++
        const ratio = (t - clock[k]) / (clock[k + 1] - clock[k] || 1)
        const read = (key) => ticks[k][key] * (1 - ratio) + ticks[k + 1][key] * ratio
        source.scene.position.set(read('x'), read('y'), read('z'))
        source.scene.rotation.y = read('heading')
        const cycles = t - offset + 1
        source.pose({ Run: duration * cycles }, { Run: 1 })
        showStudy(rig, source, solve(source, { cycles, mix: 1, time: t * duration }))
        const pair = [source, rig].map((r) => r.soles[side].map((i) => r.vertex(i, new Vector3())))
        marks ??= pair
        for (let i = 0; i < pair[0].length; i++) {
          before = Math.max(before, delta(pair[0][i], marks[0][i]))
          after = Math.max(after, delta(pair[1][i], marks[1][i]))
        }
      }
      plants++
    }
  }
  const row = { id, offsets: 16, plants, beforeMm: mm(before), afterMm: mm(after) }
  console.log(row)
  assert(Math.abs(row.beforeMm - expected) < 0.001)
  lanes.push(row)
}
for (const row of results) {
  assert(
    row.slipMm < 0.5 &&
      row.floorDepthMm < 0.5 &&
      row.supportHeightErrorMm < 0.5 &&
      row.maxAdditionalCrouchMm < 1,
    row.id,
  )
}
for (const row of schedules) {
  assert(row.slipMm < 0.5 && row.depthMm < 0.5 && row.maxAdditionalCrouchMm < 1, JSON.stringify(row))
  assert(row.peakSoleStepMm[1] <= row.peakSoleStepMm[0] + 0.5)
}
assert(lanes.every((r) => r.afterMm < 0.5))
if (process.argv[3])
  await writeFile(
    resolve(process.argv[3]),
    JSON.stringify({ sha256, results, schedules, lanes }, null, 2) + '\n',
  )
console.log('Contact study passed')
