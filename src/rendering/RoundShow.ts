import { Box3, CanvasTexture, Group, MathUtils, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, Vector3 } from 'three'
import type { HumanoidRig } from '../animation/HumanoidRig.ts'
import type { PlaygroundView } from './PlaygroundView.ts'
import type { DuelEffects } from './DuelEffects.ts'
import { roster } from '../ui/Roster.ts'
import { SHOW_SECONDS, sourceTime } from '../combat/ShowTiming.ts'
import './show.css'

const beats = [
  [0, 'Ang order ko, eh bulalo!', 'Bulalo ’yung order ko, ah!'],
  [3.55, 'Bakit ako bibigyan ng cup noodles?', 'Bakit mo ’ko binigyan ng noodles?'],
  [7.25, 'Pare, ang bulalo, mga buto-buto!', '’Yung sa litrato, may buto!'],
  [9.24, 'May laman!', 'May laman!'],
  [11.62, 'Sinusutsot ang bulalo, pare!', 'Ganito ’yung pagkain niyan, o!'],
  [13.81, 'Ang cup noodles, pare, NOODLES!', 'Eh ito, hinihipan lang!'],
  [15.38, 'Sinusutsot din ’yon!', 'Hinihipan din ang bulalo!'],
  [15.97, 'No… NOODLES, pare!', 'Pare, mainit ’yon!'],
] as const

type Stats = { eliminations: number; grabs: number; survived: number }
export function record(fighter: Stats, tick: number) {
  const s = Math.floor((fighter.survived || tick) / 60)
  return [String(fighter.eliminations), String(fighter.grabs), Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')]
}

function stand(asset: Group, height: number) {
  const box = new Box3().setFromObject(asset)
  const prop = new Group()
  asset.position.sub(box.getCenter(new Vector3()).setY(box.min.y))
  prop.scale.setScalar(height / (box.max.y - box.min.y))
  prop.add(asset)
  prop.traverse(o => { if (o instanceof Mesh) o.castShadow = o.receiveShadow = true })
  return prop
}

// A printed sunburst on a separate plane behind the victory animation.
// The screen-space title and stats stay sharp at low render resolutions.
function backdrop() {
  const canvas = document.createElement('canvas')
  const size = canvas.width = canvas.height = 1536
  const g = canvas.getContext('2d')!
  g.translate(size / 2, size / 2)
  g.fillStyle = '#ffb416'
  g.fillRect(-768,-768,size,size)
  for (let i = 0; i < 24; i++) {
    g.rotate(Math.PI / 12)
    g.fillStyle = i % 2 ? '#ffcc26' : '#ffe366'
    g.beginPath()
    g.moveTo(0,0)
    g.lineTo(-62,1180)
    g.lineTo(95,1180)
    g.fill()
  }
  const halo = g.createRadialGradient(0,0,34,0,0,250)
  halo.addColorStop(0,'#fff9c1')
  halo.addColorStop(1,'#ffbc1600')
  g.fillStyle = halo
  g.fillRect(-300,-300,600,600)
  g.fillStyle = '#bc43133d'
  for (let y = -768; y < 768; y += 5) for (let x = -768; x < 768; x += 5) {
    const radius = Math.min(2.7, (Math.hypot(x,y) - 106) * .012)
    if (radius <= 0) continue
    g.beginPath()
    g.arc(x + (y % 2 ? 2.5 : 0), y, radius, 0, 2 * Math.PI)
    g.fill()
  }
  for (let i = 0; i < 54; ++i) {
    g.rotate(2.4)
    g.fillStyle = ['#fff8d8','#e74828','#117e91','#262042'][i % 4]
    g.fillRect(75 + i * 31 % 171, 14 + i % 15, 4 + i % 8, 3.4)
  }
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  return new Mesh(new PlaneGeometry(17,17), new MeshBasicMaterial({ map, fog: false, toneMapped: false }))
}

function shadowTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const g = canvas.getContext('2d')!
  const shade = g.createRadialGradient(64,64,2,64,64,64)
  shade.addColorStop(0,'#411925')
  shade.addColorStop(1,'#41192500')
  g.fillStyle = shade
  g.fillRect(0,0,128,128)
  return new CanvasTexture(canvas)
}

