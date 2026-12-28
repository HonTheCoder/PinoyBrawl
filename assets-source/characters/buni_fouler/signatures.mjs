import { AnimationMixer, Quaternion } from 'three'
import { turn, elbow, sides } from '../base_humanoid/animations/keys.mjs'
import {
  bindFeet,
  legPose,
  capture,
  keyClip,
  ease,
} from '../../../tools/character-validator/author-transitions.mjs'

export const shuffle = { duration: 0.8, distance: 0.208 }
const tau = 2 * Math.PI
const bump = (t, a, b, c) => ease((t - a) / (b - a)) * (1 - ease((t - b) / (c - b)))

// Give the shoulders a beat of lead and the head a delayed reaction.
// Clone first. All lower-body and foot channels remain byte-identical.
function strut(base) {
  const clip = base.clone()
  clip.name = 'Buni' + base.name
  const run = base.name === 'Run'
  for (const track of clip.tracks) {
    const id = track.name.split('.')[0].slice(6)
    if (!['chest', 'spine', 'head', 'leftUpperArm', 'rightUpperArm'].includes(id)) continue
    for (const [i, t] of track.times.entries()) {
      const a = (tau * t) / clip.duration,
        beat = Math.sin(a + 0.69)
      const s = id.startsWith('left') ? 1 : -1
      const q =
        id === 'head'
          ? turn(-0.06 + 0.032 * Math.sin(2 * a), 0.107 * Math.sin(a - 0.6), 0.104 * Math.sin(a - 0.53))
          : id === 'chest'
            ? turn(0, 0.113 * beat, 0.088 * Math.cos(a))
            : id === 'spine'
              ? turn(0, -0.05 * beat, 0.045 * Math.cos(a))
              : turn(0, 0, s * (run ? 0.158 : 0.185) + 0.073 * Math.sin(a))
      new Quaternion()
        .fromArray(track.values, i * 4)
        .multiply(q)
        .normalize()
        .toArray(track.values, i * 4)
    }
  }
  return clip
}
export function signatures(rig, base) {
  const bind = bindFeet(rig)
  const mixer = new AnimationMixer(rig.root)
  mixer.clipAction(base.find((c) => c.name === 'Idle')).play()
  mixer.update(0)
  rig.root.updateMatrixWorld(true)
  const performance = (name, duration, n, pose) =>
    keyClip(rig, name, duration, n, (_, t) => {
      const f = capture(rig)
      pose(f, t, f.rotations)
      return legPose(f, rig, bind)
    })
  const sway = performance('BuniSway', 2.4, 144, (f, t, r) => {
    const a = tau * t,
      hips = Math.sin(a - 0.68),
      bob = 0.5 - 0.5 * Math.cos(2 * a)
    f.pos.x += 0.038 * hips
    f.pos.y -= 0.025 * bob
    r.pelvis = turn(0, 0.11 * hips, 0.064 * hips)
    r.spine = turn(0.018, -0.103 * hips, -0.142 * Math.sin(a))
    r.head = turn(-0.106 + 0.055 * bob, 0.17 * Math.cos(a - 0.52), 0.092 * Math.cos(a))
    for (const [side, s] of sides) {
      r[side + 'UpperArm'] = turn(-0.23 - 0.17 * s * Math.cos(a), 0, 0.08 * s + 0.057 * hips)
      r[side + 'Forearm'] = elbow(s, 0.64 + 0.32 * s * Math.sin(a))
    }
  })
  const steps = sides.map(([lead, d]) =>
    performance(d === 1 ? 'BuniSideLeft' : 'BuniSideRight', shuffle.duration, 144, (f, t, r) => {
      const a = tau * t
      f.pos.x -= d * 0.033 * Math.sin(a)
      f.pos.y -= 0.028 + 0.018 * Math.cos(2 * a)
      r.pelvis = turn(0, 0.066 * d * Math.cos(a), 0.064 * d * Math.sin(a - 0.6))
      r.spine = turn(0.042, -0.08 * d * Math.cos(a), -0.12 * d * Math.sin(a))
      r.head = turn(-0.072, 0.25 * d, 0.084 * d * Math.sin(a - 0.13))
      for (const [i, [side, s]] of sides.entries()) {
        const u = 2 * t - (lead === side ? 0 : 1)
        const lift = u > 0 && u < 1 ? Math.sin(Math.PI * u) ** 2 : 0
        f.feet[i].p.x += d * shuffle.distance * (ease(u) - t)
        f.feet[i].p.y += 0.073 * lift
        f.feet[i].q.copy(turn(0, 0.1 * s * lift, 0.108 * s * lift))
        r[side + 'UpperArm'] = turn(-0.17 + 0.28 * s * Math.cos(a), 0, s * (0.31 + 0.13 * Math.sin(a)))
        r[side + 'Forearm'] = elbow(s, 0.57 + 0.28 * s * Math.sin(a))
      }
    }),
  )
  const dance = performance('BuniHipDance', 2.8, 192, (f, t, r) => {
    const a = tau * t,
      hips = Math.sin(2 * a - 0.7),
      beat = 0.5 - 0.5 * Math.cos(4 * a)
    f.pos.x += 0.075 * hips
    f.pos.y -= 0.032 + 0.04 * beat
    r.pelvis = turn(0.043 * beat, 0.216 * hips, 0.16 * hips)
    r.spine = turn(-0.037, -0.24 * hips, -0.31 * Math.sin(2 * a))
    r.chest = turn(0, 0.125 * Math.sin(2 * a), 0.1 * Math.sin(2 * a))
    r.head = turn(-0.1 + 0.08 * beat, 0.233 * Math.cos(a), 0.15 * Math.sin(2 * a - 0.1))
    for (const [side, s] of sides) {
      const wave = 0.5 + 0.5 * s * Math.cos(a)
      r[side + 'UpperArm'] = turn(-0.22 - 0.84 * wave, 0, s * (0.18 + 1.12 * wave))
      r[side + 'Forearm'] = elbow(s, 0.64 + 0.38 * beat)
      r[side + 'Hand'] = turn(0, 0, 0.25 * s * Math.sin(4 * a))
    }
  })
  const stumble = performance('BuniStagger', 1.64, 146, (f, t, r) => {
    const tilt =
      bump(t, 0, 0.19, 0.45) - 0.8 * bump(t, 0.18, 0.435, 0.685) + 0.389 * bump(t, 0.432, 0.685, 0.915)
    const catchSelf = bump(t, 0.025, 0.245, 0.91)
    f.pos.x += 0.072 * tilt
    f.pos.y -= 0.081 * catchSelf
    r.pelvis.multiply(turn(0, 0.184 * tilt, 0.101 * tilt))
    r.spine.multiply(turn(0.232 * catchSelf, 0, -0.41 * tilt))
    r.head.multiply(turn(-0.233 * catchSelf, 0.215 * tilt, 0.15 * tilt))
    for (const [side, s] of sides) {
      r[side + 'UpperArm'].slerp(turn(0.49 * s * Math.sin(4 * tau * t), 0, s * 0.87 + 0.47 * tilt), catchSelf)
      r[side + 'Forearm'].slerp(elbow(s, 0.54), catchSelf)
    }
  })
  mixer.stopAllAction()
  rig.root.updateMatrixWorld(true)
  return [sway, ...steps, dance, stumble, ...base.filter((c) => ['Walk', 'Run'].includes(c.name)).map(strut)]
}
