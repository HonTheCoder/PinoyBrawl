import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { createDraftHumanoid } from '../../assets-source/characters/base_humanoid/rig/draft-rig.mjs'
import { createRun } from '../../assets-source/characters/base_humanoid/animations/run.mjs'
import { createWalk } from '../../assets-source/characters/base_humanoid/animations/walk.mjs'
import { createIdle } from '../../assets-source/characters/base_humanoid/animations/idle.mjs'
import { poseDraft } from './pose.mjs'
import { overlayFor } from './overlay.mjs'

const $ = (selector) => document.querySelector(selector)
const stage = $('#stage')
const renderer = new T.WebGLRenderer({ antialias: true, alpha: true })
stage.append(renderer.domElement)
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
renderer.shadowMap.enabled = true
renderer.shadowMap.type = T.PCFShadowMap
const world = new T.Scene()
const rig = createDraftHumanoid()
const clips = [createIdle(rig), createWalk(rig), createRun(rig)]
const mixer = new T.AnimationMixer(rig.root)
let action = null,
  playing = false
const { root: model, body } = rig
const { overlay, refresh } = overlayFor(rig)
world.add(model, overlay)
const material = body.material
const originalColors = body.geometry.attributes.color
const heat = originalColors.clone()
const weights = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, emissive: 0x080c18 })
const ramp = [0x27344d, 0x1176d6, 0x20d5b4, 0xffdf4d, 0xf23e27].map((c) => new T.Color(c))

// Visualize the exported skin attributes on both sides. No change to the
// model's material or saved colors when switching back to ordinary shading.
function paintMap() {
  const { skinWeight, skinIndex } = body.geometry.attributes
  const targets = ['left', 'right'].map((side) =>
    rig.skeleton.bones.indexOf(rig.joints[side + $('#joint').value]),
  )
  const color = new T.Color()
  for (let i = 0; i < heat.count; i++) {
    let total = 0
    for (let slot = 0; slot < 4; slot++) {
      if (targets.includes(skinIndex.getComponent(i, slot))) total += skinWeight.getComponent(i, slot)
    }
    const x = T.MathUtils.clamp(total, 0, 1) * (ramp.length - 1)
    const stop = Math.min(Math.floor(x), ramp.length - 2)
    color.lerpColors(ramp[stop], ramp[stop + 1], x - stop)
    heat.setXYZ(i, color.r, color.g, color.b)
  }
  heat.needsUpdate = true
  dirty = true
}
$('#joint').onchange = paintMap
const clay = new T.MeshStandardMaterial({ color: 0x9ca9c1, roughness: 0.82 })
const wire = new T.MeshBasicMaterial({ color: 0x233554, wireframe: true })
const size = new T.Box3().setFromObject(model, true).getSize(new T.Vector3())
$('#scale').textContent = size.y.toFixed(2) + ' m · Test axes Y up / +Z front'
$('#metrics').textContent =
  (body.geometry.index.count / 3).toLocaleString('en-US') +
  ' triangles · ' +
  rig.skeleton.bones.length +
  ' bones'

function lamp(color, strength, x, y, z) {
  const light = new T.DirectionalLight(color, strength)
  light.position.set(x, y, z)
  world.add(light)
  return light
}
world.add(new T.HemisphereLight(0xfffaff, 0xffdfd5, 1.55))
const key = lamp(0xfff1df, 2.14, 3, 5, 4)
key.castShadow = true
key.shadow.mapSize.set(2048, 2048)
Object.assign(key.shadow.camera, { left: -1.6, right: 1.6, bottom: -1.6, top: 2.3, near: 0.1, far: 14 })
key.shadow.camera.updateProjectionMatrix()
key.shadow.normalBias = 0.004
key.shadow.bias = -0.0001
key.shadow.radius = 5
lamp(0xbfe4ff, 1.85, -2, 3, -3)
lamp(0xe1f4ff, 0.65, -4, 1, 2)
const ground = new T.Mesh(
  new T.PlaneGeometry(20, 20),
  new T.ShadowMaterial({ opacity: 0.1, color: 0x273b52 }),
)
ground.rotation.x = -Math.PI / 2
ground.position.y = -0.003
ground.receiveShadow = true
world.add(ground)

