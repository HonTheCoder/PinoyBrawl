// Run with node tools/character-validator/check.mjs from the repository root.
import assert from 'node:assert/strict'
import { Box3, Color, Triangle, Vector3 } from 'three'
import { createBaseHumanoid } from '../../assets-source/characters/base_humanoid/models/humanoid.mjs'

import { touches } from './contact.mjs'

const root = createBaseHumanoid()
const bounds = new Box3().setFromObject(root, true)
assert(Math.abs(bounds.min.y) < 1e-6, 'Feet must touch the ground')
assert(Math.abs(bounds.max.y - 1.8) < 1e-6, 'Unexpected study height')
assert(Math.abs(bounds.min.x + bounds.max.x) < 1e-6, 'Off-center stance')
const geometry = root.children[0].geometry
const { position, normal, color } = geometry.attributes
const indices = geometry.index.array
for (const attribute of [position, normal, color]) {
  assert.equal(attribute.count, position.count)
  assert(attribute.array.every(Number.isFinite))
}
const vertices = Array.from({ length: position.count }, (_, i) => {
  const length = new Vector3().fromBufferAttribute(normal, i).length()
  assert(Math.abs(length - 1) < 0.001, 'Invalid normal at vertex ' + i)
  return new Vector3().fromBufferAttribute(position, i)
})

// Keep track of the closed shells inside the single draw mesh. The study
// uses intersecting forms, so a disconnected surface can indicate a floater.
function components(count) {
  const parent = Array.from({ length: count }, (_, i) => i)
  function find(i) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]]
      i = parent[i]
    }
    return i
  }
  return {
    find,
    connect(a, b) {
      parent[find(b)] = find(a)
    },
  }
}
const weld = components(position.count)
const edges = new Set()
const faces = []
for (let i = 0; i < indices.length; i += 3) {
  const [a, b, c] = indices.subarray(i, i + 3)
  assert(Math.max(a, b, c) < vertices.length)
  const triangle = new Triangle(vertices[a], vertices[b], vertices[c])
  assert(triangle.getArea() > 1e-12, 'Degenerate face ' + i / 3)
  faces.push({ triangle, vertex: a, box: new Box3().setFromPoints([vertices[a], vertices[b], vertices[c]]) })
  for (const [u, v] of [
    [a, b],
    [b, c],
    [c, a],
  ]) {
    weld.connect(u, v)
    assert(!edges.has(u + ':' + v), 'Duplicate directed edge')
    edges.add(u + ':' + v)
  }
}
for (const key of edges) {
  const [a, b] = key.split(':')
  assert(edges.has(b + ':' + a), 'Open edge ' + key)
}
const shells = new Map()
for (const face of faces) {
  const key = weld.find(face.vertex)
  if (!shells.has(key))
    shells.set(key, { faces: [], bounds: new Box3(), shade: new Color().fromBufferAttribute(color, key) })
  const part = shells.get(key)
  part.bounds.union(face.box)
  part.faces.push(face)
}

const parts = Array.from(shells.values())
const contact = components(parts.length)
for (let i = 0; i < parts.length; i++) {
  for (let j = 0; j < i; j++) {
    if (contact.find(i) !== contact.find(j) && touches(parts[i], parts[j])) contact.connect(i, j)
  }
}
const detached = parts.filter((_, i) => contact.find(i) !== contact.find(0))
for (const part of detached) {
  console.error(
    'Detached',
    part.shade.getHexString(),
    part.bounds
      .getCenter(new Vector3())
      .toArray()
      .map((v) => v.toFixed(3)),
  )
}
assert.equal(detached.length, 0, 'Detached shells in neutral pose')
console.log(
  'Study checks passed:',
  position.count,
  'vertices,',
  faces.length,
  'triangles,',
  parts.length,
  'closed shells',
)
