# Phase 12 · Buni Fouler — The Showstopper

Buni Fouler, the Showstopper, is an adult Filipina comedy fighter. She turns an awkward stumble into a dance. Her cherry-red hair, lifted brow, berry smile and coconut emblem carry her personality from the close-up to the chase camera.

## Review

Open `Pinoy-Brawl-Buni-Showstopper.html` in a WebGL 2 browser after extracting the ZIP. It works offline. In the clone, run `node tools/character-validator/serve.mjs` from the root and open [Buni's street kit](http://127.0.0.1:5187/buni.html).

Select a clip below the stage, slow it down or scrub through a pose. Drag to orbit, scroll to zoom, and use **Rig** to see the bones and both hand anchors. **Reset kit** restores the Mango preset. **Silhouette** shows a flat outline. **Far** previews the default pose at roughly 162 screen pixels tall at 1× zoom. This is a readability check independent of the gameplay camera. Reset the camera to restore the normal color view and zoom.

- **Default GLB** downloads the default fighter with ten embedded animations.
- **Export look** saves the selected pieces in the neutral bind pose, with all 39 review clips. The export also works when the preview is paused in another pose.
- The ZIP includes Three.js sources under `source/` with paths relative to the Phase 11 clone at `5f97be0`, standalone Mango and Ube examples in `looks/`, modular files in `modular/`, images in `preview/` and technical reports in `reports/`.

## Wardrobe and resources

The body named `Buni` includes the face, arms, hands and legs. The hair slot switches between a high swept bun with a mango tie and a side-parted bob. Both keep the 1.8 m neutral height. Both hairstyles are rigidly bound to the head. No bones were added. The new hair IDs replace the earlier cap and curl choices. Each skinned mesh has a slot in its glTF extras.

| Slot | Default | Alternate |
| --- | --- | --- |
| headwear | SweptBun | SideBob |
| eyewear | Off | Sunnies |
| top | BukoTee | CourtJersey |
| bottom | Pambahay | TrackShorts |
| hands | Wristbands | Beads |
| feet | HighTops | SlipOns |
| shoulder | Bloom | Off |

Choose one option per slot. Mango, Guava, Ube and Calamansi palettes yield 512 combinations across 128 geometry sets. Colors are stored in normalized vertex attributes. The default has 33,712 triangles across seven visible meshes. The largest selection has 38,124 triangles across eight visible meshes. All use one material. Profile multiple dressed fighters on representative hardware before locking the rendering budget.

Load `buni-fouler.glb` as the complete default scene and `buni-options.glb` as the optional part library. The loader example in `wardrobe.mjs` moves only the option meshes onto the default scene and rebinds them to its skeleton. Keep the alternate reference hierarchy out of the active scene. Use SkeletonUtils.clone for independent characters. Separate mutable color attributes between differently dressed clones. Shared geometry also shares its color array.

The approved rig keeps 20 bones, the original `draft_` names, inverse bind matrices, local transforms, LeftHandAnchor and RightHandAnchor. The origin is between the soles. One unit equals one meter. +Y points up, +Z forward and +X to Buni's left. Collision dimensions, physical reach, mass, hit timing and stats remain gameplay-owned and identical across loadouts.

## Motion contract

The rebuild retains the original 39 clip names, interpolation modes, key times and values. The default GLB embeds the original Idle, Walk and Run plus seven optional Buni clips. The shared action pack supplies another 17. The remaining 12 are transition studies with the specific entry, exit and travel conditions in `PHASE-7-1.md`. Bind the external animations by name to the fighter scene's mixer. Avoid mounting the reference scenes. Nani's four unique performances stay with Nani.

| Buni clip | Seconds | Intended playback |
| --- | ---: | --- |
| BuniSway | 2.40 | Loop. Hips follow the shoulder shift with a small delay. |
| BuniSideLeft | 0.80 | Loop. Left foot leads toward local +X. |
| BuniSideRight | 0.80 | Loop. Right foot leads toward local −X. |
| BuniHipDance | 2.80 | Loop with alternating raised arms, a hip swing and knee dips. |
| BuniStagger | 1.64 | One-shot balance reaction from the shared Idle seam and back. |
| BuniWalk | 0.96 | Optional upper-body performance at 0.70833 m/s. |
| BuniRun | 0.50 | Optional upper-body performance at 3.8 m/s. |

The side steps are a slow shuffle authored for **0.208 m per cycle at 1×**, or **0.26 m/s**. The trailing foot supports from 0 to 0.40 seconds, the leading foot from 0.40 to 0.80. This is an animation reference speed chosen for the study. The controller still supplies world travel. A different speed or a turn will need matching playback or gameplay-owned contact correction. The original Walk and Run remain available. Their pelvis, thigh, shin and foot keys also match the corresponding Buni variants exactly.

## Validation and reproduction

The checker reads both GLBs, confirms the base and animation library hashes, and verifies the hierarchy, rest transforms, hand anchors, skin weights, identical sole marks and clip seams. It tests visibility for all 128 geometry selections and verifies reversible palette changes. A separate export review confirmed 512 distinct selections by hashing visible mesh names and vertex colors, then checking that Reset restored the Mango look. All pieces, including alternatives, are sampled together on the same skeleton. This checks selected triangle contacts, including hands and wrist accessories against the clothing, face, hair and eyewear. It also checks each hairstyle against the upper limbs, both sleeved tops and shoulder flower.

- The final pass covered 6,404 sampled poses over 39 animations. The side steps used 577 floor and support samples per cycle. Each recovery used 961 floor samples. Hand contact and triangle deformation were checked at 120 Hz or denser.
- Maximum sampled side-step drift was 0.00519 mm at the specified speed. Drift across the planted sway, dance and stagger stayed below 0.046 mm. The largest get-up floor gap was 0.21666 mm. All sampled floor depths were within the 0.5 mm review tolerance.
- The initial clothing pass pinched the side panels during BuniStagger. The revised tops distribute the pelvis-to-spine blend across the waist. Both use the same approved joints and animation data. The ink buko tee has a mango-and-coral patch and an enlarged coconut-and-wave emblem on the back. Cream high-tops retain the original contact surfaces.
- The two modular GLBs and both standalone examples passed Khronos validation with zero errors or warnings. Offline Chrome testing covered the 39 clip selections, downloads and narrow viewport. Both exported looks were reloaded and checked against source positions, colors, weights, bind matrices and all animation keys.
- This is an isolated Three.js asset review. Live turning, controller blends, physical grabbing, ragdoll recovery alignment, runtime IK and target hardware performance remain gameplay integration tests.

The source is under `assets-source/characters/buni_fouler` and `assets-source/characters/cosmetics`. The two new modular GLBs are under `apps/client/public/assets/characters/buni-fouler`. Run from the clone root with the locked dependencies installed.

```sh
node tools/character-validator/pack-buni.mjs
node tools/character-validator/check-buni.mjs
node tools/character-validator/serve.mjs
```

The first two commands compare the existing exports and report. For an intentional rebuild, run the packer with `--write` and the checker with `--report`. Repeat independent glTF validation after rebuilding. Create a portable review with `node tools/character-validator/offline-buni.mjs new-file.html` using a new path.
