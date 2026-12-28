// Export review copies outside the game. No edits to the shared animations or runtime assets.
import { createHash } from 'node:crypto'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import {
  defaultKit,
  alternateKit,
  wardrobe,
  dress,
  choices,
  palettes,
} from '../../assets-source/characters/nice_gondo/wardrobe.mjs'
import { signatures } from '../../assets-source/characters/nice_gondo/signatures.mjs'
import { build } from 'vite'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { Scene } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { makeFighter } from '../../assets-source/characters/nice_gondo/fighter.mjs'

const out = process.argv[2]
assert(out, 'Pass a review folder')
const at = (p) => fileURLToPath(new URL(p, import.meta.url))
const parse = (bytes) => new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
const assets = '../../apps/client/public/assets/'
const packs = await Promise.all(
  [assets + 'characters/base-humanoid.glb', assets + 'animations/base-actions.glb', './transitions.glb'].map(
    async (p) => parse(await readFile(at(p))),
  ),
)
const animations = packs.flatMap((pack) => pack.animations)
assert.equal(animations.length, 32)
const rig = makeFighter()
const { root, slots, sockets } = rig
const newClips = signatures(rig, animations)
const allClips = [...animations, ...newClips]
assert.equal(new Set(allClips.map((clip) => clip.name)).size, 36)
const scene = new Scene()
scene.add(root, ...Object.values(slots))
for (const node of Object.values(sockets)) node.userData.role = 'handSocket'
globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer()
    this.onloadend()
  }
}
const data = (clips) =>
  clips.map((c) => [c.name, c.tracks.map((t) => [t.name, t.getInterpolation(), t.times, t.values])])
const lock = JSON.parse(
  await readFile(at('../../assets-source/characters/base_humanoid/rig/approved-rig.json')),
)

const library = {}
const exportsToWrite = {}
const plan = [
  ['Nice-Gondo', defaultKit, 'Electric Ube'],
  ['Nice-Options', null, 'Electric Ube'],
  ['Santan', alternateKit, 'Santan'],
  ['Manila-Bay', { ...defaultKit, eyewear: 'CatEyes', top: 'TrackJacket', feet: 'StarBoots' }, 'Manila Bay'],
  ['Calamansi', { ...alternateKit, eyewear: null, top: 'ButterflyBolero', shoulder: 'StarPin' }, 'Calamansi'],
]
const hash = (buf) => createHash('sha256').update(buf).digest('hex')
for (const [label, kit, palette] of plan) {
  dress(slots, kit || defaultKit, palette)
  if (!kit) for (const item of Object.values(slots)) item.visible = !item.visible
  const visible = Object.keys(slots).filter((id) => slots[id].visible)
  const reference = {
    'Nice-Gondo': '007c50a9cca53e08f43010aaffea39e8c795af41ee82621b43bc91a27bc3deef',
    'Nice-Options': '6b7d72c4023024aa8051287bd81a6eae8ea9af18e599aa6998adfd0d648c4d8e',
    Santan: '71e880f4e6f188d79ac8c7c12044f3a4af9908c08fcf7c8a494c190616b9c755',
    'Manila-Bay': 'a39382953b1f92023cc27dc145e4161f675b4becc68f7a41675219b719145577',
    Calamansi: '34eca724393a9d54088b0d1c6c4f722af43fd17e1d04b4575dbc529f3d41d64e',
  }
  const previous = Buffer.from(
    await new GLTFExporter().parseAsync(scene, {
      binary: true,
      animations: kit ? animations : [],
      onlyVisible: true,
    }),
  )
  assert.equal(hash(previous), reference[label], 'Phase 13.2 changed for ' + label)
  const tracks = kit ? allClips : []
  const bytes = Buffer.from(
    await new GLTFExporter().parseAsync(scene, { binary: true, animations: tracks, onlyVisible: true }),
  )
  const copy = await parse(bytes)
  assert.deepEqual(data(copy.animations), data(tracks))
  if (kit) {
    const old = await parse(previous)
    assert.deepEqual(data(copy.animations.slice(0, 32)), data(old.animations))
    for (const id of visible) {
      const before = old.scene.getObjectByName(id).geometry
      const after = copy.scene.getObjectByName(id).geometry
      assert.deepEqual(before.index.array, after.index.array)
      for (const [key, attr] of Object.entries(before.attributes))
        assert.deepEqual(attr.array, after.attributes[key].array)
    }
  }
  for (const spec of [...lock.bones, ...lock.sockets]) {
    const node = copy.scene.getObjectByName(spec.name)
    assert.equal(node.parent.name, spec.parent)
    assert.deepEqual(node.position.toArray(), spec.xyz)
    assert.deepEqual(node.quaternion.toArray(), spec.xyzw)
    assert.deepEqual(node.scale.toArray(), spec.scale)
  }
  for (const name of visible) {
    const item = copy.scene.getObjectByName(name)
    assert.deepEqual(
      item.skeleton.boneInverses,
      packs[0].scene.getObjectByName('DraftBody').skeleton.boneInverses,
    )
    assert.deepEqual(
      item.skeleton.bones.map((b) => b.name),
      lock.bones.map((b) => b.name),
    )
  }

  const found = []
  copy.scene.traverse((m) => {
    if (!m.isSkinnedMesh) return
    found.push(m.name)
    assert.deepEqual(m.geometry.attributes.color.array, slots[m.name].geometry.attributes.color.array)
    assert.equal(m.userData.slot, slots[m.name].userData.slot)
  })
  assert.deepEqual(found.sort(), visible.sort())
  library[label] = copy.scene
  exportsToWrite[label + '.glb'] = bytes
}
// Prove reloaded option meshes share one skeleton but never recolor another player.
const pair = () => wardrobe(clone(library['Nice-Gondo']), clone(library['Nice-Options']))
const first = pair(),
  second = pair()
