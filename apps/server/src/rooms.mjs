import { SHOW_SECONDS } from '../../../src/combat/ShowTiming.ts'
import { randomBytes, randomInt } from 'node:crypto'
import { WebSocketServer } from 'ws'

const codebook = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const code = () => Array.from({ length: 6 }, () => codebook[randomInt(codebook.length)]).join('')
const send = (peer, obj) => {
  if (peer.ws?.readyState === 1) peer.ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj))
}
const valid = id => Number.isInteger(id) && id >= 0 && id < 4
const maxRooms = 12

export function installRooms(server, introSeconds = SHOW_SECONDS) {
  const rooms = new Map()
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 16384 })
  const upgrade = (req, socket, head) => {
    if (req.url !== '/brawl') return
    if (!['http://', 'https://'].some(s => req.headers.origin === s + req.headers.host)) return socket.destroy()
    sockets.handleUpgrade(req, socket, head, ws => sockets.emit('connection', ws))
  }
  server.on('upgrade', upgrade)
  const broadcast = (r, obj) => {
    const packet = JSON.stringify(obj)
    for (const p of r.players) send(p, packet)
  }
  const sync = r => {
    if (!r.players.some(p => p.id === r.host && p.ws)) r.host = r.players.find(p => p.ws)?.id
    broadcast(r, { type: 'room', code: r.code, host: r.host, phase: r.phase,
      remaining: r.phase === 'countdown' ? Math.max(0, r.until - performance.now()) : 0,
      skips: r.players.filter(p => p.skip).length,
      players: r.players.map(({ id, name, skin, ready, ws, mic }, i) => ({
        id, name, skin, ready, connected: !!ws, mic, out: r.battle?.seats[i]?.f.out || '',
      })) })
  }
  const destroy = r => {
    rooms.delete(r.code)
    r.battle?.dispose()
    r.battle = null
    r.phase = 'closed'
  }
  const back = (r, reason) => {
    r.battle?.dispose()
    r.battle = null
    r.phase = 'lobby'
    r.players = r.players.filter(p => p.ws)
    for (const p of r.players) p.ready = false
    if (!r.players.length) return destroy(r)
    sync(r)
    if (reason) broadcast(r, { type: 'error', message: reason })
  }
  const countdown = r => {
    if (r.phase !== 'loading' || !r.battle || !r.players.every(p => p.loaded && p.ws)) return
    r.phase = 'countdown'
    for (const p of r.players) p.skip = false
    r.until = performance.now() + introSeconds * 1000
    sync(r)
    broadcast(r, { type: 'state', ...r.battle.snapshot(true) })
  }
  async function launch(r) {
    r.phase = 'loading'
    r.until = performance.now() + 35000
    const attempt = ++r.round
    for (const p of r.players) p.loaded = p.ready = false
    sync(r)
    try {
      const { startBattle } = await import('./match.mjs')
      const battle = await startBattle(r.players.length)
      if (r.phase !== 'loading' || attempt !== r.round) return battle.dispose()
      r.battle = battle
      r.refresh = true
      countdown(r)
    } catch (e) {
      console.error('Cannot load match', e)
      if (r.phase === 'loading' && attempt === r.round) back(r, 'Hindi nag-load ang arena. Subukan ulit.')
    }
  }
  function leave(r, p, immediate) {
    const i = r.players.indexOf(p)
    if (i < 0) return
    p.ws = null
    p.mic = p.ready = false
    p.until = immediate ? 0 : performance.now() + 20000
    r.battle?.clear(i)
    if (immediate && ['loading', 'countdown', 'results'].includes(r.phase)) return back(r)
    if (immediate && r.phase === 'lobby') r.players.splice(i, 1)
    if (immediate && !r.players.some(a => a.ws)) return destroy(r)
    sync(r)
  }

  sockets.on('connection', ws => {
    let r, p, budget = 160, since = Date.now(), joined = false
    const deadline = setTimeout(() => { if (!joined) ws.close(1008) }, 12000)
    ws.on('error', () => ws.terminate())
    ws.on('close', () => {
      clearTimeout(deadline)
      if (p?.ws === ws && r.phase !== 'closed') leave(r, p, false)
    })
    const reject = message => send({ ws }, { type: 'error', message })
    ws.on('message', (raw, binary) => {
      if (Date.now() - since >= 1000) { budget = 160; since = Date.now() }
      if (binary || --budget < 0 || ws.readyState !== 1) return
      let m
      try { m = JSON.parse(raw) } catch { return }
      if (typeof m?.type !== 'string') return
      if (!joined) {
        if (m.version !== 1) return reject('Refresh the game to join this room.')
        if (m.type === 'create') {
          if (rooms.size >= maxRooms) return reject('Server busy. Try again shortly.')
          let key = code()
          while (rooms.has(key)) key = code()
          r = { code: key, phase: 'lobby', players: [], round: 0 }
          rooms.set(key, r)
        } else if (m.type === 'join' || m.type === 'resume') r = rooms.get(m.code)
        else return
        if (!r) return reject('Walang room na may ganyang code.')
        if (m.type === 'resume') {
          p = r.players.find(a => !a.ws && a.token === m.token && a.until > performance.now())
          if (!p) return reject('Tapos na ang reconnect window.')
          r.refresh = true
        } else {
          if (r.phase !== 'lobby' || r.players.length >= 4) return reject('Puno na o may laban na.')
          const name = (typeof m.name === 'string' ? m.name : '').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 16)
          p = { id: randomBytes(6).toString('hex'), name: name || 'Tambay ' + (r.players.length + 1),
            skin: valid(m.skin) ? m.skin : 0, ready: false, mic: false }
          r.players.push(p)
        }
        p.ws = ws
        p.token = randomBytes(24).toString('hex')
        joined = true
        send(p, { type: 'welcome', id: p.id, token: p.token, code: r.code })
        sync(r)
        if (r.battle && r.phase !== 'playing') broadcast(r, { type: 'state', ...r.battle.snapshot(true) })
        return
      }
      if (p.ws !== ws || r.phase === 'closed') return
      const i = r.players.indexOf(p)
      if (m.type === 'leave') { leave(r, p, true); ws.close(); return }
      if (m.type === 'input') {
        if (r.phase === 'playing' && !r.battle.seats[i].f.out) r.battle.input(i, m)
        return
      }
      if (m.type === 'clear') { r.battle?.clear(i); return }
      if (m.type === 'mic') { p.mic = m.enabled === true; sync(r); return }
      if (m.type === 'signal') {
        const other = r.players.find(a => a.id === m.to && a !== p)
        if (other && (r.phase === 'playing' || r.phase === 'paused')) {
          const seats = r.battle.seats
          if (!!seats[i].f.out !== !!seats[r.players.indexOf(other)].f.out) return
        }
        if (other?.ws && p.mic && other.mic) send(other, { type: 'signal', from: p.id, signal: m.signal })
        return
      }
      if (m.type === 'skin' && r.phase === 'lobby' && valid(m.skin)) {
        p.skin = m.skin; p.ready = false; sync(r)
      }
      if (m.type === 'ready' && ['lobby','results'].includes(r.phase)) {
        p.ready = m.value === true
        if (r.phase === 'results' && r.players.some(a => a.expired)) {
          r.players = r.players.filter(a => !a.expired)
          return back(r)
        }
        if (r.phase === 'results' && r.players.length > 1 && r.players.every(a => a.ready && a.ws)) {
          r.battle.dispose(); r.battle = null; void launch(r)
        } else sync(r)
      }
      if (m.type === 'skip' && r.phase === 'countdown' && !p.skip) {
        p.skip = true
        if (r.players.every(a => a.skip)) r.until = performance.now()
        sync(r)
      }
      if (m.type === 'loaded' && r.phase === 'loading') { p.loaded = true; countdown(r) }
      if (p.id !== r.host) return
      if (m.type === 'start' && r.phase === 'lobby' && r.players.length > 1 && r.players.every(a => a.ready && a.ws)) void launch(r)
      if (m.type === 'lobby' && r.phase === 'results') back(r)
      if (m.type === 'pause' && r.phase === 'playing') {
        r.phase = 'paused'; r.until = performance.now() + 30000
        r.players.forEach((_, j) => r.battle.clear(j))
        sync(r)
      } else if (m.type === 'resumeGame' && r.phase === 'paused') {
        r.phase = 'playing'; r.last = performance.now(); sync(r)
      }
    })
  })

  const loop = setInterval(() => {
    const now = performance.now()
    for (const r of rooms.values()) {
      try {
        const expired = r.players.filter(p => !p.ws && p.until <= now && !p.expired)
        if (expired.length) {
          if (!r.players.some(p => p.ws) && r.players.every(p => p.until <= now)) { destroy(r); continue }
          if (r.phase === 'lobby') {
            r.players = r.players.filter(p => !expired.includes(p))
            sync(r)
          } else if (['loading', 'countdown', 'results'].includes(r.phase)) { back(r); continue }
          else for (const p of expired) { p.expired = true; r.battle.seats[r.players.indexOf(p)].lost = true }
        }
        if (r.phase === 'loading' && now >= r.until) { back(r, 'Loading timed out. Ready up to retry.'); continue }
        if (['countdown','paused'].includes(r.phase) && now >= r.until) {
          r.phase = 'playing'; r.last = now; sync(r)
        }
        if (r.phase !== 'playing') continue
        if (now - r.last > 160) r.last = now - 160
        while (now - r.last >= 1000 / 60 && r.phase === 'playing') {
          r.last += 1000 / 60
          const b = r.battle
          b.step()
          const count = b.seats.filter(s => s.f.out).length
          if (count !== r.out) { r.out = count; sync(r) }
          if (b.duel.tick % 3 === 0 || b.finished) {
            const packet = JSON.stringify({ type: 'state', ...b.snapshot(r.refresh || b.duel.tick % 120 === 0) })
            r.refresh = false
            for (const p of r.players) {
              if (p.ws?.bufferedAmount > 160000) r.refresh = true
              else send(p, packet)
            }
          }
          if (b.finished) { r.phase = 'results'; sync(r) }
        }
      } catch (error) { console.error('Match stopped', error); back(r, 'Round stopped safely. Ready up again.') }
    }
  }, 8)
  loop.unref()
  const heartbeat = setInterval(() => {
    for (const ws of sockets.clients) {
      if (ws.stale) { ws.terminate(); continue }
      ws.stale = true
      ws.once('pong', () => { ws.stale = false })
      ws.ping()
    }
  }, 8000)
  heartbeat.unref()
  const close = () => {
    clearInterval(loop)
    clearInterval(heartbeat)
    for (const ws of sockets.clients) ws.terminate()
    for (const r of rooms.values()) destroy(r)
    sockets.close()
    server.off('upgrade', upgrade)
  }
  server.once('close', close)
  return close
}
