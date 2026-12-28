import { Color } from 'three'
import { colors } from './palette.mjs'

export const choices = {
  body: ['Buni'],
  headwear: ['SweptBun', 'SideBob'],
  eyewear: [null, 'Sunnies'],
  top: ['BukoTee', 'CourtJersey'],
  bottom: ['Pambahay', 'TrackShorts'],
  hands: ['Wristbands', 'Beads'],
  feet: ['HighTops', 'SlipOns'],
  shoulder: ['Bloom', null],
}
export const defaultKit = Object.fromEntries(Object.entries(choices).map(([slot, ids]) => [slot, ids[0]]))
export const alternates = Object.fromEntries(
  Object.entries(choices).map(([slot, ids]) => [slot, ids[1] ?? null]),
)
const sources = new WeakMap()
const swatches = Object.fromEntries(
  Object.entries(colors).map(([k, v]) => [
    k,
    v.map((c) => new Color(c).toArray().map((x) => Math.round(x * 255))),
  ]),
)

export function dress(slots, kit = defaultKit, palette = 'Mango') {
  if (!Object.hasOwn(swatches, palette)) throw Error('Unknown colorway')
  for (const [slot, options] of Object.entries(choices)) {
    const selected = kit[slot]
    if (!options.includes(selected) || (selected && !slots[selected]))
      throw Error('Invalid selection for ' + slot)
  }
  for (const [id, m] of Object.entries(slots)) {
    m.visible = kit[m.userData.slot] === id
    const attr = m.geometry.attributes.color
    if (!sources.has(attr)) sources.set(attr, attr.array.slice())
    const original = sources.get(attr)
    const values = attr.array
    for (let i = 0; i < original.length; i += attr.itemSize) {
      const k = swatches.Mango.findIndex(
        ([r, g, b]) => original[i] === r && original[i + 1] === g && original[i + 2] === b,
      )
      if (k >= 0) values.set(swatches[palette][k], i)
    }
    attr.needsUpdate = true
  }
}
// Attach exported option meshes to the one approved skeleton in the main scene.
export function wardrobe(hero, extras) {
  const core = hero.getObjectByName('Buni')
  const slots = {}
  for (const scene of [hero, extras]) {
    const pieces = []
    scene.traverse((m) => {
      if (m.isSkinnedMesh) pieces.push(m)
    })
    for (const m of pieces) {
      if (!choices[m.userData.slot]?.includes(m.name) || slots[m.name])
        throw Error('Unexpected piece ' + m.name)
      if (m.skeleton.bones.some((b, i) => b.name !== core.skeleton.bones[i].name))
        throw Error('Different bind order')
      m.bind(core.skeleton, core.bindMatrix)
      m.material = core.material
      m.frustumCulled = false
      slots[m.name] = m
      if (scene === extras) core.parent.add(m)
    }
  }
  dress(slots)
  return slots
}
