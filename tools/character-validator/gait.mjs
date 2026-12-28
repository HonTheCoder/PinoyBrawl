import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import modelURL from '../../assets-source/characters/base_humanoid/review/base-motion-run.glb?url'
import data from '../../assets-source/characters/base_humanoid/review/validation-run.json'

const $ = (selector) => document.querySelector(selector)
const rate = $('#rate'),
  foot = $('#foot'),
  progress = $('#progress')
const testCases = data.cases.filter((c) => c.Hz === 0)
const [reference, ...walkTargets] = testCases
const targets = [
  {
    clip: 'Run',
    speed: data.run.speed,
    stanceS: data.run.support,
    stepsPerSecond: data.run.stepsPerSecond,
    rate: 1,
  },
  ...walkTargets,
]
for (const c of targets)
  rate.add(
    new Option(
      (c.clip || 'Walk') + ' ' + c.rate.toLocaleString('en-US', { maximumFractionDigits: 3 }) + '×',
      c.clip || c.rate,
    ),
  )
if (new URLSearchParams(location.search).has('walk')) rate.selectedIndex = 1
$('#natural').textContent = reference.speed.toFixed(3) + ' m/s'
$('#target').textContent = data.walkSpeed.toFixed(1) + ' m/s'
foot.value = '1'

