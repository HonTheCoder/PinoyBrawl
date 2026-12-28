// PINOY BRAWL · render-only Idle/Run contacts, approved 1.8 m rig.
// Use one instance per visual clone. Never bind to a physics or targeting rig.
import { Euler, Quaternion, Vector3 } from 'three'
import type { Bone, Object3D, Plane, SkinnedMesh } from 'three'

export interface ContactFrame {
  /** Monotonic render time in seconds. */
  timeSeconds: number
  /** Unwrapped cycles used by the mixer, e.g. accumulated travel / 1.90. */
  runCycles: number
  /** Effective Run weight in an Idle/Run blend. */
  runWeight: number
  /** Height of a flat floor in world metres. */
  groundY: number
  /** Optional nearest front wall. Unit normal points into free space. */
  wall?: Plane | null
}
export type ContactStatus = 'applied' | 'bypassed' | 'invalid-input' | 'unsupported-transform' | 'unreachable'
export interface VisualContacts {
  /** Restore last frame, evaluate the unmodified pose once, then adjust only the display. Pass null to bypass. */
  update(frame: ContactFrame | null, evaluatePose: () => void): ContactStatus
  /** Undo the last visual adjustment and discard all contact history. */
  reset(): void
}
const up = new Vector3(0, 1, 0)
const ease = (v: number) => {
  const u = Math.min(1, Math.max(0, v))
  return u * u * u * (10 + u * (-15 + 6 * u))
}
const stance = 0.2
const release = 0.21
const turn = (x = 0, z = 0) => new Quaternion().setFromEuler(new Euler(x, 0, z, 'YXZ'))

// Resolve the skeleton once. The approved options all share the same sole.
function prepare(actor: Object3D) {
  const named = new Map<string, Object3D>()
  const shoes: Vector3[][] = [[], []]
  actor.traverse((node) => {
    if (node.name.startsWith('draft_') || node.name === 'LeftHandAnchor' || node.name === 'RightHandAnchor') {
      if (named.has(node.name)) throw new Error('Duplicate joint or socket: ' + node.name)
      named.set(node.name, node)
    }
    const mesh = node as SkinnedMesh
    if (!mesh.isSkinnedMesh || shoes[0].length) return
    const a = mesh.geometry.attributes
    if (!a.position || !a.skinIndex || !a.skinWeight) return
    const points: Vector3[][] = [[], []]
    for (let i = 0; i < a.position.count; i++) {
      if (Math.abs(a.position.getY(i)) > 1e-6 || a.skinWeight.getX(i) !== 1) continue
      const bone = mesh.skeleton.bones[a.skinIndex.getX(i)]?.name
      const side = bone === 'draft_leftFoot' ? 0 : bone === 'draft_rightFoot' ? 1 : -1
      if (side >= 0) points[side].push(new Vector3().fromBufferAttribute(a.position, i))
    }
    if (points.every((p) => p.length === 21)) {
      shoes[0] = points[0]
      shoes[1] = points[1]
    }
  })
  const bone = (role: string, parent: string) => {
    const node = named.get('draft_' + role) as Bone | undefined
    if (!node?.isBone || node.parent?.name !== parent)
      throw new Error('Expected approved joint draft_' + role + ' under ' + parent)
    return node
  }
  const root = bone('root', 'DraftFacing'),
    pelvis = bone('pelvis', root.name)
  const guards: { node: Bone; target: Quaternion }[] = []
  let parent = pelvis
  for (const part of ['spine', 'chest', 'neck', 'head']) {
    parent = bone(part, parent.name)
    guards.push({ node: parent, target: turn(part === 'spine' ? -0.14 : part === 'neck' ? 0.07 : 0) })
  }
  const legs = ['left', 'right'].map((side, i) => {
    const sign = i === 0 ? 1 : -1
    const shoulder = bone(side + 'Shoulder', 'draft_chest')
    const arm = bone(side + 'UpperArm', shoulder.name),
      fore = bone(side + 'Forearm', arm.name)
    const hand = bone(side + 'Hand', fore.name)
    const socket = i === 0 ? 'LeftHandAnchor' : 'RightHandAnchor'
    if (named.get(socket)?.parent !== hand) throw new Error('Missing or misplaced ' + socket)
    guards.push(
      { node: shoulder, target: turn() },
      { node: arm, target: turn(0.34, -sign * 0.09) },
      {
        node: fore,
        target: new Quaternion().setFromAxisAngle(new Vector3(-0.87, -sign * 0.49, 0).normalize(), 0.38),
      },
      { node: hand, target: turn() },
    )
    const thigh = bone(side + 'Thigh', pelvis.name),
      shin = bone(side + 'Shin', thigh.name),
      foot = bone(side + 'Foot', shin.name)
    const ankle = pelvis.position.clone().add(thigh.position).add(shin.position).add(foot.position)
    if (
      shoes[i].length !== 21 ||
      ankle.distanceTo(new Vector3(sign * 0.1514657974, 0.146579804, -0.008794788)) > 1e-5
    )
      throw new Error('Initialize on the approved, fully dressed bind pose before mixer playback')
    return {
      thigh,
      shin,
      foot,
      sole: shoes[i].map((p) => p.sub(ankle)),
      height: ankle.y,
      upper: shin.position.clone().normalize(),
      lower: foot.position.clone().normalize(),
      a: shin.position.length(),
      b: foot.position.length(),
      hip: new Vector3(),
      p: new Vector3(),
      q: new Quaternion(),
      cycle: NaN,
      mark: new Vector3(),
      orientation: new Quaternion(),
      delta: new Vector3(),
      twist: new Quaternion(),
      thighQ: new Quaternion(),
      shinQ: new Quaternion(),
      footQ: new Quaternion(),
    }
  })
  for (const node of named.values()) {
    if (
      (node as Bone).isBone &&
      (node.quaternion.angleTo(new Quaternion()) > 1e-6 || node.scale.distanceTo(new Vector3(1, 1, 1)) > 1e-6)
    )
      throw new Error('Expected approved bind pose at ' + node.name)
  }
  return { root, pelvis, guards, legs }
}

