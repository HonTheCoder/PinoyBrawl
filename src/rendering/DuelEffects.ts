import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CylinderGeometry, CanvasTexture, Color, DoubleSide, DynamicDrawUsage, Group, InstancedMesh,
  MathUtils, Mesh, MeshBasicMaterial, Object3D, OctahedronGeometry, PlaneGeometry, RingGeometry, Vector3,
} from 'three'
import type { Camera, Scene } from 'three'
import type { Duel } from '../combat/Duel.ts'
import type { Effect, Fighter } from '../combat/Fighter.ts'
import type { Drop } from '../combat/WeaponDrops.ts'
import type { HumanoidRig } from '../animation/HumanoidRig.ts'
import { DuelSound } from './DuelSound.ts'
import { Banter } from '../combat/Banter.ts'
import { Komiks } from './Komiks.ts'
import { STUMBLE_TICKS } from '../combat/Fighter.ts'

const ivory = 0xfff1be, amber = 0xffb12a, blue = 0x67e6ff
const axis = new Vector3(0, 1, 0)
const flat = (color: number, opacity = 1) => new MeshBasicMaterial({
  color, transparent: true, opacity, depthWrite: false, side: DoubleSide, toneMapped: false,
})

// Draw the impact as two plates. The cream centre disappears first,
// leaving the long, split ink strokes and a broken outer shock ring.
function burstTexture(core: boolean) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 512
  const c = canvas.getContext('2d')!
  c.translate(256, 256)
  c.lineJoin = 'round'
  if (core) {
    const haze = c.createRadialGradient(0, 0, 2, 0, 0, 190)
    haze.addColorStop(0, '#ffffffff')
    haze.addColorStop(.45, '#ffffffe8')
    haze.addColorStop(1, '#ffffff00')
    c.fillStyle = haze
    c.fillRect(-256, -256, 512, 512)
    c.fillStyle = 'white'
    for (let i = 0; i < 8; i++) {
      c.rotate(Math.PI / 4)
      c.beginPath()
      c.moveTo(5, -53)
      c.lineTo(i % 2 ? 169 : 243, -9)
      c.lineTo(86, 17)
      c.lineTo(115, 34)
      c.lineTo(5, 50)
      c.fill()
    }
  } else {
    for (let i = 0; i < 8; i++) {
      c.rotate(Math.PI / 4)
      c.fillStyle = 'white'
      c.beginPath()
      c.moveTo(50, -8)
      c.lineTo(119, -26)
      c.lineTo(106, -12)
      c.lineTo(i % 2 ? 186 : 249, -4)
      c.lineTo(111, 13)
      c.lineTo(132, 19)
      c.lineTo(42, 17)
      c.fill()
      c.beginPath()
      c.moveTo(132, 28)
      c.lineTo(i % 2 ? 227 : 191, 62)
      c.lineTo(124, 39)
      c.fill()
      c.lineWidth = i % 2 ? 5 : 9
      c.strokeStyle = 'white'
      c.beginPath()
      c.arc(0, 0, 118, .31, .65)
      c.stroke()
      for (let j = 0; j < 5; j++) {
        c.beginPath()
        c.arc(130 + j*11, 68 + j*6, 4.6-j*.86, 0, Math.PI*2)
        c.fill()
      }
    }
  }
  return new CanvasTexture(canvas)
}

function slashTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const c = canvas.getContext('2d')!
  const g = c.createLinearGradient(0, 0, 0, 128)
  for (const [y, alpha] of [[0,0],[.13,.14],[.18,.95],[.205,.06],[.245,.72],[.4,1],[.58,.54],
    [.7,.06],[.78,.66],[.81,.12],[.9,.34],[1,0]]) g.addColorStop(y,'rgba(255,255,255,'+alpha+')')
  c.fillStyle = g
  c.fillRect(0, 0, 128, 128)
  return new CanvasTexture(canvas)
}

