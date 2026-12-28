# Phase 18 · Four-fighter character handoff

Bulalord joins the approved visual roster. The previous fighters, shared rig, animation packs and gameplay code are unchanged. This release provides character assets and standalone tests. Live selection and gameplay integration remain with the gameplay developer.

## Loading

Paths are relative to `apps/client/public/assets/characters/`. Use an independent skeleton and mixer per actor. The [approved 1.8 m rig](../../assets-source/characters/base_humanoid/rig/approved-rig.json) has 20 bones, +Y up, +Z forward and separate LeftHandAnchor and RightHandAnchor sockets.

| Fighter | Main file | Wardrobe file | Available clips | Looks |
| --- | --- | --- | ---: | ---: |
| Nani Pakyaw | nani-pakyaw/nani-pakyaw.glb | nani-pakyaw/nani-options.glb | 36 | 512 |
| Buni Fouler | buni-fouler/buni-fouler.glb | buni-fouler/buni-options.glb | 39 | 512 |
| Nice Gondo | nice-gondo/nice-gondo.glb | nice-gondo/nice-options.glb | 36 | 512 |
| [Bulalord](../../assets-source/characters/bulalord/README.md) | bulalord/bulalord.glb | bulalord/bulalord-options.glb | 33 | 16 |

Each main file includes Idle, Walk, Run and the fighter's signature clips. Add the 17 shared actions and 12 transitions from `../animations/base-actions.glb` and `../animations/transitions.glb` once. The roster contains 48 distinct clips. Use the matching wardrobe module in `assets-source/characters/`. Bulalord's 2.8 s BakitCupNoodles reaction starts and ends at the Idle seam.

Keep translation, heading, physical interactions and procedural corrections with gameplay. Use Walk at 0.70833 m/s, Run at 3.8 m/s and Sprint at 5.8 m/s. See [transition timing](PHASE-7-1.md).

## Reproduce the checks

Run from a clean checkout with Node 22.14 and the locked dependencies installed via `npm ci`. Use a fresh folder and stop on any failed command.

```powershell
$out = Join-Path $env:TEMP ("pinoy-roster-" + [guid]::NewGuid())
node tools/character-validator/pack-roster.mjs $out
New-Item -ItemType Directory -Path "$out/review/Nice" -Force
node tools/character-validator/review-nice.mjs "$out/review/Nice"
node tools/character-validator/pack-bulalord.mjs "$out/review/Bulalord"
node tools/character-validator/check-bulalord.mjs "$out/review/Bulalord"
node tools/character-validator/check-roster.mjs $out --report
node --experimental-strip-types tools/character-validator/check-environment.mjs $out "$out/environment.json"
node tools/character-validator/build-grip-review.mjs $out $out
node --experimental-strip-types tools/character-validator/visual-contacts/record.mjs "$out/reports/traces.json"
node --experimental-strip-types tools/character-validator/visual-contacts/verify.mjs $out "$out/reports/traces.json" "$out/reports/contacts.json"
node --experimental-strip-types --test tests/*.test.mjs
npm run build
```

For the additional `--examples` check, run `node tools/character-validator/check-roster.mjs $out --examples` against the complete extracted Phase 18 handoff. It contains the earlier standalone Nani and Buni examples. Open `Grip-Review.html` to compare original and trial orientations. To inspect Bulalord locally, start `node tools/character-validator/serve.mjs` and open [the character studio](http://127.0.0.1:5187/bulalord.html).

## Release evidence and limits

- Eight independent actors passed 162,624 shared joint and hand socket comparisons. The validator checks 1,552 distinct looks across the fighters. Steady Run drift peaked at 0.0294 mm horizontally on all eight footwear choices.
- All 16 spawn checks passed. The 56 trial weapon orientations cleared the floor and produced no unintended contact in 244 sampled poses per combination. These are preview rotations. Six raw grip cases per fighter crossed the floor.
- Hybrid knockdown, hang and pickup results matched across all four fighters. Only 4 of 14 ground proxy pickups succeeded per fighter. The latched hang exceeded shoulder-aligned visual reach by up to 532 mm. Retest with real colliders and runtime IK.
- The [visual contact prototype](visual-contacts/README.md) controlled drift and wall overlap in the recorded trials. Verify interrupted blends, wall contact, physical grabbing and multiplayer in the live renderer. No runtime corrections ship in this change.
