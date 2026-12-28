import assert from 'node:assert/strict'
import { AnimationMixer, Box3, Triangle, Vector3, Vector4 } from 'three'
import { createDraftHumanoid } from '../../assets-source/characters/base_humanoid/rig/draft-rig.mjs'
import { poseDraft, poses } from './pose.mjs'
import { touches } from './contact.mjs'

import { createIdle } from '../../assets-source/characters/base_humanoid/animations/idle.mjs'
import { createWalk } from '../../assets-source/characters/base_humanoid/animations/walk.mjs'

import { createRun } from '../../assets-source/characters/base_humanoid/animations/run.mjs'
import { mount } from './replay.mjs'
import { authorConnections } from './author-transitions.mjs'
import { authorRoute } from './author-replay.mjs'
import { readFile } from 'node:fs/promises'
import { createActions } from '../../assets-source/characters/base_humanoid/animations/actions.mjs'
const actionsOnly = process.argv.includes('--actions')
const routesOnly = process.argv.includes('--studies')
const connectionsOnly = process.argv.includes('--transitions')
const runOnly = process.argv.includes('--run')
const gloves = !process.argv.includes('--bare')
const rig = createDraftHumanoid({ gloves })
const { body, regions, joints, sockets, skeleton } = rig
const { position, skinIndex, skinWeight } = body.geometry.attributes
const indices = body.geometry.index.array
const points = Array.from({ length: position.count }, (_, i) =>
  new Vector3().fromBufferAttribute(position, i),
)
const seen = new Set()
const parts = new Map()
const owner = []
// Check correspondence on the actual skin, independently of the transforms.
for (const { role, side, start, end } of regions) {
  const key = role + side
  const part = { faces: [], bounds: new Box3() }
  parts.set(key, part)
  for (let i = start; i < end; i++) {
    assert(!owner[i])
    owner[i] = part
    const forbidden = side === 1 ? 'right' : 'left'
    for (let k = 0; k < 4; k++) {
      const w = skinWeight.getComponent(i, k)
      if (w === 0) continue
      const bone = skeleton.bones[skinIndex.getComponent(i, k)]
      seen.add(bone)
      if (side !== 0) assert(!bone.name.startsWith('draft_' + forbidden), 'Crossed limb weights')
      if (role === 'hand') {
        assert.equal(bone, side === 1 ? joints.leftHand : joints.rightHand)
        assert.equal(w, 1, 'Flexible padding')
      }
    }
  }
}
for (const bone of skeleton.bones)
  if (bone !== joints.root) assert(seen.has(bone), 'Unused joint ' + bone.name)
for (let i = 0; i < indices.length; i += 3) {
  const ids = indices.subarray(i, i + 3)
  const [a, b, c] = ids
  const triangle = new Triangle(points[a], points[b], points[c])
  const part = owner[a]
  assert(part === owner[b] && part === owner[c])
  part.faces.push({
    triangle,
    ids,
    normal: triangle.getNormal(new Vector3()),
    area: triangle.getArea(),
    box: new Box3(),
  })
}

const direction = new Vector4(),
  reference = new Vector3(),
  geometric = new Vector3()
let minimum = Infinity,
  maximum = 0,
  samples = 0
