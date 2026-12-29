# Physics Playground architecture

The root Vite app loads the playground through `src/main.ts`. The playground runs locally in a desktop browser.

## Milestone 1F ownership

The public route loads a local duel on Bulalo Breakdown. The title is a snapshot drawn with the same scene and camera. Play acquires the pointer. Capture loss suspends the duel clock and clears pending inputs. Rematch and return to title restore both controllers, the original prop transforms, arena motion and effects. Development scene URLs still open the solo physics playground.

## Local duel

`Duel` advances one 60 Hz tick before each world step and resolves both eliminations after movement. The human and sparring opponent share the same controller, jointed knockdown and floor clearance checks. Combat adds velocity before the normal capsule sweep. Two-hand lifts require leverage, with a seven-tick tolerance between button releases. A strained grip needs a new press.

`Fighter` tracks stagger, balance and consciousness. An exhausted fighter has a three-second knockout window. A fresh qualifying impact can finish the round. Otherwise the fighter gets up once supported and has short protection from another stun. Ring-outs respect confirmed hanging grips. A draw is possible. At three minutes an inward-moving boundary is announced five seconds before it becomes dangerous. Platform destruction is still future work.

`Contact` sweeps a glove or each loaded collider and checks obstruction. A strike spends its contact once. Released projectiles use point velocity and a limited attribution window. Skeleton animation, impact audio and trails run separately from damage. The rival uses a separate skeleton and jersey palette. The duel camera starts elevated without changing aim sensitivity. Low cover references the floor during jumps.

| F-equipped item | Hands | Attack cycle at 60 Hz | F release |
| --- | --- | --- | --- |
| Tsinelas | Right, left stays available | E throws, 54 ticks before recall | Tap drops, hold throws without recall |
| Walis Tingting | Right, left stays available | 37 ticks | Drop only |
| Dos por Dos | Right, left stays available | 45 ticks | Drop only |
| Tabo | Right, left stays available | 28 ticks | Tap drops, hold throws |

The first few frames of a punch double as its windup. A held fist charges for another 36 ticks. Release commits the heading and starts the active window. Tap punches take 19 ticks, the follow-up or counter takes 15, and the finishing hook takes 24. An unblocked hit opens a 39-tick window to alternate hands. Missing with at least 60% charge commits to a 39-tick overstep through the capsule solver. A wall, block or hit stops the fist. The stumble has no self-damage or invulnerability.

Both duel controllers use 19 m/s² on the way up and 25 m/s² on the way down. A level jump reaches about 0.9 m on tick 18 and lands on tick 35. This adjustment applies only to controlled locomotion. Loose props, dynamic ragdolls and practice scenes keep world gravity. A dodge travels about 2.19 m in open space and still passes through the normal character collision solver. The CPU checks at least 2.35 m of clearance before a side dodge.

After pickup the weapon uses the faster swing drive for 18 ticks to draw the handle across the body, including pickups behind the opposite hip. The weapon mesh follows the interpolated body before hand IK. When the arm reaches its limit, a final collision-checked adjustment of up to 18 cm seats the visible handle in the glove. This correction is discarded on the next interpolation. Damage still uses the physical collider.

### Comic dialogue and sound

`Banter` consumes contact events with the actor and item that caused the reaction. A swing or throw sets up a short exchange. Only a confirmed hit or block can queue a reply. Bare-hand hits can alternate a short clip with an original aside. The match clock drives these windows, while one audio source at a time plays the corresponding part of a local recording. The pause and rematch paths stop any voice and clear captions.

The optional local soundboard is served from the host's application data directory through the loopback-only dev and preview middleware in `vite.config.mjs`. The library contains the argument, reaction sprite and Nani victory audio. Only original stings are imported as game assets. See [playtest and release notes](PLAYTEST.md) for trigger timing and rights review.

`RoundShow` renders the cast and cutaway props without ticking Rapier. `ShowTiming.ts` sets the server and client schedule. Solo holds the first shot during a cold audio decode. Online clients seek to the shared scene time and send one skip vote per seat. `Portrait.ts` removes raised facial overlays once per shared mesh and projects character artwork in bind space. Per-fighter uniforms drive blinks and speech from the recording. Bulalord always leads the complaint. A guest rig fills the role when needed.

The long-term HP pool and short-term balance bar recover independently. A fighter records a grip only on the transition from zero to a successful opponent grip. The server sends the confirmed hit participants and match stats. This keeps a reply on the fighter who was actually hit, even in four-player rooms.

