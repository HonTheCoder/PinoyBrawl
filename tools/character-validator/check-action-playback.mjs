// Exercise the two exported files with advancing mixers and independent rigs.
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { AnimationMixer, LoopOnce, Vector3 } from 'three'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mount } from './replay.mjs'
import { sprint } from '../../assets-source/characters/base_humanoid/animations/actions.mjs'

const at = (path) => new URL(path, import.meta.url)
const report = JSON.parse(await readFile(at('actions.json')))
async function load(file, expected) {
  const bytes = await readFile(at('../../apps/client/public/assets/' + file))
  assert.equal(createHash('sha256').update(bytes).digest('hex'), expected)
  return new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
}
const base = await load('characters/base-humanoid.glb', report.base)
const extra = await load('animations/base-actions.glb', report.sha256)
const clips = [...base.animations, ...extra.animations]
const loops = new Set([...base.animations.map((c) => c.name), ...report.loops])
const actors = Array.from({ length: 8 }, (_, i) => {
  const rig = mount(clone(base.scene), [])
  rig.scene.position.set(i * 1.9, 0, 0)
  rig.scene.rotation.y = i * 0.57
  return { ...rig, mixer: new AnimationMixer(rig.scene) }
})
const unique = (items) => new Set(items).size
assert.equal(unique(actors.map((r) => r.body.geometry)), 1)
assert.equal(unique(actors.map((r) => r.body.material)), 1)
assert.equal(unique(actors.flatMap((r) => r.body.skeleton.bones)), 160)
assert.equal(unique(actors.flatMap((r) => Object.values(r.sockets))), 16)
for (let i = 0; i < clips.length; i++) {
  const actions = actors.map(({ mixer }, j) => {
    const clip = clips[(i + j) % clips.length]
    const action = mixer.clipAction(clip).reset()
    if (!loops.has(clip.name)) {
      action.setLoop(LoopOnce, 1)
      action.clampWhenFinished = true
    }
    return action.play()
  })
  for (let frame = 0; frame < 90; frame++) {
    for (const [j, rig] of actors.entries()) {
      rig.mixer.update((1 + j * 0.06) / 30)
      rig.scene.updateMatrixWorld(true)
      const root = rig.joints.root.getWorldPosition(new Vector3())
      assert(root.distanceTo(rig.scene.position) < 1e-6)
      assert(rig.vertex(rig.soles[0][0]).toArray().every(Number.isFinite))
    }
  }
  for (const [i, action] of actions.entries()) {
    const clip = action.getClip()
    const elapsed = 3 * (1 + i * 0.06)
    const expected = loops.has(clip.name) ? elapsed % clip.duration : clip.duration
    const diff = Math.abs(expected - action.time)
    assert((loops.has(clip.name) ? Math.min(diff, Math.abs(clip.duration - diff)) : diff) < 1e-6)
    assert.equal(action.paused, !loops.has(clip.name))
  }
  for (const rig of actors) rig.mixer.stopAllAction()
}
const rig = actors[0]
const fpsChecks = []
for (const [name, speed, plant] of [
  ['Run', 3.8, 0.1],
  ['Sprint', sprint.speed, sprint.plant],
]) {
  const clip = clips.find((c) => c.name === name)
  const action = rig.mixer.clipAction(clip).reset().play()
  const starts = rig.soles.map((ids, i) => {
    assert.equal(ids.length, 21)
    action.time = (i * clip.duration) / 2
    rig.mixer.update(0)
    rig.scene.updateMatrixWorld(true)
    return ids.map((id) => rig.vertex(id, new Vector3()))
  })
  for (const fps of [24, 30, 60, 120, 144, 240]) {
    let slip = 0,
      depth = 0
    const samples = [0, 0]
    for (let phase = 0; phase < 8; phase++) {
      action.reset().play()
      for (let frame = 0; frame < fps * 2; frame++) {
        const t = (frame + phase / 8) / fps
        rig.mixer.update(frame ? 1 / fps : phase / 8 / fps)
        rig.scene.updateMatrixWorld(true)
        const cycle = t % clip.duration
        const side = Number(cycle >= clip.duration / 2)
        const elapsed = cycle - (side * clip.duration) / 2
        if (elapsed > plant) continue
        samples[side]++
        rig.soles[side].forEach((id, i) => {
          const offset = rig.vertex(id).sub(starts[side][i])
          slip = Math.max(slip, Math.hypot(offset.x, offset.z + elapsed * speed))
          depth = Math.max(depth, Math.abs(offset.y))
        })
      }
    }
    assert(samples.every((n) => n > 0) && slip < 0.0005 && depth < 0.0005, name + ' at ' + fps + ' Hz')
    fpsChecks.push({
      name,
      fps,
      left: samples[0],
      right: samples[1],
      slipMm: +(slip * 1000).toFixed(5),
      heightErrorMm: +(depth * 1000).toFixed(5),
    })
  }
  rig.mixer.stopAllAction()
}
const results = {
  base: report.base,
  actions: report.sha256,
  actors: actors.length,
  clipsPerActor: clips.length,
  fpsChecks,
}
console.table(fpsChecks)
console.log('Eight independent mixers passed with shared geometry and material.')
if (process.argv.includes('--report'))
  await writeFile(at('action-playback.json'), JSON.stringify(results, null, 2) + '\n')
else assert.deepEqual(results, JSON.parse(await readFile(at('action-playback.json'))))
