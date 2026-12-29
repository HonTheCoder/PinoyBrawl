// Headless replay against the Vite development server. Pointer lock is
// simulated inside this document so the desktop mouse is never captured.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const { chromium } = createRequire(import.meta.url)('playwright-core')
const browser = await chromium.launch({
  channel: process.env.BRAWL_BROWSER ?? 'chrome', headless: true,
  args: ['--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})

try {
  const page = await browser.newPage({ viewport: { width: 800, height: 450 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(() => {
    localStorage.setItem('pinoy-brawl.settings.1', JSON.stringify({
      keys: { left: 'KeyQ', right: 'KeyE', brace: 'ControlLeft', recover: 'KeyR' },
    }))
    const launch = AudioBufferSourceNode.prototype.start
    window.takes = []
    AudioBufferSourceNode.prototype.start = function (when, offset, duration) {
      if (this.buffer?.duration > 7) window.takes.push({ when, offset, duration, introVisible: document.querySelector('.cinematic')?.hidden === false })
      return launch.apply(this, arguments)
    }
    let canvas
    Object.defineProperty(document, 'pointerLockElement', { get: () => canvas })
    HTMLCanvasElement.prototype.requestPointerLock = async function () {
      canvas = this
      document.dispatchEvent(new Event('pointerlockchange'))
    }
    document.exitPointerLock = () => {
      canvas = null
      document.dispatchEvent(new Event('pointerlockchange'))
    }
    const raf = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = fn => {
      if (fn.name !== 'frame') return raf(fn)
      window.runFrame = fn
      return raf(time => {
        if (!window.replay) {
          window.clock = time
          fn(time)
        }
      })
    }
  })
  await page.route('**/src/core/startPlayground.ts*', async route => {
    const response = await route.fetch()
    const src = (await response.text()).replace('const alpha = accumulator',
      'window.replay = { duel, player, carry, camera, view, wind, model, match, resetRound }; const alpha = accumulator')
    await route.fulfill({ response, body: src })
  })
  await page.goto(process.env.BRAWL_URL ?? 'http://127.0.0.1:5173/')
  const button = name => page.getByRole('button', { name, exact: true })
  await button('Settings').click()
  const voices = page.getByRole('checkbox', { name: 'Voices & meme clips' })
  assert(await voices.isChecked())
  await voices.uncheck()
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('pinoy-brawl.settings.1')).voices), false)
  await voices.check()
  let board = false
  if (await page.locator('.sound-test').count()) {
    await button('Test voice').click()
    await page.waitForSelector('.sound-test:enabled')
    const status = await page.locator('.test-line span').innerText()
    board = status.includes('3/3')
    console.log(status)
    if (process.env.BRAWL_REQUIRE_VOICES) assert(board)
    if (board) assert(await page.evaluate(() => window.takes.some(t => t.offset > 0)))
    await page.evaluate(() => { window.takes = [] })
  }
  await page.locator('summary').click()
  await button('Brace · C').click()
  await page.keyboard.press('ControlLeft')
  assert.match(await page.locator('dialog small').textContent(), /reserved/)
  await page.keyboard.press('Escape')
  assert.equal(await button('Dodge · V').count(), 1)
  await button('Done').click()
  await button('Play').click()
  await page.waitForSelector('.cinematic:not([hidden])')
  if (board) {
    await page.waitForFunction(() => window.takes.length >= 3)
    const cuts = await page.evaluate(() => window.takes)
    assert.deepEqual(cuts.map(c => c.offset), [1.58,7.25,11.62])
  }
  await page.keyboard.press('Space')
  await page.waitForFunction(() => !!window.replay)
  if (board) {
    await page.waitForFunction(() => window.takes.some(t => t.offset === 0))
    const cues = await page.evaluate(() => window.takes.filter(c => c.offset === 0))
    assert.equal(cues.length,1)
    assert.equal(cues[0].duration,3.53)
    assert.equal(cues[0].introVisible,false)
  }
  assert(await page.evaluate(async () => {
    const { sound } = window.replay.match.effects
    await sound.loaded
    return sound.songs.length === 4 && sound.songs.every(s => s?.duration >= 7.4)
      && (!sound.take || sound.take.duration >= 31.74) && (!sound.clip || sound.clip.duration > 22.6)
  }))
  const result = await page.evaluate(() => {
    // F uses elapsed keyboard time. Match the scripted frame clock so
    // the same hold works on both fast and software-rendered browsers.
    const now = performance.now.bind(performance)
    performance.now = () => window.clock
    const { duel, player, carry, camera, view, wind, model, match } = window.replay
    const draw = view.render.bind(view)
    let paint = false
    view.render = now => {
      if (paint) draw(now)
      else view.camera.updateMatrixWorld()
    }
    const prompt = document.querySelector('.pickup-cue')
    const pickupLabel = () => prompt.hidden ? null : prompt.querySelector('span').textContent
    const advance = (n, render = false) => {
      for (let i = 0; i < n; i++) {
        paint = render && i === n-1
        window.runFrame(window.clock += 1000 / 60)
      }
    }
    const key = (code, down) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }))
    const tap = code => { key(code, true); key(code, false) }
    const at = (x, z, heading, pitch = .32) => {
      Object.assign(player.spawn, { x, y: .005, z, heading })
      player.reset()
      model.resetPose()
      camera.reset(heading)
      camera.look(0, (pitch - .32) / .0025)
      advance(18)
    }
    const east = Math.PI / 2
    at(-1, 0, east)
    key('KeyC', true)
    key('KeyW', true)
    advance(10)
    const walkingBrace = duel.you.guard && player.position.x > -.97
    key('KeyC', false)
    tap('KeyV')
    advance(6, true)
    const forwardDodge = duel.you.dodge > 0 && player.position.x > -.45
    key('KeyW', false)
    advance(14)
    at(6.73, 2, -east)
    let yaw = 0, deviation = 0, jump = 0
    for (let i = 0; i < 150; i++) {
      if (i === 0) { key('KeyD', true); key('ShiftLeft', true) }
      if (i === 28) tap('Space')
      if (i === 50) { key('KeyD', false); key('KeyA', true) }
      if (i === 90) { key('KeyA', false); key('ShiftLeft', false) }
      advance(1)
      jump = Math.max(jump, player.position.y)
      yaw = Math.max(yaw, Math.abs(view.camera.rotation.y - east))
      deviation = Math.max(deviation, Math.abs(camera.boomDistance - 4.6))
    }
    // Start the crate course from both spawn states. The exact frame the
    // pursuing bot lands a punch must not decide whether Jump is legal.
    duel.reset()
    at(6.59, 2.4, 0, 1)
    const propPrompt = pickupLabel()
    tap('KeyF')
    advance(15)
    key('ShiftLeft', true)
    key('KeyD', true)
    tap('Space')
    advance(21)
    const airborne = !player.grounded
    document.dispatchEvent(new MouseEvent('mousemove', { movementX: 250, movementY: 20 }))
    advance(1)
    key('ShiftLeft', false)
    key('KeyD', false)
    advance(50, true)
    const load = carry.state.prop?.label, landed = player.grounded
    carry.cancel()
    // Put both fighters in the aisle before fast-forwarding the clock.
    duel.cpu.reset()
    duel.drops.order.splice(0, 4, ...duel.drops.items)
    duel.cpu.stun = 220
    at(0, 0, east)
    duel.tick = 1019
    advance(2)
    duel.tick = 1199
    advance(45, true)
    const drops = duel.drops.items.filter(d => d.phase === 'hover').map(d => d.prop.label)
    const item = duel.drops.items[1]
    at(item.origin.x - .72, item.origin.z, east)
    const weaponPrompt = pickupLabel()
    tap('KeyF')
    advance(42, true)
    const promptCleared = prompt.hidden
    const weapon = carry.state.prop?.label
    tap('KeyE')
    advance(17, true)
    const striking = duel.you.attack?.prop?.label
    const gripGap = () => {
      const target = carry.rightTarget
      if (!target || carry.leftTarget) throw Error('Expected only the right hand on the weapon')
      const handle = duel.arena.visuals.get(target.prop).localToWorld(target.localPoint.clone())
      return model.glove(2, handle.clone()).distanceTo(handle)
    }
    let maxGap = gripGap()
    const banter = match.effects.banter.quote
    const comic = document.querySelector('.komiks')
    const line = banter?.speaker === duel.you && !!banter.text && !comic.hidden && comic.width > 0
    for (let i = 0; i < 45; i++) {
      if (i === 25) tap('KeyV')
      advance(1)
      maxGap = Math.max(maxGap, gripGap())
    }
    carry.cancel()
    duel.cpu.stun = 240
    at(-.71, 0, east, .82)
    const crate = duel.breakables.items.find(b => b.prop.label === 'Plastic crate')
    const body = crate.prop.body
    body.setTranslation({ x: 0, y: .16, z: 0 }, true)
    body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true)
    body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    body.setAngvel({ x: 0, y: 0, z: 0 }, true)
    advance(7)
    tap('KeyE')
    advance(29, true)
    const cracked = crate.stage === 'damaged' && body.isEnabled()
    tap('KeyE')
    advance(17, true)
    const broken = crate.stage === 'broken' && !body.isEnabled()
    // A held fist is harmless until released. Facing away from a distant
    // opponent must result in one visible overstep, then restore control.
    duel.reset()
    match.reset()
    duel.cpu.stun = 280
    at(-.7, 0, -east)
    key('KeyE', true)
    advance(58, true)
    const loaded = duel.you.winding && duel.you.attack.charge === 1 && duel.cpu.balance === 100
      && match.effects.charges[0].root.visible && match.effects.motes.count > 15
    key('KeyE', false)
    advance(19, true)
    const missed = duel.you.stumble > 20 && !duel.you.ready && duel.you.balance === 100
    const missInk = match.effects.komiks.word === 'HUH?!'
    advance(52)
    const recovered = duel.you.ready && !duel.you.stumble
    const sound = match.effects.sound.ctx?.state
    duel.arena.motion.reset()
    at(-1, 7.18, east)
    advance(10, true)
    const warned = match.effects.warning.visible && duel.arena.motion.opacity < .7
    advance(30, true)
    const bike = duel.you.balance === 46
    duel.reset()
    match.reset()
    duel.cpu.stun = 250
    at(-1.1, 0, east)
    const slipper = duel.drops.items[0]
    duel.drops.order.splice(0, 4, ...duel.drops.items)
    slipper.origin.set(-.37, 0, 0)
    duel.drops.step(1020, [])
    duel.tick = 1199
    advance(27)
    tap('KeyF')
    advance(40)
    tap('KeyE')
    advance(3, true)
    const thrown = !duel.you.attack && duel.slipper.prop === slipper.prop && !carry.state.prop
    advance(72, true)
    const returned = carry.state.prop === slipper.prop && !duel.slipper.prop && !!carry.rightTarget
    key('KeyF', true)
    advance(34)
    key('KeyF', false)
    advance(60)
    const relinquished = !duel.slipper.prop && !carry.state.prop && carry.state.releaseReason === 'Thrown with F'
    window.replay.resetRound()
    const cleared = !match.effects.banter.quote && comic.hidden && !match.effects.sound.speaker
    at(-2.2, 0, east)
    // Keep the second pickup out of this approach lane. Otherwise
    // choosing the nearer slipper is also a legal tactical decision.
    slipper.origin.set(7, 0, -5)
    item.origin.set(.3, 0, 0)
    duel.drops.order.splice(0, 4, item, ...duel.drops.items.filter(d => d !== item))
    duel.drops.step(1020, [])
    duel.tick = 1199
    let cpuSwing = false, cpuGrip = false, equipped
    for (let i = 0; i < 280; i++) {
      advance(1)
      equipped ??= duel.cpuCarry.state.prop?.label
      if (duel.cpuCarry.state.prop !== item.prop || !duel.cpu.attack?.prop) continue
      cpuSwing = true
      const rival = match.rival
      cpuGrip ||= rival.weaponHands === 2 && !duel.cpuCarry.leftTarget && rival.rightReach.trackingContact
        && rival.rightReach.gap < .03
    }
    const cpuHit = duel.you.balance < 100
    performance.now = now
    duel.tick = 3299
    advance(31, true)
    const phase = wind.storm.phase, before = duel.tick
    document.exitPointerLock()
    advance(60)
    return { walkingBrace, forwardDodge, jump, yaw, deviation, airborne, load, landed, drops, weapon,
      propPrompt, weaponPrompt, promptCleared, line, missInk, cleared, maxGap,
      striking, cracked, broken, loaded, missed, recovered, sound, warned, bike, thrown, returned, relinquished,
      cpuGrip, cpuSwing, cpuHit, equipped, pad: item.phase, phase, paused: duel.tick === before }
  })
  assert(result.walkingBrace && result.forwardDodge, JSON.stringify(result))
  assert(result.jump > .85 && result.yaw < .001 && result.deviation < .025)
  assert(result.airborne && result.landed, JSON.stringify(result))
  assert.equal(result.load, 'Plastic crate')
  assert.deepEqual(result.drops, ['Tsinelas', 'Walis Tingting'])
  assert.equal(result.weapon, 'Walis Tingting')
  assert.equal(result.propPrompt, result.load)
  assert.equal(result.weaponPrompt, result.weapon)
  assert(result.promptCleared)
  assert(result.line && result.missInk && result.cleared, JSON.stringify(result))
  assert(result.maxGap < .055, JSON.stringify(result))
  assert.equal(result.striking, 'Walis Tingting')
  assert(result.cracked && result.broken, JSON.stringify(result))
  assert(result.loaded && result.missed && result.recovered, JSON.stringify(result))
  assert.equal(result.sound, 'running')
  assert(result.warned && result.bike, JSON.stringify(result))
  assert(result.thrown && result.returned && result.relinquished, JSON.stringify(result))
  assert(result.cpuGrip && result.cpuSwing && result.cpuHit, JSON.stringify(result))
  assert(result.paused && result.phase === 'gust')
  await button('Resume').click()
  await page.evaluate(() => {
    window.replay.duel.cpu.out = 'Ring out'
    window.runFrame(window.clock += 50)
  })
  await page.evaluate(() => window.runFrame(window.clock += 50))
  assert.equal(await page.locator('.decision h2').innerText(), 'PANALO!')
  assert(await page.evaluate(() => !!window.replay.match.effects.sound.music?.buffer))
  await button('Rematch').click()
  assert(await page.evaluate(() => {
    const { duel, carry, wind } = window.replay
    return !duel.result && !duel.tick && !carry.state.prop && wind.storm.phase === 'calm'
      && duel.drops.items.every(d => d.phase === 'hidden')
      && duel.breakables.items.every(b => b.stage === 'intact' && b.prop.body.isEnabled())
      && !duel.you.dodgeCooldown
  }))
  assert.deepEqual(errors, [])
  console.log('Duel replay PASS', result)
  const levels = process.argv.includes('--levels') ? ['Normal','Easy','Hard']
    : process.argv.includes('--match') ? ['Normal'] : []
  for (const level of levels) {
    const { playRound } = await import('./duel.match.mjs')
    await page.reload()
    await button('Settings').click()
    await button(level).click()
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('pinoy-brawl.settings.1')).difficulty), level)
    await button('Done').click()
    await button('Play').click()
    await page.waitForSelector('.cinematic:not([hidden])')
    const natural = level === 'Normal' && levels.length > 1
    if (!natural) await page.keyboard.press('Space')
    await page.waitForFunction(() => !!window.replay)
    if (natural && board) {
      await page.waitForFunction(() => window.takes.some(t => t.offset === 0))
      const cues = await page.evaluate(() => window.takes)
      assert.deepEqual(cues.map(c => c.offset), [1.58,7.25,11.62,0])
      assert.equal(cues.at(-1).duration,3.53)
      assert.equal(cues.at(-1).introVisible,false)
      assert(cues.at(-1).when - cues[0].when > 12)
    }
    assert.equal(await page.evaluate(() => replay.duel.ai.difficulty), level)
    const round = await page.evaluate(playRound)
    console.log('Full match', level, round)
    assert.deepEqual(errors, [])
    assert(round.result && round.cornerFrames > 0)
    assert.equal(round.clipped, 0)
    assert.equal(round.overlap, 0)
    assert(round.maxPull < .65)
  }
} finally {
  await browser.close()
}
