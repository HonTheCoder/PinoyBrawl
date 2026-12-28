import { readFile, writeFile, mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { Scene } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { makeFighter } from '../../assets-source/characters/nani_pakyaw/fighter.mjs'
import { signatures } from '../../assets-source/characters/nani_pakyaw/signatures.mjs'
import { defaultKit, alternates } from '../../assets-source/characters/nani_pakyaw/wardrobe.mjs'
const file = (p) => new URL(p, import.meta.url)
const path = '../../apps/client/public/assets/characters/nani-pakyaw/'
const sha = (b) => createHash('sha256').update(b).digest('hex')
const buf = await readFile(file('../../apps/client/public/assets/characters/base-humanoid.glb'))
const lock = JSON.parse(
  await readFile(file('../../assets-source/characters/base_humanoid/rig/approved-rig.json')),
)
assert.equal(sha(buf), lock.sha256)
const base = await new GLTFLoader().parseAsync(Uint8Array.from(buf).buffer, '')
const rig = makeFighter()
const scene = new Scene()
scene.add(rig.root, ...Object.values(rig.slots))
for (const node of Object.values(rig.sockets)) node.userData.role = 'handSocket'
const clips = [
  ...base.animations,
  ...signatures(
    rig,
    base.animations.find((c) => c.name === 'Idle'),
  ),
]
globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer()
    this.onloadend()
  }
}
for (const [name, selection, animations] of [
  ['nani-pakyaw', defaultKit, clips],
  ['nani-options', alternates, []],
]) {
  for (const m of Object.values(rig.slots)) m.visible = selection[m.userData.slot] === m.name
  const bytes = Buffer.from(
    await new GLTFExporter().parseAsync(scene, { binary: true, animations, onlyVisible: true }),
  )
  const url = file(path + name + '.glb')
  if (process.argv.includes('--write')) {
    await mkdir(file(path), { recursive: true })
    await writeFile(url, bytes)
  } else assert.equal(sha(await readFile(url)), sha(bytes))
  console.log(name, bytes.length, sha(bytes))
}
