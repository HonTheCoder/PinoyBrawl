import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import R from '@dimforge/rapier3d-compat'
import { PerspectiveCamera, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { prepareSurface } from '../src/animation/Portrait.ts'
import { OrbitCamera } from '../src/camera/OrbitCamera.ts'
import { SpectatorCamera } from '../src/camera/SpectatorCamera.ts'
import { PlayerController } from '../src/characters/PlayerController.ts'
import { Contact } from '../src/combat/Contact.ts'
import { Fighter, MAX_HP } from '../src/combat/Fighter.ts'
import { SparringAI } from '../src/combat/SparringAI.ts'
import { cuts, sourceTime, SHOW_SECONDS } from '../src/combat/ShowTiming.ts'
import { createWorld, WORLD_GROUPS } from '../src/physics/playgroundPhysics.ts'
import { roster } from '../src/ui/Roster.ts'

await R.init()

test('dialogue cuts share one source clock, with a clean tail before combat', () => {
  assert.equal(SHOW_SECONDS, 12.4)
  for (const [i, cut] of cuts.entries()) {
    const stop = cuts[i + 1]?.at ?? SHOW_SECONDS
    assert.equal(sourceTime(cut.at), cut.from)
    assert.equal(sourceTime(cut.at + 1), cut.from + 1)
    assert(cut.to - cut.from <= stop - cut.at)
    assert.equal(sourceTime(stop - .01), cut.to)
  }
})

test('each roster head gets one painted surface, preserving the original skeleton and all body vertices', async () => {
  globalThis.self = globalThis
  globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} })
  for (const entry of roster) {
    const bytes = await readFile(entry.url)
    const model = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '')
    const { geometry } = model.scene.getObjectByProperty('isSkinnedMesh',true)
    const original = geometry.getIndex()
    const pos = geometry.getAttribute('position'), skin = geometry.getAttribute('skinWeight')
    prepareSurface(geometry)
    const attr = geometry.getAttribute('portrait')
    assert(attr, entry.name)
    assert.equal(geometry.getAttribute('position'), pos)
    assert.equal(geometry.getAttribute('skinWeight'), skin)
    const kept = geometry.getIndex()
    assert(kept.count < original.count)
    const used = new Set(kept.array)
    assert([...used].some(i => attr.getZ(i) > 230))
    for (const i of original.array) if (!used.has(i)) {
      assert(pos.getY(i) > 1.1 && pos.getY(i) < 1.51 && pos.getZ(i) > .14, entry.name)
    }
    prepareSurface(geometry)
    assert.equal(geometry.getIndex(), kept)
  }
})

test('higher difficulty reads an opponent grip earlier with the same legal reach and health', t => {
  const world = createWorld()
  t.after(() => world.free())
  const fighter = x => new Fighter(new PlayerController(world, true, { x, y: 0, z: 0, heading: 0 }))
  const cpu = fighter(0), rival = fighter(.96)
  const contact = new Contact(world)
  const ai = new SparringAI(world)
  world.step()
  const response = []
  for (const difficulty of ['Easy','Normal','Hard']) {
    ai.difficulty = difficulty
    ai.reset()
    rival.grip = 0
    for (let i=1;i<=115;i++) ai.decide(i, 16, cpu, rival, contact, false)
    rival.grip = 3
    for (let i=1;i<=30;i++) {
      ai.decide(i+115, 16, cpu, rival, contact, false)
      if (ai.hands) { response.push(i); break }
    }
    assert.equal(cpu.consciousness, MAX_HP)
    assert.equal(cpu.balance, 100)
    assert.equal(cpu.grip, 0)
  }
  assert.deepEqual(response, [25,15,9])
})

function seat(x) {
  return { p: [x,0,0], target: -1, pose: { out: '', consciousness: 160 } }
}
test('spectator holds each shot, covers the danger, respects manual focus and replaces eliminated subjects', () => {
  const director = new SpectatorCamera()
  const players = [seat(0), seat(1), seat(2), seat(7)]
  players[0].pose.out = 'Ring out'
  const frame = (tick, events = []) => director.update({players, tick, events})
  frame(3,[{type:'throw',who:2,attacker:-1,force:40}])
  assert.equal(director.focus, 2)
  assert.equal(director.partner, 1)
  players[3].pose.critical = 120
  frame(150)
  assert.equal(director.focus, 2)
  frame(171)
  assert.equal(director.focus, 3)
  director.key('ArrowRight')
  assert.equal(director.mode, 'Follow')
  assert.equal(director.focus, 1)
  frame(420)
  assert.equal(director.focus, 1)
  players[1].pose.out = 'Knockout'
  frame(423)
  assert.equal(director.focus, 3)
  director.key('Digit1')
  frame(660, [{type:'bike',who:2,attacker:-1,force:56}])
  assert.equal(director.focus, 3)
  director.key('Digit3')
  director.reset()
  assert.equal(director.focus, -1)
  assert.equal(director.mode, 'Cinematic')
  assert.equal(director.key('ArrowLeft'), false)
})

test('free camera sweeps against walls and obeys arena limits, directed camera cannot pan through a wall', t => {
  const world = createWorld()
  t.after(() => world.free())
  world.createCollider(R.ColliderDesc.cuboid(4,3,.05).setTranslation(0,2,1).setCollisionGroups(WORLD_GROUPS))
  world.step()
  const camera = new PerspectiveCamera(), orbit = new OrbitCamera(), director = new SpectatorCamera()
  orbit.reset(0)
  camera.position.set(0, 2, 0)
  const move = (forward, right, up) => {
    for (let i=0;i<200;i++) director.fly(camera, world, orbit, { forward, right, up }, 1/60)
  }
  move(1,0,0)
  assert(camera.position.z > .6 && camera.position.z < .8)
  move(0,0,1)
  move(0,1,0)
  assert.equal(camera.position.y,8)
  assert.equal(camera.position.x,-12)
  for (let i=0;i<100;i++) {
    const yaw = orbit.controlYaw
    const pivot = director.compose(orbit, world, new Vector3(), new Vector3(.2,0,4), 1/60)
    assert(pivot.z < .8)
    assert(Math.abs(orbit.controlYaw - yaw) <= 1/60 + 1e-6)
  }
})
