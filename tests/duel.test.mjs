import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import R from '@dimforge/rapier3d-compat'
import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { OrbitCamera } from '../src/camera/OrbitCamera.ts'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { HUMANOID, HumanoidRig } from '../src/animation/HumanoidRig.ts'
import { Contact } from '../src/combat/Contact.ts'
import { Fighter, MAX_HP } from '../src/combat/Fighter.ts'
import { Banter, calls, meme } from '../src/combat/Banter.ts'
import { Duel } from '../src/combat/Duel.ts'
import { PropCarry } from '../src/interactions/PropCarry.ts'
import { StickyHands } from '../src/interactions/StickyHands.ts'
import { PlayerController } from '../src/characters/PlayerController.ts'
import { loadArena } from '../src/physics/BulaloArena.ts'
import { CAMERA_GROUPS, CAMERA_RADIUS, createWorld, WORLD_GROUPS, PROP_GROUPS } from '../src/physics/playgroundPhysics.ts'
import { Windstorm, DEFAULT_WIND } from '../src/physics/Windstorm.ts'

await R.init()
globalThis.self = globalThis
globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} })
const east = new Vector3(1, 0, 0), west = new Vector3(-1, 0, 0)
const idle = { strike: 0, recover: false, brace: false }
const released = () => ({ heldSeconds: null, releasedSeconds: null, cancelled: false })

test('Bulalo punch lines play once per exchange, switch on the audio cut and alternate with fresh retorts', t => {
  const { a, b } = fighters(t)
  const banter = new Banter(() => .31)
  const punch = { type: 'punch', fighter: a }
  assert.equal(banter.react({ type: 'swing', fighter: b }, 0), undefined)
  assert(!banter.quote)
  assert.equal(banter.react(punch, 1), 'order')
  banter.advance(2)
  assert.match(banter.quote.text, /bulalo/)
  assert.equal(banter.react(punch, 2.2), undefined)
  banter.advance(3.2)
  assert.match(banter.quote.text, /cup noodles/)
  banter.advance(4.8)
  assert(!banter.quote)
  assert.equal(banter.react(punch, 8), 'aray')
  const previous = banter.quote.text
  banter.advance(15)
  assert.equal(banter.react({ ...punch, type: 'heavy' }, 15), 'bayad')
  banter.advance(22)
  banter.react(punch, 22)
  assert.notEqual(banter.quote.text, previous)
  for (const [start, duration, , split] of Object.values(meme)) {
    assert(start + duration <= 17.53)
    if (split) assert(split > 0 && split < duration)
  }
})

test('combat jump keeps its clearance and gets both feet down in under 600 ms', t => {
  const { a, b, world } = fighters(t)
  world.createCollider(R.ColliderDesc.cuboid(3, .1, 3).setTranslation(0, -.1, 0).setCollisionGroups(WORLD_GROUPS))
  world.step()
  const actor = a.actor
  actor.opponent = b.actor
  const run = jump => {
    actor.move({ ...move(), jump }, 0)
    world.step()
    actor.capturePosition()
  }
  for (let i = 0; i < 8; i++) run(false)
  assert(actor.grounded)
  const floor = actor.position.y
  let height = 0, peak = 0, landing = 0
  for (let tick = 1; tick < 61; tick++) {
    run(tick === 1)
    if (actor.position.y - floor > height) {
      height = actor.position.y - floor
      peak = tick
    }
    if (actor.grounded) { landing = tick; break }
  }
  t.diagnostic(JSON.stringify({ height, peak, landing }))
  assert(height > .87 && height < .95)
  assert(peak >= 17 && peak <= 19)
  assert(landing > 30 && landing <= 36)
})

test('weapon banter waits for a confirmed target, respects cooldowns and clears on reset', t => {
  const { a, b } = fighters(t)
  const banter = new Banter()
  const sweep = { fighter: a, type: 'sweep', weapon: 'walis' }
  const hit = { fighter: b, type: 'weapon', weapon: 'walis' }
  banter.react(sweep, 0)
  const setup = banter.quote
  assert.equal(setup.speaker, a)
  assert.equal(banter.react(hit, .1), 'po')
  assert.equal(banter.react({ fighter: a, type: 'bike' }, .2), undefined)
  banter.advance(1)
  assert.equal(banter.quote, setup)
  banter.advance(1.45)
  assert.equal(banter.quote.speaker, b)
  banter.advance(3.6)
  assert.match(banter.quote.text, /full charge na e-bike/)
  banter.react(sweep, 3.6)
  assert.notEqual(banter.quote.text, setup.text)
  banter.advance(5.2)
  assert(!banter.quote, 'a miss must not trigger a reply')
  banter.reset()
  assert.equal(banter.react({ type: 'whiff', fighter: b }, 0), undefined)
  assert.equal(banter.quote.speaker, b)
  banter.reset()
  assert(!banter.quote)
  const tracks = Object.values(calls)
  for (let i = 0; i < tracks.length; i++) {
    const [start, span] = tracks[i]
    assert(start >= 0 && span > 0 && start + span <= (tracks[i + 1]?.[0] ?? 31.84))
  }
})

test('new reaction takes are spaced out, and the chant covers all three calls', t => {
  const { a } = fighters(t)
  const b = new Banter()
  b.open()
  assert(calls.awat[1] >= 3.5)
  assert.equal(b.react({type:'loaded'}, 2), undefined)
  assert.equal(b.react({type:'loaded'}, 4), 'sige')
  assert.equal(b.react({type:'whiff',fighter:a}, 5), undefined)
  assert.equal(b.react({type:'whiff',fighter:a}, 9), 'sablay')
  assert.equal(b.react({type:'fall'}, 10), undefined)
})

test('longer HP pool, critical recovery, exit credit and rematch reset', t => {
  const { a,b } = fighters(t)
  assert.equal(a.consciousness,180)
  b.hit(40,east,true,a)
  assert.equal(b.balance,60)
  assert(b.consciousness > 170 && b.consciousness < MAX_HP)
  b.out = 'Ring out'
  b.recordExit(2590)
  b.recordExit(2600)
  assert.equal(b.survived,2590)
  assert.equal(a.eliminations,1)
  a.reset()
  b.reset()
  assert.equal(a.eliminations + b.survived,0)
  assert.equal(b.consciousness,MAX_HP)
})

