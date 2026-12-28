# Physics Playground architecture

The root Vite app loads the playground through `src/main.ts`. The playground runs locally in a desktop browser.

## Milestone 1F ownership

The public route loads Bulalo Breakdown, the base humanoid and the hybrid controller. The title is a snapshot drawn with the same scene and camera. It refreshes on resize or a settings change. Play acquires the pointer. After capture loss one fixed step processes cleanup before local suspension. Returning to the title resets the controller and the original prop transforms in the resident world. No public scene switch or debug override is read in production.

| State | Body and movement authority | Balance and pose |
| --- | --- | --- |
| GROUNDED_ACTIVE | Kinematic capsule, walk, sprint or jump | Gait mixer and active facing |
| AIRBORNE_ACTIVE | Capsule, gravity and reduced steering | Air pose |
| REACHING | Locomotion capsule for loose loads, active jointed body during a pending wrist handoff | Independent hand targets, upper body balance during a physical seek |
| ANCHORED_HANG | Supported jointed body or dynamic practice capsule, gravity and WASD | Taut arm support, torso and pelvis drives, leg bracing |
| ACTIVE_CLIMB | Same support during a reel, checked capsule route during deck transfer | Load transfer and ledge blend |
| STUMBLE | Released jointed body in free fall | Passive articulation until a clear recovery is available |
| FULL_RAGDOLL | Knockdown momentum, gravity and contacts | No steering or active balance, passive joint resistance and limits |
| RECOVERY | Jointed body until floor and capsule clearance are validated | Blend back to animation, then restore the capsule |

The controller derives the state from the same locks, mode and ledge phase that own movement. The optional arm profile is a fixed measurement of the bind pose. Contact acquisition, physics and gameplay never read animated bone transforms. The GLB adapter rotates each rigid-length bone and reports shoulder, elbow or reach limits. See [1F measurements and test procedure](MILESTONE-1F.md).

## Character layers

1. **Core controller** — Rapier resolves movement and contact for a position-based kinematic capsule. The controller owns acceleration, facing, grounding and jumping. Gravity drives dynamic props and is integrated for the kinematic player. The world runs at a fixed 60 Hz. The main loop limits catch-up after stalls and interpolates render transforms between steps.
2. **Animated skeleton** — The placeholder is a hierarchy of Three.js groups with procedural movement on the hips, torso, head and limbs. It follows the controller's interpolated feet position and heading. The camera follows the same position and maintains its own mouse-driven orbit. A Rapier sphere cast shortens the orbit around geometry.
3. **Physical hanging** — The standard playground switches to a dynamic 65 kg capsule. The hybrid prototype and Bulalo arena use the 11-body model described below. Only one controller owns the character at a time.

World, player and prop colliders have separate interaction groups. Static geometry and dynamic props participate in character and camera queries. The player's own capsule is excluded from the camera query.

## Input priority

Each fixed step processes capture changes, reset, invalidation and knockdown first. Existing suspension or recovery consumes jump and F input, including the final release step. A new mouse grip blocks pickup, and an existing F session reserves both hands. A grounded, unanchored player can sprint. WASD steers relative to camera yaw in both modes.

Only the previous step's confirmed supports that remain held and valid can spend a Shift drag. Camera pitch feeds aim separately. Releasing the final grip clears pending input, and grounding comes from contact or a checked recovery. The HUD separates active upward force above body weight from total tension. See [1E.1 measurements and QA](MILESTONE-1E.1.md).

## Physics-assisted sticky hands

Each hand acquires a prop or an explicitly registered static surface within 1.2 m of its shoulder. Acquisition uses camera aim and unobstructed paths from the hand and eye. After 0.15 s on the same candidate, the grip stores a prop-local point or a fixed world-space anchor. These points stay latched while the corresponding button is held, including when movement exceeds acquisition reach. Outward walking resistance ramps from 1.2 m to 1.72 m for props, or to 1.55 m for an obstructed surface grip.

An obstructed grip applies no force or support and keeps its contact point. It resumes when the path clears. Invalid targets, reset, input interruption, or a critical physics failure can release a grip. The HUD shows the reason. Forced safety releases require a fresh press and a 0.5 s cooldown.

