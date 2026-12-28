// Portable integration checks. Use the packed character files and recorded data only.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { AnimationMixer, Plane, Vector3, Group } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { createVisualContacts } from './visual-contacts.ts'

const [dir, traces, report] = process.argv.slice(2)
const { paths, lanes } = JSON.parse(await readFile(traces))
const roster = JSON.parse(await readFile(resolve(dir, 'reports/roster.json')))
const mm = (v) => +(v * 1e3).toFixed(6)
async function load(path) {
  const bytes = await readFile(resolve(dir, path))
  assert.equal(createHash('sha256').update(bytes).digest('hex'), roster.assetHashes[path])
  return new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
}
const base = await load('assets/characters/base-humanoid.glb')
function meshes(scene) {
  const list = []
  scene.traverse((m) => {
    if (m.isSkinnedMesh) list.push(m)
  })
  return list
}
function mount(gltf, id) {
  const scene = clone(gltf.scene),
    parts = meshes(scene),
    layer = createVisualContacts(scene)
  const mixer = new AnimationMixer(scene)
  const action = (name) => mixer.clipAction(gltf.animations.find((a) => a.name === name)).play()
  const idle = action('Idle'),
    run = action('Run')
  const shoes = parts.flatMap((m) => {
    const ids = [[], []],
      pos = m.geometry.attributes.position
    for (let j = 0; j < pos.count; j++) if (Math.abs(pos.getY(j)) < 1e-6) ids[pos.getX(j) > 0 ? 0 : 1].push(j)
    if (!ids[0].length && !ids[1].length) return []
    assert.deepEqual(
      ids.map((a) => a.length),
      [21, 21],
    )
    return [{ m, ids }]
  })
  function points(side) {
    return shoes.flatMap(({ m, ids }) =>
      ids[side].map((i) => m.getVertexPosition(i, new Vector3()).applyMatrix4(m.matrixWorld)),
    )
  }
  function pose({ timeSeconds: t, runCycles: c, runWeight: w }) {
    idle.time = t % 3.2
    run.time = (c % 1) * 0.5
    idle.setEffectiveWeight(1 - w)
    run.setEffectiveWeight(w)
    mixer.update(0)
    scene.updateMatrixWorld(true)
  }
  function step(f, raw = false) {
    scene.position.set(f.x, f.y, f.z)
    scene.rotation.y = f.heading
    const status = layer.update(raw ? null : f, () => pose(f))
    assert.equal(status, raw ? 'bypassed' : 'applied', id + ' at ' + f.timeSeconds + ' s, ' + status)
    assert(scene.getObjectByName('draft_root').matrixWorld.equals(scene.matrixWorld))
  }
  return { id, scene, parts, layer, points, step, pose, shoes }
}
const original = mount(base, 'original'),
  actor = mount(base, 'base'),
  rosterActors = [actor]
