import {
  BufferGeometry,
  Color,
  MeshStandardMaterial,
  SkinnedMesh,
  Uint8BufferAttribute,
  Uint16BufferAttribute,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { createDraftHumanoid } from '../base_humanoid/rig/draft-rig.mjs'
import { sculpt } from '../base_humanoid/models/surfaces.mjs'
import { paintSkin } from '../base_humanoid/rig/skin-weights.mjs'
import { portrait, skin, ivory, warm, ink } from './portrait.mjs'
import { shoulders, torso, waistband, slippers, gold, red, teal } from './kit.mjs'
export function makeFighter() {
  const rig = createDraftHumanoid({ gloves: false })
  const { root, joints, body, regions, skeleton, facing } = rig
  const scale = joints.pelvis.position.y / 0.58
  const index = Object.fromEntries(
    Object.entries(joints).map(([role, j]) => [role, skeleton.bones.indexOf(j)]),
  )
  body.removeFromParent()
  root.name = 'Bulalord'
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.74 })
  material.name = 'KantoColors'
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
        size < 0.032 ? 8 : size < 0.09 ? Math.min(n, 22) : n,
        size < 0.032 ? 5 : size < 0.09 ? Math.min(b, 12) : b,
      )
    }
    draw(kit)
    const part = kit.finish('part')
    part.material.dispose()
    const g = part.geometry
    g.scale(scale, scale, scale)
    paintSkin(g, kit.regions, index, scale, { gloves: false })
    return g
  }
  // Take complete labelled regions from the approved sculpt, including its skin weights.
  function take(roles, colors = {}, solesOnly = false) {
    const src = body.geometry,
      g = new BufferGeometry()
    const ids = [],
      mapping = new Map()
    for (const { role, start, end } of regions) {
      if (!roles.includes(role)) continue
      for (let i = start; i < end; i++) {
        if (solesOnly) {
          const color = new Color().fromBufferAttribute(src.attributes.color, i).getHex()
          if (color !== 0x31233a && !(color === 0xfff6db && src.attributes.position.getY(i) / scale < 0.08))
            continue
        }
        mapping.set(i, ids.length)
        ids.push(i)
      }
    }
    const indices = []
    for (let i = 0; i < src.index.count; i += 3) {
      const tri = [0, 1, 2].map((j) => mapping.get(src.index.getX(i + j)))
      if (tri.every((x) => x === undefined)) continue
      if (tri.includes(undefined)) throw Error('Partial triangle in sole selection')
      indices.push(...tri)
    }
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

  const fabric = {
    0x00958d: red,
    0x075768: teal,
    0xffb01c: gold,
    0x202448: teal,
    0xfff6db: ivory,
    0x31233a: ink,
    0xec4c22: red,
  }
  const complexion = { 0xd98854: skin, 0xde8853: skin, 0xc2643c: warm }
  add('body', 'BulalordBody', take(['arm', 'neck', 'leg'], complexion), make(portrait))
  add('hands', 'Wristbands', take(['hand'], { ...complexion, 0xfff6db: teal, 0xec4c22: gold }))
  add('top', 'Bare', make(torso), make(shoulders))
  add('bottom', 'Pambahay', take(['pelvis', 'shorts'], fabric), make(waistband))
  add('feet', 'Tsinelas', take(['shoe'], fabric, true), make(slippers))
  add('top', 'KantoJersey', take(['torso', 'sleeve'], { ...fabric, 0x00958d: teal, 0x075768: red }))
  add('feet', 'HighTops', take(['sock', 'shoe'], fabric))
  slots.KantoJersey.visible = slots.HighTops.visible = false
  body.geometry.dispose()
  body.material.dispose()
  root.updateMatrixWorld(true)
  return { root, joints, skeleton, facing, sockets: rig.sockets, slots, body: slots.BulalordBody }
}