// Soft contact under the shoes belongs to the viewer, never the asset.
const tex = document.createElement('canvas')
tex.width = tex.height = 128
const ctx = tex.getContext('2d')
const grad = ctx.createRadialGradient(64, 64, 1, 64, 64, 64)
grad.addColorStop(0, '#253050d0')
grad.addColorStop(0.5, '#25305066')
grad.addColorStop(1, '#25305000')
ctx.fillStyle = grad
ctx.fillRect(0, 0, 128, 128)
const map = new T.CanvasTexture(tex)
function shadow(x, w, d, opacity) {
  const disc = new T.Mesh(
    new T.PlaneGeometry(w, d),
    new T.MeshBasicMaterial({ map, opacity, transparent: true, depthWrite: false }),
  )
  disc.rotation.x = -Math.PI / 2
  disc.position.set(x, -0.001, 0.052)
  world.add(disc)
  return disc
}
shadow(0, 1.6, 0.97, 0.24)
const footShadows = ['left', 'right'].map((side) => ({
  foot: rig.joints[side + 'Foot'],
  disc: shadow(0, 0.5, 0.63, 0.62),
}))
function followFeet() {
  for (const { foot, disc } of footShadows) {
    const mark = foot.localToWorld(new T.Vector3(0, -0.14658, 0.066))
    disc.position.set(mark.x, -0.001, mark.z)
    disc.material.opacity = 0.62 * Math.exp(-Math.max(0, mark.y) * 16)
  }
}

const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 30)
const controls = new OrbitControls(camera, renderer.domElement)
const center = new T.Vector3(0, size.y / 2, 0)
controls.target.copy(center)
controls.enablePan = true
controls.minZoom = 0.65
controls.maxZoom = 3
controls.minPolarAngle = 0.35
controls.maxPolarAngle = Math.PI / 2
controls.autoRotateSpeed = 1.5
const presets = { angle: [-0.53, 0.14], front: [0, 0], side: [Math.PI / 2, 0], back: [Math.PI, 0] }
let sheet = false,
  dirty = true
function pose(cam, name) {
  const [az, el] = presets[name]
  cam.position.setFromSphericalCoords(5, Math.PI / 2 - el, az).add(center)
  cam.lookAt(center)
  cam.zoom = 1
}
function highlight(name, value) {
  document
    .querySelectorAll('[data-' + name + ']')
    .forEach((b) => b.setAttribute('aria-pressed', b.dataset[name] === value))
}
function spin(active) {
  controls.autoRotate = active
  $('#spin').setAttribute('aria-pressed', active)
  if (active) highlight('view', '')
}
function selectView(name) {
  spin(false)
  controls.target.copy(center)
  pose(camera, name)
  camera.updateProjectionMatrix()
  controls.update()
  highlight('view', name)
  dirty = true
}
controls.addEventListener('start', () => {
  spin(false)
  highlight('view', '')
})
controls.addEventListener('change', () => {
  dirty = true
})
for (const b of document.querySelectorAll('[data-view]')) b.onclick = () => selectView(b.dataset.view)
for (const b of document.querySelectorAll('[data-mode]'))
  b.onclick = () => {
    const inspecting = b.dataset.mode === 'weights'
    if (inspecting) paintMap()
    $('#paint').hidden = !inspecting
    body.geometry.setAttribute('color', inspecting ? heat : originalColors)
    body.material = { color: material, clay, wire, weights }[b.dataset.mode]
    highlight('mode', b.dataset.mode)
    dirty = true
  }
