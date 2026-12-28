import {
  BoxGeometry, CircleGeometry, Color, DoubleSide, DynamicDrawUsage, Group, InstancedMesh,
  MathUtils, MeshBasicMaterial, Object3D, PlaneGeometry, Quaternion, Vector3,
} from 'three'
import type { BufferGeometry, PerspectiveCamera, Scene, Vector3Like } from 'three'
import type { Windstorm } from '../physics/Windstorm.ts'
import './windstorm.css'

const X = new Vector3(1, 0, 0)
const FIELD = { x: 15, y: 5.5, z: 15 }
const COMPASS = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE']
type Particle = { at: Vector3; seed: number; size: number; speed: number }
type Batch = { mesh: InstancedMesh; particles: Particle[]; kind: 'streak' | 'dust' | 'leaf' | 'paper' }

class WindSound {
  private context?: AudioContext
  private output?: GainNode
  private filter?: BiquadFilterNode

  enable() {
    if (!this.context && typeof AudioContext !== 'undefined') {
      const context = new AudioContext()
      const duration = 2 * context.sampleRate
      const buffer = context.createBuffer(1, duration, context.sampleRate)
      const data = buffer.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * 0.65
      const noise = context.createBufferSource()
      noise.buffer = buffer
      noise.loop = true
      const filter = context.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.value = 320
      const output = context.createGain()
      output.gain.value = 0
      noise.connect(filter).connect(output).connect(context.destination)
      noise.start()
      this.context = context
      this.output = output
      this.filter = filter
    }
    void this.context?.resume().catch(() => undefined)
  }

  level(value: number) {
    if (!(this.context && this.output && this.filter)) return
    const time = this.context.currentTime
    this.output.gain.setTargetAtTime(value * 0.095, time, 0.13)
    this.filter.frequency.setTargetAtTime(320 + value * 420, time, 0.18)
  }

  dispose() { void this.context?.close().catch(() => undefined) }
}

export class WindstormView {
  private readonly group = new Group()
  private readonly batches: Batch[]
  private readonly pose = new Object3D()
  private readonly pointing = new Quaternion()
  private readonly inverseCamera = new Quaternion()
  private readonly projected = new Vector3()
  private readonly node = document.createElement('aside')
  private readonly arrow: HTMLElement
  private readonly label: HTMLElement
  private readonly countdown: HTMLElement
  private readonly meter: HTMLElement
  private readonly tip: HTMLElement
  private readonly sound = new WindSound()
  private time = 0

  constructor(scene: Scene, container: HTMLElement) {
    this.batches = [
      this.batch('streak', 132, new BoxGeometry(1, 1, 1), 0xd3f9ff),
      this.batch('dust', 84, new CircleGeometry(1, 6), 0xd3c3a2),
      this.batch('leaf', 32, new PlaneGeometry(1, 0.53), 0xb2c474),
      this.batch('paper', 25, new PlaneGeometry(1, 0.72), 0xffeed5),
    ]
    scene.add(this.group)
    this.node.className = 'wind-warning'
    this.node.hidden = true
    this.node.innerHTML = `
      <div class="wind-direction">
        <i aria-hidden="true"></i><span></span>
      </div>
      <div class="wind-copy">
        <strong>Hangin ng Kaguluhan</strong>
        <div class="wind-status" role="status"></div>
        <div class="wind-tip"></div>
        <div class="wind-meter" aria-hidden="true"><i></i></div>
      </div>`
    this.arrow = this.node.querySelector('.wind-direction i')!
    this.label = this.node.querySelector('.wind-direction span')!
    this.countdown = this.node.querySelector('.wind-status')!
    this.meter = this.node.querySelector('.wind-meter i')!
    this.tip = this.node.querySelector('.wind-tip')!
    container.append(this.node)
    this.reset()
  }

  private batch(kind: Batch['kind'], count: number, geometry: BufferGeometry, color: number): Batch {
    const material = new MeshBasicMaterial({ color, transparent: true, depthWrite: false, side: DoubleSide })
    const mesh = new InstancedMesh(geometry, material, count)
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.frustumCulled = false
    const tint = new Color()
    const particles = Array.from({ length: count }, (_, index) => {
      const seed = Math.random()
      mesh.setColorAt(index, tint.setScalar(0.72 + seed * 0.28))
      return {
        at: new Vector3((Math.random() * 2 - 1) * FIELD.x, Math.random() * 2 * FIELD.y,
          (Math.random() * 2 - 1) * FIELD.z),
        seed, size: 0.5 + Math.random(), speed: 0.6 + Math.random() * 0.8,
      }
    })
    this.group.add(mesh)
    return { kind, mesh, particles }
  }

