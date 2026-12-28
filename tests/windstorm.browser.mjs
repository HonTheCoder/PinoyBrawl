import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const { chromium } = createRequire(import.meta.url)('playwright-core')
const host = process.env.BRAWL_URL ?? 'http://127.0.0.1:5173/'
const browser = await chromium.launch({
  channel: process.env.BRAWL_BROWSER ?? 'chrome',
  args: ['--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  let spawn = { x: 0, y: .001, z: 0, heading: Math.PI / 2 }
  await page.route('**/src/core/startPlayground.ts*', async route => {
    const response = await route.fetch()
    const source = await response.text()
    const target = 'new PlayerController(world, enableHybrid, level?.spawns[0])'
    assert(source.includes(target))
    const body = source.replace(target, 'new PlayerController(world, enableHybrid, ' + JSON.stringify(spawn) + ')')
      .replace(/(const carry = new PropCarry[^;]+;)/, '$1; window.windGame = { player, wind, windView, grabs };')
    await route.fulfill({ response, body })
  })
  const warning = page.locator('.wind-warning')
  const button = label => page.getByRole('button', { name: label, exact: true })
  const query = 'windInterval=4.5&windDuration=6.5&windDir=0,0,1'
  const draw = async name => {
    if (process.env.WIND_SCREENSHOTS) await page.screenshot({ path: join(process.env.WIND_SCREENSHOTS, name + '.png') })
  }
  const captured = () => page.waitForFunction(() => document.pointerLockElement?.tagName === 'CANVAS')
  const snapshot = () => page.evaluate(() => {
    const { player, wind } = window.windGame
    return { x: player.position.x, y: player.position.y, z: player.position.z,
      phase: wind?.storm.phase, intensity: wind?.storm.intensity, support: wind?.support,
      wrists: player.supportHands, speed: player.resolvedVelocity.length() }
  })
  const gust = () => page.waitForFunction(() => window.windGame.wind.storm.intensity > .8, undefined, { timeout: 45000 })
  const mouse = (movementX, movementY) => page.evaluate(([x, y]) => {
    document.dispatchEvent(new MouseEvent('mousemove', { movementX: x, movementY: y }))
  }, [movementX, movementY])
  const verifyDirection = async () => {
    const result = await page.evaluate(() => {
      const { storm } = window.windGame.wind
      const streaks = window.windGame.windView.batches[0].mesh
      const axes = streaks.instanceMatrix.array
      const dot = (axes[0] * storm.direction.x + axes[1] * storm.direction.y + axes[2] * storm.direction.z)
        / Math.hypot(axes[0], axes[1], axes[2])
      return { dot, count: streaks.count }
    })
    assert(result.dot > .999 && result.count > 90)
  }

  await page.goto(new URL('?' + query, host).href)
  await button('Play').click()
  await captured()
  const start = await snapshot()
  await warning.getByText('Gust in 3s').waitFor()
  await draw('Hangin-warning')
  await warning.getByText('Gust in 2s').waitFor()
  await gust()
  await verifyDirection()
  await page.waitForFunction(z => window.windGame.player.position.z > z + 1, start.z)
  const pushed = await snapshot()
  assert(Math.abs(start.x - pushed.x) < .12 && pushed.speed < 9.6)
  assert.equal(await warning.getAttribute('data-wind'), '0.000,0.000,1.000')
  await draw('Hangin-gust')
  await page.evaluate(() => document.exitPointerLock())
  await button('Resume').waitFor()
  await warning.waitFor({ state: 'hidden' })
  const paused = await snapshot()
  await page.waitForTimeout(350)
  assert.equal((await snapshot()).intensity, paused.intensity)
  await button('Return to main menu').click()
  assert.equal((await snapshot()).phase, 'calm')
  assert.equal((await snapshot()).intensity, 0)
  await button('Play').click()
  await captured()
  await warning.getByText('Gust in 3s').waitFor()

  spawn = { x: 4.65, y: .001, z: -7, heading: Math.PI / 2 }
  await page.goto(new URL('?scene=bulalo&' + query, host).href)
  await button('Click to play').click()
  await captured()
  await mouse(0, -415)
  await page.mouse.down()
  await page.waitForFunction(() => window.windGame.player.supportHands === 1)
  await page.mouse.down({ button: 'right' })
  await page.waitForFunction(() => window.windGame.player.supportHands === 3)
  const anchors = () => page.evaluate(() => {
    const { leftAnchor, rightAnchor } = window.windGame.grabs
    return [leftAnchor?.point.toArray(), rightAnchor?.point.toArray()]
  })
  const pair = await anchors()
  await gust()
  await verifyDirection()
  const held = await snapshot()
  assert(held.support > .7 && held.wrists === 3)
  assert.deepEqual(await anchors(), pair)
  await page.mouse.up({ button: 'left' })
  await page.waitForFunction(() => window.windGame.player.supportHands === 2)
  assert.deepEqual((await anchors())[1], pair[1])
  const single = await snapshot()
  assert(single.support < held.support && single.support > .3)
  await page.mouse.up({ button: 'right' })
  await page.waitForFunction(() => window.windGame.wind.support === 0 && window.windGame.player.supportHands === 0)
  const released = await snapshot()
  assert(released.intensity > .5)
  await page.waitForFunction(z => window.windGame.player.position.z > z + .18, released.z)

  await page.goto(new URL('?scene=playground&' + query, host).href)
  await button('Click to play').click()
  assert.equal(await page.locator('.wind-warning').count(), 0)
  await page.goto(new URL('lab.html', host).href)
  await button('Enter lab').waitFor()
  assert.equal(await page.locator('.wind-warning').count(), 0)
  assert.deepEqual(errors, [])
  console.log('Bulalo wind browser passed', { pushed, held, single, released })
} finally {
  await browser.close()
}