Empty arms follow aim within shoulder limits. Orbit does not turn an idle character. Body heading follows travel, a load's physical bearing (up to 5 rad/s) or a supporting surface (up to 2.8 rad/s). Camera-relative WASD is independent of body facing. A Rapier ray stops empty-hand reach short of solids. With a prop grip attached, camera yaw rotates its goal around the player and camera pitch raises or lowers it. The solver damps against actual rigid-body point velocity. Rapier resolves collisions using the resulting body motion.

The hands keep separate contact anchors. Two hands on one body share its load and one force and torque budget. A lift adds weight support and moves the impulse application point toward the center of mass, leaving the visual hand on the surface. A horizontal reaction of up to 100 N feeds collision-resolved player movement, corresponding to at most 0.5 m/s of additional horizontal movement. Releasing either hand applies no extra impulse. The carry reservation masks the manual hands, and manual targeting excludes the F-carried prop. Both systems apply their impulses through the same prop physics helper.

Manual settings are in `src/interactions/stickyTuning.ts`.

| Setting | Initial tuning |
| --- | --- |
| Empty reach | 0.86 m, with 0.045 m clearance at a solid |
| Grip reach and timing | 1.2 m per hand, 0.15 s acquisition, 0.5 s forced-release cooldown |
| Manual goal | 0.76 m initial resting reach, 0.85 m elevation gain plus up to 0.45 m lift offset |
| Lift assist | Ramps over aim Y 0.015–0.145, offsets up to 92% of weight, reduces the force lever by up to 96% |
| Spring | 420 N/m, damping ratio 0.75 against the hand's share of the mass |
| Force | 145 N per hand for ordinary loads. When weight exceeds that budget, a single grip scales toward 220 N at 38 kg with at most 55% directed upward. The shared drag limit is 220 N. Paired lift uses up to mass × (gravity + lift acceleration), capped at 1,050 N. Lift acceleration tapers from 5.1 m/s² at 12 kg to 1.95 m/s² at 38 kg. |
| Body and torque caps | 16 m/s² force-to-mass limit, 65 N·m per hand, 85 N·m summed on one prop, also bounded by the prop's smallest principal inertia times 40 rad/s². Torques adding spin taper away from 3 to 6 rad/s. |
| Goal rates | Light 3.6 rad/s and 3 m/s, medium 2.8 rad/s and 2.45 m/s, heavy 2.05 rad/s and 1.8 m/s |
| Load handling | Two-hand carrying accepts registered dynamic props up to 75 kg unless marked non-carryable. Two-hand acceleration and turning taper by up to 42% from 25 to 75 kg. |

The pose layer blends each arm toward its independent empty reach, grip socket, or carry socket over the existing procedural animation. The targeting interface publishes world points and prop-local anchors for a future GLB hand IK or ragdoll adapter. A future ragdoll can invalidate the ownership states before taking control of the pose and body motion.

Active reaches are solved in torso-local shoulder space. The placeholder limits inward yaw to 11°, outward yaw to 87°, pitch to 84° down and 74° up, and extension to 0.12–1.12 m. Relative hand height is limited to 0.96 m above and 0.90 m below the shoulder. An 8° soft zone eases the joint into its limits. Rotation uses 15 s⁻¹ damping and an 8 rad/s angular rate cap, and extension uses 18 s⁻¹ damping. The signed outward yaw and length limit keep the hands on their respective sides. A future GLB adapter can apply these bounds before solving elbows and wrists.

The procedural rig damps hip shift, head and torso follow-through. Heavy loads can lower the hips by up to 0.045 m and add 0.10 rad of torso lean. Climbing adds a damped knee tuck. While suspended, the legs use two damped visual pendulums driven by the capsule's collision-resolved movement. The pelvis trails lateral movement and shifts up to 0.036 m toward the loaded hand. Cable load difference progressively rolls the torso by up to 0.09 rad. The head reacts to body acceleration and the pose blends back into ground gait on contact.

## Static anchors and constrained hanging

Only tagged playground colliders participate. The practice wall, ledge, railing, step-up platform, and climbing block support grips. The floor, perimeter walls, and fixture posts can obstruct reach without accepting a grip. Sensors are ignored. Each anchor stays at its original world position until the corresponding hand releases. On a climbable wall face, an upward aim with one hand free prefers clear direct hits above the supporting grip. If the camera ray misses or hits low, the hand can probe higher on the same face in 0.54, 0.36, and 0.20 m steps. Near a walkable lip it can also aim just below the top. Every assist checks shoulder reach and both shoulder and eye visibility.

