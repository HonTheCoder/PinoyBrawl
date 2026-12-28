import { AnimationMixer } from 'three'
import { turn, elbow, sides } from '../base_humanoid/animations/keys.mjs'
import {
  bindFeet,
  capture,
  ease,
  keyClip,
  legPose,
} from '../../../tools/character-validator/author-transitions.mjs'

// Reach out in disbelief, then throw both arms wide. Both soles stay planted.
export function signatures(rig, idle) {
  const bind = bindFeet(rig),
    mixer = new AnimationMixer(rig.root)
  mixer.clipAction(idle).play()
  mixer.update(0)
  rig.root.updateMatrixWorld(true)
  const pulse = (t, a, b, c, d) => ease((t - a) / (b - a)) * (1 - ease((t - c) / (d - c)))
  const reaction = keyClip(rig, 'BakitCupNoodles', 2.8, 168, (_, t) => {
    const f = capture(rig),
      r = f.rotations
    const wind = pulse(t, 0, 0.1, 0.11, 0.23)
    const reach = pulse(t, 0.095, 0.225, 0.36, 0.535)
    const shrug = pulse(t, 0.389, 0.55, 0.76, 1)
    const nod = pulse(t, 0.55, 0.62, 0.63, 0.7) + 0.63 * pulse(t, 0.7, 0.755, 0.77, 0.85)
    f.pos.y -= 0.046 * wind + 0.018 * reach + 0.031 * nod
    f.pos.x += 0.035 * reach - 0.026 * wind
    r.spine.multiply(
      turn(-0.12 * wind + 0.163 * reach - 0.115 * shrug, 0.27 * reach - 0.115 * wind, 0.045 * shrug),
    )
    r.chest.multiply(turn(0, 0.14 * reach))
    r.head.multiply(
      turn(
        0.094 * wind - 0.184 * reach + 0.22 * nod,
        -0.392 * reach + 0.15 * shrug,
        -0.159 * shrug + 0.085 * reach,
      ),
    )
    for (const [side, s] of sides) {
      const lead = s < 0
      r[side + 'UpperArm']
        .slerp(turn(0.19, 0, -s * 0.1), wind)
        .slerp(lead ? turn(-1.49, 0.1, -s * 0.385) : turn(0.12, 0, s * 0.14), reach)
        .slerp(turn(-0.66, 0, 0.51 * s), shrug)
      r[side + 'Forearm']
        .slerp(elbow(s, 0.92), wind)
        .slerp(elbow(s, lead ? 0.27 : 0.94), reach)
        .slerp(elbow(s, 0.97 + 0.26 * nod), shrug)
      r[side + 'Hand'].multiply(turn(-0.15 * shrug, s * 0.21 * reach, s * 0.2 * shrug))
    }
    return legPose(f, rig, bind)
  })
  mixer.stopAllAction()
  rig.root.updateMatrixWorld(true)
  return [reaction]
}
