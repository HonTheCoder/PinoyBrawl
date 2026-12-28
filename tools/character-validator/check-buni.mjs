import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { AnimationMixer, Vector3, Box3, Triangle, LoopOnce, Matrix4 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { shuffle } from '../../assets-source/characters/buni_fouler/signatures.mjs'
import { touches } from './contact.mjs'
import { wardrobe, choices, dress, defaultKit } from '../../assets-source/characters/buni_fouler/wardrobe.mjs'
import { colors } from '../../assets-source/characters/buni_fouler/palette.mjs'

const at = (p) => new URL(p, import.meta.url)
const json = async (p) => JSON.parse(await readFile(at(p)))
const dir = '../../apps/client/public/assets/'
const rig = await json('../../assets-source/characters/base_humanoid/rig/approved-rig.json')
const hashes = {}
async function load(path, expected) {
  const data = await readFile(at(path))
  const hash = createHash('sha256').update(data).digest('hex')
  if (expected) assert.equal(hash, expected)
  hashes[path.split('/').pop()] = hash
  return new GLTFLoader().parseAsync(Uint8Array.from(data).buffer, '')
}
const base = await load(dir + 'characters/base-humanoid.glb', rig.sha256)
const main = await load(dir + 'characters/buni-fouler/buni-fouler.glb')
const options = await load(dir + 'characters/buni-fouler/buni-options.glb')
const actions = await load(dir + 'animations/base-actions.glb', (await json('actions.json')).sha256)
const transitions = await load('transitions.glb', (await json('transitions.json')).sha256)
const scene = main.scene
assert.equal(
  new Set([...main.animations, ...actions.animations, ...transitions.animations].map((c) => c.name)).size,
  main.animations.length + actions.animations.length + transitions.animations.length,
)
const get = (name) => scene.getObjectByName(name)
for (const source of [scene, options.scene]) {
  for (const spec of [...rig.bones, ...rig.sockets]) {
    const j = source.getObjectByName(spec.name)
    assert.equal(j.parent.name, spec.parent)
    assert.deepEqual(j.position.toArray(), spec.xyz)
    assert.deepEqual(j.quaternion.toArray(), spec.xyzw)
    assert.deepEqual(j.scale.toArray(), spec.scale)
  }
  source.traverse((m) => {
    if (!m.isSkinnedMesh) return
    assert.deepEqual(
      m.skeleton.bones.map((b) => b.name),
      rig.bones.map((b) => b.name),
    )
    assert.deepEqual(m.skeleton.boneInverses, base.scene.getObjectByName('DraftBody').skeleton.boneInverses)
    assert(m.bindMatrix.equals(new Matrix4()))
  })
}
const slots = wardrobe(scene, options.scene)
const tracks = (clip) => clip.tracks.map((t) => [t.name, t.times, t.values])
for (const c of base.animations)
  assert.deepEqual(tracks(main.animations.find((k) => k.name === c.name)), tracks(c))
const clips = [...main.animations, ...actions.animations, ...transitions.animations]
assert.equal(new Set(clips.map((c) => c.name)).size, 39)
// Keep individual performance loops closed and join the reaction at the Idle seam.
for (const [name, reference] of [
  ['BuniSway', 'BuniSway'],
  ['BuniHipDance', 'BuniHipDance'],
  ['BuniStagger', 'Idle'],
  ['BuniSideLeft', 'BuniSideLeft'],
  ['BuniSideRight', 'BuniSideRight'],
  ['BuniWalk', 'BuniWalk'],
  ['BuniRun', 'BuniRun'],
]) {
  const to = clips.find((c) => c.name === reference)
  for (const track of clips.find((c) => c.name === name).tracks) {
    const n = track.getValueSize()
    const target = to.tracks.find((t) => t.name === track.name)
    for (const offset of [0, track.values.length - n]) {
      for (let i = 0; i < n; i++)
        assert(Math.abs(track.values[offset + i] - target.values[i]) < 1e-6, name + ' seam ' + track.name)
    }
  }
}
for (const gait of ['Walk', 'Run']) {
  const lower = (c) => tracks(c).filter(([n]) => /pelvis|Thigh|Shin|Foot/.test(n))
  assert.deepEqual(
    lower(clips.find((c) => c.name === 'Buni' + gait)),
    lower(clips.find((c) => c.name === gait)),
  )
}
let sets = [{}]
for (const [slot, ids] of Object.entries(choices))
  sets = sets.flatMap((set) => ids.map((id) => ({ ...set, [slot]: id })))
let budget = 0
const count = () =>
  Object.values(slots)
    .filter((m) => m.visible)
    .reduce((n, m) => n + m.geometry.index.count / 3, 0)
for (const kit of sets) {
  dress(slots, kit)
  for (const [id, m] of Object.entries(slots)) assert.equal(m.visible, kit[m.userData.slot] === id)
  budget = Math.max(budget, count())
}
for (const style of choices.headwear) {
  const bounds = new Box3().setFromObject(slots[style], true)
  assert(Math.abs(bounds.max.y - rig.heightM) < 1e-6)
}
const original = Object.values(slots).map((m) => m.geometry.attributes.color.array.slice())
for (const palette of Object.keys(colors)) dress(slots, defaultKit, palette)
dress(slots)
assert.deepEqual(
  Object.values(slots).map((m) => m.geometry.attributes.color.array),
  original,
)
const skeleton = slots.Buni.skeleton
const bounds = new Box3().setFromObject(scene, true)
assert(Math.abs(bounds.max.y - 1.8) < 1e-6 && Math.abs(bounds.min.y) < 1e-6)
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
  if (name === 'Buni') {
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
    if (name === 'Buni') role = ids[0] === byBone.draft_head ? 'Head' : bind.y < 0.51 ? 'Leg' : 'Arm'
    if (m.userData.slot === 'hands' || i >= handsStart) {
      if (name === 'Buni') role = 'Palm'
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
  const planted = ['BuniSway', 'BuniHipDance', 'BuniStagger'].includes(name)
  const lateral = name.startsWith('BuniSide')
  assert(clip.validate())
  for (const track of clip.tracks) {
    const [id, field] = track.name.split('.')
    assert(get(id)?.isBone && id !== 'draft_root')
    assert(field === 'quaternion' || (id === 'draft_pelvis' && field === 'position'))
  }
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1)
  action.clampWhenFinished = true
  action.reset().play()
  const recovery = name.startsWith('GetUp')
  const n = recovery ? 960 : lateral ? 576 : Math.ceil(clip.duration * 120)
  let low = Infinity,
    gap = -Infinity,
    plant = 0
  const starts = []
  for (let i = 0; i <= n; i++) {
    action.time = (clip.duration * i) / n
    mixer.update(0)
    scene.updateMatrixWorld(true)
    for (const [j, b] of skeleton.bones.entries())
      mats[j].multiplyMatrices(b.matrixWorld, skeleton.boneInverses[j])
    assert(get('draft_root').getWorldPosition(tmp).length() < 1e-6)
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
    low = Math.min(low, ...Object.values(pieces).map((p) => p.bounds.min.y))
    // Worst-case gap across both fists and both soles, including the other loadout.
    gap = Math.max(
      gap,
      Math.min(
        Math.max(pieces.HighTops.bounds.min.y, pieces.SlipOns.bounds.min.y),
        pieces.Palmleft.bounds.min.y,
        pieces.Palmright.bounds.min.y,
      ),
    )
    if (recovery && i % 6 !== 0) continue
    for (const [j, v] of marks.entries()) {
      tmp.copy(v.bind).applyMatrix4(mats[v.ids[0]])
      if (!i) starts.push(tmp.clone())
      if (planted) plant = Math.max(plant, tmp.distanceTo(starts[j]))
      if (lateral) {
        const lead = (name === 'BuniSideLeft') === v.bind.x > 0
        const u = i / n
        if (lead ? u >= 0.5 : u <= 0.5) {
          tmp.x += (name === 'BuniSideLeft' ? 1 : -1) * shuffle.distance * (u - (lead ? 1 : 0))
          plant = Math.max(plant, tmp.distanceTo(starts[j]))
        }
      }
    }
    if (lateral && i % 6 !== 0) continue
    for (const [id, p] of Object.entries(pieces)) {
      for (const f of p.faces) {
        const t = f.triangle
        f.box.makeEmpty().expandByPoint(t.a).expandByPoint(t.b).expandByPoint(t.c)
        const ratio = t.getArea() / f.area
        if (!(ratio > 0.08 && ratio < 3)) failures.add(name + ' stretch ' + id)
      }
      refit(p.tree)
    }
    // Check rigid hair against both sleeve variants, the pin and upper limbs.
    for (const hair of choices.headwear) {
      for (const id of ['Arm', 'BukoTee', 'CourtJersey', 'Bloom']) {
        if (intersects(pieces[hair].tree, pieces[id].tree))
          failures.add(name + ' overlap ' + hair + ' / ' + id)
      }
    }
    for (const side of ['left', 'right']) {
      const socket = get(side === 'left' ? 'LeftHandAnchor' : 'RightHandAnchor').getWorldPosition(arm)
      for (const hand of ['Palm', 'Wristbands', 'Beads']) {
        const a = pieces[hand + side]
        if (hand === 'Palm') check(a.bounds.containsPoint(socket), name + ' socket outside ' + hand)
        for (const b of [
          'BukoTee',
          'CourtJersey',
          'Head',
          ...choices.headwear,
          'Sunnies',
          'Pambahay',
          'TrackShorts',
          'Leg',
          'Bloom',
          'Palm' + (side === 'left' ? 'right' : 'left'),
        ]) {
          if (intersects(a.tree, pieces[b].tree)) failures.add(name + ' overlap ' + hand + ' / ' + b)
        }
      }
    }
  }
  check(low >= -0.0005, name + ' floor ' + mm(low))
  if (recovery) check(gap < 0.0005, name + ' gap ' + mm(gap))
  if (planted || lateral) check(plant < 0.0005, name + ' contact error ' + mm(plant))
  samples.push({
    name,
    samples: n + 1,
    minMm: mm(low),
    ...(recovery ? { gapMm: mm(gap) } : {}),
    ...(planted || lateral ? { plantMm: mm(plant) } : {}),
  })
  mixer.stopAllAction()
}
console.table(samples)
assert(!failures.size, [...failures].join(', '))
const report = {
  hashes,
  sideStep: shuffle,
  defaultTriangles: count(),
  maximumTriangles: budget,
  geometrySets: sets.length,
  colorways: Object.keys(colors),
  samples,
}
if (!process.argv.some((v) => v.startsWith('--only='))) {
  const target = '../../assets-source/characters/buni_fouler/checks.json'
  if (process.argv.includes('--report')) await writeFile(at(target), JSON.stringify(report, null, 2) + '\n')
  else assert.deepEqual(report, await json(target))
}
console.log(
  'Passed',
  samples.length,
  'clips,',
  sets.length,
  'geometry combinations,',
  count(),
  'default triangles,',
  budget,
  'maximum',
)