## Private matches

`apps/server/src/rooms.mjs` owns the private room, roster, host permissions, ready state, 20-second reconnect window and voice signaling. The same-origin WebSocket uses a six-character room code for entry and a separate reconnect token. Lobby and game state live in memory for one Node process. `match.mjs` loads the furnished GLB and arm dimensions in Node. `Battle.ts` steps one shared Rapier world at 60 Hz. All clients send movement, buttons and aim. The host has no special combat authority.

The server sends state at 20 Hz. Prop transforms are quantized and delta filtered. A full refresh follows reconnect and repeats every two seconds. Active ragdolls carry the eleven segment poses. `RoomView` interpolates the latest two snapshots while the orbit camera responds locally. The renderer uses the same GLB skeletons, hand targets and comic impact effects as solo. All clients load before the synchronized argument. Unanimous skip votes end the scene immediately. The chant starts on the transition to play.

`SpectatorCamera` scores recent action and nearby threats from server snapshots. Directed shots hold for at least 168 ticks unless the subject goes out. The last two fighters share a frame. Follow locks to one survivor. Free flight sweeps a camera sphere inside arena limits. No spectator movement is transmitted.

Voice uses opt-in WebRTC audio between room members with one designated offerer per pair. The server passes signaling messages, never records voice, and handles no media. Participant clients attenuate audio from 3 to 16 meters during play. Eliminated fighters move to a separate voice group. Results restore shared voice. The mesh is limited to four private participants.

The game has no per-use weapon wear. A held item is still a physics body during windup and follow-through. The long end rotates using a bounded torque and the palm spring compensates for the offset between the handle and the centre of mass. Land a left jab before a Walis or Dos por Dos swing to step into the swing. A missed jab gives no step. A strike pressed during the last six dodge ticks can start on recovery.

The CPU walks to a visible drop or settled weapon, claims it through the same reach checks and uses its own carry session. Each throw records its intended opponent. E reserves the single physical slipper until the right glove has space to receive it. Recall has no return hit. Releasing F during flight relinquishes ownership. Knockdowns release other weapons while the slipper waits for recovery.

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

## Bulalo Breakdown

The public game loads `bulalord_breakdown_furnished.glb` once. The loader detaches the seven review weapons. The remaining 232 placements include 55 independent rigid bodies. Smaller items such as bottles in a crate stay with their supports. The kitchen broom is an ordinary prop. Only structural batches form the 28 fixed collision meshes.

`WeaponDrops` shuffles four detached models at round start. Each model keeps its authored pad and clearance test. A rematch changes the opening pair. The bodies start as hidden kinematic sensors with empty collision groups. Hovering uses visual copies. Only a successful hand or carry claim enables physical handling. At 17 seconds two clear pads are marked. At 20 seconds they become available. At 97 seconds only vacated slots can advertise a refill for 100 seconds. A blocked pad waits. During the two match gusts, the wind directly drives the 22 closest loose props plus carried or load-bearing items. Contacts can wake more bodies.

`BulaloMotion` advances the e-bike and water on simulation ticks. The bike follows the exported lane at 4 m/s. It brakes in solo practice. In a duel it sounds a horn and can hit each fighter once per pass for 54 base balance damage and a sideways shove. It collides with props, and fighters use a rounded box contact check to avoid pinning. Its three wheels turn according to distance travelled. When the bike leaves the road, the collider moves to the entry without sweeping backwards across the lane. Foam travels toward the spillway at 3.22 m/s. The current pushes a submerged player toward the outlet until they catch a fixed grip. Leaving the recovery boundary eliminates a fighter in a duel and resets the player in practice. The canal bed stays playable.

A hard landing or sustained tip can spill each water pitcher once. Water spreads over a flat floor to a 1.32 m radius and dries within 12 seconds. Wet ground reduces traction for grounded fighters. The CPU avoids targeting items inside a puddle.

## Character layers

1. **Core controller** — Rapier resolves movement and contact for a position-based kinematic capsule. The controller owns acceleration, facing, grounding and jumping. Gravity drives dynamic props and is integrated for the kinematic player. The world runs at a fixed 60 Hz. The main loop limits catch-up after stalls and interpolates render transforms between steps.
2. **Animated skeleton** — The placeholder is a hierarchy of Three.js groups with procedural movement on the hips, torso, head and limbs. It follows the controller's interpolated feet position and heading. The camera follows the same position and maintains its own mouse-driven orbit. A Rapier sphere cast shortens the orbit around geometry.
3. **Physical hanging** — The standard playground switches to a dynamic 65 kg capsule. The hybrid prototype and Bulalo arena use the 11-body model described below. Only one controller owns the character at a time.

