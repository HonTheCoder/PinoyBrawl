import { Vector3 } from 'three'
import { bake, elbow, sides, turn } from './keys.mjs'

// A relaxed guard. One breath, a small glance and a shift back to center.
export function createIdle({ joints }) {
  const rest = joints.pelvis.position.clone()
  return bake(joints, 'Idle', 3.2, 96, (phase) => {
    const a = 2 * Math.PI * phase
    const breath = -Math.cos(a) + 0.12 * Math.sin(2 * a)
    const shift = Math.sin(a - 0.42)
    const glance = Math.pow(0.5 - 0.5 * Math.cos(a + 0.85), 4)
    const hips = rest
      .clone()
      .add(new Vector3(0.023 * shift, -0.022 + 0.007 * breath - 0.005 * Math.cos(2 * a), 0))
    const rot = {
      pelvis: turn(0, 0.042 * shift, 0.017 * shift),
      spine: turn(0.029 - 0.016 * breath, -0.025 * shift, -0.027 * shift),
      chest: turn(-0.026 * breath, -0.06 * shift, -0.018 * shift),
      neck: turn(0.012 * breath, 0.03 * glance),
      head: turn(
        -0.038 + 0.033 * breath + 0.015 * Math.sin(2 * a),
        0.092 * glance + 0.016 * shift,
        0.024 * glance,
      ),
    }
    const feet = {}
    for (const [side, s] of sides) {
      const lift = Math.sin(a - 0.54 * s)
      rot[side + 'Shoulder'] = turn(0, -s * (0.067 + 0.016 * breath), s * 0.028 * breath)
      rot[side + 'UpperArm'] = turn(-0.235 - 0.057 * s - 0.041 * lift, 0, -s * (0.248 + 0.019 * breath))
      rot[side + 'Forearm'] = elbow(s, 0.97 + 0.095 * s + 0.066 * breath + 0.027 * s * shift)
      rot[side + 'Hand'] = turn(-0.05 + 0.038 * lift, 0, -s * 0.095)
      feet[side] = { offset: new Vector3(), rotation: turn() }
    }
    return { hips, rot, feet }
  })
}
