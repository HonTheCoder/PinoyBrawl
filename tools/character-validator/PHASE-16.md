# Phase 16 · Approved character handoff

The three approved fighters share the locked 1.8 m rig, +Y up and +Z forward. Keep all 20 bones, their parent relationships and the independent LeftHandAnchor and RightHandAnchor sockets. See the [rig manifest](../../assets-source/characters/base_humanoid/rig/approved-rig.json).

## Load one fighter

Paths below are relative to `apps/client/public/assets/`. The current playground still uses its own visual stand-ins. These files are ready for the gameplay developer to connect.

| Fighter | Model and optional wardrobe under characters/ | Embedded clips | Total with both packs |
| --- | --- | ---: | ---: |
| Nani Pakyaw | nani-pakyaw/nani-pakyaw.glb · nani-pakyaw/nani-options.glb | 7 | 36 |
| Buni Fouler | buni-fouler/buni-fouler.glb · buni-fouler/buni-options.glb | 10 | 39 |
| Nice Gondo | nice-gondo/nice-gondo.glb · nice-gondo/nice-options.glb | 7 | 36 |

- Load the fighter once per visual instance with an independent skeleton and mixer. Use the matching wardrobe module under `assets-source/characters/` for slot and palette rules. Each fighter has 512 tested looks. Keep gameplay collision, mass, reach and strength independent of appearance.
- Use the embedded Idle, Walk, Run and signature clips. Add the 17 shared clips from `animations/base-actions.glb` and 12 transitions from `animations/transitions.glb` to the same actor. Share clip data across actors. The reference `characters/base-humanoid.glb` is unnecessary for playing the fighters.
- Keep world translation and heading with the controller. Use Walk at 0.70833 m/s, Run at 3.8 m/s and Sprint at 5.8 m/s at normal playback speed. See [transition timing](PHASE-7-1.md). Apply procedural effects and IK after mixer evaluation.

## Reproduce the standalone checks

Use Node 22.14.0 and the locked dependencies (`npm ci`) from a clean checkout. Run each PowerShell command from the repository root after the preceding step succeeds. Use a fresh output path.

```powershell
$out = Join-Path $env:TEMP ("pinoy-roster-" + [guid]::NewGuid())
node tools/character-validator/pack-roster.mjs $out
New-Item -ItemType Directory -Path "$out/review/Nice" -Force
node tools/character-validator/review-nice.mjs "$out/review/Nice"
node tools/character-validator/check-roster.mjs $out --report
node --experimental-strip-types tools/character-validator/check-environment.mjs $out "$out/environment.json"
node tools/character-validator/build-grip-review.mjs $out $out
Get-ChildItem "$out/assets" -Recurse -Filter *.glb | ForEach-Object {
  $file = $_.FullName
  $public = Join-Path 'apps/client/public' $file.Substring($out.Length + 1)
  if ((Get-FileHash $file).Hash -ne (Get-FileHash $public -ErrorAction Stop).Hash) { throw $public }
}
```

Open `Grip-Review.html` in the output directory. Switch sides and compare the raw socket with the trial orientation for each weapon. The optional roster flag `--examples` requires the separate Nani and Buni examples included with the offline handoff. Use the [roster test description](PHASE-14.md) for coverage details. The older source overlay is obsolete for this checkout.

## What needs live integration

The standalone roster passed 116,160 joint and socket comparisons and steady ground checks for all six footwear choices. Trial grip rotations cleared the floor in 42 fighter, hand and weapon combinations. These checks use test instances and sampled poses. They do not demonstrate live gameplay support.

1. Replay starts, reversals, turns and wall contact. The raw controller shows foot drift and glove penetration. Test the [visual contact prototype](visual-contacts/README.md) with real controller timing and collision normals.
2. Map hybrid ragdoll and ledge goals to the visual arm chain. A shoulder-aligned target exceeded the visual arm reach by up to 532 mm. A rigid whole-body offset still left up to 120 mm of two-hand error in a separate hang trial. Avoid stretching bones or changing gameplay reach.
3. Recheck weapon selection with actual colliders and both hands. Only 4 of 14 ground-level proxy cases succeeded per fighter. Raised test targets improved selection to 14 of 14 in a separate experiment. Evaluate pickup targeting and approach poses with the gameplay developer. Keep visual grip offsets separate from physical targeting.
