import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { HUMANOID, HumanoidRig } from '../animation/HumanoidRig.ts'
import { loadArena } from '../physics/BulaloArena.ts'

export async function loadModels(arena: boolean, humanoid: boolean) {
  const loader = new GLTFLoader()
  // This cache lives only for this scene. No stale scenes or mixers across HMR.
  const cache = new Map<string, Promise<GLTF>>()
  const load = (url: URL) => {
    if (!cache.has(url.href)) cache.set(url.href, loader.loadAsync(url.href))
    return cache.get(url.href)!
  }
  const [level, rig] = await Promise.all([
    arena ? loadArena(async url => (await load(url)).scene) : undefined,
    humanoid ? load(HUMANOID).then(gltf => new HumanoidRig(gltf)).catch(error => {
      console.warn('Base humanoid unavailable. Using the placeholder.', error)
      return undefined
    }) : undefined,
  ])
  return { level, rig }
}
