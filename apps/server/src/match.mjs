import { readFile } from 'node:fs/promises'
import RAPIER from '@dimforge/rapier3d-compat'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { loadArena } from '../../../src/physics/BulaloArena.ts'
import { HUMANOID, HumanoidRig } from '../../../src/animation/HumanoidRig.ts'
import { Battle } from '../../../src/network/Battle.ts'

// GLTFLoader still invokes the image decoder for embedded arena textures.
// Only colliders, sockets and metadata are needed on the headless server.
globalThis.self ??= globalThis
globalThis.createImageBitmap ??= async () => ({ width: 1, height: 1, close() {} })
const loader = new GLTFLoader()
async function parse(url) {
  const b = await readFile(url)
  return loader.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '')
}
const profile = RAPIER.init().then(async () => {
  const rig = new HumanoidRig(await parse(HUMANOID))
  rig.dispose()
  return rig.arms
})
export async function startBattle(count) {
  const arms = await profile
  const level = await loadArena(async url => (await parse(url)).scene)
  try { return new Battle(level, arms, count) }
  catch (e) { level.world.free(); throw e }
}
