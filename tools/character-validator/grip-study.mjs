// A temporary alignment gauge for review. The GLB, controller, and both socket
// transforms stay unchanged. Only the scratch character's arm poses vary.
import { Group, Vector3 } from 'three'

export const width = 0.6
export const hands = ['left', 'right']
export function makeFixture(rig) {
  const bar = new Group()
  bar.position.set(0, -0.065454, 0.52591)
  rig.joints.chest.add(bar)
  const targets = {},
    tips = {}
  for (const [side, s] of [
    ['left', 1],
    ['right', -1],
  ]) {
    const grip = new Group()
    grip.position.x = (s * width) / 2
    bar.add(grip)
    targets[side] = grip
    const tip = new Group()
    tip.position.set(0, 0, 0.12)
    rig.sockets[side].add(tip)
    tips[side] = tip
  }
  return { bar, targets, tips }
}
export function position(object) {
  return object.getWorldPosition(new Vector3())
}
export function inspect(rig, fixture) {
  const { left, right } = rig.sockets
  const spacing = position(left).distanceTo(position(right))
  const errors = hands.map((side) => position(rig.sockets[side]).distanceTo(position(fixture.targets[side])))
  return { spacing, errors }
}
