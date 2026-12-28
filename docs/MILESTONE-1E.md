# Milestone 1E gameplay integration

Run `npm run dev` at the repository root. The Vite entry remains `index.html` → `src/main.ts` → `src/core/startPlayground.ts`. Select a scene on the development capture screen or add a query to the local URL.

| Query | Character | Movement and suspension |
| --- | --- | --- |
| None | Placeholder | Original course, capsule and cable hang |
| `?hybrid=1` | Placeholder | Original development prototype with jointed suspension |
| `?character=base&hybrid=1` | Base humanoid | Jointed prototype on the course in development |
| `?scene=bulalo` | Base humanoid | Blockout, six movable objects, jointed suspension |
| `?scene=bulalo&hybrid=0` | Base humanoid | Blockout using capsule and cable hang |
| `?scene=bulalo&character=placeholder` | Placeholder | Blockout with the fallback rig |

The arena is selectable by URL in preview builds. Developer links, diagnostics and the K impact test are development-only. The original playground does not request any GLBs.

## Assets and mapping

[Character handoff](../assets-source/characters/base_humanoid/handoff/README.md) and [blockout handoff](../assets-source/environments/bulalo_breakdown/blockout/README.md) describe the source exports. Vite resolves literal asset URLs from `apps/client/public/assets`. A lazy module owns GLTFLoader and a per-load promise cache. The furnished map and unselected props stay out of the build.

- The 1.8 m character has a floor origin, +Y up, +Z forward and +X on the character's left. The 24,364-triangle mesh uses one material with no texture images. The skin and skeleton share the original scene. The 20 joints, hierarchy, left/right signs and two palm sockets are checked at load. An incompatible character selects the placeholder.
- Physics owns translation, grounding and heading. Idle, Walk and Run mix before physical poses and hand IK. A Walk cycle covers 0.68 m, Run covers 1.90 m. The 3.8 m/s controller uses Run, with faster playback at 5.8 m/s. Jump uses a procedural leg tuck. There is no separate sprint, jump or impact clip.
- The artist's pelvis is at 0.567 m and shoulders at about 0.98 m. Prototype references are at 0.78 and 1.26 m. Each visual arm including the glove socket is about 0.59 m long in the bind pose. A physical arm has two 0.57 m segments. The adapter blends the interpolated pelvis, torso, head and eight limb segments into the skin, then solves two-link arms to the authored palm sockets. The visual workspace is capped at 1.24 m. Stretch and occasional contact mismatch are expected. No skin transforms feed back into physics.
- The blockout has 48 mesh batches, 79,365 triangles, 12 materials and eight images. Bounds are X ±10 m, Y −1.29 to 8.62 m, Z −9 to 11.2 m. World-space triangle buffers form 28 fixed colliders with internal edge handling. Decoration, water effects and decals have no support. The road uses the visible top at Y 0. The terrace has two ramps and a 0.40 m deck. No artificial stairs, barriers, traffic or canal effects were added. The four authored starts are validated by floor and capsule queries. The first clear start is used for spawn and reset.

### Dynamic registry

| Prop | Marker | kg | Collision |
| --- | --- | ---: | --- |
| Dining table | Table_05 | 38 | Slab and four legs |
| Baso | baso_01 | 0.25 | Cylinder on the table |
| Monobloc | Chair_01_A | 4 | Lower box and backrest |
| Plastic crate | plastic_crate_05 | 6 | Box |
| Kaldero | kaldero_01 | 18 | Cylinder excluding handles |
| Water jug | blue_jug_01 | 21 | Cylinder excluding handle |

These are gameplay tuning values. Visual bounds determine shape dimensions. Each body uses its marker transform once, CCD, 0.55 friction, 0.015 restitution and 0.45 angular damping. Rapier derives inertia from the shape masses. The table splits mass 60% to the slab and 10% per leg. The chair uses 72% lower and 28% back. A carry sweep tests all pieces. When driving, objects below 5% of load mass can ride on top through normal contact. Throw clearance still checks all objects. A cup in the release path can cause a safe drop.

## Authority and controls

