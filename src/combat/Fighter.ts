import { MathUtils, Vector3 } from 'three'
import type { Vector3Like } from 'three'
import type { PlayerController } from '../characters/PlayerController.ts'
import type { GrabbableProp } from '../physics/playgroundPhysics.ts'
import type { FightInput, PlayerInput } from '../input/PlaygroundInput.ts'

export const MAX_HP = 180

export type Attack = {
  hand: number
  prop: GrabbableProp | null
  duration: number
  age: number
  yaw: number
  low: boolean
  counter: boolean
  chain: number
  stepIn: boolean
  winding: boolean
  charge: number
  spent: boolean
  last: Vector3
  point: Vector3
}

export type Feedback = 'punch' | 'weapon' | 'guard' | 'wall' | 'pickup' | 'throw' | 'fall' | 'swing'
  | 'dodge' | 'parry' | 'counter' | 'crack' | 'break' | 'heavy' | 'finisher' | 'splash'
  | 'whiff' | 'horn' | 'bike' | 'loaded' | 'return' | 'sweep'
export type Effect = {
  type: Feedback
  point: Vector3
  direction: Vector3
  force: number
  fighter?: Fighter
  attacker?: Fighter
  weapon?: GrabbableProp['weapon']
}

export const DODGE_TICKS = 18
export const DODGE_COOLDOWN = 54
const POWER_TICKS = 36
const DASH_SPEED = 10.5
export const DODGE_CLEARANCE = 2.35
export const STUMBLE_TICKS = 39

export class Fighter {
  readonly actor: PlayerController
  readonly push = new Vector3()
  readonly drive = new Vector3()
  readonly aim = new Vector3()
  attack: Attack | null = null
  balance = 100
  consciousness = MAX_HP
  grabs = 0
  eliminations = 0
  survived = 0
  private lastHitBy?: Fighter

  recordExit(tick: number) {
    if (!this.out || this.survived) return
    this.survived = tick
    if (this.out !== 'Disconnected' && this.lastHitBy && this.hitAge <= 240) this.lastHitBy.eliminations++
  }
  stun = 0
  protection = 0
  hitAge = 300
  flinch = 0
  critical = 0
  guard = false
  private braceWindow = 0
  private braceCooldown = 0
  counter = 0
  dodge = 0
  dodgeCooldown = 0
  readonly dodgeDirection = new Vector3()
  out = ''
  grip = 0
  strain = 0
  lift = 0
  releaseWindow = 0
  followThrough = 0
  stumble = 0
  stumbleYaw = 0
  stumbleSide = 1
  blocked = 0
  private prone = false
  private buffered = 0
  private bufferTime = 0
  private heldStrike = 0
  private dodgeStrike = 0
  private comboHand = 0
  private comboTime = 0
  combo = 0

  constructor(actor: PlayerController) {
    this.actor = actor
    actor.recoveryDuration = .6
  }

  reset() {
    this.actor.reset()
    this.push.setScalar(0)
    this.drive.setScalar(0)
    this.attack = null
    this.balance = 100
    this.consciousness = MAX_HP
    this.grabs = this.eliminations = this.survived = 0
    this.lastHitBy = undefined
    this.hitAge = 300
    this.flinch = 0
    this.stumble = 0
    this.actor.wet = false
    this.grip = this.blocked = this.strain = this.lift = this.releaseWindow = this.followThrough = 0
    this.stun = this.critical = this.protection = this.buffered = this.bufferTime = 0
    this.prone = this.guard = false
    this.dodge = this.dodgeCooldown = this.counter = this.braceWindow = this.braceCooldown = 0
    this.dodgeDirection.setScalar(0)
    this.cancelPunch()
    this.out = ''
  }

  get ready() {
    return !this.stumble && !this.stun && !this.dodge && !this.actor.hybrid?.mode && !this.actor.hang.ledgePhase && !this.out
  }

  get progress() { return this.attack ? this.attack.age / this.attack.duration : 0 }
  get winding() { return !!this.attack?.winding }
  get nextHand() { return this.comboHand === 1 ? 2 : 1 }

