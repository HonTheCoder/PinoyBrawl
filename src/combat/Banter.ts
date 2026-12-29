import type { Effect, Fighter } from './Fighter.ts'

type Weapon = NonNullable<Effect['weapon']>
type Exchange = { line: string; reply: string }

// Each setup works even if the strike misses. The second line is earned
// by a confirmed hit. Indexes advance separately for each weapon.
const exchanges: Record<Weapon, Exchange[]> = {
  tsinelas: [
    { line: 'Isa… dalawa…', reply: 'Pauwi na nga, eh!' },
    { line: 'Kanina pa kita tinatawag!', reply: 'Akala ko si Kuya!' },
    { line: 'Akin na ’yang tsinelas!', reply: 'O, bakit binalik?!' },
  ],
  walis: [
    { line: 'Anong oras na?!', reply: 'Last game na, Ma!' },
    { line: 'Sino’ng magwawalis?', reply: 'Ako na! Ako na!' },
    { line: 'Sige, takbo pa!', reply: 'Pauwi na ’to!' },
  ],
  tabo: [
    { line: 'Maligo ka na!', reply: 'Nagpunas na ’ko!' },
    { line: 'Kanina pa puno ’yung balde!', reply: 'Ma, ang lamig!' },
    { line: 'Amoy araw ka na!', reply: 'Si ano ’yon, Ma!' },
  ],
  plank: [
    { line: 'Saan ka galing?!', reply: 'Diyan lang po sa… basta.' },
    { line: 'Sabi ko bumili ka ng suka!', reply: 'Ay, oo nga pala!' },
    { line: 'Nasaan ang sukli?!', reply: 'Akala ko akin na!' },
  ],
}

// Offsets in the edited, level-matched soundboard. No generated announcer.
export const calls = {
  awat: [0, 3.53], aray: [3.63, 1.49], po: [5.22, 1.23], pakak: [6.55, 2.31],
  bagsak: [8.96, 3.50], sige: [12.56, 2.56], sablay: [15.22, 1.54],
  galing: [16.86, 4.60], paano: [21.56, 1.19], masarap: [22.85, 7.50], finish: [30.45, 1.29],
} as const
// Preserve the speaker's pauses. The second bubble follows the recording.
export const meme = {
  order: [1.67, 3.33, 'Ang order ko ay bulalo!', 1.93, 'Bakit ako bibigyan ng cup noodles?'],
  bayad: [4.98, 1.69, 'Bakit ko babayaran ’yang cup noodles?'],
  buto: [7.34, 2.71, 'Pare, ang bulalo, mga buto-buto!', 1.90, 'May laman!'],
  sabaw: [11.72, 1.66, 'Sinusutsot ang bulalo, pare!'],
  noodles: [13.81, 3.55, 'Ang cup noodles, pare, NOODLES!', 2.12, 'Noodles, pare!'],
} as const
export type Call = keyof typeof calls | keyof typeof meme
const reklamo = ['order', 'bayad', 'buto', 'sabaw', 'noodles'] as const
const sagot = ['Aray ko!', 'Aray ko po!', 'Aray mo! Pakak!']
const reactions = ['aray', 'po', 'pakak'] as const

type Quote = { speaker: Fighter; text: string; start: number; until: number }
type Pending = { weapon: Weapon; attacker: Fighter; reply: string; until: number }

export class Banter {
  private readonly cursor = { tabo: 0, tsinelas: 0, walis: 0, plank: 0 }
  private pending?: Pending
  private nextBubble = 0
  private nextVoice = 0
  private lastCall?: Call
  private punchAt = 0
  private memeIndex = 0
  private playClip = true
  private lastJoke = -1
  private misses = 0
  private challenge = 0
  private bike?: Quote
  private exchange = 0
  private readonly replies: (Quote & { call?: Call })[] = []
  private readonly random: () => number
  private answer?: Quote
  quote?: Quote

  constructor(random = Math.random) { this.random = random }

  reset() {
    this.pending = this.quote = this.answer = this.bike = undefined
    this.challenge = this.misses = this.exchange = this.replies.length = 0
    this.nextBubble = this.nextVoice = 0
    this.punchAt = this.memeIndex = 0
    this.playClip = true
    this.lastCall = undefined
  }

  open(watched = false) {
    this.reset()
    this.playClip = !watched
    this.nextVoice = calls.awat[1] + .25
  }

  // Speaker ownership comes from the confirmed hit, including in rooms.
  // The reply waits for the end of the recorded take, laughter included.
  private exchangeHit(attacker: Fighter, victim: Fighter, time: number): Call | undefined {
    const turn = this.exchange++ % 8
    const t = time + .095
    const reserve = (duration: number) => {
      this.punchAt = this.nextVoice = this.nextBubble = t + duration + 1.2
    }
    if (turn === 0) {
      const start = t + calls.pakak[1] + .16
      this.quote = { speaker: attacker, text: 'Aray mo! Pakak!', start: t, until: start }
      this.replies.push({ speaker: victim, text: 'Paano mo nasabi?', start, until: start + 1.6, call: 'paano' })
      reserve(4.07)
      return 'pakak'
    }
    if (turn === 2) {
      this.quote = { speaker: victim, text: 'Ang galing!', start: t, until: t + .95 }
      this.replies.push({ speaker: attacker, text: 'Ang galing!', start: t + .95, until: t + 2.35 })
      reserve(calls.galing[1])
      return 'galing'
    }
    if (turn === 4 && time > 18) {
      this.quote = { speaker: attacker, text: 'Mas magaling pa ’yung kanina!', start: t, until: t + 1.57 }
      const start = t + 1.57
      const lines = [
        [0, 'Ano’ng meron siya na wala ako?'], [2.5, 'Mas guwapo?'],
        [4, 'Mas mayaman? Mas magaling?'], [6.2, 'Mas masarap sa ’kin ’yon?'],
      ] as const
      lines.forEach(([at,text], i) => this.replies.push({ speaker: victim, text, start: start + at,
        until: start + (lines[i + 1]?.[0] ?? calls.masarap[1]), call: i ? undefined : 'masarap' }))
      reserve(1.57 + calls.masarap[1])
      return undefined
    }
  }

