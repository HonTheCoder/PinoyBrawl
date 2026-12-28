// Build the developer handoff in a new directory outside public assets.
// Usage: node tools/character-validator/pack-roster.mjs <handoff-folder>
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { Scene } from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { makeFighter } from '../../assets-source/characters/nice_gondo/fighter.mjs'
import { signatures } from '../../assets-source/characters/nice_gondo/signatures.mjs'

assert(process.argv[2], 'Pass the handoff directory')
const dest = resolve(process.argv[2])
const at = (p) => fileURLToPath(new URL(p, import.meta.url))
const source = at('../../apps/client/public/assets/')
const archive = {}
const stage = (key, bytes) => {
  archive[key] = bytes
}
const sha = (b) => createHash('sha256').update(b).digest('hex')
const parse = async (bytes) => new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
const core = await readFile(resolve(source, 'characters/base-humanoid.glb'))
const approved = await readFile(at('../../assets-source/characters/base_humanoid/rig/approved-rig.json'))
assert.equal(sha(core), JSON.parse(approved).sha256)
stage('assets/characters/base-humanoid.glb', core)
stage('docs/approved-rig.json', approved)
for (const [name, where] of [
  ['base-actions', resolve(source, 'animations/base-actions.glb')],
  ['transitions', at('./transitions.glb')],
]) {
  const bytes = await readFile(where)
  const metadata = await readFile(at(name === 'base-actions' ? './actions.json' : './transitions.json'))
  assert.equal(sha(bytes), JSON.parse(metadata).sha256)
  stage('assets/animations/' + name + '.glb', bytes)
  stage('reports/' + name + '.json', metadata)
}
for (const name of ['nani-pakyaw', 'buni-fouler', 'bulalord']) {
  const dir = 'characters/' + name + '/'
  const check = JSON.parse(
    await readFile(at('../../assets-source/characters/' + name.replace('-', '_') + '/checks.json')),
  )
  for (const file of [name + '.glb', name.split('-')[0] + '-options.glb']) {
    const data = await readFile(resolve(source, dir + file))
    assert.equal(sha(data), check.hashes[file])
    stage('assets/' + dir + file, data)
  }
}
// Nice's review export contains the shared packs. Build from the same neutral
// source with only Idle/Walk/Run and the four performances for the modular set.
globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer()
    this.onloadend()
  }
}
const rig = makeFighter()
const base = (await parse(core)).animations
const animations = [...base, ...signatures(rig, base)]
const scene = new Scene()
scene.add(rig.root, ...Object.values(rig.slots))
for (const socket of Object.values(rig.sockets)) socket.userData.role = 'handSocket'
for (const options of [false, true]) {
  if (options) for (const m of Object.values(rig.slots)) m.visible = !m.visible
  const bytes = Buffer.from(
    await new GLTFExporter().parseAsync(scene, {
      binary: true,
      onlyVisible: true,
      animations: options ? [] : animations,
    }),
  )
  const file = options ? 'nice-options' : 'nice-gondo'
  if (options) assert.equal(sha(bytes), '6b7d72c4023024aa8051287bd81a6eae8ea9af18e599aa6998adfd0d648c4d8e')
  stage('assets/characters/nice-gondo/' + file + '.glb', bytes)
}
for (const [path, bytes] of Object.entries(archive)) {
  if (path.endsWith('.glb')) {
    const published = await readFile(resolve(source, path.slice('assets/'.length)))
    assert(bytes.equals(published), path + ' differs from the public asset')
  }
  const file = resolve(dest, path)
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, bytes, { flag: 'wx' })
  console.log(path, bytes.length, sha(bytes))
}
