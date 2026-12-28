import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { Scene } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { makeFighter } from '../../assets-source/characters/bulalord/fighter.mjs'
import { signatures } from '../../assets-source/characters/bulalord/signatures.mjs'
const at = (path) => fileURLToPath(new URL(path, import.meta.url))
const assets = at('../../apps/client/public/assets/')
const folder = resolve(assets, 'characters/bulalord')
const sha = (data) => createHash('sha256').update(data).digest('hex')
const lock = JSON.parse(
  await readFile(at('../../assets-source/characters/base_humanoid/rig/approved-rig.json')),
)
const loader = new GLTFLoader()
async function clips(file, hash) {
  const data = await readFile(resolve(assets, file + '.glb'))
  if (hash) assert.equal(sha(data), hash)
  return (await loader.parseAsync(Uint8Array.from(data).buffer, '')).animations
}
const base = await clips('characters/base-humanoid', lock.sha256)
const rig = makeFighter()
const main = [
  ...base,
  ...signatures(
    rig,
    base.find((c) => c.name === 'Idle'),
  ),
]
const scene = new Scene()
scene.add(rig.root, ...Object.values(rig.slots))
for (const socket of Object.values(rig.sockets)) socket.userData.role = 'handSocket'
globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer()
    this.onloadend()
  }
}
const defaults = Object.values(rig.slots).filter((m) => m.visible)
async function pack(name, animations, alt = false, review = false) {
  for (const m of Object.values(rig.slots)) m.visible = defaults.includes(m) !== alt
  const bytes = Buffer.from(
    await new GLTFExporter().parseAsync(scene, { binary: true, onlyVisible: true, animations }),
  )
  const path = resolve(review ? process.argv[2] : folder, name + '.glb')
  if (review || process.argv.includes('--write')) {
    await mkdir(review ? process.argv[2] : folder, { recursive: true })
    await writeFile(path, bytes)
  } else assert.equal(sha(await readFile(path)), sha(bytes))
  console.log(name, animations.length, bytes.length, sha(bytes))
}
await pack('bulalord', main)
await pack('bulalord-options', [], true)
if (process.argv[2] && !process.argv[2].startsWith('--')) {
  const all = [
    ...main,
    ...(await clips('animations/base-actions')),
    ...(await clips('animations/transitions')),
  ]
  assert.equal(new Set(all.map((c) => c.name)).size, 33)
  await pack('Bulalord-33', all, false, true)
}
