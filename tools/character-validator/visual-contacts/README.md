# PINOY BRAWL · Phase 14.2 visual contacts

**For the gameplay developer.** This is an optional Three.js pose adjustment for a visual clone playing Idle and Run on a flat floor. The game client has no reference to it. The Phase 14 models, animations and wardrobe files remain the asset source.

Open `Compare.html` offline in a WebGL 2 browser for the base fighter comparison. The right view plays cached samples generated with this module. The left view uses the original distance-matched playback. Select a route, drag the slider back and play at quarter speed. The captions summarize the recorded test results.

## Integration boundary

Only **visual-contacts.ts** is needed by a consumer. It imports Three.js. Use the client's existing Three.js instance. The package manifest and lockfile are for isolated verification. Keep them outside the client. [example.ts](example.ts) is a small typed example for a dedicated Idle/Run mixer with manual clip sampling.

1. Clone the complete approved GLB scene using SkeletonUtils.clone. Bind the wardrobe to its one approved skeleton, with footwear present. Instantiate the layer once per visual clone **before playback**, at bind pose. Initialization checks the hierarchy, sockets, ankle offsets and 21 sole points per shoe. An incompatible asset throws at setup. Keep the original path available if initialization fails.
2. Place the visual root for the current render frame. Use scale 1, metres, +Y up, +Z forward, with origin between the soles. Parent translation and yaw are supported. Keep the display separate from authoritative hit, grip and collision targets. The corrected arms move the hand sockets in world space, even though their local offsets stay unchanged.
3. Call `update` once, passing the current frame and a callback that evaluates the raw pose. The module restores last frame's edits **before** calling that callback. Use the same Run phase for the mixer and the layer. Run covers 1.90 m per 0.50 s cycle at 3.8 m/s. Use actual horizontal travel for the phase, including turns, for the tested distance clock.
4. Give competing pose systems exclusive ownership. Pass `null` when leaving grounded Idle/Run, including Walk, Sprint, authored transitions, jumps, attacks, grabs, carries, knockback and ragdoll. Preserve the raw pose on bypass. Avoid applying another foot solver, body tilt or upper-body layer after contacts unless the combined result has been tested.
5. Call `reset()` before pooling, changing animation ownership, replay seeking, respawning or applying a network correction. It restores the last unadjusted pose and clears locks. Recreate the layer if the skeleton itself is replaced. Retain it when swapping the approved wardrobe on the same skeleton.

### Example call order

```ts
import { createVisualContacts } from './visual-contacts.ts'

// Once, at bind pose
const contacts = createVisualContacts(visualScene)

// Each render frame, after visual placement
const cycles = accumulatedHorizontalMetres / 1.90
const status = contacts.update(
  groundedIdleRun ? {
    timeSeconds: renderTimeSeconds,
    runCycles: cycles,
    runWeight: effectiveRunWeight,
    groundY: floorHeightMetres,
    wall: frontWallPlane,
  } : null,
  () => evaluateUncorrectedPose(cycles),
)
```

The host supplies the variables and callback in this snippet. [example.ts](example.ts) shows the complete mixer calls. Wrap only the clip time using `(cycles % 1) * 0.50`. Keep `runCycles` cumulative. Avoid a second mixer advance. If the host evaluates a different state inside the callback, pass null. A missing wall disables only the guard.

| Input | Contract |
| --- | --- |
| timeSeconds | Monotonic render time, in seconds. |
| runCycles | Unwrapped, synchronized with the displayed Run pose. Left support is phase 0–0.2 and right support is 0.5–0.7. |
| runWeight | Current Run influence from 0 to 1. Only full Run locks a support foot. Partial blends get floor clearance. |
| groundY | Flat world floor height for the displayed actor. A root more than 8 cm from it bypasses the solve. |
| wall | Optional world-space Three.Plane for the nearest frontal wall. Supply a vertical plane with a unit normal pointing into free space. For a wall at z = 2 facing toward negative Z, use normal (0, 0, −1) and constant 2. Supply it before reaching 1.25 m for a smooth approach. Side and rear walls are ignored. |

### Fallback and ownership

- `applied` means the visual rotations were evaluated. The layer leaves world placement, root, pelvis, segment lengths, bind matrices, materials and animation tracks alone.
- `bypassed` means the host explicitly supplied null. `invalid-input`, `unsupported-transform` and `unreachable` leave the callback's pose in place and clear both locks. The callback always runs once. The host remains responsible for valid mixer inputs.
- Rewinds, pauses over 125 ms, jumps over 0.60 m, abrupt heading changes over 1.8 radians, ground changes over 15 mm and phase jumps over 0.4 cycles discard history automatically. Explicitly reset for known discontinuities.
- This layer performs no raycasts, collision queries, controller updates or network operations. It needs a valid floor and an optional wall supplied by the host. A single plane cannot resolve corners, slopes, moving platforms, multiple obstacles or an arbitrary combat pose.

## Verification

In a separate extracted copy of this package, with Node 22.14.0 and the Phase 14 handoff folder containing `reports/roster.json` and `assets/`, run the following. Node may display a type stripping notice.

```powershell
npm ci --ignore-scripts
npm run typecheck
npm run verify -- "D:/Phase14/handoff" verification/traces.json recheck.json
```

[Recorded measurements](verification/results.json) use Three.js 0.188.0. The test verifies GLB hashes, loads both wardrobe choices for each slot, compares complete Run plants and samples every mesh near the frontal plane. All three fighters and the base passed the dense replay of 42 complete plants with less than 0.001 mm measured horizontal drift. The nearest sampled mesh cleared the wall by 4.828 mm. The base-only checks include six fixed playback rates and 548 support intervals on three straight lanes. Bypass compares all bone and socket local transforms at 43% of each clip against a clean mixer. One comparison per clip does not cover all transitions.

Before release, test live starts and stops, turns, wall discovery and loss, interruptions, handoff to IK and ragdoll, interpolated remote actors and target-device performance. The fixtures establish behavior on the recorded paths. Live integration and release approval remain with gameplay.

## Rebuild from the working clone

From the repository root, the following optional commands regenerate the frozen input data and preview in new files. These builder scripts live in the clone and use the existing Phase 14.1 review tools. The extracted ZIP includes the generated outputs and its own portable verifier.

```powershell
node --experimental-strip-types tools/character-validator/visual-contacts/record.mjs traces-new.json
node tools/character-validator/visual-contacts/preview.mjs Compare-new.html
```