assert.notEqual(first.Nice.skeleton.bones[0], second.Nice.skeleton.bones[0])
const fingerprint = (pieces) => {
  const h = createHash('sha256')
  for (const id of Object.keys(pieces).sort())
    if (pieces[id].visible) h.update(id).update(pieces[id].geometry.attributes.color.array)
  return h.digest('hex')
}
const original = fingerprint(second)
const combinations = new Set()
for (let mask = 0; mask < 128; mask++) {
  const kit = { ...defaultKit }
  Object.keys(kit)
    .slice(1)
    .forEach((key, i) => (kit[key] = choices[key][(mask >> i) & 1]))
  for (const name of Object.keys(palettes)) {
    dress(first, kit, name)
    dress(slots, kit, name)
    assert.equal(fingerprint(first), fingerprint(slots))
    assert.equal(fingerprint(second), original)
    combinations.add(fingerprint(first))
  }
}
assert.equal(combinations.size, 512)
for (const mesh of Object.values(first)) assert.equal(mesh.skeleton, first.Nice.skeleton)
for (const [name, buffer] of Object.entries(exportsToWrite))
  await writeFile(join(out, name), buffer, { flag: 'wx' })
console.log(
  'Verified 512 reloaded looks, duplicate fighters, all Phase 13.2 baseline bytes and all clip tracks.',
)
const result = await build({
  root: at('.'),
  configFile: false,
  publicDir: false,
  logLevel: 'warn',
  build: {
    lib: { entry: at('./nice.mjs'), name: 'NiceStudio', formats: ['iife'] },
    write: false,
    minify: true,
  },
})
const [{ output }] = [result].flat()
assert.equal(output.length, 1)
const script = output[0].code
assert((script.match(/;base64,/g) || []).length >= 3)
const license = await readFile(at('../../node_modules/three/LICENSE'), 'utf8')
const html = (await readFile(at('./nice.html'), 'utf8'))
  .replace('</head>', () => '<!--\n' + license + '\n--></head>')
  .replace(
    '<script type="module" src="./nice.mjs"></script>',
    () => '<script>' + script.replace(/<\/script/gi, '<\\/script') + '</script>',
  )
assert(!html.includes('src="./nice.mjs"'))
await writeFile(join(out, 'Nice-Gondo-13.3.html'), html, { flag: 'wx' })
