import RAPIER from '@dimforge/rapier3d-compat'
import { MathUtils, Quaternion, Vector3 } from 'three'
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

// Bend to pick up a flat object at the player's toes. Keep the same
// reach radius and require an unobstructed path from both eye and hand.
export function pickupDip(aimY: number) {
  return 0.10 * MathUtils.smoothstep(-aimY, 0.76, 0.94) + 0.16 * MathUtils.smoothstep(-aimY, 0.90, 0.95)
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
  if (prop.grip) {
    return new Vector3().copy(prop.grip).applyQuaternion(new Quaternion().copy(prop.body.rotation()))
      .add(prop.body.translation())
  }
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

  // In a crowded setting a nearby handle can be closer to the wrist
  // than the object under the aim ray. Only favour the first visible hit.
  aimedBody(eye: Vector3, aim: Vector3Like) {
    this.ray.origin = eye
    this.ray.dir = this.direction.copy(aim).normalize()
    return this.world.castRay(this.ray, GRAB_REACH_METERS + SHOULDER_OFFSET, true,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, GRAB_QUERY_GROUPS)?.collider.parent()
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

  private contact(surface: GrabbableSurface, point: Vector3, normal: Vector3, feetY?: number): SurfaceTarget | null {
    if (normal.lengthSq() < 0.9) return null
    const target: SurfaceTarget = { surface, point, normal }
    if (normal.y > 0.98) {
      // Let a hand catch the top of a low obstacle, keeping the ground
      // and broad floor surfaces below the player out of the grab set.
      if (!surface.climbable || feetY === undefined || point.y - feetY < 0.16 || point.y - feetY > 0.7) return null
      target.standTop = point.y
      return target
    }
    if (surface.probeFaces && Math.abs(normal.y) < 0.25) {
      // Only a nearby walkable lip on this actual face may start a ledge transfer.
      // LedgeStep still sweeps the whole capsule and checks the destination.
      const start = point.clone().addScaledVector(normal, -0.085)
      start.y += 0.72
      const top = this.world.castRayAndGetNormal(new RAPIER.Ray(start, { x: 0, y: -1, z: 0 }),
        0.735, true, RAPIER.QueryFilterFlags.ONLY_FIXED, GRAB_QUERY_GROUPS)
      if (top?.collider.handle === surface.collider.handle && top.normal.y > 0.96) {
        target.standTop = start.y - top.timeOfImpact
      }
    }
    return target
  }

  surfaceAlong(origin: Vector3, eye: Vector3, aim: Vector3Like, surfaces: ReadonlyMap<number, GrabbableSurface>,
    reach = GRAB_REACH_METERS, feetY?: number): SurfaceTarget | null {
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
    const grip = this.contact(surface, point, normal, feetY)
    if (grip && feetY !== undefined && grip.standTop !== undefined && grip.standTop - feetY <= 1.52
      && Math.abs(normal.y) < 0.25 && grip.standTop - point.y > 0.08 && grip.standTop - point.y < 0.7) {
      const rim = point.clone().setY(grip.standTop - 0.045)
      const candidate = this.surfaceAlong(origin, eye, rim.sub(origin), surfaces, reach)
      if (candidate?.surface === surface && candidate.normal.dot(normal) > 0.94) return candidate
    }
    return grip
  }

  // A steep downward aim often hits the ground just in front of a step.
  // Search the near edge within a small fan and verify the wrist's real
  // line of sight. Keep a prop or a direct hand contact ahead of this aid.
  lowEdge(origin: Vector3, eye: Vector3, aim: Vector3Like, surfaces: ReadonlyMap<number, GrabbableSurface>,
    reach: number, feetY: number) {
    if (aim.y > -0.42) return null
    const horizontal = Math.hypot(aim.x, aim.z)
    if (horizontal < 0.01) return null
    for (const slope of [-0.80, -0.86, -0.91, -0.94]) {
      if (Math.abs(Math.asin(slope) - Math.asin(MathUtils.clamp(aim.y, -1, 1))) > 0.48) continue
      const scale = Math.sqrt(1 - slope * slope) / horizontal
      const ray = this.approach.set(aim.x * scale, slope, aim.z * scale)
      const edge = this.surfaceAlong(origin, eye, ray, surfaces, reach, feetY)
      if (edge?.surface.climbable && edge.standTop !== undefined && edge.standTop - feetY <= 0.70
        && edge.point.y >= edge.standTop - 0.22) return edge
    }
    return null
  }

  adjacentSurface(origin: Vector3, eye: Vector3, aim: Vector3Like, partnerOrigin: Vector3, partner: SurfaceTarget,
    rise?: number, reach = GRAB_REACH_METERS, surfaces?: ReadonlyMap<number, GrabbableSurface>) {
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
    // Look across a seam only after the existing face probe fails.
    const seam = () => {
      if (!surfaces) return null
      const direction = adjacent.clone().addScaledVector(normal, -0.06).sub(origin)
      const hit = this.surfaceAlong(origin, eye, direction, surfaces, reach)
      return hit && hit.surface !== surface && hit.normal.dot(normal) > 0.9
        && Math.abs(hit.point.clone().sub(partner.point).dot(normal)) < 0.045
        && (rise === undefined || hit.point.y >= partner.point.y + rise - 0.035)
        && hit.point.distanceTo(partner.point) >= 0.22 ? hit : null
    }
    const projected = surface.collider.projectPoint(adjacent, false)?.point
    if (!projected) return seam()
    const point = new Vector3().copy(projected)
    if ((rise !== undefined && point.y < partner.point.y + rise - 0.035)
      || Math.abs(this.direction.copy(point).sub(partner.point).dot(normal)) > 0.04
      || this.direction.copy(origin).sub(point).dot(normal) < -SURFACE_SIDE_TOLERANCE
      || this.direction.copy(eye).sub(point).dot(normal) < -SURFACE_SIDE_TOLERANCE
      || origin.distanceTo(point) > reach
      || !this.visible(origin, point, surface) || !this.visible(eye, point, surface)) return seam()
    if (normal.y > 0.98 && partner.standTop !== undefined) return { surface, point, normal, standTop: partner.standTop }
    if (surface.probeFaces) {
      const hit = this.surfaceAlong(origin, eye, this.direction.copy(point).sub(origin),
        new Map([[surface.collider.handle, surface]]), reach)
      return hit && hit.point.distanceTo(point) < 0.025 && hit.normal.dot(normal) > 0.9 ? hit : seam()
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