- The fixed step is 60 Hz, capped at six catch-up steps per rendered frame. The capsule owns normal movement. Jointed hangs and impacts disable it. A clear recovery or deck route returns authority to the capsule. The original cable solver remains available in comparison mode.
- StickyHands owns each mouse button. Acquisition takes 0.15 s and checks 1.20 m reach from the shoulder, or 1.114 m from the physical shoulder during suspension. A steep downward reach dips the standing shoulder by up to 0.10 m. Both shoulder and eye need line of sight. Grouped geometry can occlude its own faces. Flat floors are excluded from new surface contacts. The face normal, fixed status and collision profile determine suitability. An existing wrist joint remains authoritative if a straight ray briefly clips trim. A low straight arm can bend and sweep out to its own side. The pending timeout extends from 1.4 to 2.0 s only once the wrist has closed over 0.55 m and the shoulder remains within the 1.14 m arm span. Lock still requires a physical approach within 55 mm at no more than 2.3 m/s after entry. The initial aligned handoff uses 75 mm.
- Look down to reel in and up to lower. Reaches toward higher points use the surface plane and a fresh contact check. A grip farther up transfers body weight. Gravity, arm tension and contact constraints drive the ascent. One and two hands have 780 and 1,320 N budgets, with 0.55 and 0.92 m/s reel speeds. A deck transfer needs both hands near the lip, forward intent, a downward aim, clear upward and crosswise capsule sweeps, and support at the landing.
- Mouse orbit is independent of held contacts. Free hands use a shoulder-limited aim. The character follows fixed contact points or the load bearing. Manual prop contacts are body-local. Manual drive is bounded to 145 N per single grip, 220 N combined normally and up to 1,050 N during paired lift, with 16 m/s² object acceleration, 40 rad/s² angular acceleration and 100 N total player reaction. Grounded movement uses an assisted kinematic reaction. The suspended controller transfers a capped impulse to the active dynamic body.
- F reserves both free hands. Tap to pick up or drop. Hold from 0.2 to 1.5 s and release for a charged throw. Capture loss releases manual grips and pauses F aiming and charge under the existing persistent carry policy. Knockdown and reset clear ownership. The camera accepts ±87° input. A swept boom shortens near walls and flattens beneath ceilings without changing hand aim.

## Validation record

- The Node suite passed all 24 tests, including ten new integration cases. Strict TypeScript and the Vite production build passed. The build retains a large-chunk warning. The main bundle is 5.02 MB, 1.85 MB gzip. The model loader is a separate 56 kB chunk. The selected map, character and six prop GLBs total roughly 16.01 MB before HTTP compression.
- The Bahay side-wall run at 60 Hz measured feet-reference heights of 0.279, 0.820, 1.325 and 1.531 m. Both wrist constraints survived 90 consecutive steps of yaw rotation. Maximum wrist error was 2.19 mm and maximum articulation error was 11.74 mm. The sampled glove socket missed the one-hand anchor by 0.06 mm. These measurements apply to this specific scenario. A separate timing sweep varied first-hand hold time and the upward aim delay across 35 combinations. Six pending wrists timed out in an intermediate version. All 35 second-hand reaches locked after tuning the side sweep. A pending arm can still miss if the body swings out of range. Release and re-aim that hand while keeping the other grip.
- A separate inclined mid-face fixture reached 0.391 m of elevation. The real terrace ramp held a wrist and the lower terrace accepted a swept transfer. The crate stress case peaked at 3.39 m/s with 96 N player reaction. Comparable charged throws of a clear table and chair measured 5.43 and 10.93 m/s. With the cup blocking the release, the table dropped safely.
- The packed character validator passed its steady gait checks. The handoff's distance-matched straight-line replay still exceeds 0.5 mm at the sole edge on +X and −X, with worst offsets of 0.652 and 0.522 mm. This validator measures replay independently of the rendered blend.
- Chrome exercised walk, sprint, jump, aim, individual buttons, two-hand grip, load swing, F interaction, recovery, wall and ramp contacts, free-look, releases and climbing. The original jointed course reached a feet height of 3.425 m on its 3.4 m deck. In the final arena pass, the first pull and three alternating reaches gave 0.279, 0.822, 1.280 and 1.776 m without retry. A separate ledge check landed at 0.401 m. Across that browser climb, fall and transfer, the maximum wrist error was 2.15 mm, maximum joint error 56.85 mm and maximum pelvis speed 5.85 m/s. No uncaught exceptions or console errors were observed. A malformed character response selected the placeholder. Preview fetched all eight hashed GLBs with HTTP 200 and excluded the debug overlay and test knockdown control.
- The headless Chrome renderer was SwiftShader at a 700 × 480 viewport. A short stationary sample after warm-up recorded 19.2 FPS on the placeholder course, 14.8 with the humanoid and hybrid enabled, and 9.0 in the arena. Median / 95th percentile frame intervals were 54.4 / 60.5, 66.6 / 78.6 and 108.9 / 121.0 ms. The original full-resolution arena trial averaged 3.8 FPS. The arena disables multisample antialiasing and drops the render ratio to 70% below 22 FPS, restoring it above 52 FPS. The HUD stays at native resolution. Below 10 FPS the six-step cap can slow simulated time. These figures do not estimate target GPU performance.

