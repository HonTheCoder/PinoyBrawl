// Adapter for the existing A/B viewer's chronological cache.
// The correction runs on a dedicated imported visual clone, never on the reference.
import { createVisualContacts } from './visual-contacts.ts'
const layers = new WeakMap()
export function contactStudy(rig) {
  // The viewer reuses one sampling clone across route changes.
  const layer = layers.get(rig) ?? createVisualContacts(rig.scene)
  layers.set(rig, layer)
  layer.reset()
  return (source, { time, cycles, mix, wall }) => {
    rig.scene.position.copy(source.scene.position)
    rig.scene.quaternion.copy(source.scene.quaternion)
    const status = layer.update(
      { timeSeconds: time, runCycles: cycles, runWeight: mix, groundY: 0, wall },
      () => {
        rig.pose({ Idle: time, Run: cycles * 0.5 }, { Idle: 1 - mix, Run: mix })
      },
    )
    if (status !== 'applied') throw Error('Visual contacts: ' + status)
    const rotations = Object.entries(rig.joints).map(([role, b]) => [role, b.quaternion.clone()])
    return { pelvis: rig.joints.pelvis.position.clone(), rotations }
  }
}
export function showStudy(view, source, frame) {
  view.scene.position.copy(source.scene.position)
  view.scene.quaternion.copy(source.scene.quaternion)
  view.joints.pelvis.position.copy(frame.pelvis)
  for (const [role, q] of frame.rotations) view.joints[role].quaternion.copy(q)
  view.scene.updateMatrixWorld(true)
}
