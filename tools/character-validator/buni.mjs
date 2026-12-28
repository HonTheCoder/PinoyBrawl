import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { wardrobe, defaultKit, dress, choices } from '../../assets-source/characters/buni_fouler/wardrobe.mjs'
import { colors } from '../../assets-source/characters/buni_fouler/palette.mjs'
import { overlayFor } from './overlay.mjs'
import heroURL from '../../apps/client/public/assets/characters/buni-fouler/buni-fouler.glb?url'
import optionURL from '../../apps/client/public/assets/characters/buni-fouler/buni-options.glb?url'
import actionURL from '../../apps/client/public/assets/animations/base-actions.glb?url'
import transitionURL from './transitions.glb?url'
import report from '../../assets-source/characters/buni_fouler/checks.json'

const $ = (id) => document.getElementById(id)
const getAll = (s) => Array.from(document.querySelectorAll(s))
const labels = {
  headwear: ['Hair', 'Swept bun', 'Side bob'],
  eyewear: ['Eyewear', 'Off', 'Sunnies'],
  top: ['Top', 'Buko tee', 'Jersey'],
  bottom: ['Shorts', 'Pambahay', 'Track'],
  hands: ['Wrists', 'Bands', 'Beads'],
  feet: ['Footwear', 'High-tops', 'Slip-ons'],
  shoulder: ['Shoulder', 'Bloom', 'Off'],
}
const loops = [
  'BuniSway',
  'BuniSideLeft',
  'BuniSideRight',
  'BuniHipDance',
  'BuniWalk',
  'BuniRun',
  'Idle',
  'Walk',
  'Run',
  'Sprint',
  'Carry',
  'AirborneFall',
  'LedgeHang',
]
const title = (s) =>
  s
    .replace('Buni', 'Buni ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace('_', ' · ')
function fail(error) {
  $('status').hidden = false
  $('status').textContent = error.message
  console.error(error)
}
function button(text, handler, parent) {
  const b = document.createElement('button')
  b.textContent = text
  b.onclick = handler
  parent.append(b)
  return b
}
const press = (b, v) => b.setAttribute('aria-pressed', String(v))
const parse = (bytes) => new GLTFLoader().parseAsync(bytes, '')
async function verified(url, name) {
  const r = await fetch(url)
  const data = await r.arrayBuffer()
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  if (
    !r.ok ||
    Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('') !== report.hashes[name + '.glb']
  )
    throw Error('Check the saved export for ' + name)
  return data
}
async function start() {
  const buffers = await Promise.all([
    verified(heroURL, 'buni-fouler'),
    verified(optionURL, 'buni-options'),
    verified(actionURL, 'base-actions'),
    verified(transitionURL, 'transitions'),
  ])
  const [hero, extras, actions, transitions] = await Promise.all(buffers.map(parse))
  const slots = wardrobe(hero.scene, extras.scene)
  const active = { ...defaultKit }
  let team = 'Mango'
  const all = [...hero.animations, ...actions.animations, ...transitions.animations]
  const groups = {
    'Buni specials': hero.animations.slice(3),
    'Shared movement': hero.animations.slice(0, 3),
    'Shared actions': actions.animations,
    'Transition studies': transitions.animations,
  }
  for (const [name, clips] of Object.entries(groups)) {
    const group = document.createElement('optgroup')
    group.label = name
    for (const clip of clips) group.append(new Option(title(clip.name), clip.name))
    $('clip').append(group)
  }
  const stage = $('stage')
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true })
  renderer.setPixelRatio(Math.min(2, devicePixelRatio))
  stage.append(renderer.domElement)
  const world = new T.Scene()
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 30)
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enablePan = false
  controls.minZoom = 0.67
  controls.maxZoom = 3
  controls.target.set(0, 0.87, 0)
  controls.maxPolarAngle = Math.PI / 2
  const joints = Object.fromEntries(slots.Buni.skeleton.bones.map((b) => [b.name.slice(6), b]))
  const helper = overlayFor({
    joints,
    sockets: {
      left: hero.scene.getObjectByName('LeftHandAnchor'),
      right: hero.scene.getObjectByName('RightHandAnchor'),
    },
  })
  world.add(hero.scene, helper.overlay, new T.HemisphereLight(0xfff6ef, 0xf3c5b7, 1.72))
  for (const [c, p, x, y, z] of [
    [0xffeedc, 2.31, -3, 5, 4],
    [0xffdda3, 2.65, 2, 3, -3],
    [0xd1e6ff, 1.06, 4, 1, 2],
  ]) {
    const light = new T.DirectionalLight(c, p)
    light.position.set(x, y, z)
    world.add(light)
  }
  const texture = document.createElement('canvas')
  texture.width = texture.height = 128
  const ctx = texture.getContext('2d'),
    g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  g.addColorStop(0, '#321232d9')
  g.addColorStop(1, '#60272900')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  const map = new T.CanvasTexture(texture)
  function shadow(w, d, opacity) {
    const mesh = new T.Mesh(
      new T.PlaneGeometry(w, d),
      new T.MeshBasicMaterial({ map, transparent: true, opacity, depthWrite: false }),
    )
    mesh.rotation.x = -Math.PI / 2
    world.add(mesh)
    return mesh
  }
  shadow(2.05, 1.14, 0.38)
  const shadows = [shadow(0.6, 0.69, 0.74), shadow(0.6, 0.69, 0.74)]
  const mixer = new T.AnimationMixer(hero.scene)
  let action,
    clip,
    t = 0,
    running = false,
    last = 0
  const silhouette = new T.MeshBasicMaterial({ color: 0x22172c })
  const surface = slots.Buni.material
  let flat = false,
    far = false
  $('flat').onclick = () => {
    flat = !flat
    press($('flat'), flat)
    stage.classList.toggle('flat', flat)
    for (const mesh of Object.values(slots)) mesh.material = flat ? silhouette : surface
    draw()
  }
  $('scaleView').onclick = () => {
    far = !far
    press($('scaleView'), far)
    resize()
  }
  const draw = () => renderer.render(world, camera)
  const buttons = getAll('[data-angle]')
  function cameraAt(b) {
    const a = Number(b.dataset.angle)
    camera.position.set(Math.sin(a) * 6, 1.81, Math.cos(a) * 6)
    camera.zoom = 1
    camera.updateProjectionMatrix()
    controls.update()
    buttons.forEach((x) => press(x, b === x))
    draw()
  }
  buttons.forEach((b) => (b.onclick = () => cameraAt(b)))
  $('resetview').onclick = () => {
    if (far) $('scaleView').click()
    if (flat) $('flat').click()
    cameraAt(buttons[0])
  }
  controls.addEventListener('start', () => buttons.forEach((b) => press(b, false)))
  controls.addEventListener('change', draw)
  function resize() {
    const w = stage.clientWidth,
      h = stage.clientHeight
    const unit = Math.min((h - 110) / 2.06, w / 1.93, far ? 90 : Infinity)
    const cx = w * (w > 520 ? 0.55 : 0.53)
    camera.left = -cx / unit
    camera.right = (w - cx) / unit
    camera.top = (h / 2 + 20) / unit
    camera.bottom = (-h / 2 + 20) / unit
    camera.updateProjectionMatrix()
    renderer.setSize(w, h, false)
    draw()
  }
  new ResizeObserver(resize).observe(stage)
  function pose() {
    action.paused = false
    action.time = t
    mixer.update(0)
    hero.scene.updateMatrixWorld(true)
    if (helper.overlay.visible) helper.refresh()
    for (const [i, foot] of [joints.leftFoot, joints.rightFoot].entries()) {
      const m = shadows[i]
      foot.getWorldPosition(m.position)
      m.material.opacity = 0.8 * Math.exp(-Math.max(0, m.position.y - 0.145) * 16)
      m.position.y = 0.001
      m.position.z += 0.045
    }
    $('clock').textContent = t.toFixed(2) + ' / ' + clip.duration.toFixed(2)
    $('time').value = t / clip.duration
    draw()
  }
  function pause() {
    running = false
    renderer.setAnimationLoop(null)
    $('play').textContent = '▶'
    $('play').setAttribute('aria-label', 'Play')
  }
  function play() {
    if (t >= clip.duration) t = 0
    running = true
    last = performance.now()
    $('play').textContent = 'Ⅱ'
    $('play').setAttribute('aria-label', 'Pause')
    renderer.setAnimationLoop((now) => {
      t += Math.max(0, (now - last) / 1000) * Number($('speed').value)
      last = now
      if (t >= clip.duration) {
        if (loops.includes(clip.name)) t %= clip.duration
        else {
          t = clip.duration
          pause()
        }
      }
      pose()
    })
  }
  function select() {
    pause()
    mixer.stopAllAction()
    clip = all.find((c) => c.name === $('clip').value)
    action = mixer.clipAction(clip).setLoop(T.LoopOnce, 1)
    action.clampWhenFinished = true
    action.reset().play()
    t = 0
    pose()
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) play()
  }
  $('clip').onchange = select
  $('time').oninput = () => {
    pause()
    t = $('time').valueAsNumber * clip.duration
    pose()
  }
  $('play').onclick = () => (running ? pause() : play())
  $('bones').onclick = () => {
    helper.overlay.visible = !helper.overlay.visible
    press($('bones'), helper.overlay.visible)
    pose()
  }
  function refresh() {
    dress(slots, active, team)
    getAll('[data-slot]').forEach((b) => press(b, active[b.dataset.slot] === (b.dataset.value || null)))
    getAll('[data-team]').forEach((b) => press(b, b.dataset.team === team))
    $('team').textContent = team
    const pieces = Object.values(slots).filter((m) => m.visible)
    const tris = pieces.reduce((sum, m) => sum + m.geometry.index.count / 3, 0)
    $('stats').textContent = tris.toLocaleString('en') + ' tris · ' + pieces.length + ' parts'
    draw()
  }
  for (const [name, list] of Object.entries(colors)) {
    const b = button(
      '',
      () => {
        team = name
        refresh()
      },
      $('colors'),
    )
    b.dataset.team = name
    b.title = name
    b.setAttribute('aria-label', name)
    const [a, d, c] = list.map((n) => '#' + n.toString(16).padStart(6, '0'))
    b.style.background = 'linear-gradient(115deg,' + a + ' 47%,' + d + ' 48% 78%,' + c + ' 79%)'
  }
  for (const [id, [slot, ...options]] of Object.entries(labels)) {
    const row = document.createElement('div')
    row.className = 'row'
    const name = document.createElement('strong')
    name.textContent = slot
    const pair = document.createElement('div')
    pair.setAttribute('role', 'group')
    pair.setAttribute('aria-label', slot)
    options.forEach((text, i) => {
      const value = choices[id][i]
      const b = button(
        text,
        () => {
          active[id] = value
          refresh()
        },
        pair,
      )
      b.dataset.slot = id
      b.dataset.value = value ?? ''
    })
    row.append(name, pair)
    $('slots').append(row)
  }
  $('reset').onclick = () => {
    Object.assign(active, defaultKit)
    team = 'Mango'
    refresh()
  }
  $('download').href = heroURL
  $('download').hidden = false
  $('save').onclick = async () => {
    const current = { ...active },
      color = team
    $('save').disabled = true
    try {
      // Reopen pristine bind data so the current scrub position cannot leak into the GLB.
      const [fresh, kit] = await Promise.all(buffers.slice(0, 2).map(parse))
      const selected = wardrobe(fresh.scene, kit.scene)
      dress(selected, current, color)
      const scene = new T.Scene()
      scene.add(...fresh.scene.children.slice())
      scene.updateMatrixWorld(true)
      const data = await new GLTFExporter().parseAsync(scene, {
        animations: all,
        binary: true,
        onlyVisible: true,
      })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([data], { type: 'model/gltf-binary' }))
      a.download = 'Buni-' + color + '.glb'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 30000)
    } catch (error) {
      fail(error)
    } finally {
      $('save').disabled = false
    }
  }
  $('status').hidden = true
  $('play').disabled = $('save').disabled = false
  resize()
  cameraAt(buttons[0])
  refresh()
  select()
}
start().catch(fail)
