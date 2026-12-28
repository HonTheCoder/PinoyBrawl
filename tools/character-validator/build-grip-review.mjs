import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { build } from 'vite'
const at = (p) => fileURLToPath(new URL(p, import.meta.url))
const [dir, out] = process.argv.slice(2)
const tests = JSON.parse(await readFile(resolve(out, 'environment.json'))).results
const roster = JSON.parse(await readFile(resolve(dir, 'reports/roster.json')))
const blobs = {}
for (const f of roster.fighters) blobs[f.id] = (await readFile(resolve(dir, f.mainFile))).toString('base64')
blobs.actions = (await readFile(resolve(dir, 'assets/animations/base-actions.glb'))).toString('base64')
for (const r of tests[0].anchors.filter((r) => r.side === 'Left'))
  blobs[r.weapon] = (
    await readFile(at('../../apps/client/public/assets/props/' + r.weapon + '.glb'))
  ).toString('base64')
const bundles = await build({
  root: at('.'),
  configFile: false,
  publicDir: false,
  logLevel: 'warn',
  build: {
    lib: { entry: at('./grip-review.mjs'), name: 'GripReview', formats: ['iife'] },
    write: false,
    minify: true,
  },
})
const [{ output }] = [bundles].flat()
const license = await readFile(at('../../node_modules/three/LICENSE'), 'utf8')
const html = (await readFile(at('./grip-review.html'), 'utf8')).replace(
  '</body>',
  () =>
    '<!--' +
    license +
    '--><script type="application/json" id="assets">' +
    JSON.stringify({ blobs, tests }) +
    '</script><script>' +
    output[0].code.replace(/<\/script/gi, '<\\/script') +
    '</script></body>',
)
await writeFile(resolve(out, 'Grip-Review.html'), html)
