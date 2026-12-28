import { Color } from 'three'

export const choices = {
  body: ['Nice'],
  headwear: ['PlatinumWave', 'VioletBob'],
  eyewear: [null, 'CatEyes'],
  top: ['ButterflyBolero', 'TrackJacket'],
  bottom: ['StageLeggings', 'SplitSkirt'],
  hands: ['SilverCuffs', 'RibbonWraps'],
  feet: ['HorseshoeCourts', 'StarBoots'],
  shoulder: ['StarPin', null],
}
export const defaultKit = Object.fromEntries(Object.entries(choices).map(([slot, items]) => [slot, items[0]]))
export const alternateKit = Object.fromEntries(
  Object.entries(choices).map(([slot, items]) => [slot, items.at(-1)]),
)
// Main, accent, highlight and shadow. Silver trim, the portrait and platinum stay constant.
export const palettes = {
  'Electric Ube': [0x5926b8, 0x76f8da, 0x9353ed, 0x34175b],
  Santan: [0xc62f4b, 0xffd18c, 0xff6478, 0x711838],
  'Manila Bay': [0x1549b3, 0x77deff, 0x338afd, 0x122958],
  Calamansi: [0x106049, 0xdfff59, 0x29ad72, 0x123d34],
}
const bytes = Object.fromEntries(
  Object.entries(palettes).map(([key, values]) => [
    key,
    values.map((hex) => new Color(hex).toArray().map((n) => Math.round(n * 255))),
  ]),
)
const originals = new WeakMap()
function tint(m, key) {
  const a = m.geometry.attributes.color
  let state = originals.get(a)
  if (!state) {
    const targets = []
    const source = a.array
    for (let i = 0; i < source.length; i += a.itemSize) {
      const j = bytes['Electric Ube'].findIndex(
        ([r, g, b]) => r === source[i] && g === source[i + 1] && b === source[i + 2],
      )
      if (j !== -1) targets.push([i, j])
    }
    state = { targets, key: 'Electric Ube' }
    originals.set(a, state)
  }
  if (state.key === key) return
  for (const [i, j] of state.targets) a.array.set(bytes[key][j], i)
  state.key = key
  a.needsUpdate = true
}
export function dress(slots, kit = defaultKit, palette = 'Electric Ube') {
  if (!Object.hasOwn(palettes, palette)) throw Error('Unknown Nice palette')
  for (const [slot, items] of Object.entries(choices)) {
    const id = kit[slot]
    if (!items.includes(id) || (id && slots[id]?.userData.slot !== slot))
      throw Error('Invalid Nice selection for ' + slot)
  }
  for (const [id, m] of Object.entries(slots)) {
    m.visible = kit[m.userData.slot] === id
    if (m.userData.slot !== 'body') tint(m, palette)
  }
}
// Supply a fresh pair of loaded GLBs for each fighter. Move only the option
// meshes across and keep private colors even for SkeletonUtils clones.
export function wardrobe(hero, options) {
  const body = hero.getObjectByName('Nice')
  if (!body?.isSkinnedMesh) throw Error('Expected the Nice Gondo default GLB')
  const slots = {}
  for (const scene of [hero, options])
    scene.traverse((m) => {
      if (!m.isSkinnedMesh) return
      if (!choices[m.userData.slot]?.includes(m.name) || Object.hasOwn(slots, m.name))
        throw Error('Unexpected Nice piece ' + m.name)
      const ref = body.skeleton
      if (
        m.skeleton.bones.length !== ref.bones.length ||
        m.skeleton.bones.some(
          (b, i) => b.name !== ref.bones[i].name || !m.skeleton.boneInverses[i].equals(ref.boneInverses[i]),
        )
      )
        throw Error('Different Nice skeleton')
      slots[m.name] = m
    })
  for (const id of Object.values(choices).flat().filter(Boolean)) if (!slots[id]) throw Error('Missing ' + id)
  for (const m of Object.values(slots)) {
    if (m.parent !== body.parent) body.parent.add(m)
    m.geometry = m.geometry.clone()
    m.bind(body.skeleton, body.bindMatrix)
    m.material = body.material
    m.frustumCulled = false
  }
  dress(slots)
  return slots
}
