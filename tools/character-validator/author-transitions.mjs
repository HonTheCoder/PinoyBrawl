// Offline pose authoring for the review rig. No controller, live IK or world keys.
import { AnimationClip, Quaternion, QuaternionKeyframeTrack, Vector3, VectorKeyframeTrack } from 'three'
export const sides = ['left', 'right']
export const ease = (t) => {
  const u = Math.max(0, Math.min(1, t))
  return u * u * u * (10 + u * (-15 + 6 * u))
}
const identity = new Quaternion()
export const point = (node) => node.getWorldPosition(new Vector3())
export const orientation = (node) => node.getWorldQuaternion(new Quaternion())

// Use the bind offsets so the same marks work on either support leg.
export function bindFeet(rig) {
  const { joints } = rig
  return sides.map((side) => {
    const ankle = point(joints[side + 'Foot'])
    const upper = joints[side + 'Shin'].position.clone()
    const lower = joints[side + 'Foot'].position.clone()
    return { ankle, upper, lower, side }
  })
}
export function capture(rig) {
  const { joints } = rig
  return {
    pos: joints.pelvis.position.clone(),
    rotations: Object.fromEntries(
      Object.entries(joints)
        .filter(([k]) => k !== 'root')
        .map(([k, j]) => [k, j.quaternion.clone()]),
    ),
    feet: sides.map((side) => {
      const joint = joints[side + 'Foot']
      return { p: point(joint), q: orientation(joint) }
    }),
  }
}
export function between(a, b, mix) {
  a.pos.lerp(b.pos, mix)
  for (const k in a.rotations) a.rotations[k].slerp(b.rotations[k], mix)
  for (let i = 0; i < 2; i++) {
    a.feet[i].p.lerp(b.feet[i].p, mix)
    a.feet[i].q.slerp(b.feet[i].q, mix)
  }
  return a
}

// Match the source knee plane. Solve once per authored key and discard the
// targets. This uses the actual segment lengths, never scales a limb.
export function legPose(frame, rig, bind) {
  const r = frame.rotations
  const hip = ({ side }) =>
    rig.joints[side + 'Thigh'].position.clone().applyQuaternion(r.pelvis).add(frame.pos)
  let lowerBy = 0
  for (const [i, b] of bind.entries()) {
    const delta = hip(b).sub(frame.feet[i].p)
    const reach = b.upper.length() + b.lower.length() - 0.002
    const available = reach ** 2 - delta.x ** 2 - delta.z ** 2
    if (available <= 0) throw Error('Unreachable ankle in ' + b.side)
    lowerBy = Math.max(lowerBy, delta.y - Math.sqrt(available))
  }
  frame.pos.y -= lowerBy
  for (const [i, b] of bind.entries()) {
    const { side, upper, lower } = b
    const goal = frame.feet[i]
    const axis = goal.p.clone().sub(hip(b))
    const d = axis.length(),
      a = upper.length(),
      c = lower.length()
    if (d >= a + c || d <= Math.abs(a - c)) throw Error('Unreachable ' + side + ' at ' + d)
    axis.normalize()
    const along = (a * a + d * d - c * c) / (2 * d)
    const forward = new Vector3(0, 0, 1)
    forward.addScaledVector(axis, -axis.z).normalize()
    const thigh = axis
      .clone()
      .multiplyScalar(along)
      .addScaledVector(forward, Math.sqrt(a * a - along * along))
    const shin = axis.multiplyScalar(d).sub(thigh)
    const swing = (rest, target) =>
      new Quaternion().setFromUnitVectors(rest.clone().normalize(), target.normalize())
    const qu = swing(upper, thigh),
      ql = swing(lower, shin)
    r[side + 'Thigh'] = r.pelvis.clone().invert().multiply(qu)
    r[side + 'Shin'] = qu.clone().invert().multiply(ql)
    r[side + 'Foot'] = ql.invert().multiply(goal.q)
  }
  return frame
}

export function keyClip(rig, name, seconds, count, author) {
  const frames = [],
    times = []
  for (let i = 0; i <= count; i++) {
    const time = (seconds * i) / count
    frames.push(author(time, i / count))
    times.push(time)
  }
  const tracks = [
    new VectorKeyframeTrack(
      rig.joints.pelvis.name + '.position',
      times,
      frames.flatMap((f) => f.pos.toArray()),
    ),
  ]
  for (const role of Object.keys(frames[0].rotations)) {
    let last
    const values = []
    for (const f of frames) {
      const q = f.rotations[role].normalize()
      const flip = last && last.dot(q) < 0
      if (flip) q.set(-q.x, -q.y, -q.z, -q.w)
      values.push(...q.toArray())
      last = q
    }
    tracks.push(new QuaternionKeyframeTrack(rig.joints[role].name + '.quaternion', times, values))
  }
  return new AnimationClip(name, seconds, tracks)
}

const pace = { Idle: 0, Walk: 0.68 / 0.96, Run: 3.8 }
const mid = { Idle: 0, Walk: 0.27, Run: 0.05 }
const period = { Idle: 3.2, Walk: 0.96, Run: 0.5 }
export function travelAt(spec, u) {
  const { from, to, seconds } = spec
  const a = pace[from],
    b = pace[to]
  if (from === 'Idle' && to === 'Run') return (seconds * b * u ** 3) / 3
  if (from === 'Run' && to === 'Idle') return (seconds * a * (1 - (1 - u) ** 3)) / 3
  return seconds * (a * u + ((b - a) * u * u) / 2)
}
export function connections() {
  const list = []
  for (const [low, high, seconds] of [
    ['Idle', 'Walk', 0.32],
    ['Idle', 'Run', 0.15],
    ['Walk', 'Run', 0.14],
  ]) {
    for (const [from, to] of [
      [low, high],
      [high, low],
    ])
      for (const side of sides) {
        const spec = { name: from + 'To' + to + (side === 'left' ? '_L' : '_R'), side, from, to, seconds }
        spec.distance = travelAt(spec, 1)
        spec.startZ =
          low === 'Idle'
            ? from === 'Idle'
              ? 0
              : spec.distance
            : from === 'Run'
              ? 0.19
              : spec.distance - 0.19
        spec.endZ = spec.startZ - spec.distance
        const clock = (clip, z) =>
          clip === 'Idle' ? 0 : mid[clip] - z / pace[clip] + (side === 'left' ? 0 : period[clip] / 2)
        spec.entry = clock(from, spec.startZ)
        spec.exit = clock(to, spec.endZ)
        list.push(spec)
      }
  }
  return list
}

export function authorConnections(rig) {
  const bind = bindFeet(rig)
  const read = (clip, t) => {
    rig.pose({ [clip]: (t + period[clip]) % period[clip] }, { [clip]: 1 })
    return capture(rig)
  }
  return connections().map((spec) => {
    const { name, side, from, to, entry, exit, seconds } = spec
    return keyClip(rig, name, seconds, Math.ceil(seconds * 320), (t, u) => {
      const z = spec.startZ - travelAt(spec, u)
      // Both source poses are sampled relative to the same supporting foot.
      const ta = from === 'Idle' ? entry + t : entry + (spec.startZ - z) / pace[from]
      const tb = to === 'Idle' ? exit + t - seconds : exit + (spec.endZ - z) / pace[to]
      const frame = between(read(from, ta), read(to, tb), ease(u))
      if (u === 0 || u === 1) return frame
      const i = sides.indexOf(side)
      frame.feet[i].p.copy(bind[i].ankle)
      frame.feet[i].p.z += z
      frame.feet[i].q.copy(identity)
      return legPose(frame, rig, bind)
    })
  })
}
