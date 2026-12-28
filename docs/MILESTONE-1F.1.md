# PINOY BRAWL 1F.1 | Gameplay review

**Awaiting human gameplay approval.** The attachment contained a text brief. No gameplay recording was available in the attachment folder or project. I used the descriptions, the actual GLB, matched simulation runs, Chrome gameplay and frame captures. A still image can confirm composition and posture at a sampled instant. Turn comfort, perceived responsiveness, wobble and climbing feel need hands-on review.

## Findings and repairs

| Location | Observation and change |
| --- | --- |
| `HybridRagdoll.step`, `tryLock`, `balance` | A high wrist allowed 6 cm of extra vertical slack. One-sided support applied 28% of the way from the chest center toward the loaded shoulder. The pelvis had no yaw target. These contributed to uneven roll, twist and a glove gap. The support span is now 0.52 m, catch slack 0.018 m and lever fraction 0.21. Chest balance and damping are 178 and 18 with yaw gain 30. Hips use 106 and 10 with yaw gain 12. Torque scales with each segment's mass relative to its 22 or 15 kg reference and remains capped at 77 and 36 N·m. The 780 N per-wrist and 1,320 N total load limits remain in force. |
| `HybridRagdoll.seek`, `StickyHands.higherSurface`, `PropTargeting.clearClimbApproach` | A straight free arm could stall when the next contact was near shoulder height. The resting elbow now bends to 0.55 rad. The existing outward sweep includes nearby wall contacts as low as 0.30 m below the shoulder. A beam can hide every higher point before the clearance check runs. A visible brace now also checks the space above itself. A verified overhead obstruction permits a level or lower brace up to 0.36 m below the support. It needs elbow clearance, visibility, reach and the usual real wrist lock. A brace may add no height. |
| `startPlayground.frame`, `ArmReach.update`, `HumanoidRig.poseArm` | During a physical seek the skin lost its IK goal before the joint locked. The free hand now keeps a target throughout acquisition, then tracks the interpolated contact. Combined joint rotation can move the glove much farther than the target. An angular travel budget limits that motion during approach. The reach blends over 160 ms. Shoulder-local free reach retains 3.6 m/s and 52 m/s² caps. Settled contact follows the actual target without filtering the anchor separately. The clavicle can contribute up to about 39° at 2.8 rad/s. |
| `PlayerController.capturePosition`, `HumanoidRig.applyMotion` | The former GLB animator used speed and ground state, ignoring acceleration and weight supplied to the placeholder. The controller now records post-collision velocity and acceleration on each 60 Hz tick. Secondary motion uses local acceleration, gait, previous heading, landing speed and mass. Pelvis lag, chest lean, arm follow-through, head counter-motion, compression and load response are layered after the mixer. Only the existing locomotion controller moves the root. |
| `LedgeStep.move`, `SurfaceHang.mantleProgress`, `PlayerController.faceAnchors` | An upright air pose persisted through deck crossing. On standing the character turned toward the old holds behind its back. Knee lift, lean and weight shift now follow actual travel on the checked rise and crossing. The body faces onto the deck. The capsule still sweeps both path segments, checks the landing and resolves each step. |
| `HybridRagdollView.update`, `startPlayground.frame` | The proxy and GLB both blended toward standing, using different hip heights of 0.780 and 0.567 m. The skin now blends once from the interpolated physical pose. Recovery also moves the visual root toward the validated landing during the blend. The placeholder keeps its proxy transition. |
| `OrbitCamera.look`, `update` | Instant inward distance clamping and direct orientation changes could move the camera more than a metre in a single frame at a corner. Raw aim stays independent at ±87°. The displayed orbit damps toward it at up to 6 rad/s. The boom searches for a clear partial arc, checks lateral travel on large orbit steps, retracts at a nominal 13 m/s and recovers at up to 4 m/s. Immediate clearance takes priority when the pivot moves. Close framing lowers the focus by up to 0.27 m and widens gameplay FOV from 68° to at most 83°. The title camera is separate. |

The active and passive modes retain the [1F ownership rules](ARCHITECTURE.md). A surface hold drives the jointed torso and hips. WASD, gravity, collisions and weight transfer remain active. Knockdown turns off locomotion and the active posture drive. Release, stumble, recovery and verified deck traversal retain separate handoffs. The arena, source assets, public flow, input bindings and F mechanics are unchanged.

