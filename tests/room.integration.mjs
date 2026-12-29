// Start the same room service used by Vite on an ephemeral loopback port.
import { createServer } from 'node:http'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import WS from 'ws'
import { installRooms } from '../apps/server/src/rooms.mjs'

const server = createServer()
installRooms(server)
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const host = '127.0.0.1:' + server.address().port
const clients = []
const waitFor = async (fn, timeout = 15000) => {
  for (let t = Date.now(); !fn(); ) {
    if (Date.now() - t > timeout) throw Error('Timeout ' + fn.toString())
    await new Promise(resolve => setTimeout(resolve, 20))
  }
}
async function open(type, data) {
  const ws = new WS('ws://' + host + '/brawl', { origin: 'http://' + host })
  const c = { ws, send: (type, data) => ws.send(JSON.stringify({ type, ...data })) }
  clients.push(c)
  ws.on('message', raw => {
    const message = JSON.parse(raw)
    c[message.type] = message
    if (message.type === 'room' && message.phase === 'loading') c.send('loaded')
  })
  await once(ws, 'open')
  c.send(type, { version: 1, ...data })
  await waitFor(() => c.welcome || c.error)
  return c
}
try {
  const a = await open('create', { name: 'Pula', skin: 2 })
  const code = a.welcome.code
  const b = await open('join', { code, name: 'Asul' })
  const c = await open('join', { code, skin: 1 })
  const d = await open('join', { code, skin: 3 })
  const extra = await open('join', { code })
  assert(extra.error)
  b.send('start')
  for (const x of [a,b,c,d]) x.send('ready', { value: true })
  await waitFor(() => a.room?.players.every(p => p.ready))
  assert.equal(a.room.phase, 'lobby')
  a.send('start')
  await waitFor(() => d.room.phase === 'countdown', 35000)
  for (const x of [a,b,c,c]) x.send('skip')
  await waitFor(() => d.room.skips === 3)
  assert(d.room.remaining > 9000 && d.room.remaining <= 12400 && d.state.tick === 0)
  d.send('skip')
  await waitFor(() => a.room.skips === 4)
  assert.equal(a.room.remaining, 0)
  await waitFor(() => d.state?.tick > 3)
  assert.equal(b.state.players.length, 4)
  const first = a.state.players[0].p[0]
  a.send('input', { forward: 1, yaw: Math.PI/2, x: 500, out: 'win' })
  await waitFor(() => d.state.players[0].p[0] > first + .06)
  a.send('pause')
  await waitFor(() => b.room.phase === 'paused')
  const frozen = b.state.tick
  await new Promise(r => setTimeout(r, 230))
  assert.equal(b.state.tick, frozen)
  a.ws.terminate()
  await waitFor(() => b.room.host === b.welcome.id)
  const other = await open('resume', { code, token: a.welcome.token })
  assert.equal(other.welcome.id, a.welcome.id)
  b.send('resumeGame')
  await waitFor(() => other.state?.tick > frozen)
  assert.equal(other.state.players.length, 4)
  for (const x of [b,c,d]) x.send('leave')
  await waitFor(() => other.room.phase === 'results')
  assert.deepEqual(other.room.players.map(p => !!p.out), [false,true,true,true])
  console.log('PASS four players, capacity, authority, pause, host transfer, reconnect and disconnect win')
} finally {
  for (const c of clients) c.ws.terminate()
  server.close()
}