  advance(time: number): Call | undefined {
    let call: Call | undefined
    while (this.replies.length && time >= this.replies[0].start) {
      const line = this.replies.shift()!
      if (time < line.until) {
        this.quote = line
        call = line.call
      }
    }
    if (this.pending && time > this.pending.until) this.pending = undefined
    if (this.answer && time >= this.answer.start) {
      this.quote = this.answer
      this.answer = undefined
    }
    if (this.quote && time >= this.quote.until) this.quote = undefined
    if (this.bike && time >= this.bike.start) {
      if (time < this.bike.until) this.quote = this.bike
      this.bike = undefined
    }
    return call
  }

  react(e: Effect, time: number): Call | undefined {
    const { fighter, weapon, type } = e
    const action = type === 'sweep' || type === 'swing' || type === 'throw'
    const hit = type === 'weapon' || type === 'finisher' || type === 'counter'
    const block = type === 'guard' || type === 'parry'
    let voice: Call | undefined
    if (!weapon && (type === 'punch' || type === 'heavy' || type === 'finisher' || type === 'counter')
      && fighter && time >= this.punchAt && time >= this.nextBubble && time >= this.nextVoice) {
      if (e.attacker) {
        const call = this.exchangeHit(e.attacker, fighter, time)
        if (this.replies.length) return call
      }
      // Only a landed bare-hand blow starts an argument. Allow a quiet
      // beat for the weapons and alternate the clip with local asides.
      this.punchAt = time + (this.playClip ? 5.8 : 3.6)
      if (this.playClip) {
        const call = reklamo[this.memeIndex++ % reklamo.length]
        const [, span, text, split, second] = meme[call]
        const start = time + .095
        this.quote = { speaker: fighter, text, start, until: start + (split ?? span) }
        if (second) this.answer = { speaker: fighter, text: second, start: start + split, until: start + span + .24 }
        this.nextVoice = time + 5.2
        this.nextBubble = time + span + .52
        this.playClip = false
        return call
      }
      let index = Math.floor(this.random() * sagot.length)
      while (index === this.lastJoke || reactions[index] === this.lastCall) index = (index + 1) % sagot.length
      this.quote = { speaker: fighter, text: sagot[index], start: time, until: time + 1.75 }
      this.nextBubble = time + 2.4
      this.lastJoke = index
      this.playClip = true
      this.nextVoice = time + 3.6
      this.lastCall = reactions[index]
      return this.lastCall
    }
    if (action && weapon && fighter && time >= this.nextBubble) {
      const lines = exchanges[weapon]
      const pair = lines[this.cursor[weapon]++ % lines.length]
      this.quote = { speaker: fighter, text: pair.line, start: time, until: time + 1.36 }
      this.pending = { weapon, attacker: fighter, reply: pair.reply, until: time + (type === 'throw' ? 1.12 : .49) }
      this.nextBubble = time + 3.45
    }
    if ((hit || block) && fighter && weapon) {
      const lead = this.pending
      if (lead && lead.weapon === weapon && lead.attacker !== fighter && time <= lead.until && this.quote) {
        const start = this.quote.until
        this.answer = { speaker: fighter, text: block ? 'May takip na ’ko!' : lead.reply, start, until: start + 1.55 }
        this.pending = undefined
      }
      if (hit) voice = weapon === 'tsinelas' ? 'pakak' : weapon === 'walis' ? 'po' : 'aray'
    }
    if (type === 'loaded' && time >= this.nextVoice && this.challenge++ % 3 === 0) voice = 'sige'
    if (type === 'bike' && fighter) {
      const start = Math.max(time, this.replies.at(-1)?.until ?? this.answer?.until ?? this.quote?.until ?? time)
      const text = 'Nabangga ako ng full charge na e-bike!'
      this.bike = { speaker: fighter, text, start, until: start + 2.25 }
      this.nextBubble = Math.max(this.nextBubble, this.bike.until + .3)
      this.advance(time)
      voice = 'po'
    }
    if (type === 'whiff') {
      if (++this.misses % 3 === 2) voice = 'sablay'
      if (fighter && time >= this.nextBubble) {
        const text = voice === 'sablay' ? 'Hoy! Ano ’yan?!' : 'Madulas kasi.'
        this.quote = { speaker: fighter, text, start: time, until: time + 1.55 }
        this.nextBubble = time + 3.1
      }
    }
    if (type === 'fall' && time >= this.nextVoice && this.lastCall !== 'bagsak') voice = 'bagsak'
    if (!voice || time < this.nextVoice) return
    if (voice === this.lastCall) voice = voice === 'aray' ? 'po' : 'aray'
    this.nextVoice = time + 4.1
    this.lastCall = voice
    return voice
  }
}
