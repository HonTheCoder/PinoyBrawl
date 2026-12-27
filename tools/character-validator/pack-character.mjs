// Build from the reviewed Three.js GLB. This packer intentionally supports
// only the single-primitive, single-buffer layout of the shared humanoid.
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { MeshoptEncoder } from 'meshoptimizer'
import { verify } from './verify-character.mjs'

const source = new URL(
  '../../assets-source/characters/base_humanoid/review/base-motion-run.glb',
  import.meta.url,
)
const output = new URL('../../apps/client/public/assets/characters/base-humanoid.glb', import.meta.url)
const docs = new URL('../../assets-source/characters/base_humanoid/handoff/', import.meta.url)

async function pack(bytes) {
  const jsonSize = bytes.readUInt32LE(12)
  const g = JSON.parse(bytes.subarray(20, 20 + jsonSize))
  const bin = bytes.subarray(28 + jsonSize)
  assert.equal(g.buffers.length, 1)
  assert.equal(g.buffers[0].byteLength, bin.length)
  assert.equal(g.meshes.length, 1)
  assert.equal(g.meshes[0].primitives.length, 1)
  assert.equal(g.skins.length, 1)
  assert(!g.extensionsUsed && !g.images)
  const primitive = g.meshes[0].primitives[0]
  const { JOINTS_0, WEIGHTS_0, COLOR_0, POSITION } = primitive.attributes
  const count = g.accessors[POSITION].count
  const views = g.bufferViews.map((v) => bin.subarray(v.byteOffset, v.byteOffset + v.byteLength))
  assert(g.accessors.every((a, i) => a.bufferView === i && !a.byteOffset && !a.sparse))
  assert.equal(views.length, g.accessors.length)
  function array(i, type, width) {
    const a = g.accessors[i]
    assert.equal(views[i].length, a.count * width * type.BYTES_PER_ELEMENT)
    assert(!a.normalized)
    return new type(views[i].buffer, views[i].byteOffset, a.count * width)
  }
  const indices = array(primitive.indices, Uint16Array, 1)
  const ordered = new Uint32Array(indices)
  await MeshoptEncoder.ready
  const [remap, used] = MeshoptEncoder.reorderMesh(ordered, true, false)
  assert.equal(used, count)
  // Retain vertex IDs for the source region and skin checks.
  const originalId = new Uint32Array(count)
  remap.forEach((n, i) => (originalId[n] = i))
  const reordered = Uint16Array.from(ordered, (i) => originalId[i])
  views[primitive.indices] = Buffer.from(reordered.buffer)

  const joints = array(JOINTS_0, Uint16Array, 4)
  const weights = array(WEIGHTS_0, Float32Array, 4)
  const rgb = array(COLOR_0, Float32Array, 3)
  const j8 = new Uint8Array(count * 4)
  const w16 = new Uint16Array(count * 4)
  // RGB16 plus two padding bytes to satisfy vertex alignment.
  const c16 = new Uint16Array(count * 4)
  assert(g.skins[0].joints.length <= 256)
  for (let i = 0; i < count; i++) {
    const start = i * 4
    let sum = 0,
      largest = start
    for (let k = start; k < start + 4; k++) {
      assert(weights[k] >= 0 && weights[k] <= 1)
      w16[k] = Math.round(weights[k] * 65535)
      if (w16[k] > w16[largest]) largest = k
      sum += w16[k]
    }
    assert(Math.abs(65535 - sum) <= 2)
    w16[largest] += 65535 - sum
    for (let k = start; k < start + 4; k++) {
      assert(joints[k] < g.skins[0].joints.length)
      if (w16[k]) j8[k] = joints[k]
    }
    for (let k = 0; k < 3; k++) c16[start + k] = Math.round(rgb[3 * i + k] * 65535)
  }
  function replace(i, arr, normalized) {
    const a = g.accessors[i]
    a.componentType = arr.BYTES_PER_ELEMENT === 1 ? 5121 : 5123
    if (normalized) a.normalized = true
    delete a.min
    delete a.max
    g.bufferViews[i].byteStride = 4 * arr.BYTES_PER_ELEMENT
    views[i] = Buffer.from(arr.buffer)
  }
  replace(JOINTS_0, j8, false)
  replace(WEIGHTS_0, w16, true)
  replace(COLOR_0, c16, true)

  // Export the mesh beside the armature at scene level. Both follow the
  // imported scene. The entire skeleton and its parent chain stay unchanged.
  const mesh = g.nodes.findIndex((n) => n.mesh === 0)
  const facing = g.nodes.find((n) => n.name === 'DraftFacing')
  assert(facing.children.includes(mesh))
  facing.children = facing.children.filter((id) => id !== mesh)
  g.scenes[g.scene].nodes.push(mesh)
  for (const name of ['LeftHandAnchor', 'RightHandAnchor']) {
    g.nodes.find((n) => n.name === name).extras = { role: 'handSocket' }
  }
  // Share identical input times across channels. Preserve every output byte.
  const keep = new Set([
    ...Object.values(primitive.attributes),
    primitive.indices,
    g.skins[0].inverseBindMatrices,
  ])
  for (const animation of g.animations) {
    const first = animation.samplers[0].input
    for (const s of animation.samplers) {
      assert.equal(g.accessors[s.input].type, 'SCALAR')
      assert(views[s.input].equals(views[first]))
      keep.add(first).add(s.output)
      s.input = first
    }
  }
  const ids = [...keep].sort((a, b) => a - b)
  const id = (old) => ids.indexOf(old)
  for (const k of Object.keys(primitive.attributes)) primitive.attributes[k] = id(primitive.attributes[k])
  primitive.indices = id(primitive.indices)
  g.skins[0].inverseBindMatrices = id(g.skins[0].inverseBindMatrices)
  for (const anim of g.animations)
    for (const s of anim.samplers) {
      s.input = id(s.input)
      s.output = id(s.output)
    }
  let size = 0
  g.accessors = ids.map((i, n) => ({ ...g.accessors[i], bufferView: n }))
  g.bufferViews = ids.map((i) => {
    const v = { ...g.bufferViews[i], byteOffset: size, byteLength: views[i].length }
    assert.equal(v.byteLength % 4, 0)
    size += v.byteLength
    return v
  })
  g.buffers[0].byteLength = size
  g.asset.generator += ' + Pinoy Brawl character packer'
  const json = Buffer.from(JSON.stringify(g))
  const chunk = Buffer.alloc(Math.ceil(json.length / 4) * 4, 32)
  json.copy(chunk)
  const header = Buffer.from(bytes.subarray(0, 20))
  header.writeUInt32LE(28 + chunk.length + size, 8)
  header.writeUInt32LE(chunk.length, 12)
  const binaryHeader = Buffer.from(bytes.subarray(20 + jsonSize, 28 + jsonSize))
  binaryHeader.writeUInt32LE(size)
  return Buffer.concat([header, chunk, binaryHeader, ...ids.map((i) => views[i])])
}

const original = await readFile(source)
const build = process.argv.includes('--write')
const packed = build ? await pack(original) : await readFile(output)
const report = await verify(original, packed)
if (build) {
  await mkdir(new URL('.', output), { recursive: true })
  await mkdir(docs, { recursive: true })
  await writeFile(output, packed)
  assert((await readFile(output)).equals(packed))
  await writeFile(new URL('asset-checks.json', docs), JSON.stringify(report, null, 2) + '\n')
}
console.log(report)