test('recorded replies switch speakers, respect pauses, and never leak into the rematch', t => {
  const { a, b } = fighters(t)
  const banter = new Banter(() => 0)
  const hit = { type: 'punch', fighter:b, attacker:a }
  assert.equal(banter.react(hit, 0), 'pakak')
  assert.equal(banter.quote.speaker,a)
  assert.equal(banter.advance(2.2),undefined)
  assert.equal(banter.react(hit,2.3),undefined)
  assert.equal(banter.advance(2.7),'paano')
  assert.equal(banter.quote.speaker,b)
  banter.advance(7)
  banter.react(hit,7)
  banter.advance(14)
  assert.equal(banter.react(hit,14),'galing')
  banter.advance(15.5)
  assert.equal(banter.quote.speaker,a)
  assert.equal(banter.react(hit,17),undefined)
  banter.advance(21)
  banter.react(hit,21)
  banter.advance(28)
  banter.react(hit,28)
  assert.equal(banter.advance(29.8),'masarap')
  assert.equal(banter.react(hit,35),undefined)
  banter.advance(36.3)
  assert.match(banter.quote.text,/masarap/i)
  banter.reset()
  assert.equal(banter.advance(41),undefined)
  assert(!banter.quote)
})

const move = () => ({ forward: 0, right: 0, jump: false, sprint: false })

function fighters(t, wall = false) {
  const world = createWorld()
  t.after(() => world.free())
  if (wall) world.createCollider(R.ColliderDesc.cuboid(.045, 1, 1).setTranslation(.47, 1, 0)
    .setCollisionGroups(WORLD_GROUPS))
  const a = new Fighter(new PlayerController(world, true, { x: 0, y: 0, z: 0, heading: Math.PI / 2 }))
  const b = new Fighter(new PlayerController(world, true, { x: .96, y: 0, z: 0, heading: -Math.PI / 2 }))
  const contact = new Contact(world)
  world.step()
  return { a, b, contact, world }
}

for (const wall of [false, true]) test('a punch ' + (wall ? 'stops at solid cover' : 'lands only once'), t => {
  const { a, b, contact } = fighters(t, wall)
  a.step({ ...idle, strike: 1 }, east)
  a.begin(0, null, null, false, false)
  for (let i = 0; i < 28; i++) {
    contact.strike(a, b)
    a.step(idle, east)
  }
  assert.equal(contact.events.filter(e => e.type === (wall ? 'wall' : 'punch')).length, 1)
  assert.equal(b.balance, wall ? 100 : 74)
  assert.equal(a.attack, null)
})

test('a free hand punches from a grip and frontal brace absorbs most of the shock', t => {
  const { a, b } = fighters(t)
  a.grip = 1
  for (const hand of [1, 2]) {
    a.step({ ...idle, strike: hand }, east)
    a.begin(0, null, null, false, false)
    assert.equal(a.attack?.hand ?? 0, hand === 1 ? 0 : 2)
  }
  b.actor.grounded = true
  b.step({ ...idle, brace: true }, west)
  assert.equal(b.hit(32, east, false), 'guard')
  assert(b.balance > 90 && !b.stun)
  assert.equal(b.hit(32, west, false), 'hit')
  assert(b.stun > 0 && b.stun < 15)
})

test('critical knockdown requires a fresh finisher and expires into recovery', t => {
  const { b } = fighters(t)
  b.consciousness = 1
  b.hit(40, east, true)
  assert.equal(b.critical, 180)
  b.hit(65, east, true)
  assert.equal(b.out, '')
  for (let i = 0; i < 180; i++) b.step({ ...idle, recover: true }, west)
  assert.equal(b.critical, 0)
  assert.equal(b.actor.recoveryLock, 0)
  assert(b.consciousness > 0 && !b.out)
  b.reset()
  b.consciousness = 1
  b.hit(42, east, true)
  for (let i = 0; i < 42; i++) b.step(idle, west)
  b.hit(20, east, true)
  b.hit(60, east, false)
  assert(!b.out)
  b.hit(45, east, true)
  assert.equal(b.out, 'Knockout')
})

test('match clock schedules two ramped horizontal gusts with four seconds of warning', () => {
  const storm = new Windstorm({ ...DEFAULT_WIND, scheduled: true, warning: 4 })
  const phases = []
  for (let tick = 0, old = 'calm'; tick <= 240 * 60; tick++) {
    storm.step(undefined, tick)
    if (storm.phase !== old) phases.push([tick / 60, storm.phase])
    if (storm.phase === 'gust') assert.equal(storm.direction.y, 0)
    if (tick === 56 * 60) assert.equal(storm.intensity, 1)
    old = storm.phase
  }
  assert.deepEqual(phases, [[51, 'warning'], [55, 'gust'], [59, 'calm'], [131, 'warning'], [135, 'gust'], [139, 'calm']])
})

async function setup(t) {
  const arena = await loadArena(async url => {
    const gltf = await new GLTFLoader().parseAsync(new Uint8Array(await readFile(url)).buffer, '')
    return gltf.scene
  })
  const { world, props, surfaces } = arena
  t.after(() => world.free())
  const actor = new PlayerController(world, true, { x: -.45, y: .05, z: 0, heading: Math.PI / 2 })
  const rig = new HumanoidRig(await new GLTFLoader().parseAsync(new Uint8Array(await readFile(HUMANOID)).buffer, ''))
  const duel = new Duel(arena, actor, { x: .45, y: .05, z: 0, heading: -Math.PI / 2 }, rig.arms)
  // Pin the fixture order for weapon-specific scenarios. A separate
  // round test exercises the production shuffle and rematch rule.
  duel.drops.order.splice(0, 4, ...duel.drops.items)
  t.after(() => rig.dispose())
  const carry = new PropCarry(world, props, rig.arms)
  const hands = new StickyHands(world, props, surfaces)
  world.step()
  const step = (held, strike = 0, release = null, aim = east, dodge = undefined, heldStrike = 0, forward = 0) => {
    const grip = { held, released: 0, active: true }
    const f = { ...released(), releasedSeconds: release }
    duel.prepare({ ...idle, strike, dodge, heldStrike }, grip, f, aim, carry, hands)
    if (!actor.hybrid.mode) carry.step(f, true, grip.held | hands.occupiedHands | duel.you.grip, actor, aim)
    const reaction = hands.step(grip, actor, aim, carry.reservedHands | duel.you.grip, carry.state.prop, actor.acceptsGrips)
    const input = { ...move(), forward }
    duel.move(input, carry, hands)
    actor.move(input, Math.atan2(aim.x, aim.z), reaction, null, null, 0, m => carry.limitTravel(actor.position, m),
      { active: true, bearing: Math.atan2(aim.x, aim.z), pairedMass: 0, carrying: !!carry.state.prop })
    carry.followStep(actor.body)
    arena.motion.step(actor.position)
    world.step()
    actor.capturePosition()
    duel.finish()
  }
  return { world, actor, duel, step, hands, carry, rig }
}

