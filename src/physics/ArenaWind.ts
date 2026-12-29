import type RAPIER from '@dimforge/rapier3d-compat'
import { Vector3 } from 'three'
import type { Vector3Like } from 'three'
import type { HandGrabState } from '../interactions/StickyHands.ts'
import { LEFT_GRAB, RIGHT_GRAB } from '../input/PlaygroundInput.ts'
import { HANG_TUNING } from '../characters/SurfaceHang.ts'
import { validSurface } from '../interactions/PropTargeting.ts'
import type { GrabbableProp } from './playgroundPhysics.ts'
import { propWindAcceleration, WIND, Windstorm, windVelocityDelta } from './Windstorm.ts'
import { resolveWindSupport, supportedPropCapacity } from './WindSupport.ts'
import type { SupportLink, SupportNode } from './WindSupport.ts'

const PLAYER = -1
const STRUCTURE = -2

export class ArenaWind {
  private readonly acceleration = new Vector3()
  private readonly propAcceleration = new Vector3()
  private readonly impulse = new Vector3()
  private readonly loadDirection = new Vector3()
  private gustBase = 0
  private readonly exposed = new Set<GrabbableProp>()
  support = 0

  readonly storm: Windstorm
  private readonly world: RAPIER.World
  private readonly props: readonly GrabbableProp[]

  constructor(storm: Windstorm, world: RAPIER.World, props: readonly GrabbableProp[]) {
    this.storm = storm
    this.world = world
    this.props = props
  }

  reset() {
    this.exposed.clear()
    this.storm.reset()
    this.support = 0
    this.acceleration.setScalar(0)
  }

  step(feetY: number, lockedHands: number, left: Readonly<HandGrabState>, right: Readonly<HandGrabState>,
    carried: GrabbableProp | null, matchTick?: number, fighters?: readonly Vector3Like[]) {
    const previous = this.storm.phase
    this.storm.step(undefined, matchTick)
    if (previous !== 'gust') this.gustBase = feetY
    if (previous !== 'gust' && this.storm.phase === 'gust' && this.storm.config.scheduled && fighters?.length) {
      // Keep one stable set for the gust. Resampling every frame would
      // eventually wake every dining table as a player crosses the room.
      this.exposed.clear()
      const nearby = this.props.filter(p => p.body.isValid() && p.body.isEnabled() && p.body.isDynamic()).map(prop => {
        const center = prop.body.worldCom()
        const distance = Math.min(...fighters.map(f => Math.hypot(f.x - center.x, f.z - center.z)))
        return { prop, distance }
      })
      nearby.sort((a, b) => a.distance - b.distance)
      for (const { prop } of nearby.slice(0, 22)) this.exposed.add(prop)
    }
    const strength = this.storm.intensity * this.storm.config.strength
    this.support = 0
    if (strength <= 0) return this.acceleration.setScalar(0)

    const wind = this.storm.acceleration(this.acceleration, Math.max(0, feetY - this.gustBase))
    const demand = wind.length() * HANG_TUNING.mass
    this.loadDirection.copy(wind).normalize()
    const nodes: SupportNode[] = [{ id: PLAYER, load: demand * 0.92, groundCapacity: 0 }]
    const links: SupportLink[] = []
    for (const [index, hand] of [left, right].entries()) {
      if (hand.phase !== 'attached' || hand.obstructed || !hand.target) continue
      const bit = index === 0 ? LEFT_GRAB : RIGHT_GRAB
      if ('surface' in hand.target) {
        const { surface } = hand.target
        if (!(lockedHands & bit) || !validSurface(surface)) continue
        const parent = surface.collider.parent()
        if (parent && !parent.isFixed()) continue
        links.push({ from: PLAYER, to: STRUCTURE, capacity: WIND.anchorPerHand })
      } else {
        const { prop } = hand.target
        if (prop === carried || !prop.body.isValid() || !prop.body.isEnabled()) continue
        const id = this.props.indexOf(prop)
        if (id < 0 || prop.body.mass() < WIND.heavyMass) continue
        if (!nodes.some(node => node.id === id)) {
          const ownForce = propWindAcceleration(this.propAcceleration, this.storm.direction, prop.body.mass(), strength)
            .multiplyScalar(prop.body.mass())
          nodes.push({ id, load: 0, groundCapacity: supportedPropCapacity(this.world, prop.body, ownForce, this.loadDirection) })
        }
        links.push({ from: PLAYER, to: id, capacity: WIND.propGripPerHand })
      }
    }
    nodes.push({ id: STRUCTURE, load: 0, groundCapacity: demand })
    const result = links.length ? resolveWindSupport(nodes, links) : null
    this.support = demand > 0 ? (result?.relieved.get(PLAYER) ?? 0) / demand : 0

    for (const [id, prop] of this.props.entries()) {
      const body = prop.body
      if (!body.isValid() || !body.isEnabled() || !body.isDynamic()) continue
      if (this.exposed.size && !this.exposed.has(prop) && prop !== carried && !result?.groundLoad.has(id)) continue
      const mass = body.mass()
      propWindAcceleration(this.propAcceleration, this.storm.direction, mass, strength * (prop === carried ? 0.25 : 1))
      // The shared contact takes the supported load as well as its own wind.
      this.propAcceleration.addScaledVector(this.loadDirection, (result?.groundLoad.get(id) ?? 0) / mass)
      windVelocityDelta(this.impulse, this.propAcceleration, body.linvel(), WIND.propSpeed, WIND.verticalSpeed)
      if (this.impulse.lengthSq() > 0.00001) body.applyImpulse(this.impulse.multiplyScalar(mass), true)
    }
    return wind.multiplyScalar(1 - this.support)
  }
}
