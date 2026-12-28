# Phase 11 · Nani Pakyaw

Nani is a fictional boxer with a compact guard, swept crest, notched brow, taped nose and rolled hand bindings. The eight-ray sun repeats on the singlet, belt and tied headband. The approved shared character and clips remain separate and unchanged.

## Review the character

Open `Pinoy-Brawl-Nani-Studio.html` in a WebGL 2 browser from the extracted review package. The viewer runs offline. In a checkout, run `node tools/character-validator/serve.mjs` from the repository root and visit [Nani's ring kit](http://127.0.0.1:5187/nani.html).

Use the camera buttons or drag to orbit. **Rig** shows the shared bones and both hand anchors. Choose a motion in the lower toolbar, scrub to a pose or slow playback. **Reset kit** restores the original Manila colors, head tie, singlet, trunks, wraps, boots and armband.

- **Default GLB** downloads the fighter and seven embedded clips.
- **Export look** creates a review GLB in the neutral bind pose with the selected pieces, palette and all 36 clips. It includes the twelve transition studies. Their timing depends on matching the supporting foot and the controller's travel.
- The ZIP includes two standalone examples in `looks/`. Manila shows the default boxing kit. Pacific uses the jersey, gym shorts, trainers, red gloves and shades. Each includes all 36 clips.
- The GLB exports contain no camera, stage, background, collision shapes, gameplay code or simulated forces.

## File layout

The two new GLBs are in `apps/client/public/assets/characters/nani-pakyaw/`. The model and motion sources live in `assets-source/characters/nani_pakyaw/`, with the accessory sculpts in the adjacent `cosmetics/` folders. Everything was authored in Three.js.

| File | Contents |
| --- | --- |
| `nani-pakyaw.glb` | Complete default fighter, seven visible skinned meshes, one shared material and seven animations |
| `nani-options.glb` | Five alternate pieces on a matching reference hierarchy. Use these pieces on the main rig. |
| `base-actions.glb` | Existing 17 shared in-place actions, loaded separately |
| `transitions.glb` | Existing 12 in-place review transitions, loaded separately |
| `approved-rig.json` | Approved bone and socket transforms, scale, orientation and original base checksum |
| `checks.json` | Checksums, sample counts, per-clip floor measurements and triangle counts |
| `*-validation.json` | Khronos reports for the two new GLBs |

### Wardrobe

The body mesh `Nani` stays visible. Each named mesh has a `slot` in its glTF extras. Use exactly one selection per row. The four palettes are Manila, Pacific, Ube and Jade.

| Slot | Default | Alternate |
| --- | --- | --- |
| headwear | CornerTie | Off |
| eyewear | Off | Ringside |
| top | Singlet | Jersey |
| bottom | Trunks | GymShorts |
| hands | HandWraps | RedGloves |
| feet | RingBoots | Trainers |
| shoulder | ArmBand | Off |

Use one complete imported fighter scene as the renderer mount. The reference implementation in `wardrobe.mjs` moves the five options onto the main skeleton, keeps one copy of each socket and hides unselected pieces. Do not mount the alternate armature beside the main fighter. Palette changes write vertex colors. For independent palettes on multiple fighters, keep separate color buffers or use the exported fixed looks. Clone skinned hierarchies with SkeletonUtils. Do not share a mutable skeleton between fighters.

Scale is 1 meter per unit. Neutral height is 1.8 m. +Y points up, +Z forward and +X to the fighter's left. The mount is at the soles. All 20 case-sensitive bone names including the `draft_` prefix, bind transforms and hand anchors match the approved rig. The hand bindings use only their respective hand bone. Both pairs of shoes keep the same 42 weighted sole contact points. Use the shared gameplay collider, mass, grip anchors, reach and combat parameters for every outfit.

### Animation handoff

Idle, Walk and Run are embedded with their original tracks. Run matches 3.8 m/s. Sprint remains a shared action at 5.8 m/s. Load external animations by name on the same mixer as the fighter. Do not mount the extra scenes. Nani's four performances are optional visual clips. They do not schedule attacks or change the shared animation names.

| Clip | Seconds | Playback |
| --- | ---: | --- |
| NaniBounce | 1.32 | Loop in a confident high guard |
| NaniShadowbox | 1.98 | One four-punch combination between Bounce seams |
| NaniSalute | 2.04 | Alternating victory punches, Idle seam at both ends |
| NaniCloseCall | 2.48 | Celebration, comic overbalance and catch, Idle seam at both ends |

The studio shows individual clips in place. The gameplay developer owns world movement, transitions during live input, IK, procedural adjustments, physical grabs, knockback and ragdoll.

## Validation

- Checked the exported hierarchy, inverse bind matrices, socket transforms, unchanged base tracks, weights and the four signature boundaries.
- Enumerated 128 geometry selections and checked the four palettes for reversible color changes. Motion checks evaluate every mesh, including hidden options, on the same posed skeleton. They cover selected contacts, including hands against clothing, the face, headwear, eyewear and the opposite hand.
- Sampled 3,586 poses across 36 clips for floor contact. Each get-up used 961 floor samples. Triangle and hand contact checks used approximately 60 Hz or denser. Peak sampled floor penetration was 0.203 mm rounded up. Peak get-up gap was 0.217 mm rounded up. The four signature clips had under 0.023 mm of planted-foot drift.
- Corrected the original wrapped-hand floor contact and the glove overlap with the outer trunks trim in Sprint and Stumble. Both new GLBs passed Khronos validation with zero errors and warnings.
- Chrome tests covered the local and offline viewer, a narrow viewport, animation playback, all 36 clip selections, rig overlay and downloads. A Pacific outfit exported from the offline viewer was reloaded and checked for exact track data, geometry positions, weights, colors, selected pieces and bone names.
- The default has 33,632 triangles in seven parts. The maximum is 35,452 triangles in eight parts. The viewer shares one material. Target-device performance, runtime physics and arbitrary interrupted blends still require gameplay integration testing.

## Reproduce in the cloned repository

With the locked dependencies installed, run from the repository root.

```sh
node tools/character-validator/pack-nani.mjs
node tools/character-validator/check-nani.mjs
node tools/character-validator/serve.mjs
```

The first two commands compare the existing exports and report. For intentional revisions, use `pack-nani.mjs --write`, then `check-nani.mjs --report` and repeat the independent glTF validation. To create an offline review copy, run `node tools/character-validator/offline-nani.mjs new-file.html` with an unused output path.