### Remaining work

Visual feel, foot sliding on turns, glove stretch, contact with trim, close-camera views and frame pacing need human review. Dense structural meshes can contain small contact features. The chair base and round containers are simplified collision proxies. Only clear, sufficiently deep decks on the contacted structural batch qualify. Unloaded props and the furnished preview are intentionally excluded. Future work should start with hardware profiling and character-team review of arm lengths, gait transitions and a dedicated sprint clip before expanding the asset set.


## Reproduction and visual review

Run the validation commands from the project root with Node 24.

```powershell
node --test tests/*.test.mjs
node tools/character-validator/check-gait.mjs --handoff --require-match
npx.cmd tsc --noEmit --strict
npm.cmd run build
npm.cmd run preview
```

The integration tests use the real packed geometry, skins, markers, clips and Rapier bodies. Node substitutes an image decoder stub. Browser runs check image loading, skinned rendering, real input handling and the production asset URLs. Browser results used local Chrome automation with pointer lock, mouse buttons, keyboard input, injected relative mouse motion and controlled starting positions for individual fixtures.

### Manual review checklist

- [ ] Compare the original course with the hybrid course and the GLB version. Check guard pose, turns, 3.8 m/s gait, 5.8 m/s sprint, jump and foot placement.
- [ ] In the arena, face +X from approximately X 4.65, Z −7, along the side of Bahay. Aim up around 38°, grip one hand and look down. Re-aim up, acquire the second hand, then pull down. Alternate hands. Check the glove contact, elbow bend, leg swing and overhead camera under the awning.
- [ ] Swing using A and D. Orbit with either and both buttons pressed. Release one and then the other. Test K during a carry, and check the transition back to walking.
- [ ] Face −X at X −5.6, Z 3.2 and aim down about 72° for the terrace ramp. At X −5.9, Z 0, aim down about 61°, grip the edge with both hands and press W for the clear lower deck.
- [ ] At the crate near X 6.59, Z 3.14 test a one-hand lift, two hands, and a blocked F takeover. Try the dining table near X −4, Z −2.1. Compare it with the chair at X −4.15, Z 0.67. Test a drop, a blocked throw and a charged throw into open space.
- [ ] Check the terrace rails, alley, counter and road for visual gaps and camera occlusion. Repeat on the target GPU at native resolution and compare frame pacing and input feel.

## File inventory

| New file | Responsibility |
| --- | --- |
| `src/animation/HumanoidRig.ts` | Handoff verification, gait, joint mapping and visual IK |
| `src/core/loadModels.ts` | Lazy scene loading, caching and character fallback |
| `src/physics/BulaloArena.ts` | Asset registry, placement, shapes and spawn clearance |
| `tests/arena.test.mjs` | Asset and physics regression scenarios |
| `docs/MILESTONE-1E.md` | Integration, controls, measurements and visual checklist |

| Modified file | Responsibility |
| --- | --- |
| `src/core/startPlayground.ts` | Scene selection, fixed-step wiring, handoff and teardown |
| `src/physics/playgroundPhysics.ts` | Shared world setup and fixed structural profiles |
| `src/characters/PlayerController.ts` | Spawn, active body, load reaction, compound impacts and reset |
| `src/characters/HybridRagdoll.ts` | Incline pulling and free-wrist approach |
| `src/characters/LedgeStep.ts` | Local deck validation |
| `src/interactions/PropTargeting.ts` | Compound contacts, visibility checks, local surface and lip probes |
| `src/interactions/StickyHands.ts` | Independent aim, manual load steering, support ownership and force caps |
| `src/interactions/PropCarry.ts` | Compound sweeps and sliding carry goals |
| `src/camera/OrbitCamera.ts` | Obstruction and overhead clearance |
| `src/rendering/HybridRagdollView.ts` | Interpolated body pose access |
| `src/rendering/PlaygroundView.ts` | GLB rendering, adaptive resolution and resource disposal |
| `src/ui/PlaygroundHud.ts` | Scene selection and diagnostic readouts |
| `src/playground.css` | Development selector and responsive diagnostic layout |
