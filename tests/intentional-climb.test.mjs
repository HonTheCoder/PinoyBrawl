import assert from 'node:assert/strict'
import { test } from 'node:test'
import RAPIER from '@dimforge/rapier3d-compat'
import { Vector3 } from 'three'
import { OrbitCamera } from '../src/camera/OrbitCamera.ts'
import { PlayerController } from '../src/characters/PlayerController.ts'
import { PlaygroundInput } from '../src/input/PlaygroundInput.ts'
import { StickyHands } from '../src/interactions/StickyHands.ts'
import { createPhysics } from '../src/physics/playgroundPhysics.ts'

await RAPIER.init()

function controls(t) {
  const camera = new OrbitCamera()
  const canvas = new EventTarget()
  globalThis.window = Object.assign(new EventTarget(), { performance })
  globalThis.document = Object.assign(new EventTarget(), {
    pointerLockElement: canvas, hasFocus: () => false, exitPointerLock() {},
  })
  const input = new PlaygroundInput(canvas, new EventTarget(), (x, y) => camera.look(x, y), () => {}, () => {})
  t.after(() => {
    input.dispose()
    delete globalThis.window
    delete globalThis.document
  })
  const send = (target, type, data) => target.dispatchEvent(Object.assign(new Event(type), data))
  send(document, 'pointerlockchange')
  return {
    input, camera, canvas,
    key: (code, down = true) => send(window, down ? 'keydown' : 'keyup', { code }),
    mouse: (button, down = true) => send(down ? document : window, down ? 'mousedown' : 'mouseup', { button }),
    drag: (movementX, movementY) => send(document, 'mousemove', { movementX, movementY }),
    unlock() {
      document.pointerLockElement = null
      send(document, 'pointerlockchange')
    },
  }
}

test('only a held, supported hand can spend a Shift drag, with no replay on reacquisition', t => {
  const { input, key, mouse, drag, unlock, canvas } = controls(t)
  key('ShiftRight')
  mouse(0)
  drag(20, 900)
  key('Space')
  const ground = input.read(true, false, 0)
  assert(ground.sprint && ground.jump && !ground.reelIntent)
  assert(!input.read(false, false, 0).sprint)
  input.setSupport(1)
  key('Space')
  const anchored = input.read(true, true, 1)
  assert(!anchored.sprint && !anchored.jump && !anchored.reelIntent)
  drag(100, 0)
  assert.equal(input.read(false, true, 1).reelIntent, 0)
  drag(0, 1e6)
  let total = 0
  for (let i = 0; i < 120; ++i) {
    const { reelIntent } = input.read(false, true, 1)
    assert(reelIntent >= -1 && reelIntent <= 0)
    total -= reelIntent
  }
  assert(Math.abs(total - 90) < 0.001)
  drag(0, -100)
  assert(input.read(false, true, 1).reelIntent > 0)
  drag(0, 100)
  assert(input.read(false, true, 1).reelIntent < 0)
  key('ShiftRight', false)
  key('ShiftLeft')
  assert.equal(input.read(false, true, 1).reelIntent, 0)
  drag(0, 350)
  mouse(0, false)
  mouse(0)
  input.setSupport(1)
  assert.equal(input.read(false, true, 1).reelIntent, 0)
  drag(0, 350)
  assert.equal(input.read(false, true, 0).reelIntent, 0)
  input.setSupport(1)
  drag(0, 350)
  unlock()
  const lost = input.read(false, false, 0)
  assert(!lost.shift && !lost.jump && !lost.reelIntent && !input.readGrabs().active)
  assert(input.readCarry().cancelled && !input.readGrabs().held)
  // A new tap can precede the pointerlockchange notification on recapture.
  document.pointerLockElement = canvas
  key('KeyF')
  key('KeyF', false)
  assert(input.readGrabs().active)
  assert.notEqual(input.readCarry().releasedSeconds, null)
})

