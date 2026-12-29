import RAPIER from '@dimforge/rapier3d-compat'
import { Box3, DynamicDrawUsage, MathUtils, Mesh, Ray, Vector3 } from 'three'
import type { Group, Material, Vector3Like } from 'three'
import { STEP_SECONDS, TRAFFIC_GROUPS, WORLD_GROUPS } from './playgroundPhysics.ts'

const FLOW = 3.22
const ROAD_SPEED = 4
const BIKE_LENGTH = 2.1

function waterSurface(map: Group, name: string) {
  const mesh = map.getObjectByName(name)
  if (!(mesh instanceof Mesh)) throw new Error('Missing canal mesh ' + name)
  mesh.geometry = mesh.geometry.clone()
  const positions = mesh.geometry.getAttribute('position').setUsage(DynamicDrawUsage)
  return { positions, rest: positions.clone() }
}

// The furnished export contains wheel pivots, lane markers and separate
// foam quads. All animation samples the same fixed clock as collisions.
export class BulaloMotion {
  private readonly water
  private readonly foam
  private readonly bike
  private readonly wheels
  private readonly entry
  private readonly exit
  private readonly preview
  private readonly vehicle: RAPIER.RigidBody
  private readonly next = new Vector3()
  private readonly force = new Vector3()
  private ticks = 0
  private travel = 0
  private lastTravel = 0
  pass = 0
  private traffic = false
  private readonly paint = new Set<Material>()
  private readonly bounds = new Box3()
  private readonly sight = new Ray()
  private readonly intersection = new Vector3()
  private opacity = 1

  get bikePosition() { return this.vehicle.translation() }

  enableTraffic() {
    // Fighter impacts are handled once per pass in Duel. A moving solid
    // would pin the character controller against street furniture.
    this.traffic = true
    this.vehicle.collider(0).setCollisionGroups(TRAFFIC_GROUPS)
    // The GLB shares materials with the environment. Isolate the vehicle.
    const copies = new Map<Material, Material>()
    const isolate = (source: Material) => {
      let material = copies.get(source)
      if (!material) {
        material = source.clone()
        copies.set(source, material)
        if (!material.transparent) this.paint.add(material)
      }
      return material
    }
    this.bike.traverse(node => {
      if (node instanceof Mesh) node.material = Array.isArray(node.material)
        ? node.material.map(isolate) : isolate(node.material)
    })
  }

  frameTraffic(camera: Vector3, feet: Vector3, dt: number) {
    const { sight, bounds, intersection, bike } = this
    bounds.min.copy(bike.position).addScalar(-.78)
    bounds.max.copy(bike.position).addScalar(.78)
    bounds.min.x -= .5
    bounds.max.x += .5
    bounds.max.y += 1.3
    sight.origin.copy(camera)
    const distance = sight.direction.copy(feet).setY(feet.y + .92).sub(camera).length()
    sight.direction.normalize()
    const blocked = bounds.containsPoint(camera) || sight.intersectBox(bounds, intersection)
      && intersection.distanceTo(camera) < distance
    this.setOpacity(MathUtils.damp(this.opacity, blocked ? .18 : 1, blocked ? 31 : 10, dt))
  }

  private setOpacity(value: number) {
    const next = value > .995 ? 1 : value
    if (this.opacity === next) return
    this.opacity = next
    for (const material of this.paint) {
      material.opacity = next
      if (material.transparent !== (next < 1)) {
        material.transparent = next < 1
        material.depthWrite = next === 1
        material.needsUpdate = true
      }
    }
  }

