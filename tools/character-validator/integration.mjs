import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import results from './transitions.json'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { authorRoute } from './author-replay.mjs'
import data from './integration.json'
import model from '../../apps/client/public/assets/characters/base-humanoid.glb?url'
import { mount, sample } from './replay.mjs'
import { overlayFor } from './overlay.mjs'

const $ = (id) => document.getElementById(id)
const vec = (xyz) => new T.Vector3(...xyz)
async function main() {
  const bytes = await (await fetch(model)).arrayBuffer()
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  if (Array.from(hash, (n) => n.toString(16).padStart(2, '0')).join('') !== data.sha256)
    throw new Error('Replay and GLB differ. Regenerate the report.')
  const { scene, animations } = await new GLTFLoader().parseAsync(bytes, '')
  if (results.source !== data.sha256) throw new Error('Refresh transition report')
  const studies = data.paths.map((path) => authorRoute(mount(clone(scene), animations), path))
  const rig = mount(scene, [...animations, ...studies])
  const world = new T.Scene()
  const stage = $('stage')
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  stage.append(renderer.domElement)
  const camera = new T.PerspectiveCamera(34, 1, 0.03, 55)
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enablePan = false
  controls.minDistance = 1.5
  controls.maxDistance = 9
  controls.maxPolarAngle = 1.54
  const helper = overlayFor(rig)
  world.add(scene, helper.overlay, new T.HemisphereLight(0xfffaff, 0xffe0dd, 1.65))
  for (const [color, power, x, y, z] of [
    [0xfff1df, 2.1, 3, 5, -4],
    [0xbfe4ff, 1.8, -2, 3, 3],
    [0xfff4de, 0.55, -4, 1, -2],
  ]) {
    const lamp = new T.DirectionalLight(color, power)
    lamp.position.set(x, y, z)
    world.add(lamp)
  }
  const grid = new T.GridHelper(50, 100, 0x7494a5, 0xb4c8d4)
  grid.material.transparent = true
  grid.material.opacity = 0.55
  grid.position.z = -9
  world.fog = new T.Fog(0xf0f5f7, 4.8, 10)
  world.add(grid)
  const texture = document.createElement('canvas')
  texture.width = texture.height = 128
  const ctx = texture.getContext('2d')
  const shade = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  shade.addColorStop(0, 'rgba(13,36,65,.30)')
  shade.addColorStop(1, 'rgba(13,36,65,0)')
  ctx.fillStyle = shade
  ctx.fillRect(0, 0, 128, 128)
  const shadow = new T.Mesh(
    new T.PlaneGeometry(1.8, 1.25),
    new T.MeshBasicMaterial({ transparent: true, depthWrite: false, map: new T.CanvasTexture(texture) }),
  )
  shadow.rotation.x = -Math.PI / 2
  world.add(shadow)
  const wall = new T.Mesh(
    new T.PlaneGeometry(12, 3),
    new T.MeshBasicMaterial({
      color: 0x346786,
      side: T.DoubleSide,
      opacity: 0.24,
      transparent: true,
      depthWrite: false,
    }),
  )
  world.add(wall)
  const dot = (color, r) => {
    const m = new T.Mesh(
      new T.SphereGeometry(r, 20, 12),
      new T.MeshBasicMaterial({ color, depthTest: false, depthWrite: false }),
    )
    m.renderOrder = 21
    world.add(m)
    return m
  }
  const origin = dot(0x007b79, 0.047),
    live = dot(0xf05120, 0.027),
    overlap = dot(0xf05120, 0.035)
  const boundary = dot(0x007b79, 0.038)
  const line = new T.Mesh(
    new T.CylinderGeometry(0.009, 0.009, 1, 12),
    new T.MeshBasicMaterial({ color: 0xf05120, depthTest: false, depthWrite: false }),
  )
  line.renderOrder = 20
  world.add(line)
  const depthLine = line.clone()
  world.add(depthLine)
  let path,
    test,
    time = 0,
    playing = false,
    until = 0,
    speed = 1,
    last = 0
  function draw() {
    renderer.render(world, camera)
  }
  function seek(t) {
    time = Math.max(0, Math.min(t, Number($('time').max)))
    $('time').value = time
    $('seconds').textContent = time.toFixed(3) + ' s'
    const s = sample(rig, path, time, test.clock === 'study' ? 'distance' : test.clock)
    if (test.clock === 'study') {
      const name = 'Study_' + path.id
      rig.pose({ [name]: Math.min(time, Number($('time').max) - 1e-7) }, { [name]: 1 })
    }
    const c = test.contacts.find((c) => time >= c.start - 1e-7 && time <= c.stop + 1e-7)
    live.visible = origin.visible = line.visible = Boolean(c)
    boundary.visible = depthLine.visible = overlap.visible = false
    if (c) {
      origin.position.fromArray(c.mark)
      rig.vertex(c.vertexId, live.position)
      line.position.lerpVectors(live.position, origin.position, 0.5)
      const d = live.position.clone().sub(origin.position)
      line.scale.y = d.length()
      line.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize())
    }
    if (test.wallVertex !== null) {
      rig.vertex(test.wallVertex, overlap.position)
      boundary.visible = depthLine.visible = overlap.visible = overlap.position.z < path.wallZ
      if (overlap.visible) {
        boundary.position.copy(overlap.position)
        boundary.position.z = path.wallZ
        depthLine.position.lerpVectors(boundary.position, overlap.position, 0.5)
        depthLine.rotation.x = Math.PI / 2
        depthLine.scale.y = boundary.position.z - overlap.position.z
      }
    }
    $('legendStart').textContent = overlap.visible ? 'Wall plane' : 'Touchdown'
    $('legendEnd').textContent = overlap.visible ? 'Glove point' : 'Current point'
    if (overlap.visible) origin.visible = live.visible = line.visible = false
    $('state').textContent =
      (s.mix === 0 ? 'Idle' : s.mix === 1 ? 'Run' : 'Idle / Run') + (c ? ' · ' + c.side + ' plant' : '')
    $('velocity').textContent = s.speed.toFixed(2) + ' m/s'
    $('hands').textContent =
      (
        100 *
        rig.sockets.left
          .getWorldPosition(new T.Vector3())
          .distanceTo(rig.sockets.right.getWorldPosition(new T.Vector3()))
      ).toFixed(1) + ' cm'
    $('depth').textContent =
      Math.max(0, -1000 * Math.min(...rig.soles.flat().map((i) => rig.vertex(i).y))).toFixed(2) + ' mm'
    shadow.position.set(s.x, 0, s.z)
    const target = new T.Vector3(s.x, 0.83, s.z)
    camera.position.add(target.clone().sub(controls.target))
    controls.target.copy(target)
    if (helper.overlay.visible) helper.refresh()
    controls.update()
    draw()
  }
  function reset() {
    const pos =
      path.id === 'turn' ? [3.86, 1.34, -0.88] : path.id === 'wall' ? [3.95, 0.82, 0.43] : [3.74, 1.1, -1.44]
    camera.position.copy(controls.target).add(vec(pos))
    controls.update()
    draw()
  }
  function stop() {
    playing = false
    renderer.setAnimationLoop(null)
    $('play').textContent = time >= Number($('time').max) ? 'Replay' : 'Play'
  }
  function play(end, rate) {
    until = end
    speed = rate
    playing = true
    last = performance.now()
    $('play').textContent = 'Pause'
    renderer.setAnimationLoop((now) => {
      const dt = Math.max(0, (now - last) / 1000)
      last = now
      seek(Math.min(until, time + speed * dt))
      if (time >= until - 1e-7) stop()
    })
  }
  function choose(p) {
    stop()
    path = p
    const study = $('clock').value === 'study'
    test = study ? results.studies[p.id] : path.tests[$('clock').value]
    for (const el of $('cases').children) el.setAttribute('aria-pressed', el.dataset.id === path.id)
    wall.visible = path.id === 'wall'
    wall.position.set(0, 1.5, path.wallZ)
    $('wall').hidden = !wall.visible
    $('time').max = (path.rows.length - 1) * path.dt
    $('mm').textContent = test.worst.peakMm.toFixed(2) + ' mm'
    $('mm').style.color = test.worst.peakMm < 0.5 ? '#00736d' : '#bf3d1e'
    $('when').textContent =
      test.worst.side +
      ' shoe · ' +
      test.worst.at.toFixed(3) +
      ' s · ' +
      test.contacts.length +
      ' full plants'
    $('finding').textContent = study
      ? 'Recorded path only. Original drift was ' +
        path.tests.distance.worst.peakMm.toFixed(2) +
        ' mm. ' +
        (wall.visible
          ? 'The tucked pose clears the wall in this test.'
          : 'These keys anticipate the recorded motion.')
      : wall.visible
        ? 'The glove crosses the wall plane by up to ' +
          (test.wallDepthMm / 10).toFixed(1) +
          ' cm. The controller stays outside.'
        : p.id === 'straight'
          ? 'The run covers 1.90 m per cycle. Switch playback clocks to inspect speed dips.'
          : 'The heading trails travel by up to ' +
            test.maxHeadingLagDeg.toFixed(1) +
            '°. A forward stride rotates through the plant.'
    seek(test.worst.at)
    stop()
    reset()
  }
  for (const p of data.paths) {
    const b = document.createElement('button')
    b.textContent = p.label
    b.dataset.id = p.id
    b.onclick = () => choose(p)
    $('cases').append(b)
  }
  for (const row of data.fades) {
    const tr = document.createElement('tr')
    for (const value of [
      row.from + ' → ' + row.to,
      row.seconds + ' s',
      row.penetrationMm.toFixed(2) + ' mm',
      row.alignedMm.toFixed(2) + ' mm',
    ]) {
      const td = document.createElement('td')
      td.textContent = value
      tr.append(td)
    }
    $('fades').append(tr)
  }
  $('grips').textContent =
    'At rest, each hand anchor is ' +
    (data.grips[0].differenceMm / 10).toFixed(1) +
    ' cm from its placeholder position. The gold markers follow the hands when Skeleton is on.'
  $('spans').textContent =
    'Distance between hands in free motion · ' +
    data.spans.map((c) => c.clip + ' ' + c.minM.toFixed(2) + '–' + c.maxM.toFixed(2) + ' m').join(' · ')
  $('clock').onchange = () => {
    const current = time
    choose(path)
    seek(current)
    stop()
  }
  $('play').onclick = () => {
    if (playing) return stop()
    const end = Number($('time').max)
    if (time >= end - 0.0001) seek(0)
    play(end, Number($('speed').value))
  }
  $('speed').onchange = () => {
    speed = Number($('speed').value)
  }
  $('time').oninput = () => {
    seek($('time').valueAsNumber)
    stop()
  }
  $('slow').onclick = () => {
    stop()
    const contact = test.contacts.find((c) => time >= c.start - 1e-7 && time <= c.stop + 1e-7) ?? test.worst
    seek(contact.start)
    $('speed').value = '0.125'
    play(contact.stop, 0.125)
  }
  $('peak').onclick = () => {
    seek(test.worst.at)
    stop()
  }
  $('wall').onclick = () => {
    seek(test.wallAt)
    stop()
  }
  $('reset').onclick = reset
  $('bones').onclick = () => {
    helper.overlay.visible = !helper.overlay.visible
    $('bones').setAttribute('aria-pressed', helper.overlay.visible)
    seek(time)
  }
  controls.addEventListener('change', draw)
  new ResizeObserver(() => {
    camera.aspect = stage.clientWidth / stage.clientHeight
    camera.updateProjectionMatrix()
    renderer.setSize(stage.clientWidth, stage.clientHeight, false)
    draw()
  }).observe(stage)
  choose(data.paths[1])
  seek(path.tests.distance.worst.at)
  $('play').disabled = false
  $('status').textContent =
    'Compare the authored study with the original playback on each recorded path. Only the viewer applies the study.'
}
main().catch((e) => {
  $('status').textContent = e.message
  console.error(e)
})
