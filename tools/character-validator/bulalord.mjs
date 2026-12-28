import { wardrobe, dress, defaultKit, palettes } from '../../assets-source/characters/bulalord/wardrobe.mjs'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import main from '../../apps/client/public/assets/characters/bulalord/bulalord.glb?url'
import options from '../../apps/client/public/assets/characters/bulalord/bulalord-options.glb?url'
import actions from '../../apps/client/public/assets/animations/base-actions.glb?url'
import transitions from '../../apps/client/public/assets/animations/transitions.glb?url'
const $ = (s) => document.querySelector(s),
  canvas = $('canvas')
async function start() {
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(),
    renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  const loader = new GLTFLoader()
  const [fighter, extra, bank, bridges] = await Promise.all(
    [main, options, actions, transitions].map((x) => loader.loadAsync(x)),
  )
  const model = fighter.scene,
    slots = wardrobe(model, extra.scene),
    kit = { ...defaultKit },
    palette = $('#palette')
  for (const key of Object.keys(palettes)) palette.add(new Option(key, key))
  const apply = () => dress(slots, kit, palette.value)
  palette.onchange = apply
  const pivot = new T.Group()
  pivot.add(model)
  scene.add(pivot)
  function choose(id, names) {
    const buttons = [...document.querySelectorAll('#' + id + ' button')]
    const set = (i) =>
      buttons.forEach((b, k) => {
        b.setAttribute('aria-pressed', i === k)
        if (i === k) {
          kit[id] = names[i]
          apply()
        }
      })
    buttons.forEach((b, i) => (b.onclick = () => set(i)))
    set(0)
  }
  choose('top', ['Bare', 'KantoJersey'])
  choose('feet', ['Tsinelas', 'HighTops'])
  const hemi = new T.HemisphereLight(0xfff9f1, 0xffcea6, 1.58)
  scene.add(hemi)
  function light(color, power, ...xyz) {
    const l = new T.DirectionalLight(color, power)
    l.position.set(...xyz)
    scene.add(l)
  }
  light(0xfff1d8, 1.96, -3, 5, 4)
  light(0xffdfad, 2.45, 2, 3, -3)
  light(0xc8e5ff, 0.72, 3, 2, 3)
  const deck = (r, y, color) => {
    const m = new T.Mesh(new T.CircleGeometry(r, 96), new T.MeshBasicMaterial({ color }))
    m.rotation.x = -Math.PI / 2
    m.position.y = y
    scene.add(m)
  }
  deck(4, -0.028, 0x132632)
  deck(1.04, -0.023, 0xff9d34)
  deck(1.024, -0.021, 0x23414b)
  deck(0.902, -0.019, 0x32535a)
  deck(0.892, -0.017, 0x23414b)
  const paper = document.createElement('canvas')
  paper.width = paper.height = 128
  const ctx = paper.getContext('2d'),
    g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  g.addColorStop(0, '#090c19df')
  g.addColorStop(0.6, '#0a132595')
  g.addColorStop(1, '#0b172500')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  const shadow = new T.Mesh(
    new T.PlaneGeometry(1.43, 0.88),
    new T.MeshBasicMaterial({ transparent: true, map: new T.CanvasTexture(paper), depthWrite: false }),
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = -0.006
  pivot.add(shadow)
  const mixer = new T.AnimationMixer(model),
    clips = [...fighter.animations, ...bank.animations, ...bridges.animations]
  const motion = $('#motion'),
    play = $('#play'),
    spin = $('#spin')
  for (const c of clips) motion.add(new Option(c.name, c.name))
  let running = true,
    rotate = false
  function run(value) {
    running = value
    play.textContent = value ? 'Pause' : 'Play'
  }
  function select(name) {
    motion.value = name
    mixer.stopAllAction()
    mixer
      .clipAction(clips.find((c) => c.name === name))
      .reset()
      .play()
    mixer.update(0)
    run(true)
  }
  motion.onchange = () => select(motion.value)
  $('#react').onclick = () => select('BakitCupNoodles')
  play.onclick = () => run(!running)
  const auto = (value) => {
    rotate = value
    spin.setAttribute('aria-pressed', value)
  }
  spin.onclick = () => auto(!rotate)
  const face = (deg) => {
    auto(false)
    pivot.rotation.y = (deg * Math.PI) / 180
  }
  document.querySelectorAll('[data-view]').forEach((b) => (b.onclick = () => face(+b.dataset.view)))
  let last
  canvas.onpointerdown = (e) => {
    auto(false)
    canvas.setPointerCapture(e.pointerId)
    last = e.clientX
  }
  canvas.onpointermove = (e) => {
    if (canvas.hasPointerCapture(e.pointerId)) {
      pivot.rotation.y += (e.clientX - last) * 0.011
      last = e.clientX
    }
  }
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    renderer.setSize(w, h, false)
    const half = Math.max(1.165, (1.075 * h) / w)
    camera.top = half
    camera.bottom = -half
    camera.left = (-half * w) / h
    camera.right = (half * w) / h
    camera.position.set(0, 1.89, 8)
    camera.lookAt(0, 0.894, 0)
    camera.updateProjectionMatrix()
  }
  new ResizeObserver(resize).observe(canvas)
  resize()
  face(-15)
  select('Idle')
  let prev = performance.now()
  renderer.setAnimationLoop((time) => {
    const dt = Math.max(0, Math.min(0.075, (time - prev) / 1000))
    prev = time
    if (running) mixer.update(dt)
    if (rotate) pivot.rotation.y += dt * 0.77
    renderer.render(scene, camera)
  })
}
start().catch((e) => {
  console.error(e)
  $('#react').textContent = 'Unable to load fighter'
})
