import { Triangle } from 'three'
import { touches } from './contact.mjs'
import {
  wardrobe,
  dress,
  choices,
  defaultKit,
  palettes,
} from '../../assets-source/characters/bulalord/wardrobe.mjs'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
// Read the staged GLBs exactly as a Three.js client would. No runtime changes.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { AnimationMixer, Box3, LoopOnce, Vector3, Matrix4 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { checkRun } from './run-validation.mjs'
import { fileURLToPath } from 'node:url'
const dir = fileURLToPath(new URL('../../apps/client/public/', import.meta.url))
const read = (p) => readFile(resolve(dir, p))
const lock = JSON.parse(
  await readFile(
    new URL('../../assets-source/characters/base_humanoid/rig/approved-rig.json', import.meta.url),
  ),
)
const assetHashes = {}
async function load(path) {
  const bytes = await read(path)
  assetHashes[path] = createHash('sha256').update(bytes).digest('hex')
  const result = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
  assert(!result.cameras.length)
  return result
}
const base = await load('assets/characters/base-humanoid.glb')
assert.equal(assetHashes['assets/characters/base-humanoid.glb'], lock.sha256)
const actions = await load('assets/animations/base-actions.glb')
const transitions = await load('assets/animations/transitions.glb')
for (const key of ['base-actions', 'transitions']) {
  const file = key === 'base-actions' ? 'actions' : key
  assert.equal(
    assetHashes['assets/animations/' + key + '.glb'],
    JSON.parse(await readFile(new URL('./' + file + '.json', import.meta.url))).sha256,
  )
}
const common = [...base.animations, ...actions.animations, ...transitions.animations]
assert.deepEqual(
  [base.animations.length, actions.animations.length, transitions.animations.length],
  [3, 17, 12],
)
const reference = base.scene.getObjectByName('DraftBody').skeleton

const tracks = (c) => c.tracks.map((t) => [t.name, t.getInterpolation(), t.times, t.values])
const byName = (clips, key) => clips.find((c) => c.name === key)
function checkRig(scene) {
  const nodes = new Map()
  scene.traverse((n) => {
    if (n.isBone || lock.sockets.some((s) => s.name === n.name)) {
      assert(!nodes.has(n.name))
      nodes.set(n.name, n)
    }
    if (n.isSkinnedMesh) {
      assert.deepEqual(
        n.skeleton.bones.map((b) => b.name),
        lock.bones.map((b) => b.name),
      )
      assert.deepEqual(n.skeleton.boneInverses, reference.boneInverses)
      assert(n.bindMatrix.equals(new Matrix4()))
    }
  })
  assert.equal(nodes.size, 22)
  scene.updateMatrixWorld(true)
  for (const spec of [...lock.bones, ...lock.sockets]) {
    const n = nodes.get(spec.name)
    assert.equal(n.parent.name, spec.parent)
    assert.deepEqual(n.position.toArray(), spec.xyz)
    assert.deepEqual(n.quaternion.toArray(), spec.xyzw)
    assert.deepEqual(n.scale.toArray(), spec.scale)
    assert(n.matrixWorld.equals(base.scene.getObjectByName(spec.name).matrixWorld))
  }
}
checkRig(base.scene)
const mm = (n) => Number((1000 * n).toFixed(6))
function movement(scene, slots, feet, clips) {
  const mixer = new AnimationMixer(scene),
    result = {}
  for (const [name, speed, hold] of [
    ['Walk', 0.68 / 0.96, 0.54],
    ['Run', 3.8, 0.1],
    ['Sprint', 5.8, 0.38 / 5.8],
  ]) {
    const clip = byName(clips, name)
    const action = mixer.clipAction(clip).play()
    function sample(t) {
      action.time = t % clip.duration
      mixer.update(0)
      scene.updateMatrixWorld(true)
    }
    result[name] = { speed, hold, shoes: {} }
    for (const id of feet) {
      const body = slots[id],
        a = body.geometry.attributes
      const soles = [[], []]
      for (let i = 0; i < a.position.count; i++)
        if (a.position.getY(i) === 0) soles[a.position.getX(i) > 0 ? 0 : 1].push(i)
      assert.deepEqual(
        soles.map((s) => s.length),
        [21, 21],
      )
      let horizontal = 0,
        vertical = 0
      const p = new Vector3()
      for (const [i, ids] of soles.entries()) {
        const start = (clip.duration * i) / 2
        sample(start)
        const marks = ids.map((j) => body.getVertexPosition(j, new Vector3()))
        for (let k = 0; k <= 1024; k++) {
          const t = (hold * k) / 1024
          sample(start + t)
          for (const [j, index] of ids.entries()) {
            body.getVertexPosition(index, p)
            vertical = Math.max(vertical, Math.abs(p.y))
            p.sub(marks[j])
            horizontal = Math.max(horizontal, Math.hypot(p.x, p.z + t * speed))
          }
        }
      }
      if (name === 'Run') {
        const run = checkRun({ clip, sample, body, soles, target: speed })
        horizontal = Math.max(horizontal, ...run.results.map((v) => v.peakMm / 1000))
        vertical = Math.max(vertical, ...run.results.map((v) => v.verticalMm / 1000))
      }
      assert(
        horizontal < 0.0005 && vertical < 0.0005,
        id + ' ' + name + ' ' + mm(horizontal) + ' / ' + mm(vertical),
      )
      result[name].shoes[id] = { horizontalMm: mm(horizontal), verticalMm: mm(vertical) }
    }
    mixer.stopAllAction()
  }
  return result
}

