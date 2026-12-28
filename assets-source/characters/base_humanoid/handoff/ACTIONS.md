# Pinoy Brawl · Shared action handoff

**Gameplay developer approval confirmed for the existing rig in Phase 7.2.** The rig, names, hand anchors, 1.8 m neutral height and +Z facing are locked. This supersedes the provisional labels in the earlier phase reports. Integration of the new visual clips is pending.

## Review

Open `Pinoy-Brawl-Action-Studio.html` in a WebGL 2 browser after extracting the review ZIP. The viewer includes both GLBs and runs offline. Drag to orbit, scroll to zoom and scrub a clip to pause on a frame. Gold markers show hand anchors when **Skeleton** is on. Switch **Grip bar** on during Carry or Throw Charge to inspect the reference pose. The separate transition pack has its own timing table in `PHASE-7-1.md`.

For a source checkout, use `node tools/character-validator/serve.mjs` from the repository root and open [Action studio](http://127.0.0.1:5187/actions.html).

## Files and coordinates

| File | Use |
| --- | --- |
| `base-humanoid.glb` | Original gloved fighter, skin, skeleton, Idle, Walk and Run. The base file is unchanged. |
| `base-actions.glb` | 17 visual clips and reference nodes. Use the animations on the base fighter. No additional mesh. |
| `transitions.glb` | 12 optional one-shot transitions between the original three loops, for review. |
| `approved-rig.json` | Base checksum, parent names, rest transforms and socket offsets in local coordinates. |
| `actions.json`, `action-playback.json` | Asset checksums, durations, loop names, contact and joint measurements. |
| `khronos-actions.json` | Independent glTF validation of the action file. |

Use one meter per unit at scale 1. The origin is centered between the soles. +Y points up, +Z forward, +X to the fighter's left. Keep the 20 existing bone names including the `draft_` prefix. The hand children are `LeftHandAnchor` and `RightHandAnchor`. The approved rig is stored under `assets-source/characters/base_humanoid/rig`.

Load both files with GLTFLoader. Clone the entire base scene using SkeletonUtils.clone for each fighter and create an AnimationMixer per clone. Bind the extra clips by name on that mixer. Leave the reference scene out of the rendered world. Share the unmodified clip objects, geometry and material. The action file lives in `apps/client/public/assets/animations` and the base file in `apps/client/public/assets/characters`.

All clips are in-place. Pelvis translation is local to the pose. Movement, heading, jump trajectory, ground alignment, reach, hit windows, launch forces and physical reactions remain with gameplay. Apply IK and procedural adjustments after evaluating the visual pose. No rig renaming, new game dependencies or controller changes are required to preview this package.

## Phase 8 · Movement

| Clip | Seconds | Playback |
| --- | ---: | --- |
| Idle | 3.20 | Base loop, stationary |
| Walk | 0.96 | Base loop at 0.70833 m/s |
| Run | 0.50 | Base loop at 3.8 m/s |
| Sprint | 0.40 | Loop at 5.8 m/s, 2.32 m per cycle |
| Jump | 0.46 | Once, from Idle to the first airborne pose |
| AirborneFall | 0.65 | Loop while airborne |
| Landing | 0.42 | Once, from the airborne seam to Idle |

At 1× Sprint, the left support window starts at 0 s and the right at 0.20 s. Each lasts 0.06552 s, covering 0.38 m of travel. Run remains the match for 3.8 m/s. The two cycles have different contact fractions. Switching at an arbitrary time can introduce drift. The timing table for the original transitions does not cover Sprint.

## Phase 9 · Punch, grab and throw

| Clip | Seconds | Playback |
| --- | ---: | --- |
| PunchLeft, PunchRight | 0.44 each | Once, return to Idle. Extension peaks near 49% of the clip. |
| GrabLeft, GrabRight | 0.42 each | Once, hold final reach while targeting. |
| GrabTwo | 0.48 | Once, ends at the Carry loop seam. |
| Carry | 1.44 | Loop with planted feet and two-hand grip. |
| ThrowCharge | 1.50 | Once, hold final pose at full charge. |
| ThrowRelease | 0.56 | Once from full charge, return to Idle. Extension peaks near 32%. |

Use LoopOnce and clampWhenFinished for a held pose. Fade out or stop the held action when leaving that pose. Percentages describe visible motion only. The gameplay developer sets all input and combat timings. For early release or interruption, blend from the current pose. A moving carry needs runtime leg motion and upper-body targeting.

The 0.60 m test bar is a visual gauge parented to `draft_chest` at (0, −0.065454, 0.52591) m. Its targets sit at ±0.30 m along local X. The existing sockets remain unchanged. Free-swing locomotion does not maintain this grip. Arbitrary props and opponents still require runtime targeting.

## Phase 10 · Recovery and celebration

| Clip | Seconds | Playback |
| --- | ---: | --- |
| Stumble | 0.74 | Once, planted recoil to Idle |
| GetUpFaceUp, GetUpFaceDown | 0.80 each | Once from the indicated floor pose to Idle |
| LedgeHang | 1.32 | Loop with fixed hand positions and swinging legs |
| Victory | 2.20 | Once, two glove pumps and a return to Idle |

Align the actor to the floor and blend from the simulated pose before recovery. For a ledge, match the hand anchors to the edge and allow for feet below the grip. These clips contain no ragdoll, world trajectory, physical latch or procedural wobble.

## Validation and limits

- The exported tracks match the generated track names, times and values. Four new loop seams and 13 named endpoint pairs passed. Endpoint matching covers the exact boundary poses. It does not cover interrupted playback or guarantee continuous velocity.
- Carry and ThrowCharge stayed within 0.019 mm of each test target. The two LedgeHang anchors had no measured positional drift.
- Each recovery was checked at 961 instants across the full gloved mesh. The deepest sampled penetration was 0.111 mm rounded up, and the largest gap was 0.217 mm rounded up. The authoring pass refines pelvis keys where the lowest point changes.
- Other floor checks use shoe vertices. For Sprint, 1,025 samples per plant gave a maximum 3D displacement of 0.224 mm. The separate playback test used 21 sole vertices per foot, eight start offsets and 24, 30, 60, 120, 144 and 240 Hz over two seconds. Peak horizontal drift was 0.02936 mm for Run and 0.09797 mm for Sprint. Those results assume matching straight travel at constant speed on a flat floor.
- Both the gloved and bare-hand authoring skins passed 833 samples each for deformation and selected hand contacts. The packed fighter wears red gloves.
- Eight independent skeletons played all 20 base and action clips with shared geometry and material. This checks binding and timing. Frame rates on target hardware, live controller transitions, wall clearance, IK, partial throws and ragdoll handoffs still need in-game testing.
- Khronos validation returned zero errors and zero warnings. The offline and local viewers were tested in Chrome, including narrow screens and download integrity.

## Reproduce from the clone root

Use the locked repository dependencies. Run these checks without changing the exported files.

```sh
node tools/character-validator/check-actions.mjs
node tools/character-validator/check-action-playback.mjs
node tools/character-validator/check-skin.mjs --actions
node tools/character-validator/check-skin.mjs --actions --bare
node tools/character-validator/serve.mjs
```

The source is `assets-source/characters/base_humanoid/animations/actions.mjs`. For an intentional rebuild, run `check-actions.mjs --write` followed by `check-action-playback.mjs --report` from the validator folder. For independent validation, run `node validate-glb.mjs <npm-prefix-with-gltf-validator> --actions --report` in that folder. The report uses gltf-validator 2.0.0-dev.3.10 from an isolated npm prefix. To create a portable review copy, use `node offline-actions.mjs <new-output-file.html>`. The output path must be new.
