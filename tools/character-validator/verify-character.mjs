import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { AnimationMixer, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
function cacheMisses(indices) {
  const cache = new Set()
  let misses = 0
  for (const id of indices) {
    if (!cache.delete(id)) misses++
    cache.add(id)
    if (cache.size > 16) cache.delete(cache.values().next().value)
  }
  return misses
}
function triangles(index) {
  const faces = []
  for (let i = 0; i < index.length; i += 3)
    faces.push(index[i] * 2 ** 32 + index[i + 1] * 65536 + index[i + 2])
  return faces.sort((a, b) => a - b)
}
async function load(bytes) {
  const { scene, animations } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
  const body = scene.getObjectByName('DraftBody')
  assert(body.isSkinnedMesh && body.material.vertexColors)
  assert.deepEqual(
    animations.map((c) => c.name),
    ['Idle', 'Walk', 'Run'],
  )
  return { scene, animations, body, mixer: new AnimationMixer(scene) }
}
export async function verify(original, packed) {
  const a = await load(original),
    b = await load(packed)
  const geom = b.body.geometry
  const before = a.body.geometry
  const { position, skinIndex, skinWeight, color } = geom.attributes
  assert(packed.length < original.length)
  assert.equal(b.body.parent, b.scene)
  assert.deepEqual(before.attributes.position.array, position.array)
  assert.deepEqual(before.attributes.normal.array, geom.attributes.normal.array)
  assert.deepEqual(triangles(before.index.array), triangles(geom.index.array))
  assert.equal(b.body.skeleton.bones.length, 20)
  assert.deepEqual(a.body.skeleton.boneInverses, b.body.skeleton.boneInverses)
  const hierarchy = (scene) =>
    scene
      .getObjectsByProperty('isBone', true)
      .map((n) => [n.name, n.parent.name, n.position.toArray(), n.quaternion.toArray(), n.scale.toArray()])
  assert.deepEqual(hierarchy(a.scene), hierarchy(b.scene))
  assert.deepEqual(
    a.body.skeleton.bones.map((o) => o.name),
    b.body.skeleton.bones.map((o) => o.name),
  )
  for (const side of ['Left', 'Right']) {
    const socket = side + 'HandAnchor'
    const ref = a.scene.getObjectByName(socket),
      test = b.scene.getObjectByName(socket)
    assert.equal(test.parent.name, ref.parent.name)
    assert.deepEqual(test.position, ref.position)
    assert.deepEqual(test.quaternion.toArray(), ref.quaternion.toArray())
  }
  let maxColorDelta = 0,
    maxWeightDelta = 0
  for (let i = 0; i < position.count; i++) {
    let total = 0
    for (let k = 0; k < 4; k++) {
      const w = skinWeight.getComponent(i, k)
      total += w
      const joint = skinIndex.getComponent(i, k)
      assert.equal(joint, w === 0 ? 0 : before.attributes.skinIndex.getComponent(i, k))
      maxWeightDelta = Math.max(maxWeightDelta, Math.abs(w - before.attributes.skinWeight.getComponent(i, k)))
      if (k < 3)
        maxColorDelta = Math.max(
          maxColorDelta,
          Math.abs(color.getComponent(i, k) - before.attributes.color.getComponent(i, k)),
        )
    }
    assert(Math.abs(total - 1) < 1e-10)
  }
  assert(maxWeightDelta < 0.000025 && maxColorDelta < 0.000008)
  const clips = []
  const p = new Vector3(),
    q = new Vector3()
  for (const [i, clip] of b.animations.entries()) {
    const ref = a.animations[i]
    assert.equal(clip.duration, ref.duration)
    assert(clip.validate())
    const keys = (c) => c.tracks.map((t) => [t.name, t.getInterpolation(), t.times, t.values])
    assert.deepEqual(keys(clip), keys(ref))
    a.mixer.clipAction(ref).play()
    b.mixer.clipAction(clip).play()
    const frames = 2 * (clip.tracks[0].times.length - 1)
    let maxDelta = 0
    for (let f = 0; f <= frames; f++) {
      for (const model of [a, b]) {
        // Exercise the complete scene under a controller-style transform.
        model.scene.position.set(2, -0.5, 3)
        model.scene.rotation.y = 1.27
        model.mixer.setTime((f * clip.duration) / frames)
        model.scene.updateMatrixWorld(true)
      }
      for (let v = 0; v < position.count; v++) {
        a.body.localToWorld(a.body.getVertexPosition(v, p))
        b.body.localToWorld(b.body.getVertexPosition(v, q))
        maxDelta = Math.max(maxDelta, p.distanceTo(q))
      }
    }
    assert(maxDelta < 0.00002, 'Deformation difference (m): ' + maxDelta)
    clips.push({
      name: clip.name,
      seconds: +clip.duration.toFixed(3),
      tracks: clip.tracks.length,
      frames: frames + 1,
      keysIdentical: true,
      maxVertexDeltaMm: maxDelta * 1000,
    })
    a.mixer.stopAllAction()
    b.mixer.stopAllAction()
  }
  const info = (bytes, g) => ({
    bytes: bytes.length,
    sha256: sha(bytes),
    cacheMissesLRU16: cacheMisses(g.index.array),
  })
  return {
    review: info(original, before),
    handoff: info(packed, geom),
    savedPercent: +(100 * (1 - packed.length / original.length)).toFixed(2),
    vertices: position.count,
    triangles: geom.index.count / 3,
    bones: b.body.skeleton.bones.length,
    maxColorDelta,
    maxWeightDelta,
    clips,
  }
}
