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
import { skin, silver, violet, ice, plum, ink, portrait, wave } from './portrait.mjs'
import { hands, bolero, pin, leggings, heelTrim } from './stagewear.mjs'

import { bob, frames, wraps } from './accessories.mjs'
import { track, skirt, boots } from './courtwear.mjs'
import { dress } from './wardrobe.mjs'

// Copy complete surfaces with their original skinning, including the two
// sole sections. The bare-hand sculpt stores both cuffs before each fist.
function select(rig, roles, colors, solesOnly = false) {
  const src = rig.body.geometry,
    ids = new Map(),
    result = new BufferGeometry()
  const tint = new Color()
  for (const { role, start, end } of rig.regions) {
    if (!roles.includes(role)) continue
    for (let i = start; i < end; i++) {
      const c = tint.fromBufferAttribute(src.attributes.color, i).getHex()
      if (solesOnly && c !== 0x31233a && c !== 0xfff6db) break
      if (role === 'hand' && ![0xfff6db, 0xec4c22].includes(c)) continue
      if (role === 'shoe' && c === 0xffb01c && src.attributes.position.getZ(i) < 0.08) continue
      ids.set(i, ids.size)
    }
  }
  const indices = []
  for (let i = 0; i < src.index.count; i += 3) {
    const a = src.index.getX(i),
      b = src.index.getX(i + 1),
      c = src.index.getX(i + 2)
    if (ids.has(a) !== ids.has(b) || ids.has(a) !== ids.has(c)) throw Error('Partial surface in selection')
    if (ids.has(a)) indices.push(ids.get(a), ids.get(b), ids.get(c))
  }
  result.setIndex(indices)
  for (const [name, a] of Object.entries(src.attributes)) {
    const n = a.itemSize,
      values = new a.array.constructor(ids.size * n)
    for (const [i, j] of ids) values.set(a.array.subarray(i * n, i * n + n), j * n)
    result.setAttribute(name, new a.constructor(values, n, a.normalized))
  }
  const attr = result.attributes.color
  for (let i = 0; i < attr.count; i++) {
    const hex = tint.fromBufferAttribute(attr, i).getHex()
    if (colors[hex] !== undefined) tint.setHex(colors[hex]).toArray(attr.array, i * 3)
  }
  return result
}

export function makeFighter() {
  const rig = createDraftHumanoid({ gloves: false })
  const { root, body, joints, skeleton, facing } = rig
  body.removeFromParent()
  root.name = 'NiceGondo'
  const scale = joints.pelvis.position.y / 0.58
  const index = Object.fromEntries(
    Object.entries(joints).map(([name, b]) => [name, skeleton.bones.indexOf(b)]),
  )
  const slots = {}
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.69 })
  material.name = 'ElectricUbe'
  function draw(fn) {
    const kit = sculpt()
    fn(kit)
    const part = kit.finish('Study')
    part.material.dispose()
    const g = part.geometry
    g.scale(scale, scale, scale)
    paintSkin(g, kit.regions, index, scale, { gloves: false })
    // The separate ankle shaft pivots inside the shoe. Its metal star and trim
    // stay on the shin, avoiding a fold across the small ankle bend zone.
    for (const { role, side, start, end } of kit.regions) {
      if (role !== 'sock') continue
      const shin = index[side === 1 ? 'leftShin' : 'rightShin']
      for (let i = start; i < end; i++) {
        g.attributes.skinIndex.setXYZW(i, shin, 0, 0, 0)
        g.attributes.skinWeight.setXYZW(i, 1, 0, 0, 0)
      }
    }
    return g
  }
  function add(slot, id, ...parts) {
    const g = mergeGeometries(parts)
    for (const part of parts) part.dispose()
    const { color, skinWeight, skinIndex } = g.attributes
    const rgba = new Uint8Array(color.count * 4),
      weights = new Uint16Array(rgba.length)
    for (let i = 0; i < color.count; i++) {
      let sum = 0,
        max = i * 4
      for (let j = 0; j < 4; j++) {
        const k = i * 4 + j
        rgba[k] = j === 3 ? 255 : Math.round(color.array[i * 3 + j] * 255)
        weights[k] = Math.round(skinWeight.array[k] * 65535)
        if (weights[k] > weights[max]) max = k
        sum += weights[k]
        if (!weights[k]) skinIndex.array[k] = 0
      }
      weights[max] += 65535 - sum
    }
    g.setAttribute('color', new Uint8BufferAttribute(rgba, 4, true))
    g.setAttribute('skinWeight', new Uint16BufferAttribute(weights, 4, true))
    const mesh = new SkinnedMesh(g, material)
    mesh.name = id
    mesh.userData.slot = slot
    mesh.castShadow = mesh.receiveShadow = true
    mesh.bind(skeleton, body.bindMatrix)
    slots[id] = mesh
    facing.add(mesh)
  }
  add('body', 'Nice', select(rig, ['arm', 'neck'], { 0xd98854: skin }), draw(portrait), draw(hands))
  add('headwear', 'PlatinumWave', draw(wave))
  add('top', 'ButterflyBolero', draw(bolero))
  add('bottom', 'StageLeggings', draw(leggings))
  add('shoulder', 'StarPin', draw(pin))
  add('hands', 'SilverCuffs', select(rig, ['hand'], { 0xfff6db: silver, 0xec4c22: ice }))
  add(
    'feet',
    'HorseshoeCourts',
    select(rig, ['shoe'], { 0x31233a: ink, 0xfff6db: silver, 0xec4c22: violet, 0xffb01c: plum }),
    draw(heelTrim),
  )
  add('headwear', 'VioletBob', draw(bob))
  add('eyewear', 'CatEyes', draw(frames))
  add('top', 'TrackJacket', draw(track))
  add('bottom', 'SplitSkirt', draw(skirt))
  add('hands', 'RibbonWraps', draw(wraps))
  add('feet', 'StarBoots', select(rig, ['shoe'], { 0x31233a: ink, 0xfff6db: silver }, true), draw(boots))
  dress(slots)
  body.geometry.dispose()
  body.material.dispose()
  root.updateMatrixWorld(true)
  return { root, skeleton, joints, facing, sockets: rig.sockets, slots, body: slots.Nice }
}
