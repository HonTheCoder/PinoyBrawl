import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { mount, sample } from './replay.mjs'
import { connections, authorConnections, travelAt } from './author-transitions.mjs'
import { authorRoute } from './author-replay.mjs'

const file = (name) => new URL(name, import.meta.url)
const hash = (b) => createHash('sha256').update(b).digest('hex')
const routes = JSON.parse(await readFile(file('integration.json')))
const bytes = await readFile(file('../../apps/client/public/assets/characters/base-humanoid.glb'))
assert.equal(hash(bytes), routes.sha256)
const { scene, animations } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
const source = () => mount(clone(scene), animations)
const base = source()
const clips = authorConnections(source())
globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer()
    this.onloadend()
  }
}
// Skeleton and local animation keys only. Bind by track name on the original GLB.
const glb = await new GLTFExporter().parseAsync(scene.getObjectByName('draft_root').clone(), {
  binary: true,
  animations: clips,
})
const imported = (await new GLTFLoader().parseAsync(glb, '')).animations
assert.equal(imported.length, 12)
const rig = mount(clone(scene), imported)
const mm = (v) => Number((1000 * v).toFixed(5))
const floor = (target) => Math.min(...target.soles.flat().map((i) => target.vertex(i).y))
const horizontal = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const specs = connections()
for (const [i, spec] of specs.entries()) {
  const clip = imported[i]
  const { name, from, to, seconds, entry, exit, side } = spec
  assert.equal(clip.name, name)
  assert(clip.validate())
  const tracks = (c) => c.tracks.map((t) => [t.name, t.times, t.values])
  assert.deepEqual(tracks(clip), tracks(clips[i]))
  assert.deepEqual(clip.tracks.map((t) => t.name).sort(), animations[0].tracks.map((t) => t.name).sort())
  for (const t of clip.tracks)
    if (t.name.endsWith('.position')) {
      assert.equal(t.name, 'draft_pelvis.position')
      for (let j = 2; j < t.values.length; j += 3) assert.equal(t.values[j], 0)
    }
  const ids = rig.soles[side === 'left' ? 0 : 1]
  function measure(linear) {
    const m = linear ? base : rig
    let slip = 0,
      depth = 0,
      error = 0,
      marks
    for (let k = 0; k <= 512; k++) {
      const u = k / 512,
        t = u * seconds
      if (linear) {
        const before = animations.find((c) => c.name === to).duration
        m.pose({ [from]: entry + t, [to]: exit + t - seconds + before }, { [from]: 1 - u, [to]: u })
      } else {
        m.pose({ [name]: Math.min(clip.duration - 1e-8, t) }, { [name]: 1 })
        if (k === 0 || k === 512) {
          base.pose({ [from]: entry, [to]: exit }, { [from]: 1 - u, [to]: u })
          for (let v = 0; v < rig.body.geometry.attributes.position.count; v++)
            error = Math.max(error, m.vertex(v).distanceTo(base.vertex(v)))
        }
      }
      depth = Math.max(depth, -floor(m))
      const points = ids.map((id) => {
        const v = m.vertex(id, new Vector3())
        v.z += travelAt(spec, u)
        return v
      })
      marks ??= points
      for (const [j, pt] of points.entries()) {
        slip = Math.max(slip, horizontal(pt, marks[j]))
        if (!linear) assert(Math.abs(pt.y) < 0.0005, 'Support lost ' + name)
      }
    }
    return { slipMm: mm(slip), depthMm: mm(depth), ...(linear ? {} : { joinMm: mm(error) }) }
  }
  spec.baseline = measure(true)
  spec.authored = measure(false)
  console.log(name, spec.baseline, spec.authored)
  assert(spec.authored.slipMm < 0.5 && spec.authored.depthMm < 0.5 && spec.authored.joinMm < 0.01, name)
}
const studies = {}
for (const path of routes.paths) {
  const clip = authorRoute(source(), path)
  const actor = mount(clone(scene), [clip])
  const duration = clip.duration
  function at(t) {
    const s = sample(base, path, t, 'distance')
    actor.scene.position.copy(base.scene.position)
    actor.scene.rotation.copy(base.scene.rotation)
    actor.pose({ [clip.name]: Math.min(t, duration - 1e-7) }, { [clip.name]: 1 })
    assert(actor.joints.root.getWorldPosition(new Vector3()).distanceTo(base.scene.position) < 1e-6)
    return s
  }
  function measurePlant({ side, start, stop }) {
    const ids = actor.soles[side === 'left' ? 0 : 1]
    at(start)
    const marks = ids.map((i) => actor.vertex(i, new Vector3()))
    let peak = -1,
      point,
      mark,
      vertexId,
      when
    const times = Array.from({ length: 101 }, (_, j) => start + ((stop - start) * j) / 100)
    for (let j = Math.ceil(start / path.dt); j * path.dt < stop; j++) times.push(j * path.dt)
    for (const t of times) {
      at(t)
      for (const [k, id] of ids.entries()) {
        const p = actor.vertex(id)
        const delta = horizontal(p, marks[k])
        if (delta > peak) {
          peak = delta
          mark = marks[k].toArray()
          point = p.toArray()
          vertexId = id
          when = t
        }
      }
    }
    return { side, start, stop, peakMm: mm(peak), point, mark, vertexId, at: when }
  }
  const contacts = path.tests.distance.contacts.map(measurePlant)
  const added = [{ side: 'left', start: path.start, stop: path.start + 0.117 }]
  if (path.id === 'reverse') added.push({ side: 'left', start: 1.84, stop: 1.91 })
  for (const side of ['left', 'right']) added.push({ side, start: path.stop + 0.16, stop: duration - 1e-6 })
  const extraPlants = added.map(measurePlant)
  assert(
    extraPlants.every((c) => c.peakMm < 0.5),
    'Extra plant drift',
  )
  const worst = contacts.reduce((a, b) => (a.peakMm > b.peakMm ? a : b))
  let depth = 0,
    wallDepth = -Infinity,
    wallAt = null,
    wallVertex = null
  for (let i = 0; i <= duration * 960; i++) {
    const t = i / 960
    const s = at(t)
    depth = Math.max(depth, -floor(actor))
    if (path.id === 'wall' && s.z - path.wallZ < 1 && i % 4 === 0) {
      for (let j = 0; j < actor.body.geometry.attributes.position.count; j++) {
        const d = path.wallZ - actor.vertex(j).z
        if (d > wallDepth) {
          wallDepth = d
          wallAt = t
          wallVertex = j
        }
      }
    }
  }
  const wallDepthMm = mm(Math.max(0, wallDepth)),
    penetrationMm = mm(depth)
  console.log(path.id, worst.peakMm, penetrationMm, wallDepthMm, wallVertex, wallAt)
  assert(worst.peakMm < 0.5 && penetrationMm < 0.5 && wallDepthMm < 0.5, path.id)
  if (path.id === 'wall') assert(wallVertex !== null && wallDepth <= 0)
  studies[path.id] = {
    clock: 'study',
    contacts,
    extraPlants,
    worst,
    wallAt,
    wallDepthMm,
    wallVertex,
    penetrationMm,
  }
}
if (process.argv.includes('--report')) {
  const report = { source: routes.sha256, sha256: hash(Buffer.from(glb)), specs, studies }
  await writeFile(file('transitions.glb'), Buffer.from(glb))
  await writeFile(file('transitions.json'), JSON.stringify(report, null, 2) + '\n')
}
