import { Color } from 'three'
// Same slot and tint interface as the other roster studios.
export const choices = {
  body: ['BulalordBody'],
  hands: ['Wristbands'],
  top: ['Bare', 'KantoJersey'],
  bottom: ['Pambahay'],
  feet: ['Tsinelas', 'HighTops'],
}
export const defaultKit = Object.fromEntries(Object.entries(choices).map(([key, values]) => [key, values[0]]))
export const palettes = {
  Kanto: [0x125367, 0xeb4227, 0xffbc23],
  Sili: [0x99213c, 0xff8628, 0xffe282],
  Kalamansi: [0x165b40, 0xb2da35, 0xffe364],
  Ube: [0x452c82, 0xf17595, 0x65e4e0],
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
      const j = bytes['Kanto'].findIndex(
        ([r, g, b]) => r === source[i] && g === source[i + 1] && b === source[i + 2],
      )
      if (j !== -1) targets.push([i, j])
    }
    state = { targets, key: 'Kanto' }
    originals.set(a, state)
  }
  if (state.key === key) return
  for (const [i, j] of state.targets) a.array.set(bytes[key][j], i)
  state.key = key
  a.needsUpdate = true
}
export function dress(slots, kit = defaultKit, palette = 'Kanto') {
  if (!Object.hasOwn(palettes, palette)) throw Error('Unknown Bulalord palette')
  for (const [slot, items] of Object.entries(choices)) {
    const id = kit[slot]
    if (!items.includes(id) || (id && slots[id]?.userData.slot !== slot))
      throw Error('Invalid Bulalord selection for ' + slot)
  }
  for (const [id, m] of Object.entries(slots)) {
    m.visible = kit[m.userData.slot] === id
    if (m.userData.slot !== 'body') tint(m, palette)
  }
}
// Supply a fresh pair of loaded GLBs for each fighter. Move only the option
// meshes across and keep private colors even for SkeletonUtils clones.
export function wardrobe(hero, options) {
  const body = hero.getObjectByName('BulalordBody')
  if (!body?.isSkinnedMesh) throw Error('Expected the Bulalord default GLB')
  const slots = {}
  for (const scene of [hero, options])
    scene.traverse((m) => {
      if (!m.isSkinnedMesh) return
      if (!choices[m.userData.slot]?.includes(m.name) || Object.hasOwn(slots, m.name))
        throw Error('Unexpected Bulalord piece ' + m.name)
      const ref = body.skeleton
      if (
        m.skeleton.bones.length !== ref.bones.length ||
        m.skeleton.bones.some(
          (b, i) => b.name !== ref.bones[i].name || !m.skeleton.boneInverses[i].equals(ref.boneInverses[i]),
        )
      )
        throw Error('Different Bulalord skeleton')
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
