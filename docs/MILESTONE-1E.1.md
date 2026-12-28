# Milestone 1E.1 | Stable grips and intentional climbing

This update supersedes the pitch-to-pull instructions in the historical 1E notes. See [Controls](CONTROLS.md) for the current bindings and [Architecture](ARCHITECTURE.md) for ownership and tuning. No asset, map, GDD, networking or combat changes.

## Causes and implementation

- Both hanging controllers and the ledge entry check previously used absolute aim elevation as a continuous command. Orbiting could shorten the arm indefinitely until it hit its stop or accidentally initiate a mantle. Both solvers now receive a separate signed input. Ordinary mouse motion always rotates the camera. Empty arms use shoulder-limited aim. Facing follows travel, the fixed contact or the actual load bearing.
- The fixed step handles safety and capture changes first, then physical support and recovery, then F ownership and normal movement. Only confirmed, held, unobstructed fixed grips can accumulate a drag. Movable objects never enable pulling. Space and F presses made during suspension are consumed. Sprint requires ground contact without an anchor. The final release uses the actual fall or recovery path. A fresh F tap immediately after recapture now reads the live pointer lock state even when Chrome delays its change event.
- With either Shift held, a downward stroke shortens the supporting arms and an upward stroke pays out length. A 210 px stroke supplies one second of input, capped at 1.5 s with a 90 ms ramp. Reversal cancels the prior stroke. Shift release or loss of the final usable support clears the budget. Horizontal motion orbits the view. WASD supplies lateral steering. The camera remains limited to ±87° with its existing collision sweep.
- A fixed grip never follows the camera. One or two hands pull at up to 0.55 or 0.92 m/s and lower at 0.82 m/s. Target lengths are bounded to 0.41–1.16 m for cables and 0.32–1.14 m for wrists. Hand loads remain capped at 780 N each and 1,320 N combined. The ledge route requires two valid grips near the lip, forward input, an active upward pull, clearance and a supported landing. A started route can finish after the stroke ends.
- The original hanging posture lacked independent pelvic correction. After settling, one hand spent too much of its force pressing into the wall. Hanging now uses bounded torso and pelvic balance, extra relative damping, elbow flexion based on pull length and active knee support. The wall-normal correction fades by 0.86 m. Compressed legs brace through equal and opposite shin and pelvis impulses. They cannot provide net upward thrust in free flight. Knockdown retains passive articulated motion.
- Torso and pelvis balance gains are 105 and 72 with damping 11 and 7 and torque caps 55 and 36 N·m. Joint damping is 0.115 in a hang. Arm spring and damping are 3,600 N/m and 440 N·s/m. A taut arm receives up to 64% of its gravity share at rest and 87% during lifting. Each compressed leg uses a 0.44 m brace threshold, 1,750 N/m spring, 65 N·s/m damping and 260 N cap.
- The HUD distinguishes Shift state and direction, movement mode, fixed or movable support, grip phase and release reason, joint and wrist error, mass, vertical speed, pull aid, tension, FPS and fixed frequency. Tension may persist at rest. Pull aid measures the driven upward force above body weight. A body can still swing, settle or rise from existing momentum after a stroke.

## Manual prop tuning and measured results

The original single-hand force cap was below the table's approximate sliding friction at rest. A large vertical spring demand could exhaust the available horizontal force. Each hand now uses its own rigid body's position when computing bearing. Lift assistance draws the impulse point up to 96% toward the actual centre of mass while retaining each original prop-local contact. Drive torque that would increase spin fades between 3 and 6 rad/s. Rapier still resolves collision spin.

A normal hand has 145 N. Above that weight a single grip scales toward 220 N at 38 kg with at most 55% directed up. The shared drag cap stays 220 N. Paired lift adds 5.1 to 1.95 m/s² above gravity as mass increases from 12 to 38 kg, with a 1,050 N ceiling. Reaction is capped at 100 N. Force divided by mass stays at or below 16 m/s². Manual angular acceleration is limited to 40 rad/s². F carry keeps its existing two-hand reservation, 0.2 s threshold and 1.5 s full charge.

