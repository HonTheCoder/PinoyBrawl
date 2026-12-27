# Physics Playground architecture

The root Vite app loads the playground through `src/main.ts`. The playground runs locally in a desktop browser.

## Character layers

1. **Core controller** — Rapier resolves movement and contact for a position-based kinematic capsule. The controller owns acceleration, facing, grounding and jumping. Gravity drives dynamic props and is integrated for the kinematic player. The world runs at a fixed 60 Hz. The main loop limits catch-up after stalls and interpolates render transforms between steps.
2. **Animated skeleton** — The placeholder is a hierarchy of Three.js groups with procedural movement on the hips, torso, head and limbs. It follows the controller's interpolated feet position and heading. The camera follows the same position and maintains its own mouse-driven orbit. A Rapier sphere cast shortens the orbit around geometry.
3. **Dynamic hybrid ragdoll** — Reserved for a later milestone. A future ragdoll can consume the animated pose and controller momentum and return a recovery transform before normal movement resumes.

World, player and prop colliders have separate interaction groups. Static geometry and dynamic props participate in character and camera queries. The player's own capsule is excluded from the camera query.

## Physics-assisted sticky hands

Each hand acquires a prop or an explicitly registered static surface within 1.2 m of its shoulder. Acquisition uses camera aim and unobstructed paths from the hand and eye. After 0.15 s on the same candidate, the grip stores a prop-local point or a fixed world-space anchor. These points stay latched while the corresponding button is held, including when movement exceeds acquisition reach. Outward walking resistance ramps from 1.2 m to 1.72 m for props, or to 1.55 m for an obstructed surface grip.

An obstructed grip applies no force or support and keeps its contact point. It resumes when the path clears. Invalid targets, reset, input interruption, or a critical physics failure can release a grip. The HUD shows the reason. Forced safety releases require a fresh press and a 0.5 s cooldown.

Holding either mouse button turns the character toward the camera aim along the shortest yaw arc. The yaw cap is 5 rad/s for manual aiming and 2.8 rad/s toward an anchored wall face. Camera-relative WASD is independent of body facing. A Rapier ray stops empty-hand reach short of solids. With a prop grip attached, camera yaw rotates its goal around the player and camera pitch raises or lowers it. The solver damps against actual rigid-body point velocity. Rapier resolves collisions using the resulting body motion.

The hands keep separate contact anchors. Two hands on one body share its load and one force and torque budget. A lift adds weight support and moves the impulse application point toward the center of mass, leaving the visual hand on the surface. A horizontal reaction of up to 100 N feeds collision-resolved player movement, corresponding to at most 0.5 m/s of additional horizontal movement. Releasing either hand applies no extra impulse. The carry reservation masks the manual hands, and manual targeting excludes the F-carried prop. Both systems apply their impulses through the same prop physics helper.

Manual settings are in `src/interactions/stickyTuning.ts`.

| Setting | Initial tuning |
| --- | --- |
| Empty reach | 0.86 m, with 0.045 m clearance at a solid |
| Grip reach and timing | 1.2 m per hand, 0.15 s acquisition, 0.5 s forced-release cooldown |
| Manual goal | 0.76 m initial resting reach, 0.85 m elevation gain plus up to 0.45 m lift offset |
| Lift assist | Ramps over aim Y 0.015–0.145, offsets up to 92% of weight, reduces the force lever by up to 90% |
| Spring | 420 N/m, damping ratio 0.75 against the hand's share of the mass |
| Force | 145 N per hand and 220 N combined during ordinary dragging. Two hands lifting one carryable prop use up to its mass × (gravity + lift acceleration), capped at 1,050 N. Lift acceleration tapers from 4.5 m/s² at 12 kg to 1.95 m/s² at 58 kg. |
| Body and torque caps | 16 m/s² force-to-mass limit, 65 N·m per hand, 85 N·m summed on one prop, also bounded by the prop's smallest principal inertia times 40 rad/s² |
| Goal rates | Light 4.2 rad/s and 3.2 m/s, medium 3.2 rad/s and 2.5 m/s, heavy 2.2 rad/s and 1.8 m/s |
| Load handling | Two-hand carrying accepts registered dynamic props up to 75 kg unless marked non-carryable. Two-hand acceleration and turning taper by up to 42% from 25 to 75 kg. |

The pose layer blends each arm toward its independent empty reach, grip socket, or carry socket over the existing procedural animation. The targeting interface publishes world points and prop-local anchors for a future GLB hand IK or ragdoll adapter. A future ragdoll can invalidate the ownership states before taking control of the pose and body motion.