## Matched measurements

Same authored Bulalo geometry, base humanoid, 60 Hz Rapier and input sequence. The 1F baseline came from the working files at the start of this task, including uncommitted work. The Bahay replay places the player at X 4.65, Z −7 facing +X, acquires the left hand, holds for two seconds, pulls, adds the right hand, steers and releases the right hand. “Wrist” is the physical joint error relative to its offset socket. “Glove” measures the visible palm socket relative to the wall point.

| Sample | 1F | 1F.1 |
| --- | ---: | ---: |
| Peak torso tilt | 22.05° | 17.98° |
| Peak pelvis tilt | 10.56° | 10.72° |
| Peak head tilt | 32.00° | 23.90° |
| Peak physical wrist error | 1.66 mm | 1.96 mm |
| Peak articulation gap | 5.82 mm | 5.82 mm |
| Neutral glove gap | 75.1 mm | 18.2 mm |
| Settled glove gap after pull | <0.01 mm | <0.01 mm |
| Upper arm and forearm world length errors | <0.001 mm each | <0.001 mm each |
| Peak glove step during load transfer | 91.8 mm | 81.8 mm |
| Peak rapid-aim target step | 60.0 mm | 60.0 mm |
| Peak rapid-aim glove / elbow step | 88.0 / 39.5 mm | 67.8 / 24.0 mm |
| Peak body speed in hang sequence | 1.75 m/s | 1.98 m/s |
| Body rise from neutral hang to pull | 0.465 m | 0.393 m |
| Lateral displacement over 18 steering ticks | 0.139 m | 0.120 m |
| Maximum camera step around building corner | 1.426 m | 0.269 m |
| Maximum camera step under roof | 0.637 m | 0.217 m |
| Camera sphere intersections during matched sweeps | 0 | 0 |
| Terrace vertical progress from supported pose | 0.832 m | 0.829 m |
| Maximum deck route step | 18.0 mm | 18.0 mm |
| Maximum hip / glove step on deck route | 26.3 / 39.0 mm | 24.3 / 27.9 mm |
| Chrome FPS | 12.46 | 12.52 |
| Median / p95 frame time | 78.7 / 84.7 ms | 78.7 / 84.7 ms |

The character starts the pull higher now. The pull covers less distance, and the measured lateral swing is smaller. Pelvis tilt, wrist error and peak speed increased slightly. The separate eight-state regression peaked at 31.9 mm joint separation including falls and recovery. The 1F reference for that sequence was 30.8 mm. No physics explosion was observed.

The GLB measured 0.2311 m from upper arm to elbow and 0.2384 m from elbow to wrist. The palm adds about 0.1197 m. Bone offsets and scales stayed constant. The physical arms remain longer than this authored rig. The visual hand clamps when a target is impossible. The development HUD shows per-hand limits, physical wrist positions, tilt, resolved speed and boom distance.

## QA and limits

