import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
const $ = (id) => document.getElementById(id)
async function main() {
  const { blobs, tests } = JSON.parse($('assets').textContent)
  const load = (id) =>
    new GLTFLoader().parseAsync(Uint8Array.from(atob(blobs[id]), (s) => s.charCodeAt(0)).buffer, '')
  const shared = (await load('actions')).animations
  const actors = [],
    weapons = new Map()
  for (const f of tests) {
    const g = await load(f.id)
    const pair = [g.scene, clone(g.scene)].map((scene) => ({ scene, mixer: new T.AnimationMixer(scene) }))
    actors.push({ pair, clips: [...g.animations, ...shared] })
    $('fighter').add(
      new Option(
        f.id
          .split('-')
          .map((s) => s[0].toUpperCase() + s.slice(1))
          .join(' '),
        actors.length - 1,
      ),
    )
  }
  for (const row of tests[0].anchors.filter((r) => r.side === 'Left')) {
    const glb = await load(row.weapon)
    const mesh = glb.scene.children[0],
      grip = new T.Vector3(...mesh.userData.grip)
    $('weapon').add(new Option(mesh.userData.displayName, row.weapon))
    const vertices = []
    mesh.traverse((m) => {
      if (!m.isMesh) return
      const p = m.geometry.attributes.position
      for (let j = 0; j < p.count; j++) vertices.push(new T.Vector3().fromBufferAttribute(p, j))
    })
    weapons.set(row.weapon, { grip, vertices, pair: [mesh, mesh.clone()] })
  }
  $('weapon').value = 'walis'
  const canvas = document.querySelector('canvas'),
    renderer = new T.WebGLRenderer({ canvas, antialias: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.setScissorTest(true)
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-2, 2, 2, -2, 0.1, 40)
  const key = new T.DirectionalLight(0xfff5e4, 2.1)
  key.position.set(3, 6, 4)
  const line = new T.Mesh(new T.BoxGeometry(4, 0.012, 0.012), new T.MeshBasicMaterial({ color: 0xd44045 }))
  const stage = new T.Group()
  scene.add(
    stage,
    key,
    new T.HemisphereLight(0xffffff, 0xf0dfd4, 2),
    new T.GridHelper(8, 24, 0x999fb5, 0xc7ccd5),
    line,
  )
  let fighter,
    weapon,
    clip,
    angle,
    playing = false,
    last = 0,
    frame = 0,
    yaw = -0.35,
    low = 0
  const bar = $('bar')
  function pose(index, n) {
    const a = fighter.pair[index]
    a.action.time = (clip.duration * n) / 120
    a.mixer.update(0)
    a.scene.updateMatrixWorld(true)
    const e = weapon.pair[index].matrixWorld.elements
    let y = Infinity
    for (const v of weapon.vertices) y = Math.min(y, e[1] * v.x + e[5] * v.y + e[9] * v.z + e[13])
    return y
  }
  function draw() {
    const n = Math.round(frame)
    bar.value = n
    const w = Math.floor(canvas.clientWidth / 2),
      h = canvas.clientHeight,
      half = Math.max(1.59, (1.48 * h) / w)
    camera.left = (-half * w) / h
    camera.right = (half * w) / h
    camera.top = half
    camera.bottom = -half
    camera.updateProjectionMatrix()
    camera.position.set(Math.sin(yaw) * 6, 1.94, Math.cos(yaw) * 6)
    camera.lookAt(0, 0.84, 0)
    line.rotation.y = yaw
    const ys = []
    for (const i of [0, 1]) {
      fighter.pair[0].scene.visible = i === 0
      fighter.pair[1].scene.visible = i === 1
      ys.push(pose(i, n))
      renderer.setViewport(i * w, 0, w, h)
      renderer.setScissor(i * w, 0, w, h)
      renderer.setClearColor(i ? 0xe1f1eb : 0xe9e9f6)
      renderer.render(scene, camera)
    }
    $('clock').textContent = ((n * clip.duration) / 120).toFixed(3) + ' s'
    const label = (y) => Math.abs(y * 1000).toFixed(1) + ' mm ' + (y < 0 ? 'below' : 'above')
    $('status').textContent =
      'Original ' + label(ys[0]) + ' the floor  /  Trial ' + label(ys[1]) + ' the floor'
  }
  function pause() {
    playing = false
    $('play').textContent = 'Play'
  }
  function choose() {
    pause()
    if (weapon) for (const m of weapon.pair) m.removeFromParent()
    if (fighter) for (const a of fighter.pair) a.mixer.stopAllAction()
    stage.clear()
    const id = +$('fighter').value,
      side = $('hand').value,
      key = $('weapon').value
    weapon = weapons.get(key)
    fighter = actors[id]
    const test = tests[id].anchors.find((a) => a.weapon === key && a.side === side)
    angle = test.trialXDeg
    const zAngle = test.trialZDeg
    $('trial').textContent =
      angle || zAngle ? 'Trial · X ' + angle + '°  /  Z ' + zAngle + '°' : 'Trial · unchanged'
    const pickup = tests[id].pickup.filter((p) => p.weapon === key)
    $('pickup').textContent =
      'Pickup proxy  /  ' +
      pickup
        .map((p) => p.distance.toFixed(2) + ' m · ' + (p.picked ? 'picked up' : 'out of reach'))
        .join('   /   ')
    const name = $('clip').value
    clip = fighter.clips.find((c) => c.name === (name === 'Grab' ? name + side : name))
    for (const [i, a] of fighter.pair.entries()) {
      stage.add(a.scene)
      const m = weapon.pair[i]
      m.rotation.set((i * angle * Math.PI) / 180, 0, (i * zAngle * Math.PI) / 180, 'ZXY')
      m.position.copy(weapon.grip).negate().applyQuaternion(m.quaternion)
      a.scene.getObjectByName(side + 'HandAnchor').add(m)
      a.action = a.mixer.clipAction(clip).reset().setLoop(T.LoopOnce, 1).play()
      a.action.clampWhenFinished = true
    }
    let y = Infinity
    for (let j = 0; j <= 120; j++) {
      const v = pose(0, j)
      if (v < y) {
        y = v
        low = j
      }
    }
    frame = low
    draw()
  }
  for (const select of document.querySelectorAll('select')) select.onchange = choose
  bar.oninput = () => {
    pause()
    frame = +bar.value
    draw()
  }
  $('low').onclick = () => {
    pause()
    frame = low
    draw()
  }
  $('reset').onclick = () => {
    yaw = 0
    draw()
  }
  $('play').onclick = () => {
    if (playing) return pause()
    last = performance.now()
    playing = true
    $('play').textContent = 'Pause'
  }
  function tick(t) {
    if (playing) {
      frame = (frame + (Math.max(0, t - last) * 0.03) / clip.duration) % 120
      last = t
      draw()
    }
    requestAnimationFrame(tick)
  }
  let start = 0
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId)
    start = e.clientX
  }
  canvas.onpointermove = (e) => {
    if (canvas.hasPointerCapture(e.pointerId)) {
      yaw -= (e.clientX - start) * 0.012
      start = e.clientX
      draw()
    }
  }
  choose()
  new ResizeObserver(() => {
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false)
    draw()
  }).observe(canvas)
  requestAnimationFrame(tick)
}
main().catch((e) => {
  $('status').textContent = e.message
  console.error(e)
})
