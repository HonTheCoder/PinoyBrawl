// Reuse the Phase 14.1 viewport with the actual handoff module.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
const at = (p) => fileURLToPath(new URL(p, import.meta.url))
const output = process.argv[2]
assert(output?.endsWith('.html'))
const bundle = await build({
  root: at('..'),
  configFile: false,
  publicDir: false,
  logLevel: 'warn',
  resolve: { alias: { './contact-study.mjs': at('./preview-adapter.mjs') } },
  build: {
    lib: { entry: at('../study-view.mjs'), name: 'Contacts142', formats: ['iife'] },
    write: false,
    minify: true,
  },
})
const [{ output: files }] = [bundle].flat()
assert.equal(files.length, 1)
const js = files[0].code
assert(js.includes('Visual contacts: ') && js.includes(';base64,'))
const license = await readFile(at('../../../node_modules/three/LICENSE'), 'utf8')
const html = (await readFile(at('../study-view.html'), 'utf8'))
  .replace('14.1 &nbsp; / &nbsp; Three.js review', '14.2 &nbsp; / &nbsp; Integration preview')
  .replace('</head>', () => '<!--\n' + license + '\n--></head>')
  .replace(
    '<script type="module" src="./study-view.mjs"></script>',
    () => '<script>' + js.replace(/<\/script/gi, '<\\/script') + '</script>',
  )
assert(!html.includes('src="./study-view.mjs"'))
await writeFile(output, html, { flag: 'wx' })
