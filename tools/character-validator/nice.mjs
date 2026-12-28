import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { makeFighter } from '../../assets-source/characters/nice_gondo/fighter.mjs'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import {
  dress,
  defaultKit,
  alternateKit,
  choices,
  palettes,
} from '../../assets-source/characters/nice_gondo/wardrobe.mjs'
import { cues, signatures } from '../../assets-source/characters/nice_gondo/signatures.mjs'
import base from '../../apps/client/public/assets/characters/base-humanoid.glb?url'
import actions from '../../apps/client/public/assets/animations/base-actions.glb?url'
import transitions from './transitions.glb?url'

const $ = (id) => document.getElementById(id)
const canvas = document.querySelector('canvas')
const render = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true })
render.setPixelRatio(Math.min(2, devicePixelRatio))
render.setClearColor(0xeeeafa, 0)
const scene = new T.Scene(),
  camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 20)
const rig = makeFighter()
const { root, slots } = rig
scene.add(root, new T.HemisphereLight(0xfffaff, 0xffdae4, 1.63))
for (const [x, y, z, c, power] of [
  [3, 5, 4, 0xfff4e9, 1.95],
  [-4, 3, -3, 0xdedaff, 2.15],
  [-3, 1, 4, 0xd7eaff, 0.69],
]) {
  const lamp = new T.DirectionalLight(c, power)
  lamp.position.set(x, y, z)
  scene.add(lamp)
}
const mat = slots.Nice.material,
  flat = new T.MeshBasicMaterial({ color: 0x241949 })
const stamp = document.createElement('canvas')
stamp.width = stamp.height = 256
const ctx = stamp.getContext('2d'),
  gradient = ctx.createRadialGradient(128, 128, 0, 128, 128, 128)
gradient.addColorStop(0, 'rgba(55,30,104,0.32)')
gradient.addColorStop(1, 'rgba(55,30,104,0)')
ctx.fillStyle = gradient
ctx.fillRect(0, 0, 256, 256)
const shadow = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(stamp), depthWrite: false }))
shadow.scale.set(1.54, 0.15, 1)
scene.add(shadow)
const labels = {
  headwear: ['Hair', 'Wave', 'Bob'],
  eyewear: ['Eyes', 'Off', 'Cat-eye'],
  top: ['Top', 'Bolero', 'Track zip'],
  bottom: ['Bottom', 'Leggings', 'Skirt'],
  hands: ['Wrists', 'Cuffs', 'Wraps'],
  feet: ['Shoes', 'Courts', 'Boots'],
  shoulder: ['Pin', 'Star', 'Off'],
}
const colorNames = Object.keys(palettes)
let selection = { ...defaultKit },
  palette = colorNames[0],
  clips = []