const main = await load('assets/characters/bulalord/bulalord.glb')
const options = await load('assets/characters/bulalord/bulalord-options.glb')
for (const glb of [main, options]) checkRig(glb.scene)
const slots = {}
for (const glb of [main, options])
  glb.scene.traverse((n) => {
    if (!n.isSkinnedMesh) return
    assert(!slots[n.name])
    slots[n.name] = n
    const { position, skinIndex, skinWeight } = n.geometry.attributes
    for (let i = 0; i < position.count; i++) {
      let sum = 0
      for (let j = 0; j < 4; j++) {
        assert(skinIndex.getComponent(i, j) < 20)
        sum += skinWeight.getComponent(i, j)
      }
      assert(Math.abs(sum - 1) < 1e-6)
    }
  })
assert.equal(options.animations.length, 0)
const clips = [...main.animations, ...actions.animations, ...transitions.animations]
assert.equal(new Set(clips.map((c) => c.name)).size, 33)
for (const ref of common) assert.deepEqual(tracks(byName(clips, ref.name)), tracks(ref))
const size = new Box3().setFromObject(main.scene, true)
assert(Math.abs(size.max.y - 1.8) < 1e-5 && Math.abs(size.min.y) < 1e-6)
const twin = wardrobe(clone(main.scene), clone(options.scene))
wardrobe(main.scene, options.scene)
const look = (parts) => {
  const digest = createHash('sha256')
  for (const mesh of Object.values(parts))
    if (mesh.visible) digest.update(mesh.name).update(mesh.geometry.attributes.color.array)
  return digest.digest('hex')
}
const seen = new Set(),
  original = look(twin)
for (const top of choices.top)
  for (const feet of choices.feet)
    for (const palette of Object.keys(palettes)) {
      dress(slots, { ...defaultKit, top, feet }, palette)
      const visible = Object.values(slots).filter((m) => m.visible)
      assert.equal(visible.length, 5)
      assert(visible.every((m) => m.skeleton === slots.Bare.skeleton && m.material === slots.Bare.material))
      seen.add(look(slots))
      assert.equal(look(twin), original)
    }
assert.equal(seen.size, 16)
dress(slots)
assert.equal(look(slots), original)
const gait = movement(main.scene, slots, ['Tsinelas', 'HighTops'], clips)
const nodes = [...lock.bones, ...lock.sockets].map((spec) =>
  [main.scene, base.scene].map((scene) => scene.getObjectByName(spec.name)),
)
const mixer = new AnimationMixer(main.scene),
  control = new AnimationMixer(base.scene)
