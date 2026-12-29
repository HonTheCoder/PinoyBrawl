import { roster, fighterRig, selected } from './Roster.ts'
import type { HumanoidRig } from '../animation/HumanoidRig.ts'
import type { MainMenu } from './MainMenu.ts'
import type { PlaygroundInput } from '../input/PlaygroundInput.ts'
import type { RoomView } from '../network/RoomView.ts'
import type { DuelEffects } from '../rendering/DuelEffects.ts'
import { Voice, type Room } from '../network/Voice.ts'
import './club.css'

const list = roster.map((x, i) => '<option value="' + i + '">' + x.name + '</option>').join('')
const get = <T extends HTMLElement = HTMLButtonElement>(root: HTMLElement, selector: string) =>
  root.querySelector<T>(selector)!
const button = (label: string, cls = '') => '<button class="club-btn ' + cls + '">' + label + '</button>'

export class Club {
  private readonly panel = document.createElement('section')
  private readonly pick = document.createElement('section')
  private readonly hud = document.createElement('output')
  private readonly send = (m: object) => { if (this.socket?.readyState === 1) this.socket.send(JSON.stringify(m)) }
  private readonly voice = new Voice(this.send, () => this.voiceState())
  private readonly menu: MainMenu
  private readonly scene: RoomView
  private readonly input: PlaygroundInput
  private readonly effects: DuelEffects
  private readonly swap: (rig: HumanoidRig) => void
  private readonly exit: () => void
  private readonly feedback: HTMLElement
  private readonly users: HTMLElement
  private readonly start: HTMLButtonElement
  private readonly ready: HTMLButtonElement
  private readonly capture: HTMLButtonElement
  private readonly mic: HTMLButtonElement
  private readonly mute: HTMLButtonElement
  private readonly device: HTMLSelectElement
  private readonly skin: HTMLSelectElement
  private readonly name: HTMLInputElement
  private readonly code: HTMLInputElement
  private rig: HumanoidRig
  private room?: Room
  private id = ''
  private token = ''
  private socket?: WebSocket
  private retry?: number
  private retryUntil = 0
  private captured = false
  private started = false
  private lastInput = 0
  private lastVoice = 0
  private lastFrame = 0
  private request = 0
  private skinIndex = selected()
  rotation = -.4
  distance = 2.88
  get picking() { return !this.pick.hidden }
  get online() { return !!this.room }
  get preview() { return this.rig }