export class RoundShow {
  private readonly set = new Group()
  private readonly sun = backdrop()
  private readonly shadow = new Mesh(new PlaneGeometry(1.3,.19),
    new MeshBasicMaterial({ map: shadowTexture(), transparent: true, opacity:.42, fog:false }))
  private readonly cup: Group
  private readonly chair: Group
  private readonly guest: HumanoidRig
  private readonly view: PlaygroundView
  private readonly effects: DuelEffects
  private readonly title = document.createElement('section')
  private readonly caption = document.createElement('b')
  private readonly prompt = document.createElement('span')
  private readonly ink = document.createElement('i')
  private readonly reduced = matchMedia('(prefers-reduced-motion: reduce)')
  private start = 0
  private line = -1
  private elapsed = 0
  private voted = false
  private suspended = false
  private waiting = false
  opening = false
  ending = false

  constructor(container: HTMLElement, view: PlaygroundView, effects: DuelEffects, assets: Group[], guest: HumanoidRig) {
    this.guest = guest
    guest.root.visible = false
    view.scene.add(guest.root)
    this.view = view
    this.effects = effects
    this.title.className = 'cinematic'
    this.title.append(this.caption, this.prompt, this.ink)
    container.append(this.title)
    const [cup, table, chair] = assets
    this.cup = stand(cup, .31)
    this.chair = stand(chair, .93)
    const counter = stand(table, .77)
    counter.position.set(.05, 0, 1.13)
    this.set.add(counter, this.cup, this.chair)
    view.scene.add(this.set, this.sun, this.shadow)
    this.set.visible = this.sun.visible = this.shadow.visible = false
    this.title.hidden = true
  }

  begin(remaining = SHOW_SECONDS, votes = 0, players = 0) {
    const t = Math.max(0, SHOW_SECONDS - remaining)
    if (!this.opening) {
      this.start = performance.now() - t * 1000
      this.elapsed = t
      this.line = -1
      this.waiting = players === 0
      this.effects.sound.opening(t, players > 0, players ? undefined : () => {
        this.start = performance.now()
        this.waiting = false
      })
    }
    this.prompt.textContent = players ? ('Space   •   Skip   ' + votes + ' / ' + players) : 'Space   •   Skip'
    this.opening = true
    this.suspended = false
  }

  skip(vote?: () => void) {
    if (!this.opening || this.suspended) return
    if (vote) {
      if (!this.voted) vote()
      this.voted = true
    } else this.finishIntro(false)
  }

  pause(active: boolean) {
    if (!this.opening) return
    this.waiting = false
    this.suspended = !active
    if (!active) {
      this.title.hidden = true
      this.effects.sound.stopCommentary()
    } else {
      this.start = performance.now() - this.elapsed * 1000
      this.effects.sound.opening(this.elapsed)
    }
  }

  clear() {
    this.opening = this.ending = this.suspended = this.voted = this.waiting = false
    this.set.visible = this.sun.visible = this.shadow.visible = false
    this.title.hidden = true
    this.guest.root.visible = false
    this.view.titleLight.visible = false
    this.view.camera.clearViewOffset()
    this.view.camera.fov = 68
    this.view.camera.updateProjectionMatrix()
  }

  finishIntro(watched = true) {
    this.clear()
    this.effects.beginRound(watched)
  }

