# PINOY BRAWL · Base humanoid developer handoff

**Phase 6 • Ready for integration testing**  
Character branch `CHARACTER-&-COSMETICS-ASSIGNMENT` · baseline `30f2533` · Three.js r188

The deliverable is one self-contained glTF 2.0 binary, `base-humanoid.glb`. It includes the red gloves, rig, hand sockets and three in-place clips. The editable source is Three.js in `assets-source/characters/base_humanoid/`. Names, axes, scale and grip offsets remain provisional pending joint review.

## Load and mount

- Repository file — `apps/client/public/assets/characters/base-humanoid.glb`
- Expected URL when serving **apps/client/public** — `/assets/characters/base-humanoid.glb`
- The current playground uses the root Vite app with its own `public/`. Its existing placeholder is still active. The developer should resolve the asset URL for that host before integration. No runtime route or asset copy was added to the playground.
- Use standard Three.js `GLTFLoader`. No texture requests, animation sidecars or compression decoders are needed. Keep this file and its matching clips together.
- Mount **the entire loaded scene** at the interpolated feet position with the controller heading. `DraftBody` and `BaseHumanoid` are siblings in this export. Attaching just one will omit either the visual mesh or its bones. The skin is a scene-level node for glTF compatibility. The skeleton's parent chain is unchanged.
- For multiple fighters, clone the complete loaded scene with `SkeletonUtils.clone` and use one `AnimationMixer` per clone. Geometry and material may be shared. Clone the material before changing a single fighter's appearance.
- Bind by case-sensitive clip name. Update the base pose before runtime arm IK and procedural offsets. The controller owns world translation, heading, grounding, collision, reach, physical grabbing, knockback and ragdoll. Use gameplay-approved dimensions independently of the mesh.

## Coordinate frame and rig

The neutral A pose is 1.800 m from soles to hair tip at scale 1. Units are meters. Y is up, visual forward is +Z and the character's left is +X. The origin is centered between the feet at ground level. `draft_root` has no motion tracks. Only the pelvis has a translation track, with constant local Z. The other 19 tracks are local bone quaternion rotations including the pelvis. The sockets have no tracks.

```text
Loaded scene
├── DraftBody                         SkinnedMesh
└── BaseHumanoid
    └── DraftFacing
        └── draft_root
            └── draft_pelvis
                ├── draft_spine
                │   └── draft_chest
                │       ├── draft_neck → draft_head
                │       ├── draft_leftShoulder → draft_leftUpperArm → draft_leftForearm → draft_leftHand → LeftHandAnchor
                │       └── draft_rightShoulder → draft_rightUpperArm → draft_rightForearm → draft_rightHand → RightHandAnchor
                ├── draft_leftThigh → draft_leftShin → draft_leftFoot
                └── draft_rightThigh → draft_rightShin → draft_rightFoot
```

There are 20 bones. Each shoulder is a clavicle pivot. Use the upper arm, forearm and hand for shoulder, elbow and wrist pivots. Rest bone axes align with the model axes. Derive limb directions from the local child translations. Elbows bend slightly back and knees slightly forward in the reference pose.

| Non-bone socket | Parent | Local offset from wrist in meters |
| --- | --- | --- |
| LeftHandAnchor | draft_leftHand | +0.0586, −0.1007, +0.0274 |
| RightHandAnchor | draft_rightHand | −0.0586, −0.1007, +0.0274 |

Socket orientations are identity relative to the wrist. Account for the offset when solving for a grip target. The socket names match the placeholder, but the rest offsets differ. Verify one- and two-hand holds in the game. The gloves follow their respective hands rigidly.

## Clip selection and timing

| Clip | Loop at 1× | Ground pace | Left plant | Right plant |
| --- | ---: | ---: | --- | --- |
| Idle | 3.20 s | Stationary | Full loop | Full loop |
| Walk | 0.96 s | 0.7083 m/s | 0.00–0.54 s | 0.48–1.02 s, wraps at 0.96 s |
| Run | 0.50 s | 3.80 m/s | 0.00–0.10 s | 0.25–0.35 s |

Use **Run** at the current 3.8 m/s controller target, even though that constant is called `WALK_SPEED`. Walk at 1× slides 1.6695 m per plant at that speed. One Walk cycle corresponds to 0.68 m of travel. One Run cycle corresponds to 1.90 m, with four steps per second at the target. The 5.8 m/s sprint is outside this clip set.