  capture(active: boolean) {
    if (active) this.sound.enable()
    else this.sound.level(0)
  }

  reset() {
    this.time = 0
    this.group.visible = false
    this.node.hidden = true
    this.sound.level(0)
  }

  render(storm: Windstorm, support: number, camera: PerspectiveCamera, focus: Vector3Like, dt: number) {
    const { phase, direction, intensity, secondsLeft } = storm
    const visible = phase !== 'calm'
    this.group.visible = visible
    this.node.hidden = !visible
    this.sound.level(intensity)
    if (!visible) return

    this.node.dataset.phase = phase
    this.node.dataset.wind = direction.toArray().map(axis => axis.toFixed(3)).join(',')
    const warning = phase === 'warning'
    const count = Math.ceil(secondsLeft)
    const message = warning ? 'Gust in ' + count + 's' : 'Gust active'
    if (this.countdown.textContent !== message) this.countdown.textContent = message
    const tip = warning ? 'Hold LMB or RMB on a solid anchor' : support > 0.35 ? 'Braced' : 'Find a solid anchor'
    if (this.tip.textContent !== tip) this.tip.textContent = tip
    const heading = Math.round(Math.atan2(direction.z, direction.x) * 4 / Math.PI)
    const compass = COMPASS[MathUtils.euclideanModulo(heading, 8)]
    this.label.textContent = Math.abs(direction.y) > 0.95 ? direction.y > 0 ? 'UP' : 'DOWN'
      : compass + (direction.y > 0.1 ? ' ↑' : direction.y < -0.1 ? ' ↓' : '')
    this.inverseCamera.copy(camera.quaternion).invert()
    this.projected.copy(direction).applyQuaternion(this.inverseCamera)
    const angle = Math.atan2(-this.projected.y, this.projected.x)
    this.arrow.style.transform = 'rotate(' + angle + 'rad)'
    this.meter.style.transform = 'scaleX(' + (warning ? 1 - secondsLeft / storm.config.warning : intensity) + ')'

    this.time += dt
    const display = warning ? 0.13 + 0.17 * (1 - secondsLeft / storm.config.warning) : 0.22 + intensity * 0.78
    this.pointing.setFromUnitVectors(X, direction)
    const bottom = Math.max(0.08, focus.y - 2)
    for (const { mesh, particles, kind } of this.batches) {
      const streak = kind === 'streak'
      const dust = kind === 'dust'
      const material = mesh.material as MeshBasicMaterial
      material.opacity = display * (streak ? 0.62 : dust ? 0.38 : 0.9)
      mesh.count = Math.ceil(particles.length * display)
      for (let i = 0; i < mesh.count; i++) {
        const p = particles[i]
        const flutter = this.time * (1.1 + p.seed) + p.seed * 47
        p.at.addScaledVector(direction, (1.4 + 15 * display) * p.speed * dt)
        if (!streak) {
          p.at.x += Math.sin(flutter) * dt * 0.85
          p.at.y += (Math.cos(flutter) * 0.82 - 0.12) * dt
          p.at.z += Math.cos(flutter * 1.1) * dt * 0.8
        }
        // Wrap in a box around gameplay so the pool covers the camera and
        // player without creating a particle trail stuck in screen space.
        p.at.x = focus.x - FIELD.x + MathUtils.euclideanModulo(p.at.x - focus.x + FIELD.x, FIELD.x * 2)
        p.at.y = bottom + MathUtils.euclideanModulo(p.at.y - bottom, FIELD.y * 2)
        p.at.z = focus.z - FIELD.z + MathUtils.euclideanModulo(p.at.z - focus.z + FIELD.z, FIELD.z * 2)
        this.pose.position.copy(p.at)
        if (streak) {
          this.pose.quaternion.copy(this.pointing)
          this.pose.scale.set((0.48 + 2.5 * display) * p.size, 0.017 * p.size, 0.017 * p.size)
        } else {
          if (dust) this.pose.quaternion.copy(camera.quaternion)
          else this.pose.rotation.set(flutter * 2.1, flutter * -1.6, p.seed * 18 + flutter)
          this.pose.scale.setScalar(p.size * (dust ? 0.055 : kind === 'paper' ? 0.23 : 0.16))
        }
        this.pose.updateMatrix()
        mesh.setMatrixAt(i, this.pose.matrix)
      }
      mesh.instanceMatrix.needsUpdate = true
    }
  }

  dispose() {
    this.group.removeFromParent()
    this.node.remove()
    for (const { mesh } of this.batches) {
      mesh.geometry.dispose()
      const material = mesh.material as MeshBasicMaterial
      material.dispose()
      mesh.dispose()
    }
    this.sound.dispose()
  }
}
