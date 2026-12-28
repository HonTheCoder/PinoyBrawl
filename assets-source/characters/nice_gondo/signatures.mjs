import { AnimationMixer } from 'three'
import { turn, elbow, sides } from '../base_humanoid/animations/keys.mjs'
import {
  bindFeet,
  capture,
  ease,
  keyClip,
  legPose,
} from '../../../tools/character-validator/author-transitions.mjs'

// Times are seconds from the Idle seam. Each window lifts one foot off
// its mark. Negative Z is behind the fighter. No controller displacement.
export const cues = {
  NiceHop: { label: 'Awkward hop', duration: 1.36, peak: 0.52, windows: [[[0.21, 0.86]], [[0.38, 0.66]]] },
  NicePlant: { label: 'Foot plant', duration: 1.56, peak: 0.66, windows: [[], [[0.26, 0.94]]] },
  NiceBackstep: {
    label: 'Backstep',
    duration: 2.16,
    peak: 0.94,
    windows: [
      [
        [0.68, 0.97, -0.153],
        [1.66, 1.96, 0],
      ],
      [
        [0.2, 0.61, -0.135],
        [1.29, 1.6, 0],
      ],
    ],
  },
  NiceVictory: {
    label: 'Stomp victory',
    duration: 2.8,
    peak: 1.94,
    windows: [
      [
        [0.19, 0.47],
        [0.67, 1.24],
      ],
      [],
    ],
  },
}
const rise = (t, a, b) => ease((t - a) / (b - a))
const beat = (t, a, b, c, d = b) => rise(t, a, b) * (1 - rise(t, d, c))
function foot(f, i, y, z, pitch = 0, yaw = 0) {
  const { p, q } = f.feet[i]
  p.y += y
  p.z += z
  q.multiply(turn(pitch, yaw))
}
function arms(r, mix, pose) {
  for (const [side, s] of sides) {
    const [forward, spread, bend, twist = 0, wrist = 0] = pose(s)
    r[side + 'UpperArm'].slerp(turn(-forward, twist, spread * s), mix)
    r[side + 'Forearm'].slerp(elbow(s, bend), mix)
    r[side + 'Hand'].slerp(turn(0, 0, s * wrist), mix)
  }
}
function hop(f, t, r) {
  // The poised knee goes first. The support foot leaves late, then
  // catches the body alone before the lifted foot finally lands.
  const dip = beat(t, 0, 0.235, 0.42),
    knee = beat(t, 0.21, 0.455, 0.86, 0.61)
  const catchStep = beat(t, 0.604, 0.747, 1.03)
  const kick = beat(t, 0.38, 0.526, 0.66)
  const u = Math.max(0, Math.min(1, (t - 0.38) / 0.28))
  const arc = 0.096 * 4 * u * (1 - u)
  const balance = beat(t, 0.02, 0.315, 1.04, 0.65)
  const flare = beat(t, 0.196, 0.54, 1.217, 0.705)
  const recoil = beat(t, 0.68, 0.933, 1.32)
  f.pos.x += -0.086 * balance + 0.045 * recoil
  f.pos.y += arc - 0.067 * dip - 0.073 * catchStep - 0.022 * kick
  f.pos.z += 0.024 * dip - 0.031 * catchStep
  foot(f, 0, arc + 0.158 * knee, 0.116 * knee, -0.19 * knee, 0.125 * knee)
  foot(f, 1, arc + 0.039 * kick, -0.069 * kick, 0.142 * kick)
  r.pelvis.multiply(turn(0, -0.126 * knee, 0.065 * balance))
  r.spine.multiply(turn(0.171 * dip + 0.165 * catchStep, -0.09 * flare, 0.155 * balance - 0.235 * recoil))
  r.head.multiply(turn(-0.061 * flare + 0.219 * catchStep, 0.211 * recoil, -0.103 * flare + 0.11 * recoil))
  arms(r, beat(t, 0, 0.31, 1.36, 0.92), (s) => [
    0.098 + 0.46 * s * flare - 0.32 * dip,
    0.14 + (0.734 + 0.138 * s) * flare + 0.16 * recoil,
    0.68 - 0.34 * flare + 0.16 * s * catchStep,
    0,
    0.22 * flare,
  ])
}
function plant(f, t, r) {
  const shift = beat(t, 0, 0.34, 1.36, 0.84)
  const show = beat(t, 0.26, 0.57, 0.94, 0.744)
  const extend = beat(t, 0.347, 0.665, 0.926, 0.732)
  const impact = beat(t, 0.841, 1.015, 1.34)
  const pose = beat(t, 0.03, 0.47, 1.56, 1.12)
  f.pos.x += 0.098 * shift - 0.054 * impact
  f.pos.y -= 0.033 * shift + 0.083 * impact
  f.pos.z += 0.023 * impact
  foot(f, 1, 0.17 * show, 0.177 * extend + 0.023 * show, -0.249 * extend, -0.119 * show)
  r.pelvis.multiply(turn(0, 0.205 * show, -0.063 * shift))
  r.spine.multiply(turn(-0.096 * show + 0.225 * impact, -0.281 * show, -0.145 * shift + 0.19 * impact))
  r.chest.multiply(turn(0, 0.1 * pose, 0))
  r.head.multiply(turn(-0.113 * pose + 0.11 * impact, -0.236 * show, 0.113 * shift))
  arms(r, pose, (s) =>
    s === 1
      ? [0.31, 0.207, 0.98, -0.065, -0.18]
      : [-0.232 + 0.295 * impact, 0.65 + 0.203 * show, 0.42, 0, 0.33],
  )
}
function backstep(f, t, r) {
  // Unequal catches, a look down at the culprit, then two quiet reset steps.
  const a = beat(t, 0.015, 0.298, 0.676, 0.42),
    b = beat(t, 0.475, 0.807, 1.288, 0.97)
  const c = beat(t, 1.08, 1.399, 1.717),
    d = beat(t, 1.468, 1.781, 2.16)
  const tilt = a - b + 0.77 * c - 0.67 * d
  const retreat = beat(t, 0.225, 0.921, 1.89, 1.26)
  const reaction = beat(t, 0, 0.412, 2.16, 1.066)
  const glance = beat(t, 0.807, 1.086, 1.612, 1.244)
  const bob = beat(t, 0.49, 0.65, 0.83) + beat(t, 0.854, 1.01, 1.254)
  f.pos.x += 0.077 * tilt
  f.pos.y -= 0.036 * reaction + 0.047 * bob + 0.028 * (c + d)
  f.pos.z -= 0.15 * retreat
  for (const [i, steps] of cues.NiceBackstep.windows.entries()) {
    const [[start, end, distance], [out, rest]] = steps
    const lift = beat(t, start, (start + end) / 2, end)
    const reset = beat(t, out, (out + rest) / 2, rest)
    foot(
      f,
      i,
      0.097 * lift + 0.071 * reset,
      distance * beat(t, start, end, rest, out),
      0.191 * lift - 0.08 * reset,
    )
  }
  r.pelvis.multiply(turn(0, 0.133 * tilt, -0.086 * tilt))
  r.spine.multiply(turn(-0.28 * reaction + 0.414 * glance, 0.114 * tilt, -0.175 * tilt))
  r.head.multiply(turn(0.138 * reaction + 0.16 * glance, 0.264 * glance - 0.141 * tilt, 0.075 * tilt))
  arms(r, beat(t, 0, 0.32, 2.16, 1.456), (s) => [
    0.32 - 0.502 * s * tilt,
    0.161 + 0.605 * reaction + 0.275 * s * tilt,
    0.56 + 0.23 * s * tilt,
    0,
    0.22 * s * tilt,
  ])
}
function victory(f, t, r) {
  const tease = beat(t, 0.19, 0.34, 0.47)
  const wind = beat(t, 0.67, 0.965, 1.24, 1.051)
  const brace = beat(t, 0.021, 0.32, 1.402, 1.072)
  const slam = beat(t, 1.106, 1.32, 1.67)
  const finish = beat(t, 1.32, 1.74, 2.8, 2.371)
  const settle = beat(t, 1.706, 1.973, 2.61)
  const look = beat(t, 0.27, 0.504, 0.88, 0.648)
  const sweep = beat(t, 0.09, 0.424, 1.63, 1.294)
  f.pos.x += -0.085 * brace + 0.059 * slam + 0.052 * finish
  f.pos.y -= 0.017 * brace + 0.02 * tease + 0.106 * slam + 0.018 * finish - 0.009 * settle
  f.pos.z += 0.043 * slam
  foot(
    f,
    0,
    0.061 * tease + 0.198 * wind,
    0.066 * tease + 0.084 * wind,
    0.125 * tease - 0.21 * wind,
    0.103 * wind,
  )
  r.pelvis.multiply(turn(0, -0.123 * wind + 0.183 * finish, 0.068 * brace - 0.086 * finish))
  r.spine.multiply(
    turn(
      -0.107 * wind + 0.282 * slam,
      -0.18 * wind - 0.38 * finish,
      0.162 * brace - 0.159 * slam + 0.157 * finish,
    ),
  )
  r.head.multiply(
    turn(
      0.355 * look - 0.131 * wind + 0.063 * slam - 0.136 * finish,
      0.204 * look + 0.34 * finish,
      -0.099 * look - 0.132 * finish + 0.052 * settle,
    ),
  )
  arms(r, sweep, (s) => [
    0.11 + 0.27 * s * wind,
    0.25 + (0.67 - 0.156 * s) * wind + 0.354 * slam,
    0.674 - 0.245 * wind,
    0,
    0.238 * wind,
  ])
  // Open presentation arm, opposite fist close to the waist.
  arms(r, finish, (s) =>
    s === 1 ? [0.58, 0.882 + 0.122 * settle, 0.715, -0.28, 0.49] : [-0.26, 0.165, 1.09, -0.061, -0.17],
  )
}
const choreography = { NiceHop: hop, NicePlant: plant, NiceBackstep: backstep, NiceVictory: victory }
export function signatures(rig, base) {
  const bind = bindFeet(rig)
  const mixer = new AnimationMixer(rig.root)
  mixer.clipAction(base.find((c) => c.name === 'Idle')).play()
  mixer.update(0)
  rig.root.updateMatrixWorld(true)
  try {
    return Object.entries(choreography).map(([name, pose]) => {
      const { duration } = cues[name]
      return keyClip(rig, name, duration, Math.round(duration * 100), (time, u) => {
        const f = capture(rig)
        if (u === 0 || u === 1) return f
        pose(f, time, f.rotations)
        return legPose(f, rig, bind)
      })
    })
  } finally {
    mixer.stopAllAction()
    rig.root.updateMatrixWorld(true)
  }
}
