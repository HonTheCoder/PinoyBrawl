import './lab.css'
import R from '@dimforge/rapier3d-compat'
import { Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OrbitCamera } from '../camera/OrbitCamera.ts'
import { PlaygroundInput } from '../input/PlaygroundInput.ts'
import { STEP_SECONDS as dt } from '../physics/playgroundPhysics.ts'
import { ActiveBody, dimensions } from './ActiveBody.ts'
import { Skin, SKIN_URL } from './Skin.ts'
import { Court } from './Court.ts'

const ui = (id: string) => document.getElementById(id)!
const capture = ui('capture') as HTMLButtonElement
const guide = ui('guide')
const lifetime = new AbortController()
async function start() {
  const [, asset] = await Promise.all([R.init(), new GLTFLoader().loadAsync(SKIN_URL.href)])
  if (lifetime.signal.aborted) return
  const body = new ActiveBody()
  const court = new Court(body, ui('stage'))
  const skin = new Skin(asset.scene, body)
  court.scene.add(asset.scene)
  const camera = new OrbitCamera()
  const feet = new Vector3()
  const head = new Vector3()
  const signal = lifetime.signal
  const input = new PlaygroundInput(
    court.renderer.domElement,
    capture,
    (x, y) => camera.lookPointer(x, y),
    (active) => {
      if (!active) camera.settleLook()
      capture.hidden = active
      capture.textContent = 'Resume lab'
      guide.hidden = active
    },
    () => {
      guide.textContent = 'Mouse capture unavailable. Click again to retry.'
    },
  )
  const reset = () => {
    body.reset()
    camera.reset(0)
    input.setSupport(0)
    court.capture()
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.code === 'KeyR' && !e.repeat) reset()
    },
    { signal },
  )
  window.addEventListener('resize', () => court.resize(), { signal })
  court.resize()
  capture.disabled = false
  capture.textContent = 'Enter lab'
  let last = performance.now(),
    debt = 0,
    frame = 0
  function update(now: number) {
    const elapsed = Math.min((now - last) / 1000, 6 * dt)
    last = now
    camera.advanceLook(elapsed)
    debt += elapsed
    while (debt >= dt) {
      const grab = input.readGrabs()
      const controls = input.read(body.grounded, !!body.support, body.support)
      court.capture()
      body.step({
        ...controls,
        yaw: camera.controlYaw,
        pitch: camera.aimPitch,
        held: grab.active ? grab.held : 0,
        released: grab.released,
        reel: controls.reelIntent,
      })
      input.setSupport(body.support)
      debt -= dt
    }
    skin.update(debt / dt)
    feet.lerpVectors(body.pelvis.previous, body.pelvis.body.translation(), debt / dt)
    feet.y -= dimensions.hips
    head.lerpVectors(body.head.previous, body.head.body.translation(), debt / dt)
    camera.follow(court.camera, body.world, feet, elapsed, head)
    court.render(debt / dt)
    const status = body.support
      ? body.grounded
        ? 'Braced'
        : 'Hanging'
      : body.held
        ? 'Holding'
        : !body.grounded
          ? 'Airborne'
          : body.speed > 4
            ? 'Running'
            : body.speed > 0.15
              ? 'Walking'
              : 'Standing'
    ui('state').textContent = status
    ui('aim').textContent =
      'Aim ' +
      Math.round(camera.aimDegrees) +
      '°  ·  Hips ' +
      body.pelvis.body.translation().y.toFixed(2) +
      ' m'
    ui('speed').textContent = body.speed.toFixed(1) + ' m/s'
    for (const h of body.hands) {
      const label = ui(h.bit === 1 ? 'left' : 'right')
      label.className = h.grip ? 'on' : h.amount > 0.08 ? 'reach' : ''
      label.textContent = (h.bit === 1 ? 'L · ' : 'R · ') + (h.grip ? 'Grip' : h.amount > 0.08 ? 'Reach' : 'Free')
    }
    frame = requestAnimationFrame(update)
  }
  frame = requestAnimationFrame(update)
  signal.addEventListener(
    'abort',
    () => {
      cancelAnimationFrame(frame)
      input.dispose()
      body.world.free()
      court.renderer.dispose()
      court.renderer.domElement.remove()
    },
    { once: true },
  )
}
start().catch((error) => {
  capture.textContent = 'Lab unavailable'
  guide.textContent = String(error)
  console.error(error)
})
if (import.meta.hot) import.meta.hot.dispose(() => lifetime.abort())
