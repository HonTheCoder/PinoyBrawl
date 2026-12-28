# Pinoy Brawl character studio

[Approved roster, validation commands and integration notes](PHASE-18.md)

The studio runs independently of the physics playground with the repository's Three.js and Vite dependencies.

## Phase 12 · Buni Fouler

[Open the street kit](http://127.0.0.1:5187/buni.html) · [Buni's technical handoff](../../assets-source/characters/buni_fouler/README.md)

Preview the seven clothing and accessory slots, four palettes and seven optional Buni performances. **Export look** includes the selected kit and 39 review clips. The default GLB embeds ten clips.

## Phase 11 · Nani Pakyaw

[Open the ring kit](http://127.0.0.1:5187/nani.html) · [Wardrobe, animation and test notes](../../assets-source/characters/nani_pakyaw/README.md)

Try the seven cosmetic slots, four palettes and four character performances. **Export look** saves the selected outfit on the approved rig with all 36 review clips. The packaged default contains Idle, Walk, Run and the four Nani performances.

## Phases 7.2–10 · Approved rig and action library

[Review all 20 clips](http://127.0.0.1:5187/actions.html) · [Action handoff and test commands](../../assets-source/characters/base_humanoid/handoff/ACTIONS.md) · [Approved rig](../../assets-source/characters/base_humanoid/rig/approved-rig.json) · [17 additional actions](../../apps/client/public/assets/animations/base-actions.glb)

The gameplay developer approved the existing 1.8 m rig, +Z facing, names and hand anchors. This supersedes pending rig decisions in the older notes. Idle, Walk and Run remain in the original base GLB. The separate action file contains movement, combat, recovery and victory clips. Use the whole base scene for playback.

## Phase 7.1 transition review

[Compare the 12 in-place transitions](http://127.0.0.1:5187/transitions.html) and [read the timing and replay notes](./PHASE-7-1.md). The controller replay also offers an authored study for each fixed path. Choose **Match ground travel** to inspect the Phase 7 baseline.

## Phase 7 controller replay

[Review the recorded controller paths](http://127.0.0.1:5187/integration.html) in the standalone viewer. [Read the measurements, limitations and review decisions](./PHASE-7.md). To regenerate the path data, use `node --experimental-strip-types tools/character-validator/check-integration.mjs --report` from the clone root.

## Phase 6 developer handoff

[Open the packed GLB](http://127.0.0.1:5187/handoff.html) after starting the validator. The preview verifies the file checksum and loads the GLB with Three.js. Switch between one, three, four and eight fighters to check independent mixers, draw calls and triangle counts.

- [Character GLB with embedded clips](../../apps/client/public/assets/characters/base-humanoid.glb)
- [Technical handoff and reproduction commands](../../assets-source/characters/base_humanoid/handoff/README.md)
- [Team update](../../assets-source/characters/base_humanoid/handoff/TEAM-UPDATE.md)

## Phase 5.1 Run at 3.8 m/s

[Compare Walk and Run](http://127.0.0.1:5187/gait.html) against fixed ground marks at 3.8 m/s. Each clip replays its own plant over two seconds. The page checks the saved GLB against the [Run report](../../assets-source/characters/base_humanoid/review/validation-run.json). The controller replay uses the existing playground only in memory. See [contact timing, limitations and test commands](../../assets-source/characters/base_humanoid/review/PHASE-5-1.md).

## Phase 5 validation

[Open the foot contact comparison](http://127.0.0.1:5187/gait.html?walk) to replay one plant against fixed markers. Switch feet, scrub the stance and vary playback on the target side. The current comparison uses the same Walk tracks in the three-clip GLB. See the [original measurements](../../assets-source/characters/base_humanoid/review/validation.json). [Read the findings and reproduction steps](../../assets-source/characters/base_humanoid/review/PHASE-5.md).

## Open the study

Run these commands from the repository root. On a fresh checkout, install the locked dependencies with `npm ci` first.

```sh
node tools/character-validator/check.mjs
node tools/character-validator/check-rig.mjs
node tools/character-validator/check-skin.mjs
node tools/character-validator/check-skin.mjs --bare
node tools/character-validator/check-motion.mjs
node tools/character-validator/check-skin.mjs --clips
node tools/character-validator/check-skin.mjs --clips --bare
node tools/character-validator/serve.mjs
```

Open [the local viewer](http://127.0.0.1:5187/). Drag to orbit, right-drag to pan and scroll to zoom. Select a camera preset to reset the framing. The rotation control spins the camera. **Three views** shows fixed front, side and back projections. **Clay** isolates the forms and **Wire** reveals the triangles.

Select **Idle**, **Walk** or **Run** in the header. Use the playback bar to pause, seek or change speed. Seeking pauses the clip. The viewer starts paused when the browser requests reduced motion. Read the [timing and integration notes](../../assets-source/characters/base_humanoid/animations/README.md) before using the development GLB.

Toggle **Skeleton** to inspect joints in cyan and hand anchors in gold. Choose **Rest pose**, **Boxing guard**, **Left reach**, **Right reach**, **Knee bend**, **High block**, **Deep flex** or **Wrist turns**. The **Pose** slider blends from rest to the selected pose. Select **Weights** and pick a bone pair to inspect the combined influence on the left and right sides. Blue-gray indicates zero influence and red indicates full influence. Select **Color** to restore the original vertex colors. These are static tests. The viewer contains no gameplay logic.

## Source and review

- [Model](../../assets-source/characters/base_humanoid/models/humanoid.mjs) assembles the original character from cross sections, rounded forms and tapered curves.
- [Surface helpers](../../assets-source/characters/base_humanoid/models/surfaces.mjs) generate indexed geometry with vertex colors. The preview combines the forms into one mesh with one material. Lights and floor shadows live only in the viewer.
- [Draft rig and proposed socket offsets](../../assets-source/characters/base_humanoid/rig/README.md) document the 20 joint roles. Use `createDraftHumanoid({gloves:false})` for the original hands.
- [Review images](../../assets-source/characters/base_humanoid/review/) show the neutral pose, reach, joint overlay and guard in Chrome. The teal athletic kit is a visual study. It has no wardrobe attachment system.

The static check measures the ground plane, height and lateral alignment. It also checks finite vertex attributes, normal length, triangle indices, face area, matched edges and surface contact between the closed forms. Intersections are intentional in this study. Contact checks cannot establish joint deformation quality.

## Rig handoff

The prototype follows the [proposed project conventions](../../docs/ARCHITECTURE.md) with Y up, +Z forward, one meter per unit and an origin between the soles. The 1.8 m measurement includes the hair tip. The arms rest in a relaxed A pose.

The rig check validates bind geometry, normalized skin weights, independent arm movement, rigid glove padding, socket locations, transformed controller mounts, alternative naming and facing. It exports a temporary GLB in memory, reloads it in Three.js and compares the hierarchy, sockets and vertex positions in all eight poses. No production file is written.

The skin check tests 51 samples per variant. It includes rest, five blend amounts per non-rest pose and mirrored samples for the knee bend, deep flex and wrist turns. It compares each face's orientation with its transformed rest normal and checks the area relative to rest. The 0.08–3.0 ratio bounds are regression guardrails for this model. It also checks surface contact at six joins on each side and verifies rigid hand binding. These samples cannot cover every possible motion.

The mesh uses overlapping forms. Confirm the scale, axes, root, bone names and socket transforms before finalizing the rig. Further work includes gameplay integration, runtime IK testing, performance measurements and final export.