// Partition the loaded meshes by surface. Check both outfit choices at each pose.
const pieces = new Map()
const vertices = new Map()
for (const mesh of Object.values(slots)) {
  const { position, skinIndex } = mesh.geometry.attributes
  const groups = [],
    points = []
  vertices.set(mesh, points)
  for (let i = 0; i < position.count; i++) {
    let id = mesh.name
    if (id === 'Wristbands') id = position.getX(i) > 0 ? 'left' : 'right'
    if (id === 'BulalordBody')
      id =
        mesh.skeleton.bones[skinIndex.getX(i)].name === 'draft_head'
          ? 'head'
          : position.getY(i) < 0.51
            ? 'legs'
            : 'arms'
    if (!pieces.has(id)) pieces.set(id, { bounds: new Box3(), faces: [], points: [] })
    const piece = pieces.get(id),
      point = new Vector3()
    piece.points.push(point)
    groups.push(piece)
    points.push(point)
  }
  const indices = mesh.geometry.index.array
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i],
      b = indices[i + 1],
      c = indices[i + 2]
    assert(groups[a] === groups[b] && groups[b] === groups[c])
    groups[a].faces.push({ triangle: new Triangle(points[a], points[b], points[c]), box: new Box3() })
  }
}
const contacts = new Set()
function checkHands(clip) {
  for (const part of pieces.values()) {
    part.bounds.setFromPoints(part.points)
    for (const f of part.faces) f.box.setFromPoints([f.triangle.a, f.triangle.b, f.triangle.c])
  }
  for (const side of ['left', 'right'])
    for (const id of ['head', 'legs', 'Bare', 'KantoJersey', 'Pambahay', 'Tsinelas', 'HighTops', 'right']) {
      if (id !== side && touches(pieces.get(side), pieces.get(id)))
        contacts.add(clip + ' ' + side + ' / ' + id)
    }
}
const samples = []
let comparisons = 0
for (const clip of clips) {
  const signature = clip.name === 'BakitCupNoodles'
  for (const track of clip.tracks) {
    assert(main.scene.getObjectByName(track.name.split('.')[0])?.isBone)
    assert(!track.name.startsWith('draft_root.'))
  }
  for (const m of [mixer, control]) {
    const action = m.clipAction(
      m === mixer ? clip : signature ? byName(common, 'Idle') : byName(common, clip.name),
    )
    action.setLoop(LoopOnce, 1)
    action.clampWhenFinished = true
    action.play()
  }
  const steps = signature ? 336 : 32
  let minY = Infinity,
    slip = 0
  const start = []
  for (let i = 0; i <= steps; i++) {
    const time = (clip.duration * i) / steps
    mixer.setTime(time)
    control.setTime(signature ? 0 : time)
    for (const g of [main, base]) g.scene.updateMatrixWorld(true)
    for (const [a, b] of nodes) {
      assert(a.matrixWorld.elements.every(Number.isFinite))
      if (!signature) {
        assert(a.matrixWorld.equals(b.matrixWorld), clip.name + ' ' + a.name)
        comparisons++
      } else if (i === 0 || i === steps) {
        assert(
          a.matrixWorld.elements.every((v, k) => Math.abs(v - b.matrixWorld.elements[k]) < 1e-5),
          a.name + ' seam',
        )
      }
    }
    let mark = 0
    for (const m of Object.values(slots)) {
      const pos = m.geometry.attributes.position
      for (let k = 0; k < pos.count; k++) {
        const v = m.getVertexPosition(k, vertices.get(m)[k])
        minY = Math.min(minY, v.y)
        if (signature && pos.getY(k) === 0) {
          if (!i) start.push(v.clone())
          slip = Math.max(slip, v.distanceTo(start[mark++]))
        }
      }
    }
    checkHands(clip.name)
  }
  assert(Number.isFinite(minY) && minY > -0.0005, clip.name + ' floor')
  if (signature) assert(slip < 0.0005 && minY > -0.0005, 'signature foot contact')
  samples.push({
    name: clip.name,
    frames: steps + 1,
    minimumYmm: mm(minY),
    ...(signature ? { peakSoleDriftMm: mm(slip) } : {}),
  })
  mixer.stopAllAction()
  control.stopAllAction()
}
assert.deepEqual([...contacts], [])
assert.equal(comparisons, 32 * 33 * 22)
const triangles = Object.fromEntries(
  Object.entries(slots).map(([name, m]) => [name, m.geometry.index.count / 3]),
)
console.log({
  comparisons,
  triangles,
  signature: byName(samples, 'BakitCupNoodles'),
  belowFloor: samples.filter((s) => s.minimumYmm < -0.5),
  run: gait.Run.shoes,
})
if (process.argv[2]) {
  const standalone = await load(resolve(process.argv[2], 'Bulalord-33.glb'))
  base.scene.updateMatrixWorld(true)
  checkRig(standalone.scene)
  assert.equal(standalone.animations.length, 33)
  for (const clip of clips) assert.deepEqual(tracks(byName(standalone.animations, clip.name)), tracks(clip))
  const report = {
    handContacts: [...contacts],
    looks: seen.size,
    comparisons,
    triangles,
    samples,
    gait,
    hashes: Object.fromEntries(
      Object.entries(assetHashes).map(([path, value]) => [path.split(/[\\/]/).at(-1), value]),
    ),
  }
  await writeFile(resolve(process.argv[2], 'tests.json'), JSON.stringify(report, null, 2) + '\n')
}
