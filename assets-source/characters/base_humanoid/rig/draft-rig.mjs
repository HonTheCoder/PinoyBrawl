import { Bone, Group, Skeleton, SkinnedMesh, Vector3 } from 'three'
import { buildStudy } from '../models/humanoid.mjs'
import { paintSkin } from './skin-weights.mjs'

// Rest landmarks in the sculpt's coordinate system. Roles are internal keys.
// Keep names and facing independent so neither becomes an export convention.
export function buildDraftSkeleton(scale, { names = {} } = {}) {
  const joints = {},
    sockets = {},
    rest = {},
    bones = []
  const labels = new Set(['LeftHandAnchor', 'RightHandAnchor'])
  function joint(role, parent, x, y, z = 0) {
    const bone = new Bone()
    bone.name = names[role] ?? 'draft_' + role
    if (!bone.name || labels.has(bone.name)) throw new Error('Invalid draft joint name for ' + role)
    labels.add(bone.name)
    rest[role] = new Vector3(x, y, z).multiplyScalar(scale)
    bone.position.copy(rest[role])
    if (parent) {
      bone.position.sub(rest[parent])
      joints[parent].add(bone)
    }
    joints[role] = bone
    bones.push(bone)
  }
  joint('root', null, 0, 0)
  joint('pelvis', 'root', 0, 0.58)
  joint('spine', 'pelvis', 0, 0.763)
  joint('chest', 'spine', 0, 0.945)
  joint('neck', 'chest', 0, 1.081)
  joint('head', 'neck', 0, 1.19, 0.01)
  for (const [side, s] of [
    ['left', 1],
    ['right', -1],
  ]) {
    joint(side + 'Shoulder', 'chest', s * 0.107, 1.016)
    joint(side + 'UpperArm', side + 'Shoulder', s * 0.285, 1.003)
    joint(side + 'Forearm', side + 'UpperArm', s * 0.424, 0.812, -0.012)
    joint(side + 'Hand', side + 'Forearm', s * 0.54, 0.603, 0.037)
    joint(side + 'Thigh', 'pelvis', s * 0.139, 0.561)
    joint(side + 'Shin', side + 'Thigh', s * 0.155, 0.36, 0.016)
    joint(side + 'Foot', side + 'Shin', s * 0.155, 0.15, -0.009)
    // The two placeholder names belong to ordinary socket nodes, not bones.
    const socket = new Group()
    socket.name = side === 'left' ? 'LeftHandAnchor' : 'RightHandAnchor'
    socket.position.set(s * 0.06, -0.103, 0.028).multiplyScalar(scale)
    joints[side + 'Hand'].add(socket)
    sockets[side] = socket
  }
  return { joints, bones, sockets }
}

export function createDraftHumanoid(options = {}) {
  const { root, body: source, scale, regions } = buildStudy(options)
  const { joints, bones, sockets } = buildDraftSkeleton(scale, options)
  const index = Object.fromEntries(Object.entries(joints).map(([role, b]) => [role, bones.indexOf(b)]))
  paintSkin(source.geometry, regions, index, scale, options)
  const body = new SkinnedMesh(source.geometry, source.material)
  body.name = 'DraftBody'
  body.castShadow = body.receiveShadow = true
  root.remove(source)
  // An identity controller mount at the soles owns all scene translation.
  // A separate facing correction turns model, joints and sockets as one.
  const facing = new Group()
  facing.name = 'DraftFacing'
  root.add(facing)
  facing.add(body, joints.root)
  root.updateMatrixWorld(true)
  const skeleton = new Skeleton(bones)
  body.bind(skeleton)
  facing.rotation.y = options.facingYaw ?? 0
  root.updateMatrixWorld(true)
  return { root, facing, body, skeleton, joints, sockets, regions }
}