for (const target of ['air', 'wall', 'fighter', 'guard']) test('charged right punch into ' + target, t => {
  const { a, b, contact } = fighters(t, target === 'wall')
  if (target === 'air') b.actor.position.x = 3.5
  if (target === 'guard') {
    b.actor.grounded = true
    for (let i = 0; i < 10; i++) b.step({ ...idle, brace: true }, west)
  }
  for (let i = 0; i < 80; i++) {
    a.step({ ...idle, strike: i === 0 ? 2 : 0, heldStrike: 2 }, east)
    a.begin(0, null, null, false, false)
    contact.strike(a, b)
  }
  assert.equal(a.attack.charge, 1)
  assert(!contact.events.length && b.balance === 100)
  for (let i = 0; i < 18; i++) { a.step(idle, east); contact.strike(a, b) }
  assert.equal(!!a.stumble, target === 'air')
  if (target === 'fighter') {
    assert.equal(b.balance, 34)
    assert.equal(contact.events.filter(e => e.type === 'heavy').length, 1)
  }
  if (target === 'guard') assert(b.balance > 70 && b.balance < 100)
  if (target === 'air') {
    const controls = { ...move(), forward: 1, jump: true }
    a.actor.grounded = true
    a.move(controls)
    assert(!a.ready && !controls.forward && !controls.jump && a.drive.x > 1)
    assert.equal(a.balance, 100)
  }
  for (let i = 0; i < 42; i++) a.step(idle, east)
  assert(a.ready && !a.attack && !a.stumble)
})

test('the opposite hand can buffer after a confirmed hit and the third strike finishes', async t => {
  const { duel, step } = await setup(t)
  for (let i = 0; i < 85; i++) {
    duel.cpu.stun = 2
    step(0, i === 6 || i === 49 ? 1 : i === 30 ? 2 : 0, null, east, undefined, 0, i > 18 && i < 59 ? .4 : 0)
  }
  assert.deepEqual(duel.contact.events.filter(e => e.type === 'punch' || e.type === 'finisher').map(e => e.type),
    ['punch', 'punch', 'finisher'])
  assert.equal(duel.cpu.actor.hybrid.mode, 'Knockdown')
})

test('rematches rotate the first wave with no duplicates or premature equipment', async t => {
  const { duel } = await setup(t)
  let previous
  for (let i = 0; i < 16; ++i) {
    duel.reset()
    const drops = duel.drops
    drops.step(1020, [])
    drops.step(1200, [])
    const pair = drops.items.filter(item => item.phase === 'hover').map(item => item.prop.weapon)
    assert.equal(new Set(pair).size, 2)
    assert.notDeepEqual(pair, previous)
    assert(drops.items.every(d => !d.prop.equipped && !d.prop.body.isDynamic()))
    previous = pair
  }
})

for (const [index, label] of ['tsinelas', 'walis', 'plank', 'tabo'].entries()) {
  test('CPU walks to, equips and fights with ' + label, async t => {
    const { duel, actor, step, world } = await setup(t)
    Object.assign(actor.spawn, { x: -2.2, y: .01 })
    Object.assign(duel.cpu.actor.spawn, { x: 1.5, y: .01 })
    duel.reset()
    world.step()
    const item = duel.drops.items[index]
    duel.drops.order.splice(0, 4, item, ...duel.drops.items.filter(d => d !== item))
    for (const d of duel.drops.items) d.origin.set(8, 0, -5)
    item.origin.set(.3, 0, 0)
    duel.drops.step(1020, [])
    duel.tick = 1199
    let equipped = false
    for (let n = 0; n < 410; n++) {
      step(0)
      if (duel.cpuCarry.state.prop === item.prop) {
        assert(item.prop.equipped)
        equipped = true
      }
      if (label === 'tsinelas') assert(!duel.cpu.attack?.prop)
    }
    assert(equipped && duel.contact.events.some(e => e.type === 'weapon'), label)
    const throws = duel.contact.events.filter(e => e.type === 'throw').length
    if (label === 'tsinelas') assert(throws >= 2)
    if (label === 'walis' || label === 'plank') assert.equal(throws, 0)
    duel.reset()
    assert(!duel.cpuCarry.state.prop && !duel.cpuSlipper.prop && !item.prop.equipped)
  })
}

test('the bike warns, clips both fighters once and passes without pinning or a wraparound hit', async t => {
  const { duel, actor, step, world } = await setup(t)
  const motion = duel.arena.motion
  const z = motion.bikePosition.z
  Object.assign(actor.spawn, { x: -1, z })
  Object.assign(duel.cpu.actor.spawn, { x: .7, z })
  duel.reset()
  world.step()
  for (let i = 0; i < 105; i++) step(0)
  assert.equal(duel.you.balance, 46)
  assert.equal(duel.cpu.balance, 46)
  assert(duel.you.consciousness < MAX_HP && duel.cpu.consciousness < MAX_HP)
  assert.deepEqual(duel.contact.events.map(e => e.type), ['horn', 'bike', 'bike'])
  assert(actor.position.x < .6 && Math.abs(actor.position.z - z) > .22)
  for (let i = 0; i < 135; ++i) { duel.cpu.stun = 10; step(0) }
  assert.equal(motion.pass, 1)
  assert.equal(duel.contact.events.filter(e => e.type === 'bike').length, 2)
})

test('a tipped water pitcher wets the playable floor once, then dries on the match clock', async t => {
  const { duel, actor, world, step } = await setup(t)
  const { items } = duel.spills
  assert.equal(items.length, 4)
  const spill = items[0], body = spill.prop.body
  body.setTranslation({ x: -.46, y: .7, z: .68 }, true)
  body.setRotation(new Quaternion().setFromAxisAngle(east, Math.PI / 2), true)
  world.step()
  for (let i = 0; i < 78; i++) step(0)
  assert(spill.radius > 1.3 && actor.wet && actor.grounded)
  assert.equal(duel.contact.events.filter(e => e.type === 'splash').length, 1)
  duel.tick = spill.start + 720
  step(0)
  assert(!actor.wet && !spill.radius)
  duel.reset()
  assert(items.every(item => item.start === -1))
})

test('the road pole allows a point-blank strike, sidestep and immediate retreat under pressure', async t => {
  const { actor, duel, world, step } = await setup(t)
  Object.assign(actor.spawn, { x: 8.87, y: .03, z: 5.26 })
  Object.assign(duel.cpu.actor.spawn, { x: 9.63, y: .03, z: 5.26 })
  duel.reset()
  world.step()
  const start = actor.position.x
  for (let i = 0; i < 30; i++) {
    step(0, 0, null, east, undefined, 0, 1)
    assert(duel.cpu.actor.position.x - actor.position.x > .735)
  }
  assert(Math.abs(actor.position.x - start) < .03)
  step(0, 0, null, east, undefined, 0, -1)
  assert(actor.resolvedVelocity.x < 0)
  const angled = new Vector3(.72, -.18, .67).normalize()
  for (let i = 0; i < 18; i++) step(0, i === 0 ? 2 : 0, null, angled)
  assert(duel.cpu.balance < 100)
  const z = actor.position.z
  for (let i = 0; i < 16; i++) step(0, 0, null, new Vector3(0, 0, 1), undefined, 0, 1)
  assert(actor.position.z - z > .29)
})

