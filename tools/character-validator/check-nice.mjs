import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { AnimationMixer, Vector3, Box3, Triangle, LoopOnce, Matrix4 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { touches } from './contact.mjs'
import { makeFighter } from '../../assets-source/characters/nice_gondo/fighter.mjs'
import { choices, defaultKit, dress, palettes } from '../../assets-source/characters/nice_gondo/wardrobe.mjs'
import { signatures, cues } from '../../assets-source/characters/nice_gondo/signatures.mjs'
const at = (p) => new URL(p, import.meta.url)
const json = async (p) => JSON.parse(await readFile(at(p)))
const dir = '../../apps/client/public/assets/'
const rig = await json('../../assets-source/characters/base_humanoid/rig/approved-rig.json')

async function load(path, expected) {
  const data = await readFile(at(path))
  const hash = createHash('sha256').update(data).digest('hex')
  if (expected) assert.equal(hash, expected)

  return new GLTFLoader().parseAsync(Uint8Array.from(data).buffer, '')
}
const base = await load(dir + 'characters/base-humanoid.glb', rig.sha256)
const actions = await load(dir + 'animations/base-actions.glb', (await json('actions.json')).sha256)
const transitions = await load('transitions.glb', (await json('transitions.json')).sha256)
const rigged = makeFighter()
const { root: scene, slots, skeleton } = rigged
const clips = [...base.animations, ...actions.animations, ...transitions.animations]
assert.equal(new Set(clips.map((c) => c.name)).size, 32)
clips.push(...signatures(rigged, base.animations))
assert.equal(new Set(clips.map((c) => c.name)).size, 36)
const get = (name) => scene.getObjectByName(name)
for (const spec of [...rig.bones, ...rig.sockets]) {
  const j = get(spec.name)
  assert.equal(j.parent.name, spec.parent)
  assert.deepEqual(j.position.toArray(), spec.xyz)
  assert.deepEqual(j.quaternion.toArray(), spec.xyzw)
  assert.deepEqual(j.scale.toArray(), spec.scale)
}
assert.deepEqual(
  skeleton.bones.map((b) => b.name),
  rig.bones.map((b) => b.name),
)
const approved = base.scene.getObjectByName('DraftBody').skeleton
for (const [i, inv] of skeleton.boneInverses.entries()) {
  const reference = approved.boneInverses[i].elements
  assert(inv.elements.every((n, j) => Math.abs(n - reference[j]) < 1e-6))
}
for (const m of Object.values(slots)) {
  assert.equal(m.skeleton, skeleton)
  assert(m.bindMatrix.equals(new Matrix4()))
}
const bounds = new Box3().setFromObject(scene, true)
assert(Math.abs(bounds.max.y - 1.8) < 1e-6 && Math.abs(bounds.min.y) < 1e-6)
assert.equal(Object.keys(slots).length, 13)
for (const name of choices.headwear)
  assert(Math.abs(new Box3().setFromObject(slots[name], true).max.y - 1.8) < 1e-6)
const ids = new Set(),
  looks = new Set(),
  rows = []
const before = Object.values(slots).map((m) => m.geometry.attributes.color.array.slice())
for (let mask = 0; mask < 128; mask++) {
  const kit = { ...defaultKit }
  Object.keys(kit)
    .slice(1)
    .forEach((slot, i) => (kit[slot] = choices[slot][(mask >> i) & 1]))
  for (const palette of Object.keys(palettes)) {
    dress(slots, kit, palette)
    const active = Object.values(slots).filter((m) => m.visible)
    const names = active.map((m) => m.name).sort()
    assert.deepEqual(names, Object.values(kit).filter(Boolean).sort())
    ids.add(names.join(','))
    const digest = createHash('sha256')
    for (const m of active) digest.update(m.name).update(m.geometry.attributes.color.array)
    looks.add(digest.digest('hex'))
    assert.deepEqual(slots.Nice.geometry.attributes.color.array, before[0])
    rows.push(active.reduce((n, m) => n + m.geometry.index.count / 3, 0))
  }
}
dress(slots)
assert.deepEqual(
  Object.values(slots).map((m) => m.geometry.attributes.color.array),
  before,
)
assert.equal(ids.size, 128)
assert.equal(looks.size, 512)
console.log('Verified', looks.size, 'looks, triangles', Math.min(...rows), Math.max(...rows))
assert.equal(new Set(Object.values(slots).map((m) => m.material)).size, 1)
const pieces = {}
const byBone = Object.fromEntries(skeleton.bones.map((b, i) => [b.name, i]))
// Separate the head and both fists for exact triangle contact tests.
function part(id) {
  return (pieces[id] ??= { bounds: new Box3(), faces: [], points: [] })
}
const vertices = []
const soles = {}
for (const [name, m] of Object.entries(slots)) {
  const { position, skinIndex, skinWeight } = m.geometry.attributes
  // The merged body orders shared limbs, portrait, and finally fists.
  // The wrist end of each forearm also has full hand weight.
  let handsStart = position.count
  if (name === 'Nice') {
    while (handsStart > 0 && skinIndex.getX(handsStart - 1) !== byBone.draft_head) handsStart--
    assert(handsStart > 0 && handsStart < position.count)
  }
  const local = []
  for (let i = 0; i < position.count; i++) {
    const bind = new Vector3().fromBufferAttribute(position, i)
    const ids = [],
      weights = []
    for (let j = 0; j < 4; j++) {
      const w = skinWeight.getComponent(i, j)
      if (w > 0) {
        ids.push(skinIndex.getComponent(i, j))
        weights.push(w)
      }
    }
    assert(Math.abs(weights.reduce((a, b) => a + b, 0) - 1) < 1e-6)
    let role = name
    if (name === 'Nice') role = ids[0] === byBone.draft_head ? 'Head' : 'Arm'
    if (m.userData.slot === 'hands' || i >= handsStart) {
      if (name === 'Nice') role = 'Palm'
      const side = bind.x > 0 ? 'left' : 'right'
      assert.deepEqual(ids, [byBone['draft_' + side + 'Hand']])
      role += side
    }
    const p = bind.clone()
    const target = part(role)
    target.points.push(p)
    if (m.userData.slot === 'feet' && bind.y === 0) (soles[name] ??= []).push({ ids, weights, bind })
    const record = { p, bind, ids, weights, target }
    vertices.push(record)
    local.push(record)
  }
  const ix = m.geometry.index.array
  for (let i = 0; i < ix.length; i += 3) {
    const [a, b, c] = [local[ix[i]], local[ix[i + 1]], local[ix[i + 2]]]
    assert(a.target === b.target && b.target === c.target, name + ' mixed skin region')
    const triangle = new Triangle(a.p, b.p, c.p)
    const area = triangle.getArea()
    assert(area > 1e-12, name + ' degenerate face')
    a.target.faces.push({ triangle, box: new Box3(), area })
  }
}
// Partition nearby faces once. Only overlapping leaf boxes need triangle tests.
function partition(faces) {
  const bounds = new Box3()
  if (faces.length <= 24) return { bounds, faces }
  for (const f of faces) bounds.expandByPoint(f.triangle.a)
  const extent = bounds.getSize(new Vector3())
  const axis = extent.x > extent.y && extent.x > extent.z ? 'x' : extent.y > extent.z ? 'y' : 'z'
  faces.sort((a, b) => a.triangle.a[axis] - b.triangle.a[axis])
  const mid = Math.floor(faces.length / 2)
  return { bounds, left: partition(faces.slice(0, mid)), right: partition(faces.slice(mid)) }
}
function refit(node) {
  if (!node.faces) {
    node.bounds.copy(refit(node.left)).union(refit(node.right))
  } else {
    node.bounds.makeEmpty()
    for (const f of node.faces) node.bounds.union(f.box)
  }
  return node.bounds
}
function intersects(a, b) {
  if (!a.bounds.intersectsBox(b.bounds)) return false
  if (!a.faces) return intersects(b, a.left) || intersects(b, a.right)
  if (!b.faces) return intersects(a, b.left) || intersects(a, b.right)
  return touches(a, b)
}
for (const p of Object.values(pieces)) p.tree = partition(p.faces.slice())
const reference = base.scene.getObjectByName('DraftBody').geometry.attributes
const marks = []
for (let i = 0; i < reference.position.count; i++)
  if (reference.position.getY(i) === 0)
    marks.push({
      bind: new Vector3().fromBufferAttribute(reference.position, i),
      ids: [reference.skinIndex.getX(i)],
      weights: [1],
    })
assert.equal(marks.length, 42)
assert.equal(Object.keys(soles).length, 2)
for (const group of Object.values(soles)) assert.deepEqual(group, marks)
const mats = skeleton.bones.map(() => new Matrix4())
const tmp = new Vector3(),
  arm = new Vector3()
const mixer = new AnimationMixer(scene)
const failures = new Set()
const check = (condition, msg) => {
  if (!condition) failures.add(msg)
}
const samples = []
const mm = (n) => +(1000 * n).toFixed(5)
for (const clip of clips) {
  const name = clip.name
  const only = process.argv.find((v) => v.startsWith('--only='))
  if (only && !only.slice(7).split(',').includes(name)) continue
  assert(clip.validate())
  const cue = cues[name]
  if (cue) {
    const idle = base.animations.find((c) => c.name === 'Idle')
    assert.equal(clip.tracks.length, idle.tracks.length)
    for (const track of clip.tracks) {
      const src = idle.tracks.find((t) => t.name === track.name)
      const k = src.getValueSize()
      for (const offset of [0, track.values.length - k])
        for (let j = 0; j < k; j++)
          assert(Math.abs(track.values[offset + j] - src.values[j]) < 1e-6, name + ' Idle seam ' + track.name)
    }
  }
  let drift = 0,
    apex = 0,
    peakY = 0
  const worst = (msg) => {
    if (!failures.has(msg)) console.log(msg, action.time)
    failures.add(msg)
  }
  for (const track of clip.tracks) {
    const [id, field] = track.name.split('.')
    assert(get(id)?.isBone && id !== 'draft_root')
    assert(field === 'quaternion' || (id === 'draft_pelvis' && field === 'position'))
  }
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1)
  action.clampWhenFinished = true
  action.reset().play()
  const recovery = name.startsWith('GetUp')
  const n = process.argv.includes('--quick') ? 20 : recovery ? 960 : Math.ceil(clip.duration * 120)
  let radius = 0,
    low = Infinity,
    gap = -Infinity

  for (let i = 0; i <= n; i++) {
    action.time = (clip.duration * i) / n
    mixer.update(0)
    scene.updateMatrixWorld(true)
    for (const [j, b] of skeleton.bones.entries())
      mats[j].multiplyMatrices(b.matrixWorld, skeleton.boneInverses[j])
    assert(get('draft_root').getWorldPosition(tmp).length() < 1e-6)
    if (cue) {
      const t = action.time
      for (const { bind, ids } of marks) {
        const events = cue.windows[bind.x > 0 ? 0 : 1]
        if (events.some(([a, b]) => a < t && t < b)) continue
        let z = 0
        for (const [, end, target = 0] of events) if (t >= end) z = target
        const delta = tmp.copy(bind).applyMatrix4(mats[ids[0]]).sub(bind)
        delta.z -= z
        drift = Math.max(drift, delta.length())
      }
    }
    for (const p of Object.values(pieces)) p.bounds.makeEmpty()
    for (const { p, bind, ids, weights, target } of vertices) {
      p.copy(bind).applyMatrix4(mats[ids[0]])
      if (ids.length > 1) {
        p.multiplyScalar(weights[0])
        for (let k = 1; k < ids.length; k++)
          p.addScaledVector(tmp.copy(bind).applyMatrix4(mats[ids[k]]), weights[k])
      }
      target.bounds.expandByPoint(p)
    }
    if (cue) {
      const ground = pieces.HorseshoeCourts.bounds.min.y
      apex = Math.max(apex, ground)
      for (const p of Object.values(pieces)) peakY = Math.max(peakY, p.bounds.max.y)
      if (name !== 'NiceHop' || action.time <= 0.38 || action.time >= 0.66)
        check(ground < 0.0005, name + ' missing ground support')
    }
    low = Math.min(low, ...Object.values(pieces).map((p) => p.bounds.min.y))
    for (const p of Object.values(pieces))
      radius = Math.max(
        radius,
        Math.abs(p.bounds.min.z),
        Math.abs(p.bounds.max.z),
        Math.abs(p.bounds.min.x),
        Math.abs(p.bounds.max.x),
      )
    gap = Math.max(
      gap,
      Math.min(
        Math.max(pieces.HorseshoeCourts.bounds.min.y, pieces.StarBoots.bounds.min.y),
        pieces.Palmleft.bounds.min.y,
        pieces.Palmright.bounds.min.y,
      ),
    )

    for (const [id, p] of Object.entries(pieces)) {
      for (const f of p.faces) {
        const t = f.triangle
        f.box.makeEmpty().expandByPoint(t.a).expandByPoint(t.b).expandByPoint(t.c)
        const ratio = t.getArea() / f.area
        if (!(ratio > 0.08 && ratio < 3)) failures.add(name + ' stretch ' + id)
      }
      refit(p.tree)
    }
    for (const headdress of [...choices.headwear, 'CatEyes'])
      for (const id of ['Arm', ...choices.top, 'StarPin']) {
        if (intersects(pieces[headdress].tree, pieces[id].tree)) worst(name + ' ' + headdress + ' / ' + id)
      }
    for (const side of ['left', 'right']) {
      const socket = get(side === 'left' ? 'LeftHandAnchor' : 'RightHandAnchor').getWorldPosition(arm)
      check(pieces['Palm' + side].bounds.containsPoint(socket), name + ' anchor')
      for (const hand of ['Palm', ...choices.hands]) {
        const a = pieces[hand + side]
        for (const id of [
          ...choices.top,
          'Head',
          ...choices.headwear,
          'CatEyes',
          ...choices.bottom,
          'StarPin',
          side === 'left' ? 'Palmright' : 'Palmleft',
        ]) {
          if (intersects(a.tree, pieces[id].tree)) worst(name + ' ' + hand + ' / ' + id)
        }
      }
    }
  }
  if (cue) {
    check(drift < 0.0005, name + ' sole drift ' + mm(drift))
    if (name === 'NiceHop') check(apex > 0.09 && apex < 0.16, name + ' hop clearance ' + mm(apex))
  }
  check(low >= -0.0005, name + ' floor ' + mm(low))
  if (recovery) check(gap < 0.0005, name + ' gap ' + mm(gap))
  samples.push({
    name,
    radius: radius.toFixed(2),
    samples: n + 1,
    minMm: mm(low),
    ...(cue ? { plantDriftMm: mm(drift), airMm: mm(apex), heightM: +peakY.toFixed(3) } : {}),
    ...(recovery ? { gapMm: mm(gap) } : {}),
  })
  mixer.stopAllAction()
}
if (!process.argv.includes('--quick')) console.table(samples)
assert(!failures.size, [...failures].join(', '))
console.log(
  'Passed',
  samples.length,
  'clips,',
  samples.reduce((s, c) => s + c.samples, 0),
  'poses,',
  marks.length,
  'sole contacts',
)
if (process.argv.includes('--report')) {
  assert.equal(samples.length, 36)
  assert(!process.argv.includes('--quick'))
  await writeFile(
    at('../../assets-source/characters/nice_gondo/checks.json'),
    JSON.stringify(
      {
        geometrySets: ids.size,
        looks: looks.size,
        minTriangles: Math.min(...rows),
        maxTriangles: Math.max(...rows),
        soleContacts: marks.length,
        samples,
      },
      null,
      2,
    ) + '\n',
  )
}
