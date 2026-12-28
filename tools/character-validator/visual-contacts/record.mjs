// Development-only. Capture the existing controller in memory from the clone.
import { readFile, writeFile } from 'node:fs/promises'
import { PlayerController } from '../../../src/characters/PlayerController.ts'
import { createPhysics } from '../../../src/physics/playgroundPhysics.ts'
import RAPIER from '@dimforge/rapier3d-compat'
await RAPIER.init()
const { paths } = JSON.parse(await readFile(new URL('../integration.json', import.meta.url)))
const lanes = []
for (const [id, yaw, baseline] of [
  ['+X', Math.PI / 2, 0.65216],
  ['-X', -Math.PI / 2, 0.521984],
  ['-Z', Math.PI, 0.454378],
]) {
  const { world } = createPhysics()
  try {
    const player = new PlayerController(world)
    world.step()
    function tick(forward) {
      player.move({ forward, right: 0, sprint: false, jump: false }, yaw, { x: 0, y: 0, z: 0 })
      world.step()
      player.capturePosition()
      return { ...player.position, heading: player.heading }
    }
    for (let i = 0; i < 120; i++) tick(i < 60 ? 0 : 1)
    lanes.push({ id, baseline, ticks: Array.from({ length: 181 }, () => tick(1)) })
  } finally {
    world.free()
  }
}
await writeFile(process.argv[2], JSON.stringify({ paths, lanes }) + '\n', { flag: 'wx' })