export function createVisualContacts(actor: Object3D): VisualContacts {
  const { root, pelvis, guards, legs } = prepare(actor)
  const edits = [...guards.map((g) => g.node), ...legs.flatMap((l) => [l.thigh, l.shin, l.foot])]
  const saved = edits.map(() => new Quaternion())
  const origin = new Vector3(),
    previous = new Vector3(),
    heading = new Quaternion(),
    lastHeading = new Quaternion()
  const inverse = new Quaternion(),
    align = new Quaternion(),
    tmpQ = new Quaternion()
  const vector = new Vector3(),
    scale = new Vector3(),
    axis = new Vector3(),
    bend = new Vector3(),
    upper = new Vector3()
  let changed = false,
    lastTime = NaN,
    lastCycles = 0,
    lastGround = 0,
    lead = 0
  function forget() {
    lastTime = NaN
    lead = 0
    for (const leg of legs) leg.cycle = NaN
  }
  function restore() {
    if (!changed) return
    for (let i = 0; i < edits.length; i++) edits[i].quaternion.copy(saved[i])
    changed = false
    root.updateWorldMatrix(true, true)
  }
  function reset() {
    restore()
    forget()
  }
  function skip(status: ContactStatus) {
    forget()
    return status
  }

  function update(frame: ContactFrame | null, evaluatePose: () => void): ContactStatus {
    restore()
    evaluatePose()
    if (!frame) return skip('bypassed')
    const { timeSeconds: time, runCycles: cycles, runWeight: mix, groundY: ground, wall } = frame
    if (
      !Number.isFinite(time) ||
      !Number.isFinite(cycles) ||
      !Number.isFinite(mix) ||
      !Number.isFinite(ground) ||
      mix < 0 ||
      mix > 1 ||
      (wall &&
        (!Number.isFinite(wall.constant) ||
          !Number.isFinite(wall.normal.lengthSq()) ||
          Math.abs(wall.normal.lengthSq() - 1) > 1e-5 ||
          Math.abs(wall.normal.y) > 1e-5))
    )
      return skip('invalid-input')

    root.updateWorldMatrix(true, true)
    root.matrixWorld.decompose(origin, heading, scale)
    if (
      !Number.isFinite(origin.lengthSq() + heading.lengthSq() + scale.lengthSq()) ||
      Math.max(Math.abs(scale.x - 1), Math.abs(scale.y - 1), Math.abs(scale.z - 1)) > 1e-5 ||
      Math.abs(heading.x) + Math.abs(heading.z) > 1e-5
    )
      return skip('unsupported-transform')
    if (Math.abs(origin.y - ground) > 0.08) return skip('unreachable')
    inverse.copy(heading).invert()
    const dt = time - lastTime
    const travel = vector.subVectors(origin, previous).applyQuaternion(inverse)
    // Restart at this pose after a discontinuity. Never pull a teleported actor backwards.
    if (
      !Number.isFinite(dt) ||
      dt < 0 ||
      dt > 0.125 ||
      heading.angleTo(lastHeading) > 1.8 ||
      cycles < lastCycles - 1e-6 ||
      cycles - lastCycles > 0.4 ||
      travel.lengthSq() > 0.36 ||
      Math.abs(ground - lastGround) > 0.015
    )
      forget()
    if (Number.isFinite(lastTime) && dt > 1e-7) {
      const rate = heading.angleTo(lastHeading) / dt
      const speed = Math.hypot(travel.x, travel.z) / dt
      const desired =
        Math.max(-0.9, Math.min(0.9, Math.atan2(travel.x, travel.z))) *
        ease(speed / 1.05) *
        (1 - ease((rate - 10) / 14))
      lead += (desired - lead) * (1 - Math.exp(-dt / 0.03))
    }
    previous.copy(origin)
    lastHeading.copy(heading)
    lastTime = time
    lastCycles = cycles
    lastGround = ground
    // Ignore side and rear walls. The guard is only calibrated for front approaches.
    const facing = wall ? -vector.set(0, 0, 1).applyQuaternion(heading).dot(wall.normal) : 0
    const distance = wall ? wall.distanceToPoint(origin) : Infinity
    const alignment = ease((facing - 0.94) / 0.04)
    const near = distance >= 0 ? ease((1.25 - distance) / 0.62) * alignment : 0

    for (let i = 0; i < legs.length; i++) {
      const l = legs[i]
      const { p, q, hip, a, b } = l
      l.foot.matrixWorld.decompose(p, q, scale)
      const cycle = cycles - i / 2 + 1e-9,
        n = Math.floor(cycle),
        u = cycle - n
      const steer = u < 0.5 ? 1 - ease((u - stance) / release) : ease((u - 0.76) / 0.22)
      align.setFromAxisAngle(up, lead * steer * mix)
      p.sub(origin).applyQuaternion(align).add(origin)
      q.premultiply(align)
      if (wall && near > 0 && distance < 0.8) {
        const missing = 0.293 - wall.distanceToPoint(p)
        if (missing > 0) p.addScaledVector(wall.normal, missing * alignment)
      }
      const active = mix >= 1 - 1e-8 && u <= stance + 2e-9
      const fresh = l.cycle !== n
      if (active) {
        if (fresh) {
          l.cycle = n
          l.mark.copy(p).y = ground + l.height
          l.orientation.copy(heading).premultiply(align)
        }
        l.delta.subVectors(l.mark, p)
        l.twist.copy(l.orientation).multiply(tmpQ.copy(q).invert())
        p.copy(l.mark)
        q.copy(l.orientation)
      } else {
        if (!fresh && u > stance) {
          const w = (1 - ease((u - stance) / release)) * mix
          p.addScaledVector(l.delta, w)
          q.premultiply(tmpQ.identity().slerp(l.twist, w))
        } else l.cycle = NaN
        let low = Infinity
        for (const point of l.sole) low = Math.min(low, vector.copy(point).applyQuaternion(q).y + p.y)
        p.y += Math.max(0, ground - low)
      }
      p.sub(origin).applyQuaternion(inverse)
      q.premultiply(inverse)
      hip.copy(l.thigh.position).applyQuaternion(pelvis.quaternion).add(pelvis.position)
      if (!active || fresh) {
        const available = Math.sqrt(Math.max(0, (a + b - 0.003) ** 2 - (hip.y - p.y) ** 2))
        const r = Math.hypot(p.x - hip.x, p.z - hip.z)
        if (r > available) {
          p.x = hip.x + ((p.x - hip.x) * available) / r
          p.z = hip.z + ((p.z - hip.z) * available) / r
          if (active) {
            l.delta.sub(l.mark)
            l.mark.copy(p).applyQuaternion(heading).add(origin)
            l.delta.add(l.mark)
          }
        }
      }
      // Solve into scratch rotations. Commit neither leg if either target is infeasible.
      axis.subVectors(p, hip)
      const d = axis.length()
      if (!Number.isFinite(d) || d >= a + b - 1e-6 || d <= Math.abs(a - b) + 1e-6) return skip('unreachable')
      axis.normalize()
      const along = (a * a + d * d - b * b) / (2 * d)
      bend.set(0, 0, 1).addScaledVector(axis, -axis.z)
      if (bend.lengthSq() < 1e-8) return skip('unreachable')
      upper
        .copy(axis)
        .multiplyScalar(along)
        .addScaledVector(bend.normalize(), Math.sqrt(Math.max(0, a * a - along * along)))
      const lower = vector.copy(axis).multiplyScalar(d).sub(upper)
      const top = l.thighQ.setFromUnitVectors(l.upper, upper.normalize())
      const bottom = l.shinQ.setFromUnitVectors(l.lower, lower.normalize())
      l.footQ.copy(bottom).invert().multiply(q)
      bottom.premultiply(tmpQ.copy(top).invert())
      top.premultiply(tmpQ.copy(pelvis.quaternion).invert())
    }
    for (let i = 0; i < edits.length; i++) saved[i].copy(edits[i].quaternion)
    changed = true
    for (const l of legs) {
      l.thigh.quaternion.copy(l.thighQ)
      l.shin.quaternion.copy(l.shinQ)
      l.foot.quaternion.copy(l.footQ)
    }
    if (near > 0) for (const g of guards) g.node.quaternion.slerp(g.target, near)
    root.updateWorldMatrix(true, true)
    return 'applied'
  }
  return { update, reset }
}
