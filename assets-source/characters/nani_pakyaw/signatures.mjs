// Optional character performances. These never replace the common locomotion or combat actions.
import { AnimationMixer } from 'three'
import { turn, elbow, sides } from '../base_humanoid/animations/keys.mjs'
import {
  bindFeet,
  legPose,
  capture,
  keyClip,
  ease,
} from '../../../tools/character-validator/author-transitions.mjs'

const pulse = (t, a, b, c) => ease((t - a) / (b - a)) * (1 - ease((t - b) / (c - b)))
export function signatures(rig, idle) {
  const bind = bindFeet(rig)
  const mixer = new AnimationMixer(rig.root)
  mixer.clipAction(idle).play()
  mixer.update(0)
  rig.root.updateMatrixWorld(true)
  function performance(name, duration, n, author) {
    return keyClip(rig, name, duration, n, (_, t) => {
      const f = capture(rig)
      author(f, t)
      return legPose(f, rig, bind)
    })
  }
  const guard = (f, t) => {
    const cycle = 2 * Math.PI * t,
      shift = Math.sin(cycle),
      dip = 1 - Math.cos(2 * cycle)
    f.pos.y -= 0.018 * dip
    f.pos.x += 0.029 * shift
    const r = f.rotations
    r.spine = turn(0.063 + 0.028 * dip, 0.105 * shift - 0.105, -0.03 * shift)
    r.chest = turn(0.013, -0.064 + 0.05 * shift)
    r.head = turn(-0.107 - 0.023 * dip, 0.135 - 0.087 * shift, 0.052 * shift)
    for (const [side, s] of sides) {
      r[side + 'Shoulder'] = turn(0, -0.079 * s)
      r[side + 'UpperArm'] = turn(-0.548 - 0.05 * s - 0.063 * s * shift, 0, -s * 0.12)
      r[side + 'Forearm'] = elbow(s, 1.49 - 0.077 * s - 0.082 * dip)
      r[side + 'Hand'] = turn(-0.071, 0, -s * 0.112)
    }
  }
  const bounce = performance('NaniBounce', 1.32, 112, guard)
  const combo = performance('NaniShadowbox', 1.98, 200, (f, t) => {
    guard(f, t * 1.5)
    const left = pulse(t, 0.048, 0.151, 0.242) + pulse(t, 0.351, 0.438, 0.548)
    const right = pulse(t, 0.18, 0.287, 0.399) + pulse(t, 0.535, 0.688, 0.906)
    const slip = pulse(t, 0.424, 0.544, 0.664)
    const r = f.rotations,
      d = left - right
    f.pos.y -= 0.063 * slip + 0.016 * (left + right)
    f.pos.x += 0.045 * slip
    r.spine.multiply(turn(0.077 * (left + right), -0.179 * d, 0.164 * slip))
    r.chest.multiply(turn(0, -0.158 * d))
    r.head.multiply(turn(-0.066 * (left + right), 0.258 * d, -0.088 * slip))
    for (const [side, s] of sides) {
      const hit = s === 1 ? left : right
      const high = s < 0 && t > 0.5
      r[side + 'UpperArm'].slerp(turn(high ? -1.74 : -1.45, 0.083 * s, -0.35 * s), hit)
      r[side + 'Forearm'].slerp(elbow(s, high ? 0.359 : 0.175), hit)
    }
  })
  const salute = performance('NaniSalute', 2.04, 160, (f, t) => {
    const lift = pulse(t, 0, 0.213, 1),
      dip = pulse(t, 0.44, 0.6, 0.81)
    const r = f.rotations
    f.pos.y -= 0.061 * dip
    f.pos.x -= 0.026 * lift
    r.spine.multiply(turn(-0.094 * lift, -0.12 * lift, 0.038 * dip))
    r.head.multiply(turn(-0.078 * lift, 0.132 * lift, -0.097 * lift))
    for (const [side, s] of sides) {
      const rise =
        s === 1 ? pulse(t, 0, 0.214, 0.538) + pulse(t, 0.495, 0.73, 1) : pulse(t, 0.184, 0.442, 0.805)
      r[side + 'UpperArm'].slerp(turn(-0.6, 0, -s * 0.06), lift).slerp(turn(-2.31, 0, 0.11 * s), rise)
      r[side + 'Forearm'].slerp(elbow(s, 1.35), lift).slerp(elbow(s, 0.38), rise)
    }
  })
  const wobble = performance('NaniCloseCall', 2.48, 206, (f, t) => {
    const cheer = pulse(t, 0, 0.19, 0.45)
    const lean =
      pulse(t, 0.236, 0.401, 0.613) -
      0.79 * pulse(t, 0.412, 0.581, 0.75) +
      0.39 * pulse(t, 0.586, 0.733, 0.928)
    const catchSelf = pulse(t, 0.238, 0.44, 0.931)
    f.pos.y -= 0.085 * catchSelf
    f.pos.x += 0.081 * lean
    const r = f.rotations
    r.spine.multiply(turn(-0.122 * cheer + 0.19 * catchSelf, 0, -0.28 * lean))
    r.head.multiply(turn(0.28 * catchSelf, -0.23 * lean, 0.33 * lean))
    for (const [side, s] of sides) {
      r[side + 'UpperArm']
        .slerp(turn(-2.24, 0, 0.13 * s), cheer)
        .slerp(turn(0.17 * s, 0, s * 0.86 + 0.45 * lean), catchSelf)
      r[side + 'Forearm'].slerp(elbow(s, 0.5), Math.max(cheer, catchSelf))
    }
  })
  mixer.stopAllAction()
  rig.root.updateMatrixWorld(true)
  return [bounce, combo, salute, wobble]
}