// The eight rays repeat the fighter's jersey emblem. One textured quad
// draws the fine arcs, gaps and gradient without coplanar rings fighting.
function seal() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const c = canvas.getContext('2d')!
  c.translate(128, 128)
  const halo = c.createRadialGradient(0, 0, 0, 0, 0, 120)
  halo.addColorStop(0, '#2b170be0')
  halo.addColorStop(.43, '#39220b88')
  halo.addColorStop(.8, '#ffc72738')
  halo.addColorStop(1, '#ffe26a00')
  c.fillStyle = halo
  c.fillRect(-128, -128, 256, 256)
  for (let i = 0; i < 8; i++) {
    c.rotate(Math.PI / 4)
    for (const r of [83, 93]) {
      c.beginPath()
      c.arc(0, 0, r, .082, Math.PI / 4 - .082)
      c.strokeStyle = r === 83 ? '#fff5c4' : '#ffc343'
      c.lineWidth = r === 83 ? 4 : 2
      c.stroke()
    }
    c.fillStyle = '#ffcd4e'
    c.beginPath()
    c.moveTo(64, 0)
    c.lineTo(88, -7)
    c.lineTo(i % 2 ? 124 : 109, 0)
    c.lineTo(88, 7)
    c.fill()
  }
  const texture = new CanvasTexture(canvas)
  texture.anisotropy = 4
  return texture
}

function shaft() {
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 128
  const c = canvas.getContext('2d')!
  const light = c.createLinearGradient(0, 128, 0, 0)
  light.addColorStop(0, '#ffaa25e0')
  light.addColorStop(.2, '#ffc44c65')
  light.addColorStop(.64, '#ffdd9226')
  light.addColorStop(1, '#fff2b400')
  c.fillStyle = light
  c.fillRect(0, 0, 128, 128)
  for (let i = 0; i < 9; i++) c.fillRect((i * 37) % 128, 0, 1.5, 128)
  return new CanvasTexture(canvas)
}

function makeDrop(item: Drop, texture: CanvasTexture, glow: CanvasTexture) {
  const root = new Group()
  const ring = new Mesh(new PlaneGeometry(1.42, 1.42), flat(0xffffff))
  ring.material.map = texture
  ring.rotation.x = -Math.PI / 2
  const light = new Mesh(new CylinderGeometry(.21, .36, 1.6, 28, 1, true), flat(0xffffff))
  light.material.map = glow
  light.material.blending = AdditiveBlending
  const weapon = item.visual.clone(true)
  weapon.traverse(node => { node.castShadow = false })
  root.add(ring, weapon, light)
  root.visible = false
  return { root, ring, weapon, item, light }
}

// A tapered strip sampled from the rendered wrist or load, so swing trails
// stay attached through a frame-rate change. A tool also supplies its
// handle so the fan follows the shaft even when the view is edge-on.
export class Ribbon {
  private readonly positions = new BufferAttribute(new Float32Array(12 * 6), 3).setUsage(DynamicDrawUsage)
  private readonly path: { p: Vector3; time: number; grip?: Vector3 }[] = []
  private readonly strip: Mesh<BufferGeometry, MeshBasicMaterial>
  constructor(scene: Scene, color: number) {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', this.positions)
    const uv = new Float32Array(12 * 4)
    for (let i = 0; i < 12; i++) uv.set([i/11, 0, i/11, 1], i * 4)
    geometry.setAttribute('uv', new BufferAttribute(uv, 2))
    const indices = []
    for (let i = 0; i < 22; i += 2) indices.push(i, i+1, i+2, i+1, i+3, i+2)
    geometry.setIndex(indices)
    this.strip = new Mesh(geometry, flat(color, .64))
    this.strip.material.map = slashTexture()
    this.strip.frustumCulled = this.strip.visible = false
    scene.add(this.strip)
  }

  clear() { this.path.length = 0; this.strip.visible = false }