for (const f of roster.fighters) {
  const hero = await load(f.mainFile),
    extras = await load(f.extraFile)
  const core = hero.scene.getObjectByName(f.choices.body[0])
  for (const m of meshes(extras.scene)) {
    m.bind(core.skeleton, core.bindMatrix)
    core.parent.add(m)
  }
  rosterActors.push(mount(hero, f.id))
}
assert.deepEqual(
  rosterActors.map((r) => r.shoes.length),
  [1, ...roster.fighters.map(() => 2)],
)
const horizontal = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
function frame(p, t, wall) {
  const tick = Math.min(p.rows.length - 1, t / p.dt),
    k = Math.min(p.rows.length - 2, Math.floor(tick))
  const [x, y, z, heading, distance] = p.rows[k].map((a, i) => a + (p.rows[k + 1][i] - a) * (tick - k))
  return {
    x,
    y,
    z,
    heading,
    timeSeconds: t,
    runCycles: distance / p.travel,
    groundY: 0,
    wall,
    runWeight: Math.max(0, Math.min(1, (t - p.start) / p.fade, 1 - (t - p.stop) / p.fade)),
  }
}
const routes = []
function route(p, hz, dense) {
  const test = p.tests.distance,
    actors = dense ? rosterActors : [actor]
  const wall = p.id === 'wall' ? new Plane(new Vector3(0, 0, 1), -p.wallZ) : null
  const times = new Set()
  for (let k = 0; k <= Math.round((p.rows.length - 1) * p.dt * hz); k++) times.add(k / hz)
  if (dense)
    for (const c of test.contacts)
      for (let k = 0; k <= 100; k++) times.add(k === 100 ? c.stop : c.start + ((c.stop - c.start) * k) / 100)
  const marks = new Map(),
    clearance = actors.map(() => Infinity)
  for (const a of actors) a.layer.reset()
  let slip = 0,
    depth = 0,
    baseline = 0,
    oldWall = 0,
    heights = 0,
    points = 0,
    peakAfter = 0,
    peakBefore = 0,
    last
  const v = new Vector3()
  for (const t of [...times].sort((a, b) => a - b)) {
    const f = frame(p, t, wall)
    original.step(f, true)
    for (const a of actors) a.step(f)
    const contact = test.contacts.find((c) => c.start <= t && t <= c.stop)
    const soles = []
    for (const i of [0, 1]) {
      const before = original.points(i),
        after = actors.flatMap((a) => a.points(i))
      soles.push(...before, ...after)
      for (const point of after) depth = Math.max(depth, -point.y)
      if (!contact || contact.side !== ['left', 'right'][i]) continue
      if (!marks.has(contact)) marks.set(contact, { before, after })
      const ref = marks.get(contact)
      for (const [j, point] of before.entries())
        baseline = Math.max(baseline, horizontal(point, ref.before[j]))
      for (const [j, point] of after.entries()) {
        slip = Math.max(slip, horizontal(point, ref.after[j]))
        heights = Math.max(heights, Math.abs(point.y))
        points++
      }
    }
    if (!dense && last)
      for (let j = 0; j < soles.length; j++) {
        const step = soles[j].distanceTo(last[j])
        if (j % 42 < 21) peakBefore = Math.max(peakBefore, step)
        else peakAfter = Math.max(peakAfter, step)
      }
    last = soles
    if (wall && f.z - p.wallZ < 1.25) {
      for (const [i, a] of actors.entries())
        for (const m of a.parts)
          for (let j = 0; j < m.geometry.attributes.position.count; j++)
            clearance[i] = Math.min(
              clearance[i],
              wall.distanceToPoint(m.getVertexPosition(j, v).applyMatrix4(m.matrixWorld)),
            )
      if (dense)
        for (const m of original.parts)
          for (let j = 0; j < m.geometry.attributes.position.count; j++)
            oldWall = Math.max(
              oldWall,
              -wall.distanceToPoint(m.getVertexPosition(j, v).applyMatrix4(m.matrixWorld)),
            )
    }
  }
  assert.equal(marks.size, test.contacts.length)
  assert(slip < 0.0005 && depth < 0.0005 && heights < 0.0005)
  if (dense) assert(Math.abs(mm(baseline) - test.worst.peakMm) < 0.001)
  const result = {
    path: p.id,
    hz,
    dense,
    plants: marks.size,
    points,
    beforeMm: mm(baseline),
    afterMm: mm(slip),
    floorDepthMm: mm(depth),
    verticalErrorMm: mm(heights),
  }
  if (wall) {
    if (dense) {
      assert(Math.abs(mm(oldWall) - test.wallDepthMm) < 0.001)
      result.originalWallDepthMm = mm(oldWall)
    }
    assert(clearance.every((d) => d > 0 && Number.isFinite(d)))
    result.clearanceMm = Object.fromEntries(actors.map((a, i) => [a.id, mm(clearance[i])]))
  }
  if (!dense) result.peakSoleStepMm = [mm(peakBefore), mm(peakAfter)]
  routes.push(result)
  if (dense) console.log(JSON.stringify(result))
}
const laneResults = []
if (!process.argv.includes('--quick')) {
  for (const p of paths) route(p, 120, true)
  for (const hz of [24, 30, 60, 120, 144, 240]) for (const p of paths) route(p, hz, false)

  for (const { id, ticks, baseline } of lanes) {
    const clock = [0]
    for (let j = 1; j < ticks.length; j++) clock.push(clock.at(-1) + horizontal(ticks[j], ticks[j - 1]) / 1.9)
    let before = 0,
      after = 0,
      plants = 0
    for (let offset = 0; offset < 1; offset += 1 / 16) {
      actor.layer.reset()
      let k = 0
      for (let n = offset >= 0.5 ? -1 : 0; n / 2 + offset + 0.2 <= clock.at(-1) + 1e-9; n++) {
        const start = n / 2 + offset,
          side = (n + 2) % 2
        const times = Array.from({ length: 101 }, (_, i) => start + i / 500)
        times.push(...clock.filter((t) => t > start && t < start + 0.2))
        let marks
        for (const t of times.sort((a, b) => a - b)) {
          while (k + 2 < ticks.length && clock[k + 1] <= t) k++
          const ratio = (t - clock[k]) / (clock[k + 1] - clock[k] || 1)
          const at = (key) => ticks[k][key] * (1 - ratio) + ticks[k + 1][key] * ratio
          const f = {
            x: at('x'),
            y: at('y'),
            z: at('z'),
            heading: at('heading'),
            groundY: 0,
            timeSeconds: t * 0.5,
            runCycles: t - offset + 1,
            runWeight: 1,
          }
          original.step(f, true)
          actor.step(f)
          const pair = [original.points(side), actor.points(side)]
          marks ??= pair
          for (let i = 0; i < 21; i++) {
            before = Math.max(before, horizontal(pair[0][i], marks[0][i]))
            after = Math.max(after, horizontal(pair[1][i], marks[1][i]))
          }
        }
        plants++
      }
    }
    assert(Math.abs(mm(before) - baseline) < 0.001 && after < 0.0005)
    laneResults.push({ id, plants, beforeMm: mm(before), afterMm: mm(after) })
  }
  console.log(laneResults)
}

