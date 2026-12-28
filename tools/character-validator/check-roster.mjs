// Read the staged GLBs exactly as a Three.js client would. No runtime changes.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { AnimationMixer, Box3, LoopOnce, Vector3, Matrix4 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import * as nani from '../../assets-source/characters/nani_pakyaw/wardrobe.mjs'
import * as buni from '../../assets-source/characters/buni_fouler/wardrobe.mjs'
import * as nice from '../../assets-source/characters/nice_gondo/wardrobe.mjs'
import { colors as manila } from '../../assets-source/characters/nani_pakyaw/palette.mjs'
import { colors as mango } from '../../assets-source/characters/buni_fouler/palette.mjs'
import { checkRun } from './run-validation.mjs'

assert(process.argv[2], 'Pass the handoff directory')
const dir = resolve(process.argv[2])
const read = (p) => readFile(resolve(dir, p))
const lock = JSON.parse(await read('docs/approved-rig.json'))
const approved = JSON.parse(
  await readFile(
    new URL('../../assets-source/characters/base_humanoid/rig/approved-rig.json', import.meta.url),
  ),
)
assert.deepEqual(lock, approved)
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
const allNames = new Set(common.map((c) => c.name))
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
const hashLook = (slots) => {
  const digest = createHash('sha256')
  for (const name of Object.keys(slots).sort())
    if (slots[name].visible) digest.update(name).update(slots[name].geometry.attributes.color.array)
  return digest.digest('hex')
}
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

const actors = [],
  fighters = []
for (const [id, wardrobe, colors, count] of [
  ['nani-pakyaw', nani, manila, 36],
  ['buni-fouler', buni, mango, 39],
  ['nice-gondo', nice, nice.palettes, 36],
]) {
  const folder = 'assets/characters/' + id + '/'
  const mainFile = folder + id + '.glb',
    extraFile = folder + id.split('-')[0] + '-options.glb'
  const main = await load(mainFile),
    options = await load(extraFile)
  checkRig(main.scene)
  checkRig(options.scene)
  assert.equal(options.animations.length, 0)
  for (const clip of base.animations)
    assert.deepEqual(tracks(byName(main.animations, clip.name)), tracks(clip))
  const clips = [...main.animations, ...actions.animations, ...transitions.animations]
  assert.equal(clips.length, count)
  assert.equal(new Set(clips.map((c) => c.name)).size, count)
  const report = JSON.parse(
    await readFile(
      new URL('../../assets-source/characters/' + id.replace('-', '_') + '/checks.json', import.meta.url),
    ),
  )
  assert.deepEqual(report.samples.map((r) => r.name).sort(), clips.map((c) => c.name).sort())
  if (report.hashes)
    for (const path of [mainFile, extraFile])
      assert.equal(assetHashes[path], report.hashes[path.split('/').pop()])
  if (id === 'nice-gondo') {
    const review = await load('review/Nice/Nice-Gondo.glb')
    for (const c of clips) assert.deepEqual(tracks(c), tracks(byName(review.animations, c.name)))
    main.scene.traverse((m) => {
      if (!m.isSkinnedMesh) return
      const g = review.scene.getObjectByName(m.name).geometry
      assert.deepEqual(m.geometry.index.array, g.index.array)
      for (const [key, a] of Object.entries(g.attributes))
        assert.deepEqual(m.geometry.attributes[key].array, a.array)
    })
    assert((await read(extraFile)).equals(await read('review/Nice/Nice-Options.glb')))
  }
  const variants = main.animations.filter((c) => !common.some((t) => t.name === c.name))
  for (const c of variants) {
    assert(!allNames.has(c.name))
    allNames.add(c.name)
  }
  function spawn() {
    const scene = clone(main.scene),
      extras = clone(options.scene)
    // SkeletonUtils shares geometry. Isolate mutable colors before the first dress call.
    if (wardrobe !== nice)
      for (const root of [scene, extras])
        root.traverse((m) => {
          if (m.isSkinnedMesh) m.geometry = m.geometry.clone()
        })
    const slots = wardrobe.wardrobe(scene, extras)
    const core = slots[wardrobe.defaultKit.body]
    checkRig(scene)
    for (const mesh of Object.values(slots)) assert.equal(mesh.skeleton, core.skeleton)
    return { scene, slots, mixer: new AnimationMixer(scene), core, clips }
  }
  const a = spawn(),
    b = spawn()
  actors.push(a, b)
  assert.notEqual(a.core.skeleton.bones[0], b.core.skeleton.bones[0])
  const defaultLook = hashLook(a.slots)
  const sets = Object.entries(wardrobe.choices).reduce(
    (sets, [key, options]) => sets.flatMap((s) => options.map((value) => ({ ...s, [key]: value }))),
    [{}],
  )
  const looks = new Set()
  let minTriangles = Infinity,
    maxTriangles = 0
  for (const kit of sets)
    for (const palette of Object.keys(colors)) {
      wardrobe.dress(a.slots, kit, palette)
      const visible = Object.values(a.slots).filter((m) => m.visible)
      assert.deepEqual(visible.map((m) => m.name).sort(), Object.values(kit).filter(Boolean).sort())
      assert.equal(new Set(visible.map((m) => m.material)).size, 1)
      assert.equal(hashLook(b.slots), defaultLook)
      looks.add(hashLook(a.slots))
      const triangles = visible.reduce((total, m) => total + m.geometry.index.count / 3, 0)
      minTriangles = Math.min(minTriangles, triangles)
      maxTriangles = Math.max(maxTriangles, triangles)
    }
  assert.equal(sets.length, 128)
  assert.equal(looks.size, 512)
  const examples = []
  if (process.argv.includes('--examples')) {
    const archive = {
      'nani-pakyaw': ['Nani/Nani-Manila-36', 'Nani/Nani-Pacific-36'],
      'buni-fouler': ['Buni/Buni-Mango-39', 'Buni/Buni-Ube-39'],
      'nice-gondo': ['Nice/Nice-Gondo', 'Nice/Santan', 'Nice/Calamansi', 'Nice/Manila-Bay'],
    }
    for (const file of archive[id]) {
      const example = await load('review/' + file + '.glb')
      checkRig(example.scene)
      assert.equal(example.animations.length, clips.length)
      for (const c of clips) assert.deepEqual(tracks(byName(example.animations, c.name)), tracks(c))
      const meshes = {}
      example.scene.traverse((m) => {
        if (!m.isSkinnedMesh) return
        const orig = a.slots[m.name].geometry
        assert.deepEqual(m.geometry.index.array, orig.index.array)
        for (const key of ['position', 'skinIndex', 'skinWeight'])
          assert.deepEqual(m.geometry.attributes[key].array, orig.attributes[key].array)
        meshes[m.name] = m
      })
      assert(looks.has(hashLook(meshes)), file + ' wardrobe mismatch')
      examples.push(file)
    }
  }
  wardrobe.dress(a.slots)
  assert.equal(defaultLook, hashLook(a.slots))
  wardrobe.dress(b.slots, sets.at(-1), Object.keys(colors)[1])
  assert.equal(defaultLook, hashLook(a.slots))
  for (const actor of [a, b]) {
    const bounds = new Box3().setFromObject(actor.scene, true)
    assert(Math.abs(bounds.min.y) < 1e-6 && Math.abs(bounds.max.y - lock.heightM) < 1e-6)
  }
  const gait = movement(a.scene, a.slots, wardrobe.choices.feet, clips)
  const stats = {
    id,
    mainFile,
    extraFile,
    examples,
    embedded: main.animations.map((c) => c.name),
    signature: variants.map((c) => c.name),
    available: clips.length,
    choices: wardrobe.choices,
    colors: Object.keys(colors),
    looks: looks.size,
    minTriangles,
    maxTriangles,
    poseSamples: report.samples.reduce((n, r) => n + r.samples, 0),
    gait,
  }
  fighters.push(stats)
  console.log(id, stats.available, stats.looks, stats.poseSamples, JSON.stringify(gait))
}