// World coordinates are fixed. Mirror the viewing direction for the other
// shoe so the foot being measured always faces the camera.
async function pane(host, bytes, output) {
  const { scene: actor, animations } = await new GLTFLoader().parseAsync(bytes, '')
  let current
  const mixer = new T.AnimationMixer(actor)

  const scene = new T.Scene()
  scene.add(actor, new T.HemisphereLight(0xfffaff, 0xffdfd5, 1.55))
  for (const [color, power, x, y, z] of [
    [0xfff1df, 2.1, 0, 5, 3],
    [0xbfe4ff, 1.6, 0, 3, -4],
  ]) {
    const light = new T.DirectionalLight(color, power)
    light.position.set(x, y, z)
    scene.add(light)
  }
  const mesh = actor.getObjectByName('DraftBody')
  const { position, skinIndex } = mesh.geometry.attributes
  const groups = ['left', 'right'].map((side) => {
    const index = mesh.skeleton.bones.findIndex((b) => b.name === 'draft_' + side + 'Foot')
    return Array.from({ length: position.count }, (_, i) => i).filter(
      (i) => Math.abs(position.getY(i)) < 1e-6 && skinIndex.getX(i) === index,
    )
  })
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true })
  const width = 4.1,
    height = width / 1.7
  const camera = new T.OrthographicCamera(-width / 2, width / 2, height / 2, -height / 2, 0.1, 15)
  camera.position.set(0, 0.76, 6)
  const layer = document.createElement('canvas'),
    ctx = layer.getContext('2d')
  layer.width = 1360
  layer.height = 800
  host.append(renderer.domElement, layer)
  function draw(c, p) {
    const which = Number(foot.value)
    const sign = which === 1 ? 1 : -1
    actor.rotation.y = (sign * Math.PI) / 2
    const clip = animations.find((a) => a.name === (c.clip || 'Walk'))
    if (clip !== current) {
      mixer.stopAllAction()
      mixer.clipAction(clip).reset().play()
      current = clip
    }
    camera.position.x = sign * ((c.speed * c.stanceS) / 2)
    function sole(t) {
      actor.position.x = sign * c.speed * c.stanceS * t
      mixer.setTime((which * clip.duration) / 2 + t * (c.clip ? data.run.support : data.supportS))
      actor.updateMatrixWorld(true)
      const point = new T.Vector3(),
        center = new T.Vector3()
      for (const i of groups[which]) center.add(mesh.getVertexPosition(i, point))
      return mesh.localToWorld(center.divideScalar(groups[which].length)).x
    }
    const start = sole(0),
      end = sole(p)
    const slip = Math.abs(start - end)
    const color = slip < 0.0005 ? '#00736d' : '#d83414'
    output.style.color = color
    output.textContent = slip < 0.0005 ? '<0.5 mm' : slip.toFixed(4) + ' m'
    const w = host.clientWidth,
      h = host.clientHeight
    const dpr = Math.min(devicePixelRatio, 2)
    if (
      renderer.domElement.width !== Math.round(w * dpr) ||
      renderer.domElement.height !== Math.round(h * dpr)
    )
      renderer.setSize(Math.round(w * dpr), Math.round(h * dpr), false)
    renderer.render(scene, camera)
    const X = (x) => (0.5 + (x - camera.position.x) / width) * layer.width
    const floor = (0.5 + camera.position.y / height) * layer.height
    ctx.clearRect(0, 0, layer.width, layer.height)
    ctx.fillStyle = '#a8b8c7'
    ctx.fillRect(0, floor, layer.width, 3)
    for (let j = -14; j <= 14; j++) ctx.fillRect(X(start + j * 0.25) - 1, floor, 3, j % 4 === 0 ? 39 : 20)
    ctx.strokeStyle = '#34485a'
    ctx.lineWidth = 4
    ctx.setLineDash([10, 10])
    ctx.beginPath()
    ctx.moveTo(X(start), floor - 155)
    ctx.lineTo(X(start), floor + 82)
    ctx.stroke()
    ctx.fillStyle = color
    ctx.fillRect(Math.min(X(start), X(end)), floor + 55, Math.abs(X(end) - X(start)), 9)
    ctx.fillRect(X(end) - 3, floor - 5, 6, 72)
    ctx.beginPath()
    ctx.arc(X(end), floor, 12, 0, Math.PI * 2)
    ctx.fill()
  }
  return draw
}
async function main() {
  const response = await fetch(modelURL)
  if (!response.ok) throw new Error('Review GLB is unavailable.')
  const bytes = await response.arrayBuffer()
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  if ([...hash].map((v) => v.toString(16).padStart(2, '0')).join('') !== data.sha256)
    throw new Error('The report and GLB differ. Rerun check-gait.mjs --run --report.')
  const panes = await Promise.all(
    [...document.querySelectorAll('.scene')].map((host, i) =>
      pane(host, bytes, i ? $('#result') : $('#baseline')),
    ),
  )
  let running = false,
    start
  function refresh() {
    const p = progress.valueAsNumber / 1000
    const c = targets[rate.selectedIndex]
    $('#percent').value = Math.round(p * 100) + '%'
    const baseline = c.clip ? walkTargets[0] : reference
    $('#ref-label').textContent = c.clip ? 'WALK' : 'WALK REFERENCE'
    $('#natural').textContent = baseline.speed.toFixed(c.clip ? 1 : 3) + ' m/s'
    panes[0](baseline, p)
    panes[1](c, p)
    const replayNote = $('#replay-note')
    replayNote.hidden = !c.clip
    if (c.clip) {
      const peak = (mode) => Math.max(...data.traces.map((t) => t.runReplay[mode].worstOf16Mm))
      replayNote.textContent =
        'Controller replay with speed changes · Worst drift across both soles was ' +
        peak('elapsed').toFixed(1) +
        ' mm at fixed playback and ' +
        peak('distanceMatched').toFixed(2) +
        ' mm with playback matched to travel.'
      const result = data.run.results[Number(foot.value)]
      $('#info').textContent =
        'At 3.8 m/s, Walk plants for 0.54 s and Run for 0.10 s. Peak Run drift across the sole was ' +
        result.peakMm.toFixed(3) +
        ' mm at 4 steps/s.'
      return
    }
    $('#info').textContent =
      'At ' +
      rate.selectedOptions[0].text +
      ', the gameplay plant lasts ' +
      c.stanceS.toFixed(3) +
      ' s at ' +
      c.stepsPerSecond.toFixed(2) +
      ' steps/s. ' +
      (c.rate > 5
        ? 'The shoe stays planted, but the cadence is too fast for a natural walk.'
        : 'The shoe slides forward during contact.')
  }
  function stop() {
    running = false
    $('#play').textContent = progress.valueAsNumber === 1000 ? 'Replay' : 'Play'
  }
  function frame(now) {
    if (!running) return
    progress.value = Math.min(1000, (now - start) / 2)
    refresh()
    if (progress.valueAsNumber === 1000) stop()
    else requestAnimationFrame(frame)
  }
  $('#play').disabled = progress.disabled = false
  $('#play').onclick = () => {
    if (running) return stop()
    if (progress.valueAsNumber === 1000) progress.value = 0
    start = performance.now() - progress.valueAsNumber * 2
    running = true
    $('#play').textContent = 'Pause'
    requestAnimationFrame(frame)
  }
  progress.oninput = () => {
    stop()
    refresh()
  }
  foot.onchange = rate.onchange = refresh
  new ResizeObserver(refresh).observe($('.scene'))
  refresh()
}
main().catch((e) => {
  $('#info').textContent = e.message
  console.error(e)
})