The same capsule switches from position-based kinematic locomotion to a locked-upright dynamic body with at least one usable surface anchor. Rapier gravity, contacts, and continuous collision detection own its motion. Ground snap and character-controller push assistance are idle during the dynamic phase. Cable tension is a unilateral spring-damper and shares a 780 N single-hand or 1,320 N two-hand budget. WASD applies separate bounded steering. Floor bracing uses low contact friction. Releasing the final grip or entering the checked ledge route returns the capsule to kinematic ownership with its actual position and velocity.

Mouse deltas always orbit the camera. A held Shift key and a solver-confirmed fixed grip also route vertical deltas into a signed reel command. A downward stroke shortens the target and an upward stroke pays out line. Shift release, lost support, reset or lost capture clears the command. Gravity, contacts and passive tension still act at rest. Near the wall the force is redirected toward its clearance plane. On a climbable face, the highest hand sets the current braking height, up to the fixed height limit of the structure. Each climbing cable can take up to 780 N within the shared 1,320 N budget. Between 0.14 and 0.40 m of height difference, gravity compensation shifts progressively toward the upper grip. The lower grip stays attached and can catch a fall once its shoulder drops below it. Briefly take one hand off and anchor it higher to continue gaining height.

Any tagged surface with a configured standing height can offer a ledge transition. The step-up platform and climbing block both use it. With both hands in the upper 0.40 m of the same face, move toward the surface and initiate a Shift-drag down. Once started, the checked transfer continues while a hand remains attached. The controller checks the upward and inward capsule sweeps and verifies deck support with a downward ray. The capsule rises outside the lip at up to 0.84 m/s, crosses at up to 1.08 m/s with 0.065 m of feet clearance, then settles onto the deck. The route accelerates and brakes at up to 3.6 m/s² and retries clearance after 0.25 s if the path is blocked. Per-tick movement still goes through Rapier. Either hand remains attached until released, and releasing both hands restores ordinary movement from the collision-resolved position.

Hand aim and view pitch both reach 87° up or down at 0.0025 rad per mouse pixel (about 0.143°). The camera sphere sweep shortens the boom at the floor, walls, and overhead geometry while keeping the aim direction unchanged.

| Hanging setting | Initial tuning |
| --- | --- |
| Nominal body mass and support budget | 65 kg, 780 N on one hand and 1,320 N on two hands |
| Cable length and input | 0.41–1.16 m. The input budget allows 210 px per second of reel input, capped at 1.5 s, with a 90 ms ramp. Response fades in between 0.12 and 0.70 command magnitude. |
| Shortening and lowering rates | 0.55 m/s one-hand pull, 0.92 m/s two-hand pull, 0.82 m/s lowering |
| Swing | 7 m/s² camera-relative input, with extra braking above 3.3 m/s |
| Damping and reel | Horizontal damping 0.32 s⁻¹ one hand or 0.58 s⁻¹ two hands, 0.7 s⁻¹ vertical damping, and a 7.2 m/s² reel acceleration cap |
| Face and height limits | 0.39 m approach clearance and a 0.23 m ceiling braking band. Feet ceilings are also limited by anchor height. |
| Ledge traversal | 1.55 m and 3.40 m practice decks, maximum 1.75 m checked rise, 0.54 m deck inset, 0.24 m standing movement radius until release |

The HUD identifies dynamic or kinematic ownership and reports bounded cable tension and pull assistance. Suspended leg animation reacts to measured body velocity and acceleration. A future GLB rig can reuse the fixed anchors, constrained shoulder pose and world-space velocity for jointed limbs and ragdoll transitions.

## Milestone 1D jointed playground prototype

Use `?hybrid=1` on the development server to compare the prototype with the standard playground. Standing, walking, sprinting, jumping, prop grips, and F carry use the approved capsule and procedural animation. On wall hang or knockdown, the capsule is disabled before the next physics step. The 11-body humanoid uses the same Rapier world at 60 Hz. When the player stands again, the humanoid is disabled before the capsule resumes. The camera follows the interpolated pelvis reference during physics ownership and uses the same obstruction checks and pitch limits.

