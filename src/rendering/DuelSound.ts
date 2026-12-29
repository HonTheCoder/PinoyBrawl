import { cuts } from '../combat/ShowTiming.ts'
import type { Effect } from '../combat/Fighter.ts'
import { calls, meme, type Call } from '../combat/Banter.ts'

const intro = new URL('../assets/audio/bulalo.mp3', import.meta.url)
const reactions = new URL('../assets/audio/reactions.mp3', import.meta.url)
const victory = new URL('../assets/audio/panalo.mp3', import.meta.url)
const themes = [
  new URL('../assets/audio/Kampana.mp3', import.meta.url),
  new URL('../assets/audio/Kendeng.mp3', import.meta.url),
  new URL('../assets/audio/Kislap.mp3', import.meta.url),
  new URL('../assets/audio/Sabaw.mp3', import.meta.url),
]

// A shared air buffer supplies the attack and surface noise. Pitch dives
// and short delayed transients give impacts weight without sampled music.
export class DuelSound {
  private ctx?: AudioContext
  private noise?: AudioBuffer
  private mix?: DynamicsCompressorNode
  private music?: AudioBufferSourceNode
  private songs: (AudioBuffer | undefined)[] = []
  private encore?: AudioBuffer
  private ending = 0
  private lastDrop = -Infinity
  private take?: AudioBuffer
  private clip?: AudioBuffer
  private enabled = true
  private generation = 0
  private loaded?: Promise<unknown>
  private introReady?: Promise<void>
  private reactionsReady?: Promise<void>
  get hasDialogue() { return !!this.clip }
  private loading = false
  get voices() { return this.enabled }
  set voices(enabled: boolean) {
    if (!enabled && this.enabled) this.stopCommentary()
    this.enabled = enabled
  }
  private readonly speaking = new Set<AudioBufferSourceNode>()
  get speaker() { return this.speaking.size > 0 }

