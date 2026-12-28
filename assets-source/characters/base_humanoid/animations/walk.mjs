import { Vector3 } from 'three'
import { bake, elbow, sides, turn } from './keys.mjs'

export const walkTiming = { duration: 0.96, stance: 9 / 16, travel: 0.68 }

// One complete stride, from left contact to left contact. During support
// the sole moves back uniformly in model space. The swing polynomial has
// matching speed and acceleration at both boundaries.
function shoe(t, s) {
  const { stance, travel } = walkTiming
  const u = Math.max(0, (t - stance) / (1 - stance))
  const swing = u * u * u * (10 + u * (-15 + 6 * u))
  const rise = Math.sin(Math.PI * u) ** 2
  const z = travel * (stance / 2 - t + swing)
  const tilt = rise * (0.045 + 0.295 * Math.sin(2 * Math.PI * u))
  return {
    offset: new Vector3(s * 0.012 * rise, 0.104 * rise * (1 + 0.13 * Math.sin(2 * Math.PI * u)), z),
    rotation: turn(tilt, 0, 0),
  }
}

export function createWalk({ joints }) {
  const rest = joints.pelvis.position.clone()
  return bake(joints, 'Walk', walkTiming.duration, 96, (phase) => {
    const a = 2 * Math.PI * (phase - 1 / 32)
    const step = Math.cos(a),
      support = Math.sin(a)
    const hips = rest.clone().add(new Vector3(0.048 * support, -0.039 - 0.02 * Math.cos(2 * a - 0.12), 0))
    const rot = {
      pelvis: turn(0, -0.119 * step, 0.046 * support),
      spine: turn(0.061, 0.105 * step, -0.067 * support),
      chest: turn(0.018 * Math.cos(2 * a - 0.37), 0.128 * step, -0.036 * support),
      neck: turn(-0.025, -0.045 * step),
      head: turn(-0.036 + 0.022 * Math.cos(2 * a - 0.46), -0.061 * step, 0.031 * support),
    }
    const feet = {}
    for (const [side, s] of sides) {
      const swing = s * Math.cos(a - 0.1)
      feet[side] = shoe((phase + (s === 1 ? 0 : 0.5)) % 1, s)
      rot[side + 'Shoulder'] = turn(0, 0.047 * step, s * 0.021 * Math.cos(2 * a))
      rot[side + 'UpperArm'] = turn(
        0.415 * swing - 0.042,
        0.045 * step,
        -s * (0.125 + 0.023 * swing - 0.048 * (1 - swing * swing)),
      )
      rot[side + 'Forearm'] = elbow(s, 0.465 - 0.165 * swing + 0.054 * s * Math.sin(a))
      rot[side + 'Hand'] = turn(-0.04 + 0.06 * swing, 0, -s * 0.07)
    }
    return { hips, rot, feet }
  })
}
