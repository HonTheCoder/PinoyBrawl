import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { AnimationMixer, Vector3, Box3, Triangle, LoopOnce, Matrix4 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { touches } from './contact.mjs'
import { wardrobe, choices, dress, defaultKit } from '../../assets-source/characters/nani_pakyaw/wardrobe.mjs'
import { colors } from '../../assets-source/characters/nani_pakyaw/palette.mjs'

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
const main = await load(dir + 'characters/nani-pakyaw/nani-pakyaw.glb')
const options = await load(dir + 'characters/nani-pakyaw/nani-options.glb')
const actions = await load(dir + 'animations/base-actions.glb', (await json('actions.json')).sha256)
const transitions = await load('transitions.glb', (await json('transitions.json')).sha256)
const scene = main.scene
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
assert.equal(new Set(clips.map((c) => c.name)).size, 36)
// The shadowboxing performance joins the bounce. Both celebrations join the shared Idle seam.
for (const [name, reference] of [
  ['NaniBounce', 'NaniBounce'],
  ['NaniShadowbox', 'NaniBounce'],
  ['NaniSalute', 'Idle'],
  ['NaniCloseCall', 'Idle'],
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
const original = Object.values(slots).map((m) => m.geometry.attributes.color.array.slice())
for (const palette of Object.keys(colors)) dress(slots, defaultKit, palette)
dress(slots)
assert.deepEqual(
  Object.values(slots).map((m) => m.geometry.attributes.color.array),
  original,
)
const skeleton = slots.Nani.skeleton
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
    if (name === 'Nani') role = ids[0] === byBone.draft_head ? 'Head' : bind.y < 0.51 ? 'Leg' : 'Arm'
    if (m.userData.slot === 'hands') {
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
    assert(a.target === b.target && b.target === c.target)
    const triangle = new Triangle(a.p, b.p, c.p)
    const area = triangle.getArea()
    assert(area > 1e-12, name + ' degenerate face')
    a.target.faces.push({ triangle, box: new Box3(), area })
  }
}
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
  if (process.argv.includes('--quick') && !name.startsWith('Nani')) continue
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
  const n = recovery ? 960 : Math.ceil(clip.duration * 60)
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
        Math.max(pieces.RingBoots.bounds.min.y, pieces.Trainers.bounds.min.y),
        ...['left', 'right'].map((side) =>
          Math.max(pieces['HandWraps' + side].bounds.min.y, pieces['RedGloves' + side].bounds.min.y),
        ),
      ),
    )
    if (recovery && i % 8 !== 0) continue
    for (const [j, v] of marks.entries()) {
      tmp.copy(v.bind).applyMatrix4(mats[v.ids[0]])
      if (!i) starts.push(tmp.clone())
      if (name.startsWith('Nani')) plant = Math.max(plant, tmp.distanceTo(starts[j]))
    }
    for (const [id, p] of Object.entries(pieces)) {
      for (const f of p.faces) {
        const t = f.triangle
        f.box.makeEmpty().expandByPoint(t.a).expandByPoint(t.b).expandByPoint(t.c)
        const ratio = t.getArea() / f.area
        check(ratio > 0.08 && ratio < 3, name + ' stretch ' + id)
      }
    }
    for (const side of ['left', 'right']) {
      const socket = get(side === 'left' ? 'LeftHandAnchor' : 'RightHandAnchor').getWorldPosition(arm)
      for (const hand of ['HandWraps', 'RedGloves']) {
        const a = pieces[hand + side]
        check(a.bounds.containsPoint(socket), name + ' socket outside ' + hand)
        for (const b of [
          'Singlet',
          'Jersey',
          'Head',
          'CornerTie',
          'Ringside',
          'Trunks',
          'GymShorts',
          'Leg',
          hand + (side === 'left' ? 'right' : 'left'),
        ]) {
          check(!touches(a, pieces[b]), name + ' overlap ' + hand + ' / ' + b)
        }
      }
    }
  }
  check(low >= -0.0005, name + ' floor ' + mm(low))
  if (recovery) check(gap < 0.0005, name + ' gap ' + mm(gap))
  if (name.startsWith('Nani')) check(plant < 0.0005, name + ' stationary feet ' + mm(plant))
  samples.push({
    name,
    samples: n + 1,
    minMm: mm(low),
    ...(recovery ? { gapMm: mm(gap) } : {}),
    ...(name.startsWith('Nani') ? { plantMm: mm(plant) } : {}),
  })
  mixer.stopAllAction()
}
console.table(samples)
assert(!failures.size, [...failures].join(', '))
const report = {
  hashes,
  defaultTriangles: count(),
  maximumTriangles: budget,
  geometrySets: sets.length,
  colorways: Object.keys(colors),
  samples,
}
if (!process.argv.includes('--quick')) {
  const target = '../../assets-source/characters/nani_pakyaw/checks.json'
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