  intro(rigs: HumanoidRig[], now: number, dt: number, online = false) {
    if (!this.opening || this.suspended) return false
    const previous = this.elapsed
    // Keep the cup in frame during a cold decode instead of cutting the
    // first sentence. Continue with captions if the intro audio is unavailable.
    if (this.waiting && now - this.start > 5000) {
      this.effects.sound.stopCommentary()
      this.start = now
      this.waiting = false
    }
    const elapsed = this.elapsed = this.waiting ? 0 : Math.max(0, (now - this.start) / 1000)
    const t = sourceTime(elapsed)
    if (!online && elapsed >= SHOW_SECONDS) { this.finishIntro(); return false }
    if (previous < .56 && elapsed >= .56) this.effects.sound.stageCue('cup')
    if (previous < 3.89 && elapsed >= 3.89) this.effects.sound.stageCue('chair')
    const { camera, renderer, scene, titleLight } = this.view
    const { smoothstep: smooth } = MathUtils
    const beat = (at: number, hold = .16) => smooth(t, at - .17, at) * (1 - smooth(t, at + hold, at + hold + .32))
    const pulse = beat(1.98) + beat(3.33) + beat(4.14) + beat(7.64) + beat(8.52)
      + beat(9.28) + beat(13.99) + beat(14.91) + beat(16.55)
    const sip = beat(12.23,.56)
    const point = beat(4.24,.44) + beat(15,.12) + beat(16.5,.62)
    const push = smooth(t, 6.75, 7.27)
    const pull = smooth(elapsed, 11.7, SHOW_SECONDS)
    const reply = beat(15.46,.18)
    const shout = beat(16.45,.34)
    const turn = smooth(t, 2.7, 4.03) - .64 * smooth(t, 6, 7.4) + .38 * smooth(t, 13, 14) - .64 * smooth(t, 17.3, 18)
    this.set.visible = titleLight.visible = true
    this.title.hidden = false
    // Cast by role, independently from combat slots or client ownership.
    const a = rigs.find(r => r.root.name === roster[3].name) ?? this.guest
    const b = rigs.find(r => r !== a)!
    const extras = rigs.filter(r => r !== a && r !== b)
    for (const rig of rigs) rig.root.visible = false
    a.root.visible = b.root.visible = true
    a.root.position.set(-.7 + .18 * push - .36 * pull, .022 * pulse, -.08 + .16 * push - .14 * pull)
    a.root.rotation.y = .31 + .62 * turn + 1.14 * pull
    a.argue(dt, .29 * turn + .17 * Math.sin(t * 3.7), .09 * Math.sin(14*t) + .12 * pulse + .14 * sip,
      .06 + .16 * pulse + .08 * point, .23 + .52 * pulse + .41 * shout, point + .4 * shout, sip)
    b.root.position.set(.77 + .17 * pull, .056 * reply, -.07)
    b.root.rotation.y = -1 - .32 * pull
    b.argue(dt, -.31 + .13 * Math.sin(t * 3), .05 * Math.sin(t * 5) - .18 * pulse, .13 * reply - .09 * point,
      .21 + .54 * reply + .42 * shout, .1 + .68 * beat(7.38,1) + .61 * reply, 0)
    const mouth = this.effects.sound.mouth(t)
    const interjection = t >= 15.32 && t < 15.99
    a.speak(interjection ? 0 : mouth)
    b.speak(interjection ? mouth : 0)
    for (const [i, extra] of extras.slice(0,2).entries()) {
      extra.root.visible = true
      extra.root.position.set(i ? 1.6 : -1.54, 0, -1.02)
      extra.root.rotation.y = i ? -.54 : .54
      extra.argue(dt, .16, -.16 * shout, 0, .18 + .94 * shout, .55 * shout, 0)
    }

    // Start on the wrong order. A shove tips the chair on its rear
    // feet, then the cup hops twice and settles on the table.
    const fall = smooth(elapsed,3.44,3.96)
    this.chair.position.set(-1.12 - .41 * fall, .04 + .24 * fall, -.39)
    this.chair.rotation.set(0,.18,1.52 * fall - .19 * beat(7.48,.02))
    const bounce = (x: number, length: number) => Math.sin(Math.PI * MathUtils.clamp((t - x) / length, 0, 1))
    const hop = .15 * bounce(7.33,.37) + .048 * bounce(7.70,.21)
    this.cup.position.set(.38 * (1 - smooth(elapsed,0,.56)) + .055 * fall, .776 + hop, .97)
    this.cup.rotation.z = -.09 * beat(2.13,.09) + hop * 2.82
    this.cup.rotation.y = -.45 + .23 * fall

    const close = t >= 9.88 && t < 13.75
    const punch = this.reduced.matches ? 0 : pulse * .065
    const wide = Math.max(1, 1.48 / camera.aspect)
    camera.clearViewOffset()
    camera.fov = 40
    camera.updateProjectionMatrix()
    if (elapsed < .82) {
      camera.position.set(.48 - elapsed * .18,1.28, .97 + (1.13 - elapsed * .13) * wide)
      camera.lookAt(.07,.93,.97)
    } else if (t < 3.52 || close || t >= 15.99 && elapsed < 11.74) {
      camera.position.set(a.root.position.x + .52,1.38, (close ? 2.06 : 1.83 - punch) * wide)
      camera.lookAt(a.root.position.x + .02,1.31,0)
    } else if (t >= 15.32 && t < 15.99) {
      camera.position.set(-.06,1.46,1.47 * wide)
      camera.lookAt(.66,1.41,0)
    } else {
      const chair = t > 6.52 && t < 9.88
      const focus = chair ? -.3 : -.06
      camera.position.set(.22 * Math.sin(t*.62),1.56 + .5 * pull, (chair ? 3.87 : 2.91 - punch + 1.75 * pull) * wide)
      camera.lookAt(focus, (chair ? .99 : 1.22) - .28 * pull, 0)
    }
    const i = beats.findLastIndex(([at]) => t >= at)
    if (this.line !== i || this.caption.textContent !== beats[i][this.effects.sound.hasDialogue ? 1 : 2]) {
      this.line = i
      const line = beats[i]
      this.caption.textContent = line[this.effects.sound.hasDialogue ? 1 : 2]
      this.caption.classList.toggle('reply', i === 6)
      this.ink.textContent = i === 7 ? this.effects.sound.hasDialogue ? 'NOODLES!' : 'INIT!' : i === 2 ? 'KALABOG!' : ''
      if (!this.reduced.matches) {
        const node = this.ink
        node.animate([{ transform:'rotate(-14deg) scale(1.19)' }, { transform:'rotate(-6deg) scale(1)' }], { duration:215, easing:'ease-out' })
      }
    }
    renderer.render(scene, camera)
    return true
  }

