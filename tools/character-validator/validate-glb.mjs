// Optional independent specification check. Resolve the validator from a
// separate npm prefix so validation never changes the game's dependencies.
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const prefix = process.argv[2]
if (!prefix) throw new Error('Provide the npm prefix containing gltf-validator.')
const validator = createRequire(resolve(prefix, 'package.json'))('gltf-validator')
const actions = process.argv.includes('--actions')
const url = actions ? 'animations/base-actions.glb' : 'characters/base-humanoid.glb'
const file = new URL('../../apps/client/public/assets/' + url, import.meta.url)
const result = await validator.validateBytes(new Uint8Array(await readFile(file)), {
  uri: url.split('/').pop(),
  writeTimestamp: false,
})
console.log('Khronos', validator.version(), result.issues)
assert.equal(result.issues.numErrors, 0)
assert.equal(result.issues.numWarnings, 0)
if (process.argv.includes('--report'))
  await writeFile(
    new URL(
      actions
        ? './khronos-actions.json'
        : '../../assets-source/characters/base_humanoid/handoff/khronos.json',
      import.meta.url,
    ),
    JSON.stringify(result, null, 2) + '\n',
  )
