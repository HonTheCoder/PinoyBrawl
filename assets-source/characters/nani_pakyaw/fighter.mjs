import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  MeshStandardMaterial,
  SkinnedMesh,
  Uint8BufferAttribute,
  Uint16BufferAttribute,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { createDraftHumanoid } from '../base_humanoid/rig/draft-rig.mjs'
import { sculpt } from '../base_humanoid/models/surfaces.mjs'
import { paintSkin } from '../base_humanoid/rig/skin-weights.mjs'
import { portrait, skin, cream } from './portrait.mjs'
import { red, dark, gold, stripe } from './palette.mjs'
import { headband } from '../cosmetics/headwear/corner-tie.mjs'
import { shades } from '../cosmetics/eyewear/ringside.mjs'
import { singlet, trunks } from '../cosmetics/outfits/ring-kit.mjs'
import { wraps } from '../cosmetics/accessories/hand-wraps.mjs'
import { armband } from '../cosmetics/accessories/shoulder.mjs'
import { bootTrim } from '../cosmetics/footwear/boots.mjs'

export function makeFighter() {
  const rig = createDraftHumanoid()
  const { root, joints, body, regions, skeleton, facing } = rig
  const scale = joints.pelvis.position.y / 0.58
  const index = Object.fromEntries(
    Object.entries(joints).map(([role, j]) => [role, skeleton.bones.indexOf(j)]),
  )
  body.removeFromParent()
  root.name = 'NaniPakyaw'
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.74 })
  material.name = 'CornerColors'
  const slots = {}
  function add(slot, id, ...parts) {
    const geometry = mergeGeometries(parts)
    // Use normalized linear vertex colors and four skin indices per vertex.
    const { color, skinIndex } = geometry.attributes
    const bytes = new Uint8Array(color.count * 4)
    const packed = new Uint16Array(color.count * 4)
    const joints = new Uint8Array(color.count * 4)
    const weights = geometry.attributes.skinWeight.array
    for (let i = 0; i < color.count; i++) {
      let highest = i * 4,
        sum = 0
      for (let j = 0; j < 4; j++) {
        const k = i * 4 + j
        bytes[k] = j === 3 ? 255 : Math.round(color.array[i * 3 + j] * 255)
        packed[k] = Math.round(weights[k] * 65535)
        sum += packed[k]
        if (packed[k] > packed[highest]) highest = k
        if (packed[k]) joints[k] = skinIndex.array[k]
      }
      packed[highest] += 65535 - sum
    }
    geometry.setAttribute('color', new Uint8BufferAttribute(bytes, 4, true))
    geometry.setAttribute('skinIndex', new Uint8BufferAttribute(joints, 4))
    geometry.setAttribute('skinWeight', new Uint16BufferAttribute(packed, 4, true))
    const item = new SkinnedMesh(geometry, material)
    item.name = id
    item.userData.slot = slot
    item.bind(skeleton, body.bindMatrix)
    slots[id] = item
    facing.add(item)
    for (const g of parts) g.dispose()
  }
  function make(draw) {
    const kit = sculpt()
    // Keep the hero silhouette dense and economize on small, rounded trim.
    const oval = kit.oval
    kit.oval = (c, p, r, t, n = 12, b = 8) => {
      const size = Math.max(...r)
      return oval(
        c,
        p,
        r,
        t,
        size < 0.032 ? 8 : size < 0.09 ? Math.min(n, 14) : n,
        size < 0.032 ? 5 : size < 0.09 ? Math.min(b, 8) : b,
      )
    }
    draw(kit)
    const g = kit.finish('part').geometry
    g.scale(scale, scale, scale)
    paintSkin(g, kit.regions, index, scale)
    return g
  }
  // Take complete labelled regions from the approved sculpt, including its skin weights.
  function take(roles, colors = {}) {
    const src = body.geometry,
      g = new BufferGeometry()
    const ids = [],
      mapping = new Map()
    for (const { role, start, end } of regions) {
      if (!roles.includes(role)) continue
      for (let i = start; i < end; i++) {
        mapping.set(i, ids.length)
        ids.push(i)
      }
    }
    const indices = []
    for (const i of src.index.array) if (mapping.has(i)) indices.push(mapping.get(i))
    g.setIndex(indices)
    for (const [name, a] of Object.entries(src.attributes)) {
      const values = new a.array.constructor(ids.length * a.itemSize)
      ids.forEach((id, k) =>
        values.set(a.array.subarray(id * a.itemSize, (id + 1) * a.itemSize), k * a.itemSize),
      )
      g.setAttribute(name, new a.constructor(values, a.itemSize, a.normalized))
    }
    const color = g.attributes.color,
      tmp = new Color()
    for (let i = 0; i < color.count; i++) {
      const c = tmp.fromBufferAttribute(color, i).getHex()
      const replacement = colors[c]
      if (replacement !== undefined) tmp.setHex(replacement).toArray(color.array, 3 * i)
    }
    return g
  }
  const fabric = { 0x00958d: stripe, 0x075768: dark, 0xffb01c: gold, 0x202448: dark, 0xfff6db: cream }
  const shoes = ['shoe', 'sock']
  add('body', 'Nani', take(['arm', 'leg', 'neck'], { 0xd98854: skin }), make(portrait))
  add('top', 'Singlet', make(singlet))
  add('top', 'Jersey', take(['torso', 'sleeve'], fabric))
  add('bottom', 'Trunks', take(['pelvis'], { 0x202448: red }), make(trunks))
  add('bottom', 'GymShorts', take(['pelvis', 'shorts'], fabric))
  add('feet', 'RingBoots', take(shoes, { ...fabric, 0xec4c22: dark, 0x00958d: red }), make(bootTrim))
  add('feet', 'Trainers', take(shoes, { ...fabric, 0xec4c22: red }))
  add('hands', 'HandWraps', make(wraps))
  add('hands', 'RedGloves', take(['hand']))
  add('headwear', 'CornerTie', make(headband))
  add('eyewear', 'Ringside', make(shades))
  add('shoulder', 'ArmBand', make(armband))
  root.updateMatrixWorld(true)
  return { ...rig, body: slots.Nani, slots }
}
