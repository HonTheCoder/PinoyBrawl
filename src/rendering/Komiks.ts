import { MathUtils, Vector3, type Camera } from 'three'
import type { Duel } from '../combat/Duel.ts'
import type { Effect, Fighter } from '../combat/Fighter.ts'
import type { Banter } from '../combat/Banter.ts'
import type { HumanoidRig } from '../animation/HumanoidRig.ts'

const ink = '#191432'
const cream = '#fff9df'
const impacts = { walis: 'SWAK!', plank: 'TOK!', tabo: 'KLANG!', tsinelas: 'PLAK!' }

function lettering(e: Effect) {
  if (e.type === 'parry') return 'TING!'
  if (e.type === 'bike') return 'BEEP!'
  if (e.type === 'whiff') return 'HUH?!'
  if (e.type === 'break') return 'KRAK!'
  if (e.weapon && (e.type === 'weapon' || e.type === 'finisher' || e.type === 'counter')) return impacts[e.weapon]
  if (e.type === 'heavy' || e.type === 'finisher') return 'BAGSAK!'
  if (e.type === 'counter') return 'PAK!'
  return ''
}

// Draw only when an exchange is on screen. All animation uses simulation
// time so pausing, low render rates and rematches keep the same timing.
export class Komiks {
  readonly canvas = document.createElement('canvas')
  private readonly c = this.canvas.getContext('2d')!
  private readonly screen = new Vector3()
  private readonly origin = new Vector3()
  private word = ''
  private born = 0
  private side = 1
  private cool = false
  private power = false

  constructor() {
    this.canvas.className = 'komiks'
    this.canvas.hidden = true
    this.canvas.setAttribute('aria-hidden', 'true')
  }

  reset() {
    this.canvas.hidden = true
    this.word = ''
  }

  stamp(e: Effect, time: number, camera: Camera) {
    const word = lettering(e)
    if (!word || this.word && time - this.born < .2 && !e.weapon) return
    this.origin.copy(e.point)
    if (e.type === 'whiff') this.origin.y += 1.12
    this.word = word
    this.born = time
    this.power = e.type === 'heavy' || e.type === 'finisher' || e.type === 'bike' || !!e.weapon && e.force >= 42
    this.cool = e.type === 'parry' || e.weapon === 'tabo' || e.type === 'whiff'
    const x = this.screen.copy(this.origin).project(camera).x
    this.side = Math.abs(x) < .59 ? x > 0 ? 1 : -1 : x > 0 ? -1 : 1
  }

  draw(duel: Duel, camera: Camera, player: HumanoidRig, rival: HumanoidRig, banter: Banter, speakers?: Map<Fighter, HumanoidRig>) {
    const t = duel.seconds
    const age = t - this.born
    if (age > .53) this.word = ''
    const { quote } = banter
    const canvas = this.canvas
    canvas.hidden = !this.word && !quote
    if (canvas.hidden) return
    const width = canvas.clientWidth, height = canvas.clientHeight
    if (!width || !height) return
    const ratio = Math.min(1.6, window.devicePixelRatio || 1)
    const w = Math.round(width * ratio), h = Math.round(height * ratio)
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    const c = this.c
    c.setTransform(ratio, 0, 0, ratio, 0, 0)
    c.clearRect(0, 0, width, height)
    c.lineJoin = 'round'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    const unit = MathUtils.clamp(Math.min(width / 1120, height / 630), .72, 1.7)
    if (this.word) {
      const p = this.screen.copy(this.origin).project(camera)
      if (Math.abs(p.z) < 1 && Math.abs(p.x) < 1.05 && Math.abs(p.y) < 1.05) {
        const x = MathUtils.clamp((1 + p.x) * width / 2 + this.side * (145 + age * 66) * unit, 99 * unit, width - 99 * unit)
        const y = MathUtils.clamp((1 - p.y) * height / 2 - unit * (10 + 87 * age), .22 * height, .79 * height)
        if (this.power && age < .27) {
          // Broken ink wedges flare from the point of contact. Leave the
          // centre transparent so the pose and actual hit stay readable.
          c.save()
          c.translate((1 + p.x) * width / 2, (1 - p.y) * height / 2)
          const u = age / .27
          c.globalAlpha = .92 * (1 - u) ** 1.45
          c.scale(unit, unit)
          for (let i = 0; i < 16; i++) {
            c.rotate(Math.PI / 8)
            const r = 30 + 98 * Math.sqrt(u) + i % 3 * 8
            const reach = (i % 2 ? 60 : 105) * (1 - u)
            c.fillStyle = i % 3 ? '#fff0ab' : '#ff7031'
            c.strokeStyle = ink
            c.lineWidth = 1.8
            c.beginPath()
            c.moveTo(r, 0)
            c.lineTo(r + reach, -5)
            c.lineTo(r + .68 * reach, 2)
            c.closePath()
            c.fill()
            c.stroke()
          }
          c.restore()
        }
        this.impact(x, y, unit, age)
      }
    }
    if (!quote || t < quote.start) return
    const speaker = speakers?.get(quote.speaker) ?? (quote.speaker === duel.cpu ? rival : player)
    const cpu = speaker !== player
    const p = speaker.headCenter(this.screen).project(camera)
    if (Math.abs(p.z) >= 1 || Math.abs(p.x) > 1.12 || Math.abs(p.y) > 1.1) return
    this.bubble(quote.text, cpu, unit, (1 + p.x) * width / 2, (1 - p.y) * height / 2,
      width, height, t - quote.start, quote.until - t)
  }