  sample(time: number, point: Vector3 | null, camera: Camera, heavy = false, grip?: Vector3) {
    const path = this.path
    if (point && path.length && (path[0].p.distanceTo(point) > 1.3 || !!grip !== !!path[0].grip)) this.clear()
    if (point && (!path.length || path[0].p.distanceToSquared(point) > .0001)) {
      path.unshift({ p: point.clone(), time, grip: grip?.clone() })
    }
    const duration = path[0]?.grip ? .172 : .105
    while (path.length && (path.length > 12 || time - path[path.length-1].time > duration)) path.pop()
    this.strip.visible = path.length >= 2
    if (!this.strip.visible) return
    const tangent = new Vector3(), normal = new Vector3()
    for (let i = 0; i < path.length; i++) {
      const { p, time: birth, grip: handle } = path[i]
      const life = 1 - (time - birth) / duration
      if (handle) {
        tangent.lerpVectors(p, handle, .88 * life)
        normal.lerpVectors(p, handle, -.16 * life)
        this.positions.setXYZ(i*2, tangent.x, tangent.y, tangent.z)
        this.positions.setXYZ(i*2+1, normal.x, normal.y, normal.z)
        continue
      }
      tangent.subVectors(path[Math.max(0, i-1)].p, path[Math.min(i+1, path.length-1)].p)
      normal.subVectors(camera.position, p).cross(tangent).setLength((heavy ? .27 : .13) * (1 - (time - birth) / .105))
      this.positions.setXYZ(i*2, p.x-normal.x, p.y-normal.y, p.z-normal.z)
      this.positions.setXYZ(i*2+1, p.x+normal.x, p.y+normal.y, p.z+normal.z)
    }
    this.positions.needsUpdate = true
    this.strip.geometry.setDrawRange(0, 6 * (path.length - 1))
    this.strip.material.opacity = .96 * (1 - (time - path[0].time) / duration)
  }
}

function wetSurface() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 384
  const c = canvas.getContext('2d')!
  c.translate(192, 192)
  c.beginPath()
  for (let i = 0; i <= 200; i++) {
    const a = i * Math.PI / 100
    const r = 167 + 9 * Math.sin(7 * a) + 6 * Math.cos(4 * a) + 5 * Math.sin(13 * a)
    c.lineTo(Math.cos(a) * r, Math.sin(a) * r)
  }
  c.closePath()
  const reflection = c.createLinearGradient(-100, -135, 90, 110)
  reflection.addColorStop(0, '#116390ae')
  reflection.addColorStop(.52, '#189cbd90')
  reflection.addColorStop(1, '#86f4fff0')
  c.fillStyle = reflection
  c.fill()
  c.lineWidth = 3
  c.strokeStyle = '#d0f9ffe6'
  c.stroke()
  for (let i = 0; i < 8; i++) {
    c.beginPath()
    c.lineWidth = i % 2 ? 4 : 2
    c.strokeStyle = '#efffffda'
    c.arc(0, 0, 72 + i * 10, i * 2.7, i * 2.7 + .5 + .14 * (i % 3))
    c.stroke()
  }
  return new CanvasTexture(canvas)
}

function chargeRings() {
  const arc = new Mesh(new RingGeometry(.89, 1, 48, 1, 0, Math.PI * 1.6), flat(0xffd437))
  const echo = new Mesh(new RingGeometry(.95, 1, 48, 1, 0, Math.PI * 1.3), flat(ivory))
  const halo = new Mesh(new PlaneGeometry(1.44, 1.44), flat(0xff9f24))
  halo.material.map = burstTexture(true)
  halo.material.blending = AdditiveBlending
  const root = new Group()
  root.add(arc, echo, halo)
  root.visible = false
  return { root, arc, echo, halo }
}

export class DuelEffects {
  readonly komiks = new Komiks()
  private readonly banter = new Banter()
  private readonly drops: ReturnType<typeof makeDrop>[]
  private readonly motes = new InstancedMesh(new OctahedronGeometry(1), flat(0xffffff), 256)
  private readonly bursts: (Effect & { born: number })[] = []
  private readonly flashes = Array.from({ length: 5 }, () => new Mesh(new RingGeometry(.83, 1, 36), flat(ivory)))
  private readonly stars: Mesh<PlaneGeometry, MeshBasicMaterial>[][] = []
  private readonly finale = new Mesh(new RingGeometry(.984, 1, 128), flat(0xff5225, .78))
  private readonly charges = Array.from({ length: 4 }, chargeRings)
  private readonly puddles: Mesh<PlaneGeometry, MeshBasicMaterial>[]
  private readonly warning = new Group()
  readonly sound = new DuelSound()
  private readonly right = new Vector3()
  private readonly dummy = new Object3D()
  private readonly color = new Color()
  private readonly position = new Vector3()
  private readonly velocity = new Vector3()
  private readonly held = new Vector3()

