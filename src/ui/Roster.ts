import { dressFace } from '../animation/Portrait.ts'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { HumanoidRig } from '../animation/HumanoidRig.ts'

export const roster = [
  { name: 'Nani Pakyaw', move: 'NaniShadowbox', tag: 'Shadowbox', url: new URL('../../apps/client/public/assets/characters/nani-pakyaw/nani-pakyaw.glb', import.meta.url) },
  { name: 'Buni Fouler', move: 'BuniHipDance', tag: 'Hip dance', url: new URL('../../apps/client/public/assets/characters/buni-fouler/buni-fouler.glb', import.meta.url) },
  { name: 'Nice Gondo', move: 'NiceVictory', tag: 'Victory stomp', url: new URL('../../apps/client/public/assets/characters/nice-gondo/nice-gondo.glb', import.meta.url) },
  { name: 'Bulalord', move: 'BakitCupNoodles', tag: 'Bakit cup noodles?', url: new URL('../../apps/client/public/assets/characters/bulalord/bulalord.glb', import.meta.url) },
]
export function selected() {
  try {
    const n = Number(localStorage.getItem('pb.fighter'))
    return roster[n] ? n : 0
  } catch { return 0 }
}

const loader = new GLTFLoader()
const source = new Map<number, ReturnType<GLTFLoader['loadAsync']>>()
export async function fighterRig(index: number) {
  const entry = roster[index]
  if (!source.has(index)) source.set(index, loader.loadAsync(entry.url.href).catch(error => {
    source.delete(index)
    throw error
  }))
  const asset = await source.get(index)!
  const scene = clone(asset.scene) as typeof asset.scene
  const rig = new HumanoidRig({ ...asset, scene }, entry.move)
  rig.face = dressFace(scene)
  rig.root.name = entry.name
  return rig
}
