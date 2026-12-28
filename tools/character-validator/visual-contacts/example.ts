// Illustrative adapter for an isolated visual actor. Never advances a controller.
// The host supplies existing mixer actions, placement, ground and wall samples.
import type { AnimationAction, AnimationMixer, Object3D, Plane } from 'three'
import { createVisualContacts } from './visual-contacts.ts'

export interface PlaybackSample {
  timeSeconds: number
  /** Total horizontal Run travel, including completed strides. */
  runDistanceM: number
  runWeight: number
  groundY: number
  wall?: Plane | null
}

/** Call before first playback, with the complete visual scene at rest.
 * Idle and Run are the only active actions in this example.
 */
export function makePreview(
  visual: Object3D,
  mixer: AnimationMixer,
  idle: AnimationAction,
  run: AnimationAction,
) {
  const contacts = createVisualContacts(visual)
  if (
    mixer.getRoot() !== visual ||
    idle.getMixer() !== mixer ||
    run.getMixer() !== mixer ||
    idle.getClip().name !== 'Idle' ||
    run.getClip().name !== 'Run'
  )
    throw new Error('Check visual mixer and actions')
  idle.play()
  run.play()
  return {
    sample(s: PlaybackSample) {
      const cycles = s.runDistanceM / 1.9
      return contacts.update(
        {
          timeSeconds: s.timeSeconds,
          runCycles: cycles,
          runWeight: s.runWeight,
          groundY: s.groundY,
          wall: s.wall,
        },
        () => {
          idle.time = s.timeSeconds % idle.getClip().duration
          run.time = (cycles % 1) * run.getClip().duration
          idle.setEffectiveWeight(1 - s.runWeight)
          run.setEffectiveWeight(s.runWeight)
          // Explicit sampling. Do not also advance the clock with mixer.update(dt).
          mixer.update(0)
        },
      )
    },
    leave() {
      contacts.reset()
      idle.stop()
      run.stop()
    },
  }
}
