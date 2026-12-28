import {
  BufferGeometry,
  Color,
  MathUtils,
  MeshStandardMaterial,
  SkinnedMesh,
  Uint8BufferAttribute,
  Uint16BufferAttribute,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { createDraftHumanoid } from '../base_humanoid/rig/draft-rig.mjs'
import { sculpt } from '../base_humanoid/models/surfaces.mjs'
import { paintSkin } from '../base_humanoid/rig/skin-weights.mjs'
import { portrait } from './portrait.mjs'
import { skin, cream, ocean, mango, berry, lagoon, cherry } from './palette.mjs'
import { sweptBun, sideBob } from '../cosmetics/headwear/buni-hair.mjs'
import { sunnies } from '../cosmetics/eyewear/buni-sunnies.mjs'
import { buko, jersey, shorts } from '../cosmetics/outfits/buni-streetwear.mjs'
import { hands, cuffs } from '../cosmetics/accessories/buni-hands.mjs'
import { bloom } from '../cosmetics/accessories/buni-bloom.mjs'
import { slipOns } from '../cosmetics/footwear/buni-shoes.mjs'

export function makeFighter() {
  const rig = createDraftHumanoid()
  const { root, joints, body, regions, skeleton, facing } = rig
  const scale = joints.pelvis.position.y / 0.58
  const index = Object.fromEntries(
    Object.entries(joints).map(([role, j]) => [role, skeleton.bones.indexOf(j)]),
  )
  body.removeFromParent()
  root.name = 'BuniFouler'
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.74 })
  material.name = 'FiestaColors'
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
    // Round the fabric over the hips without widening the wrist swing path
    // or extending the rear contact plane during face-up recovery.
    const p = g.attributes.position
    for (const { role, start, end } of kit.regions) {
      if (role !== 'torso') continue
      for (let i = start; i < end; i++) {
        const x = p.getX(i),
          y = p.getY(i),
          z = p.getZ(i)
        const waist = 0.145 * MathUtils.smoothstep(y, 0.63, 0.77) * (1 - MathUtils.smoothstep(y, 0.77, 0.96))
        const height = MathUtils.smoothstep(y, 0.371, 0.49) * (1 - MathUtils.smoothstep(y, 0.604, 0.855))
        const back = MathUtils.smoothstep(-z, 0.033, 0.136)
        p.setX(i, x * (1 - waist + 0.177 * height * back))
      }
    }
    g.computeVertexNormals()
    g.scale(scale, scale, scale)
    paintSkin(g, kit.regions, index, scale)
    // Spread the pelvis-to-spine blend over the full waist of both tops.
    // A steep gradient folds the narrow side piping in the stagger pose.
    for (const { role, start, end } of kit.regions) {
      if (role !== 'torso') continue
      for (let i = start; i < end; i++) {
        const y = p.getY(i) / scale
        if (y <= 0.602 || y >= 0.79) continue
        const t = (y - 0.602) / 0.188
        g.attributes.skinWeight.setXYZW(i, 1 - t, t, 0, 0)
      }
    }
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
      // Keep only the two closed sole sections when replacing the upper.
      const limit = role === 'shoe' && solesOnly ? start + soleVertices(src, start, end) : end
      for (let i = start; i < limit; i++) {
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
  function soleVertices(g, start, end) {
    let stop = start
    const color = new Color()
    while (
      stop < end &&
      [0x31233a, 0xfff6db].includes(color.fromBufferAttribute(g.attributes.color, stop).getHex())
    )
      stop++
    if (stop === start || stop === end) throw Error('Unexpected shoe layout')
    return stop - start
  }
  const fabric = { 0x00958d: ocean, 0xffb01c: mango, 0xfff6db: cream, 0xec4c22: berry }
  add('body', 'Buni', take(['arm', 'leg', 'neck'], { 0xd98854: skin }), make(portrait), make(hands))
  add('top', 'BukoTee', make(buko))
  add('top', 'CourtJersey', make(jersey))
  add('bottom', 'Pambahay', make(shorts))
  add(
    'bottom',
    'TrackShorts',
    make((kit) => shorts(kit, true)),
  )
  // Recolor the shoe uppers and heel tabs without changing the soles or weights.
  const trainers = take(['shoe', 'sock'])
  const { color, position } = trainers.attributes
  const sockCount = regions.find((r) => r.role === 'sock').end - regions.find((r) => r.role === 'sock').start
  const tint = new Color()
  for (let i = 0; i < color.count; i++) {
    const hex = tint.fromBufferAttribute(color, i).getHex()
    const y = position.getY(i) / scale,
      z = position.getZ(i) / scale
    let shade = fabric[hex]
    if (hex === 0xec4c22) shade = cream
    if (hex === 0xffb01c) shade = z < -0.07 ? cherry : z > 0.1 ? 0xffdd9b : ocean
    if (hex === 0xfff6db && i % (color.count / 2) >= sockCount && y > 0.09 && z > 0.075) shade = ocean
    if (shade !== undefined) tint.setHex(shade).toArray(color.array, i * 3)
  }
  add('feet', 'HighTops', trainers)
  add('feet', 'SlipOns', take(['shoe', 'sock'], { ...fabric, 0x00958d: lagoon }, true), make(slipOns))
  add('hands', 'Wristbands', make(cuffs))
  add(
    'hands',
    'Beads',
    make((kit) => cuffs(kit, true)),
  )
  add('headwear', 'SweptBun', make(sweptBun))
  add('headwear', 'SideBob', make(sideBob))
  add('eyewear', 'Sunnies', make(sunnies))
  add('shoulder', 'Bloom', make(bloom))
  root.updateMatrixWorld(true)
  return { ...rig, body: slots.Buni, slots }
}