- `node --test tests/*.test.mjs` passed all 36 tests. Four new replays cover the hanging load, obstructed camera, terrace and secondary motion. The rapid-aim test now also samples the solved target. The pole test checks immediate input aim and limits the rendered angular step before checking the original alignment at both poles. Instant visual reversal would contradict camera smoothing.
- Tolerances use the measured segment lengths, the existing 12 cm glove and 5 mm settled-fit checks, the 3 mm IK diagnostic allowance, the 55 mm physical lock band, the 60 mm forearm radius and the deck travel and camera speed budgets per tick. These are engineering checks. They do not rate movement quality.
- `npx.cmd tsc --noEmit --strict`, `npm.cmd run build` and `git diff --check` passed. Vite still warns about the main bundle, about 5.04 MB minified and 1.85 MB gzip.
- Chrome with the actual arena and GLB passed walking, jumping, sprinting, rapid yaw and pitch reversals while reaching, separate grips, sustained holding, WASD swing, Shift pull and lowering, terrace entry, knockdown and return to standing. Free-look at ±86.37° produced 0 N of pull aid. The right-hand pointer movement test raised the body about 0.37 m. The terrace ended at 0.401 m. Manual crate and heavy table handling, F exclusion, pickup, drop, charged launch and pointer-lock interruption were exercised.
- A roof run initially timed out on the fifth grip. After the targeting correction the browser reached 0.40, 0.73, 1.07, 1.45, 1.81 and 1.86 m with one retry at the fifth contact. All eight standard Rapier delay sequences completed five successive grips. An additional 27–38 tick delay sweep with extended upward aim at the last hold still missed once, at 37 ticks. The supporting wrist stayed attached. Release and reposition the free hand if this happens. The solver never bypasses collision or forces a lock.
- The production and development menu checks passed using `tests/menu.browser.mjs` with external Playwright Core and Chrome. They cover Play, Settings, inversion, sensitivity, persistence, quality, fullscreen, pause, resume, return, replay, four desktop layouts, developer scenes and production isolation. Gameplay checks used temporary browser scripts, fixed starting locations, pointer lock, direct input and some synthetic relative mouse deltas. No application console errors were observed on successful runs.
- The matched performance samples used Chrome SwiftShader at 700 × 480 and a 489 px adaptive drawing buffer. The short runs show no meaningful FPS change. GPU readback warnings occurred. Hardware GPU performance remains unknown. The 60 Hz replay measures motion at a finer interval than the software-rendered browser.
- The closest tested camera distance was 0.132 m. Severe obstructions can still hide parts of the body. The rendered view trails raw aim during a fast reversal. Check close-range FOV changes, aim feel, skin clipping and the low glove pose on a deck in person. Screenshots show sampled poses only.

## Files changed

Compared with the working tree when 1F.1 started. Earlier uncommitted changes remain in place.

- `src/animation/ArmReach.ts`
- `src/animation/HumanoidRig.ts`
- `src/camera/OrbitCamera.ts`
- `src/characters/HybridRagdoll.ts`
- `src/characters/LedgeStep.ts`
- `src/characters/PlayerController.ts`
- `src/characters/SurfaceHang.ts`
- `src/core/startPlayground.ts`
- `src/interactions/PropTargeting.ts`
- `src/interactions/StickyHands.ts`
- `src/rendering/HybridRagdollView.ts`
- `src/ui/PlaygroundHud.ts`
- `tests/arena.test.mjs`
- `tests/physics-repair.test.mjs`
- New `docs/MILESTONE-1F.1.md`

## Human playtest checklist

1. Start with `npm run dev`. At the public title, change sensitivity, inversion and graphics, reload and play. Pause, resume and return. Confirm the title framing still matches after playing near a wall.
2. Sprint out of spawn, reverse direction, strafe, jump and land near furniture. Check for sliding feet, a visible weight shift, a controlled landing and head movement that feels comfortable.
3. In clear space, hold LMB, then RMB, then both. Reverse yaw rapidly and sweep pitch through both limits. Release one hand at a time and look for crossing, snapping or a change of arm length.
4. In `/?scene=bulalo`, approach Bahay near X 4.65, Z −7 facing +X. Aim about 38° up. Hang for ten seconds per hand. Orbit from the side to overhead and verify zero pull aid. Repeat with both hands. Check neutral glove spacing, head tilt and leg movement.
5. Swing with WASD. Hold Shift and drag down to rise, then up to lower. Release Shift, keep one hand attached, aim higher and re-grab with the other. Repeat five times, pausing about 0.6 s before the last grip beneath the beam. Record any retry, wrist limit and body height.
6. At the terrace near X −5.9, Z 0 facing −X, grab the lip with both hands. Hold W without pulling, then Shift-drag down. Watch the knees, torso, deck clearance, feet and final facing. Release and walk away. Repeat with obstructed headroom.
7. Rotate toward a wall, under an eave and back into open space. Quickly reverse the camera while reaching. Check that the view clears corners and returns behind the player without a sudden jump or distracting zoom.
8. Test a one-hand crate lift and two-hand table lift. Try F with occupied hands, then test tap pickup, tap drop, charge, throw and pointer-lock interruption. Press K in the development arena on flat ground and beside the counter. Check the fall, stand-up blend and restored movement.
9. Repeat on a hardware GPU at normal resolution. Record the route, frame rate, grip side and camera direction for any defect. Approval remains with the human playtester.