$('#bones').onclick = () => {
  refresh()
  overlay.visible = !overlay.visible
  $('#bones').setAttribute('aria-pressed', overlay.visible)
  $('#key').hidden = !overlay.visible
  dirty = true
}
// Keep identical orthographic scale in all three panels, even for wide arms.
let span = size.x
function updatePose() {
  const amount = $('#strength').valueAsNumber
  $('#blend output').value = amount + '%'
  poseDraft(rig, $('#pose').value, amount / 100)
  const bounds = new T.Box3().setFromObject(model, true)
  span = Math.max(
    size.x,
    2 * Math.abs(bounds.min.x),
    2 * bounds.max.x,
    2 * Math.abs(bounds.min.z),
    2 * bounds.max.z,
  )
  refresh()
  followFeet()
  dirty = true
}
$('#strength').oninput = updatePose
function play(on) {
  playing = on
  const b = $('#play')
  b.title = on ? 'Pause' : 'Play'
  b.setAttribute('aria-label', b.title)
  b.textContent = on ? 'Ⅱ' : '▶'
}
function syncFrame() {
  model.updateMatrixWorld(true)
  followFeet()
  if (overlay.visible) refresh()
  $('#time').textContent = action.time.toFixed(2) + ' / ' + action.getClip().duration.toFixed(2) + ' s'
  $('#scrub').value = action.time
  dirty = true
}
function choose() {
  mixer.stopAllAction()
  const name = $('#pose').value,
    clip = clips.find((c) => c.name === name)
  action = null
  play(false)
  $('#transport').hidden = !clip
  document.body.classList.toggle('playback', !!clip)
  $('#blend').hidden = !!clip || name === 'rest'
  $('#strength').value = 100
  if (!clip) {
    updatePose()
    return
  }
  poseDraft(rig, 'rest')
  span = size.x
  $('#clip').textContent = clip.name
  $('#scrub').max = clip.duration
  action = mixer.clipAction(clip).reset().play()
  mixer.update(0)
  syncFrame()
  play(!matchMedia('(prefers-reduced-motion: reduce)').matches)
}
$('#play').onclick = () => play(!playing)
$('#scrub').oninput = () => {
  play(false)
  action.time = Math.min($('#scrub').valueAsNumber, action.getClip().duration - 1e-7)
  mixer.update(0)
  syncFrame()
}
$('#pose').onchange = choose
$('#spin').onclick = () => spin(!controls.autoRotate)
$('#sheet').onclick = () => {
  sheet = !sheet
  spin(false)
  document.body.classList.toggle('sheet', sheet)
  $('#labels').hidden = !sheet
  $('#sheet').setAttribute('aria-pressed', sheet)
  controls.enabled = !sheet
  dirty = true
}
const views = ['front', 'side', 'back'].map((name) => {
  const cam = camera.clone()
  pose(cam, name)
  return cam
})
new ResizeObserver(() => {
  renderer.setSize(stage.clientWidth, stage.clientHeight)
  dirty = true
}).observe(stage)

function draw(cam, x, y, w, h, scale) {
  const half = Math.max((size.y * 0.5) / scale, (span * 0.56 * h) / w)
  // The full canvas stays available when zooming beyond the initial framing.
  const units = (2 * half) / h
  const offset = cam === camera ? ((stage.clientHeight - h) / 2 - y) * units : 0
  if (cam === camera) {
    y = 0
    h = stage.clientHeight
  }
  cam.top = offset + (h * units) / 2
  cam.bottom = offset - (h * units) / 2
  cam.right = (units * w) / 2
  cam.left = -cam.right
  cam.updateProjectionMatrix()
  renderer.setViewport(x, y, w, h)
  renderer.setScissor(x, y, w, h)
  renderer.render(world, cam)
}
selectView('angle')
choose()
const timer = new T.Timer()
timer.connect(document)
renderer.setAnimationLoop((time) => {
  timer.update(time)
  if (playing) {
    mixer.update(timer.getDelta() * Number($('#speed').value))
    syncFrame()
  }
  if (controls.autoRotate) controls.update(timer.getDelta())
  if (!dirty) return
  const w = stage.clientWidth,
    h = stage.clientHeight
  const narrow = matchMedia('(max-width:730px) and (min-height:501px)').matches
  renderer.setScissorTest(false)
  renderer.clear()
  renderer.setScissorTest(true)
  const short = matchMedia('(max-height:500px)').matches
  const extra = action ? (narrow ? 57 : short ? 43 : 65) : 0
  if (sheet) {
    const top = narrow ? 143 : Math.min(155, h * 0.24)
    const bottom = action
      ? narrow
        ? $('#paint').hidden
          ? 222
          : 260
        : short
          ? 83
          : 103
      : narrow
        ? Math.max(173, h * 0.34)
        : h * 0.15
    views.forEach((cam, i) => draw(cam, (i * w) / 3, bottom, w / 3, h - top - bottom, 0.95))
  } else {
    const bottom = extra + (narrow ? ($('#paint').hidden ? 125 : 170) : Math.min(76, h * 0.18))
    const top = narrow ? ($('#blend').hidden ? 110 : 148) : w < 940 ? Math.min(113, h * 0.23) : 20
    draw(camera, 0, bottom, w, h - bottom - top, 0.91)
  }
  dirty = false
})