  enable() {
    if (!window.AudioContext) return
    if (!this.ctx) {
      const ctx = this.ctx = new AudioContext()
      const mix = this.mix = ctx.createDynamicsCompressor()
      mix.threshold.value = -15
      mix.knee.value = 8
      mix.ratio.value = 4
      mix.attack.value = .003
      mix.release.value = .12
      mix.connect(ctx.destination)
      this.noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * .65), ctx.sampleRate)
      const samples = this.noise.getChannelData(0)
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
    }
    const ctx = this.ctx
    void ctx.resume().catch(() => {})
    if (!this.loading && (!this.clip || !this.take || !this.encore || themes.some((_, i) => !this.songs[i]))) {
      this.loading = true
      const load = async (url: URL) => {
        try {
          const response = await fetch(url, { signal: AbortSignal.timeout(6000) })
          if (!response.ok || response.headers.get('content-type')?.includes('text/html')) return
          return await ctx.decodeAudioData(await response.arrayBuffer())
        } catch { return undefined }
      }
      // Slow downloads of victory music must not hold up the opening or the chant.
      if (!this.clip) this.introReady = load(intro).then(buffer => { this.clip = buffer })
      if (!this.take) this.reactionsReady = load(reactions).then(buffer => { this.take = buffer })
      this.loaded = Promise.all([
        this.introReady, this.reactionsReady,
        !this.encore && load(victory).then(buffer => { this.encore = buffer }),
        ...themes.map(async (url, i) => { this.songs[i] ??= await load(url) }),
      ]).finally(() => { this.loading = false })
    }
  }

  mouth(time: number) {
    const buffer = this.clip
    if (!buffer) return .48 + .32 * Math.sin(28 * time) + .18 * Math.sin(18 * time)
    const offset = time
    const data = buffer.getChannelData(0)
    const start = Math.floor(offset * buffer.sampleRate)
    const end = Math.min(start + Math.round(.06 * buffer.sampleRate), data.length)
    if (end <= start) return 0
    let energy = 0
    for (let i = start; i < end; i += 4) energy += data[i] * data[i]
    return Math.max(0, Math.min(1, (Math.sqrt(4 * energy / (end - start)) - .044) * 6.5))
  }

  // Seek on late decode or resume. The scene clock owns both takes.
  opening(seconds: number, serverClock = false, onStart?: () => void) {
    this.stopCommentary()
    const ctx = this.ctx, id = this.generation, at = performance.now()
    if (!ctx || !this.enabled) { onStart?.(); return }
    void Promise.all([this.introReady, ctx.resume()]).then(() => {
      if (id !== this.generation) return
      // Local playback may wait for decoding. Rooms use server time.
      onStart?.()
      const t = serverClock ? seconds + (performance.now() - at) / 1000 : seconds
      for (const cut of cuts) {
        this.say(this.clip, cut.from, cut.to - cut.from, Math.max(0, t - cut.at), Math.max(0, cut.at - t))
      }
    }).catch(() => { if (id === this.generation) onStart?.() })
  }

  // Trigger after the camera has left the intro, even on an early skip.
  // Invalidate late decodes when leaving the round or muting voices.
  startFight() {
    this.stopCommentary()
    const id = this.generation
    if (!this.enabled) return
    void this.reactionsReady?.then(() => {
      if (this.generation === id) this.say(this.take, 0, calls.awat[1], 0, .09)
    })
  }

  async testVoices() {
    this.enable()
    const id = this.generation
    await this.loaded
    if (!this.ctx || this.ctx.state !== 'running') return 'Audio unavailable. Click again to enable sound.'
    if (!this.enabled || id !== this.generation) return 'Voices off'
    this.comment(this.take ? 'paano' : 'order')
    const missing = [!this.clip && 'intro', !this.take && 'reactions', !this.encore && 'victory'].filter(Boolean)
    return missing.length ? 'Unavailable here · ' + missing.join(', ') : 'Soundboard ready · 3/3'
  }

  stopCommentary() {
    this.generation++
    for (const source of this.speaking) source.stop()
    this.speaking.clear()
    this.ending = 0
  }

  reset() {
    this.stopCommentary()
    this.lastDrop = -Infinity
    this.music?.stop()
    this.music = undefined
  }

  private say(buffer: AudioBuffer | undefined, start: number, duration: number, offset = 0, delay = 0) {
    const ctx = this.ctx
    if (!this.voices || !ctx || !this.mix || !buffer || offset >= duration) return
    const source = ctx.createBufferSource()
    this.speaking.add(source)
    source.buffer = buffer
    const when = Math.max(ctx.currentTime + delay, this.ending)
    const gain = ctx.createGain()
    const fade = Math.min(.012, (duration - offset) / 3)
    gain.gain.setValueAtTime(0, when)
    gain.gain.linearRampToValueAtTime(.87, when + fade)
    gain.gain.setValueAtTime(.87, when + duration - offset - fade)
    gain.gain.linearRampToValueAtTime(0, when + duration - offset)
    this.ending = when + duration - offset
    source.connect(gain).connect(this.mix)
    source.onended = () => this.speaking.delete(source)
    source.start(when, start + offset, duration - offset)
  }

  comment(call: Call) {
    if (this.ctx && this.ending > this.ctx.currentTime + .3) return
    const clip = call in meme
    const [start, duration] = clip ? meme[call as keyof typeof meme] : calls[call as keyof typeof calls]
    if (call === 'bagsak' && !this.speaker) this.lastDrop = performance.now()
    this.say(clip ? this.clip : this.take, start, duration, 0, .095)
  }

  victory(index: number, won: boolean) {
    const ctx = this.ctx
    if (!ctx || !this.mix) return
    const clip = won && performance.now() - this.lastDrop > 5000 ? calls.bagsak : calls.finish
    this.say(this.take, clip[0], clip[1], 0, .13)
    if (index < 0) return
    const song = index === 0 && this.enabled && this.encore || this.songs[index]
    if (!song) return
    const source = this.music = ctx.createBufferSource()
    const gain = ctx.createGain()
    gain.gain.value = .84
    source.buffer = song
    source.connect(gain).connect(this.mix)
    source.start(Math.max(ctx.currentTime, this.ending) + .12)
  }

  stageCue(beat: 'cup' | 'chair') {
    const ctx = this.ctx
    if (!ctx || !this.mix) return
    const chair = beat === 'chair'
    const tones = chair ? [167, 214, 109] : [631, 912]
    for (const [i, hz] of tones.entries()) {
      const t = ctx.currentTime + i * (chair ? .084 : .023)
      const note = ctx.createOscillator()
      const gain = ctx.createGain()
      note.type = chair ? 'triangle' : 'sine'
      note.frequency.setValueAtTime(hz,t)
      note.frequency.exponentialRampToValueAtTime(chair ? hz * .38 : hz * .93,t + .23)
      gain.gain.setValueAtTime(.0001, t)
      gain.gain.exponentialRampToValueAtTime(chair ? .22 : .06, t + .006)
      gain.gain.exponentialRampToValueAtTime(.0001, t + .29)
      note.connect(gain).connect(this.mix)
      note.start(t)
      note.stop(t + .31)
    }
  }

  dispose() { this.reset(); void this.ctx?.close() }

  play({ type, force, weapon }: Effect, pan: number, distance: number) {
    const ctx = this.ctx, buffer = this.noise
    if (!ctx || !buffer || !this.mix || ctx.state !== 'running') return
    const bus = ctx.createStereoPanner()
    bus.pan.value = Math.max(-.82, Math.min(.82, pan))
    bus.connect(this.mix)
    const volume = Math.min(1, 6 / Math.max(distance, 1)) * (this.speaker ? .74 : 1)
    const now = ctx.currentTime
    const layer = (wave: OscillatorType | 'air', from: number, to: number, length: number, peak: number,
      delay = 0, attack = .003, resonance = .86) => {
      const start = now + delay
      const gain = ctx.createGain()
      gain.gain.setValueAtTime(.0001, start)
      gain.gain.exponentialRampToValueAtTime(Math.max(.0002, peak * volume), start + attack)
      gain.gain.exponentialRampToValueAtTime(.0001, start + length)
      gain.connect(bus)
      let frequency: AudioParam
      if (wave === 'air') {
        const noise = ctx.createBufferSource()
        noise.buffer = buffer
        const filter = ctx.createBiquadFilter()
        filter.type = 'bandpass'
        filter.Q.value = resonance
        frequency = filter.frequency
        noise.connect(filter).connect(gain)
        noise.start(start, Math.random() * .06)
        noise.stop(start + length)
      } else {
        const tone = ctx.createOscillator()
        tone.type = wave
        frequency = tone.frequency
        tone.connect(gain)
        tone.start(start)
        tone.stop(start + length)
      }
      frequency.setValueAtTime(from, start)
      frequency.exponentialRampToValueAtTime(to, start + length * .78)
    }

    if (weapon && (type === 'weapon' || type === 'finisher' || type === 'counter')) {
      if (weapon === 'tabo') {
        // Hollow plastic cup with a little pitch wobble.
        layer('triangle', 580, 328, .2, .14)
        layer('sine', 923, 675, .15, .065, .028)
      } else if (weapon === 'tsinelas') {
        layer('air', 6400, 820, .083, .46)
        layer('triangle', 376, 98, .097, .16, .031)
        layer('air', 5100, 780, .062, .24, .067)
      } else if (weapon === 'plank') {
        for (const f of [276, 585, 892]) layer('sine', f, f * .91, .145, .069, .012)
      } else {
        for (let i = 0; i < 6; i++) layer('air', 6900 - i * 610, 1540, .073, .16, .018 * i)
      }
    }
    switch (type) {
      case 'horn':
        for (const delay of [0, .19]) {
          layer('sawtooth', 505, 477, .16, .062, delay, .024)
          layer('triangle', 641, 626, .17, .088, delay, .023)
        }
        layer('air', 260, 1450, .55, .12, .09, .31)
        return
      case 'whiff':
        layer('air', 1750, 170, .31, .23, 0, .041)
        layer('triangle', 410, 94, .26, .077, .036, .037)
        for (const delay of [.17, .36]) {
          layer('air', 3300, 430, .133, .14, delay)
          layer('sine', 117, 61, .115, .068, delay)
        }
        return
      case 'splash':
        layer('air', 6100, 360, .48, .28, 0, .025)
        for (let i = 0; i < 6; i++) layer('sine', 370 + i * 119, 990 + i * 191, .082, .036, .038 * i)
        return
      case 'loaded':
      case 'pickup':
      case 'return':
        layer('air', 750, 5100, .23, .13, 0, .074, 5)
        layer('triangle', type === 'loaded' ? 108 : 395, type === 'loaded' ? 740 : 1520, .16, .072, .01, .045)
        return
      case 'sweep':
        if (weapon === 'walis') layer('air', 1600, 6800, .29, .32, 0, .11)
        if (weapon === 'plank') layer('triangle', 239, 52, .27, .094, .03, .08)
        layer('air', 350, 2350, .32, .28, 0, .107)
        layer('air', 1850, 170, .28, .22, .082, .045)
        layer('triangle', 138, 56, .23, .046, .045, .06)
        return
      case 'dodge':
        layer('air', 230, 3950, .18, .28, 0, .042)
        layer('sine', 170, 54, .14, .09)
        layer('air', 2100, 350, .16, .18, .19)
        return
      case 'swing':
      case 'throw':
        layer('air', 520, type === 'throw' ? 3850 : 2200, .21, .095 + .002 * force, 0, .047)
        layer('air', 940, 145, .24, .12, .04, .046)
        return
    }

    const big = type === 'heavy' || type === 'finisher' || type === 'bike' || type === 'break'
    const metal = type === 'guard' || type === 'parry' || type === 'bike'
    const weight = Math.min(1, force / 48)
    const pitch = .96 + .08 * Math.random()
    layer('air', metal ? 5300 : 3150, 245, big ? .24 : .13, .21 + weight * .16)
    layer('sine', (big ? 195 : 154) * pitch, big ? 38 : 55, big ? .34 : .16, .055 + .125 * weight, .008)
    layer('triangle', 273 * pitch, 83, .095, .06 + .07 * weight, .003)
    if (metal) {
      layer('sine', 1830, 1490, .23, .052)
      layer('sine', 2550, 2420, .18, .035, .009)
    }
    if (type === 'weapon' || type === 'crack' || big) {
      layer('air', 4100, 1200, .075, .25, .03)
      layer('air', 1350, 190, .23, .18, .055)
    }
    if (big) {
      layer('air', 780, 96, .48, .28, .01, .018)
      layer('sine', 90, 43, .26, .085, .083)
      for (const delay of [.097, .14, .208]) layer('air', 6000, 1930, .097, .081, delay)
    }
  }
}
