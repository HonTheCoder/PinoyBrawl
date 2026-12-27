import assert from 'node:assert/strict'
import { Box3, Group, Vector3 } from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createDraftHumanoid } from '../../assets-source/characters/base_humanoid/rig/draft-rig.mjs'
import { poses, poseDraft } from './pose.mjs'

const at = (node) => node.getWorldPosition(new Vector3())
const same = (a, b, context) => assert(a.distanceTo(b) < 1e-6, context)
const sides = ['left', 'right']
const rig = createDraftHumanoid()
const { root, joints, body, sockets, skeleton } = rig
const bare = createDraftHumanoid({ gloves: false })
const { position, skinIndex, skinWeight } = body.geometry.attributes
const origin = new Vector3()
assert.equal(new Set(skeleton.bones.map((b) => b.name)).size, 20)
assert.equal(skeleton.bones.length, 20)
assert.equal(body.skeleton, skeleton)
assert.deepEqual(
  skeleton.bones.map((b) => b.name),
  bare.skeleton.bones.map((b) => b.name),
)
assert.equal(joints.root.parent, rig.facing)
same(at(joints.root), origin, 'Root must be grounded')
assert.equal(joints.pelvis.parent, joints.root)
assert.equal(joints.spine.parent, joints.pelvis)
assert.equal(joints.chest.parent, joints.spine)
assert.equal(joints.neck.parent, joints.chest)
assert.equal(joints.head.parent, joints.neck)
for (const side of sides) {
  const j = (role) => joints[side + role]
  assert.equal(j('Shoulder').parent, joints.chest)
  assert.equal(j('UpperArm').parent, j('Shoulder'))
  assert.equal(j('Forearm').parent, j('UpperArm'))
  assert.equal(j('Hand').parent, j('Forearm'))
  assert.equal(sockets[side].parent, j('Hand'))
  assert.equal(sockets[side].name, side === 'left' ? 'LeftHandAnchor' : 'RightHandAnchor')
  assert.equal(j('Thigh').parent, joints.pelvis)
  assert.equal(j('Shin').parent, j('Thigh'))
  assert.equal(j('Foot').parent, j('Shin'))
  for (const [proximal, distal] of [
    ['Forearm', 'Hand'],
    ['Shin', 'Foot'],
  ]) {
    const axis = j(proximal).position.clone().normalize().cross(j(distal).position.clone().normalize())
    assert(axis.length() > 0.05, 'IK chain is straight at rest')
  }
  assert.equal(Math.sign(at(sockets[side]).x), side === 'left' ? 1 : -1)
}
const v = new Vector3(),
  rest = new Vector3()
for (let i = 0; i < position.count; i++) {
  let sum = 0
  for (let slot = 0; slot < 4; slot++) {
    const idx = skinIndex.getComponent(i, slot)
    const weight = skinWeight.getComponent(i, slot)
    assert(idx < skeleton.bones.length && weight >= 0 && weight <= 1)
    sum += weight
  }
  assert(Math.abs(sum - 1) < 1e-6)
  same(body.getVertexPosition(i, v), rest.fromBufferAttribute(position, i), 'Bind changed rest geometry')
}
const initial = { left: at(sockets.left), right: at(sockets.right) }
for (const pose of poses) {
  poseDraft(rig, pose)
  poseDraft(bare, pose)
  same(at(joints.root), origin, 'Unexpected root motion')
  for (const side of sides) {
    const current = at(sockets[side])
    same(current, at(bare.sockets[side]), 'Gloves changed hand reach')
    if (pose === side) assert(current.z > initial[side].z + 0.4)
    else if (pose === 'rest' || sides.includes(pose)) same(current, initial[side], 'Opposite hand moved')
    else assert(current.distanceTo(initial[side]) > 0.005, pose + ' did not move ' + side + ' as expected')
  }
  for (let i = 0; i < position.count; i++) {
    body.getVertexPosition(i, v)
    assert(Number.isFinite(v.lengthSq()))
  }
  for (const r of rig.regions.filter((r) => r.role === 'hand')) {
    const side = r.side === 1 ? 'left' : 'right'
    const center = at(sockets[side])
    const bounds = new Box3()
    for (let i = r.start; i < r.end; i++) {
      const point = body.getVertexPosition(i, v)
      bounds.expandByPoint(point)
      rest.fromBufferAttribute(position, i)
      assert(Math.abs(point.distanceTo(center) - rest.distanceTo(initial[side])) < 1e-6, 'Glove stretched')
    }
    assert(bounds.containsPoint(center))
  }
}
poseDraft(rig, 'rest')
const mount = new Group()
mount.add(root)
mount.position.set(3, 1, -2)
mount.rotation.y = 1.17
mount.updateMatrixWorld(true)
for (const side of sides)
  same(at(sockets[side]), initial[side].clone().applyMatrix4(mount.matrixWorld), 'Controller mounting')
mount.remove(root)
root.updateMatrixWorld(true)
const alternate = createDraftHumanoid({ names: { leftHand: 'test_L' }, facingYaw: Math.PI })
assert.equal(alternate.joints.leftHand.name, 'test_L')
same(at(alternate.sockets.left), initial.left.clone().applyAxisAngle(new Vector3(0, 1, 0), Math.PI), 'Facing')
same(at(alternate.joints.root), origin, 'Axis change shifted root')
console.log(
  'Rig checks passed:',
  poses.length,
  'poses, hierarchy, arm and leg bends, weights, socket independence, glove invariance, controller transforms and alternate conventions.',
)

// Three's binary writer needs FileReader in Node. No files are emitted.
globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer()
    this.onloadend()
  }
}
const binary = await new GLTFExporter().parseAsync(root, { binary: true })
const { scene } = await new GLTFLoader().parseAsync(binary, '')
scene.updateMatrixWorld(true)
const restored = scene.getObjectByName(body.name)
assert(restored.isSkinnedMesh)
assert.deepEqual(
  restored.skeleton.bones.map((b) => b.name),
  skeleton.bones.map((b) => b.name),
)
for (const b of skeleton.bones) {
  const imported = scene.getObjectByName(b.name)
  assert.equal(imported.parent.name, b.parent.name)
  same(at(imported), at(b), 'Joint moved on reimport')
}
const restoredJoints = Object.fromEntries(
  Object.entries(joints).map(([role, b]) => [role, scene.getObjectByName(b.name)]),
)
for (const pose of poses) {
  poseDraft(rig, pose)
  poseDraft({ root: scene, joints: restoredJoints, body: restored }, pose)
  for (const side of sides) {
    const imported = scene.getObjectByName(sockets[side].name)
    assert.equal(imported.parent.name, sockets[side].parent.name)
    same(at(imported), at(sockets[side]), 'Reimported socket drift')
  }
  for (let i = 0; i < position.count; i++) {
    same(restored.getVertexPosition(i, v), body.getVertexPosition(i, rest), 'Reimported skin drift')
  }
}
console.log(
  'GLB in-memory round trip passed:',
  binary.byteLength,
  'bytes,',
  position.count,
  'vertices checked in each pose.',
)