  cancelPunch() {
    if (this.winding) this.attack = null
    this.heldStrike = this.bufferTime = this.buffered = 0
    this.dodgeStrike = 0
    this.combo = this.comboTime = this.comboHand = 0
  }

  confirmPunch(attack: Attack) {
    this.combo = attack.chain
    this.comboHand = attack.hand
    this.comboTime = 39
  }
  get arc() {
    if (!this.attack) return 0
    const t = this.progress
    if (this.attack.prop?.weapon === 'walis' || this.attack.prop?.weapon === 'plank') {
      // Anticipate slowly, accelerate through contact and give the tip
      // enough time to coast before bringing the wrist back to guard.
      return -MathUtils.smootherstep(t, 0, .24) + 2 * MathUtils.smootherstep(t, .24, .61)
        - MathUtils.smootherstep(t, .68, 1)
    }
    return (this.attack.hand === 1 ? 1 : -1) * (MathUtils.smootherstep(t, 0, .24)
      - 2 * MathUtils.smootherstep(t, .24, .56) + MathUtils.smootherstep(t, .58, 1))
  }

  step(input: FightInput, aim: Vector3Like) {
    const actor = this.actor
    this.aim.copy(aim)
    this.drive.copy(this.push)
    this.push.multiplyScalar(.89)
    this.hitAge++
    if (this.stun) this.stun--
    if (this.stumble) this.stumble = actor.hybrid?.mode || actor.hang.ledgePhase ? 0 : this.stumble - 1
    if (this.dodgeCooldown) this.dodgeCooldown--
    if (this.dodge) this.dodge = actor.hybrid?.mode ? 0 : this.dodge - 1
    if (this.braceCooldown) this.braceCooldown--
    if (this.braceWindow) this.braceWindow--
    if (this.counter) this.counter--
    if (this.releaseWindow) this.releaseWindow--
    if (this.followThrough) this.followThrough--
    if (this.protection) this.protection--
    if (this.critical && --this.critical === 0) {
      this.consciousness = MAX_HP / 2
      this.balance = 55
    }
    actor.recoveryLock = this.critical || Math.max(0, actor.recoveryLock - (input.recover ? 1.55 : 1))
    if (actor.hybrid?.mode === 'Knockdown') this.prone = true
    if (!actor.hybrid?.mode && this.prone) {
      this.prone = false
      this.protection = 54
      this.balance = Math.max(this.balance, 65)
    }
    if (!this.critical && this.hitAge > 90) this.balance = Math.min(100, this.balance + .27)
    if (!this.critical && this.hitAge > 330) this.consciousness = Math.min(MAX_HP, this.consciousness + .016)
    this.heldStrike = input.heldStrike ?? 0
    if (this.comboTime && !--this.comboTime) this.combo = 0
    const a = this.attack
    if (a && !this.ready) this.attack = null
    else if (a) {
      // Play the first part of a jab immediately. A held fist stops at
      // the loaded pose, before its sound, hit window or forward step.
      if (a.winding && (!(this.heldStrike & a.hand) || input.brace || input.dodge)) {
        if (input.brace || input.dodge) this.cancelPunch()
        else {
          a.winding = false
          a.yaw = Math.atan2(aim.x, aim.z)
          a.duration += Math.round(8 * a.charge)
          a.age = Math.max(a.age, Math.floor(.2 * a.duration * a.charge))
        }
      }
      if (a.winding) {
        a.yaw = Math.atan2(aim.x, aim.z)
        if (a.age < Math.floor(a.duration * .2)) a.age++
        else a.charge = Math.min(1, a.charge + 1 / POWER_TICKS)
      } else if (++a.age >= a.duration) this.attack = null
      else if (!a.spent && !a.prop && a.charge >= .6 && this.progress > .54) {
        // Only air counts. A wall, a guard or a real contact arrests the fist.
        this.stumble = STUMBLE_TICKS
        this.stumbleSide = a.hand === 1 ? 1 : -1
        this.stumbleYaw = a.yaw
        this.attack = null
      }
    }
    if (input.dodge && this.ready && actor.grounded && !this.dodgeCooldown && !this.attack && !this.grip && !this.followThrough) {
      const { right, forward } = input.dodge
      const yaw = Math.atan2(aim.x, aim.z)
      const f = right || forward ? forward : -1
      this.dodgeDirection.set(f * Math.sin(yaw) - right * Math.cos(yaw), 0,
        f * Math.cos(yaw) + right * Math.sin(yaw)).normalize()
      this.dodge = DODGE_TICKS
      this.dodgeCooldown = DODGE_COOLDOWN
      actor.plantForDodge()
    }
    const brace = this.ready && input.brace && !this.attack && actor.grounded
    if (brace && !this.guard && !this.braceCooldown) {
      this.braceWindow = 8
      this.braceCooldown = 34
    }
    if (!brace) this.braceWindow = 0
    this.guard = brace
    if (this.bufferTime && !--this.bufferTime) this.buffered = 0
    if (this.dodgeStrike && !this.dodge) {
      if (this.ready && !this.guard) {
        this.buffered = this.dodgeStrike
        this.bufferTime = 1
      }
      this.dodgeStrike = 0
    }
    if (input.strike && this.ready && !this.guard && !this.winding) {
      this.bufferTime = this.combo ? 12 : 7
      this.buffered = input.strike
    }
    if (!this.ready) {
      // Accept one follow-up in the last 100 ms of a sidestep. The
      // fighter remains vulnerable until recovery actually finishes.
      const exiting = this.dodge > 0 && this.dodge <= 6 && !this.stun && !actor.hybrid?.mode && !input.brace
      const queued = exiting ? input.strike || this.dodgeStrike : 0
      this.cancelPunch()
      this.dodgeStrike = queued
      this.blocked |= this.grip
      this.grip = this.lift = this.releaseWindow = this.buffered = 0
    }
  }