test('a clinch allows releasing just the punching glove without accidental reattachment', async t => {
  const { duel, step } = await setup(t)
  for (let i = 0; i < 15; ++i) step(3)
  assert.equal(duel.you.grip, 3)
  step(3, 2)
  assert.equal(duel.you.attack.hand, 2)
  assert.equal(duel.you.grip, 1)
  for (let i = 0; i < 30; i++) {
    step(3)
    assert.equal(duel.you.grip & 2, 0)
  }
  assert(duel.cpu.balance < 100)
  assert(!duel.contact.events.some(e => e.type === 'throw'))
})

test('F offers and picks a low off-axis prop from normal pitch, but rejects the same prop through cover', async t => {
  const { duel, actor, world, carry, step } = await setup(t)
  const target = duel.arena.props.find(p => p.label === 'Baso')
  const aim = new Vector3(.95, -.31, 0)
  Object.assign(duel.cpu.actor.spawn, { x: 2.5 })
  duel.reset()
  const p = actor.position
  target.body.setTranslation({x: p.x+.52, y: .15, z:p.z+.41},true)
  target.body.setLinvel({x:0,y:0,z:0},true)
  world.step()
  for (let i = 0; i < 18; ++i) step(0, 0, null, aim)
  assert.equal(duel.pickup?.label, 'Baso')
  const barrier = world.createCollider(R.ColliderDesc.cuboid(.025, .85, .72)
    .setTranslation(p.x+.38, .85, p.z).setCollisionGroups(WORLD_GROUPS))
  world.step()
  for (let i = 0; i < 6; ++i) step(0, 0, null, aim)
  assert(!duel.pickup)
  step(0, 0, .04, aim)
  for (let i = 0; i < 12; ++i) step(0, 0, null, aim)
  assert(!carry.state.prop)
  world.removeCollider(barrier, true)
  world.step()
  for (let i = 0; i < 5; ++i) step(0, 0, null, aim)
  assert.equal(duel.pickup?.label, 'Baso')
  step(0, 0, .04, aim)
  assert.equal(carry.state.prop?.label, 'Baso')
  assert.equal(carry.reservedHands, 3)
})

test('F is buffered for nine ticks on approach and never throws on the pickup release', async t => {
  const { actor, duel, world, step, carry, hands } = await setup(t)
  Object.assign(actor.spawn, { x: -1.39 })
  Object.assign(duel.cpu.actor.spawn, { x: 3 })
  duel.reset()
  world.step()
  duel.drops.order.splice(0, 4, ...duel.drops.items)
  const broom = duel.drops.items[1]
  broom.origin.set(0, 0, 0)
  duel.drops.step(1020, [])
  duel.drops.step(1200, [])
  duel.tick = 1200
  for (let i = 0; i < 5; i++) step(0, 0, null, east, undefined, 0, 1)
  const grab = { held: 0, active: true, released: 0 }
  const f = { ...released(), heldSeconds: 0 }
  duel.prepare(idle, grab, f, east, carry, hands)
  assert(!carry.state.prop)
  for (let i = 0; i < 9; i++) step(0, 0, null, east, undefined, 0, 1)
  assert.equal(carry.state.prop?.weapon, 'walis')
  carry.cancel()
  const slipper = duel.drops.items[0]
  slipper.phase = 'hover'
  slipper.origin.set(actor.position.x + .68, 0, .33)
  const held = { ...released(), heldSeconds: .01 }
  duel.prepare(idle, grab, held, east, carry, hands)
  assert.equal(carry.state.prop?.weapon, 'tsinelas')
  step(0, 0, .7)
  assert.equal(carry.state.prop?.weapon, 'tsinelas')
  assert(!duel.flights.size)
})

test('a blocked throw stays in the right hand until the swing lane clears', async t => {
  const { actor, duel, world, step, carry } = await setup(t)
  const item = duel.drops.items[0]
  item.origin.set(.19, 0, .28)
  duel.drops.step(1020, [])
  duel.drops.step(1230, [])
  duel.tick = 1230
  for (let i = 0; i < 45; ++i) step(0, 0, i === 3 ? .08 : null)
  assert.equal(carry.state.prop?.weapon, 'tsinelas')
  const wall = world.createCollider(R.ColliderDesc.cuboid(.02, 1, 1)
    .setTranslation(actor.position.x + .82, 1, 0).setCollisionGroups(WORLD_GROUPS))
  world.step()
  step(0, 2)
  assert(carry.state.obstructed && carry.rightTarget && !duel.slipper.prop)
  assert(duel.blockedThrowTicks > 0)
  assert.equal(duel.flights.size, 0)
  world.removeCollider(wall, true)
  world.step()
  step(0, 2)
  assert(duel.slipper.prop && !carry.state.prop)
  assert.equal(duel.blockedThrowTicks, 0)
})

test('a tool snagged on the far side of a wall cannot lock movement indefinitely', async t => {
  const { actor, duel, world, step, carry } = await setup(t)
  const item = duel.drops.items[1]
  item.origin.set(.15, 0, .18)
  duel.drops.step(1020, [])
  duel.drops.step(1230, [])
  duel.tick = 1230
  for (let i = 0; i < 20; ++i) step(0, 0, i === 2 ? .06 : null)
  assert(carry.state.prop)
  const start = actor.position.x
  world.createCollider(R.ColliderDesc.cuboid(.06, 1.6, 2)
    .setTranslation(start + .9, 1, 0).setCollisionGroups(WORLD_GROUPS))
  item.prop.body.setTranslation({ x: start+2.35, y: .85, z: .32 }, true)
  item.prop.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
  world.step()
  for (let i = 0; i < 62; ++i) step(0, 0, null, east, undefined, 0, -1)
  assert(!carry.state.prop)
  assert(!item.prop.equipped)
  assert(start - actor.position.x > 1)
})

