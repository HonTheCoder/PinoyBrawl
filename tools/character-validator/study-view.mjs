import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import url from '../../apps/client/public/assets/characters/base-humanoid.glb?url'
import { mount, sample } from './replay.mjs'
import { contactStudy, showStudy } from './contact-study.mjs'
import data from './integration.json'
const el = (id) => document.getElementById(id)
async function start() {
  const model = await new GLTFLoader().loadAsync(url)
  const fresh = () => mount(clone(model.scene), model.animations)
  const a = fresh(),
    b = fresh(),
    rest = fresh()
  const canvas = document.querySelector('canvas')
  const renderer = new T.WebGLRenderer({ canvas, antialias: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  const world = new T.Scene(),
    camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 30)
  const key = new T.DirectionalLight(0xfff6ed, 1.9)
  key.position.set(4, 7, 3)
  const wall = new T.Mesh(
    new T.BoxGeometry(8, 2.5, 0.02),
    new T.MeshBasicMaterial({ color: 0xe04442, transparent: true, opacity: 0.6 }),
  )
  const ring = new T.Mesh(
    new T.RingGeometry(0.183, 0.207, 40),
    new T.MeshBasicMaterial({ color: 0xf79500, side: T.DoubleSide }),
  )
  ring.rotation.x = -Math.PI / 2
  const grid = new T.GridHelper(60, 150, 0xa8aabc, 0xcbd0de)
  world.add(key, new T.HemisphereLight(0xffffff, 0xf1d1ba, 1.9), a.scene, b.scene, wall, grid, ring)
  renderer.setScissorTest(true)
  const bar = el('bar')
  let path,
    frames,
    peak,
    playing = false,
    time = 0,
    previous = 0
  function draw() {
    const idx = +bar.value,
      f = frames[idx],
      t = idx / 120
    sample(a, path, t, 'distance')
    showStudy(b, a, f.frame)
    const { clientWidth: w, clientHeight: h } = canvas
    const width = Math.floor(w / 2),
      aspect = width / h
    const half = Math.max(1.15, 0.84 / aspect)
    camera.left = -half * aspect
    camera.right = half * aspect
    camera.top = half
    camera.bottom = -half
    camera.updateProjectionMatrix()
    const center = a.scene.position.clone().setY(0.87)
    camera.position.copy(center).add(wall.visible ? new T.Vector3(6, 1.1, 0) : new T.Vector3(4, 3, 3))
    camera.lookAt(center)
    for (const i of [0, 1]) {
      a.scene.visible = i === 0
      b.scene.visible = i === 1
      ring.visible = !!f.centers
      if (ring.visible) ring.position.copy(f.centers[i]).setY(0.009)
      renderer.setViewport(i * width, 0, width, h)
      renderer.setScissor(i * width, 0, width, h)
      renderer.setClearColor(i === 0 ? 0xeceaf5 : 0xe2f1ed)
      renderer.render(world, camera)
    }
    el('clock').textContent = t.toFixed(3) + ' s'
  }
  function pause() {
    playing = false
    el('play').textContent = 'Play'
  }
  function seek(i) {
    bar.value = i
    time = i / 120
    draw()
  }
  function choose(p) {
    pause()
    path = p
    for (const btn of el('paths').children) btn.setAttribute('aria-pressed', btn.textContent === p.label)
    wall.visible = p.id === 'wall'
    wall.position.set(0, 1.25, p.wallZ - 0.01)
    const plane = wall.visible ? new T.Plane(new T.Vector3(0, 0, 1), -p.wallZ) : null
    const solve = contactStudy(rest)
    const test = p.tests.distance
    frames = []
    let centers
    // Cache chronological preview samples so seeking never changes a stored lock.
    for (let k = 0; k <= Math.round((p.rows.length - 1) * 120 * p.dt); k++) {
      const t = k / 120,
        state = sample(a, p, t, 'distance')
      const frame = solve(a, { ...state, wall: plane, time: t })
      const c = test.contacts.find((c) => c.start <= t && c.stop >= t)
      if (c && !centers) {
        showStudy(b, a, frame)
        centers = [a, b].map((r) => r.joints[c.side + 'Foot'].getWorldPosition(new T.Vector3()))
      }
      if (!c) centers = null
      frames.push({ frame, centers })
    }
    bar.max = frames.length - 1
    peak = wall.visible ? Math.round(120 * test.wallAt) :
      Math.min(Math.floor(120 * test.worst.stop), Math.max(Math.ceil(120 * test.worst.start), Math.round(120 * test.worst.at)))
    el('message').textContent = wall.visible
      ? 'Wall penetration fell from ' + test.wallDepthMm.toFixed(2) + ' mm to zero in the sampled approach.'
      : 'Peak drift during a full foot plant fell from ' +
        test.worst.peakMm.toFixed(2) +
        ' mm to below 0.001 mm.'
    seek(peak)
  }
  for (const p of data.paths) {
    const btn = document.createElement('button')
    btn.textContent = p.label
    btn.onclick = () => choose(p)
    el('paths').append(btn)
  }
  bar.oninput = () => {
    pause()
    seek(+bar.value)
  }
  el('peak').onclick = () => {
    pause()
    seek(peak)
  }
  el('play').onclick = () => {
    if (playing) return pause()
    if (+bar.value === +bar.max) seek(0)
    playing = true
    previous = performance.now()
    el('play').textContent = 'Pause'
  }
  function tick(now) {
    if (playing) {
      time += Math.max(0, now - previous) * 0.001 * Number(el('speed').value)
      previous = now
      bar.value = Math.round(time * 120)
      draw()
      if (+bar.value === +bar.max) pause()
    }
    requestAnimationFrame(tick)
  }
  function resize() {
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false)
    draw()
  }
  choose(data.paths[1])
  resize()
  new ResizeObserver(resize).observe(canvas)
  requestAnimationFrame(tick)
}
start().catch((e) => {
  el('message').textContent = e.message
  console.error(e)
})
