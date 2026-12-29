import RAPIER from '@dimforge/rapier3d-compat'
import { MathUtils, Quaternion, Vector3, type Vector3Like } from 'three'
import type { loadArena } from '../physics/BulaloArena.ts'
import { PLAYER_GROUPS, type GrabbableProp } from '../physics/playgroundPhysics.ts'
import type { Effect } from './Fighter.ts'

const down = new Vector3(0, -1, 0)
const up = new Vector3(0, 1, 0)
export const SPILL_TICKS = 720

export type Spill = {
  prop: GrabbableProp
  center: Vector3
  velocity: Vector3
  start: number
  radius: number
  tipped: number
}

export class Spills {
  readonly items: Spill[] = []
  private readonly world: RAPIER.World
  private readonly events: Effect[]
  private readonly normal = new Vector3()
  private readonly rotation = new Quaternion()
  private readonly origin = new Vector3()
  private readonly delta = new Vector3()

  constructor(level: Awaited<ReturnType<typeof loadArena>>, events: Effect[]) {
    this.world = level.world
    this.events = events
    for (const [prop, visual] of level.visuals) {
      if (visual.children[0].userData.kind === 'water_pitcher') {
        this.items.push({ prop, center: new Vector3(), velocity: new Vector3(), start: -1, radius: 0, tipped: 0 })
      }
    }
  }

  reset() {
    for (const item of this.items) {
      item.start = -1
      item.radius = item.tipped = 0
      item.velocity.setScalar(0)
    }
  }

  contains(p: Vector3Like, planning = false) {
    return this.items.some(({ center, radius }) => radius > 0
      && (planning || Math.abs(center.y - p.y) < .16)
      && Math.hypot(center.x - p.x, center.z - p.z) < radius)
  }

  step(tick: number, held: (prop: GrabbableProp) => boolean) {
    for (const item of this.items) {
      if (item.start >= 0) {
        const age = tick - item.start
        item.radius = 1.32 * MathUtils.smoothstep(age, 0, 22)
          * (1 - MathUtils.smoothstep(age, SPILL_TICKS - 96, SPILL_TICKS))
        continue
      }
      const { prop, velocity } = item
      const body = prop.body
      if (!body.isEnabled()) continue
      const now = body.linvel()
      const impact = velocity.y < -2.8 && now.y - velocity.y > 2.45
      velocity.copy(now)
      if (held(prop)) { item.tipped = 0; continue }
      const upright = this.normal.copy(up).applyQuaternion(this.rotation.copy(body.rotation())).y
      item.tipped = upright < .46 && Math.abs(now.y) < 1 ? item.tipped + 1 : 0
      if (!impact && item.tipped < 9) continue
      this.origin.copy(body.translation())
      const floor = this.world.castRayAndGetNormal(new RAPIER.Ray(this.origin, down), 1.75, true,
        RAPIER.QueryFilterFlags.ONLY_FIXED, PLAYER_GROUPS)
      if (!floor || floor.normal.y < .97 || this.origin.y - floor.timeOfImpact < -.15) continue
      item.start = tick
      item.center.copy(this.origin).y -= floor.timeOfImpact
      this.delta.copy(velocity).setY(.8).normalize()
      this.events.push({ type: 'splash', point: item.center.clone(), direction: this.delta.clone(), force: 43 })
    }
  }
}