test('the last part of a dodge can queue one follow-up, but taking a hit cancels it', t => {
  for (const interrupt of [false, true]) {
    const { a } = fighters(t)
    a.actor.grounded = true
    a.step({ ...idle, dodge: { forward: 0, right: 1 } }, east)
    for (let tick = 1; tick <= 18; tick++) {
      a.step({ ...idle, strike: tick === 14 ? 2 : 0 }, east)
      a.begin(0, null, null, false, false)
      if (tick < 18) assert(!a.attack)
      if (tick === 16 && interrupt) a.hit(28, west, false)
    }
    assert.equal(a.attack?.hand, interrupt ? undefined : 2)
  }
})

test('a confirmed left jab sets up a one-handed step-in swing while a miss cannot', async t => {
  const { actor, duel, world, carry, step } = await setup(t)
  for (const miss of [true, false]) {
    carry.cancel()
    Object.assign(duel.cpu.actor.spawn, { x: miss ? 2 : .45 })
    duel.reset()
    world.step()
    duel.drops.order.splice(0, 4, ...duel.drops.items)
    const broom = duel.drops.items[1]
    broom.origin.set(.16, 0, .15)
    duel.drops.step(1020, [])
    duel.drops.step(1200, [])
    duel.tick = 1200
    for (let n = 0; n < 97; n++) {
      duel.cpu.stun = 4
      step(0, n === 40 ? 1 : n === 63 ? 2 : 0, n === 3 ? .05 : null)
      if (n === 69) {
        assert.equal(duel.you.attack?.prop, broom.prop)
        assert.equal(duel.you.attack.stepIn, !miss)
      }
    }
    assert.equal(duel.contact.events.some(e => e.type === 'finisher'), !miss)
    if (!miss) assert(actor.position.x > -.34)
  }
})

test('a timed frontal brace earns one faster counter, holding or tapping repeatedly does not', t => {
  const { a, b, contact } = fighters(t)
  b.actor.grounded = true
  b.step({ ...idle, brace: true }, west)
  b.hit(40, east, true)
  assert.equal(b.counter, 27)
  assert(b.balance > 96)
  b.step({ ...idle, strike: 2 }, west)
  b.begin(0, null, null, false, false)
  assert.equal(b.counter, 0)
  assert.equal(b.attack.duration, 15)
  for (let i = 0; i < 22; i++) { contact.strike(b, a); b.step(idle, west) }
  assert(a.balance < 62)
  assert.equal(contact.events.filter(e => e.type === 'counter').length, 1)
  for (let i = 0; i < 20; i++) b.step({ ...idle, brace: true }, west)
  b.hit(32, east, false)
  assert.equal(b.counter, 0)
  b.step(idle, west)
  b.step({ ...idle, brace: true }, west)
  b.hit(32, west, false)
  assert.equal(b.counter, 0)
})

test('a dodge commits to the initial direction and does not grant immunity, flight or a second dash', t => {
  const { a } = fighters(t)
  const evade = { ...idle, dodge: { forward: 1, right: 1 } }
  a.step(evade, east)
  assert(!a.dodge)
  a.actor.grounded = true
  a.step(evade, east)
  const direction = a.dodgeDirection.clone()
  let distance = 0
  for (let i = 0; i < 23; ++i) {
    const input = { ...move(), jump: i === 2 }
    a.move(input)
    assert(!input.jump)
    distance += a.actor.externalVelocity.dot(direction) / 60
    a.step(evade, west)
    assert(a.dodgeDirection.equals(direction))
  }
  assert(distance > 2 && distance < 2.2)
  assert(!a.dodge && a.dodgeCooldown)
  a.reset()
  a.actor.grounded = true
  a.step({ ...idle, dodge: { forward: 0, right: 0 } }, east)
  assert(a.dodgeDirection.x < -.99)
  a.hit(35, west, true)
  assert(!a.dodge && a.stun && a.balance === 65)
})

test('directional dodge cannot pass through a wall and recovers in place', async t => {
  const { actor, duel, world, step } = await setup(t)
  world.createCollider(R.ColliderDesc.cuboid(1, 1, .05).setTranslation(-.45, 1, .85).setCollisionGroups(WORLD_GROUPS))
  for (let i = 0; i < 35; i++) step(0, 0, null, east, i === 6 ? { right: 1, forward: 0 } : undefined)
  assert(actor.position.z > .25 && actor.position.z < .49)
  assert(!duel.you.dodge && actor.grounded)
})

test('a knockdown sliding along the green rail cannot turn the side of the railing into a low ceiling', async t => {
  const { world } = await setup(t)
  const lens = new R.Ball(CAMERA_RADIUS), rotation = new Quaternion()
  for (const [y, post] of [[-.15, false], [-.22, false], [0, false], [-.19, true], [-.24, true], [-.27, true]]) {
    const view = new PerspectiveCamera(68, 16 / 9, .04, 90)
    const orbit = new OrbitCamera()
    orbit.duel = true
    orbit.reset(post ? -.89 : -.731)
    for (let i = 0; i < 65; i++) {
      // The ragdoll root dips below floor level as the shoulders roll.
      const feet = post
        ? new Vector3(Math.min(6.95, 6.55 + .04 * i), i < 9 ? -.14 : y, 2.64 - .04 * i)
        : new Vector3(Math.min(6.96, 6.6 + .03 * i), y, 2.23 - .04 * i)
      const before = orbit.boomDistance
      if (i) orbit.lookPointer(post ? 4 : 1, 0)
      orbit.advanceLook(1 / 60)
      orbit.follow(view, world, feet, 1 / 60, feet.clone().setY(.55), null, null, false, 0,
        { x: 6, y: 0, z: 1.78 })
      if (i) assert(before - orbit.boomDistance < .16, JSON.stringify({ y, i, before, now: orbit.boomDistance }))
      assert(!world.intersectionWithShape(view.position, rotation, lens, undefined, CAMERA_GROUPS))
    }
  }
})

test('duel corner strafes and rapid reversals keep the lens outside cover and prevent a two-metre snap', async t => {
  const { world, duel } = await setup(t)
  const lens = new R.Ball(CAMERA_RADIUS), rotation = new Quaternion()
  for (const [x, z] of [[8.6, -5], [-4, -4.93]]) for (const loaded of [true, false]) {
    const view = new PerspectiveCamera(68, 16 / 9, .04, 90)
    const orbit = new OrbitCamera()
    orbit.duel = true
    orbit.reset(Math.PI / 2)
    for (let i = 0; i < 300; i++) {
      const feet = new Vector3(x, 0, z + .65 * Math.sin(.043 * i))
      const head = feet.clone().setY(1.51)
      const dx = i % 75 < 9 ? 210 : i % 75 > 38 && i % 75 < 48 ? -225 : 0
      const before = orbit.boomDistance, yaw = view.rotation.y
      if (dx) orbit.lookPointer(dx, 0)
      orbit.advanceLook(1 / 60)
      orbit.follow(view, world, feet, 1 / 60, head, loaded ? duel.drops.items[1].prop : null, null, loaded,
        0, { x: x - .95, y: 0, z: z + 1.85 * Math.cos(i * .055) })
      view.updateMatrixWorld()
      const sample = JSON.stringify({ x, i, loaded, before, now: orbit.boomDistance })
      if (i) {
        assert(before - orbit.boomDistance < .33, sample)
        if (!dx) assert(Math.abs(view.rotation.y - yaw) < .085)
      }
      assert(!world.intersectionWithShape(view.position, rotation, lens, undefined, CAMERA_GROUPS), sample)
      const top = head.project(view)
      assert(Math.abs(top.x) < .9 && Math.abs(top.y) < .9 && top.z < 1, sample)
    }
  }
})