  constructor(menu: MainMenu, scene: RoomView, effects: DuelEffects, input: PlaygroundInput,
    rig: HumanoidRig, swap: (rig: HumanoidRig) => void, exit: () => void, signal: AbortSignal) {
    this.menu = menu
    this.scene = scene
    this.effects = effects
    this.input = input
    this.swap = swap
    this.exit = exit
    this.rig = rig
    const parent = menu.root.parentElement!
    const play = menu.button
    play.insertAdjacentHTML('afterend', '<button class="action private-room"><span>Private room</span></button>' +
      '<button class="action change"><span>Fighters</span></button>')
    this.pick.hidden = this.panel.hidden = this.hud.hidden = true
    this.hud.className = 'mic-live'
    this.pick.className = 'pick-stage'
    this.pick.innerHTML = '<div class="club-box"><small>BULALO BREAKDOWN</small><h2>Pili ka!</h2>' +
      roster.map((f,i) => '<button data-skin="' + i + '"><i>0' + (i + 1) + '</i>' + f.name + '</button>').join('') +
      '<footer>' + button('Bumalik','cancel') + button('Piliin','gold ok') + '</footer></div>' +
      '<div class="turntable"><span>Drag to rotate · Scroll to zoom</span></div>'
    const p = this.panel
    p.className = 'room-stage'
    p.innerHTML = '<div class="club-box"><header><small>BULALO BREAKDOWN</small>' + button('Bumalik','exit') +
      '</header><h2>Private room</h2><div class="entry"><label>Palayaw<input maxlength="16" placeholder="Tambay" autocomplete="off"></label></div>' +
      '<label class="outfit">Fighter<select class="skin">' + list + '</select></label>' +
      '<div class="entry">' + button('Gumawa ng room','gold create') +
      '<div class="join-line"><input class="code" placeholder="ROOM CODE" maxlength="6" aria-label="Room code" autocomplete="off">' +
      button('Sumali','join') + '</div><small>2–4 PLAYERS  /  PRIVATE</small></div>' +
      '<div class="joined" hidden><div class="players"></div><div class="comms">' + button('Open mic','mic') +
      button('Mute','mute') + '<label class="volume">Voice <input type="range" min="0" max="100" value="83"></label></div>' +
      '<select class="device" aria-label="Microphone" hidden></select>' +
      '<div class="voice-note">Mic off · Optional proximity voice</div>' +
      '<footer>' + button('Ready','ready') + button('Simulan','start gold') + button('Laban!','capture gold') +
      '</footer></div><p role="status"></p></div>'
    parent.append(this.pick, p, this.hud)
    this.feedback = get(p,'p')
    this.users = get(p,'.players')
    this.start = get(p,'.start')
    this.ready = get(p,'.ready')
    this.capture = get(p,'.capture')
    this.mic = get(p,'.mic')
    this.mute = get(p,'.mute')
    this.device = get(p,'.device')
    this.skin = get(p,'.skin')
    this.name = get(p,'.entry input')
    this.code = get(p,'.code')
    this.skin.value = String(this.skinIndex)
    const turn = get<HTMLElement>(this.pick,'.turntable')
    turn.onpointerdown = e => turn.setPointerCapture(e.pointerId)
    turn.onpointermove = e => { if (turn.hasPointerCapture(e.pointerId)) this.rotation += e.movementX * .016 }
    turn.onwheel = e => { this.distance = Math.max(1.82, Math.min(4.15, this.distance + .002 * e.deltaY)) }
    get(menu.root,'.change').onclick = () => {
      this.pick.hidden = false
      menu.root.hidden = true
      this.rotation = -.4
      this.distance = 2.88
      this.choose(selected())
    }
    this.pick.querySelectorAll<HTMLButtonElement>('[data-skin]').forEach(b => b.onclick = () => this.choose(Number(b.dataset.skin)))
    get(this.pick,'.cancel').onclick = () => this.closePick(false)
    get(this.pick,'.ok').onclick = () => this.closePick(true)
    get(menu.root,'.private-room').onclick = () => {
      menu.root.hidden = true
      p.hidden = false
      this.feedback.textContent = ''
      this.connecting(false)
      this.name.focus()
    }
    this.skin.onchange = () => this.send({ type: 'skin', skin: Number(this.skin.value) })
    this.code.oninput = () => { this.code.value = this.code.value.toUpperCase().replace(/[^A-Z2-9]/g,'') }
    this.code.onkeydown = e => { if (e.key === 'Enter') get(p,'.join').click() }
    get(p,'.create').onclick = () => this.connect('create')
    get(p,'.join').onclick = () => this.connect('join')
    get(p,'.exit').onclick = () => this.leave()
    this.ready.onclick = () => {
      this.effects.enableSound()
      this.send({ type: 'ready', value: !this.room?.players.find(player => player.id === this.id)?.ready })
    }
    this.start.onclick = () => {
      this.effects.enableSound()
      const phase = this.room?.phase
      this.send({ type: phase === 'results' ? 'lobby' : phase === 'playing' ? 'pause' : phase === 'paused' ? 'resumeGame' : 'start' })
    }
    this.capture.onclick = () => {
      this.effects.enableSound()
      menu.button.click()
    }
    this.mic.onclick = () => {
      if (this.voice.active || this.voice.busy) this.voice.stop()
      else void this.openMic()
    }
    this.device.onchange = () => void this.openMic(this.device.value)
    this.mute.onclick = () => { this.voice.toggle(); this.voiceState() }
    const volume = get<HTMLInputElement>(p,'.volume input')
    volume.oninput = () => this.voice.setVolume(Number(volume.value)/100)
    window.addEventListener('keydown', e => {
      if (this.captured && this.room?.phase === 'playing' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey
        && this.room.players.find(p => p.id === this.id)?.out && this.scene.spectator.key(e.code)) {
        e.preventDefault()
        return
      }
      if (e.code === 'Escape' && this.picking) this.closePick(false)
      else if (e.code === 'Escape' && !this.room && !p.hidden) this.leave()
      if (e.code === 'KeyM' && !e.repeat && this.captured && this.voice.active && !Object.values(input.fightKeys).includes('KeyM')) this.mute.click()
    }, { signal })
    window.addEventListener('pagehide', () => this.leave(), { signal })
    signal.addEventListener('abort', () => this.leave(), { once: true })
  }

