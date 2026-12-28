// Four offline studies on frozen Phase 7 traces. These targets depend on
// future poses and cannot be used as a live movement or foot-lock system.
import { Vector3 } from 'three'
import { sample } from './replay.mjs'
import { bindFeet, capture, ease, keyClip, legPose } from './author-transitions.mjs'
import { turn, elbow } from '../../assets-source/characters/base_humanoid/animations/keys.mjs'

const yaw = (angle) => turn(0, angle)
const worldFoot = (rig, i) => capture(rig).feet[i].p
function goalFor(rig, path, c) {
  const i = c.side === 'left' ? 0 : 1
  const at = (t) => {
    const s = sample(rig, path, t, 'distance')
    return { p: worldFoot(rig, i), angle: s.heading }
  }
  const a = at(c.start),
    b = at(c.stop)
  const p = a.p.lerp(b.p, 0.5)
  if (path.id === 'reverse' && c.start > 2 && c.start < 2.1) p.z += 0.045
  return { ...c, i, p, q: yaw((a.angle + b.angle) / 2) }
}
function closeGuard(r, amount) {
  if (!amount) return
  for (const name of ['spine', 'chest', 'neck', 'head']) {
    r[name].slerp(turn(name === 'spine' ? -0.14 : name === 'neck' ? 0.07 : 0), amount)
  }
  for (const [side, s] of [
    ['left', 1],
    ['right', -1],
  ]) {
    r[side + 'Shoulder'].slerp(turn(), amount)
    r[side + 'UpperArm'].slerp(turn(0.34, 0, -s * 0.09), amount)
    r[side + 'Forearm'].slerp(elbow(s, 0.38), amount)
    r[side + 'Hand'].slerp(turn(), amount)
  }
}

export function authorRoute(rig, path) {
  const bind = bindFeet(rig)
  const length = path.dt * (path.rows.length - 1)
  const goals = path.tests.distance.contacts.map((c) => goalFor(rig, path, c))
  // Add a short gathering step while braking before the half turn.
  const pivot =
    path.id === 'reverse'
      ? { i: 0, start: 1.84, stop: 1.91, p: new Vector3(-0.15, bind[0].ankle.y, -7.22), q: yaw(Math.PI) }
      : null
  const origin = path.rows[0],
    finish = path.rows.at(-1)
  const rest = (i, row) => ({
    p: bind[i].ankle
      .clone()
      .applyQuaternion(yaw(row[3]))
      .add(new Vector3(row[0], 0, row[2])),
    q: yaw(row[3]),
  })
  // Map from ankle world positions back into the unmodified mount.
  return keyClip(rig, 'Study_' + path.id, length, Math.round(length * 480), (t) => {
    const s = sample(rig, path, t, 'distance')
    const f = capture(rig)
    const inverse = yaw(-s.heading)
    const wall = path.id === 'wall' ? ease((1.25 - (s.z - path.wallZ)) / 0.62) : 0
    // Carry the gloves outside the hips during the Idle/Run mixtures.
    const open = 0.13 * 4 * s.mix * (1 - s.mix)
    for (const [side, sign] of [
      ['left', 1],
      ['right', -1],
    ]) {
      f.rotations[side + 'UpperArm'].premultiply(turn(0, 0, sign * open))
    }
    closeGuard(f.rotations, wall)
    // Anticipate the long stride out of the reversal with a deeper crouch.
    if (pivot) f.pos.y -= 0.021 * ease((t - 1.76) / 0.072) * (1 - ease((t - 2.14) / 0.09))
    for (const [i, b] of bind.entries()) {
      const foot = f.feet[i]
      const aim = (target, w) => {
        if (w <= 0) return
        foot.p.lerp(target.p, w)
        foot.q.slerp(target.q, w)
      }
      // End corrections at the ankle, with smooth release during flight.
      for (const c of goals) {
        if (c.i !== i) continue
        const offset = t < c.start ? c.start - t : Math.max(0, t - c.stop)
        const span = 0.072
        if (offset > span) continue
        const weight = 1 - ease(offset / span)
        const dt = t < c.start ? t - c.start : Math.max(0, t - c.stop)
        const pos = c.p.clone()
        pos.y = b.ankle.y + (Math.abs(dt) > 0 ? Math.max(0, foot.p.y - b.ankle.y) * ease(offset / 0.01) : 0)
        aim({ p: pos, q: c.q }, weight)
        // Start folding the leg just outside the contact window.
        if (offset > 0) foot.p.y += 0.018 * ease(offset / 0.026) * (1 - ease((offset - 0.026) / 0.046))
      }
      if (pivot && pivot.i === i) {
        const u = Math.max(0, pivot.start - t, t - pivot.stop) / 0.079
        if (u < 1) {
          aim(pivot, 1 - ease(u))
          foot.p.y += 0.04 * Math.sin(Math.PI * u) ** 2
        }
      }
      // Start with a left push-off, finish with a short closing step.
      const elapsed = t - path.start
      if (elapsed < 0.24) {
        const lift = i === 0 ? 0.117 : 0
        const u = Math.max(0, (elapsed - lift) / 0.12)
        aim(rest(i, origin), 1 - ease(u))
        if (u < 1) foot.p.y += 0.065 * Math.sin(Math.PI * u) ** 2
      }
      const end = t - path.stop
      if (end >= -0.07) {
        const leading = goals.at(-1).i === i ? 0 : 1
        const u = Math.min(1, Math.max(0, (end + (leading ? 0.045 : 0)) / 0.16))
        aim(rest(i, finish), ease(u))
        foot.p.y += 0.05 * Math.sin(Math.PI * u) ** 2
      }
      if (wall > 0) {
        // Pull the swinging toe back before closing into the idle stance.
        const d = foot.p.z - path.wallZ
        const excess = 0.297 - d
        if (excess > 0) foot.p.z += excess
      }
      if (pivot && i === 0) {
        const fold = ease((t - 1.95) / 0.04) * (1 - ease((t - 2.04) / 0.04))
        foot.p.y -= 0.014 * fold
        foot.q.multiply(turn(0.095 * fold))
      }
      foot.p.sub(rig.scene.position).applyQuaternion(inverse)
      foot.q.premultiply(inverse)
      // In flight, bend the knee to keep the heel clear of full extension.
      const hip = rig.joints[b.side + 'Thigh'].position.clone().applyQuaternion(f.rotations.pelvis).add(f.pos)
      const reach = b.upper.length() + b.lower.length() - 0.012
      const r = Math.hypot(hip.x - foot.p.x, hip.z - foot.p.z)
      const lift = ease((foot.p.y - b.ankle.y + s.y) / 0.032)
      if (r > reach * 0.83) {
        const k = 1 - lift * (1 - (reach * 0.83) / r)
        foot.p.x = hip.x + (foot.p.x - hip.x) * k
        foot.p.z = hip.z + (foot.p.z - hip.z) * k
      }
      const h = Math.hypot(hip.x - foot.p.x, hip.z - foot.p.z)
      const raise = hip.y - Math.sqrt(Math.max(0, reach * reach - h * h)) - foot.p.y
      if (raise > 0) foot.p.y += lift * raise
    }
    legPose(f, rig, bind)
    return f
  })
}