The 65 kg body distributes mass across the pelvis (15 kg), torso (22 kg), head (4 kg), upper arms (3 kg each), forearms (2 kg each), thighs (5 kg each), and shins (2 kg each). Spherical joints connect the spine, neck, hips, and shoulders. Elbows and knees are revolute joints with limited flexion. Hip, spine, neck, and shoulder posture uses bounded angular impulses. The body uses eight extra solver iterations. The colliders contact the environment and props, with self-contact filtered out. This keeps the single humanoid from fighting its own colliders during tightly folded poses.

Each wrist reaches a fixed world-space grip using bounded wrist and elbow impulses. The wrist socket sits 0.045 m out from the palm contact so the forearm collider has room along the face. A spherical world joint establishes support within 0.055 m of the socket. Pull force ramps in over the first 0.13 s of a new hold. A wrist that cannot settle within 1.4 s releases the pending target and can retry after the button is released. Surface selection uses the physics body's shoulders and head, with a 1.114 m reach. The supporting grip holds its length during free-look, including when the second hand seeks a higher point. The pull drive shortens the shoulder-to-wrist target length down to 0.32 m and applies opposing impulses to the torso and wrist. It keeps the existing 780 N per-hand and 1,320 N combined budgets. Gravity acts on the pelvis and limbs independently. WASD applies bounded, camera-relative steering to the pelvis and torso. Ledge traversal reuses the capsule-clearance sweeps and resumes the capsule only through the checked route.

A confirmed contact with a moving prop of at least 8 kg can trigger knockdown when the prop is moving at 2.6 m/s or more and the relative closing speed exceeds 3 m/s. K can trigger the same handoff in the prototype. Grip joints, reserved hands, and charge are cleared before the next simulation step. After a fall, the floor and standing capsule clearance must both be valid. If the current spot is blocked, the body can shift toward an adjacent clear spot within 0.40 m using bounded horizontal impulses. The view blends toward standing before the controller resumes. Recovery stays pending when there is no safe standing space.

The physics part names, world transforms, and grip anchors are independent of GLB assets. The base humanoid maps these transforms to named bones and uses wrist contact points for IK. The prototype displays simplified meshes and seeds the physics pose from the controller's heading, acceleration lean, and momentum. Per-bone pose capture and a continuous articulated mantle remain future work.

## Prop carry and charged throws

`PropCarry` is the sole writer of the carry session, its attachment ID, and its hand reservation. A held mouse button or active mouse grip takes priority over pickup. Mouse buttons pressed during carry require a fresh press after release. Pickup first excludes props behind the character and checks 1.2 m reach and line of sight from both shoulders. It prefers a camera target with at least 0.78 aim alignment at both contact points. Otherwise it ranks nearby props by character-facing alignment and distance, with a minimum facing alignment of 0.34. During carry, an unavailable hand retains its last prop-local point. The HUD exposes each hand fit, the session ID, and the reason and owning subsystem when a carry ends.

The fixed-step carry solver acceleration-limits the yaw, shoulder-relative goal offset, and player follow velocity separately. The drive can lead the actual load bearing by at most 0.75 rad. The rendered shoulders turn toward the actual load, leaving arm fit independent of the drive and its ownership. A rapid turn tucks and lowers the goal and feeds only 30% of offset velocity into the spring. A Rapier shape sweep limits the goal near obstacles. The damped spring applies a capped impulse at the center of mass with partial gravity support. Angular damping multiplies a bounded angular acceleration by the body's world inertia tensor. Wall, floor, player, and prop contacts use Rapier's actual body velocities. The walk controller's extra push impulse is disabled during F carry.

A tap drops with the existing body velocity. A charged release clears the hand reservation first, then shape-sweeps the launch path and applies a capped impulse through the center of mass if the path is clear. A blocked path falls back to a drop. Losing capture cancels charge and pauses camera steering while retaining the safe carry session. Reset, invalid props, and critical drive failures release the session without a launch impulse.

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

## Physics regressions

Run `node --test tests/*.test.mjs` with Node 24. The intentional climb suite feeds input events through the camera and both solvers. The older physics fixtures pass a signed reel value directly to the controller. Set `PINOY_PHYSICS_TRACE=1` to emit the per-tick carry and vertical motion records from the physics repair suite.
