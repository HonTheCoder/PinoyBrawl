# Pinoy Brawl 1F | Implementation and QA

## Scope and diagnosis

Human evaluation is still required. The supplied attachment contained the brief. The only project video files located were idle/walk and run reviews. The reported gameplay recording was unavailable. The investigation used the written observations, the actual GLB and code, repeatable simulations and local Chrome sessions.

In 1E.1 the physical shoulder-to-wrist rest length could approach 1.14 m while the humanoid's entire reach was only 0.589 m. A long spring allowed the torso to sink and the load to fold the body toward the wall. The GLB adapter also changed the local forearm, hand, leg and chest translations, and the IK solver enlarged both links until a 1.24 m goal fit. The placeholder scaled its arm mesh. These changes stretched the skin and hid unreachable contacts. The previous interpolation covered the body and props, but free aim and candidate switches were sampled directly. The IK weight only eased activation. Once active it did not slow a new target or preserve the old elbow plane.

## Rig measurements

Three.js loaded the authored skin with 20 bones and 12,426 vertices. Bind rotations are identity, Y points up and local +Z points forward. The left side uses positive X. Coordinates below are in metres in the original root space, with the right side mirroring X.

| Joint | Left X | Y | Z |
| --- | ---: | ---: | ---: |
| Shoulder parent | 0.105 | 0.993 | 0 |
| Upper arm pivot | 0.279 | 0.980 | 0 |
| Elbow | 0.414 | 0.793 | −0.012 |
| Wrist | 0.528 | 0.589 | 0.036 |
| Palm socket | 0.586 | 0.489 | 0.064 |

The 0.231136 m upper arm points along approximately (0.136, −0.187, −0.012) in its parent's bind frame. The 0.238440 m forearm vector is (0.113, −0.204, 0.048). The socket extends another 0.119654 m. Neither link follows a single cardinal axis. The arm and forearm have 207 and 233 fractional weight entries per side. Altering bone offsets displaces these blended vertices. Only the pelvis has position tracks in Idle, Walk and Run.

The new adapter solves in shoulder-local space using the measured link vectors. It includes the socket in the distal link and keeps elbow flexion between 0.12 and 2.43 radians in the IK solve. The preferred outward pole follows the previous bend plane with a 7.5 rad/s swivel cap. Side and rear limits protect the torso. On a high locked contact the authored clavicle rotates up to about 31° at up to 2.8 rad/s. The skin uses rotations for the limb segments during physical motion too. The pelvis retains its existing physical alignment. No bone or mesh is lengthened to bridge contact gaps.

Free targets are sampled relative to the player on 60 Hz steps and interpolated using the body render fraction. Each shoulder has its own damped reach drive with a 3.6 m/s speed cap and 52 m/s² acceleration cap, substeps up to 1/120 s and a 140 ms blend. Settled grips chase the actual interpolated contact at bounded speed. The speed and acceleration figures describe the shoulder-local free-reach drive. They do not cap world-space motion from the player's body or collision impulses.

## Active body and gripping

[Architecture](ARCHITECTURE.md) describes all eight states and their controller handoffs. Hanging uses the existing 11-body Rapier model and a 65 kg mass distribution. The torso gains are 150 and 15 with a 77 N·m torque limit. Pelvic gains are 92 and 9 with a 36 N·m limit. A 34 N·m neck torque cap counters the tendency of the head to tip over its support. A supported arm braces toward a 0.54 m span, preserving the required vertical separation at a high catch. Arm loads still ramp over 0.13 s and share a 780 N per-hand and 1,320 N overall budget. WASD steering is bounded and applied by mass to the pelvis and torso. Near a lip the controller brakes inward motion within 0.49 m to preserve space for the checked capsule route. Knockdown disables the elbow and knee drives and active torso balance while retaining joint limits and passive resistance.

The jointed climb now tries 0.36, 0.28, 0.20 and 0.10 m rises. The previous 0.54 m suggestion left the wrist about 0.10 m short during some alternating pulls. An upward clearance probe 0.24 m in front of the wall checks the forearm approach from 0.30 m below the hold to 0.06 m above. If a beam blocks the higher positions, the free hand can brace at the same height or 0.10 m below its partner. This still requires reach and visibility. The initial lock tolerance is 0.075 m. A subsequent wrist must arrive within 0.055 m at up to 2.3 m/s. A failed seek only clears the pending hand. After a fall, when a limb blocks recovery for more than 1.25 seconds, the player may step up to 0.24 m toward a nearby standing space. The solver rechecks floor, capsule clearance and the path from the pelvis throughout the recovery blend.

