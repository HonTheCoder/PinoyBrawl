import assert from 'node:assert/strict'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { AnimationMixer, Box3, LoopOnce, Vector3 } from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createDraftHumanoid } from '../../assets-source/characters/base_humanoid/rig/draft-rig.mjs'
import {
  createActions,
  loops,
  sprint,
  groups,
} from '../../assets-source/characters/base_humanoid/animations/actions.mjs'
import { mount } from './replay.mjs'
import { hands, makeFixture, inspect, position } from './grip-study.mjs'
const file = (path) => new URL(path, import.meta.url)
const sha = (b) => createHash('sha256').update(b).digest('hex')
const json = async (path) => JSON.parse(await readFile(file(path)))
const load = async (bytes) => new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
const lock = await json('../../assets-source/characters/base_humanoid/rig/approved-rig.json')
const fighter = await readFile(file('../../apps/client/public/assets/characters/base-humanoid.glb'))
assert.equal(sha(fighter), lock.sha256)
const { scene, animations: base } = await load(fighter)
const source = createDraftHumanoid()
const generated = createActions(source)
const body = scene.getObjectByName('DraftBody')
assert.equal(body.skeleton.bones.length, lock.bones.length)
const bounds = new Box3().setFromObject(scene, true)
assert(Math.abs(bounds.max.y - lock.heightM) < 1e-6 && Math.abs(bounds.min.y) < 1e-6)
for (const spec of [...lock.bones, ...lock.sockets]) {
  const j = scene.getObjectByName(spec.name)
  assert.equal(j.parent.name, spec.parent)
  assert.deepEqual(j.position.toArray(), spec.xyz)
  assert.deepEqual(j.quaternion.toArray(), spec.xyzw)
  assert.deepEqual(j.scale.toArray(), spec.scale)
  const original = source.root.getObjectByName(spec.name)
  assert(original.position.distanceTo(j.position) < 1e-6)
  assert(original.quaternion.angleTo(j.quaternion) < 1e-6)
}
globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer()
    this.onloadend()
  }
}
const output = file('../../apps/client/public/assets/animations/base-actions.glb')
const write = process.argv.includes('--write')
const reference = source.joints.root.clone()
reference.traverse((node) => {
  if (!node.children.length) node.userData.role = node.isBone ? 'joint' : 'handSocket'
})
const bytes = write
  ? Buffer.from(await new GLTFExporter().parseAsync(reference, { binary: true, animations: generated }))
  : await readFile(output)
const { animations: actions } = await load(bytes)
const keys = (c) => c.tracks.map((t) => [t.name, t.times, t.values])
assert.deepEqual(actions.map((c) => c.name).sort(), Object.values(groups).flat().sort())
const rig = mount(scene, [])
const fixture = makeFixture(rig)
const mixer = new AnimationMixer(scene)
const mm = (x) => Number((1000 * x).toFixed(5))
const modelIndices = source.regions
  .filter((r) => r.role === 'shoe')
  .flatMap((r) => Array.from({ length: r.end - r.start }, (_, i) => r.start + i))
const full = Array.from({ length: body.geometry.attributes.position.count }, (_, i) => i)
const origin = new Vector3()
const v = new Vector3()
const checks = []
const compare = []
const starts = {},
  ends = {}