**For straight forward motion**, evaluate advancing Run by actual horizontal distance traveled divided by 1.90 m per cycle. Keep this separate from world movement. Treat turns, blocked movement, teleports, airborne states and changes of gait separately. Test contact-aware transitions. In the validator, arbitrary Idle/Walk crossfades can lower a shoe about 15 mm below ground. Run transitions have yet to be tested.

## Validation and remaining risks

[Asset comparison](asset-checks.json) · [Khronos results](khronos.json) · [Foot contact and replay](gait.json)

- The optimized file is 836,080 bytes (816.5 KiB), down 21.89% from 1,070,448 bytes. RGB and weight attributes use normalized 16-bit integers. Joint indices use 8 bits and unused slots are zeroed. Channels reuse identical time arrays. The triangle order improves vertex reuse. No geometry was removed.
- Positions, normals, oriented triangles, bind matrices, bone hierarchy, socket transforms and all loaded clip keys match the review file. Skinned positions were compared at 707 poses under a translated, rotated mount. Maximum vertex difference was under 0.0017 mm. The independent Khronos check reported zero errors and warnings.
- Steady 3.8 m/s Run passed the 0.5 mm review tolerance. Peak horizontal drift was 0.029362 mm left and 0.029355 mm right. Maximum vertical contact error was 0.1212 mm. Tests covered 21 sole vertices per shoe, dense in-between samples and 24–240 Hz sampling schedules.
- The validator replayed unmodified controller positions and headings for three straight lanes at 60 Hz. Eleven of 540 ticks dipped below half speed. Across 16 onset offsets per lane, fixed playback produced up to 126.93 mm of drift. Distance-matched playback reduced this to 0.6522 mm. **Two directions still exceeded 0.5 mm at the shoe perimeter** (+X and −X). The comparison runs only in the validator.
- Each fighter uses one skinned mesh, one material, 12,426 vertices and 24,364 triangles. The Chrome preview recorded 1, 4 and 8 color-pass draw calls for 1, 4 and 8 fighters respectively. Eight fighters draw 194,912 triangles per pass. This isolated check excludes the map, shadows, props, physics and multiplayer. The proposed 60 FPS desktop target needs profiling on agreed hardware.

## Developer sign-off

1. Confirm scale, origin, +Z facing, the 20 bone names and both grip transforms before locking the shared rig.
2. Verify independent cloned fighters, mounted shading and feet alignment under controller movement. Test turns, starts, stops, impacts and transitions.
3. Check arm IK and one- and two-hand grips. Review distance-matched contact and the residual edge drift before tuning procedural motion.
4. Profile the full four-player scene on target hardware. Review eight players separately. Approve the base before creating roster variations, cosmetics and the remaining animation library.

## Reproduce from the repository root

Use the locked project dependencies (`npm ci` on a fresh checkout) and Node 22.14 or a compatible runtime. The packer uses the meshoptimizer version already in the lockfile during authoring only.

```sh
node tools/character-validator/check-motion.mjs --with-run
node tools/character-validator/check-skin.mjs --run
node tools/character-validator/check-skin.mjs --run --bare
node tools/character-validator/pack-character.mjs
node --experimental-strip-types tools/character-validator/check-gait.mjs --handoff --require-match
node tools/character-validator/serve.mjs
```

Open [the packed preview](http://127.0.0.1:5187/handoff.html) while the server runs. The browser checks the GLB hash before rendering. The rig viewer uses the editable source. The foot comparison page uses the Phase 5.1 review GLB. The handoff gait command reads the **packed** file and prints replay warnings separately from steady-speed assertions.

To rebuild from the reviewed `review/base-motion-run.glb`, add `--write` to the packer. Add `--report` to the handoff gait command to refresh the metrics. Revalidate rebuilt files independently with the following PowerShell commands.

```powershell
npm.cmd install --prefix "$env:TEMP/pb-phase6-khronos" --ignore-scripts --no-audit --no-fund gltf-validator@2.0.0-dev.3.10
node tools/character-validator/validate-glb.mjs "$env:TEMP/pb-phase6-khronos" --report
```

GLB SHA-256  
`57c118eaf1d3010c265d0e30259d1110ccdf99a5c556e1fd7959700a9b086d13`