function inspect(label) {
  samples++
  for (let i = 0; i < points.length; i++) body.getVertexPosition(i, points[i])
  for (const [name, part] of parts) {
    part.bounds.makeEmpty()
    for (const { triangle, ids, normal, area, box } of part.faces) {
      box.makeEmpty().expandByPoint(triangle.a).expandByPoint(triangle.b).expandByPoint(triangle.c)
      part.bounds.union(box)
      const ratio = triangle.getArea() / area
      minimum = Math.min(minimum, ratio)
      maximum = Math.max(maximum, ratio)
      // Compare geometric winding to the transported bind face, not world
      // orientation. w=0 excludes translations when rotating the normal.
      reference.set(0, 0, 0)
      for (const i of ids) {
        direction.set(normal.x, normal.y, normal.z, 0)
        body.applyBoneTransform(i, direction)
        reference.add(direction)
      }
      const dot = triangle.getNormal(geometric).dot(reference.normalize())
      assert(dot > 0, label + ' folded ' + name + ' at ' + ids[0])
      assert(ratio > 0.08 && ratio < 3, label + ' extreme area ratio ' + ratio + ' on ' + name)
    }
  }
  for (const side of [-1, 1]) {
    const pairs = [
      ['torso0', 'sleeve' + side],
      ['sleeve' + side, 'arm' + side],
      ['arm' + side, 'hand' + side],
      ['shorts' + side, 'leg' + side],
      ['leg' + side, 'sock' + side],
      ['sock' + side, 'shoe' + side],
    ]
    for (const [a, b] of pairs)
      assert(touches(parts.get(a), parts.get(b)), label + ' gap between ' + a + ' and ' + b)
    const socket = side === 1 ? sockets.left : sockets.right
    assert(parts.get('hand' + side).bounds.containsPoint(socket.getWorldPosition(reference)))
  }
}
// Mirror the asymmetric stress poses across X, including the axial sign
// change for Y and Z rotations. The rest skeleton is bilateral.
function mirror() {
  const source = Object.fromEntries(
    Object.entries(joints).map(([id, joint]) => [id, joint.quaternion.clone()]),
  )
  for (const [id, joint] of Object.entries(joints)) {
    const other = id.startsWith('left') ? id.replace('left', 'right') : id.replace(/^right/, 'left')
    const q = source[other]
    joint.quaternion.set(q.x, -q.y, -q.z, q.w)
  }
  rig.root.updateMatrixWorld(true)
}
if (actionsOnly || routesOnly || connectionsOnly || runOnly || process.argv.includes('--clips')) {
  const mixer = new AnimationMixer(rig.root)
  let clips
  if (actionsOnly) {
    clips = createActions(rig)
    const selected = process.argv.find((arg) => arg.startsWith('--only='))
    if (selected) clips = clips.filter((c) => selected.slice(7).split(',').includes(c.name))
    assert(clips.length)
  } else if (routesOnly) {
    const { paths } = JSON.parse(await readFile(new URL('./integration.json', import.meta.url)))
    clips = paths.map((path) => {
      const m = createDraftHumanoid({ gloves })
      return authorRoute(mount(m.root, [createIdle(m), createWalk(m), createRun(m)]), path)
    })
  } else if (connectionsOnly) {
    const model = createDraftHumanoid({ gloves })
    clips = authorConnections(mount(model.root, [createIdle(model), createWalk(model), createRun(model)]))
  } else clips = runOnly ? [createRun(rig)] : [createIdle(rig), createWalk(rig)]
  for (const clip of clips) {
    mixer.clipAction(clip).play()
    const count = actionsOnly
      ? Math.ceil(clip.duration * 60)
      : routesOnly
        ? Math.round(clip.duration * 60)
        : (clip.tracks[0].times.length - 1) * (runOnly ? 2 : 1)
    for (let i = 0; i <= (actionsOnly ? count : count - 1); i++) {
      mixer.setTime(Math.min(clip.duration - 1e-7, (clip.duration * i) / count))
      rig.root.updateMatrixWorld(true)
      inspect(clip.name + ' sample ' + i)
      for (const side of [-1, 1]) {
        for (const neighbor of [
          'torso0',
          'shorts' + side,
          'leg' + side,
          ...(actionsOnly ? ['head0', 'hand' + -side] : []),
        ]) {
          assert(
            !touches(parts.get('hand' + side), parts.get(neighbor)),
            clip.name + ' hand clipped ' + neighbor + ' on sample ' + i,
          )
        }
      }
    }
    mixer.stopAllAction()
  }
} else
  for (const pose of poses) {
    for (const fraction of pose === 'rest' ? [1] : [0.2, 0.4, 0.6, 0.8, 1]) {
      poseDraft(rig, pose, fraction)
      inspect(pose + ' ' + fraction)
      if (['step', 'flex', 'wrist'].includes(pose)) {
        mirror()
        inspect('mirrored ' + pose + ' ' + fraction)
      }
    }
  }
console.log(
  'Skin checks passed:',
  gloves ? 'gloves' : 'bare hands',
  samples,
  'samples,',
  indices.length / 3,
  'faces each. Area ratios',
  minimum.toFixed(3),
  'to',
  maximum.toFixed(3),
)
