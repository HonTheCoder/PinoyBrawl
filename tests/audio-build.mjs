// Run after npm run build. These files are the four reviewed production
// instrumentals. Workstation imports must never become distribution assets.
import { readdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

const root = resolve('dist')
const files = await readdir(root, { recursive: true })
const media = files.filter(f => /\.(mp3|wav|mp4|ogg|opus|flac|m4a|aac|webm)$/i.test(f))
const allowed = ['Kampana','Kendeng','Kislap','Sabaw']
assert.equal(media.length,allowed.length)
for (const name of allowed) {
  const file = media.find(f => f.includes(name + '-'))
  assert(file, 'Missing victory theme ' + name)
  const shipped = await readFile(resolve(root,file))
  const source = await readFile(resolve('src/assets/audio', name + '.mp3'))
  assert(shipped.equals(source), 'Track changed ' + file)
}
for (const file of files.filter(f => /\.(js|css|html)$/.test(f))) {
  const text = await readFile(resolve(root,file),'utf8')
  assert(!/local-sounds\/|reactions\.mp3|bulalo\.mp3|panalo\.mp3|data:audio\//.test(text), file)
}
console.log('PASS four original instrumentals, no soundboard routes or inline audio in dist')