  constructor(scene: Scene, duel: Duel) {
    const texture = seal(), glow = shaft()
    this.drops = duel.drops.items.map(item => makeDrop(item, texture, glow))
    this.motes.frustumCulled = false
    this.motes.instanceMatrix.setUsage(DynamicDrawUsage)
    this.motes.count = 0
    this.finale.rotation.x = -Math.PI / 2
    this.finale.position.y = .035
    this.finale.visible = false
    for (const mesh of this.flashes) mesh.visible = false
    const core = burstTexture(true), ink = burstTexture(false)
    const plate = new PlaneGeometry(1, 1)
    for (let i = 0; i < this.flashes.length; i++) {
      const layers = [ink, ink, core].map((texture, j) => {
        const mesh = new Mesh(plate, flat(0xffffff))
        mesh.material.map = texture
        mesh.renderOrder = j + 2
        mesh.visible = false
        mesh.material.forceSinglePass = true
        scene.add(mesh)
        return mesh
      })
      this.stars.push(layers)
    }
    const water = wetSurface()
    this.puddles = duel.spills.items.map(() => {
      const puddle = new Mesh(plate, flat(0xffffff))
      puddle.material.map = water
      puddle.rotation.x = -Math.PI / 2
      puddle.visible = false
      return puddle
    })
    for (let i = 0; i < 3; i++) for (const sign of [-1, 1]) {
      const stripe = new Mesh(plate, flat(0xffb621))
      stripe.position.set(i * .41, .04, sign * .195)
      stripe.rotation.order = 'YXZ'
      stripe.rotation.set(-Math.PI / 2, sign * 1.02, 0)
      stripe.scale.set(.52, .115, 1)
      this.warning.add(stripe)
    }
    this.warning.visible = false
    scene.add(...this.drops.map(d => d.root), this.motes, ...this.flashes, this.finale,
      ...this.charges.map(c => c.root), ...this.puddles, this.warning)
  }

  enableSound() { this.sound.enable() }
  beginRound(watched = true) {
    this.banter.open(watched)
    this.sound.startFight()
  }
  set voices(enabled: boolean) { this.sound.voices = enabled }

  private spark(p: Vector3, dir: Vector3, width: number, length: number, color: number) {
    const i = this.motes.count
    if (i >= this.motes.instanceMatrix.count) return
    const d = this.dummy
    d.position.copy(p)
    d.quaternion.setFromUnitVectors(axis, dir.normalize())
    d.scale.set(width, length, width)
    d.updateMatrix()
    this.motes.setMatrixAt(i, d.matrix)
    this.motes.setColorAt(i, this.color.setHex(color))
    this.motes.count++
  }

  reset() {
    this.komiks.reset()
    this.banter.reset()
    this.sound.reset()
    this.bursts.length = this.motes.count = 0
    for (const d of this.drops) d.root.visible = false
    for (const mesh of this.flashes) mesh.visible = false
    for (const layers of this.stars) for (const layer of layers) layer.visible = false
    this.finale.visible = false
    for (const { root } of this.charges) root.visible = false
    this.warning.visible = false
    for (const p of this.puddles) p.visible = false
  }

  dispose() { this.sound.dispose() }