Ordinary orbit leaves grip positions fixed. Shift-drag down and up continue to control the actual body. Movable props cannot supply body support. The GLB's static bind profile guides manual lift springs and the near face of an F-carried object. Both use the existing physical forces and motion limits. No animated hand drives a rigid body. Blocked or incompatible contact geometry can leave a visible gap. The developer HUD reports the state, shoulder, elbow or reach limit and out-of-range distance for each side. A valid grip survives that limitation.

## Public flow

The root route shows Play and Settings over the actual Bulalo scene, with a posed humanoid and an original title graphic. The menu renders the 3D scene once per required refresh. CSS handles subtle motion. Play acquires mouse capture and starts the integrated scene. Esc pauses after safety cleanup. Resume continues and Return to main menu restores the player and props. The arena, renderer and loaded assets are reused.

Sensitivity (30–200%), camera Y inversion and Auto, Low or High graphics persist locally when storage is available. Low uses a 0.65 resolution multiplier and disables shadows. High uses the full capped pixel ratio. Auto retains the existing adaptive renderer. Fullscreen appears only on supported browsers. The controls reference is expandable. No volume sliders are shown because there is no connected audio mix. See [Controls](CONTROLS.md) for the development routes. Production ignores scene and debug flags.

## Validation and tradeoffs

- All 32 Node tests passed with `node --test tests/*.test.mjs`. Four 1F tests exercise rapid aiming, physical states, delayed terrace entry and alternating grips after free-look pauses. The prior palm-fit test expected an unreachable pose to fit within 5 mm. Its contact fixtures now sit inside the measured workspace and still require the original tolerance. A separate test checks the original distant left target, a visible limit reason and unchanged lengths.
- The rapid sweep showed zero change in the tested local offsets, 3.60 m/s maximum commanded speed, 52.0 m/s² maximum commanded acceleration and a maximum frame-to-frame elbow displacement of 39.5 mm. The largest palm step was 88.0 mm in the 60 Hz stress test, including changes in joint rotations and animation blend. The measurements cover only the sampled poses.
- The state sequence reached all eight states across the suite. The one- and two-hand test reached 20.4° maximum measured torso or pelvis tilt and 30.5° maximum head tilt. Its joint gap peaked at 30.8 mm across the complete sequence including falls and recovery. The separate Bahay climb peaked at 10.9 mm joint error and 1.8 mm wrist joint error. The settled post-pull glove error in that fixture was 4.9 mm. One high neutral grip in Chrome still showed about 75 mm of visual separation before pulling. The glove reached the anchor after pulling.
- Supplementary Rapier sweeps recovered at six counter-adjacent fall positions. Before the clearance check the free wrist missed in three of eight timings on the fifth attempt under the Bahay roof. After the change all five successive grips locked for each delay of 3, 7, 12, 18, 25, 35, 46 and 65 physics ticks. The fifth grip braced lower under the obstruction. It did not guarantee additional height.
- Chrome retained one fixed grip from −86.37° to +86.37° pitch, with 0 N of pull aid without Shift. Shift-drag raised the body reference about 0.46 m and lowering returned it about 0.45 m. An independent right-hand run raised it 0.42 m. In the final Chrome climb all five transfers locked without a retry. The body reference reached 0.71, 1.07, 1.45, 1.79 and 1.90 m. The delayed terrace test retained two grips, stayed off the ledge during free-look and stood on the 0.401 m deck after the intentional drag.
- Browser gameplay runs also exercised walking, sprinting, jumping, independent reaches, one-hand crate lifting, two-hand table lifting, heavy resistance with one hand, manual release, F exclusion, F pickup and drop, charge and release, pointer lock loss, and K knockdown and recovery. Temporary browser fixtures placed the player at known test locations and sampled controller and rig data through the running app. Some checks used synthesized relative mouse events. The right-only case used browser pointer moves.
- The repeatable menu browser suite passed against development and production. It checks the eight GLBs, public actions, 960 × 540, 1024 × 768, 1280 × 720 and 1366 × 768 layouts, controls reference, fullscreen, quality, settings persistence, pause, resume, return and replay. Development tested all four scene routes. With inversion and sensitivity at 200%, 50 px on both axes produced −0.25 rad yaw and +14.324° pitch. Production ignored debug flags. No console or page errors were recorded on successful runs. SwiftShader emitted GPU readback warnings.
- Run the browser suite with a running Vite server and installed Chrome plus a resolvable `playwright-core` (or its parent modules directory on `NODE_PATH`). Use `node tests/menu.browser.mjs`. Override `BRAWL_URL` for another local server and add `--production` when running against Vite preview. The project dependencies and lockfile are unchanged.
- Strict TypeScript and the production build passed using `npx.cmd tsc --noEmit --strict` and `npm.cmd run build`. Vite retained its large chunk warning. Main JS was 5.04 MB minified or 1.85 MB gzip.

