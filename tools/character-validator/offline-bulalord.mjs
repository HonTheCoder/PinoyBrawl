import { build } from 'vite'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
const at = (p) => fileURLToPath(new URL(p, import.meta.url))
const bundle = await build({
  root: at('.'),
  configFile: false,
  publicDir: false,
  logLevel: 'warn',
  build: {
    lib: { entry: at('./bulalord.mjs'), name: 'Bulalord', formats: ['iife'] },
    write: false,
    minify: true,
  },
})
const script = [bundle].flat()[0].output[0].code
assert(script.match(/;base64,/g)?.length >= 4)
const license = await readFile(at('../../node_modules/three/LICENSE'), 'utf8')
const html = (await readFile(at('./bulalord.html'), 'utf8')).replace(
  '<script type="module" src="./bulalord.mjs"></script>',
  () => '<!--' + license + '--><script>' + script.replace(/<\/script/gi, '<\\/script') + '</script>',
)
assert(!html.includes('src="./bulalord.mjs"'))
await writeFile(process.argv[2], html)
