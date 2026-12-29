import { BoxGeometry, CapsuleGeometry, Group, MathUtils, Mesh, MeshStandardMaterial, Quaternion, SphereGeometry, Vector3 } from 'three'
import type { Vector3Like } from 'three'
import type { HybridRagdoll, PhysicalPart } from '../characters/HybridRagdoll.ts'

const UP = new Vector3(0, 1, 0)
const LEDGE_BLEND_SECONDS = 0.20
const STAND = [
  [0, 0.78, 0], [0, 1.11, 0], [0, 1.57, 0],
  [0.34, 0.99, 0], [0.36, 0.65, 0], [-0.34, 0.99, 0], [-0.36, 0.65, 0],
  [0.145, 0.54, 0], [0.145, 0.185, 0], [-0.145, 0.54, 0], [-0.145, 0.185, 0],
] as const

export class HybridRagdollView {
  readonly root = new Group()
  readonly footContacts: readonly (number | null)[]
  private readonly parts: { part: PhysicalPart; mesh: Mesh }[] = []
  private readonly rotation = new Quaternion()
  private readonly standRotation = new Quaternion()
  private readonly standPosition = new Vector3()
  private ledgeTime = 0
  get ledgeBlend() { return 1 - MathUtils.smoothstep(this.ledgeTime, 0, LEDGE_BLEND_SECONDS) }

  pose(name: string) {
    return this.root.getObjectByName(name)!
  }

  constructor(body: HybridRagdoll) {
    this.footContacts = body.footContacts
    this.root.name = 'HybridRagdoll'
    for (const part of body.parts) {
      const { shape } = part
      const geometry = shape.kind === 'head' ? new SphereGeometry(shape.radius, 14, 10)
        : shape.kind === 'box' ? new BoxGeometry(shape.width, shape.height, shape.depth)
        : new CapsuleGeometry(shape.radius, shape.length - shape.radius * 2 - 0.025, 4, 8)
      const mesh = new Mesh(geometry, new MeshStandardMaterial({ color: part.color }))
      mesh.name = part.name
      mesh.castShadow = true
      this.root.add(mesh)
      this.parts.push({ part, mesh })
    }
    this.root.visible = false
  }

  update(enabled: boolean, alpha: number, heading: number, dt: number, feet: Vector3Like | null, blend: number,
    ledgeFeet: Vector3Like | null, skin = false) {
    if (enabled) this.ledgeTime = LEDGE_BLEND_SECONDS
    else if (ledgeFeet) this.ledgeTime = Math.max(0, this.ledgeTime - dt)
    else this.ledgeTime = 0
    this.root.visible = enabled || this.ledgeTime > 0
    if (!this.root.visible) return false
    if (!enabled) {
      feet = ledgeFeet
      alpha = 1
      blend = this.ledgeBlend
    }
    this.standRotation.setFromAxisAngle(UP, heading)
    for (let i = 0; i < this.parts.length; i += 1) {
      const { part, mesh } = this.parts[i]
      mesh.position.copy(part.previous).lerp(part.body.translation(), alpha)
      mesh.quaternion.copy(part.previousRotation).slerp(this.rotation.copy(part.body.rotation()), alpha)
      // The GLB blends the real pose into authored animation. Blending
      // here too would send its 0.57 m hips via the proxy's 0.78 m hips.
      if (feet && !skin) {
        this.standPosition.fromArray(STAND[i]).applyQuaternion(this.standRotation).add(feet)
        mesh.position.lerp(this.standPosition, blend)
        mesh.quaternion.slerp(this.standRotation, blend)
      }
    }
    return true
  }
}
