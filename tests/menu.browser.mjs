// Separate browser suite. Point NODE_PATH at playwright-core and run with Vite serving.
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
const { chromium } = createRequire(import.meta.url)('playwright-core')
const host = process.env.BRAWL_URL ?? 'http://127.0.0.1:5176/'
const production = process.argv.includes('--production')
const browser = await chromium.launch({
  channel: process.env.BRAWL_BROWSER ?? 'chrome',
  args: ['--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } })
  const errors = []
  const models = new Set()
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('response', response => {
    if (response.ok() && response.url().includes('.glb')) models.add(response.url())
  })
  const button = name => page.getByRole('button', { name, exact: true })
  const play = async () => {
    await button('Play').click()
    await page.waitForFunction(() => document.pointerLockElement?.tagName === 'CANVAS')
    await page.locator('.brawl-menu').waitFor({ state: 'hidden' })
  }
  const pause = async () => {
    await page.evaluate(() => document.exitPointerLock())
    await button('Resume').waitFor()
  }
  await page.goto(host)
  await page.waitForFunction(() => document.querySelector('.menu-buttons button')?.disabled === false)
  assert.equal(await page.getByRole('button').count(), 2)
  assert.equal(await page.locator('.playground-stats, .playground-heading, nav').count(), 0)
  assert.equal(models.size, 8)
  assert([...models].some(url => url.includes('base-humanoid')))
  assert([...models].some(url => url.includes('bulalord_breakdown')))
  for (const [width, height] of [[1280, 720], [1366, 768], [1024, 768], [960, 540]]) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(150)
    const title = await page.locator('h1 img').boundingBox()
    const a = await button('Play').boundingBox()
    const b = await button('Settings').boundingBox()
    assert(title.y >= 0 && title.y + title.height <= a.y && a.y + a.height < b.y)
    assert(b.y + b.height < height && a.x > 0 && a.x + a.width < width)
  }
  console.log('Two actions, desktop layouts, arena and humanoid PASS')
  await button('Settings').click()
  await page.getByRole('slider').focus()
  await page.keyboard.press('End')
  await page.getByLabel('Invert camera Y').check()
  await page.getByRole('combobox').selectOption('Low')
  const fullscreen = page.getByLabel('Fullscreen')
  if (await fullscreen.count()) {
    await fullscreen.click()
    await page.waitForFunction(() => !!document.fullscreenElement)
    await fullscreen.click()
    await page.waitForFunction(() => !document.fullscreenElement)
    console.log('Fullscreen PASS')
  }
  await page.getByText('Controls', { exact: true }).click()
  assert(await page.locator('dl').isVisible())
  await button('Done').click()
  await page.reload()
  await page.waitForFunction(() => document.querySelector('canvas')?.width === 624)
  await button('Settings').click()
  assert.equal(await page.getByRole('slider').inputValue(), '200')
  assert(await page.getByLabel('Invert camera Y').isChecked())
  assert.equal(await page.getByRole('combobox').inputValue(), 'Low')
  await page.getByRole('combobox').selectOption('High')
  await page.waitForFunction(() => document.querySelector('canvas').width === 960)
  await button('Done').click()
  if (!production) {
    await page.evaluate(async () => {
      // Observe the actual camera output without replacing the input path.
      const src = await (await fetch('/src/core/startPlayground.ts')).text()
      const path = src.match(/"([^"]*\/OrbitCamera\.ts[^"]*)"/)[1]
      const { OrbitCamera } = await import(path)
      const look = OrbitCamera.prototype.look
      OrbitCamera.prototype.look = function (x, y) {
        const yaw = this.yaw, pitch = this.aimDegrees
        look.call(this, x, y)
        window.motion = [this.yaw - yaw, this.aimDegrees - pitch]
      }
    })
  }
  await play()
  await page.evaluate(() => document.dispatchEvent(new MouseEvent('mousemove', { movementX: 50, movementY: 50 })))
  if (!production) {
    const [yaw, pitch] = await page.evaluate(() => window.motion)
    assert(Math.abs(yaw + 0.25) < 1e-5 && Math.abs(pitch - 14.324) < 0.01)
    console.log('Inverted 200% camera motion PASS', { yaw, pitch })
  }
  await page.keyboard.down('w')
  await page.waitForTimeout(600)
  await page.keyboard.up('w')
  await pause()
  await button('Resume').click()
  await page.waitForFunction(() => !!document.pointerLockElement)
  await page.locator('.brawl-menu').waitFor({ state: 'hidden' })
  await pause()
  await button('Return to main menu').click()
  await button('Play').waitFor()
  await play()
  await pause()
  console.log('Stored settings, graphics, play, resume, title and replay PASS')
  if (production) {
    await page.goto(host + '?scene=playground&hybrid=1&debug=1')
    await button('Play').waitFor()
    assert.equal(await page.locator('.playground-stats, nav').count(), 0)
  } else {
    for (const scene of ['?scene=playground', '?hybrid=1', '?hybrid=1&character=base', '?scene=bulalo']) {
      await page.goto(host + scene)
      await button('Click to play').click()
      await page.waitForFunction(() => document.querySelector('pre')?.textContent.includes('GROUNDED_ACTIVE'))
      if (scene.includes('base') || scene.includes('bulalo')) assert((await page.locator('pre').innerText()).includes('Base humanoid'))
    }
  }
  assert.deepEqual(errors, [])
  console.log('Scene isolation and console PASS')
} finally {
  await browser.close()
}