  begin(occupied: number, left: GrabbableProp | null, right: GrabbableProp | null, charging: boolean, low: boolean) {
    const hand = this.buffered
    if (!hand || this.attack || !this.ready) return
    this.buffered = 0
    const prop = hand === 1 ? left : right
    if (charging || this.guard || (hand & this.grip) || (!prop && (occupied & hand)) || prop?.weapon === 'tsinelas') return
    const counter = this.counter > 0
    this.counter = 0
    const stepIn = (prop?.weapon === 'plank' || prop?.weapon === 'walis') && this.comboHand === 1 && this.combo > 0
    const chain = !prop && this.combo > 0 && this.combo < 3 && hand !== this.comboHand ? this.combo + 1 : 1
    this.combo = this.comboTime = 0
    const winding = !prop && !!(hand & this.heldStrike)
    const duration = !prop ? counter || chain === 2 ? 15 : chain === 3 ? 24 : 19
      : prop.weapon === 'walis' ? 37 : prop.weapon === 'plank' ? 45
      : prop.weapon === 'tabo' ? 28 : 34 + Math.round(Math.min(30, prop.body.mass() * 1.4))
    const yaw = Math.atan2(this.aim.x, this.aim.z)
    this.attack = { hand, prop, duration, yaw, low, counter, chain, stepIn, winding, charge: 0,
      age: 0, spent: false, point: new Vector3(), last: new Vector3() }
  }

