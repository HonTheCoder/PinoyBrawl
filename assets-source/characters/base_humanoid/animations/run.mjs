import { Vector3 } from 'three'
import { bake, elbow, sides, turn } from './keys.mjs'

export const runTiming = { duration: 0.5, stance: 0.2, travel: 1.9 }
const { duration, stance, travel } = runTiming
const speed = travel / duration
const reach = (travel * stance) / 2

// Seconds, forward offset, lift, pitch, then their velocities (m/s, rad/s).
// Hermite tangents carry the planted velocity through takeoff and touchdown.
const arc = [
  [duration * stance, -reach, 0, 0, -speed, 0, 0],
  [0.14, -0.257, 0.068, 0.22, -0.6, 2.4, 8],
  [0.18, -0.258, 0.144, 0.55, 0.6, 1.7, 7],
  [0.23, -0.2, 0.179, 0.69, 2, 0, 0],
  [0.3, -0.018, 0.115, 0.32, 3, -0.45, -7],
  [0.37, 0.17, 0.112, -0.07, 2.45, -0.25, -4],
  [0.425, 0.264, 0.121, -0.26, 0.8, -1.35, 0],
  [0.46, 0.267, 0.066, -0.18, -0.5, -2.5, 5],
  [duration, reach, 0, 0, -speed, 0, 0],
]
function shoe(phase, sign) {
  if (phase <= stance) return { offset: new Vector3(0, 0, reach - travel * phase), rotation: turn() }
  const t = phase * duration
  const index = arc.findIndex((key) => key[0] >= t)
  const a = arc[index - 1],
    b = arc[index]
  const span = b[0] - a[0],
    u = (t - a[0]) / span
  function curve(i) {
    return (
      a[i] + (b[i] - a[i]) * u * u * (3 - 2 * u) + span * u * (1 - u) * ((1 - u) * a[i + 3] - u * b[i + 3])
    )
  }
  const out = Math.sin((Math.PI * (phase - stance)) / (1 - stance)) ** 2
  return { offset: new Vector3(sign * 0.014 * out, curve(2), curve(1)), rotation: turn(curve(3)) }
}

export function createRun({ joints }) {
  const rest = joints.pelvis.position.clone()
  return bake(joints, 'Run', duration, 160, (phase) => {
    const a = 2 * Math.PI * (phase - stance / 2)
    const step = -Math.sin(a),
      support = Math.cos(a)
    const hips = rest
      .clone()
      .add(new Vector3(0.028 * support, -0.063 - 0.035 * Math.cos(2 * a) + 0.009 * Math.cos(4 * a), 0))
    const rot = {
      pelvis: turn(0, -0.16 * step, 0.025 * support),
      spine: turn(0.12, 0.15 * step, -0.05 * support),
      chest: turn(0.045 + 0.023 * Math.cos(2 * a - 0.45), 0.16 * step, -0.043 * support),
      neck: turn(-0.08, -0.068 * step),
      head: turn(-0.07 + 0.025 * Math.cos(2 * a - 0.78), -0.069 * step, 0.04 * support),
    }
    const feet = {}
    for (const [side, s] of sides) {
      const swing = -s * Math.sin(a - 0.17)
      feet[side] = shoe((phase + (s === 1 ? 0 : 0.5)) % 1, s)
      rot[side + 'Shoulder'] = turn(0, 0.065 * step, s * 0.032 * Math.cos(2 * a))
      rot[side + 'UpperArm'] = turn(0.64 * swing + 0.14, -0.13 * step, s * (0.133 - 0.022 * swing))
      rot[side + 'Forearm'] = elbow(s, 1.04 - 0.24 * swing + 0.065 * s * Math.cos(a))
      rot[side + 'Hand'] = turn(-0.035 + 0.085 * swing, 0, -s * 0.07)
    }
    return { hips, rot, feet }
  })
}
