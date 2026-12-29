export type Member = { id: string; name: string; skin: number; ready: boolean; connected: boolean; mic: boolean; out: string }
export type Room = { remaining: number; skips: number; code: string; host: string; phase: 'lobby'|'loading'|'countdown'|'playing'|'paused'|'results'; players: Member[] }
export type Signal = { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }
type Link = { pc: RTCPeerConnection; channel?: GainNode; meter?: AnalyserNode; candidates: RTCIceCandidateInit[] }
type Sender = (message: object) => void

// Both players explicitly opt in. A fixed ID ordering designates the
// sole offerer and prevents simultaneous offers when several users join.
export class Voice {
  private send: Sender
  private context?: AudioContext
  private stream?: MediaStream
  private local?: AnalyserNode
  private peers = new Map<string, Link>()
  private muted = new Set<string>()
  private generation = 0
  private volume = .83
  private data = new Uint8Array(256)
  private self = ''
  private room?: Room
  private pending = false
  private off: () => void

  constructor(send: Sender, off: () => void) { this.send = send; this.off = off }
  get active() { return !!this.stream }
  get live() { return !!this.stream?.getAudioTracks()[0]?.enabled }
  get busy() { return this.pending }

  async start(device = '') {
    if (!navigator.mediaDevices?.getUserMedia) throw Error('Open mic needs HTTPS or localhost.')
    if (this.pending) return
    this.pending = true
    const request = ++this.generation
    const context = this.context ??= new AudioContext()
    try {
      await context.resume()
      const stream = await navigator.mediaDevices.getUserMedia({ video: false, audio: {
        deviceId: device ? { exact: device } : undefined, echoCancellation: true, noiseSuppression: true, autoGainControl: true,
      } })
      if (request !== this.generation) { stream.getTracks().forEach(t => t.stop()); return }
      const track = stream.getAudioTracks()[0]
      const previous = this.stream
      track.enabled = !previous || this.live
      track.onended = () => { if (this.stream === stream) this.stop() }
      this.stream = stream
      this.local = this.meter(stream)
      if (previous) {
        previous.getTracks().forEach(t => t.stop())
        for (const { pc } of this.peers.values()) {
          const sender = pc.getSenders().find(s => s.track?.kind === 'audio')
          if (sender) await sender.replaceTrack(track)
        }
      }
      this.send({ type: 'mic', enabled: true })
    } finally { if (request === this.generation) this.pending = false }
  }

  private meter(stream: MediaStream, link?: Link) {
    const ctx = this.context!
    const meter = ctx.createAnalyser()
    meter.fftSize = 256
    ctx.createMediaStreamSource(stream).connect(meter)
    if (link) {
      link.channel = ctx.createGain()
      link.channel.gain.value = 0
      meter.connect(link.channel).connect(ctx.destination)
    }
    return meter
  }

  speaking(id: string) {
    const meter = id === this.self ? this.local : this.peers.get(id)?.meter
    if (!meter || this.muted.has(id) || id === this.self && !this.live) return false
    meter.getByteTimeDomainData(this.data)
    let sum = 0
    for (const v of this.data) sum += (v - 128) ** 2
    return sum > 7 * this.data.length
  }

  toggle() {
    const t = this.stream?.getAudioTracks()[0]
    if (t) t.enabled = !t.enabled
  }

  mute(id: string) {
    if (this.muted.has(id)) this.muted.delete(id)
    else this.muted.add(id)
  }
  isMuted(id: string) { return this.muted.has(id) }
  setVolume(n: number) { this.volume = n }
  status(id: string) { return this.peers.get(id)?.pc.connectionState }

  mix(distance: (peer: string) => number) {
    for (const [id, link] of this.peers) {
      if (!link.channel || !this.context) continue
      const d = this.room?.phase === 'playing' && !this.room.players.find(m => m.id === id)?.out ? distance(id) : 0
      const x = Math.min(1, Math.max(0, (d - 3) / 13))
      const volume = this.muted.has(id) ? 0 : (1 - x * x * (3 - 2 * x)) * this.volume
      link.channel.gain.setTargetAtTime(volume, this.context.currentTime, .055)
    }
  }

  sync(room: Room, self: string) {
    this.self = self
    this.room = room
    const me = room.players.find(p => p.id === self)
    const separate = room.phase === 'playing' || room.phase === 'paused'
    const peers = room.players.filter(p => this.active && me?.mic && p.id !== self && p.mic && p.connected
      && (!separate || !!me.out === !!p.out))
    for (const [id, link] of this.peers) if (!peers.some(p => p.id === id)) {
      link.channel?.disconnect()
      link.pc.close()
      this.peers.delete(id)
    }
    for (const { id } of peers) if (!this.peers.has(id)) {
      let iceServers: RTCIceServer[] = []
      try { iceServers = JSON.parse(import.meta.env.VITE_ICE_SERVERS || '[]') } catch { /* local networking */ }
      const pc = new RTCPeerConnection({ iceServers })
      const link: Link = { pc, candidates: [] }
      this.peers.set(id, link)
      pc.ontrack = e => {
        if (this.peers.get(id) === link && e.track.kind === 'audio') link.meter = this.meter(new MediaStream([e.track]), link)
      }
      pc.onicecandidate = e => {
        if (e.candidate && this.peers.get(id) === link) this.send({ type: 'signal', to: id, signal: { candidate: e.candidate } })
      }
      pc.addTrack(this.stream!.getAudioTracks()[0], this.stream!)
      if (self < id) {
        pc.onnegotiationneeded = () => { void this.describe(id, link).catch(() => pc.close()) }
        pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') pc.restartIce() }
      }
    }
  }

  private async describe(id: string, link: Link) {
    await link.pc.setLocalDescription()
    if (this.peers.get(id) === link)
      this.send({ type: 'signal', to: id, signal: { description: link.pc.localDescription } })
  }

  async signal(id: string, msg: Signal) {
    const link = this.peers.get(id)
    if (!link || !msg) return
    const { pc, candidates } = link
    if (msg.description && msg.description.type === (this.self < id ? 'answer' : 'offer')) {
      await pc.setRemoteDescription(msg.description)
      if (msg.description.type === 'offer') await this.describe(id, link)
      for (const c of candidates.splice(0)) await pc.addIceCandidate(c)
    } else if (msg.candidate) {
      if (pc.remoteDescription) await pc.addIceCandidate(msg.candidate)
      else if (candidates.length < 40) candidates.push(msg.candidate)
    }
  }

  stop() {
    this.generation++
    this.pending = false
    this.stream?.getTracks().forEach(t => t.stop())
    if (this.active) this.send({ type: 'mic', enabled: false })
    this.stream = this.local = undefined
    for (const { pc, channel } of this.peers.values()) { channel?.disconnect(); pc.close() }
    this.peers.clear()
    if (this.context) void this.context.close()
    this.context = undefined
    this.off()
  }
}
