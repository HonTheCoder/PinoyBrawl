import { Quaternion, Vector3 } from 'three'
const identity = new Quaternion()

// Static pivot checks for the viewer. No clips, root motion, IK or physics.
export const poses = ['rest', 'left', 'right', 'guard', 'step', 'block', 'flex', 'wrist']

export function poseDraft({ root, joints, body }, pose, amount = 1) {
  if (!poses.includes(pose)) throw new Error('Unknown test pose')
  for (const joint of Object.values(joints)) joint.quaternion.identity()
  for (const [side, s] of [
    ['left', 1],
    ['right', -1],
  ]) {
    if (pose === 'block') {
      joints[side + 'Shoulder'].rotation.z = s * 0.14
      joints[side + 'UpperArm'].rotation.z = s * 0.78
      const armAxis = joints[side + 'Forearm'].position.clone().normalize()
      joints[side + 'UpperArm'].rotateOnAxis(armAxis, -s * 1.08)
      joints[side + 'Forearm'].quaternion.setFromAxisAngle(new Vector3(-0.87, -s * 0.49, 0).normalize(), 1.45)
      joints[side + 'Hand'].rotation.z = -s * 0.16
    }
    if (pose === 'wrist') {
      joints[side + 'UpperArm'].rotation.set(-0.52, 0, s * 0.43)
      joints[side + 'Forearm'].quaternion.setFromAxisAngle(new Vector3(-0.87, -s * 0.49, 0).normalize(), 0.64)
      joints[side + 'Hand'].rotation.set(s * 0.63, s * 0.43, 0.26)
    }
    if (pose !== side && pose !== 'guard') continue
    const guard = pose === 'guard'
    joints[side + 'Shoulder'].rotation.y = s * (guard ? -0.06 : -0.16)
    joints[side + 'UpperArm'].rotation.set(guard ? -0.53 : -1.29, 0, -s * (guard ? 0.33 : 0.5), 'XYZ')
    const hinge = new Vector3(-0.87, -s * 0.49, 0).normalize()
    joints[side + 'Forearm'].quaternion.setFromAxisAngle(hinge, guard ? 1.59 : 0.25)
    joints[side + 'Hand'].rotation.z = -s * 0.12
  }
  if (pose === 'step') {
    joints.leftThigh.rotation.x = -0.96
    joints.leftShin.rotation.x = 1.26
    joints.leftFoot.rotation.x = -0.29
    joints.chest.rotation.y = 0.12
    joints.head.rotation.y = -0.12
  }
  if (pose === 'flex') {
    joints.rightThigh.rotation.x = -1.15
    joints.rightShin.rotation.x = 1.91
    joints.rightFoot.rotation.x = -0.42
    joints.leftUpperArm.rotation.set(-0.45, 0, 0.06)
    joints.leftForearm.quaternion.setFromAxisAngle(new Vector3(-0.87, -0.49, 0).normalize(), 1.91)
    joints.leftHand.rotation.z = -0.22
    joints.rightUpperArm.rotation.z = -0.42
  }
  // Blend from rest to the selected pose without creating animation tracks.
  for (const joint of Object.values(joints)) joint.quaternion.slerp(identity, 1 - amount)
  root.updateMatrixWorld(true)
  body.computeBoundingSphere()
}
