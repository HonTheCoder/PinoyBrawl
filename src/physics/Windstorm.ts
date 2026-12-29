import { MathUtils, Vector3 } from 'three'
import type { Vector3Like } from 'three'
import { GRAVITY, STEP_SECONDS } from './playgroundPhysics.ts'

export const WIND = {
  interval: [20, 20],
  warning: 3,
  duration: [5, 8],
  ramp: 0.85,
  horizontalAcceleration: 30,
  upwardAcceleration: 18,
  downwardAcceleration: 14,
  playerSpeed: 8.5,
  verticalSpeed: 3,
  liftHeight: 1.6,
  propSpeed: 7,
  anchorPerHand: 850,
  propGripPerHand: 260,
  heavyMass: 28,
} as const

type Range = readonly [number, number]
export type WindConfig = {
  interval: Range
  warning: number
  duration: Range
  ramp: number
  direction?: Vector3Like
  strength: number
  scheduled?: boolean
}
export const DEFAULT_WIND: WindConfig = { ...WIND, strength: 1 }
export type WindPhase = 'calm' | 'warning' | 'gust'

export function windConfig(options: URLSearchParams): WindConfig {
  const config = { ...DEFAULT_WIND }
  const value = (key: string, min: number, max: number) => {
    const raw = options.get(key)
    const number = raw?.trim() ? Number(raw) : NaN
    return Number.isFinite(number) ? MathUtils.clamp(number, min, max) : undefined
  }
  const interval = value('windInterval', 3.1, 120)
  const duration = value('windDuration', 1, 15)
  if (interval !== undefined) config.interval = [interval, interval]
  if (duration !== undefined) config.duration = [duration, duration]
  config.strength = value('windStrength', 0, 1.35) ?? config.strength
  const axis = options.get('windDir')?.split(',').map(Number)
  if (axis?.length === 3 && axis.every(Number.isFinite)) {
    const direction = new Vector3(axis[0], axis[1], axis[2]).clampLength(0, 1)
    if (direction.lengthSq() > 0.0001) config.direction = direction.normalize()
  }
  return config
}

export class Windstorm {
  phase: WindPhase = 'calm'
  readonly direction = new Vector3()
  intensity = 0
  secondsLeft = 0
  private duration = 0
  private elapsed = 0
  private roundTicks = 0

  readonly config: WindConfig
  private readonly random: () => number

  constructor(config = DEFAULT_WIND, random = Math.random) {
    this.config = config
    this.random = random
    this.reset()
  }

  reset() {
    this.roundTicks = 0
    if (this.config.scheduled) this.schedule(0)
    else this.plan(0)
  }

  private plan(previousDuration: number) {
    const interval = MathUtils.lerp(...this.config.interval, this.random())
    this.secondsLeft = Math.max(0, interval - previousDuration - this.config.warning)
    this.phase = 'calm'
    this.intensity = 0
    this.elapsed = 0
    this.duration = MathUtils.lerp(...this.config.duration, this.random())
    if (this.config.direction) this.direction.copy(this.config.direction).normalize()
    else {
      const bearing = Math.floor(this.random() * 8) * Math.PI / 4
      const pitch = [0, 0, Math.PI / 5, -Math.PI / 5, Math.PI / 2, -Math.PI / 2][Math.floor(this.random() * 6)]
      this.direction.set(Math.cos(bearing) * Math.cos(pitch), Math.sin(pitch), Math.sin(bearing) * Math.cos(pitch))
    }
  }

  // The match clock owns both gusts. A late frame or pause cannot shift
  // either warning relative to weapon spawns and the finale.
  private schedule(seconds: number) {
    const start = seconds < 59 ? 55 : seconds < 139 ? 135 : Infinity
    const remaining = start - seconds
    this.direction.set(start === 55 ? 1 : -1, 0, 0.32).normalize()
    this.phase = remaining > 4 ? 'calm' : remaining > 0 ? 'warning' : 'gust'
    this.secondsLeft = remaining + (this.phase === 'gust' ? 4 : this.phase === 'calm' ? -4 : 0)
    this.intensity = this.phase === 'gust'
      ? MathUtils.smoothstep(-remaining, 0, this.config.ramp) * MathUtils.smoothstep(4 + remaining, 0, this.config.ramp) : 0
  }

  step(dt = STEP_SECONDS, matchTick?: number) {
    if (this.config.scheduled) {
      this.roundTicks = matchTick ?? this.roundTicks + dt / STEP_SECONDS
      this.schedule(this.roundTicks * STEP_SECONDS)
      return
    }
    this.secondsLeft -= dt
    if (this.phase === 'gust') this.elapsed += dt
    while (this.secondsLeft <= 0) {
      const excess = -this.secondsLeft
      if (this.phase === 'calm') {
        this.phase = 'warning'
        this.secondsLeft = this.config.warning
      } else if (this.phase === 'warning') {
        this.phase = 'gust'
        this.secondsLeft = this.duration
        this.elapsed = excess
      } else this.plan(this.duration)
      this.secondsLeft -= excess
    }
    const ramp = Math.min(this.config.ramp, this.duration / 2)
    this.intensity = this.phase === 'gust'
      ? MathUtils.smoothstep(this.elapsed, 0, ramp) * MathUtils.smoothstep(this.secondsLeft, 0, ramp)
      : 0
  }

  acceleration(out: Vector3, rise: number) {
    const dir = this.direction
    // Ease toward gravity balance above the initial height. There is no
    // sustained upward acceleration beyond the lift band.
    const y = dir.y > 0
      ? dir.y * WIND.upwardAcceleration * (1 - MathUtils.smoothstep(rise, WIND.liftHeight * 0.4, WIND.liftHeight))
      : dir.y * WIND.downwardAcceleration
    return out.set(dir.x * WIND.horizontalAcceleration, y, dir.z * WIND.horizontalAcceleration)
      .multiplyScalar(this.intensity * this.config.strength)
  }
}

// Return just the wind-induced delta. A collision or a throw can already
// have given the body higher speed and keeps its existing momentum.
export function windVelocityDelta(out: Vector3, acceleration: Vector3Like, velocity: Vector3Like,
  horizontalCap: number, verticalCap: number) {
  out.set(acceleration.x, 0, acceleration.z)
  const length = out.length()
  if (length > 0) {
    out.divideScalar(length)
    const projected = velocity.x * out.x + velocity.z * out.z
    out.multiplyScalar(MathUtils.clamp(horizontalCap - projected, 0, length * STEP_SECONDS))
  }
  const sign = Math.sign(acceleration.y)
  out.y = sign * MathUtils.clamp(verticalCap - velocity.y * sign, 0, Math.abs(acceleration.y) * STEP_SECONDS)
  return out
}

export function propWindAcceleration(out: Vector3, direction: Vector3, mass: number, strength: number) {
  const magnitude = Math.min(88 / Math.max(0.25, mass), 15)
  // Updraft reduces effective weight without sustaining loose props in the air.
  return out.copy(direction).multiplyScalar(magnitude * strength)
    .setY(direction.y * Math.min(-GRAVITY * 0.86, magnitude * strength))
}