const snapshot = () => [
  ...body.skeleton.bones.map((b) => b.quaternion.clone()),
  rig.joints.pelvis.position.clone(),
]
for (const clip of [...base, ...actions]) {
  const name = clip.name
  if (actions.includes(clip)) {
    const src = generated.find((c) => c.name === name)
    assert(clip.validate())
    assert.deepEqual(keys(src), keys(clip))
    assert.deepEqual(clip.tracks.map((t) => t.name).sort(), base[0].tracks.map((t) => t.name).sort())
    for (const t of clip.tracks) {
      if (t.name.endsWith('.position'))
        for (let j = 2; j < t.values.length; j += 3) assert.equal(t.values[j], 0)
      if (loops.includes(name)) {
        const n = t.getValueSize()
        for (let k = 0; k < n; k++)
          assert(Math.abs(t.values[k] - t.values.at(k - n)) < 1e-6, name + ' open seam')
      }
    }
  }
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1)
  action.clampWhenFinished = true
  action.reset().play()
  const sample = (t) => {
    action.time = t
    mixer.update(0)
    scene.updateMatrixWorld(true)
  }
  sample(0)
  starts[name] = snapshot()
  const hand0 = hands.map((h) => position(rig.sockets[h]))
  const refSoles = rig.soles.flat().map((id) => rig.vertex(id, new Vector3()))
  const floorIDs = name.startsWith('GetUp') ? full : modelIndices
  let min = Infinity,
    maxFloor = -Infinity,
    drift = 0,
    span = 0,
    grip = 0,
    tipDrift = 0,
    hang = 0
  const n = name.startsWith('GetUp') ? 960 : Math.max(120, 2 * (clip.tracks[0].times.length - 1))
  for (let k = 0; k <= n; k++) {
    const t = (clip.duration * k) / n
    sample(t)
    assert(position(rig.joints.root).distanceTo(origin) < 1e-6, name + ' root motion')
    let low = Infinity
    for (const id of floorIDs) low = Math.min(low, rig.vertex(id).y)
    min = Math.min(min, low)
    maxFloor = Math.max(maxFloor, low)
    const { errors, spacing } = inspect(rig, fixture)
    span = Math.max(span, spacing)
    grip = Math.max(grip, ...errors)
    hands.forEach((h, i) => {
      const socket = position(rig.sockets[h])
      const tip = position(fixture.tips[h])
      tipDrift = Math.max(tipDrift, Math.abs(tip.distanceTo(socket) - 0.12))
      hang = Math.max(hang, socket.distanceTo(hand0[i]))
    })
    if (
      !['Jump', 'AirborneFall', 'Landing', 'Sprint', 'Walk', 'Run', 'LedgeHang'].includes(name) &&
      !name.startsWith('GetUp')
    ) {
      rig.soles.flat().forEach((id, j) => {
        drift = Math.max(drift, rig.vertex(id).distanceTo(refSoles[j]))
      })
    }
  }
  ends[name] = snapshot()
  if (name.startsWith('GetUp')) assert(maxFloor < 0.0005, name + ' gap ' + mm(maxFloor))
  assert(min >= -0.0005, name + ' below ground by ' + mm(-min) + ' mm')
  assert(drift < 0.0005, name + ' stance drift ' + mm(drift))
  assert(tipDrift < 1e-6, name + ' attachment drift')
  if (name === 'LedgeHang') assert(hang < 0.0005, 'Ledge anchor moved ' + mm(hang))
  if (['Carry', 'ThrowCharge'].includes(name)) assert(grip < 0.0005, name + ' bar error ' + mm(grip))
  if (name === 'Sprint') {
    for (const [i, ids] of rig.soles.entries()) {
      const begin = (i * sprint.duration) / 2
      action.paused = false
      sample(begin)
      const marks = ids.map((id) => rig.vertex(id, new Vector3()))
      for (let j = 0; j <= 1024; j++) {
        const t = (sprint.plant * j) / 1024
        sample(begin + t)
        ids.forEach((id, index) => {
          rig.vertex(id, v)
          v.z += sprint.speed * t
          drift = Math.max(drift, v.distanceTo(marks[index]))
        })
      }
    }
    assert(drift < 0.0005, 'Sprint slip ' + mm(drift))
  }
  const entry = {
    name,
    seconds: +clip.duration.toFixed(4),
    samples: n + 1,
    minMm: mm(min),
    maxFloorMm: mm(maxFloor),
    maxSpacingMm: mm(span),
  }
  if (name === 'LedgeHang') entry.hangDriftMm = mm(hang)
  if (['Carry', 'ThrowCharge'].includes(name)) entry.gaugeErrorMm = mm(grip)
  if (
    ['Idle', 'Sprint', 'Carry', 'ThrowCharge', 'ThrowRelease', 'Victory', 'Stumble'].includes(name) ||
    /^(Punch|Grab)/.test(name)
  )
    entry.plantErrorMm = mm(drift)
  checks.push(entry)
  mixer.stopAllAction()
}
for (const [a, b] of [
  ['Jump', 'AirborneFall'],
  ['AirborneFall', 'Landing'],
  ['Landing', 'Idle'],
  ['GrabTwo', 'Carry'],
  ['Carry', 'ThrowCharge'],
  ['ThrowCharge', 'ThrowRelease'],
  ...['ThrowRelease', 'PunchLeft', 'PunchRight', 'Victory', 'Stumble', 'GetUpFaceUp', 'GetUpFaceDown'].map(
    (name) => [name, 'Idle'],
  ),
]) {
  const before = ends[a],
    after = starts[b]
  const error = before.at(-1).distanceTo(after.at(-1))
  const radians = Math.max(
    ...before.slice(0, -1).map((q, i) => q.clone().normalize().angleTo(after[i].clone().normalize())),
  )
  assert(error < 1e-5 && radians < 1e-4, a + ' into ' + b + ' seam ' + error + ' / ' + radians)
  compare.push({ from: a, to: b, offsetMm: mm(error), angleDegrees: +((radians * 180) / Math.PI).toFixed(6) })
}
const report = {
  base: lock.sha256,
  sha256: sha(bytes),
  bytes: bytes.length,
  groups,
  loops,
  checks,
  joins: compare,
}
console.table(checks)
if (write) {
  await mkdir(new URL('.', output), { recursive: true })
  await writeFile(output, bytes)
  await writeFile(file('actions.json'), JSON.stringify(report, null, 2) + '\n')
} else assert.deepEqual(report, await json('actions.json'), 'Saved action report is outdated')
console.log(
  'Approved rig and socket checks passed.',
  actions.length,
  'clips,',
  compare.length,
  'connections,',
  bytes.length,
  'bytes',
)