  private fighterEffects(duel: Duel, camera: Camera, rig: HumanoidRig, index: number, heldCharge: number,
    f = index ? duel.cpu : duel.you, prop = index ? duel.cpuCarry.state.prop : duel.weapon) {
    const time = duel.seconds
    const { root, arc, echo, halo } = this.charges[index]
    const punch = f.attack?.winding ? f.attack : null
    const charge = punch ? punch.charge : prop ? heldCharge : 0
    root.visible = charge > 0
    const feet = f.actor.position
    if (f.dodge || f.actor.landing > .3) {
      const dash = f.dodge > 0
      const energy = dash ? Math.min(1, f.dodge / 6) : f.actor.landing
      for (let i = 0; i < 14; i++) {
        const life = (i * .613 + time * 4.2) % 1
        const a = i * 2.4
        const v = this.velocity.set(Math.sin(a), .15, Math.cos(a))
        const p = this.position.copy(feet).addScaledVector(v, .23 + life * (dash ? .12 : .49))
        if (dash) {
          p.addScaledVector(f.dodgeDirection, -life * 1.24)
          v.copy(f.dodgeDirection)
        }
        p.y += .07 + (dash ? i % 4 * .14 : .12) * Math.sin(Math.PI * life)
        const fade = (1 - life) * energy
        this.spark(p, v, .028 * fade, (dash ? .53 : .17) * fade, i % 3 ? ivory : index ? 0xff754a : 0x49edcb)
      }
    }
    if (f.actor.wet && f.actor.speed > .6 || f.stumble) {
      for (let i = 0; i < 12; i++) {
        const life = (i * .31 + time * 3.8) % 1
        const v = this.velocity.set(.5 * Math.cos(i * 3.1), 0, .5 * Math.sin(i * 3.1))
          .addScaledVector(f.actor.resolvedVelocity, -.4).setY(.35).normalize()
        const p = this.position.copy(feet).addScaledVector(v, .18 + life * .46)
        p.y += .17 * Math.sin(life * Math.PI)
        this.spark(p, v, .036 * (1 - life), .095 * (1 - life), f.actor.wet ? blue : 0xf0c290)
      }
    }
    if (f.stumble || f.flinch && f.hitAge < 46 && f.actor.hybrid?.mode === 'Knockdown') {
      const t = f.stumble ? 1 - f.stumble / STUMBLE_TICKS : f.hitAge / 46
      const center = rig.headCenter(this.held)
      const strength = Math.sin(t * Math.PI)
      for (let i = 0; i < 3; ++i) {
        const a = i * 2.094 + t * 8.4 * (f.stumble ? f.stumbleSide : Math.sign(f.flinch))
        const p = this.position.set(Math.cos(a) * .43, .46 + .063 * Math.sin(2 * a), Math.sin(a) * .43).add(center)
        this.spark(p, this.velocity.copy(axis), .047 * strength, .14 * strength, amber)
        this.spark(p, this.velocity.copy(this.right), .032 * strength, .116 * strength, ivory)
        for (let j = 1; j < 4; j++) {
          const trail = a - .08 * j * (f.stumble ? f.stumbleSide : Math.sign(f.flinch))
          p.set(Math.cos(trail) * .43, .46 + .063 * Math.sin(2 * trail), Math.sin(trail) * .43).add(center)
          this.spark(p, this.velocity.set(-Math.sin(trail), 0, Math.cos(trail)),
            .011 * strength, (.046 - j * .008) * strength, amber)
        }
      }
    }
    if (!root.visible) return
    const center = punch ? rig.glove(punch.hand, this.held) : this.held.copy(prop!.body.worldCom())
    root.position.copy(center)
    root.quaternion.copy(camera.quaternion)
    const pulse = charge >= 1 ? Math.sin(time * 21) : 0
    const radius = .235 + .11 * charge + .018 * pulse
    arc.rotation.z = -time * 8
    arc.scale.setScalar(radius)
    arc.material.color.setHex(index ? blue : amber)
    arc.material.opacity = Math.min(1, .28 + charge)
    echo.rotation.z = time * 5
    echo.scale.setScalar(radius * 1.2)
    echo.material.opacity = charge
    halo.rotation.z = -time * 1.35
    halo.scale.setScalar(.5 + .53 * charge + .06 * pulse)
    halo.material.opacity = charge * (.69 + .19 * pulse)
    halo.material.color.setHex(index ? blue : 0xff9221)
    const count = 8 + Math.floor(18 * charge)
    for (let i = 0; i < count; i++) {
      const life = (i * .61 + time * 2.1) % 1
      const angle = i * 2.4 - time * (4 + charge * 5)
      const v = this.velocity.set(Math.cos(angle), .85 * Math.sin(i * 5.7 + time * 2), Math.sin(angle)).normalize()
      const p = this.position.copy(center).addScaledVector(v, .2 + .53 * (1 - life))
      this.spark(p, v, .023 * Math.sin(life * Math.PI), .145 * Math.sin(life * Math.PI), i % 2 ? index ? blue : amber : ivory)
    }
  }