The following measurements use the arena's authored placements and original masses. Rise is the change in body origin height in metres after 105 lift steps. Each run starts from a fresh world. The table includes its cup. Sizes are approximate collider envelopes.

| Prop | kg | Geometry in metres | One hand | Two hands |
| --- | ---: | --- | ---: | ---: |
| Baso | 0.25 | Cylinder, radius 0.043, height 0.112 | 1.27 | 1.27 |
| Monobloc | 4 | Seat and back, 0.488 × 0.849 × 0.494 | 1.30 | 1.36 |
| Plastic crate | 6 | Box, 0.556 × 0.312 × 0.396 | 1.80 | 1.79 |
| Kaldero | 18 | Cylinder, radius 0.23, height 0.38 | <0.01 | 0.82 |
| Water jug | 21 | Cylinder, radius 0.124, height 0.473 | <0.01 | 0.90 |
| Dining table | 38 | Slab and four legs, 1.384 × 0.76 × 0.806 | <0.01 | 1.07 |

The table's local centre of mass is about 0.183 m above its origin. The chair's is about 0.093 m below and 0.054 m toward local −Z. The other four are centred. Colliders, inertia and masses were preserved. All three heavier loads moved horizontally by over 0.20 m in the one-hand walk-back test. After 0.4 s of paired lift the table rose 0.18 m and the crate 0.54 m. The test also checks unchanged local points, release, and retention through a turn.

## Verification

- Node 24 ran all 28 tests with `node --test tests/*.test.mjs`. All passed, including the previous 24. New tests cover event routing, cable and jointed delayed pulls, and all six props. The input tests use DOM event stand-ins. The arena tests load actual geometry and stub image decoding. Chrome covers image decoding and WebGL.
- Strict TypeScript passed with `npx.cmd tsc --noEmit --strict`. The production build passed with `npm.cmd run build`. Vite warned about the main JS chunk at 5.03 MB minified and 1.85 MB gzip.
- A repeated one-hand Bahay hang probe reduced peak neutral pelvis tilt from 58.3° to 11.5° and torso tilt from 17.4° to 5.2°. The probe starts measuring after acquisition. A separate delayed-pull playground test raised the jointed pelvis reference by 0.83 m with peak joint separation 2.9 mm and wrist error 1.9 mm. The capsule rose 0.75 m. The arena alternating-climb regression peaked at 18.6 mm joint error and 1.2 mm wrist error.
- Playwright drove installed Chrome with pointer capture. Temporary browser fixtures placed the player at known test locations and sampled the live game and HUD. Mouse buttons and keys went through browser input. Controlled orbit tests dispatched relative mouse events. A separate right-hand test used Playwright mouse moves through the locked browser. The fixtures are external to the shipped app.
- The original playground, hybrid prototype, GLB hybrid and Bulalo arena loaded and passed support, orbit, pull, lower and release checks. In Bulalo, a left grip persisted from −86.37° to +86.37° pitch while yaw moved from 4.14 to −1.00 rad with 0 N pull aid. The subsequent pull raised the reference 0.66 m and lowering returned it 0.76 m. Peak active aid was 105 N at 780 N tension. The independent right-hand run raised it 0.66 m with 108 N peak aid. A two-hand run raised it 0.98 m with 300 N peak aid and 940 N peak tension.
- The browser also verified ordinary walk, sprint, jump, free arms, swing, no sprint or jump while suspended, each hand's release, pointer loss, K knockdown and recovery, manual crate and table grips, F exclusion, F lift, swing, drop and a fully charged chair throw. Losing capture cancelled charge and retained the crate. Dropping immediately after recapture succeeded.
- Three successive transfers on Bahay reached reference heights 0.33 → 0.87 → 1.40 → 1.79 m. At the terrace, forward movement with downward free-look stayed off the ledge route. Shift-drag then reached the 0.401 m deck. Automated blockers also prevented unsafe traversal.
- No page or console errors appeared in the successful browser runs. SwiftShader reported GPU readback warnings. An intentionally malformed humanoid produced the expected fallback warning. The production preview loaded all eight GLBs with development diagnostics absent. The development readout and control legend fit without overlap during charge at 700 × 480 and 1366 × 768.

