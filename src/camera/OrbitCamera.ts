import RAPIER from '@dimforge/rapier3d-compat'
import { MathUtils, Vector3 } from 'three'
import type { PerspectiveCamera } from 'three'
import { CAMERA_GROUPS, CAMERA_RADIUS } from '../physics/playgroundPhysics.ts'

const ORBIT_DISTANCE = 5.2
const PIVOT_HEIGHT = 1.38
const SENSITIVITY = 0.0025
const SHAPE_ROTATION = { x: 0, y: 0, z: 0, w: 1 }

export class OrbitCamera {
  yaw = 0
  private pitch = 0.32
  private followY: number | undefined
  private distance = ORBIT_DISTANCE
  private readonly pivot = new Vector3()
  private readonly direction = new Vector3()
  private readonly probe = new RAPIER.Ball(CAMERA_RADIUS)

  look(deltaX: number, deltaY: number) {
    this.yaw = (this.yaw - deltaX * SENSITIVITY) % (2 * Math.PI)
    this.pitch = MathUtils.clamp(this.pitch + deltaY * SENSITIVITY, -0.17, 0.95)
  }

  update(camera: PerspectiveCamera, world: RAPIER.World, feet: Vector3, dt: number) {
    this.followY = MathUtils.damp(this.followY ?? feet.y, feet.y, 12, dt)
    this.pivot.set(feet.x, Math.max(feet.y - 0.45, this.followY) + PIVOT_HEIGHT, feet.z)
    const horizontal = Math.cos(this.pitch)
    this.direction.set(-Math.sin(this.yaw) * horizontal, Math.sin(this.pitch), -Math.cos(this.yaw) * horizontal)

    const hit = world.castShape(this.pivot, SHAPE_ROTATION, this.direction, this.probe,
      0.05, ORBIT_DISTANCE, false, undefined, CAMERA_GROUPS)
    const clearDistance = hit ? Math.max(0.05, hit.time_of_impact) : ORBIT_DISTANCE
    this.distance = Math.min(clearDistance, MathUtils.damp(this.distance, clearDistance, 10, dt))
    camera.position.copy(this.pivot).addScaledVector(this.direction, this.distance)
    camera.lookAt(this.pivot)
  }
}