  move(input: PlayerInput) {
    const locked = this.stun > 0 || this.dodge > 0 || this.stumble > 0
    if (this.stumble && this.actor.grounded) {
      const t = 1 - this.stumble / STUMBLE_TICKS
      const forward = 2.55 * (1 - MathUtils.smoothstep(t, 0, .42)) - .78 * Math.sin(Math.PI * MathUtils.smoothstep(t, .39, .94))
      const side = -this.stumbleSide * Math.sin(3 * Math.PI * t) * (1 - t) * 1.35
      const x = Math.sin(this.stumbleYaw), z = Math.cos(this.stumbleYaw)
      this.drive.x += forward * x + side * z
      this.drive.z += forward * z - side * x
    }
    if (this.dodge) {
      // A short plant, fast slide and a braking step. Hits can interrupt all three.
      const age = DODGE_TICKS - this.dodge
      const speed = DASH_SPEED * MathUtils.smoothstep(age, -1, 2) * (1 - MathUtils.smootherstep(age, 10, 16))
      this.drive.addScaledVector(this.dodgeDirection, speed)
    }
    const a = this.attack
    if (a?.stepIn && !this.grip && this.actor.grounded) {
      const step = Math.sin(Math.PI * MathUtils.clamp((this.progress - .11) / .38, 0, 1)) * 2.65
      this.drive.x += Math.sin(a.yaw) * step
      this.drive.z += Math.cos(a.yaw) * step
    }
    if (a && !a.winding && !a.prop && !this.grip && this.actor.grounded) {
      const step = a.chain === 3 ? 4.2 : a.chain === 2 ? 3.05 : .86
      const phase = a.chain > 1 ? this.progress / .44 : (this.progress - .18) / .36
      const speed = (step + a.charge * 1.65) * Math.sin(Math.PI * MathUtils.clamp(phase, 0, 1))
      this.drive.x += Math.sin(a.yaw) * speed
      this.drive.z += Math.cos(a.yaw) * speed
    }
    const factor = locked ? 0 : this.guard ? .38 : this.winding ? .45 : a ? .64 : this.grip ? .72 : 1
    input.forward *= factor
    input.right *= factor
    if (factor < 1) input.sprint = false
    if (locked || this.guard) input.jump = false
    this.actor.externalVelocity.copy(this.drive).clampLength(0, this.dodge ? DASH_SPEED : 7)
  }

  hit(strength: number, direction: Vector3, finisher: boolean, attacker?: Fighter) {
    if (this.protection || this.out || this.actor.hybrid?.mode === 'Recovering') return
    if (this.critical) {
      if (finisher && strength >= 32 && this.hitAge >= 24) {
        this.lastHitBy = attacker
        this.hitAge = 0
        this.out = 'Knockout'
        return 'fall'
      }
      return
    }
    if (this.actor.hybrid?.mode === 'Knockdown') return
    const facing = this.aim.x * direction.x + this.aim.z * direction.z
    const guarded = this.guard && facing < -.32
    const parry = guarded && this.braceWindow > 0
    if (parry) {
      this.braceWindow = 0
      this.counter = 27
    }
    const force = Math.min(80, strength) * (parry ? .08 : guarded ? .31 : 1)
    if (!guarded) {
      this.stumble = this.dodge = this.counter = 0
      this.cancelPunch()
    }
    this.lastHitBy = attacker
    const repeat = this.hitAge < 48
    this.balance = Math.max(0, this.balance - force)
    this.consciousness = Math.max(0, this.consciousness - force * .135)
    this.hitAge = 0
    this.flinch = guarded ? 0 : MathUtils.clamp(force / 37, 0, 1)
      * (direction.x * this.aim.z - direction.z * this.aim.x < 0 ? -1 : 1)
    if (!this.consciousness) this.critical = 180
    if (this.critical || !this.balance || force >= 63) {
      this.actor.knockDown(direction.clone().multiplyScalar(Math.min(4.25, force * .082)).setY(1.1))
      this.actor.recoveryLock = this.critical || 72
      this.push.setScalar(0)
      this.grip = this.lift = this.stun = 0
      this.attack = null
      return 'fall'
    }
    this.push.addScaledVector(direction, force * .09).clampLength(0, 5.2)
    if (!guarded && force >= 14) {
      this.stun = Math.round((force >= 44 ? 36 : 15) * (repeat ? .45 : 1))
      this.attack = null
      this.blocked |= this.grip
      this.grip = this.lift = 0
    }
    return guarded ? 'guard' : 'hit'
  }
}
