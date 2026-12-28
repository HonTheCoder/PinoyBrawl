// Package a static, self-contained copy for review on another computer.
import { build } from 'vite'
import { fileURLToPath } from 'node:url'
import { readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const destination = process.argv[2]
assert(destination?.endsWith('.html'), 'Provide a new .html output path.')
const at = (relative) => fileURLToPath(new URL(relative, import.meta.url))
const read = (path) => readFile(at(path), 'utf8')
const bundles = await build({
  root: at('.'),
  configFile: false,
  publicDir: false,
  logLevel: 'warn',
  build: {
    lib: { entry: at('./actions.mjs'), name: 'BrawlActions', formats: ['iife'] },
    write: false,
    minify: true,
  },
})
const [{ output }] = [bundles].flat()
assert.equal(output.length, 1)
const script = output[0].code
assert.equal(script.match(/;base64,/g)?.length >= 2, true, 'Missing inline GLBs')
const css = (await read('gait.css')) + '\n' + (await read('actions.css'))
const license = await read('../../node_modules/three/LICENSE')
const html = (await read('actions.html'))
  .replace(/<link rel="stylesheet".*?\/>/g, '')
  .replace('</head>', () => '<!--\n' + license + '\n-->\n<style>' + css + '</style></head>')
  .replace(
    /<div><a href=".\/handoff.html".*?<\/div>/,
    '<div><a id="baseDownload" download="base-humanoid.glb">Download base GLB</a></div>',
  )
  .replace(
    '<script type="module" src="./actions.mjs"></script>',
    () => '<script>' + script.replace(/<\/script/gi, '<\\/script') + '</script>',
  )
assert(html.includes('id="baseDownload"') && !html.includes('src="./actions.mjs"'))
await writeFile(destination, html, { flag: 'wx' })
console.log('Saved offline studio', destination)