## Performance and outstanding checks

Two short warmed Chrome samples at 700 × 480 used SwiftShader and the adaptive 489 px wide render buffer. Public gameplay averaged 9.8 and 10.1 FPS, with median intervals of 102.8 and 96.8 ms and p95 of 121.0 and 108.9 ms. Both were lower than the historical 1E.1 sample of 11.2 FPS. These runs cannot isolate the cause or estimate hardware GPU performance. Below 10 FPS the existing six-step catch-up cap can slow simulation time. A separate 900-step Node sample measured median / p95 of 0.25 / 0.67 ms for locomotion and 0.30 / 0.51 ms during swinging. These samples cover targeting, controller and Rapier without rendering.

The underlying physical arms are longer than the artwork. A distant or obstructed grip may show a glove gap. Low or awkward grips may require a second attempt at a higher hold. The development readout distinguishes a pending reach from a locked wrist. A recovery still waits if no supported, clear standing position exists. The animation tests establish bounds and continuity in the sampled motions. Human comfort, skin clipping in other poses, repeated fast input on hardware and game feel remain open for playtesting.

## Exact files changed

Relative to the working tree at the start of 1F, including the existing untracked 1E files.

| Area | Files |
| --- | --- |
| Entry and loop | `index.html`, `src/core/startPlayground.ts` |
| Character | `src/characters/HybridRagdoll.ts`, `src/characters/PlayerController.ts` |
| Animation | `src/animation/HumanoidRig.ts`, `src/animation/PlaceholderRig.ts`, new `src/animation/ArmReach.ts` |
| Interaction | `src/interactions/StickyHands.ts`, `src/interactions/PropTargeting.ts`, `src/interactions/PropCarry.ts` |
| View and UI | `src/rendering/PlaygroundView.ts`, `src/ui/PlaygroundHud.ts`, new `src/ui/MainMenu.ts`, new `src/ui/menu.css`, new `public/brawl-title.svg` |
| Tests | `tests/arena.test.mjs`, new `tests/menu.browser.mjs` |
| Documentation | `docs/ARCHITECTURE.md`, `docs/CONTROLS.md`, new `docs/MILESTONE-1F.md` |

## Human QA checklist

- [ ] At 1366 × 768 and a larger desktop size, verify the title, two primary buttons, keyboard focus, hover feedback and settings panel. Change quality, invert Y and sensitivity, reload, and confirm their effects. Try fullscreen and inspect the controls reference.
- [ ] Play in Bulalo. Walk, sprint, jump and turn. Look for foot sliding, abrupt arm returns, head tilt and discomfort at the camera limits. Escape, resume, return to the menu and play again.
- [ ] In open space alternate LMB and RMB, then hold both. Sweep across the torso, rapidly reverse yaw and pitch, then release one button. Watch elbow direction, arm thickness and glove lag.
- [ ] In `/?scene=bulalo`, approach the Bahay wall near X 4.65, Z −7 facing +X. Aim up about 38°. Hold one grip for several seconds, orbit freely and check zero pull aid. Repeat with the other hand and both. Inspect the glove and shoulder from the side.
- [ ] Use WASD to swing. Shift-drag down and up repeatedly. Alternate higher grips at least five times and try a non-ledge wall. Wait at the terrace lip while pressing forward, then intentionally pull onto it. Test blocked headroom too.
- [ ] Release the last grip in midair. Use K in the developer scene near open floor and counter edges. Verify a limp fall, no stretched limbs, no wall penetration and a clear recovery into walking.
- [ ] Lift the cup, chair and crate. Drag the table, pot and jug, then lift with both hands. Turn quickly, repeat grabs and try F with occupied hands. Test F pickup, drop, full charge, release and cancellation on loss of pointer lock.
- [ ] Compare frame pacing and input response on a gaming GPU. Check for mesh clipping, sticking, excessive wobble and visual contact gaps under load. Record the route, grip side and camera direction for any failing pose.
