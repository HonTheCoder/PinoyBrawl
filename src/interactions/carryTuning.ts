import { GRAB_REACH_METERS } from './PropTargeting.ts'
import { LEFT_GRAB, RIGHT_GRAB } from '../input/PlaygroundInput.ts'
import type { GrabbableProp } from '../physics/playgroundPhysics.ts'

export const CARRY_TUNING = {
  hands: LEFT_GRAB | RIGHT_GRAB,
  reach: GRAB_REACH_METERS,
  pickupFacingAlignment: 0.34,
  pickupCameraAlignment: 0.78,
  pickupDistancePenalty: 0.46,
  holdThreshold: 0.2,
  maxChargeTime: 1.5,
  forwardOffset: 1.16,
  baseHeight: 1.23,
  pitchHeight: 0.72,
  minHeight: 0.55,
  maxHeight: 1.60,
  handContactHeight: 0.1,
  handProbeSpread: 0.2,
  dampingRatio: 0.88,
  gravitySupport: 0.36,
  turningGravitySupport: 0.10,
  turnTuck: 0.10,
  turnSag: 0.13,
  maxBearingLead: 0.75,
  facingRate: 3.4,
  swingLead: 0.30,
  maxForce: 1200,
  maxTorque: 55,
  maxSupportedMass: 75,
  sweepClearance: 0.025,
  maxGoalSpeed: 6.4,
  maxDrivenSpeed: 6.8,
  followSoftDistance: 1.45,
  followHardDistance: 2.15,
  throwClearance: 0.45,
  throwLift: 0.17,
  minThrowPitch: -0.22,
  maxThrowPitch: 0.65,
  momentumShare: 0.35,
  maxInheritedSpeed: 2,
  maxLaunchSpeed: 13,
  maxThrowImpulse: 350,
  maxThrowVelocityChange: 13,
  weights: [
    { label: 'Light', maxMass: 12, turnRate: 3.6, turnAcceleration: 13, goalSpeed: 3.0, goalAcceleration: 16,
      followAcceleration: 29, springFrequency: 8, netAcceleration: 17, angularDamping: 4.8, angularAcceleration: 19,
      minimumThrowSpeed: 4, fullThrowSpeed: 11 },
    { label: 'Medium', maxMass: 32, turnRate: 2.8, turnAcceleration: 9, goalSpeed: 2.45, goalAcceleration: 12,
      followAcceleration: 25, springFrequency: 7.3, netAcceleration: 15, angularDamping: 3.7, angularAcceleration: 14,
      minimumThrowSpeed: 3.2, fullThrowSpeed: 8 },
    { label: 'Heavy', maxMass: Infinity, turnRate: 2.05, turnAcceleration: 6, goalSpeed: 1.8, goalAcceleration: 8,
      followAcceleration: 22, springFrequency: 6.7, netAcceleration: 13, angularDamping: 2.7, angularAcceleration: 9,
      minimumThrowSpeed: 2.6, fullThrowSpeed: 5.5 },
  ],
} as const

export type WeightTuning = typeof CARRY_TUNING.weights[number]

export function isCarryable(prop: GrabbableProp, mass: number) {
  return prop.carryable !== false && mass > 0 && mass <= CARRY_TUNING.maxSupportedMass
}

export function weightForMass(mass: number): WeightTuning {
  return CARRY_TUNING.weights.find((weight) => mass <= weight.maxMass) ?? CARRY_TUNING.weights[2]
}
