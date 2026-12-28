import RAPIER from '@dimforge/rapier3d-compat'
import { Vector3 } from 'three'
import type { Vector3Like } from 'three'
import { GRAB_QUERY_GROUPS } from '../physics/playgroundPhysics.ts'
import type { GrabbableProp, GrabbableSurface } from '../physics/playgroundPhysics.ts'

export const GRAB_REACH_METERS = 1.2
export const SHOULDER_HEIGHT = 1.26
export const SHOULDER_OFFSET = 0.34
export const EYE_HEIGHT = 1.38
const MIN_AIM_ALIGNMENT = 0.66
const SURFACE_SIDE_TOLERANCE = 0.025

export type GrabTarget = {
  prop: GrabbableProp
  point: Vector3Like
  localPoint?: Vector3Like
}

export type SurfaceTarget = {
  surface: GrabbableSurface
  point: Vector3
  normal: Vector3
}

export type HandTarget = GrabTarget | SurfaceTarget

export function validSurface({ collider }: GrabbableSurface) {
  return collider.isValid() && collider.isEnabled() && !collider.isSensor()
    && (!collider.parent() || collider.parent()?.isFixed() === true)
}

export type InteractionPose = {
  position: Vector3Like
  previousPosition: Vector3Like
  heading: number
  gripPose?: { left: Vector3Like; right: Vector3Like; eye: Vector3Like; reach: number } | null
}

export function shoulderOrigin(out: Vector3, feet: Vector3Like, yaw: number, side: number) {
  return out.set(feet.x + Math.cos(yaw) * SHOULDER_OFFSET * side,
    feet.y + SHOULDER_HEIGHT, feet.z - Math.sin(yaw) * SHOULDER_OFFSET * side)
}

export function limitMagnitude(vector: Vector3, maximum: number) {
  const length = vector.length()
  if (length > maximum) vector.multiplyScalar(maximum / length)
  return vector
}

export function validProp({ body, collider }: GrabbableProp) {
  return body.isValid() && body.isEnabled() && body.isDynamic()
    && collider.isValid() && collider.isEnabled() && !collider.isSensor()
}

export class PropTargeting {
  private readonly direction = new Vector3()
  private readonly ray = new RAPIER.Ray(new Vector3(), new Vector3())
  private readonly world: RAPIER.World

  constructor(world: RAPIER.World) {
    this.world = world
  }

  visible(origin: Vector3, point: Vector3Like, prop: GrabbableProp | GrabbableSurface) {
    this.direction.copy(point).sub(origin)
    const distance = this.direction.length()
    if (distance < 0.001) return true
    this.ray.origin = origin
    this.ray.dir = this.direction.multiplyScalar(1 / distance)
    return !this.world.castRay(this.ray, distance, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      GRAB_QUERY_GROUPS, prop.collider, 'body' in prop ? prop.body : undefined)
  }

  surfaceAlong(origin: Vector3, eye: Vector3, aim: Vector3Like, surfaces: ReadonlyMap<number, GrabbableSurface>,
    reach = GRAB_REACH_METERS) {
    this.ray.origin = origin
    this.ray.dir = this.direction.copy(aim).normalize()
    const hit = this.world.castRayAndGetNormal(this.ray, reach, true,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, GRAB_QUERY_GROUPS)
    if (!hit || hit.timeOfImpact < 0.02) return null
    const surface = surfaces.get(hit.collider.handle)
    if (!surface || !validSurface(surface)) return null
    const point = origin.clone().addScaledVector(this.direction, hit.timeOfImpact)
    const normal = new Vector3().copy(hit.normal)
    if (this.direction.copy(eye).sub(point).dot(normal) < -SURFACE_SIDE_TOLERANCE
      || !this.visible(eye, point, surface)) return null
    return { surface, point, normal }
  }

  adjacentSurface(origin: Vector3, eye: Vector3, aim: Vector3Like, partnerOrigin: Vector3, partner: SurfaceTarget,
    rise?: number, reach = GRAB_REACH_METERS) {
    const { surface, normal } = partner
    if (!validSurface(surface) || normal.dot(aim) > 0.15) return null
    const adjacent = new Vector3().copy(origin).sub(partnerOrigin)
    if (rise !== undefined) {
      adjacent.y = rise
      adjacent.addScaledVector(normal, 0.03 - adjacent.dot(normal))
    }
    adjacent.add(partner.point)
    const projected = surface.collider.projectPoint(adjacent, false)?.point
    if (!projected) return null
    const point = new Vector3().copy(projected)
    if ((rise !== undefined && point.y < partner.point.y + rise - 0.035)
      || Math.abs(this.direction.copy(point).sub(partner.point).dot(normal)) > 0.04
      || this.direction.copy(origin).sub(point).dot(normal) < -SURFACE_SIDE_TOLERANCE
      || this.direction.copy(eye).sub(point).dot(normal) < -SURFACE_SIDE_TOLERANCE
      || origin.distanceTo(point) > reach
      || !this.visible(origin, point, surface) || !this.visible(eye, point, surface)) return null
    return { surface, point, normal }
  }

  reachAlong(out: Vector3, origin: Vector3, aim: Vector3Like, reach: number, clearance: number) {
    this.ray.origin = origin
    this.ray.dir = this.direction.copy(aim).normalize()
    const hit = this.world.castRay(this.ray, reach, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      GRAB_QUERY_GROUPS)
    return out.copy(origin).addScaledVector(this.direction, hit ? Math.max(0, hit.timeOfImpact - clearance) : reach)
  }

  reachable(prop: GrabbableProp, origin: Vector3, eye: Vector3, reach = GRAB_REACH_METERS) {
    const point = prop.collider.projectPoint(origin, false)?.point
    if (!point || !(origin.distanceTo(point) <= reach)
      || !this.visible(origin, point, prop) || !this.visible(eye, point, prop)) return null
    return point
  }

  score(point: Vector3Like, origin: Vector3, eye: Vector3, aim: Vector3Like, minimumAlignment = MIN_AIM_ALIGNMENT) {
    const alignment = this.direction.copy(point).sub(eye).normalize().dot(aim)
    if (alignment < minimumAlignment) return -Infinity
    const handAlignment = this.direction.copy(point).sub(origin).normalize().dot(aim)
    return 0.65 * alignment + 0.35 * handAlignment - 0.4 * origin.distanceTo(point) / GRAB_REACH_METERS
  }
}
