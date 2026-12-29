import RAPIER from '@dimforge/rapier3d-compat'
import { MathUtils, Quaternion, Vector3, type PerspectiveCamera } from 'three'
import { CAMERA_GROUPS, CAMERA_RADIUS } from '../physics/playgroundPhysics.ts'
import type { Snapshot } from '../network/Battle.ts'
import type { OrbitCamera } from './OrbitCamera.ts'

type Mode = 'Cinematic' | 'Follow' | 'Free'
const probe = new RAPIER.Ball(CAMERA_RADIUS)
const identity = new Quaternion()
const low = new Vector3(-12, .45, -12)
const high = new Vector3(12, 8, 12)
type Subject = Snapshot['players'][number]
function distance(a: Subject, b: Subject) {
  return Math.hypot(a.p[0] - b.p[0], a.p[2] - b.p[2])
}

// Only consumes server snapshots. Shot length and action decay are in simulation
// ticks so a low render rate or a paused room doesn't change the cut order.
export class SpectatorCamera {
  mode: Mode = 'Cinematic'
  focus = -1
  partner = -1
  private since = 0
  private survivors: number[] = []
  private heat: number[] = []
  private lastTick = 0
  private readonly offset = new Vector3()
  private readonly anchor = new Vector3()
  private readonly delta = new Vector3()
  private readonly aim = new Vector3()

  reset() {
    this.mode = 'Cinematic'
    this.survivors = []
    this.focus = this.partner = -1
    this.since = this.lastTick = 0
    this.heat = []
    this.offset.setScalar(0)
  }

  key(code: string) {
    const alive = this.survivors
    if (!alive.length) return false
    if (code === 'Digit1') this.mode = 'Cinematic'
    else if (code === 'Digit2') this.mode = 'Follow'
    else if (code === 'Digit3') this.mode = 'Free'
    else if (code === 'ArrowRight' || code === 'ArrowLeft') {
      this.mode = 'Follow'
      const step = code === 'ArrowRight' ? 1 : -1
      this.focus = alive[(alive.indexOf(this.focus) + step + alive.length) % alive.length]
    } else return false
    this.offset.setScalar(0)
    return true
  }

  update({ players, tick, events }: Snapshot) {
    const alive = this.survivors = players.flatMap((p,i) => p.pose.out ? [] : [i])
    const decay = Math.exp(-Math.max(0, tick - this.lastTick) / 52)
    this.lastTick = tick
    for (const i of alive) this.heat[i] = (this.heat[i] || 0) * decay
    for (const e of events) {
      const weight = e.type === 'throw' || e.type === 'bike' ? 6 : Math.min(4, e.force / 12)
      for (const i of [e.who, e.attacker]) if (alive.includes(i)) this.heat[i] = Math.min(10, this.heat[i] + weight)
    }
    if (!alive.length) return
    const score = (i: number) => {
      const p = players[i]
      const danger = p.pose.critical ? 22 : p.pose.consciousness <= 30 || p.p[2] > 9 || p.p[1] < -.6 ? 6 : 0
      const crowd = alive.filter(j => j !== i && distance(p, players[j]) < 2.6).length
      return danger + crowd * 2 + this.heat[i] + (p.pose.grip ? 5 : p.attack ? 1 : 0)
    }
    const lost = !alive.includes(this.focus)
    if (lost || (this.mode === 'Cinematic' && tick - this.since >= 168 && alive.length > 2)) {
      const best = alive.reduce((a,b) => score(b) > score(a) ? b : a)
      // A hit on the other fighter in the same two-shot isn't a new scene.
      if (lost || (score(best) > score(this.focus) + 3 && distance(players[best], players[this.focus]) > 3)) {
        this.focus = best
        this.since = tick
        this.offset.setScalar(0)
      }
    }
    const other = alive.filter(i => i !== this.focus)
    const primary = players[this.focus]
    const cost = (i: number) => distance(primary, players[i]) - (i === this.partner ? .75 : 0) - (primary.target === i ? .5 : 0)
    this.partner = other.reduce((a,b) => a < 0 || cost(b) < cost(a) ? b : a, -1)
  }

  // Shift the pivot partway into a clear exchange. Against a wall the
  // physical boom stays anchored to a visible fighter on this side.
  compose(orbit: OrbitCamera, world: RAPIER.World, feet: Vector3, rival: Vector3 | undefined, dt: number) {
    const { delta, anchor, offset } = this
    delta.setScalar(0)
    if (rival && Math.abs(rival.y - feet.y) < 2) delta.subVectors(rival, feet).setY(0)
    const range = delta.length()
    let yaw = orbit.controlYaw
    if (range > .6) {
      const side = Math.atan2(delta.x, delta.z) + Math.PI / 2
      // Keep the same side of the fight when opponents cross.
      yaw += .5 * Math.atan2(Math.sin(2 * (side - yaw)), Math.cos(2 * (side - yaw)))
    }
    orbit.direct(yaw, .27 + .19 * MathUtils.smoothstep(range, 2, 6), dt)
    offset.lerp(delta.multiplyScalar(.5).clampLength(0, 1.7), 1 - Math.exp(-5 * dt))
    const length = offset.length()
    anchor.copy(feet).y += 1.15
    if (length > .001) {
      const hit = world.castShape(anchor, identity, delta.copy(offset).normalize(), probe, 0, length, true,
        RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, CAMERA_GROUPS)
      if (hit) offset.setLength(Math.max(0, hit.time_of_impact - .05))
    }
    return anchor.copy(feet).add(offset)
  }

  fly(camera: PerspectiveCamera, world: RAPIER.World, orbit: OrbitCamera, move: { forward: number; right: number; up: number }, dt: number) {
    const { delta, aim } = this
    orbit.aimDirection(aim, true)
    const yaw = orbit.controlYaw
    delta.copy(aim).multiplyScalar(move.forward)
    delta.x -= Math.cos(yaw) * move.right
    delta.z += Math.sin(yaw) * move.right
    delta.y += move.up
    delta.clampLength(0, 1).multiplyScalar(5.8 * dt).add(camera.position).clamp(low, high).sub(camera.position)
    const len = delta.length()
    if (len > .0001) {
      delta.divideScalar(len)
      const hit = world.castShape(camera.position, identity, delta, probe, 0, len, false,
        RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, CAMERA_GROUPS)
      camera.position.addScaledVector(delta, hit ? Math.max(0, hit.time_of_impact - .01) : len)
    }
    camera.lookAt(aim.add(camera.position))
  }

  hint(name: string) {
    const action = this.mode === 'Free' ? 'WASD · Space ↑ Shift ↓' : name + '  ← →'
    return this.mode + '  /  ' + action + '     ·     1 Cine    2 Follow    3 Free'
  }
}
