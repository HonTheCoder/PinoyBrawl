// Standalone recorded-path experiment. Never drives a controller.
import { AnimationMixer, Vector3 } from 'three'
export function mount(scene, clips) {
  const body = scene.getObjectByName('DraftBody')
  const joints = Object.fromEntries(body.skeleton.bones.map((b) => [b.name.replace(/^draft_/, ''), b]))
  const sockets = {
    left: scene.getObjectByName('LeftHandAnchor'),
    right: scene.getObjectByName('RightHandAnchor'),
  }
  const { position, skinIndex, skinWeight } = body.geometry.attributes
  const soles = ['left', 'right'].map((side) => {
    const id = body.skeleton.bones.indexOf(joints[side + 'Foot'])
    const ids = []
    for (let i = 0; i < position.count; i++) {
      if (Math.abs(position.getY(i)) < 1e-6 && skinIndex.getX(i) === id && skinWeight.getX(i) === 1)
        ids.push(i)
    }
    return ids
  })
  const mixer = new AnimationMixer(scene)
  const actions = Object.fromEntries(clips.map((c) => [c.name, mixer.clipAction(c).play()]))
  function pose(times, weights) {
    for (const [name, action] of Object.entries(actions)) {
      action.time = (times[name] ?? 0) % action.getClip().duration
      action.setEffectiveWeight(weights[name] ?? 0)
    }
    mixer.update(0)
    scene.updateMatrixWorld(true)
  }
  const point = new Vector3()
  function vertex(id, out = point) {
    return body.getVertexPosition(id, out).applyMatrix4(body.matrixWorld)
  }
  return { body, joints, sockets, soles, vertex, pose, scene }
}

// Rows contain x, y, z, unwrapped heading, horizontal distance and tick speed.
// Blend timing and the two playback clocks are review fixtures only.
export function sample(rig, path, time, clock) {
  const tick = Math.max(0, Math.min(time / path.dt, path.rows.length - 1))
  const i = Math.min(path.rows.length - 2, Math.floor(tick))
  const a = path.rows[i],
    b = path.rows[i + 1]
  const read = (k) => a[k] + (b[k] - a[k]) * (tick - i)
  const [x, y, z, heading, distance, speed] = [0, 1, 2, 3, 4, 5].map(read)
  rig.scene.position.set(x, y, z)
  rig.scene.rotation.y = heading
  const mix = Math.max(0, Math.min(1, (time - path.start) / path.fade, 1 - (time - path.stop) / path.fade))
  const cycles =
    clock === 'distance' ? distance / path.travel : Math.max(0, time - path.start) / path.duration
  rig.pose({ Idle: time, Run: cycles * path.duration }, { Idle: 1 - mix, Run: mix })
  return { cycles, mix, speed, distance, heading, x, y, z }
}
