// Like menu.browser.mjs, use a local playwright-core installation and Chrome.
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
const { chromium } = createRequire(import.meta.url)('playwright-core')
const host = process.env.BRAWL_URL ?? 'http://127.0.0.1:5173/'
const browser = await chromium.launch({
  channel: process.env.BRAWL_BROWSER ?? 'chrome',
  args: ['--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 600 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  const status = (text) =>
    page.waitForFunction((value) => document.querySelector('#state').textContent === value, text)
  const hand = (side, state) =>
    page.waitForFunction(([id, value]) => document.getElementById(id).textContent.endsWith(value), [side, state])
  // Pointer lock, buttons and keys are browser actions. Supply reproducible relative deltas.
  const mouse = (x, y) =>
    page.evaluate(
      ([movementX, movementY]) => {
        document.dispatchEvent(new MouseEvent('mousemove', { movementX, movementY, bubbles: true }))
      },
      [x, y],
    )
  // Pointer turns are rate limited. Follow the displayed angle so the
  // hand reaches the same height on fast and slow renderers.
  const aimAt = degrees => page.waitForFunction(target => {
    const aim = parseFloat(document.querySelector('#aim').textContent.split('Aim ')[1])
    const error = aim - target
    if (Math.abs(error) <= 1) return true
    const movementY = Math.round(Math.max(-20, Math.min(20, error * Math.PI / (180 * .0025))))
    document.dispatchEvent(new MouseEvent('mousemove', { movementY, bubbles: true }))
    return false
  }, degrees)
  const k = page.keyboard
  await page.goto(new URL('lab.html', host).href)
  await status('Standing')
  await page.getByRole('button', { name: 'Enter lab' }).click()
  await page.waitForFunction(() => document.pointerLockElement?.tagName === 'CANVAS')
  await k.down('w')
  await status('Walking')
  // Give the sprint a full runway even if the renderer is slow to
  // report the first walking frame beside the practice wall.
  await k.up('w')
  await k.press('r')
  await status('Standing')
  await k.down('Shift')
  await k.down('w')
  await status('Running')
  await k.press('Space')
  await status('Airborne')
  await k.up('Shift')
  await k.up('w')
  await k.press('r')
  await status('Standing')
  await page.mouse.down({ button: 'right' })
  await hand('right', 'Reach')
  await page.mouse.up({ button: 'right' })
  await hand('right', 'Free')
  await k.press('r')
  await page.waitForTimeout(400)
  await aimAt(50)
  await page.mouse.down()
  await k.down('w')
  await hand('left', 'Grip')
  await k.up('w')
  await k.down('Shift')
  await aimAt(9)
  await status('Hanging')
  await page.waitForFunction(() => parseFloat(document.querySelector('#aim').textContent.split('Hips ')[1]) > 0.86)
  await k.up('Shift')
  await aimAt(52)
  await page.mouse.down({ button: 'right' })
  await hand('right', 'Grip')
  await hand('left', 'Grip')
  await page.mouse.up()
  await hand('left', 'Free')
  for (const [x, y] of [[1257, -1200], [2513, 2000], [-2513, -900]]) {
    await mouse(x, y)
    await page.waitForTimeout(900)
    assert.equal(await page.locator('#right').innerText(), 'R · Grip')
  }
  await page.evaluate(() => document.exitPointerLock())
  await hand('right', 'Free')
  await status('Standing')
  assert.deepEqual(errors, [])
  console.log('Lab passed movement, jump, reset, independent reach, pull, handoff, orbit and capture loss.')
} finally {
  await browser.close()
}
