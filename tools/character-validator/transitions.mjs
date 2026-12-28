import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { mount } from './replay.mjs'
import { travelAt } from './author-transitions.mjs'
import model from '../../apps/client/public/assets/characters/base-humanoid.glb?url'
import url from './transitions.glb?url'
import report from './transitions.json'

const $ = (id) => document.getElementById(id)
async function load(location, expected) {
  const bytes = await (await fetch(location)).arrayBuffer()
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  if (Array.from(hash, (n) => n.toString(16).padStart(2, '0')).join('') !== expected)
    throw Error('Rebuild the transition measurements for these assets.')
  return new GLTFLoader().parseAsync(bytes, '')
}
async function main() {
  const [{ scene, animations }, extra] = await Promise.all([
    load(model, report.source),
    load(url, report.sha256),
  ])
  const actors = [mount(scene, animations), mount(clone(scene), extra.animations)]
  const stage = $('stage')
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true })
  const scale = Math.min(devicePixelRatio, 2)
  renderer.setPixelRatio(scale)
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 24)
  camera.position.set(0, 1.05, 6)
  camera.lookAt(0, 0.84, 0)
  camera.updateMatrixWorld()
  const world = new T.Scene()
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
  const layer = document.createElement('canvas')
  const ctx = layer.getContext('2d')
  stage.append(layer, renderer.domElement)
  const marks = document.createElement('canvas')
  const pen = marks.getContext('2d')
  stage.append(marks)
  let spec,
    playing = false,
    last = 0,
    progress = 0.5
  function draw() {
    const w = stage.clientWidth,
      h = stage.clientHeight
    const px = Math.min((h - 95) / 2, w / 4.1)
    const center = h / 2 + 30
    const floor = center + 0.84 * px
    ctx.clearRect(0, 0, w, h)
    pen.clearRect(0, 0, w, h)
    const t = spec.seconds * progress
    const which = spec.side === 'left' ? 0 : 1
    const sign = which === 0 ? -1 : 1
    const move = travelAt(spec, progress) - spec.distance / 2
    camera.left = -w / (2 * px)
    camera.right = -camera.left
    camera.bottom = -(h - center) / px
    camera.top = center / px
    camera.updateProjectionMatrix()
    actors.forEach((rig, i) => {
      const x = w * (0.25 + 0.5 * i)
      const actor = rig.scene
      actor.position.set((x - w / 2) / px + sign * move, 0, 0)
      actor.rotation.y = (sign * Math.PI) / 2
      const { name, from, to, entry, exit, seconds } = spec
      const period = animations.find((c) => c.name === to).duration
      const ids = rig.soles[which]
      function soleX() {
        const v = new T.Vector3()
        for (const id of ids) v.add(rig.vertex(id))
        v.divideScalar(ids.length).project(camera)
        return (w * (v.x + 1)) / 2
      }
      actor.position.x = (x - w / 2) / px - (sign * spec.distance) / 2
      rig.pose(i ? { [name]: 0 } : { [from]: entry }, i ? { [name]: 1 } : { [from]: 1 })
      const start = soleX()
      actor.position.x = (x - w / 2) / px + sign * move
      if (i)
        rig.pose(
          { [name]: Math.min(t, extra.animations.find((c) => c.name === name).duration - 1e-7) },
          { [name]: 1 },
        )
      else
        rig.pose(
          { [from]: entry + t, [to]: period + exit + t - seconds },
          { [from]: 1 - progress, [to]: progress },
        )
      const end = soleX()
      const cx = x + sign * move * px
      ctx.save()
      ctx.translate(cx, floor)
      ctx.scale(0.75 * px, 0.092 * px)
      const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
      grad.addColorStop(0, '#1a345746')
      grad.addColorStop(1, '#1a345700')
      ctx.fillStyle = grad
      ctx.fillRect(-1, -1, 2, 2)
      ctx.restore()
      ctx.fillStyle = '#becbd4'
      ctx.fillRect(x - w * 0.22, floor, w * 0.44, 1.5)
      pen.fillStyle = '#00736d'
      pen.fillRect(start - 1.5, floor - 22, 3, 47)
      pen.fillStyle = '#f35721'
      pen.beginPath()
      pen.arc(end, floor + 5, 5, 0, 2 * Math.PI)
      pen.fill()
      world.add(actor)
    })
    renderer.render(world, camera)
    $('seek').value = progress * 1000
    $('percent').textContent = Math.round(100 * progress) + '%'
  }
  function resize() {
    const w = stage.clientWidth,
      h = stage.clientHeight
    renderer.setSize(w, h, false)
    for (const c of [layer, marks]) {
      c.width = w * scale
      c.height = h * scale
      c.getContext('2d').scale(scale, scale)
    }
    draw()
  }
  function stop() {
    playing = false
    renderer.setAnimationLoop(null)
    $('play').textContent = progress >= 1 ? 'Replay' : 'Play'
  }
  function choose() {
    spec = report.specs.find((s) => s.from + ' → ' + s.to === $('pair').value && s.side === $('side').value)
    for (const [prefix, item] of [
      ['before', spec.baseline],
      ['after', spec.authored],
    ]) {
      for (const key of ['Slip', 'Depth'])
        $(prefix + key).textContent = item[key.toLowerCase() + 'Mm'].toFixed(3) + ' mm'
    }
    $('status').textContent =
      'Same start and end poses · ' +
      Math.round(1000 * spec.seconds) +
      ' ms · ' +
      (spec.distance * 100).toFixed(1) +
      ' cm of simulated travel'
    progress = 0.5
    stop()
    draw()
  }
  const options = new Set(report.specs.map((s) => s.from + ' → ' + s.to))
  for (const item of options) $('pair').add(new Option(item, item))
  $('pair').value = 'Walk → Run'
  $('pair').onchange = $('side').onchange = choose
  $('download').href = url
  $('play').onclick = () => {
    if (playing) return stop()
    if (progress >= 1) progress = 0
    playing = true
    last = performance.now()
    $('play').textContent = 'Pause'
    renderer.setAnimationLoop((now) => {
      progress = Math.min(
        1,
        progress + (Math.max(0, now - last) * Number($('rate').value)) / (spec.seconds * 1000),
      )
      last = now
      draw()
      if (progress === 1) stop()
    })
  }
  $('seek').oninput = () => {
    progress = $('seek').valueAsNumber / 1000
    stop()
    draw()
  }
  choose()
  resize()
  new ResizeObserver(resize).observe(stage)
  $('play').disabled = false
}
main().catch((error) => {
  $('status').textContent = error.message
  console.error(error)
})