World, player and prop colliders have separate interaction groups. Static geometry and dynamic props participate in character and camera queries. The player's own capsule is excluded from the camera query.

During an active brace the rig reads each shin's support point from Rapier, lowers the visual pelvis within leg reach and solves the knee bend with the shoe level. A 90 ms contact grace period filters short gaps between physics contacts. With no support, the legs follow the physical swing.

## Input priority

Each fixed step processes capture changes, reset, invalidation and knockdown first. Existing suspension or recovery consumes jump and F input, including the final release step. A new mouse grip blocks pickup. A carried prop reserves both hands and a weapon reserves the right. A grounded, unanchored player can sprint. WASD steers relative to camera yaw in both modes.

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

Hand aim reaches 87° up or down at the base sensitivity of 0.0025 rad per mouse pixel. The camera sums signed mouse movement on each axis independently. A flick takes effect in the current frame, with a peak rate of 14 rad/s per axis. Excess input expires at the end of the frame. Intermediate collision sweeps share the frame's elapsed time.

The centered third-person camera uses a 4.6 m boom and a fixed 68° vertical field of view during play. A large prop in either hand gradually adds up to 0.45 m of distance in open space. Its longest dimension determines the allowance, so swinging or turning the object does not keep changing the framing. Held objects still collide with the lens.

F carry eases the camera toward the right shoulder when there is room. Steering and release direction keep the mouse bearing. The camera raises its viewing angle near the canal when looking toward the water. Small rings mark visible hand targets during acquisition. Charging F projects a short flight estimate using the actual launch impulse, gravity and a centreline ray. Red indicates a blocked launch. The estimate ends at the first hit or 0.45 seconds and omits wind and bounces.

The camera checks the height of nearby cover independently of character facing. When there is room above a low fence, it raises the lens on the orbit and checks the diagonal sightline to the chest. A full sphere still sweeps the lens path. Walls, roofs and blocked sightlines keep the closer shoulder fallback. During a turn, the lens follows the reachable part of the mouse arc and can stop against a wall. Further input into the wall is limited so aim cannot accumulate a hidden turn. Reversing the mouse takes effect on the next frame. The camera waits 120 ms before easing out of an obstruction. The scenery stays opaque.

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

`PropCarry` owns the carry session, its attachment ID and hand reservation. A held mouse button or active mouse grip takes priority over pickup. Mouse buttons pressed during carry require a fresh press after release. Pickup checks reach and line of sight from the required hands. In a duel, the fallback ranks nearby props by distance, camera direction and body facing, including low objects at the feet. The F prompt shows the selected item's name. An early press can wait nine ticks for a target. The release belonging to a successful pickup cannot drop the item. A blocked charged throw leaves the object in hand for another try.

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

## Duel movement and impacts

The simulation runs at 60 Hz. A dodge commits to the movement keys sampled on the press and the current camera bearing. With no direction the fighter steps back. The 18-tick action uses the existing capsule movement and has a 54-tick cooldown from activation. A frontal brace timed within eight ticks of impact opens a 27-tick counter window. A 34-tick rearm prevents rapid tapping from maintaining that window.

Easy, Normal and Hard vary decision delays, combo selection, spacing, grab responses and weapon tactics. The sparring CPU supplies movement, attack, grab and brace inputs to the same fighter rules. It checks escape lanes with a capsule sweep and floor probe and can strike loose furniture that blocks pursuit. Each controller limits movement toward the other fighter, leaving sideways and retreat inputs available. Recovery also reserves space for a standing capsule. A committed attack keeps its original bearing. Equipped weapons contact furniture and the world. Fighter hits use the active attack sweep. Releasing the tool restores the usual prop collision groups.

The duel tracks 12 designated props by marker ID. Punches use the first collider hit. Swing damage requires moving tool contact. Loose impacts use the velocity change along a contact normal. Broken bodies stay disabled until rematch, which restores their starting transforms. The renderer separates the actual mesh into up to four cosmetic pieces with no additional gameplay colliders.

## Physics regressions

Run `node --test tests/*.test.mjs` with Node 24. The intentional climb suite feeds input events through the camera and both solvers. The older physics fixtures pass a signed reel value directly to the controller. Set `PINOY_PHYSICS_TRACE=1` to emit the per-tick carry and vertical motion records from the physics repair suite.
