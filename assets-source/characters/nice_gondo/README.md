# PINOY BRAWL · Nice Gondo · Phase 13.3

Nice is an original Filipino variety-show host. The stage look pairs a cropped butterfly-sleeve bolero with striped leggings. The court look uses a short zip jacket and split overskirt, with a flared bob and platinum streak. Both keep the star, horseshoe heel trim and high waist for recognition from behind.

## Review

Extract the ZIP and open Nice-Gondo-13.3.html in a WebGL 2 browser. It contains the model, wardrobe and motion library. In the clone, run `node tools/character-validator/serve.mjs` from the root and open [Nice’s wardrobe](http://127.0.0.1:5187/nice.html).

The viewer opens on Nice's victory finish. Click a signature button to play from the start. **Key pose** pauses at a featured moment and **½ speed** slows the review. Use the pose list to return to the rest pose or any shared clip. **Nice-Moves.mp4** shows each exported move from two angles at normal speed. The preview uses a separate software renderer, so highlights may differ from WebGL.

## Signature clips

| GLB name | Length | Animation cues |
| --- | ---: | --- |
| NiceHop | 1.36 s | The left knee leads. Both shoes clear the floor from 0.38 to 0.66 s. The left shoe lands at 0.86 s. |
| NicePlant | 1.56 s | The left foot supports a right shoe presentation at 0.66 s. The sole lands at 0.94 s and the knee absorbs the plant. |
| NiceBackstep | 2.16 s | Right foot catches 135 mm behind its mark at 0.61 s. Left follows 153 mm back at 0.97 s. Return steps land at 1.60 and 1.96 s. |
| NiceVictory | 2.80 s | A left toe feint lands at 0.47 s. A larger stamp lands at 1.24 s. Pause near 1.94 s to hold the presentation pose. |

Use each clip as a cosmetic one-shot with an entry and exit matching the first frame of Idle. Play on a stationary mount. The hop uses local pelvis height and the backstep returns to the starting marks without controller travel. Do not add a second jump arc or backward movement to these gestures. The stomp has no hit, knockback or physics event. The motions are original to Nice and contain no procedural wobble, live IK or baked ragdoll.

## Wardrobe

Select **Try alternate** for the complete court outfit. Mix individual pieces and click **Palettes** to compare colors. Click a fighter in the comparison to return to a single view with that color selected. **Reset look** restores the Electric Ube stage outfit. Drag horizontally to rotate or vertically to reframe. Scroll to zoom. **All views** aligns front, side and back. **Far** approximates a 162 CSS pixel fighter when space permits.

Select a motion, pause and scrub to inspect a fit. The viewer repeats one-shots and transitions for inspection. **Save PNG** captures the displayed frame. **Export look · GLB** rebuilds the selected wardrobe on the neutral rig with all 36 clips, even while paused or viewing silhouettes. In palette comparison mode the export uses the active colorway shown in the header.

## Pieces

| Slot | Stage | Court |
| --- | --- | --- |
| headwear | PlatinumWave | VioletBob |
| eyewear | null | CatEyes |
| top | ButterflyBolero | TrackJacket |
| bottom | StageLeggings | SplitSkirt |
| hands | SilverCuffs | RibbonWraps |
| feet | HorseshoeCourts | StarBoots |
| shoulder | StarPin | null |

The fixed body is Nice. Use null for empty slots. The cat-eye frames use open centers with pale glints so eyes remain visible with one opaque material. The boot shaft is weighted to the shin, with an independent foot section. Skirt panels follow their respective thighs. No cloth simulation or extra bones are required.

| Palette | Main | Accent |
| --- | --- | --- |
| Electric Ube | #5926B8 | #76F8DA |
| Santan | #C62F4B | #FFD18C |
| Manila Bay | #1549B3 | #77DEFF |
| Calamansi | #106049 | #DFFF59 |

These are design colors. The GLBs store normalized 8-bit linear vertex colors. The face, skin and platinum accents stay fixed. The bob name refers to the Electric Ube base color and its main color follows the selected palette.

## Files and binding

- **Nice-Gondo.glb** is the complete default fighter, with the approved appearance and four new signature clips appended.
- **Nice-Options.glb** contains six alternate meshes and their reference rig. It has no animations. Use it alongside the default fighter.
- **Santan.glb**, **Manila-Bay.glb** and **Calamansi.glb** are standalone examples with all shared clips. Use the default and options pair for swaps.
- **preview/** contains two four-color sheets, three views of the Santan outfit and two mixed outfits. **Khronos.json** covers all five GLBs. **checks.json** contains per-clip fit results.
- **source/** contains the Nice files relative to the existing clone at b51c61c. The viewer and GLBs work independently of the source overlay.

Use the helper in assets-source/characters/nice_gondo/wardrobe.mjs. Load the default and options files with GLTFLoader. For each fighter create a fresh pair of scene clones using SkeletonUtils.clone. Pass the cloned default scene and cloned options scene to wardrobe. It moves only the option meshes, gives them private geometry for independent vertex colors, and binds everything to the default skeleton. Mount the cloned default scene alone. Reuse its mixer when changing looks.

```js
const fighter = clone(hero.scene)
const slots = wardrobe(fighter, clone(options.scene))
dress(slots, { ...defaultKit, top: 'TrackJacket', eyewear: 'CatEyes' }, 'Manila Bay')
```

The approved 20 bones retain all draft_ names, rest transforms, hierarchy and bind matrices. LeftHandAnchor and RightHandAnchor are unchanged. One unit is one meter. Neutral height is 1.8 m, with +Y up, +Z forward, +X to the fighter’s left and the origin between the soles. Each full GLB includes Idle, Walk, Run, 17 shared actions, 12 transition studies and four Nice signatures. Preserve the transition conditions in tools/character-validator/PHASE-7-1.md. Other fighters retain their own signature clips.

## Verification

From the clone root, run the following commands with the existing project dependencies. Give the exporter an empty output directory.

```sh
node tools/character-validator/check-nice.mjs
node tools/character-validator/review-nice.mjs <existing-empty-review-directory>
```

Use --report on the checker to refresh checks.json. All 128 geometry sets and four palettes yielded 512 distinct selections after reloading the two GLBs. A second fighter stayed unchanged during swaps. The default uses 31,020 triangles. The range is 30,964–38,308 triangles with one material and six to eight visible meshes.

The motion checker evaluated all pieces together at 5,199 sampled poses across 36 clips, including 952 samples for the new moves. It checks fixed roots, skin weights, triangle deformation, selected hair and hand intersections, ground penetration and recovery support. Both shoe options match the 42 reference contact vertices. Limits for penetration and recovery gap are 0.5 mm. The exporter compares animation names, key times, values, interpolation, joint transforms and inverse binds after reimport.

The largest sampled planted-foot drift in the four new clips was 0.101 mm. The largest floor penetration in the new clips was 0.076 mm. The hop cleared the floor by 102 mm at its highest point. The checker compares each planted sole mark with its expected position, including the two offset marks in NiceBackstep. The exporter reproduces all five Phase 13.2 file hashes before appending clips and rechecks the original tracks and mesh attributes after export.

Sampling cannot exclude all clipping between frames. These checks cover the visual assets in Three.js. Live controller movement, procedural IK, multiplayer, Rapier and device performance remain integration checks. No gameplay settings or public assets changed.