  victory(rigs: HumanoidRig[], index: number, now: number, dt: number, local = 0) {
    const { camera, renderer, scene, titleLight } = this.view
    if (!this.ending) {
      this.clear()
      this.ending = true
      this.start = now
      this.effects.sound.victory(roster.findIndex(entry => entry.name === rigs[index]?.root.name), local === index)
    }
    const time = (now - this.start) / 1000
    const entrance = this.reduced.matches ? 0 : 1 - MathUtils.smoothstep(time,0,.5)
    const w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight
    const portrait = w <= h
    titleLight.visible = this.sun.visible = true
    this.sun.position.set(0,46,-1.5)
    this.shadow.visible = index >= 0
    this.shadow.position.set(0,44.94,-.27)
    this.sun.rotation.z = this.reduced.matches ? 0 : .012 * time
    const cast = index < 0 ? rigs : [rigs[index]]
    for (const rig of rigs) rig.root.visible = false
    for (const [i, rig] of cast.entries()) {
      rig.root.visible = true
      rig.root.position.set((i - (cast.length - 1) / 2) * 1.08,45,0)
      rig.root.rotation.y = -.28 + .085 * Math.sin(time * 1.5) - .43 * entrance
      rig.preview(dt)
    }
    camera.position.set(0,45.96, (portrait ? 5.97 : 3.22) + .51 * entrance + (cast.length - 1) * .95)
    camera.fov = 44
    camera.setViewOffset(w,h,portrait ? 0 : -.218*w,portrait ? .262*h : 0,w,h)
    camera.lookAt(0,45.96,0)
    renderer.render(scene,camera)
  }
}
