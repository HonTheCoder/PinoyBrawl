import {
  AnimationClip,
  Euler,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
  VectorKeyframeTrack,
} from 'three'

export const turn = (x = 0, y = 0, z = 0) => new Quaternion().setFromEuler(new Euler(x, y, z, 'YXZ'))
export const sides = [
  ['left', 1],
  ['right', -1],
]
export const elbow = (sign, angle) =>
  new Quaternion().setFromAxisAngle(new Vector3(-0.87, -sign * 0.49, 0).normalize(), angle)

// Authoring only. Solve the knee from the two fixed segment lengths so the
// sole lands at its marked position. Only ordinary local keys leave this file.
function legKeys(joints, frame, side, goal) {
  const hip = joints[side + 'Thigh'].position
  const upper = joints[side + 'Shin'].position
  const lower = joints[side + 'Foot'].position
  const ankle = hip.clone().add(upper).add(lower).add(joints.pelvis.position).add(goal.offset)
  const line = ankle.sub(hip.clone().applyQuaternion(frame.rot.pelvis).add(frame.hips))
  const d = line.length(),
    a = upper.length(),
    b = lower.length()
  if (d >= a + b || d <= Math.abs(a - b)) throw new Error('Unreachable sole mark for ' + side + ' at ' + d)
  line.normalize()
  const near = (d * d + a * a - b * b) / (2 * d)
  const bend = new Vector3(0, 0, 1).addScaledVector(line, -line.z).normalize()
  const thigh = line
    .clone()
    .multiplyScalar(near)
    .addScaledVector(bend, Math.sqrt(a * a - near * near))
  const shin = line.multiplyScalar(d).sub(thigh)
  const swing = (from, to) => new Quaternion().setFromUnitVectors(from.clone().normalize(), to.normalize())
  const qUpper = swing(upper, thigh),
    qLower = swing(lower, shin)
  frame.rot[side + 'Thigh'] = frame.rot.pelvis.clone().invert().multiply(qUpper)
  frame.rot[side + 'Shin'] = qUpper.clone().invert().multiply(qLower)
  frame.rot[side + 'Foot'] = qLower.invert().multiply(goal.rotation)
}

// Take the bind-pose rig as input. Sample once and close the loop exactly.
// There is no track on the scene mount, root joint, facing group or sockets.
export function bake(joints, name, duration, count, author) {
  const frames = [],
    times = []
  for (let i = 0; i < count; i++) {
    const f = author(i / count)
    for (const [side] of sides) legKeys(joints, f, side, f.feet[side])
    times.push((i * duration) / count)
    frames.push(f)
  }
  times.push(duration)
  frames.push(frames[0])
  const tracks = [
    new VectorKeyframeTrack(
      joints.pelvis.name + '.position',
      times,
      frames.flatMap((f) => f.hips.toArray()),
    ),
  ]
  for (const role of Object.keys(frames[0].rot)) {
    const values = frames.flatMap((f) => f.rot[role].toArray())
    tracks.push(new QuaternionKeyframeTrack(joints[role].name + '.quaternion', times, values))
  }
  return new AnimationClip(name, duration, tracks)
}