  private async choose(i: number) {
    const request = ++this.request
    const ok = get(this.pick,'.ok')
    ok.disabled = true
    this.pick.querySelectorAll<HTMLButtonElement>('[data-skin]').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.skin) === i)))
    try {
      const rig = await fighterRig(i)
      if (request !== this.request || !this.picking) { rig.dispose(); return }
      this.rig = rig
      this.skinIndex = i
      ok.disabled = false
      get(this.pick,'.turntable span').textContent = roster[i].tag + '   /   Drag to turn · Scroll to zoom'
    } catch { get(this.pick,'.turntable span').textContent = 'Model unavailable. Choose another fighter.' }
  }

  private closePick(save: boolean) {
    this.request++
    if (save) {
      try { localStorage.setItem('pb.fighter', String(this.skinIndex)) } catch { /* session only */ }
      this.skin.value = String(this.skinIndex)
      this.swap(this.rig)
    }
    this.pick.hidden = true
    this.menu.root.hidden = false
    this.menu.redraw()
  }

  private connecting(disabled: boolean) {
    get(this.panel,'.create').disabled = get(this.panel,'.join').disabled = disabled
  }

  private connect(type: 'create'|'join'|'resume') {
    if (type === 'join' && this.code.value.length !== 6) { this.feedback.textContent = 'Anim na character ang room code.'; return }
    this.connecting(true)
    this.feedback.textContent = type === 'resume' ? 'Reconnecting…' : 'Kumokonekta…'
    const ws = this.socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/brawl')
    ws.onopen = () => this.send({ type, version: 1, name: this.name.value, code: this.room?.code ?? this.code.value,
      skin: Number(this.skin.value), token: this.token })
    ws.onmessage = e => {
      if (ws !== this.socket) return
      const msg = JSON.parse(e.data)
      if (msg.type === 'error') {
        if (!this.room || type === 'resume' && this.retryUntil) {
          this.leave()
          this.panel.hidden = false
          this.menu.root.hidden = true
        }
        this.feedback.textContent = msg.message
      }
      if (msg.type === 'welcome') {
        this.id = msg.id
        this.token = msg.token
        this.retryUntil = 0
        this.feedback.textContent = ''
      }
      if (msg.type === 'room') this.sync(msg)
      if (msg.type === 'state') this.scene.receive(msg)
      if (msg.type === 'signal') void this.voice.signal(msg.from, msg.signal).catch(() => {
        this.feedback.textContent = 'Voice connection failed. Toggle voice to retry.'
      })
    }
    ws.onclose = () => {
      if (ws !== this.socket) return
      if (this.room) {
        this.voice.stop()
        this.input.release()
        this.retryUntil ||= Date.now() + 19500
        if (Date.now() < this.retryUntil) {
          this.retry = window.setTimeout(() => this.connect('resume'), 900)
          this.feedback.textContent = 'Reconnecting…'
          return
        }
        this.leave()
        this.panel.hidden = false
        this.menu.root.hidden = true
      }
      this.feedback.textContent = 'Room server unavailable. Try again.'
      this.connecting(false)
    }
  }

  vote() { this.send({ type: 'skip' }) }

  private sync(room: Room) {
    const prior = this.room?.phase
    const phase = room.phase
    this.room = room
    const me = room.players.find(p => p.id === this.id)!
    this.voice.sync(room, this.id)
    this.panel.classList.toggle('podium', phase === 'results')
    if (phase === 'countdown') this.scene.show.begin(room.remaining / 1000, room.skips, room.players.length)
    if (prior !== phase) {
      if (phase === 'loading') {
        this.started = false
        void this.scene.load(room, this.id).then(ok => { if (ok) this.send({ type: 'loaded' }) })
          .catch(() => { this.feedback.textContent = 'Hindi nag-load ang fighter. Bumalik at subukan ulit.' })
      }
      if (phase === 'playing' && !this.started) {
        this.scene.show.finishIntro()
        this.input.discard()
        this.started = true
      }
      if (phase === 'lobby' && prior) { this.scene.clear(); this.exit() }
      if (phase === 'results' || phase === 'paused' || phase === 'lobby') this.input.release()
    }
    this.panel.hidden = this.captured && ['playing','countdown'].includes(phase)
    for (const e of this.panel.querySelectorAll<HTMLElement>('.entry')) e.hidden = true
    get(this.panel,'.joined').hidden = false
    get(this.panel,'.outfit').hidden = phase !== 'lobby'
    get(this.panel,'.exit').textContent = 'Umalis'
    this.skin.value = String(me.skin)
    const winner = room.players.find(p => !p.out)
    get(this.panel,'h2').textContent = phase === 'results' ? winner ? winner.name + ' panalo!' : 'Tabla!'
      : phase === 'lobby' ? room.code : phase === 'paused' ? 'Time-out' : phase === 'loading' ? 'Sandali…' : 'Laban!'
    this.users.replaceChildren()
    if (phase === 'results') {
      const legend = document.createElement('small')
      legend.textContent = 'ELIMS   /   GRABS   /   TIME'
      this.users.insertAdjacentElement('afterbegin', legend)
    }
    room.players.forEach((p,i) => {
      const row = document.createElement('div')
      row.dataset.id = p.id
      const name = document.createElement('b')
      name.textContent = (p.id === room.host ? '★ ' : '') + p.name + (p.id === this.id ? ' (ikaw)' : '')
      const label = document.createElement('span')
      label.textContent = roster[p.skin].name
      const ready = document.createElement('em')
      ready.textContent = !p.connected ? 'Offline' : p.ready ? 'Ready' : p.out || (phase === 'lobby' ? '…' : '')
      row.append(name, label, ready)
      if (phase === 'results') {
        const stats = document.createElement('small')
        stats.textContent = this.scene.summary(i).join('   /   ')
        row.append(stats)
      }
      if (p.mic && p.id !== this.id) {
        const mute = document.createElement('button')
        mute.textContent = this.voice.isMuted(p.id) ? 'Unmute' : 'Mute'
        mute.onclick = () => { this.voice.mute(p.id); mute.textContent = this.voice.isMuted(p.id) ? 'Unmute' : 'Mute' }
        row.append(mute)
      }
      row.style.setProperty('--slot', String(i))
      this.users.append(row)
    })
    this.ready.hidden = phase !== 'lobby' && phase !== 'results'
    this.ready.textContent = me.ready ? 'Cancel' : phase === 'results' ? 'Rematch' : 'Ready'
    this.start.hidden = room.host !== this.id || phase === 'loading' || phase === 'countdown'
    this.start.textContent = phase === 'results' ? 'Lobby' : phase === 'playing' ? 'Pause' : phase === 'paused' ? 'Resume' : 'Simulan'
    this.start.disabled = phase === 'lobby' && (room.players.length < 2 || !room.players.every(p => p.ready && p.connected))
    this.capture.hidden = phase !== 'playing' && phase !== 'countdown'
    this.capture.textContent = me.out ? 'Manood' : 'Laban!'
    this.feedback.textContent = phase === 'lobby' ? 'Ibigay ang code sa kalaro. Mag-ready muna ang lahat.'
      : phase === 'countdown' ? 'Click Laban! para makontrol ang fighter.' : phase === 'playing' ? 'Tuloy ang laban habang bukas ang menu.' : ''
    this.voiceState()
  }

  private async openMic(device = '') {
    try {
      const start = this.voice.start(device)
      this.voiceState()
      await start
      if (!this.voice.active) return
      const sources = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput')
      this.device.replaceChildren(...sources.map((d,i) => new Option(d.label || 'Mic ' + (i+1), d.deviceId)))
      if (device) this.device.value = device
    } catch (error) {
      this.feedback.textContent = error instanceof Error && error.message.includes('HTTPS') ? error.message : 'Mic unavailable. Check device and permission.'
    } finally { this.voiceState() }
  }

  private voiceState() {
    this.mic.textContent = this.voice.busy ? 'Cancel mic' : this.voice.active ? 'Voice off' : 'Open mic'
    this.mute.hidden = this.device.hidden = !this.voice.active
    this.mute.textContent = this.voice.live ? 'Mute mic' : 'Unmute mic'
    this.hud.hidden = !this.captured || !this.voice.active
    const hotkey = Object.values(this.input.fightKeys).includes('KeyM') ? 'Esc' : 'M'
    this.hud.textContent = (this.voice.live ? 'MIC ON' : 'MUTED') + '  ·  ' + hotkey
    get(this.panel,'.voice-note').textContent = this.voice.active ? this.voice.live ? 'Mic on · Proximity voice sa laban' : 'Mic muted · Listening only' : 'Mic off · Optional proximity voice'
  }

  captureChanged(active: boolean) {
    this.captured = active
    this.panel.hidden = active
    if (!active) this.send({ type: 'clear' })
    this.voiceState()
  }

  frame(now: number) {
    const r = this.room
    if (!r) return
    const dt = Math.max(0, Math.min(.07, (now - this.lastFrame)/1000))
    this.lastFrame = now
    if (r.phase !== 'lobby' && r.phase !== 'loading') {
      this.scene.render(r, now, dt, this.input, id => this.voice.speaking(id))
      if (this.captured && r.phase === 'playing' && now - this.lastInput >= 15 && !r.players.find(p => p.id === this.id)?.out) {
        this.send(this.scene.controls(this.input))
        this.lastInput = now
      }
    }
    if (this.voice.active && now - this.lastVoice >= 70) {
      this.voice.mix(id => this.scene.distance(r.players.findIndex(p => p.id === id)))
      for (const el of this.users.querySelectorAll<HTMLElement>('[data-id]')) {
        const id = el.dataset.id!
        el.classList.toggle('speaking', this.voice.speaking(id))
        el.dataset.voice = this.voice.status(id) ?? ''
      }
      this.lastVoice = now
    }
  }

  leave() {
    clearTimeout(this.retry)
    this.retryUntil = 0
    this.voice.stop()
    this.send({ type: 'leave' })
    this.socket?.close()
    this.socket = undefined
    this.input.release()
    this.captured = false
    this.panel.hidden = true
    this.panel.classList.remove('podium')
    if (this.room) { this.scene.clear(); this.exit() }
    this.room = undefined
    this.id = this.token = ''
    this.menu.root.hidden = false
    this.menu.redraw()
    for (const e of this.panel.querySelectorAll<HTMLElement>('.entry')) e.hidden = false
    get(this.panel,'.joined').hidden = true
    get(this.panel,'.outfit').hidden = false
    get(this.panel,'h2').textContent = 'Private room'
    get(this.panel,'.exit').textContent = 'Bumalik'
    this.connecting(false)
  }
}