  private bubble(text: string, cpu: boolean, unit: number, x: number, y: number,
    width: number, height: number, age: number, left: number) {
    const c = this.c
    c.save()
    c.font = 'italic 900 19px "Segoe UI", sans-serif'
    const limit = Math.min(290, width / unit * .72)
    const lines = [text]
    if (c.measureText(text).width > limit) {
      const split = text.lastIndexOf(' ', Math.ceil(text.length * .61))
      if (split > 0) lines.splice(0, 1, text.slice(0, split), text.slice(split + 1))
    }
    const half = Math.min(Math.max(...lines.map(line => c.measureText(line).width)) / 2 + 23, width / unit * .46)
    const sign = cpu ? 1 : -1
    const accent = cpu ? '#ff7852' : '#51e7c9'
    const center = MathUtils.clamp(x + sign * half * .77 * unit, (half + 15) * unit, width - (half + 15) * unit)
    const top = MathUtils.clamp(y - 112 * unit, height * .17 + 19 * unit, height * .68)
    const tip = MathUtils.clamp((x - center) / unit, -half + 24, half - 24)
    const pop = .86 + .14 * MathUtils.smoothstep(age, 0, .08) + .09 * Math.sin(25 * age) * Math.exp(-9 * age)
    c.globalAlpha = MathUtils.smoothstep(left, 0, .14)
    c.translate(center, top)
    c.scale(unit * pop, unit * pop)
    c.rotate(sign * .032)
    // A single outlined shape including the tail, with a second ink
    // impression underneath like a slightly misregistered print.
    c.beginPath()
    const extra = (lines.length - 1) * 22
    c.moveTo(-half + 16, -23 - extra)
    c.quadraticCurveTo(0, -28 - extra, half - 14, -21 - extra)
    c.quadraticCurveTo(half + 6, -19, half - 2, 10)
    c.quadraticCurveTo(half - 6, 22, half - 21, 21)
    c.lineTo(tip + 11, 23)
    c.lineTo(tip - sign * 15, 39)
    c.lineTo(tip - 10, 23)
    c.lineTo(-half + 13, 21)
    c.quadraticCurveTo(-half - 4, 19, -half, -10)
    c.quadraticCurveTo(-half, -22 - extra, -half + 16, -23 - extra)
    c.closePath()
    c.strokeStyle = ink
    c.lineWidth = 3.5
    c.translate(2, 5)
    c.fillStyle = accent
    c.fill()
    c.stroke()
    c.translate(-2, -5)
    c.fillStyle = cream
    c.fill()
    c.stroke()
    c.fillStyle = ink
    lines.forEach((line, i) => c.fillText(line, 0, -2 - extra + i * 22, 2 * half - 32))
    c.restore()
  }

  private impact(x: number, y: number, unit: number, age: number) {
    const c = this.c
    c.save()
    c.translate(x, y)
    const bounce = 1 - Math.exp(-19 * age) * Math.cos(39 * age) * .55
    c.scale(unit * bounce, unit * (bounce + .23 * Math.exp(-12 * age)))
    c.rotate(-.16 + this.side * .11 * age)
    c.globalAlpha = 1 - MathUtils.smoothstep(age, .31, .53)
    const tint = this.cool ? '#41eaff' : '#ffb91a'
    // Broken radial speed lines and a fading halftone fan.
    for (let k = 0; k < 18; k++) {
      const a = k * Math.PI / 9
      const r = 34 + age * 74 + (k % 3) * 6
      c.save()
      c.scale(1.46, .82)
      c.rotate(a)
      c.fillStyle = k % 2 ? tint : cream
      c.strokeStyle = ink
      c.lineWidth = 1.5
      c.beginPath()
      c.moveTo(r - 10, -2.7)
      c.lineTo(r + 19 * (1 - age), 0)
      c.lineTo(r - 10, 2.7)
      c.closePath()
      c.fill()
      c.stroke()
      for (let j = 0; j < 3; j++) {
        c.beginPath()
        c.arc(r + j * 6, 6, 2.3 - j * .66, 0, Math.PI * 2)
        c.fill()
      }
      c.restore()
    }
    c.font = 'italic 900 42px "Arial Black", "Segoe UI", sans-serif'
    c.strokeStyle = ink
    c.lineWidth = 10
    c.strokeText(this.word, 2, 5, 164)
    c.strokeText(this.word, 0, 0, 164)
    const color = c.createLinearGradient(0, -17, 0, 14)
    color.addColorStop(0, cream)
    color.addColorStop(.54, tint)
    color.addColorStop(.55, this.cool ? '#1695ff' : '#ff6825')
    color.addColorStop(1, tint)
    c.fillStyle = color
    c.fillText(this.word, 0, 0, 164)
    c.restore()
  }
}
