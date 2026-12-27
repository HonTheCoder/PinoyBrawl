import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import model from '../../apps/client/public/assets/characters/base-humanoid.glb?url'
import checks from '../../assets-source/characters/base_humanoid/handoff/asset-checks.json'

const $ = (key) => document.getElementById(key)
async function preview() {
  const response = await fetch(model)
  if (!response.ok) throw new Error('GLB unavailable')
  const bytes = await response.arrayBuffer()
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  if (Array.from(hash, (n) => n.toString(16).padStart(2, '0')).join('') !== checks.handoff.sha256)
    throw new Error('GLB checksum differs from the tested file.')
  const { scene, animations } = await new GLTFLoader().parseAsync(bytes, '')
  const world = new T.Scene()
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true })
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 20)
  camera.position.z = 6
  world.add(new T.HemisphereLight(0xfffaff, 0xffdfd5, 1.5))
  for (const [color, power, x, y, z] of [
    [0xfff1df, 2.14, 3, 5, 4],
    [0xbfe4ff, 1.85, -2, 3, -3],
    [0xe1f4ff, 0.65, -4, 1, 2],
  ]) {
    const lamp = new T.DirectionalLight(color, power)
    lamp.position.set(x, y, z)
    world.add(lamp)
  }
  const stage = $('stage')
  const actors = Array.from({ length: 8 }, () => {
    const actor = clone(scene)
    const mesh = actor.getObjectByName('DraftBody')
    const label = document.createElement('div')
    label.className = 'cell'
    stage.append(label)
    world.add(actor)
    return { actor, mesh, label, mixer: new T.AnimationMixer(actor) }
  })
  for (const key of ['geometry', 'material', 'skeleton']) {
    const count = new Set(actors.map((a) => a.mesh[key])).size
    if (count !== (key === 'skeleton' ? 8 : 1)) throw new Error('Unexpected ' + key + ' sharing')
  }
  stage.append(renderer.domElement)
  let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches
  let count = 0
  function draw() {
    renderer.render(world, camera)
    const { calls, triangles } = renderer.info.render
    $('stats').textContent =
      calls +
      ' draw call' +
      (calls === 1 ? '' : 's') +
      ' · ' +
      triangles.toLocaleString('en-US') +
      ' triangles'
  }
  function layout() {
    const w = stage.clientWidth,
      h = stage.clientHeight
    if (!w || !h) return
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    renderer.setSize(w, h, false)
    const columns = w < 560 ? (count === 3 ? 1 : Math.min(count, 2)) : count === 8 ? 4 : count
    const rows = Math.ceil(count / columns)
    const cellW = w / columns,
      cellH = h / rows
    const scale = Math.min(cellW / 1.78, cellH / 2.28)
    camera.left = -w / (2 * scale)
    camera.right = -camera.left
    camera.top = h / (2 * scale)
    camera.bottom = -camera.top
    camera.updateProjectionMatrix()
    actors.slice(0, count).forEach(({ actor, label }, i) => {
      const col = i % columns,
        row = Math.floor(i / columns)
      const x = col * cellW,
        y = row * cellH
      actor.position.set((x + cellW / 2 - w / 2) / scale, (h / 2 - y - cellH * 0.845) / scale, 0)
      actor.rotation.y = columns === 3 ? [0.32, 0.76, 1.23][col] : 0.54
      Object.assign(label.style, { left: x + 'px', top: y + 'px', width: cellW + 'px', height: cellH + 'px' })
      label.style.setProperty('--shadow', scale * 1.55 + 'px')
    })
    draw()
  }
  function choose() {
    count = Number($('count').value)
    actors.forEach(({ actor, mixer, label }, i) => {
      mixer.stopAllAction()
      actor.visible = i < count
      label.style.display = actor.visible ? 'flex' : 'none'
      if (!actor.visible) return
      const clip = animations.find((a) => a.name === $('mode').value) ?? animations[i % animations.length]
      mixer.clipAction(clip).reset().play()
      mixer.setTime(((i * 0.17) % 1) * clip.duration)
      const detail = document.createElement('span')
      detail.textContent = clip.duration.toFixed(2) + ' s'
      label.replaceChildren(clip.name, detail)
    })
    layout()
  }
  $('mode').onchange = $('count').onchange = choose
  choose()
  new ResizeObserver(layout).observe(stage)
  const timer = new T.Timer()
  timer.connect(document)
  function playback() {
    $('pause').textContent = playing ? 'Pause' : 'Play'
    timer.reset()
    renderer.setAnimationLoop(
      playing
        ? (time) => {
            timer.update(time)
            for (let i = 0; i < count; i++) actors[i].mixer.update(timer.getDelta())
            draw()
          }
        : null,
    )
  }
  $('pause').onclick = () => {
    playing = !playing
    playback()
  }
  playback()
  $('pause').disabled = false
  $('download').href = model
  $('download').hidden = false
  $('status').textContent =
    'Verified GLB · ' +
    (bytes.byteLength / 1024).toFixed(1) +
    ' KiB · ' +
    checks.bones +
    ' bones · ' +
    animations.length +
    ' in-place loops'
}
preview().catch((e) => {
  $('status').textContent = e.message
  console.error(e)
})
