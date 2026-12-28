// Validator only. One chronological stream of fresh Idle / Run samples.
// The pose is copied onto a separate, unscaled review skeleton. Inputs use
// world metres, a flat floor and an optional inward-facing vertical plane.
import { Vector3, Quaternion } from 'three'
import { bindFeet, capture, ease, legPose } from './author-transitions.mjs'
import { turn, elbow } from '../../assets-source/characters/base_humanoid/animations/keys.mjs'
import { runTiming } from '../../assets-source/characters/base_humanoid/animations/run.mjs'

const up = new Vector3(0, 1, 0)
const yaw = (angle) => new Quaternion().setFromAxisAngle(up, angle)
const clamp = (x, m) => Math.max(-m, Math.min(m, x))

// A visual guard for a head-on approach. Never changes hand bind offsets.
function guard(r, weight) {
  if (!weight) return
  for (const part of ['spine', 'chest', 'neck', 'head'])
    r[part].slerp(turn(part === 'spine' ? -0.14 : part === 'neck' ? 0.07 : 0), weight)
  for (const [side, s] of [
    ['left', 1],
    ['right', -1],
  ]) {
    r[side + 'Shoulder'].slerp(turn(), weight)
    r[side + 'UpperArm'].slerp(turn(0.34, 0, -s * 0.09), weight)
    r[side + 'Forearm'].slerp(elbow(s, 0.38), weight)
    r[side + 'Hand'].slerp(turn(), weight)
  }
}

export function contactStudy(restRig) {
  const feet = bindFeet(restRig)
  let previous,
    previousTime,
    previousHeading,
    lead = 0
  const locks = [{}, {}]
  // Compute the low point from the actual flat sole in ankle coordinates.
  for (const [i, b] of feet.entries())
    b.sole = restRig.soles[i].map((id) => restRig.vertex(id, new Vector3()).sub(b.ankle))
  return function correct(source, { cycles, mix, time, wall = null, ground = 0 }) {
    const frame = capture(source)
    const origin = source.scene.position,
      heading = source.scene.quaternion
    const inverse = heading.clone().invert()
    const travel = previous ? origin.clone().sub(previous).applyQuaternion(inverse) : new Vector3()
    previous = origin.clone()
    const dt = previousTime === undefined ? 0 : time - previousTime
    previousTime = time
    if (dt > 1e-7) {
      const rate = heading.angleTo(previousHeading) / dt
      // Tiny lateral noise at a stop has no meaningful travel direction.
      const speed = Math.hypot(travel.x, travel.z) / dt
      const desired =
        clamp(Math.atan2(travel.x, travel.z), 0.9) * ease(speed / 1.05) * (1 - ease((rate - 10) / 14))
      lead += (desired - lead) * (1 - Math.exp(-dt / 0.03))
    }
    previousHeading = heading.clone()
    const distance = wall?.distanceToPoint(origin) ?? Infinity
    const near = ease((1.25 - distance) / 0.62)
    guard(frame.rotations, near)
    for (const [i, b] of feet.entries()) {
      const foot = frame.feet[i],
        lock = locks[i]
      const cycle = cycles - i / 2 + 1e-9,
        n = Math.floor(cycle),
        u = cycle - n
      // Turn the swinging shoe toward actual travel before planting it.
      const steer = u < 0.5 ? 1 - ease((u - runTiming.stance) / 0.21) : ease((u - 0.76) / 0.22)
      const align = yaw(lead * steer * mix)
      foot.p.sub(origin).applyQuaternion(align).add(origin)
      foot.q.premultiply(align)
      if (wall && distance < 0.8) {
        // Reserve room for the projecting toe as the swing comes forward.
        const missing = 0.293 - wall.distanceToPoint(foot.p)
        if (missing > 0) foot.p.addScaledVector(wall.normal, missing)
      }
      const active = mix >= 1 - 1e-8 && u <= runTiming.stance + 2e-9
      if (active) {
        lock.fresh = lock.n !== n
        if (lock.n !== n) {
          lock.n = n
          lock.p = foot.p.clone()
          lock.p.y = ground + b.ankle.y
          lock.q = heading.clone().premultiply(align)
        }
        lock.delta = lock.p.clone().sub(foot.p)
        lock.rotation = lock.q.clone().multiply(foot.q.clone().invert())
        foot.p.copy(lock.p)
        foot.q.copy(lock.q)
      } else if (lock.n === n && u > runTiming.stance) {
        // Decay the last residual during flight, never freeze a swinging foot.
        const w = (1 - ease((u - runTiming.stance) / 0.21)) * mix
        foot.p.addScaledVector(lock.delta, w)
        foot.q.premultiply(new Quaternion().slerp(lock.rotation, w))
      } else lock.n = undefined
      if (!active) {
        let low = Infinity
        for (const v of b.sole) low = Math.min(low, v.clone().applyQuaternion(foot.q).y + foot.p.y)
        foot.p.y += Math.max(0, ground - low)
      }
      foot.p.sub(origin).applyQuaternion(inverse)
      foot.q.premultiply(inverse)
      if (!active || (active && lock.fresh)) {
        // If steering a raised shoe away from the body would stretch a leg,
        // shorten the swing arc rather than sinking the pelvis.
        const hip = source.joints[b.side + 'Thigh'].position
          .clone()
          .applyQuaternion(frame.rotations.pelvis)
          .add(frame.pos)
        const reach = b.upper.length() + b.lower.length() - 0.003
        const allowed = Math.sqrt(Math.max(0, reach ** 2 - (hip.y - foot.p.y) ** 2))
        const r = Math.hypot(foot.p.x - hip.x, foot.p.z - hip.z)
        if (r > allowed) {
          foot.p.x = hip.x + ((foot.p.x - hip.x) * allowed) / r
          foot.p.z = hip.z + ((foot.p.z - hip.z) * allowed) / r
          if (active) {
            const old = lock.p.clone()
            lock.p.copy(foot.p).applyQuaternion(heading).add(origin)
            lock.delta.add(lock.p).sub(old)
          }
        }
      }
    }
    legPose(frame, source, feet)
    return frame
  }
}

export function showStudy(rig, source, frame) {
  rig.scene.position.copy(source.scene.position)
  rig.scene.quaternion.copy(source.scene.quaternion)
  rig.joints.pelvis.position.copy(frame.pos)
  for (const [name, q] of Object.entries(frame.rotations)) rig.joints[name].quaternion.copy(q)
  rig.scene.updateMatrixWorld(true)
}