Active reaches are solved in torso-local shoulder space. The placeholder limits inward yaw to 11°, outward yaw to 87°, pitch to 84° down and 74° up, and extension to 0.12–1.12 m. Relative hand height is limited to 0.96 m above and 0.90 m below the shoulder. An 8° soft zone eases the joint into its limits. Rotation uses 15 s⁻¹ damping and an 8 rad/s angular rate cap, and extension uses 18 s⁻¹ damping. The signed outward yaw and length limit keep the hands on their respective sides. A future GLB adapter can apply these bounds before solving elbows and wrists.

The procedural rig damps hip shift, head and torso follow-through at 6–10 s⁻¹. Heavy loads can lower the hips by up to 0.045 m and add 0.10 rad of torso lean. Climbing adds a damped knee tuck. While suspended, the legs use two damped visual pendulums driven by the body’s collision-resolved fore-aft and lateral velocity. The pelvis trails lateral movement, and ground gait blends back on contact. The capsule still uses gameplay position and velocity independently of these offsets.

## Static anchors and constrained hanging

Only tagged playground colliders participate. The practice wall, ledge, railing, and step-up platform support grips. The floor, perimeter walls, and fixture posts can obstruct reach without accepting a grip. Sensors are ignored. Anchors stay at their original world positions until released. A second hand can acquire a nearby point on the same visible face when the first is holding a narrow lip.

The player remains kinematic. With either surface anchor active, the controller integrates gravity and camera-relative WASD momentum at 60 Hz and limits predicted shoulder motion with one or two cables. Ground snap and the walk controller’s extra push impulse are disabled while hanging. Floor contact, suspension, and standing on a ledge have distinct states. Rapier resolves the resulting capsule displacement against the environment. Actual allowed motion becomes next-step velocity. The wall-facing constraint keeps the body on the approach side of the anchor. Releasing the final hand restores locomotion and gravity using the last allowed velocity. Sprint and normal jumps resume after release.

Looking down shortens the lines to pull up. Looking up lengthens the lines to lower under gravity. Holding near level keeps their lengths. Near a wall the solver finds the cable's permitted circle in the approach plane, so the correction can lift the capsule instead of being spent on inward movement. Body facing steers toward the anchor within 0.85 rad of the approach direction, and can turn toward the grip again from the deck. Pulling is limited by per-structure ceilings and anchor height. Repeated aim cycles cannot increase those ceilings.

The step-up platform supports a separate ledge transition. With both hands in the upper 0.40 m of its forward face, look down and move toward the platform. The controller checks the upward and inward capsule sweeps and verifies deck support with a downward ray. The capsule rises outside the lip at up to 0.84 m/s, crosses at up to 1.08 m/s with 0.065 m of feet clearance, then settles onto the deck. The route accelerates and brakes at up to 3.6 m/s² and retries clearance after 0.25 s if the path is blocked. Per-tick movement still goes through Rapier. Either hand remains attached until released, and releasing both hands restores ordinary movement from the collision-resolved position.

The camera's collision sweep applies only to its view orbit. Hand aim uses raw pitch from 52° up to 76° down at 0.0025 rad per mouse pixel (about 0.143°). The upward view orbit uses 28% of aim pitch to protect floor clearance. Downward orbit follows aim to 54.4°, then uses 56% of additional pitch to preserve framing.

| Hanging setting | Initial tuning |
| --- | --- |
| Nominal body mass and support budget | 65 kg, 780 N on one hand and 1,320 N on two hands |
| Line length and pitch dead zone | 0.46–1.16 m, with shortening/lengthening starting above/below aim Y ±0.12 |
| Shortening and lowering rates | 0.55 m/s one-hand pull, 0.92 m/s two-hand pull, 0.82 m/s lowering |
| Swing | 7 m/s² camera-relative input, 3.3 m/s body speed cap |
| Damping and reel | Horizontal damping 0.32 s⁻¹ one hand or 0.58 s⁻¹ two hands, 0.7 s⁻¹ vertical damping, and a 7.2 m/s² reel acceleration cap |
| Face and height limits | Up to 0.39 m approach clearance; at least 0.68 m from anchor to feet; feet ceilings 0.95 m wall, 1.17 m ledge, 0.88 m railing, 0.78 m platform in ordinary hanging |
| Designated step-up | 1.55 m practice deck, maximum 1.62 m rise check, 0.54 m deck inset, 0.24 m standing movement radius until release |

The pull budget grows only by the amount the line actually shortens that step. The HUD reports estimated cable tension and pull assistance from the movement correction. The hanging mode exports stable hand points and collision-resolved body velocity for a future ragdoll handoff.

