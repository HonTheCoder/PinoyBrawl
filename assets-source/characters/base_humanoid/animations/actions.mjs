// Three.js authoring only. The action file contains local keys on the approved rig.
import { AnimationMixer, Vector3 } from 'three'
import { turn, elbow, sides } from './keys.mjs'
import { createIdle } from './idle.mjs'
import { createRun, runTiming } from './run.mjs'
import {
  bindFeet,
  legPose,
  between,
  capture,
  keyClip,
  ease,
} from '../../../../tools/character-validator/author-transitions.mjs'

export const sprint = { speed: 5.8, duration: 0.4, plant: 0.38 / 5.8 }
export const groups = {
  Movement: ['Sprint', 'Jump', 'AirborneFall', 'Landing'],
  Combat: [
    'PunchLeft',
    'PunchRight',
    'GrabLeft',
    'GrabRight',
    'GrabTwo',
    'Carry',
    'ThrowCharge',
    'ThrowRelease',
  ],
  Recovery: ['Stumble', 'GetUpFaceUp', 'GetUpFaceDown', 'LedgeHang'],
  Celebration: ['Victory'],
}
export const loops = ['Sprint', 'AirborneFall', 'Carry', 'LedgeHang']
const tau = 2 * Math.PI
const ramp = (t, a, b) => ease((t - a) / (b - a))
const pulse = (t, a, b, c) => ramp(t, a, b) * (1 - ramp(t, b, c))
const rot = (f, role, x, y, z) => {
  f.rotations[role].multiply(turn(x, y, z))
}
function arm(f, side, s, weight, pitch, roll, bend, yaw = 0, clavicle = 0, wrist = 0) {
  const r = f.rotations
  r[side + 'Shoulder'].slerp(turn(0, s * clavicle), weight)
  r[side + 'UpperArm'].slerp(turn(pitch, s * yaw, s * roll), weight)
  r[side + 'Forearm'].slerp(elbow(s, bend), weight)
  r[side + 'Hand'].slerp(turn(wrist, 0, -s * 0.08), weight)
}
export function hold(f, w = 1) {
  for (const [side, s] of sides) arm(f, side, s, w, -0.8, -0.413, 0.68, 0, -0.08)
}
export function createActions(rig) {
  const { root, joints } = rig
  root.updateMatrixWorld(true)
  const bind = bindFeet(rig)
  const mixer = new AnimationMixer(root)
  function reader(clip) {
    mixer.stopAllAction()
    const action = mixer.clipAction(clip).reset().play()
    return (t) => {
      action.time = t
      mixer.update(0)
      root.updateMatrixWorld(true)
      return capture(rig)
    }
  }
  const run = reader(createRun(rig))
  const clips = []
  const add = (name, duration, n, author) => clips.push(keyClip(rig, name, duration, n, author))
  const solve = (f) => legPose(f, rig, bind)
  // Preserve a 38 cm plant. Compress only the stance region at the exact
  // distance ratio and redistribute the remaining half-stride through flight.
  add('Sprint', sprint.duration, 192, (_, u) => {
    const half = u >= 0.5 && u < 1 ? 0.5 : 0
    const p = u % 0.5
    const ratio = (sprint.speed * sprint.duration) / runTiming.travel
    const w = (p - runTiming.stance / ratio) / (0.5 - runTiming.stance / ratio)
    const phase = half + p * ratio - (ratio - 1) * 0.5 * ease(w)
    const f = run(phase * runTiming.duration)
    const pump = Math.sin(tau * (phase - 0.1))
    f.pos.y -= 0.014 + 0.007 * Math.cos(2 * tau * (phase - 0.1))
    rot(f, 'spine', 0.085, 0, 0)
    rot(f, 'neck', -0.065, 0, 0)
    for (const [side, s] of sides) {
      rot(f, side + 'UpperArm', -0.15 * s * pump - 0.035, 0, s * 0.055)
      f.rotations[side + 'Forearm'].multiply(elbow(s, 0.13))
    }
    return solve(f)
  })
  mixer.stopAllAction()
  const idle = reader(createIdle(rig))
  const neutral = () => idle(0)
  const ground = (name, seconds, n, author) =>
    add(name, seconds, n, (time, t) => {
      const f = neutral()
      author(f, t, time)
      return solve(f)
    })
  const airborne = (f, u) => {
    const beat = Math.sin(tau * u)
    f.pos.y -= 0.011
    rot(f, 'spine', 0.065, 0.035 * beat, 0)
    rot(f, 'head', 0.065 + 0.035 * beat, 0, 0)
    for (const [i, [side, s]] of sides.entries()) {
      arm(f, side, s, 1, -0.4 + s * 0.16 * beat, 0.49, 0.59 + s * 0.06 * beat)
      f.feet[i].p.y += 0.074 + s * 0.018 * beat
      f.feet[i].p.z += s * 0.081
      f.feet[i].q.copy(turn(0.17 - s * 0.055))
    }
  }
  ground('Jump', 0.46, 70, (f, t) => {
    const tuck = pulse(t, 0, 0.64, 1)
    const air = ramp(t, 0.64, 1)
    const down = pulse(t, 0, 0.54, 1)
    f.pos.y -= 0.042 * down
    rot(f, 'spine', 0.09 * down, 0, 0)
    for (const [i, [side, s]] of sides.entries()) {
      arm(f, side, s, tuck, s > 0 ? 0.42 : -1.14, 0.14, 0.92)
      f.feet[i].p.y += tuck * (s > 0 ? 0.11 : 0.084)
      f.feet[i].p.z += s * 0.118 * tuck
      f.feet[i].q.copy(turn((s > 0 ? -0.085 : 0.32) * tuck))
    }
    const end = neutral()
    airborne(end, 0)
    between(f, end, air)
  })
  ground('AirborneFall', 0.65, 76, (f, t) => airborne(f, t))
  ground('Landing', 0.42, 80, (f, t) => {
    const air = neutral()
    airborne(air, 0)
    const catchWeight = pulse(t, 0.24, 0.52, 1)
    f.pos.y -= 0.088 * catchWeight
    rot(f, 'spine', 0.21 * catchWeight)
    rot(f, 'head', -0.09 * catchWeight)
    for (const [side, s] of sides) arm(f, side, s, catchWeight, 0.22, 0.16, 0.58)
    between(f, air, 1 - ramp(t, 0, 0.3))
  })
  for (const [hand, d] of sides) {
    const suffix = hand === 'left' ? 'Left' : 'Right'
    ground('Punch' + suffix, 0.44, 72, (f, t) => {
      const wind = pulse(t, 0, 0.22, 0.48)
      const hit = pulse(t, 0.21, 0.49, 0.94)
      const cover = pulse(t, 0, 0.36, 1)
      f.pos.x += d * (0.032 * hit - 0.02 * wind)
      f.pos.y -= 0.025 * wind + 0.015 * hit
      rot(f, 'pelvis', 0, d * (0.06 * wind - 0.075 * hit), 0)
      rot(f, 'spine', 0.108 * hit, d * (0.105 * wind - 0.15 * hit), 0.035 * d * hit)
      rot(f, 'chest', 0, d * (0.11 * wind - 0.15 * hit), 0)
      rot(f, 'head', -0.07 * hit, -d * (0.185 * wind - 0.275 * hit), 0)
      for (const [side, s] of sides) {
        if (side === hand) {
          arm(f, side, s, wind, 0.04, 0.03, 1.4, 0, 0.06)
          arm(f, side, s, hit, -1.46, -0.41, 0.145, 0.085, -0.11)
        } else arm(f, side, s, cover, -0.41, -0.04, 1.48, 0, -0.04)
      }
    })
    ground('Grab' + suffix, 0.42, 64, (f, t) => {
      const reach = ramp(t, 0.08, 1)
      f.pos.y -= 0.04 * reach
      f.pos.x += d * 0.026 * reach
      rot(f, 'spine', 0.117 * reach, -d * 0.085 * reach, 0)
      rot(f, 'chest', 0, -d * 0.055 * reach, 0)
      rot(f, 'head', -0.07 * reach, d * 0.1 * reach, 0)
      arm(f, hand, d, reach, -1.26, -0.475, 0.24, 0.035, -0.15)
      for (const [side, s] of sides) if (side !== hand) arm(f, side, s, reach, 0.32, 0.045, 0.56)
    })
  }
  function carry(f, t = 0) {
    hold(f)
    const bob = 1 - Math.cos(tau * t)
    f.pos.y -= 0.038 + 0.006 * bob
    f.pos.x += 0.016 * Math.sin(tau * t)
    rot(f, 'spine', -0.087 + 0.014 * bob)
    rot(f, 'head', 0.09 + 0.012 * bob)
  }
  function loaded(f) {
    carry(f)
    f.pos.y -= 0.049
    rot(f, 'spine', -0.12, -0.095, 0)
    rot(f, 'chest', -0.1, -0.085, 0)
    rot(f, 'head', 0.13, 0.16, 0)
  }
  ground('GrabTwo', 0.48, 72, (f, t) => {
    const reach = pulse(t, 0, 0.56, 1)
    f.pos.y -= 0.067 * reach
    rot(f, 'spine', 0.18 * reach)
    for (const [side, s] of sides) arm(f, side, s, reach, -1.15, -0.375, 0.36, 0, -0.1)
    const end = neutral()
    carry(end)
    between(f, end, ramp(t, 0.45, 1))
  })
  ground('Carry', 1.44, 100, carry)
  ground('ThrowCharge', 1.5, 110, (f, t) => {
    carry(f)
    const end = neutral()
    loaded(end)
    between(f, end, ramp(t, 0, 1))
    rot(f, 'spine', -0.034 * pulse(t, 0.25, 0.73, 1))
  })
  ground('ThrowRelease', 0.56, 96, (f, t) => {
    const start = neutral()
    loaded(start)
    const launch = pulse(t, 0, 0.32, 0.92)
    const follow = pulse(t, 0.25, 0.52, 1)
    f.pos.y -= 0.046 * follow
    rot(f, 'spine', 0.085 * launch + 0.245 * follow)
    rot(f, 'head', -0.14 * launch)
    for (const [side, s] of sides) arm(f, side, s, launch, -1.63, -0.36, 0.29, 0, -0.12)
    between(f, start, 1 - ramp(t, 0, 0.32))
  })

  ground('Stumble', 0.74, 116, (f, t) => {
    const jolt = pulse(t, 0, 0.205, 0.57)
    const rebound = pulse(t, 0.26, 0.55, 1)
    f.pos.y -= 0.076 * jolt + 0.037 * rebound
    f.pos.x += 0.05 * jolt - 0.041 * rebound
    rot(f, 'spine', -0.24 * jolt + 0.16 * rebound, -0.16 * jolt, -0.155 * jolt + 0.12 * rebound)
    rot(f, 'head', 0.16 * jolt - 0.105 * rebound, 0, -0.075 * rebound)
    for (const [side, s] of sides) {
      arm(f, side, s, jolt, 0.21 * s - 0.59, 0.56, 0.54)
      arm(f, side, s, rebound, -0.6 * s, 0.13, 0.82)
    }
  })
  ground('LedgeHang', 1.32, 112, (f, t) => {
    const sway = Math.sin(t * tau)
    // Preserve fixed hand targets relative to the ledge. Only legs and head shift.
    for (const [i, [side, s]] of sides.entries()) {
      arm(f, side, s, 1, -2.0, -0.19, 0.42, 0, -0.13)
      f.feet[i].p.y += 0.067 + 0.027 * s * sway
      f.feet[i].p.z += 0.074 * s * sway
      f.feet[i].q.copy(turn(0.16))
    }
    rot(f, 'head', -0.22 + 0.032 * sway)
  })
  ground('Victory', 2.2, 200, (f, t) => {
    const lift = pulse(t, 0, 0.2, 0.97)
    const pump = pulse(t, 0.19, 0.31, 0.45) + pulse(t, 0.49, 0.61, 0.79)
    const settle = pulse(t, 0.67, 0.82, 1)
    f.pos.y -= 0.055 * pump + 0.04 * settle
    f.pos.x += 0.032 * lift * Math.sin(tau * t)
    rot(f, 'spine', -0.084 * lift, 0.1 * pump, -0.078 * lift * Math.cos(tau * t))
    rot(f, 'head', -0.12 * lift + 0.07 * pump, 0.1 * lift, 0)
    for (const [side, s] of sides)
      arm(f, side, s, lift, -2.06 + 0.46 * pump, 0.16, 0.59 + 0.31 * pump, 0, -0.045)
  })
  // Face-up and face-down keys use the silhouette of the posed character
  // to place the body on the floor while rolling up. No physics is baked.
  const recoveries = []
  for (const [name, d] of [
    ['GetUpFaceUp', -1],
    ['GetUpFaceDown', 1],
  ]) {
    const recovery = keyClip(rig, name, 0.8, 240, (time, t) => {
      const f = neutral()
      const flat = 1 - ramp(t, 0.09, 0.76)
      const sit = pulse(t, 0, 0.42, 0.87)
      const brace = pulse(t, 0.12, 0.64, 1)
      const roll = 0.18 * pulse(t, 0, 0.24, 0.71)
      f.pos.y -= 0.1 * brace
      rot(f, 'pelvis', d * (Math.PI / 2 - 0.11) * flat, 0, roll)
      rot(f, 'spine', -d * 0.22 * sit + 0.16 * brace, 0, roll * 0.32)
      rot(f, 'chest', -d * 0.16 * sit, 0, 0)
      rot(f, 'head', -d * 0.12 * sit)
      for (const [side, s] of sides) {
        arm(f, side, s, flat, d === 1 ? 0.1 : -0.16, 0.23, 0.32)
        arm(f, side, s, sit, d === 1 ? -0.84 : 0.24, 0.16, 0.7)
        arm(f, side, s, brace, -0.72, 0.07, 0.82)
        rot(f, side + 'Thigh', -0.57 * sit - 0.21 * brace - 0.15 * d * flat)
        rot(f, side + 'Shin', 0.68 * sit + 0.42 * brace)
        rot(f, side + 'Foot', -0.11 * sit - 0.21 * brace)
      }
      return f
    })
    recoveries.push(recovery)
  }
  mixer.stopAllAction()
  const v = new Vector3()
  for (const clip of recoveries) {
    const track = clip.tracks[0]
    const heights = []
    const action = mixer.clipAction(clip).reset().play()
    for (const time of track.times) {
      action.time = Math.min(time, clip.duration - 1e-7)
      mixer.update(0)
      root.updateMatrixWorld(true)
      let lowest = Infinity
      for (let i = 0; i < rig.body.geometry.attributes.position.count; i++)
        lowest = Math.min(lowest, rig.body.getVertexPosition(i, v).y)
      heights.push(joints.pelvis.position.y - lowest)
    }
    mixer.stopAllAction()
    heights.forEach((h, i) => {
      track.values[i * 3 + 1] = h
    })
    // A change of the lowest contact (glove, hip, shoe) can fall between
    // adjacent keys. Refine that interval only, leaving the pose rotations alone.
    for (let pass = 0; pass < 3; pass++) {
      const times = [],
        values = []
      const probe = mixer.clipAction(clip).reset().play()
      for (let i = 0; i < track.times.length; i++) {
        times.push(track.times[i])
        values.push(...track.values.subarray(i * 3, i * 3 + 3))
        if (i === track.times.length - 1) break
        const mid = (track.times[i] + track.times[i + 1]) / 2
        probe.time = mid
        mixer.update(0)
        root.updateMatrixWorld(true)
        let low = Infinity
        for (let n = 0; n < rig.body.geometry.attributes.position.count; n++)
          low = Math.min(low, rig.body.getVertexPosition(n, v).y)
        if (Math.abs(low) > 0.00022) {
          times.push(mid)
          const pos = joints.pelvis.position
          values.push(pos.x, pos.y - low, pos.z)
        }
      }
      mixer.stopAllAction()
      mixer.uncacheClip(clip)
      if (times.length === track.times.length) break
      track.times = Float32Array.from(times)
      track.values = Float32Array.from(values)
    }
    clips.push(clip)
  }
  root.updateMatrixWorld(true)
  return clips
}
