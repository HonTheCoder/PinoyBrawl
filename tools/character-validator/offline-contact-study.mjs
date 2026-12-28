import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
const at = (p) => fileURLToPath(new URL(p, import.meta.url))
const output = process.argv[2]
assert(output?.endsWith('.html'))
const bundle = await build({
  root: at('.'),
  configFile: false,
  publicDir: false,
  logLevel: 'warn',
  build: {
    lib: { entry: at('./study-view.mjs'), name: 'ContactReview', formats: ['iife'] },
    write: false,
    minify: true,
  },
})
const [{ output: files }] = [bundle].flat()
assert.equal(files.length, 1)
const script = files[0].code
assert(script.includes(';base64,'))
const license = await readFile(at('../../node_modules/three/LICENSE'), 'utf8')
const html = (await readFile(at('./study-view.html'), 'utf8'))
  .replace('</head>', () => '<!--\n' + license + '\n--></head>')
  .replace(
    '<script type="module" src="./study-view.mjs"></script>',
    () => '<script>' + script.replace(/<\/script/gi, '<\\/script') + '</script>',
  )
assert(!html.includes('src="./study-view.mjs"'))
await writeFile(output, html, { flag: 'wx' })