  constructor(map: Group, world: RAPIER.World) {
    this.water = waterSurface(map, 'Kanal_Current')
    this.foam = waterSurface(map, 'Kanal_Foam')
    const bike = map.getObjectByName('E_Bike')
    const entry = map.getObjectByName('Ebike_Entry')
    const exit = map.getObjectByName('Ebike_Exit')
    if (!bike || !entry || !exit) throw new Error('Incomplete e-bike lane')
    this.bike = bike
    this.preview = bike.position.clone()
    this.entry = entry.position.x - BIKE_LENGTH / 2
    this.exit = exit.position.x + BIKE_LENGTH / 2
    this.wheels = bike.children.filter(part => part.name.startsWith('Wheel_'))
    this.vehicle = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased())
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.94, 0.76, 0.52)
      .setTranslation(0, 0.85, 0).setCollisionGroups(WORLD_GROUPS), this.vehicle)
    this.reset()
  }

  reset() {
    this.ticks = this.travel = this.lastTravel = 0
    this.pass = 0
    this.setOpacity(1)
    this.vehicle.setTranslation(this.preview, true)
    this.vehicle.setNextKinematicTranslation(this.preview)
    this.render(1)
  }

  private laneX(distance: number) {
    return this.entry + MathUtils.euclideanModulo(this.preview.x - this.entry + distance, this.exit - this.entry)
  }

  step(feet: Vector3Like) {
    this.ticks++
    this.lastTravel = this.travel
    const x = this.laneX(this.travel)
    const inLane = !this.traffic && Math.abs(feet.z - this.preview.z) < .96 && feet.y < 1.7 && feet.x > x
    const speed = ROAD_SPEED * (inLane ? MathUtils.smoothstep(feet.x - x, 1.45, 2.8) : 1)
    this.travel += speed * STEP_SECONDS
    this.next.copy(this.preview).x = this.laneX(this.travel)
    // Never sweep a kinematic body backwards across the street on wrap.
    if (this.next.x < x) {
      this.pass++
      this.vehicle.setTranslation(this.next, true)
    }
    this.vehicle.setNextKinematicTranslation(this.next)
  }

  waterForce(feet: Vector3Like, supported: number, wind: Vector3Like) {
    if (supported || feet.z < 9.51 || feet.z > 11.03 || Math.abs(feet.x) > 10 || feet.y >= -0.67) return wind
    this.force.copy(wind)
    this.force.x += 2.2 * FLOW * MathUtils.smoothstep(-feet.y, 0.67, 1.03)
    return this.force
  }

  beyondRecovery(feet: Vector3Like, supported: number) {
    // Keep the canal bed and a full hand's reach outside the lip playable.
    if (supported) return false
    const outside = Math.max(Math.abs(feet.x) - 10, feet.z - 11.2, -10 - feet.z)
    return feet.y < -1.85 || outside > 1.2 || (outside > 0.32 && feet.y < -0.65)
  }

  canalView(feet: Vector3Like, yaw: number) {
    return MathUtils.smoothstep(feet.z, 6.6, 9.35) * MathUtils.smoothstep(Math.cos(yaw), 0, 0.85)
  }

  renderOnline(tick: number) {
    this.ticks = tick
    this.lastTravel = this.travel = ROAD_SPEED * tick * STEP_SECONDS
    this.render(1)
    this.vehicle.setTranslation(this.bike.position, false)
  }

  render(alpha: number) {
    const distance = MathUtils.lerp(this.lastTravel, this.travel, alpha)
    this.bike.position.x = this.laneX(distance)
    for (const wheel of this.wheels) wheel.rotation.x = distance / this.bike.userData.wheel_radius_m

    const flow = FLOW * Math.max(0, this.ticks - 1 + alpha) * STEP_SECONDS
    const { positions, rest } = this.water
    for (let i = 0; i < rest.count; i++) {
      const x = rest.getX(i), z = rest.getZ(i)
      const wave = 0.011 * Math.sin(4 * (x - flow) + 3 * z)
      positions.setY(i, rest.getY(i) + wave)
    }
    positions.needsUpdate = true
    // Wrap whole flecks, keeping the outfall foam attached to its drop.
    const foam = this.foam
    for (let i = 0; i < foam.rest.count; i += 4) {
      const x = foam.rest.getX(i)
      const shift = x > 9.4 ? 0 : MathUtils.euclideanModulo(x + 9.8 + flow, 19.2) - 9.8 - x
      for (let j = i; j < i + 4; ++j) {
        const moved = foam.rest.getX(j) + shift
        foam.positions.setXY(j, moved, foam.rest.getY(j) + 0.011 * Math.sin(4 * (moved - flow) + 3 * foam.rest.getZ(j)))
      }
    }
    foam.positions.needsUpdate = true
  }
}
