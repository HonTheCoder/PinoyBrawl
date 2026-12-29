// Two isolated browsers in one headless process, synthetic audio only.
// Pointer capture stays within each page, including on Windows.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { join } from 'node:path'
const { chromium } = createRequire(import.meta.url)('playwright-core')
const browser = await chromium.launch({
  channel: process.env.BRAWL_BROWSER ?? 'chrome', headless: true,
  args: ['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader',
    '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--mute-audio','--disable-renderer-backgrounding'],
})
const errors = []
const picture = async (p,name) => {
  if (process.env.QA_PATH) await p.screenshot({path:join(process.env.QA_PATH,name+'.jpg'), quality:88})
}
async function client() {
  const p = await browser.newPage({ viewport: { width: 896, height: 504 } })
  p.setDefaultTimeout(45000)
  p.on('pageerror', e => { errors.push(String(e)); console.error(e.stack?.slice(0,500)) })
  p.on('console', e => { if (e.type() === 'error') console.error(e.text().slice(0,300)) })
  await p.addInitScript(() => {
    let canvas
    localStorage.setItem('pinoy-brawl.settings.1', JSON.stringify({ quality:'Low' }))
    Object.defineProperty(document, 'pointerLockElement', { get: () => canvas })
    HTMLCanvasElement.prototype.requestPointerLock = async function () {
      canvas = this
      document.dispatchEvent(new Event('pointerlockchange'))
    }
    document.exitPointerLock = () => {
      canvas = null
      document.dispatchEvent(new Event('pointerlockchange'))
    }
    const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async options => {
      window.track = (window.stream = await get(options)).getAudioTracks()[0]
      return window.stream
    }
    const rtc = window.RTCPeerConnection
    window.RTCPeerConnection = class extends rtc {
      constructor(settings) { super(settings); window.pc = this }
    }
    const socket = window.WebSocket
    window.WebSocket = class extends socket {
      constructor(url, protocols) {
        super(url, protocols)
        if (String(url).endsWith('/brawl')) this.addEventListener('message', e => {
          const packet = JSON.parse(e.data)
          if (packet.type === 'state') {
            window.stats = packet
            window.hits = (window.hits || 0) + packet.events.filter(e => ['punch','heavy','finisher'].includes(e.type)).length
          }
        })
      }
    }
  })
  await p.goto(process.env.BRAWL_URL || 'http://127.0.0.1:5173/')
  await p.waitForSelector('.private-room')
  return p
}
try {
  const a = await client()
  await picture(a,'new-menu')
  await a.click('button.change')
  for (let i=0;i<4;i++) {
    await a.click('[data-skin="' + i + '"]')
    await a.waitForSelector('.pick-stage .ok:enabled')
    await picture(a, 'roster-'+i)
  }
  await a.click('.pick-stage .ok')
  assert.equal(await a.evaluate(()=>localStorage.getItem('pb.fighter')), '3')
  console.log('Roster previews and selection PASS')
  await a.click('.private-room')
  await a.fill('.entry input','Tala')
  await a.click('.create')
  await a.waitForSelector('.players div')
  const code = await a.innerText('.room-stage h2')
  assert.equal(code.length,6)
  const b = await client()
  await b.click('.private-room')
  await b.fill('.entry input','Kiko')
  await b.selectOption('.skin','1')
  await b.fill('.code',code)
  await b.click('.join')
  await b.waitForSelector('.players div:nth-child(2)')
  assert.equal(await a.evaluate(()=>!!window.track), false)
  for (const p of [a,b]) await p.click('button.mic')
  for (const p of [a,b]) {
    await p.waitForFunction(()=>window.pc?.connectionState === 'connected')
    await p.waitForFunction(async () => {
      const stats = await window.pc.getStats()
      return Array.from(stats.values()).some(s => s.type === 'inbound-rtp' && s.kind === 'audio' && s.bytesReceived > 100)
    })
  }
  await b.click('.mute')
  assert.equal(await b.evaluate(()=>window.track.enabled),false)
  await b.click('.mute')
  assert.equal(await b.evaluate(()=>window.track.enabled),true)
  await a.click('.ready')
  await b.click('.ready')
  await a.waitForSelector('.start:enabled')
  await picture(a,'lobby')
  console.log('WebRTC bidirectional audio, permissions and mute PASS')
  await a.click('.start')
  await Promise.all([a,b].map(p=>p.click('.room-stage .capture')))
  for (const p of [a,b]) {
    await p.waitForSelector('.cinematic:not([hidden])')
    await p.keyboard.press('Space')
  }
  await a.waitForFunction(()=>window.stats?.tick > 0)
  // Release both movement keys at punching range. A screenshot can take
  // several seconds on a software GPU while the server keeps running.
  await Promise.all([a,b].map(p => p.keyboard.down('w')))
  await a.waitForFunction(() => {
    const [a,b] = window.stats.players
    return Math.hypot(a.p[0] - b.p[0], a.p[2] - b.p[2]) < 1.08
  })
  await Promise.all([a,b].map(p => p.keyboard.up('w')))
  await picture(a,'room-play')
  console.log('Approach',await a.evaluate(()=>window.stats.players.map(p=>[...p.p,p.yaw])))
  const done = async () => a.evaluate(()=>!!window.stats.players.find(p=>p.pose.out))
  for (let i=0;i<12 && !await done();i++) {
    await a.keyboard.press(i%2 ? 'q' : 'e')
    if (i===2) await picture(b,'room-impact')
    await a.waitForTimeout(320)
  }
  console.log('Match samples',await a.evaluate(()=>JSON.stringify([window.stats.tick,window.hits,window.stats.players.map(p=>[p.p,p.pose.balance,p.pose.out])])))
  assert(await a.evaluate(()=>window.hits>0))
  if (!await done()) {
    // Run south across the road and jump the canal lip. Backing
    // down the east aisle would run into the fixed terrace rail.
    await b.keyboard.down('Shift')
    await b.keyboard.down('a')
    for (let i=0;i<30 && !await done();i++) {
      await b.keyboard.press('Space')
      await b.waitForTimeout(470)
      if (i%5===4) console.log('Canal approach',await b.evaluate(()=>[window.stats.tick,window.stats.players[1].p,!!document.pointerLockElement]))
    }
    assert(await done())
  }
  await a.waitForSelector('.room-stage .ready')
  await picture(a,'room-result')
  console.log('Full multiplayer round PASS',await a.innerText('.room-stage h2'))
  await a.click('.start')
  await a.waitForSelector('.room-stage .skin')
  for (const p of [a,b]) {
    await p.click('.room-stage .exit')
    assert.equal(await p.evaluate(()=>window.track.readyState),'ended')
  }
  await a.click('.menu-buttons > button.primary')
  await a.waitForSelector('.cinematic:not([hidden])')
  await a.keyboard.press('Space')
  await a.waitForSelector('.duel:not([hidden])')
  await picture(a,'solo-back')
  assert.deepEqual(errors,[])
  console.log('Return to solo and mic release PASS')
} finally { await browser.close() }
