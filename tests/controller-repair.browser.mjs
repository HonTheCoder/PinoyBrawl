import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const { chromium } = createRequire(import.meta.url)('playwright-core')
const host = process.env.BRAWL_URL ?? 'http://127.0.0.1:5173/'
const browser = await chromium.launch({
  channel: process.env.BRAWL_BROWSER ?? 'chrome',
  args: ['--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 600 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text())
  })
  let spawn = { x: 4.65, y: .001, z: -7, heading: Math.PI / 2 }
  // Seed the actual arena controller in front of the surfaces and prop.
  // The game's Vite source on disk and its normal spawn remain intact.
  await page.route('**/src/core/startPlayground.ts*', async route => {
    const response = await route.fetch()
    const script = await response.text()
    const instance = 'new PlayerController(world, enableHybrid, level?.spawns[0])'
    assert(script.includes(instance))
    await route.fulfill({ response, body: script.replace(instance,
      'new PlayerController(world, enableHybrid, ' + JSON.stringify(spawn) + ')')
      .replace('const hybrid = player.hybrid;', 'const hybrid = player.hybrid; window.repairPlayer = player;') })
  })
  const wait = ms => page.waitForTimeout(ms)
  const input = page.keyboard
  const mouse = ([movementX, movementY]) => page.evaluate(([x, y]) => {
    document.dispatchEvent(new MouseEvent('mousemove', { movementX: x, movementY: y }))
  }, [movementX, movementY])
  // A deliberate vertical stroke spans several frames. A single burst is
  // capped by live pointer input and no longer plays back during the hang.
  const stroke = async pixels => {
    for (let i = 0; i < 9; i++) {
      await mouse([0, Math.round(pixels / 9)])
      await page.evaluate(() => new Promise(requestAnimationFrame))
    }
  }
  const hud = fragment => page.waitForFunction(text =>
    document.querySelector('.playground-physics-readout')?.textContent.includes(text), fragment)
  async function play() {
    await page.goto(new URL('?scene=bulalo', host).href)
    await page.getByRole('button', { name: 'Click to play', exact: true }).click()
    await page.waitForFunction(() => document.pointerLockElement?.tagName === 'CANVAS')
    await hud('GROUNDED_ACTIVE')
  }
  const grips = () => page.evaluate(() => window.repairPlayer.hybrid.hands.map(hand => ({
    anchor: hand.target?.point.toArray(), locked: Boolean(hand.support),
  })))
  await play()
  await stroke(-390)
  await page.mouse.down({ button: 'left' })
  await hud('1 physical wrist(s)')
  const anchor = (await grips())[0]
  assert(anchor.locked)
  await input.down('Shift')
  await stroke(305)
  await wait(1400)
  await input.up('Shift')
  await stroke(-320)
  await page.mouse.down({ button: 'right' })
  await hud('2 physical wrist(s)')
  const pair = await grips()
  for (const delta of [[1257, 1300], [2513, -2000], [-2513, 920]]) {
    await mouse(delta)
    await wait(1300)
    assert.deepEqual(await grips(), pair)
  }
  await page.mouse.up({ button: 'left' })
  await hud('1 physical wrist(s)')
  assert.deepEqual((await grips())[1], pair[1])
  const states = page.evaluate(async () => {
    const seen = { activeFall: false, landed: false }
    for (let i = 0; i < 240; i++) {
      await new Promise(resolve => requestAnimationFrame(resolve))
      const player = window.repairPlayer
      if (player.state === 'AIRBORNE_ACTIVE' && player.hybrid.postureActive) seen.activeFall = true
      if (seen.activeFall && player.state === 'GROUNDED_ACTIVE') {
        seen.landed = true
        break
      }
    }
    return seen
  })
  await page.mouse.up({ button: 'right' })
  assert.deepEqual(await states, { activeFall: true, landed: true })
  await input.press('k')
  await hud('FULL_RAGDOLL')
  assert.equal(await page.evaluate(() => window.repairPlayer.hybrid.postureActive), false)
  await hud('GROUNDED_ACTIVE')
  await input.down('w')
  await wait(420)
  await input.up('w')
  await page.evaluate(() => document.exitPointerLock())

  spawn = { x: -2.72, y: .001, z: -4.85, heading: Math.PI }
  await play()
  await mouse([0, -108])
  await input.press('f')
  await page.locator('.playground-carry').getByText(/Carrying Kaldero/).waitFor()
  await input.press('f')
  await page.getByText(/Dropped with F/).waitFor()
  assert.deepEqual(errors, [])
  console.log('Bulalo browser passed fixed grips, 180° and 360° flicks, charged pull, active release, knockdown recovery and F pickup/drop.')
} finally {
  await browser.close()
}