test('two-hand lift survives a staggered button release and the opponent gets up safely', async t => {
  const { duel, actor, step } = await setup(t)
  for (let i = 0; i < 40; i++) step(3)
  assert.equal(duel.you.grip, 3)
  assert(duel.cpu.actor.position.y - actor.position.y > .28)
  step(2)
  step(0)
  assert.equal(duel.cpu.actor.hybrid.mode, 'Knockdown')
  for (let i = 0; i < 48; i++) step(0)
  assert(duel.cpu.actor.hybrid.mode)
  for (let i = 0; i < 120; i++) step(0)
  assert.equal(duel.cpu.actor.hybrid.mode, null)
  assert(!duel.result)
})

test('Bulalo drops delay blocked pads, resolve one claim and never replace a held weapon', async t => {
  const { actor, duel, carry, hands } = await setup(t)
  const { drops } = duel
  const [sandals, broom, plank, dipper] = drops.items
  const blocked = sandals.origin.clone()
  drops.step(1019, [])
  assert(drops.items.every(d => d.phase === 'hidden' && !d.prop.body.isDynamic()))
  drops.step(1020, [blocked])
  assert.equal(sandals.phase, 'hidden')
  assert.equal(broom.phase, 'warning')
  drops.step(1026, [])
  drops.step(1200, [])
  assert.equal(sandals.phase, 'warning')
  assert.equal(broom.phase, 'hover')
  drops.step(1230, [])
  const at = item => Object.assign(actor.position, { x: item.origin.x - .68, y: .01, z: item.origin.z })
  at(sandals)
  assert.equal(drops.claim(actor.position, east, p => carry.claim(p, actor, east)), sandals)
  assert.equal(drops.claim(actor.position, east, () => true), null)
  assert(sandals.prop.body.mass() > .3)
  drops.step(5820, [])
  drops.step(6000, [])
  assert.equal(carry.state.prop, sandals.prop)
  assert.equal(plank.phase, 'hover')
  assert.equal(dipper.phase, 'hidden')
  assert.equal(broom.phase, 'hover')
  at(broom)
  carry.cancel()
  assert.equal(drops.claim(actor.position, east, p => hands.claim(1, p, actor, east)), broom)
  assert.equal(hands.occupiedHands, 1)
})

for (const throwing of [false, true]) test('tsinelas ' + (throwing ? 'final F throw' : 'repeatable E throw')
  + ' can interrupt once without idle damage', async t => {
  const { duel, step } = await setup(t)
  const item = duel.drops.items[0]
  item.origin.set(.17, 0, 0)
  duel.drops.step(1020, [])
  duel.drops.step(1200, [])
  duel.tick = 1200
  for (let i = 0; i < 58; ++i) step(0, 0, i === 2 ? .05 : null)
  assert.equal(item.phase, 'taken')
  assert.equal(duel.cpu.balance, 100)
  step(0, throwing ? 0 : 2, throwing ? 1.5 : null)
  assert(!duel.you.attack && duel.flights.size + duel.contact.events.filter(e => e.type === 'weapon').length === 1)
  for (let i = 0; i < 42; ++i) step(0)
  assert.equal(duel.contact.events.filter(e => e.type === 'weapon').length, 1)
  assert(duel.cpu.balance < 100)
  for (let i = 0; i < 20; ++i) step(0)
  assert.equal(item.prop.equipped, !throwing)
  if (!throwing) {
    step(0, 2)
    assert.equal(duel.contact.events.filter(e => e.type === 'throw').length, 2)
    assert.equal(duel.slipper.prop, item.prop)
    step(0, 0, .05)
    assert(!duel.slipper.prop && !item.prop.equipped)
  }
})

test('the right-hand tsinelas leaves the left punch free and spins on release', async t => {
  const { actor, duel, carry, hands } = await setup(t)
  const item = duel.drops.items[0]
  item.origin.set(.26, 0, 0)
  duel.drops.step(1020, [])
  duel.drops.step(1230, [])
  assert(duel.drops.claim(actor.position, east, p => carry.claim(p, actor, east)))
  assert.equal(carry.reservedHands, 2)
  assert(!carry.leftTarget && carry.rightTarget)
  duel.prepare({ ...idle, strike: 1 }, { held: 0, active: true, released: 0 }, released(), east, carry, hands)
  assert.equal(duel.you.attack.hand, 1)
  assert.equal(duel.you.attack.prop, null)
  carry.step({ ...released(), heldSeconds: 1.6 }, true, 0, actor, east)
  assert.equal(carry.state.charge, 1)
  carry.step({ ...released(), releasedSeconds: 1.6 }, true, 0, actor, east)
  assert.equal(carry.state.releaseReason, 'Thrown with F')
  assert(Math.abs(item.prop.body.angvel().z) > 20)
})

test('both melee weapons persist between swings and cannot launch even after a long F hold', async t => {
  const { actor, duel, carry } = await setup(t)
  for (const i of [1, 2]) {
    duel.reset()
    const item = duel.drops.items[i]
    duel.drops.order.splice(0, 4, ...duel.drops.items)
    if (i === 2) duel.drops.items[0].phase = 'taken'
    item.origin.set(.33, 0, 0)
    duel.drops.step(i === 1 ? 1020 : 5820, [])
    duel.drops.step(i === 1 ? 1230 : 6030, [])
    assert(duel.drops.claim(actor.position, east, p => carry.claim(p, actor, east)))
    assert.equal(carry.reservedHands, 2)
    assert(!carry.leftTarget && carry.rightTarget)
    const fighter = duel.you
    for (const hand of [1, 2, 1]) {
      fighter.step({ ...idle, strike: hand }, east)
      fighter.begin(0, null, carry.state.prop, false, false)
      assert.equal(fighter.attack.prop, hand === 1 ? null : item.prop)
      for (let tick = 0; tick < 60; tick++) fighter.step(idle, east)
    }
    carry.step({ ...released(), heldSeconds: 3 }, true, 0, actor, east)
    assert.equal(carry.state.charge, 0)
    assert(!carry.state.ready)
    assert.equal(carry.previewThrow(new Vector3(), actor, east), null)
    carry.step({ ...released(), releasedSeconds: 3 }, true, 0, actor, east)
    assert.equal(carry.state.releaseReason, 'Dropped with F')
    assert.equal(carry.reservedHands, 0)
    assert(new Vector3().copy(item.prop.body.linvel()).length() < 2)
  }
})

