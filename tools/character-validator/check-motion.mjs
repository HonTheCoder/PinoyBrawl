// Validate the exact bytes before optionally saving a development GLB.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { AnimationMixer, Vector3 } from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createDraftHumanoid } from '../../assets-source/characters/base_humanoid/rig/draft-rig.mjs'
import { createIdle } from '../../assets-source/characters/base_humanoid/animations/idle.mjs'
import { createWalk, walkTiming } from '../../assets-source/characters/base_humanoid/animations/walk.mjs'

import { createRun, runTiming } from '../../assets-source/characters/base_humanoid/animations/run.mjs'
const withRun = process.argv.includes('--with-run')
const review = new URL('../../assets-source/characters/base_humanoid/review/', import.meta.url)
globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer()
    this.onloadend()
  }
}
const rig = createDraftHumanoid()
const clips = [createIdle(rig), createWalk(rig)]
if (withRun) clips.push(createRun(rig))
const binary = await new GLTFExporter().parseAsync(rig.root, { binary: true, animations: clips })
const { scene, animations } = await new GLTFLoader().parseAsync(binary, '')
const imported = scene.getObjectByName(rig.body.name)
assert.deepEqual(
  animations.map((c) => c.name),
  withRun ? ['Idle', 'Walk', 'Run'] : ['Idle', 'Walk'],
)
assert.deepEqual(
  imported.skeleton.bones.map((b) => b.name),
  rig.skeleton.bones.map((b) => b.name),
)
if (withRun) {
  const original = await readFile(new URL('base-motion.glb', review))
  const baseline = await new GLTFLoader().parseAsync(
    original.buffer.slice(original.byteOffset, original.byteOffset + original.byteLength),
    '',
  )
  for (const [i, clip] of baseline.animations.entries()) {
    assert.equal(animations[i].duration, clip.duration)
    assert.deepEqual(
      animations[i].tracks.map((t) => [t.name, t.getInterpolation(), t.times, t.values]),
      clip.tracks.map((t) => [t.name, t.getInterpolation(), t.times, t.values]),
    )
  }
  console.log('Original Idle and Walk GLB tracks match.')
}
const root = scene.getObjectByName(rig.joints.root.name)
const allowed = new Set(
  Object.entries(rig.joints)
    .filter(([role]) => role !== 'root')
    .map(([, b]) => b.name + '.quaternion'),
)
allowed.add(rig.joints.pelvis.name + '.position')
const aa = new AnimationMixer(rig.root),
  bb = new AnimationMixer(scene)
const shoes = rig.regions.filter((r) => r.role === 'shoe')
const v = new Vector3(),
  w = new Vector3()
const pos = imported.geometry.attributes.position
for (const [ix, clip] of animations.entries()) {
  assert(clip.validate())
  const idle = clip.name === 'Idle'
  const timing = clip.name === 'Run' ? runTiming : walkTiming
  const source = clips[ix]
  assert(Math.abs(clip.duration - source.duration) < 1e-6)
  assert.deepEqual(new Set(clip.tracks.map((t) => t.name)), allowed)
  for (const track of clip.tracks) {
    const n = track.getValueSize()
    assert.deepEqual(track.values.slice(0, n), track.values.slice(-n), 'Open seam ' + track.name)
    for (let i = 0; i < n; i++) {
      const prev = track.values.at(i - 2 * n),
        start = track.values[i],
        next = track.values[n + i]
      assert(Math.abs(prev - 2 * start + next) < 0.012, 'Abrupt seam ' + track.name)
    }
  }
  aa.clipAction(source).play()
  bb.clipAction(clip).play()
  let maxContactError = 0,
    maxDrift = 0
  const lift = [0, 0]
  for (let frame = 0; frame <= 768; frame++) {
    const phase = frame / 384
    aa.setTime(phase * source.duration)
    bb.setTime(phase * clip.duration)
    rig.root.updateMatrixWorld(true)
    scene.updateMatrixWorld(true)
    assert(root.matrixWorld.equals(scene.matrixWorld), 'Root motion')
    for (const [j, { start, end, side }] of shoes.entries()) {
      const t = (phase + (side === 1 ? 0 : 0.5)) % 1
      const support = idle || t <= timing.stance
      const z = idle ? 0 : timing.travel * (timing.stance / 2 - t)
      let floor = Infinity
      for (let i = start; i < end; i++) {
        imported.getVertexPosition(i, v)
        floor = Math.min(floor, v.y)
        if (support) {
          w.fromBufferAttribute(pos, i)
          w.z += z
          maxContactError = Math.max(maxContactError, v.distanceTo(w))
        }
      }
      lift[j] = Math.max(lift[j], floor)
      assert(floor > -0.0005, 'Sole below floor')
      if (support) assert(Math.abs(floor) < 0.0005, 'Foot lifted during support')
    }
    if (frame % 8 === 0) {
      for (let i = 0; i < pos.count; i++) {
        maxDrift = Math.max(
          maxDrift,
          imported.getVertexPosition(i, v).distanceTo(rig.body.getVertexPosition(i, w)),
        )
      }
    }
  }
  if (!idle) assert(lift.every((height) => height > 0.08))
  assert(maxContactError < 0.0005, 'Shoe drift ' + maxContactError)
  assert(maxDrift < 1e-5, 'GLB pose mismatch')
  console.log(
    clip.name,
    clip.duration.toFixed(2) + 's',
    'max support error (mm)',
    (maxContactError * 1000).toFixed(4),
    'max reimport error (mm)',
    (maxDrift * 1000).toFixed(5),
  )
  aa.stopAllAction()
  bb.stopAllAction()
}
if (process.argv.includes('--save-review')) {
  const file = new URL(withRun ? 'base-motion-run.glb' : 'base-motion.glb', review)
  await writeFile(file, new Uint8Array(binary))
  console.log('Wrote review file', file.pathname, binary.byteLength)
}