const hex = (n) => '#' + n.toString(16).padStart(6, '0')
const toggles = []
function button(host, label, active, action) {
  const b = document.createElement('button')
  b.textContent = label
  b.onclick = () => {
    action()
    update()
  }
  host.append(b)
  toggles.push(() => b.setAttribute('aria-pressed', active()))
  return b
}
for (const name of colorNames) {
  const b = button(
    $('swatches'),
    name,
    () => palette === name,
    () => {
      palette = name
    },
  )
  const dot = document.createElement('i')
  const [color, accent] = palettes[name].map(hex)
  dot.style.background = 'linear-gradient(130deg,' + color + ' 55%,' + accent + ' 56%)'
  b.prepend(dot)
}
for (const [slot, [name, ...items]] of Object.entries(labels)) {
  const row = document.createElement('div')
  row.className = 'slot'
  row.setAttribute('role', 'group')
  row.setAttribute('aria-label', name)
  row.append(name)
  items.forEach((label, i) => {
    const id = choices[slot][i]
    button(
      row,
      label,
      () => selection[slot] === id,
      () => {
        selection[slot] = id
      },
    )
  })
  $('pieces').append(row)
}
const sameKit = (kit) => Object.entries(kit).every(([k, v]) => selection[k] === v)
$('reset').onclick = () => {
  selection = { ...defaultKit }
  palette = colorNames[0]
  update()
}
$('swap').onclick = () => {
  selection = { ...(sameKit(alternateKit) ? defaultKit : alternateKit) }
  update()
}
function update() {
  dress(slots, selection, palette)
  toggles.forEach((sync) => sync())
  $('look').textContent = sameKit(defaultKit)
    ? 'Stage look'
    : sameKit(alternateKit)
      ? 'Court look'
      : 'Custom look'
  $('swap').textContent = sameKit(alternateKit) ? 'Try default' : 'Try alternate'
  $('mark').textContent = palette
  document.documentElement.style.setProperty('--main', hex(palettes[palette][0]))
  document.documentElement.style.setProperty('--light', hex(palettes[palette][1]))
  if (clips.length) {
    const count = Object.values(slots).reduce(
      (sum, m) => sum + (m.visible ? m.geometry.index.count / 3 : 0),
      0,
    )
    $('status').textContent =
      '1.8 m  ·  20 bones  ·  ' + clips.length + ' clips  ·  ' + count.toLocaleString('en-US') + ' triangles'
  }
  draw()
}
function saveFile(blob, name) {
  const a = document.createElement('a')
  a.download = name
  a.href = URL.createObjectURL(blob)
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
$('export').onclick = async () => {
  const b = $('export')
  b.disabled = true
  b.textContent = 'Exporting…'
  try {
    const id = palette.replaceAll(' ', '')
    const fresh = makeFighter()
    dress(fresh.slots, selection, palette)
    const output = new T.Scene()
    output.add(fresh.root, ...Object.values(fresh.slots))
    for (const socket of Object.values(fresh.sockets)) socket.userData.role = 'handSocket'
    const bytes = await new GLTFExporter().parseAsync(output, {
      binary: true,
      onlyVisible: true,
      animations: clips,
    })
    saveFile(new Blob([bytes], { type: 'model/gltf-binary' }), 'Nice-Gondo-' + id + '.glb')
  } catch (error) {
    $('status').textContent = error.message
    console.error(error)
  } finally {
    b.disabled = false
    b.textContent = 'Export look · GLB'
  }
}
const views = { Front: 0, Side: Math.PI / 2, Back: Math.PI, Orbit: 0.59 }
const buttons = [...document.querySelectorAll('[data-view]')]
let view,
  angle,
  zoom,
  drag,
  far = false,
  offset = 0
function setView(key) {
  view = key
  angle = views[key] || 0
  zoom = 1
  offset = 0
  for (const button of buttons) button.setAttribute('aria-pressed', button.dataset.view === key)
  const labels =
    key === 'Colors'
      ? colorNames
      : key === 'Sheet'
        ? ['Front', 'Side', 'Back']
        : [key === 'Orbit' ? 'Turntable' : key]
  $('captions').replaceChildren(
    ...labels.map((label) => {
      const t = document.createElement('figcaption')
      t.textContent = label
      return t
    }),
  )
  draw()
}
function draw(w = canvas.clientWidth, h = canvas.clientHeight) {
  const angles =
    view === 'Colors' ? colorNames.map(() => 0.3) : view === 'Sheet' ? [0, Math.PI / 2, Math.PI] : [angle]
  const width = w / angles.length
  // Keep one fixed scale through each clip, including the full prone poses.
  const motion = $('clip').value
  const extent = cues[motion]
    ? 2.48
    : motion.startsWith('GetUp')
      ? 2.74
      : /Jump|Airborne|Landing|Punch|Grab|Throw|Stumble|Victory/.test(motion)
        ? 2.12
        : 1.64
  const span = far
    ? Math.max((1.8 * h) / 162, (extent * h) / width)
    : Math.max(2.07, (extent * h) / width) / zoom
  camera.top = span / 2
  camera.bottom = -span / 2
  camera.right = (camera.top * width) / h
  camera.left = -camera.right
  camera.updateProjectionMatrix()
  render.clear()
  render.setScissorTest(true)
  angles.forEach((a, i) => {
    const y = 0.9 + offset
    camera.position.set(Math.sin(a) * 5, y, Math.cos(a) * 5)
    camera.lookAt(0, y, 0)
    const left = Math.round(i * width)
    const right = Math.round((i + 1) * width)
    render.setViewport(left, 0, right - left, h)
    render.setScissor(left, 0, right - left, h)
    if (view === 'Colors') dress(slots, selection, colorNames[i])
    render.render(scene, camera)
  })
  if (view === 'Colors') dress(slots, selection, palette)
  render.setScissorTest(false)
}
function resize() {
  render.setSize(canvas.clientWidth, canvas.clientHeight, false)
  draw()
}
buttons.forEach((b) => (b.onclick = () => setView(b.dataset.view)))
canvas.onpointerdown = (e) => {
  if (view === 'Colors') {
    palette = colorNames[Math.min(3, Math.floor((4 * e.offsetX) / canvas.clientWidth))]
    setView('Orbit')
    update()
  } else if (view === 'Sheet')
    setView(['Front', 'Side', 'Back'][Math.floor((3 * e.offsetX) / canvas.clientWidth)])
  drag = [e.clientX, e.clientY, angle, offset]
  canvas.setPointerCapture(e.pointerId)
}
canvas.onlostpointercapture = () => (drag = null)
canvas.onpointermove = (e) => {
  if (!drag) return
  if (view !== 'Orbit') {
    const z = zoom
    setView('Orbit')
    zoom = z
  }
  angle = drag[2] - (e.clientX - drag[0]) * 0.012
  offset = T.MathUtils.clamp(
    drag[3] + ((e.clientY - drag[1]) * (camera.top - camera.bottom)) / canvas.clientHeight,
    -0.9,
    0.9,
  )
  draw()
}
canvas.onwheel = (e) => {
  e.preventDefault()
  zoom = T.MathUtils.clamp(zoom * Math.exp(-0.001 * e.deltaY), 0.62, 3.6)
  if (far) $('far').click()
  draw()
}
$('flat').onclick = () => {
  const on = slots.Nice.material !== flat
  for (const item of Object.values(slots)) item.material = on ? flat : mat
  shadow.visible = !on
  $('flat').setAttribute('aria-pressed', on)
  draw()
}
$('far').onclick = () => {
  far = !far
  offset = 0
  $('far').setAttribute('aria-pressed', far)
  draw()
}
$('save').onclick = () => {
  const ratio = render.getPixelRatio()
  if (!far) {
    const width = view === 'Colors' ? 3300 : view === 'Sheet' ? 2400 : 1200
    render.setPixelRatio(1)
    render.setSize(width, 1080, false)
    draw(width, 1080)
  }
  const name =
    'Nice-Gondo-' +
    palette.replaceAll(' ', '') +
    '-' +
    view +
    ($('clip').value || 'Rest') +
    (shadow.visible ? '' : '-Silhouette') +
    '.png'
  canvas.toBlob((png) => saveFile(png, name), 'image/png')
  render.setPixelRatio(ratio)
  resize()
}
setView('Orbit')
update()
resize()
new ResizeObserver(resize).observe(canvas)
async function start() {
  const loader = new GLTFLoader()
  const files = await Promise.all([base, actions, transitions].map((src) => loader.loadAsync(src)))
  clips = files.flatMap((f) => f.animations)
  clips.push(...signatures(rig, clips))
  const mixer = new T.AnimationMixer(root)
  let action,
    playing = false,
    last = 0,
    request
  const select = $('clip'),
    frame = $('frame'),
    play = $('play')
  const signatureButtons = new Map()
  let speed = 1
  for (const clip of clips) select.add(new Option(clip.name, clip.name))
  for (const [name, cue] of Object.entries(cues)) {
    const b = document.createElement('button')
    b.textContent = cue.label
    b.onclick = () => {
      select.value = name
      select.onchange()
    }
    signatureButtons.set(name, b)
    $('moves').append(b)
  }
  const peak = document.createElement('button')
  peak.textContent = 'Key pose'
  peak.title = 'Pause at the signature pose'
  peak.disabled = true
  peak.onclick = () => {
    animate(false)
    action.paused = false
    action.time = cues[select.value].peak
    frame.value = (1000 * action.time) / action.getClip().duration
    refresh()
  }
  const slow = document.createElement('button')
  slow.textContent = '½ speed'
  slow.setAttribute('aria-pressed', false)
  slow.onclick = () => {
    speed = speed === 1 ? 0.5 : 1
    slow.setAttribute('aria-pressed', speed === 0.5)
  }
  $('moves').append(peak, slow)
  function tick(now) {
    if (!playing) return
    const d = action.getClip().duration
    action.paused = false
    if (last) action.time = (action.time + speed * Math.min(0.08, (now - last) / 1000)) % d
    last = now
    frame.value = (action.time / d) * 1000
    refresh()
    request = requestAnimationFrame(tick)
  }
  function refresh() {
    mixer.update(0)
    $('time').textContent = (action?.time || 0).toFixed(2) + ' s'
    draw()
  }
  function animate(v) {
    if (v === playing) return
    cancelAnimationFrame(request)
    playing = v
    last = 0
    play.textContent = v ? 'Pause' : 'Play'
    if (v) request = requestAnimationFrame(tick)
  }
  select.onchange = () => {
    for (const [id, b] of signatureButtons) b.setAttribute('aria-pressed', id === select.value)
    peak.disabled = !cues[select.value]
    mixer.stopAllAction()
    const clip = clips.find((c) => c.name === select.value)
    action = clip ? mixer.clipAction(clip).reset().setLoop(T.LoopOnce, 1).play() : null
    if (action) action.clampWhenFinished = true
    play.disabled = frame.disabled = !action
    frame.value = 0
    animate(!!action)
    refresh()
  }
  play.onclick = () => animate(!playing)
  frame.oninput = () => {
    animate(false)
    action.paused = false
    action.time = (action.getClip().duration * frame.value) / 1000
    refresh()
  }
  select.value = 'NiceVictory'
  select.onchange()
  peak.click()
  $('export').disabled = false
  update()
}
start().catch((e) => {
  $('status').textContent = e.message
  console.error(e)
})
