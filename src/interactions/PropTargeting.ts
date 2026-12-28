import RAPIER from '@dimforge/rapier3d-compat'
import { Vector3 } from 'three'
import type { Vector3Like } from 'three'
import { GRAB_QUERY_GROUPS } from '../physics/playgroundPhysics.ts'
import type { GrabbableProp, GrabbableSurface } from '../physics/playgroundPhysics.ts'

export const GRAB_REACH_METERS = 1.2
export const SHOULDER_HEIGHT = 1.26
export const SHOULDER_OFFSET = 0.34
export const EYE_HEIGHT = 1.38

// Static bind measurements only. Animated bones never drive a physics body.
export type ArmProfile = Readonly<{ height: number; offset: number; span: number }>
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
  standTop?: number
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
  gripPose?: { left: Vector3Like; right: Vector3Like; eye: Vector3Like; reach: number; locked: number } | null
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

export function closestContact(prop: GrabbableProp, origin: Vector3) {
  let point = prop.collider.projectPoint(origin, false)?.point
  for (let i = 1; i < prop.body.numColliders(); i++) {
    const candidate = prop.body.collider(i).projectPoint(origin, false)?.point
    if (candidate && (!point || origin.distanceToSquared(candidate) < origin.distanceToSquared(point))) point = candidate
  }
  return point
}

export class PropTargeting {
  private readonly direction = new Vector3()
  private readonly approach = new Vector3()
  private readonly ray = new RAPIER.Ray(new Vector3(), new Vector3())
  private readonly world: RAPIER.World

  constructor(world: RAPIER.World) {
    this.world = world
  }

  // A wall point can be visible through a gap behind a beam while the
  // forearm would hit the underside. Probe the middle of the rising forearm
  // before suggesting a higher hold. Actual wrist contact still decides lock.
  clearClimbApproach({ point, normal }: SurfaceTarget, extraHeight = 0) {
    if (Math.abs(normal.y) >= 0.25) return true
    this.ray.origin = this.approach.copy(point).addScaledVector(normal, 0.24)
    this.approach.y -= 0.30
    this.ray.dir = this.direction.set(0, 1, 0)
    // Half a forearm below the target through one forearm radius above it.
    return !this.world.castRay(this.ray, 0.30 + 0.06 + extraHeight, true,
      RAPIER.QueryFilterFlags.ONLY_FIXED | RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, GRAB_QUERY_GROUPS)
  }

  visible(origin: Vector3, point: Vector3Like, prop: GrabbableProp | GrabbableSurface) {
    this.direction.copy(point).sub(origin)
    const distance = this.direction.length()
    if (distance < 0.001) return true
    this.ray.origin = origin
    this.ray.dir = this.direction.multiplyScalar(1 / distance)
    // Never exclude an entire building to see a point on one of its faces.
    const merged = 'probeFaces' in prop && prop.probeFaces
    return !this.world.castRay(this.ray, Math.max(0, distance - 0.004), true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      GRAB_QUERY_GROUPS, merged ? undefined : prop.collider, 'body' in prop ? prop.body : undefined)
  }

  private contact(surface: GrabbableSurface, point: Vector3, normal: Vector3): SurfaceTarget | null {
    if (normal.y > 0.98 || normal.lengthSq() < 0.9) return null
    const target: SurfaceTarget = { surface, point, normal }
    if (surface.probeFaces && Math.abs(normal.y) < 0.25) {
      // Only a nearby walkable lip on this actual face may start a ledge transfer.
      // LedgeStep still sweeps the whole capsule and checks the destination.
      const start = point.clone().addScaledVector(normal, -0.085)
      start.y += 0.43
      const top = this.world.castRayAndGetNormal(new RAPIER.Ray(start, { x: 0, y: -1, z: 0 }),
        0.445, true, RAPIER.QueryFilterFlags.ONLY_FIXED, GRAB_QUERY_GROUPS)
      if (top?.collider.handle === surface.collider.handle && top.normal.y > 0.96) {
        target.standTop = start.y - top.timeOfImpact
      }
    }
    return target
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
    return this.contact(surface, point, normal)
  }

  adjacentSurface(origin: Vector3, eye: Vector3, aim: Vector3Like, partnerOrigin: Vector3, partner: SurfaceTarget,
    rise?: number, reach = GRAB_REACH_METERS) {
    const { surface, normal } = partner
    if (!validSurface(surface) || normal.dot(aim) > 0.15) return null
    const adjacent = new Vector3().copy(origin).sub(partnerOrigin)
    if (rise !== undefined) {
      adjacent.y = rise
      const tangent = new Vector3(normal.x, 0, normal.z)
      if (tangent.lengthSq() < 0.04) return null
      adjacent.addScaledVector(tangent, (0.03 - adjacent.dot(normal)) / tangent.lengthSq())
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
    if (surface.probeFaces) {
      const hit = this.surfaceAlong(origin, eye, this.direction.copy(point).sub(origin),
        new Map([[surface.collider.handle, surface]]), reach)
      return hit && hit.point.distanceTo(point) < 0.025 && hit.normal.dot(normal) > 0.9 ? hit : null
    }
    return this.contact(surface, point, normal)
  }

  reachAlong(out: Vector3, origin: Vector3, aim: Vector3Like, reach: number, clearance: number) {
    this.ray.origin = origin
    this.ray.dir = this.direction.copy(aim).normalize()
    const hit = this.world.castRay(this.ray, reach, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      GRAB_QUERY_GROUPS)
    return out.copy(origin).addScaledVector(this.direction, hit ? Math.max(0, hit.timeOfImpact - clearance) : reach)
  }

  reachable(prop: GrabbableProp, origin: Vector3, eye: Vector3, reach = GRAB_REACH_METERS) {
    const point = closestContact(prop, origin)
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