  render(duel: Duel, camera: Camera, charge: number, player: HumanoidRig, rival: HumanoidRig,
    online?: { speakers: Map<Fighter, HumanoidRig>; gear: { f: Fighter; rig: HumanoidRig; prop: Duel['weapon']; charge: number }[] }) {
    const time = duel.seconds
    this.motes.count = 0
    this.right.set(1, 0, 0).applyQuaternion(camera.quaternion)
    if (online) online.gear.forEach(({ f, rig, prop, charge }, i) => this.fighterEffects(duel, camera, rig, i, charge, f, prop))
    else {
      this.fighterEffects(duel, camera, player, 0, charge)
      this.fighterEffects(duel, camera, rival, 1, duel.cpuCarry.state.charge)
    }
    for (const [index, item] of duel.spills.items.entries()) {
      const p = this.puddles[index]
      p.visible = item.radius > 0
      if (!p.visible) continue
      p.position.copy(item.center).y += .016
      p.scale.setScalar(2.22 * item.radius)
      p.material.opacity = Math.min(.92, item.radius * 1.8)
      for (let i = 0; i < 6; i++) {
        const a = i * 2.4
        const shimmer = Math.max(0, Math.cos(time * 4 + a)) ** 5
        const v = this.velocity.set(Math.cos(a), 0, Math.sin(a))
        const point = this.position.copy(p.position).addScaledVector(v, item.radius * (.65 + .24 * Math.sin(i)))
        this.spark(point, v, .018 * shimmer, .122 * shimmer, 0xf3ffff)
      }
    }
    const bike = duel.arena.motion.bikePosition
    this.warning.visible = bike.x < 7.7 && duel.positions.some(p => Math.abs(p.z - bike.z) < 1.65 && p.x - bike.x > 1 && p.x - bike.x < 5.6)
    if (this.warning.visible) {
      this.warning.position.copy(bike).x += 1.32 + (time * 1.6 % .42)
      this.warning.scale.setScalar(.94 + .12 * Math.sin(17 * time))
    }
    for (const { item, root, ring, weapon, light } of this.drops) {
      root.visible = item.phase === 'warning' || item.phase === 'hover'
      if (!root.visible) continue
      const age = time - item.start / 60
      const phase = time * 3.4
      weapon.visible = item.phase === 'hover'
      ring.position.copy(item.origin).y += .022
      light.position.copy(item.origin).y += .81
      light.rotation.y = time * .68
      light.material.opacity = weapon.visible ? .36 + .32 * Math.exp(-3 * age) : .14
      ring.rotation.z = -.28 * time
      ring.scale.setScalar(weapon.visible ? 1 + .21 * Math.exp(-7 * age) : .86 + .1 * Math.sin(phase * 2))
      ring.material.opacity = weapon.visible ? .94 : .68 + .28 * Math.sin(phase * 2)
      if (!weapon.visible) continue
      weapon.position.copy(item.center)
      weapon.quaternion.copy(item.orientation)
      weapon.scale.setScalar(.08 + .92 * MathUtils.smootherstep(age, 0, .26) + .08 * Math.exp(-6 * age) * Math.sin(age * 29))
      for (let k = 0; k < 7; k++) {
        const life = (age * .64 + k / 7) % 1, angle = time + k * 2.4
        const r = .43 - life * .13
        const p = this.position.set(Math.sin(angle) * r, .07 + life * 1.2, Math.cos(angle) * r).add(item.origin)
        const size = .024 * Math.sin(Math.PI * life)
        this.spark(p, this.velocity.copy(axis), size, size * 2.6, k % 2 ? amber : ivory)
      }
      const glint = Math.pow(Math.max(0, Math.cos(age * 4.5)), 8)
      if (glint > .01) {
        const p = this.position.copy(item.center).addScalar(.14)
        this.spark(p, this.velocity.copy(axis), .018 * glint, .18 * glint, ivory)
        this.spark(p, this.velocity.set(1, 0, 1), .012 * glint, .12 * glint, ivory)
      }
    }
    camera.updateMatrixWorld()
    const reply = this.banter.advance(time)
    if (reply) this.sound.comment(reply)
    for (const event of duel.contact.events) {
      this.komiks.stamp(event, time, camera)
      const call = this.banter.react(event, time)
      if (call) this.sound.comment(call)
      const delta = this.position.subVectors(event.point, camera.position)
      this.sound.play(event, this.right.dot(delta) / 4, delta.length())
      if (!['swing', 'sweep', 'horn', 'loaded', 'whiff'].includes(event.type)) this.bursts.push({ ...event, born: time })
    }
    duel.contact.events.length = 0
    this.komiks.draw(duel, camera, player, rival, this.banter, online?.speakers)
    while (this.bursts.length && (this.bursts.length > 5 || time - this.bursts[0].born > .52)) this.bursts.shift()
    this.flashes.forEach((mesh, index) => {
      const event = this.bursts[index]
      mesh.visible = false
      const layers = this.stars[index]
      for (const layer of layers) layer.visible = false
      if (!event) return
      const age = time - event.born
      const dodge = event.type === 'dodge'
      const splash = event.type === 'splash' || event.weapon === 'tabo' && event.type === 'weapon'
      const impact = event.type === 'heavy' || event.type === 'finisher' || event.type === 'bike'
        || event.type === 'weapon' && event.force >= 48
      const ground = event.type === 'fall' || dodge || event.type === 'splash'
      const guard = event.type === 'guard' || event.type === 'parry'
      const hue = guard || splash ? blue : ground ? 0xe9bf8b : event.weapon === 'tsinelas' ? 0xff4383
        : event.weapon === 'walis' ? 0xffbe23 : event.type === 'weapon' || impact ? 0xff6d20 : amber
      const scale = event.type === 'return' ? .52 : dodge ? .78 : event.type === 'crack' ? .8 : .93 + event.force / 90
      if (!ground && event.type !== 'wall' && event.type !== 'throw' && age < .22) {
        const power = impact ? 1.61 : event.type === 'counter' || event.type === 'break' ? 1.48
          : event.type === 'weapon' || event.type === 'parry' ? 1.32 : event.type === 'pickup' ? .76 : 1
        const size = power * scale * (.62 + .86 * (1 - Math.exp(-29 * age)))
        for (let j = 0; j < layers.length; j++) {
          const layer = layers[j]
          const core = j === 2
          const life = age / (core ? .115 : .22)
          if (life >= 1) continue
          layer.visible = true
          layer.position.copy(event.point)
          layer.quaternion.copy(camera.quaternion)
          layer.rotateZ((event.born * 7) % 3 + life * .22 + (j === 0 ? .04 : 0))
          layer.material.color.setHex(core ? 0xfffee3 : j === 0 ? guard ? 0x174eaf : impact ? 0x991924 : 0xbe2614
            : guard ? blue : event.type === 'finisher' ? 0xff7a2d : 0xffbe19)
          layer.material.opacity = 1 - MathUtils.smoothstep(life, .36, 1)
          layer.scale.setScalar(size * (core ? .67 * (1-life*.6) : j ? 1 : 1.12))
        }
      }
      const duration = impact || splash ? .27 : .14
      if (age < duration) {
        mesh.visible = true
        mesh.position.copy(event.point)
        if (ground) { mesh.rotation.set(-Math.PI/2, 0, 0); mesh.position.y += .06 }
        else mesh.quaternion.copy(camera.quaternion)
        mesh.material.color.setHex(hue)
        mesh.material.opacity = .88 * (1 - age / duration)
        mesh.scale.setScalar((.12 + Math.sqrt(age) * (impact ? 1.86 : 1.07)) * scale)
      }
      for (let j = 0; j < (impact ? 54 : splash ? 36 : 19); j++) {
        const life = age / (.16 + (impact || splash ? .07 : .032) * (j % 6))
        if (life > 1) continue
        const angle = j * 2.4
        const v = this.velocity.set(Math.sin(angle), splash ? .7 + .2 * (j % 4) : ground ? .23 : Math.sin(j * 4.7) + .42, Math.cos(angle))
          .addScaledVector(event.direction, dodge ? -1.4 : event.type === 'pickup' ? 0 : .5).normalize()
        const p = this.position.copy(event.point).addScaledVector(v, scale * (.15 + Math.sqrt(life) * ((impact ? .75 : .44) + .095 * (j % 4))))
        p.y -= splash ? age * age * 6 : ground ? 0 : age * age * 3.1
        const streak = (impact && j % 3 === 1) || event.weapon === 'walis' && j % 2 === 0
        this.spark(p, v, (ground ? .052 : streak ? .023 : .041) * (1-life),
          (streak ? .51 : .11 + .055 * (j % 3)) * (1-life), j % 3 ? hue : ivory)
      }
    })
    this.motes.instanceMatrix.needsUpdate = true
    if (this.motes.instanceColor) this.motes.instanceColor.needsUpdate = true
    this.finale.visible = time >= 180
    this.finale.scale.setScalar(duel.safeRadius)
  }
}