test('a walis connects once at close range and beyond bare fist reach', async t => {
  const { actor, duel, carry, world, step } = await setup(t)
  function swing(index, distance) {
    carry.cancel()
    duel.reset()
    const item = duel.drops.items[index]
    duel.drops.items[1-index].origin.set(4, 0, 2)
    item.origin.set(0, 0, 0)
    Object.assign(actor.spawn, { x: -.71 })
    Object.assign(duel.cpu.actor.spawn, { x: 4, z: 4 })
    duel.reset()
    duel.drops.order.splice(0, 4, ...duel.drops.items)
    world.step()
    duel.drops.step(1020, [])
    duel.drops.step(1200, [])
    duel.tick = 1200
    for (let i = 0; i < 123; i++) {
      if (i === 57) {
        Object.assign(duel.cpu.actor.spawn, { x: -.71 + distance, y: .01, z: 0 })
        duel.cpu.actor.reset()
      }
      if (i >= 57) duel.cpu.stun = 3 // stationary sparring target
      step(0, i === 65 ? 2 : 0, i === 1 ? .06 : null)
    }
    assert.equal(carry.state.prop?.weapon, item.prop.weapon)
    assert(duel.contact.events.filter(e => e.type === 'weapon').length <= 1)
    return 100 - duel.cpu.balance
  }
  assert(swing(1, .85) > 32)
  assert(swing(1, 1.35) > 0)
})

test('an off-side slipper pickup reaches the right palm during the draw', async t => {
  const { actor, duel, world, rig, carry, step } = await setup(t)
  const item = duel.drops.items[0]
  item.origin.set(actor.position.x - .49, 0, actor.position.z - .35)
  duel.cpu.stun = 100
  duel.drops.step(1020, [])
  duel.drops.step(1200, [])
  world.step()
  const target = new Vector3(), glove = new Vector3()
  for (let i = 0; i < 36; ++i) {
    step(0, 0, i === 0 ? .05 : null)
    assert.equal(carry.state.prop?.weapon, 'tsinelas')
    const prop = item.prop
    target.copy(prop.grip).applyQuaternion(prop.body.rotation()).add(prop.body.translation())
    rig.root.position.copy(actor.position)
    rig.root.rotation.y = carry.heading
    rig.animate(1 / 60, 0, true)
    rig.weaponHands = carry.reservedHands
    rig.poseHands(1 / 60, null, target, undefined, 0, 2)
    // By the end of the draw the physical handle must be within the
    // renderer's limited adjustment range, even from behind the left hip.
    if (i >= 16) {
      const gap = rig.glove(2, glove).distanceTo(target)
      assert(gap < .18, 'draw tick ' + i + ', gap ' + gap)
    }
  }
})

test('a get-up cannot put a new capsule inside a standing fighter', async t => {
  const { actor, duel } = await setup(t)
  const rival = duel.cpu.actor.position
  const probe = new Vector3(rival.x - .62, .46, rival.z)
  assert.equal(actor.findRecovery(probe), false)
  probe.x -= .2
  assert.equal(actor.findRecovery(probe), true)
})

test('long weapons keep the right palm on the handle through swings, turns, dodges and a free left punch', async t => {
  const { actor, duel, world, rig, carry, step } = await setup(t)
  Object.assign(actor.spawn, { x: -.71, y: .01 })
  Object.assign(duel.cpu.actor.spawn, { x: 2.4, y: .01 })
  const dt = 1 / 60
  for (const index of [1, 2]) {
    carry.cancel()
    rig.resetPose()
    duel.reset()
    duel.drops.order.splice(0, 4, ...duel.drops.items)
    world.step()
    for (const d of duel.drops.items) d.origin.set(4, 0, 2)
    const item = duel.drops.items[index], prop = item.prop
    item.origin.set(0, 0, 0)
    if (index === 2) duel.drops.items[0].phase = 'taken'
    duel.drops.step(index === 1 ? 1020 : 5820, [])
    duel.drops.step(index === 1 ? 1200 : 6000, [])
    const gaps = []
    for (let i = 0; i < 250; i++) {
      duel.cpu.stun = 4
      const yaw = Math.PI / 2 + (i > 117 ? 1.7 * Math.sin((i - 117) * .094) : 0)
      const aim = new Vector3(Math.sin(yaw), 0, Math.cos(yaw))
      step(0, i === 63 || i === 143 ? 2 : i === 200 ? 1 : 0, i === 2 ? .04 : null,
        aim, i === 121 ? { right: 1, forward: 0 } : undefined)
      if (i < 2) continue
      assert.equal(carry.state.prop, prop)
      assert.equal(carry.leftTarget, null)
      const right = carry.rightTarget.localPoint
      assert(right.distanceTo(prop.grip) < .001)
      if (i === 200) assert(duel.you.attack?.hand === 1 && !duel.you.attack.prop)
      const target = point => point.clone().applyQuaternion(prop.body.rotation()).add(prop.body.translation())
      const r = target(right)
      const f = duel.you
      rig.root.position.copy(actor.position)
      rig.root.rotation.y = carry.heading
      rig.animate(dt, actor.speed, actor.grounded, false, 0, 0, null, prop.body.mass())
      rig.applyMotion(dt, actor.resolvedAcceleration, actor.speed, prop.body.mass(), actor.landing, 0, false)
      rig.weaponHands = carry.reservedHands
      rig.combatPose(f.attack || f.dodge ? 1 : 0, 0, f.attack?.hand ?? 0, f.arc,
        Math.sin(Math.PI * f.progress), false, 2, !!f.attack?.prop, 0)
      if (f.attack?.prop) rig.swingPose(f.progress, f.arc, 2, f.attack.hand)
      if (f.dodge) rig.dodgePose(f.dodgeDirection, Math.sin(Math.PI * Math.sqrt(1 - f.dodge / 18)))
      rig.poseHands(dt, null, r, undefined, 0, 2)
      if (i > 45) gaps.push(rig.glove(2, new Vector3()).distanceTo(r))
    }
    assert(Math.max(...gaps) < .16, item.prop.label + ' peak ' + Math.max(...gaps))
    assert(gaps.reduce((sum, n) => sum + n, 0) / gaps.length < .018)
    carry.cancel()
    assert.equal(prop.collider.collisionGroups(), PROP_GROUPS)
  }
})