## Performance and limits

The existing world, rigid bodies and 60 Hz simulation remain in use. A local Node sample of 900 arena steps after warm-up measured median / p95 of 0.19 / 0.55 ms for ungripped movement and 0.21 / 0.39 ms for two-hand swinging. These samples include targeting, controller and world simulation and exclude rendering. The swinging run retained both locks throughout.

At 700 × 480, a short warmed stationary sample using Chrome SwiftShader measured the following. The previous column is the recorded 1E sample. These single-run differences do not establish a hardware speedup.

| Scene | 1E FPS | 1E.1 FPS | Median / p95 frame interval |
| --- | ---: | ---: | ---: |
| Playground | 19.2 | 25.1 | 42.3 / 42.4 ms |
| GLB hybrid | 14.8 | 21.1 | 48.4 / 54.4 ms |
| Bulalo | 9.0 | 11.2 | 90.7 / 96.8 ms |

The arena used the existing reduced render scale (489 px buffer width). Below 10 FPS the six-step catch-up limit can slow simulated time. Target GPU performance, feel, visual clipping across all poses and subjective gait quality remain unverified. Negative hybrid reference heights indicate bent legs because the reference is pelvis height minus 0.78 m. The reference is not a foot contact sensor. Very low holds can leave too little clearance to swing or reach higher until the player pulls up. A pending wrist can time out if blocked. Actual wrist locks and pending reaches are distinct. GLB arms still have a different bind length from the physics rig, so some stretching remains possible.

## Files changed for 1E.1

- Input and frame routing in `src/input/PlaygroundInput.ts` and `src/core/startPlayground.ts`.
- Player and support solvers in `src/characters/PlayerController.ts`, `src/characters/SurfaceHang.ts`, `src/characters/HybridRagdoll.ts` and `src/characters/LedgeStep.ts`.
- Manual props in `src/interactions/StickyHands.ts` and `src/interactions/stickyTuning.ts`.
- Diagnostics in `src/ui/PlaygroundHud.ts` and `src/playground.css`.
- Updated `tests/arena.test.mjs` and added `tests/intentional-climb.test.mjs`.
- Updated `docs/ARCHITECTURE.md` and `docs/CONTROLS.md` and added this file, `docs/MILESTONE-1E.1.md`.

## Manual QA checklist

- [ ] Run `npm run dev` and test `/`, `/?hybrid=1`, `/?hybrid=1&character=base` and `/?scene=bulalo`. Check the full orbit, camera collision, walking, sprint and jump.
- [ ] Try LMB, RMB and both on a wall. Orbit to both pitch limits. Check the fixed glove, free arm, body heading, and zero pull aid with no Shift drag.
- [ ] Hold Shift still, drag down to rise, then up to lower. Press Space, steer sideways, release one grip, then release the last in midair. Check leg swing, landing and sprint recovery.
- [ ] Pull up before seeking a higher grip. Release Shift to aim upward, alternate wrists, then move into the lip with a Shift-drag down. Check blocked headroom and the transition onto the deck.
- [ ] Lift each light prop with one hand. Drag the table, pot and jug with one hand, then lift them with both. Turn quickly near geometry and check grip retention, spin and visual hand fit.
- [ ] Check F pickup, drop, charge and throw. Press Esc while charging, recapture and drop. Try K in a development hybrid scene and inspect the fall and recovery.
- [ ] Judge wobble, damping, camera comfort and frame pacing on the target GPU. Check for clipping or jitter under the Bahay roof and at the terrace.
