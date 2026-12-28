import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { mount } from './replay.mjs'
import { makeFixture } from './grip-study.mjs'
import { overlayFor } from './overlay.mjs'
import model from '../../apps/client/public/assets/characters/base-humanoid.glb?url'
import file from '../../apps/client/public/assets/animations/base-actions.glb?url'
import report from './actions.json'

const $ = (id) => document.getElementById(id)
const label = (name) => name.replace(/([a-z])([A-Z])/g, '$1 $2')
const hints = {
  Idle: 'A relaxed boxing guard. The feet stay planted as the shoulders rise and fall.',
  Walk: '0.7083 m/s at 1×. For faster travel, switch to the dedicated Run cycle.',
  Run: '3.8 m/s at 1×. The controller supplies forward travel.',
  Sprint: '5.8 m/s at 1×. Each foot plants for 65.5 ms. The controller supplies forward travel.',
  Jump: 'Takeoff and tuck. Jump finishes in the first Airborne Fall pose.',
  AirborneFall: 'Loop while airborne. The controller supplies height and vertical speed.',
  Landing: 'The legs absorb the landing and return to Idle.',
  GrabTwo: 'Both hands close on the starting Carry pose.',
  Carry: 'The bar has grip centers 60 cm apart. It is a visual test fixture.',
  ThrowCharge: 'Starts at Carry. Hold the final pose for a full charge.',
  ThrowRelease: 'Starts at full charge and follows through to Idle. No launch force is simulated.',
  LedgeHang: 'The gold hand anchors stay fixed during the leg swing. Toggle Skeleton to inspect them.',
  Victory: 'Two glove pumps and a shoulder dip, then back to Idle.',
  Stumble: 'A short recoil and balance check. Gameplay owns any knockback.',
}
async function load(url, expected) {
  const response = await fetch(url)
  if (!response.ok) throw Error('Missing GLB')
  const bytes = await response.arrayBuffer()
  const actual = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  if (Array.from(actual, (n) => n.toString(16).padStart(2, '0')).join('') !== expected)
    throw Error('GLB differs from the action report.')
  return new GLTFLoader().parseAsync(bytes, '')
}
async function main() {
  const [{ scene, animations }, extra] = await Promise.all([
    load(model, report.base),
    load(file, report.sha256),
  ])
  const clips = [...animations, ...extra.animations]
  const rig = mount(scene, clips)
  const baseClips = animations.map((clip) => clip.name)
  const loops = new Set([...baseClips, ...report.loops])
  if ($('baseDownload')) $('baseDownload').href = model
  const { bar } = makeFixture(rig)
  function cylinder(r, h, x, color) {
    const piece = new T.Mesh(
      new T.CylinderGeometry(r, r, h, 24),
      new T.MeshStandardMaterial({ color, roughness: 0.6 }),
    )
    piece.rotation.z = Math.PI / 2
    piece.position.x = x
    bar.add(piece)
  }
  cylinder(0.035, 1.12, 0, 0x34455d)
  cylinder(0.042, 0.24, 0, 0x02aaa3)
  for (const s of [-1, 1]) {
    cylinder(0.058, 0.056, s * 0.549, 0xffa72e)
    cylinder(0.044, 0.014, s * 0.086, 0xfff1b6)
  }
  const helper = overlayFor(rig)
  const world = new T.Scene()
  world.add(scene, helper.overlay, new T.HemisphereLight(0xfffcff, 0xffddce, 1.58))
  for (const [color, power, x, y, z] of [
    [0xffedda, 2.15, 3, 5, 4],
    [0xbfe4ff, 2, -2, 3, -3],
    [0xe1f4ff, 0.7, -4, 1, 2],
  ]) {
    const light = new T.DirectionalLight(color, power)
    light.position.set(x, y, z)
    world.add(light)
  }
  const stage = $('stage')
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true })
  renderer.setPixelRatio(Math.min(2, devicePixelRatio))
  stage.append(renderer.domElement)
  const texture = document.createElement('canvas')
  texture.width = texture.height = 128
  const ctx = texture.getContext('2d')
  const shade = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  shade.addColorStop(0, '#0b1a35a0')
  shade.addColorStop(1, '#0b1a3500')
  ctx.fillStyle = shade
  ctx.fillRect(0, 0, 128, 128)
  const shadowMap = new T.CanvasTexture(texture)
  function shadow(width, depth, opacity) {
    const mesh = new T.Mesh(
      new T.PlaneGeometry(width, depth),
      new T.MeshBasicMaterial({ map: shadowMap, opacity, transparent: true, depthWrite: false }),
    )
    mesh.rotation.x = -Math.PI / 2
    world.add(mesh)
    return mesh
  }
  const base = shadow(1.95, 1.26, 0.4)
  const contact = rig.soles.map(() => shadow(0.57, 0.64, 0.6))
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 50)
  const orbit = new OrbitControls(camera, renderer.domElement)
  orbit.enablePan = false
  orbit.target.set(0, 0.88, 0)
  orbit.minZoom = 0.65
  orbit.maxZoom = 3
  orbit.maxPolarAngle = Math.PI / 2
  let clip,
    t = 0,
    running = false,
    prior = 0,
    currentView = 'angle',
    gauge = true
  const buttons = []
  function view(name) {
    currentView = name
    const angle = { angle: 0.62, front: 0, side: Math.PI / 2, back: Math.PI }[name]
    camera.position.set(Math.sin(angle) * 6, 1.65, Math.cos(angle) * 6)
    camera.zoom = 1
    camera.updateProjectionMatrix()
    orbit.update()
    document
      .querySelectorAll('[data-view]')
      .forEach((b) => b.setAttribute('aria-pressed', b.dataset.view === currentView))
    renderer.render(world, camera)
  }
  function draw() {
    rig.pose({ [clip.name]: Math.min(t, clip.duration - 1e-7) }, { [clip.name]: 1 })
    if (helper.overlay.visible) helper.refresh()
    bar.visible = gauge && ['Carry', 'ThrowCharge'].includes(clip.name)
    const p = new T.Vector3()
    for (const [i, foot] of contact.entries()) {
      const ids = rig.soles[i]
      foot.position.set(0, 0, 0)
      for (const id of ids) foot.position.add(rig.vertex(id, p))
      foot.position.divideScalar(ids.length)
      foot.material.opacity = 0.7 * Math.exp(-Math.max(0, foot.position.y) * 18)
      foot.position.y = 0.001
    }
    base.position.z = clip.name.startsWith('GetUp') ? 0.1 : 0
    $('time').value = t / clip.duration
    $('timer').textContent = t.toFixed(2) + ' / ' + clip.duration.toFixed(2) + ' s'
    renderer.render(world, camera)
  }
  function pause() {
    running = false
    renderer.setAnimationLoop(null)
    $('play').textContent = t >= clip.duration ? 'Replay' : 'Play'
  }
  function play() {
    if (t >= clip.duration) t = 0
    running = true
    prior = performance.now()
    $('play').textContent = 'Pause'
    renderer.setAnimationLoop((now) => {
      const dt = Math.max(0, (now - prior) / 1000)
      prior = now
      t += dt * Number($('rate').value)
      if (t >= clip.duration) {
        if (loops.has(clip.name)) t %= clip.duration
        else {
          t = clip.duration
          pause()
        }
      }
      draw()
    })
  }
  function select(name, category) {
    pause()
    t = 0
    clip = clips.find((c) => c.name === name)
    for (const b of buttons) b.setAttribute('aria-pressed', b.dataset.name === name)
    $('category').textContent = category.toUpperCase()
    $('name').textContent = label(name)
    $('sub').textContent =
      clip.duration.toFixed(2) + ' s · ' + (loops.has(name) ? 'Loop' : 'One shot')
    $('tool').hidden = !['Carry', 'ThrowCharge'].includes(name)
    $('hint').textContent =
      hints[name] ??
      (name.startsWith('GetUp')
        ? 'Recovery starts on the ground. Align the controller before starting the clip.'
        : name.startsWith('Punch')
          ? 'A short wind-up, strike and return to guard. Gameplay sets hit timing.'
          : 'Visual reach only. The hand anchor remains available for runtime targeting.')
    draw()
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) play()
  }
  for (const [category, names] of Object.entries({ ...report.groups, Base: baseClips })) {
    const section = document.createElement('section')
    const h = document.createElement('small')
    h.textContent = category.toUpperCase()
    section.append(h)
    for (const name of names) {
      const b = document.createElement('button')
      b.textContent = label(name)
      b.dataset.name = name
      b.onclick = () => select(name, category)
      section.append(b)
      buttons.push(b)
    }
    $('groups').append(section)
  }
  $('play').disabled = false
  $('play').onclick = () => (running ? pause() : play())
  $('time').oninput = () => {
    t = $('time').valueAsNumber * clip.duration
    pause()
    draw()
  }
  $('bones').onclick = () => {
    helper.overlay.visible = !helper.overlay.visible
    $('bones').setAttribute('aria-pressed', helper.overlay.visible)
    draw()
  }
  $('tool').onclick = () => {
    gauge = !gauge
    $('tool').setAttribute('aria-pressed', gauge)
    draw()
  }
  $('download').href = file
  $('download').hidden = false
  document.querySelectorAll('[data-view]').forEach((b) => (b.onclick = () => view(b.dataset.view)))
  orbit.addEventListener('change', () => renderer.render(world, camera))
  orbit.addEventListener('start', () =>
    document.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', 'false')),
  )
  function resize() {
    const w = stage.clientWidth,
      h = stage.clientHeight
    const size = Math.min((h - 122) / 2.11, w / 2.35)
    camera.left = -w / (2 * size)
    camera.right = -camera.left
    camera.top = (h / 2 + 17) / size
    camera.bottom = (-h / 2 + 17) / size
    camera.updateProjectionMatrix()
    renderer.setSize(w, h, false)
    draw()
  }
  clip = extra.animations[0]
  view('angle')
  select('Carry', 'Combat')
  resize()
  new ResizeObserver(resize).observe(stage)
}
main().catch((e) => {
  $('hint').textContent = e.message
  console.error(e)
})