test('CPU reacts after the windup, checks the escape lane, and uses normal dodge recovery', async t => {
  const { actor, duel, world, step } = await setup(t)
  Object.assign(actor.spawn, { x: -.8, y: .01 })
  Object.assign(duel.cpu.actor.spawn, { x: .75, y: .01 })
  duel.reset()
  // CPU looks west. Its right side is blocked and the left is open.
  world.createCollider(R.ColliderDesc.cuboid(.6, 1, .08).setTranslation(.75, 1, -.79).setCollisionGroups(WORLD_GROUPS))
  for (let i = 0; i < 102; i++) step(0)
  const { you, cpu, ai } = duel
  you.step({ ...idle, strike: 1 }, east)
  you.begin(0, duel.drops.items[1].prop, null, false, false)
  for (let tick = 103; tick <= 115; tick++) {
    ai.decide(tick, 12, cpu, you, duel.contact, false)
    if (tick < 115) assert(!ai.input.dodge)
    cpu.step(ai.input, ai.aim)
    you.step(idle, east)
  }
  assert(cpu.dodge && cpu.dodgeDirection.z > .99)
  assert.equal(cpu.dodgeCooldown, 54)
  assert(!cpu.protection)
})

test('the sparring CPU commits to punches, a two-hand lift and a legal throw in a live round', async t => {
  const { duel, step } = await setup(t)
  let lift = 0
  for (let i = 0; i < 750 && !duel.result; i++) {
    step(0)
    lift = Math.max(lift, duel.cpu.lift)
    if (duel.contact.events.some(e => e.type === 'throw')) break
  }
  assert(duel.contact.events.some(e => e.type === 'punch'))
  assert(lift >= 24 && duel.contact.events.some(e => e.type === 'throw'))
})

test('furniture survives resting contacts, takes one hit per punch, stays broken and returns on reset', async t => {
  const { actor, duel, world, step } = await setup(t)
  Object.assign(actor.spawn, { x: -.71, y: .01 })
  Object.assign(duel.cpu.actor.spawn, { x: 2.4 })
  duel.reset()
  const items = duel.breakables.items
  assert.equal(items.length, 12)
  const item = items.find(i => i.prop.label === 'Plastic crate')
  const { body } = item.prop
  const bodyCount = world.bodies.len()
  body.setTranslation({ x: 0, y: .16, z: 0 }, true)
  body.setRotation(new Quaternion(), true)
  const down = new Vector3(.6, -.8, 0)
  for (let i = 0; i < 100; i++) step(0)
  assert(items.every(i => !i.damage))
  duel.cpu.stun = 400
  for (let i = 0; i < 36; i++) step(0, i === 0 ? 2 : 0, null, down)
  assert.equal(item.stage, 'damaged')
  assert.equal(item.damage, 32)
  for (let i = 0; i < 110; i++) step(0, i % 36 === 0 ? 2 : 0, null, down)
  assert.equal(item.stage, 'broken')
  assert.equal(body.isEnabled(), false)
  assert.equal(duel.contact.events.filter(e => e.type === 'break').length, 1)
  duel.reset()
  assert(body.isEnabled() && !item.damage && item.stage === 'intact')
  assert.equal(world.bodies.len(), bodyCount)
})

test('a high speed collision shatters a loose crate but a gentle placement does not', async t => {
  const { duel, step } = await setup(t)
  const item = duel.breakables.items.find(i => i.prop.label === 'Plastic crate')
  const body = item.prop.body
  for (const speed of [1, 10]) {
    body.setTranslation({ x: 0, y: speed === 1 ? .27 : 1.4, z: 1.7 }, true)
    body.setLinvel({ x: 0, y: -speed, z: 0 }, true)
    for (let i = 0; i < 30; i++) step(0)
    assert.equal(item.stage, speed === 1 ? 'intact' : 'broken')
  }
})

test('low walis sweeps make real contact with the dining table and spend at most one impact per swing', async t => {
  const { actor, duel, carry, step, world } = await setup(t)
  Object.assign(actor.spawn, { x: -.71, y: .01 })
  Object.assign(duel.cpu.actor.spawn, { x: 2, y: .01 })
  duel.reset()
  world.step()
  const broom = duel.drops.items[1]
  duel.drops.order.splice(0, 4, ...duel.drops.items)
  broom.origin.set(.17, 0, 0)
  duel.drops.step(1020, [])
  duel.drops.step(1200, [])
  duel.tick = 1200
  const table = duel.breakables.items.find(i => i.prop.label === 'Dining table')
  const aim = new Vector3(.6, -.8, 0)
  for (let i = 0; i < 185; i++) {
    duel.cpu.stun = 50
    if (i === 53) {
      table.prop.body.setTranslation({ x: .79, y: .39, z: 0 }, true)
      table.prop.body.setRotation(new Quaternion(), true)
    }
    step(0, i === 65 || i === 125 ? 2 : 0, i === 2 ? .04 : null, aim)
    if (i === 64) assert.equal(table.stage, 'intact')
    if (i === 120) assert.equal(table.stage, 'damaged')
  }
  assert.equal(table.stage, 'broken')
  assert.equal(carry.state.prop, broom.prop)
})

test('CPU can clear the chair blocking the terrace without phasing through furniture', async t => {
  const { actor, duel, step, world } = await setup(t)
  Object.assign(actor.spawn, { x: -8.8, y: .41, z: 2.47 })
  Object.assign(duel.cpu.actor.spawn, { x: -9.2, y: .41, z: .16 })
  duel.reset()
  world.step()
  for (let i = 0; i < 340; i++) step(0)
  const events = duel.contact.events.map(e => e.type)
  assert(events.includes('crack') && events.includes('break'))
  assert(events.indexOf('punch') > events.indexOf('break'))
  assert(duel.you.balance < 100)
})

test('twenty alternating eliminations and draws clear grips, effects and clocks on rematch', async t => {
  const { duel, world, step } = await setup(t)
  const count = world.bodies.len()
  for (let round = 0; round < 20; round++) {
    step(3)
    duel.tick = 185 * 60
    if (round % 2 === 0) duel.you.out = 'Ring out'
    duel.cpu.out = 'Knockout'
    duel.finish()
    assert.equal(duel.result, round % 2 ? 'You win' : 'Draw')
    duel.reset()
    assert(!duel.result && !duel.tick && !duel.you.grip && !duel.contact.events.length)
    assert(duel.drops.items.every(d => d.phase === 'hidden' && !d.prop.body.isDynamic()))
    assert.equal(world.bodies.len(), count)
  }
})