for (const hybrid of [false, true]) {
  test(`${hybrid ? 'jointed wrists' : 'cables'} keep their length on orbit and respond to delayed Shift strokes`, t => {
    const { input, mouse, key, drag, camera } = controls(t)
    const { world, props, surfaces } = createPhysics()
    t.after(() => world.free())
    const player = new PlayerController(world, hybrid, { x: 1.5, y: 0.001, z: 6.91, heading: 0 })
    const hands = new StickyHands(world, props, surfaces)
    const aim = new Vector3()
    let peakPull = 0
    let maxJoint = 0
    let maxWrist = 0
    let pelvisTilt = 0
    let torsoTilt = 0
    const tilt = part => Math.acos(new Vector3(0, 1, 0).applyQuaternion(part.body.rotation()).y) * 180 / Math.PI
    const step = n => {
      for (let i = 0; i < n; ++i) {
        const force = hands.step(input.readGrabs(), player, camera.aimDirection(aim))
        const mask = Number(!!hands.leftAnchor) | (Number(!!hands.rightAnchor) << 1)
        const control = input.read(player.grounded, !!(mask || player.hang.count || player.hybrid?.mode), mask)
        assert(!control.sprint && !control.jump)
        player.move(control, camera.yaw, force, hands.leftAnchor, hands.rightAnchor, control.reelIntent,
          d => hands.limitTravel(d), undefined, [hands.reachingPoint(1), hands.reachingPoint(2)])
        if (hybrid) hands.rejectSurfaceGrips(player.hybrid.readRejectedGrips())
        world.step()
        player.capturePosition()
        input.setSupport(player.supportHands)
        if (player.hybrid?.mode) {
          maxJoint = Math.max(maxJoint, player.hybrid.articulationError())
          maxWrist = Math.max(maxWrist, player.hybrid.wristError())
          if (player.supportHands && !control.reelIntent) {
            pelvisTilt = Math.max(pelvisTilt, tilt(player.hybrid.pelvis))
            torsoTilt = Math.max(torsoTilt, tilt(player.hybrid.torso))
          }
        }
        peakPull = Math.max(peakPull, player.hang.pullAssistance)
        assert(player.hang.tension <= 780.001)
      }
    }
    world.step()
    step(18)
    drag(0, -450)
    mouse(0)
    step(100)
    const anchor = hands.leftAnchor.point.clone()
    const line = hybrid ? player.hybrid.hands[0] : player.hang.lines[0]
    const length = line.length
    drag(-1100, 1200)
    step(30)
    assert.equal(camera.aimDegrees, -87)
    assert.equal(camera.yaw, 2.75)
    drag(1100, -1600)
    step(30)
    assert.equal(camera.aimDegrees, 87)
    key('ShiftLeft')
    key('Space')
    step(12)
    assert.equal(line.length, length)
    assert.equal(peakPull, 0)
    assert.equal(player.supportHands, 1)
    if (hybrid) {
      t.diagnostic(JSON.stringify({ pelvisTilt, torsoTilt }))
      assert(pelvisTilt > 0 && pelvisTilt < 30 && torsoTilt > 0 && torsoTilt < 30)
    }
    const start = player.position.y
    drag(-90, 440)
    step(94)
    const top = player.position.y
    assert(top > start + 0.12 && line.length < length && peakPull > 0)
    assert(camera.yaw > 0.2 && camera.aimDegrees < 35)
    assert.deepEqual(hands.leftAnchor.point, anchor)
    drag(0, -420)
    step(86)
    assert(player.position.y < top - 0.10 && player.supportHands === 1)
    assert(maxJoint < 0.055 && maxWrist < 0.035)
    t.diagnostic(JSON.stringify({ start, top, lowered: player.position.y, peakPull, maxJoint, maxWrist }))
    key('ShiftLeft', false)
    mouse(0, false)
    step(1)
    assert.equal(player.supportHands, 0)
    assert.equal(player.hang.pullAssistance, 0)
    step(220)
    assert(player.grounded && !player.hybrid?.mode)
  })
}
