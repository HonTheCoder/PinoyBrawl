import { fighterRig, selected } from '../ui/Roster.ts'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { HUMANOID, HumanoidRig } from '../animation/HumanoidRig.ts'
import { loadArena } from '../physics/BulaloArena.ts'

export async function loadModels(arena: boolean, humanoid: boolean, roster = false) {
  const loader = new GLTFLoader()
  // This cache lives only for this scene. No stale scenes or mixers across HMR.
  const cache = new Map<string, Promise<GLTF>>()
  const load = (url: URL) => {
    if (!cache.has(url.href)) cache.set(url.href, loader.loadAsync(url.href))
    return cache.get(url.href)!
  }
  const set = roster ? Promise.all([
    load(new URL('../../apps/client/public/assets/props/cup_noodles.glb', import.meta.url)),
    load(new URL('../../apps/client/public/assets/props/table_mantel.glb', import.meta.url)),
    load(new URL('../../apps/client/public/assets/props/monobloc_chair_intact.glb', import.meta.url)),
  ]).then(items => items.map(item => item.scene.clone())) : undefined
  const [level, rig, stage, guest] = await Promise.all([
    arena ? loadArena(async url => (await load(url)).scene) : undefined,
    humanoid ? (roster ? fighterRig(selected()) : load(HUMANOID).then(gltf => new HumanoidRig(gltf))).catch(error => {
      console.warn('Base humanoid unavailable. Using the placeholder.', error)
      return undefined
    }) : undefined,
    set, roster ? fighterRig(3) : undefined,
  ])
  const opponent = () => fighterRig(selected() === 3 ? 0 : 3)
  return { level, rig, opponent, stage, guest }
}
