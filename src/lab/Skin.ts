import { Bone, Mesh, Quaternion, Vector3 } from 'three'
import type { Object3D } from 'three'
import type { ActiveBody, Part } from './ActiveBody.ts'

export const SKIN_URL = new URL('../../apps/client/public/assets/characters/base-humanoid.glb', import.meta.url)
const DOWN = new Vector3(0, -1, 0)

// Each joint inherits the physical orientation, corrected by the GLB's
// off-axis bind vector. Only the hips translate. No clip mixer or IK stretch.
export class Skin {
  private readonly bindings: { bone: Bone; part: Part; offset: Quaternion }[] = []
  private readonly hips: Bone
  private readonly q = new Quaternion()
  private readonly parent = new Quaternion()
  private readonly position = new Vector3()

  private readonly current = new Quaternion()

  constructor(scene: Object3D, body: ActiveBody) {
    scene.traverse((node) => {
      if (node instanceof Mesh) node.castShadow = true
    })
    const bind = (id: string, part: Part, follow = false) => {
      const bone = scene.getObjectByName('draft_' + id)
      if (!(bone instanceof Bone)) throw new Error('Base humanoid joint missing: ' + id)
      const offset = new Quaternion()
      if (follow) offset.setFromUnitVectors(bone.children[0].position.clone().normalize(), DOWN)
      this.bindings.push({ bone, part, offset })
      return bone
    }
    this.hips = bind('pelvis', body.pelvis)
    bind('chest', body.chest)
    bind('head', body.head)
    for (const [i, side] of ['left', 'right'].entries()) {
      const hand = body.hands[i],
        leg = body.legs[i]
      bind(side + 'UpperArm', hand.upper, true)
      bind(side + 'Forearm', hand.lower, true)
      bind(side + 'Hand', hand.lower, true)
      bind(side + 'Thigh', leg.thigh, true)
      bind(side + 'Shin', leg.shin, true)
      bind(side + 'Foot', leg.foot)
    }
  }

  update(alpha: number) {
    for (const { bone, part, offset } of this.bindings) {
      if (bone === this.hips) {
        this.position.copy(part.previous).lerp(part.body.translation(), alpha)
        bone.position.copy(bone.parent!.worldToLocal(this.position))
      }
      bone.parent!.getWorldQuaternion(this.parent).invert()
      this.q.copy(part.rotation).slerp(this.current.copy(part.body.rotation()), alpha).multiply(offset)
      bone.quaternion.copy(this.parent.multiply(this.q))
    }
  }
}
