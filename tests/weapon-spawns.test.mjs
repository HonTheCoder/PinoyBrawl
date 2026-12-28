import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Box3, Matrix4, Quaternion, Vector3 } from 'three'

const kinds = ['hanger', 'tsinelas', 'walis', 'walis_tingting', 'dos_por_dos', 'sinturon', 'tabo']
const root = new URL('../apps/client/public/assets/', import.meta.url)

// Read the static Blender exports without a browser, texture decoder or GPU.
function readAsset(path) {
  const data = readFileSync(new URL(path + '.glb', root))
  const end = 20 + data.readUInt32LE(12)
  const json = JSON.parse(data.subarray(20, end))
  const nodes = json.scenes[json.scene].nodes.map(i => json.nodes[i])
  function attribute(index) {
    const a = json.accessors[index]
    const view = json.bufferViews[a.bufferView]
    const offset = end + 8 + (view.byteOffset ?? 0)
    assert.equal(a.byteOffset ?? 0, 0)
    assert.equal(view.byteStride, undefined)
    return data.subarray(offset, offset + view.byteLength)
  }
  return { json, nodes, attribute }
}

const modular = readAsset('maps/bulalord_breakdown_blockout')
const furnished = readAsset('maps/bulalord_breakdown_furnished')

test('Bulalord has one marker per weapon, with a matching furnished placement', () => {
  for (const { nodes } of [modular, furnished]) {
    const weapons = nodes.filter(n => n.extras?.weapon)
    assert.deepEqual(weapons.map(n => n.extras.kind).sort(), [...kinds].sort())
    assert.equal(nodes.filter(n => n.name.startsWith('Spawn_')).length, 4)
  }
  for (const kind of kinds) {
    const name = kind + '_01'
    const marker = modular.nodes.find(n => n.name === name)
    const { mesh, ...placement } = furnished.nodes.find(n => n.name === name)
    assert.deepEqual(placement, marker)
    assert.equal(marker.extras.kind, kind)
    assert.equal(marker.extras.support, 'floor')
    assert.equal(marker.mesh, undefined)
    assert.equal(furnished.json.meshes[mesh].name, kind)
  }
})

for (const kind of kinds) {
  test(kind + ' matches the standalone mesh and has a grounded pivot and local grip', () => {
    const asset = readAsset('props/' + kind)
    assert.equal(asset.nodes.length, 1)
    const [model] = asset.nodes
    const node = furnished.nodes.find(n => n.extras?.kind === kind)
    assert.equal(model.name, kind)
    assert.equal(model.extras.weapon, true)
    assert.deepEqual(node.extras, { ...model.extras, kind, support: 'floor' })
    assert.equal(model.translation ?? model.rotation ?? model.scale ?? model.matrix, undefined)
    const source = asset.json.meshes[model.mesh].primitives
    const placed = furnished.json.meshes[node.mesh].primitives
    assert.equal(source.length, placed.length)
    const transform = new Matrix4().compose(
      new Vector3(...node.translation), new Quaternion(...node.rotation), new Vector3(...(node.scale ?? [1, 1, 1])),
    )
    const local = new Box3()
    const world = new Box3()
    for (const [i, p] of source.entries()) {
      assert.deepEqual(asset.json.materials[p.material], furnished.json.materials[placed[i].material])
      assert.deepEqual(asset.attribute(p.indices), furnished.attribute(placed[i].indices))
      for (const key of ['POSITION', 'NORMAL', 'COLOR_0']) {
        assert.deepEqual(asset.attribute(p.attributes[key]), furnished.attribute(placed[i].attributes[key]))
      }
      const position = asset.json.accessors[p.attributes.POSITION]
      assert.equal(position.type, 'VEC3')
      assert.equal(position.componentType, 5126)
      const bytes = asset.attribute(p.attributes.POSITION)
      assert.equal(bytes.length, position.count * 12)
      const positions = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4)
      const v = new Vector3()
      for (let j = 0; j < positions.length; j += 3) {
        local.expandByPoint(v.fromArray(positions, j))
        world.expandByPoint(v.applyMatrix4(transform))
      }
    }
    assert.equal(model.extras.grip.length, 3)
    assert.ok(model.extras.grip.every(Number.isFinite))
    assert.ok(local.containsPoint(new Vector3(...model.extras.grip)))
    assert.ok(Math.abs(local.min.y) < 1e-5)
    assert.ok(Math.abs(world.min.y) < 1e-5)
    for (const start of furnished.nodes.filter(n => n.name.startsWith('Spawn_'))) {
      assert.ok(world.distanceToPoint(new Vector3(...start.translation)) > 0.5, start.name)
    }
  })
}