// Compare both copies of each fighter at matching phases of all shared clips.
// This checks actual evaluated joint and socket transforms, not just filenames.
assert.equal(allNames.size, 47)
const roleNames = [...lock.bones, ...lock.sockets].map((s) => s.name)
let comparisons = 0
for (const clip of common) {
  const actions = actors.map((actor) => {
    const action = actor.mixer.clipAction(byName(actor.clips, clip.name)).reset().setLoop(LoopOnce, 1)
    action.clampWhenFinished = true
    return action.play()
  })
  for (let i = 0; i <= 32; i++) {
    const matrices = []
    for (const [j, { scene, mixer }] of actors.entries()) {
      actions[j].time = (clip.duration * i) / 32
      mixer.update(0)
      scene.updateMatrixWorld(true)
      for (const [k, name] of roleNames.entries()) {
        const m = scene.getObjectByName(name).matrixWorld
        if (!j) matrices.push(m.clone())
        else {
          assert(m.equals(matrices[k]), clip.name + ' ' + name)
          comparisons++
        }
      }
    }
  }
  actors.forEach((a) => a.mixer.stopAllAction())
}
// stopAllAction restores local transforms. Refresh world matrices before
// comparing the resting actors with the one whose mixer advances.
for (const actor of actors) actor.scene.updateMatrixWorld(true)
for (const actor of actors) {
  const saved = actors.map((other) =>
    roleNames.map((n) => other.scene.getObjectByName(n).matrixWorld.clone()),
  )
  actor.mixer.clipAction(byName(actor.clips, 'Run')).play()
  actor.mixer.update(0.125)
  actor.scene.updateMatrixWorld(true)
  for (const [k, other] of actors.entries()) {
    other.scene.updateMatrixWorld(true)
    if (actor === other) assert(!actor.scene.getObjectByName('draft_pelvis').matrixWorld.equals(saved[k][1]))
    else
      roleNames.forEach((n, i) =>
        assert(
          other.scene.getObjectByName(n).matrixWorld.equals(saved[k][i]),
          n + ' changed on an inactive fighter',
        ),
      )
  }
  actor.mixer.stopAllAction()
  actor.scene.updateMatrixWorld(true)
}
const summary = {
  heightM: lock.heightM,
  up: lock.up,
  forward: lock.forward,
  bones: lock.bones.length,
  sockets: lock.sockets.map((s) => s.name),
  shared: common.map((c) => c.name),
  uniqueClips: allNames.size,
  actorInstances: actors.length,
  comparisons,
  fighters,
  assetHashes,
}
console.log(
  'Passed',
  comparisons,
  'joint/socket matrix comparisons,',
  actors.length,
  'independent mixers,',
  allNames.size,
  'distinct clips',
)
if (process.argv.includes('--report'))
  await writeFile(resolve(dir, 'reports/roster.json'), JSON.stringify(summary, null, 2) + '\n')