## Prop carry and charged throws

`PropCarry` owns one dynamic prop and a hand mask. Milestone 1C reserves both hands. A held mouse button or active mouse grip takes priority over pickup. Mouse buttons pressed during carry require a fresh press after release. Pickup reuses the Sticky Hands camera score, surface queries, and 1.2 m reach from each required shoulder. Once acquired, unavailable contacts retain their previous prop-local points. Changes in arm reach or visibility can affect the pose without dropping the prop. The HUD shows the exact reason when a carry ends.

The fixed-step carry solver acceleration-limits the yaw, shoulder-relative goal offset, and player follow velocity separately. A rapid turn tucks and lowers the goal and feeds only 30% of offset velocity into the spring. A Rapier shape sweep limits the goal near obstacles. The damped spring applies a capped impulse at the center of mass with partial gravity support, so the prop settles below the requested height, by more under a hard turn. Angular damping multiplies a bounded angular acceleration by the body's world inertia tensor. The drive has no target orientation. Wall, floor, player, and prop contacts use Rapier's actual body velocities. The walk controller's extra push impulse is disabled during F carry to avoid stacking it with the carry drive. The pose layer derives grip points from the interpolated prop and can pass them to a shared GLB rig or IK.

A tap drops with the existing body velocity. A charged release clears the hand reservation first, then shape-sweeps the launch path and applies a capped impulse through the center of mass if the path is clear. A blocked path falls back to a drop. Pointer-lock loss, focus loss, reset, invalid props, and future interruption hooks cancel charge and release without a launch impulse.

All carry and throw settings are in `src/interactions/carryTuning.ts`.

| Setting | Initial tuning |
| --- | --- |
| Carry reach and mass limit | 1.2 m per hand, up to 75 kg |
| Carry goal | 1.16 m forward, 1.23 m base height, pitch height multiplier 0.72 m, height clamped to 0.55–1.60 m. A hard turn can tuck the goal by 0.10 m and lower it by 0.13 m. |
| Hand probes | 0.1 m above the prop center of mass and 0.2 m outward from each shoulder probe |
| Carry spring and limits | Damping ratio 0.88, 1,200 N force cap, 55 N·m torque cap, and gravity support tapering from 36% at rest to 10% under a hard turn |
| Carry follow | 6.4 m/s feed-forward cap, drive brakes toward 6.8 m/s, and progressively restrains outward player movement between 1.45 and 2.15 m of separation. Contact impulses remain part of the simulation. |
| Obstruction checks | 0.025 m sweep clearance, 0.45 m throw clearance |
| Charge timing | 0.2 s minimum hold, 100% at 1.5 s total hold |
| Throw direction | Camera yaw, +0.17 rad pitch lift, final pitch clamped to −0.22–0.65 rad |
| Throw caps | 35% player velocity contribution capped at 2 m/s, 13 m/s target speed and velocity change, 350 N·s launch impulse |

| Weight | Mass | Goal yaw rate / acceleration | Goal offset speed / acceleration | Spring response / drive acceleration | Angular acceleration cap | Throw target speed |
| --- | --- | --- | --- | --- | --- | --- |
| Light | Up to 12 kg | 3.6 rad/s / 13 rad/s² | 3.0 m/s / 16 m/s² | 8 s⁻¹ / 17 m/s² | 19 rad/s² | 4–11 m/s |
| Medium | Over 12 to 32 kg | 2.8 rad/s / 9 rad/s² | 2.45 m/s / 12 m/s² | 7.3 s⁻¹ / 15 m/s² | 14 rad/s² | 3.2–8 m/s |
| Heavy | Over 32 to 75 kg | 2.05 rad/s / 6 rad/s² | 1.8 m/s / 8 m/s² | 6.7 s⁻¹ / 13 m/s² | 9 rad/s² | 2.6–5.5 m/s |

## Proposed GLB conventions

The prototype uses Three.js Y-up, one world unit per meter, local +Z visual forward and a feet-level origin centered between the feet. The placeholder is approximately 1.8 m tall. Confirm forward direction, import scale, root alignment and hand socket transforms with the character team before final rig production.

The placeholder uses independent `LeftHandAnchor` and `RightHandAnchor` groups on the animated arms. A shared GLB rig can map these sockets to hand bones for cosmetic attachments and future interactions. Bind imported clips to the visual rig under the controller root. The prototype expects controller-driven translation, so authored root motion will need to be extracted or kept in place. Keep the collider dimensions independent of meshes, socket positions and cosmetics.