import { makePreview } from './example.ts'
function local(scene) {
  const values = []
  scene.traverse((n) => {
    if (n.isBone || n.name.endsWith('HandAnchor'))
      values.push(n.name, ...n.position, ...n.quaternion, ...n.scale)
  })
  return values
}
const checks = []
const test = (name, check) => {
  check()
  checks.push(name)
}
const frame0 = { x: 0, y: 0, z: 0, heading: 0, timeSeconds: 0, runCycles: 0, runWeight: 1, groundY: 0 }
const front = new Plane(new Vector3(0, 0, -1), 0.4)
test('reset, idempotent playback and independent clones', () => {
  const a = mount(base),
    other = mount(base)
  const initial = local(other.scene)
  a.pose(frame0)
  const unmodified = local(a.scene)
  a.step({ ...frame0, wall: front })
  const adjusted = local(a.scene)
  assert.notDeepEqual(adjusted, unmodified)
  for (let i = 0; i < 8; i++) {
    a.step({ ...frame0, wall: front })
    assert.deepEqual(local(a.scene), adjusted)
  }
  assert.deepEqual(local(other.scene), initial)
  a.layer.reset()
  a.layer.reset()
  assert.deepEqual(local(a.scene), unmodified)
})
test('invalid data, scale and unreachable targets leave the sampled pose intact', () => {
  const a = mount(base)
  a.pose(frame0)
  const raw = local(a.scene)
  for (const key of ['timeSeconds', 'runCycles', 'groundY', 'runWeight']) {
    assert.equal(
      a.layer.update({ ...frame0, [key]: NaN }, () => a.pose(frame0)),
      'invalid-input',
    )
  }
  assert.equal(
    a.layer.update({ ...frame0, wall: new Plane(new Vector3(0, 1, 0), 1) }, () => {}),
    'invalid-input',
  )
  a.scene.scale.setScalar(2)
  assert.equal(
    a.layer.update(frame0, () => {}),
    'unsupported-transform',
  )
  a.scene.scale.setScalar(1)
  a.step(frame0)
  a.scene.position.x = 0.5
  assert.equal(
    a.layer.update({ ...frame0, timeSeconds: 0.03, wall: front }, () => a.pose(frame0)),
    'unreachable',
  )
  assert.deepEqual(local(a.scene), raw)
  a.scene.position.x = 0
  a.step(frame0)
})
test('front wall filtering and actor parent transform', () => {
  const a = mount(base),
    b = mount(base)
  a.step({ ...frame0, wall: new Plane(new Vector3(1, 0, 0), 0.35) })
  b.step(frame0)
  assert.deepEqual(local(a.scene), local(b.scene))
  a.step({ ...frame0, wall: new Plane(new Vector3(0, 0, 1), 0.35) })
  assert.deepEqual(local(a.scene), local(b.scene))
  const group = new Group()
  group.position.set(2, 1, -3)
  group.rotation.y = 0.84
  group.add(a.scene)
  group.updateMatrixWorld(true)
  const plane = front.clone().applyMatrix4(group.matrixWorld)
  a.layer.reset()
  b.layer.reset()
  for (let k = 0; k < 8; k++) {
    const f = { ...frame0, timeSeconds: k / 120, runCycles: k / 60, z: (3.8 * k) / 120 }
    assert.equal(
      a.layer.update({ ...f, groundY: 1, wall: plane }, () => {
        a.scene.position.z = f.z
        a.pose(f)
      }),
      'applied',
    )
    b.step({ ...f, wall: front })
    for (const j of b.parts[0].skeleton.bones)
      assert(j.quaternion.angleTo(a.scene.getObjectByName(j.name).quaternion) < 1e-6)
  }
})
test('teleport, time rollback, phase rewind and long pause reacquire contacts', () => {
  for (const change of [{ x: 2 }, { timeSeconds: -1 }, { runCycles: 0.005 }, { timeSeconds: 1 }]) {
    const a = mount(base),
      b = mount(base)
    a.step({ ...frame0, runCycles: 0.04 })
    const f = { ...frame0, x: 0.045, timeSeconds: 0.01, runCycles: 0.06, ...change }
    a.step(f)
    b.step(f)
    assert.deepEqual(local(a.scene), local(b.scene))
  }
})
test('missing socket rejected before playback', () => {
  const scene = clone(base.scene)
  scene.getObjectByName('RightHandAnchor').removeFromParent()
  assert.throws(() => createVisualContacts(scene), /RightHandAnchor/)
})
test('typed example and distance clock', () => {
  const scene = clone(base.scene),
    mixer = new AnimationMixer(scene)
  const clip = (name) => mixer.clipAction(base.animations.find((c) => c.name === name))
  const preview = makePreview(scene, mixer, clip('Idle'), clip('Run'))
  const a = mount(base)
  for (let i = 0; i < 120; i++) {
    scene.position.z = (3.8 * i) / 60
    const timeSeconds = i / 60
    const s = { timeSeconds, runDistanceM: scene.position.z, runWeight: 1, groundY: 0 }
    assert.equal(preview.sample(s), 'applied')
    a.step({ ...frame0, z: scene.position.z, timeSeconds, runCycles: scene.position.z / 1.9 })
    assert.deepEqual(local(scene), local(a.scene))
  }
  preview.leave()
})
// Play the complete library after leaving a wall guard. Compare every local
// transform with a clean mixer that has never used the visual layer.
const names = new Set()
const packs = await Promise.all(
  ['base-actions', 'transitions'].map((n) => load('assets/animations/' + n + '.glb')),
)
for (const f of roster.fighters) {
  const hero = await load(f.mainFile)
  const a = clone(hero.scene),
    b = clone(hero.scene),
    layer = createVisualContacts(a)
  const ma = new AnimationMixer(a),
    mb = new AnimationMixer(b)
  const idle = ma.clipAction(hero.animations.find((c) => c.name === 'Idle'))
  for (const clip of [...hero.animations, ...packs.flatMap((p) => p.animations)]) {
    names.add(clip.name)
    assert.equal(
      layer.update({ ...frame0, runWeight: 0, wall: front }, () => {
        idle.reset().play()
        ma.update(0)
      }),
      'applied',
    )
    const sample = (m) => {
      m.stopAllAction()
      m.clipAction(clip).reset().play()
      m.update(clip.duration * 0.43)
    }
    assert.equal(
      layer.update(null, () => sample(ma)),
      'bypassed',
    )
    sample(mb)
    assert.deepEqual(local(a), local(b), clip.name)
    ma.stopAllAction()
    mb.stopAllAction()
  }
}
assert.equal(names.size, roster.uniqueClips)
assert.deepEqual(names, new Set([...roster.shared, ...roster.fighters.flatMap((f) => f.signature)]))
checks.push('bypass and restoration across all ' + names.size + ' distinct clips')
console.log(checks)
if (report && report !== '--quick')
  await writeFile(report, JSON.stringify({ routes, laneResults, checks }, null, 2) + '\n')
