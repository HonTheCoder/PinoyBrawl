# Bulalord · Fighter 04

Approved fourth fighter in the [Phase 18 roster](../../../tools/character-validator/PHASE-18.md). This original Three.js caricature uses the supplied photo for the short fringe, expression, bare shoulders and outstretched arm. The steaming soup buckle, shorts, wristbands and sandals are character design choices. The source photo and voice recording are absent from the assets.

## Review

Open `Bulalord.html` from the extracted review folder in a WebGL 2 browser. Press **Bakit cup noodles?!** to see the 2.8 second reaction. Drag the fighter to turn him. Pick Bare or Kanto Jersey, Tsinelas or High Tops, and a Kanto, Sili, Kalamansi or Ube palette. There are 16 combinations.

Use `Bulalord-33.glb` for standalone inspection of the default look. It contains all 33 clips. The modular files in the repository are smaller and share the existing action packs.

## Character integration

- Use `apps/client/public/assets/characters/bulalord/bulalord.glb` for the default visual. Idle, Walk, Run and BakitCupNoodles are embedded. Add clips from the existing `animations/base-actions.glb` and `animations/transitions.glb` exactly once per mixer. The reaction starts and ends at the Idle seam. It has no hit events, sounds or root motion.
- Load `bulalord-options.glb` for the extra wardrobe. Call `wardrobe(main.scene, options.scene)` from `wardrobe.mjs` once per fresh actor. Apply `dress(slots, { ...defaultKit, top: 'KantoJersey', feet: 'HighTops' }, 'Ube')` to change the look. Keep a single active skeleton. The default has 27,326 triangles in five visible meshes with one material.
- Approved 1.8 m scale, +Y up, +Z forward, 20 bones and LeftHandAnchor / RightHandAnchor. Use Run at 3.8 m/s. Leave movement, collision, ragdoll, reach, stats and IK with gameplay.
- The roster checks include this fighter. Fighter selection, live multiplayer and physics integration remain with gameplay. The expression is sculpted and static.

## Reproduce from the repository root

With Node 22.14 and the locked dependencies installed, run these PowerShell commands to check the two modular exports and create a fresh review.

```powershell
$out = Join-Path $env:TEMP ("bulalord-" + [guid]::NewGuid())
node tools/character-validator/pack-bulalord.mjs $out
node tools/character-validator/check-bulalord.mjs $out
node tools/character-validator/offline-bulalord.mjs "$out/Bulalord.html"
```

To regenerate the modular GLBs after editing this fighter, append `--write` to the pack command. For local authoring, run `node tools/character-validator/serve.mjs` and open `http://127.0.0.1:5187/bulalord.html` on a fresh server.

## Coverage

The validator compares the approved rest transforms, inverse binds and original clip tracks, then evaluates 23,232 joint and anchor transforms across 32 shared motions. It samples both sets of shoes, checks 16 independent looks, samples the signature at 120 Hz and tests hand triangles against the head, legs, torso options, shorts, footwear and opposite hand. See `tests.json` and `Khronos.json` in the review package. Results cover sampled poses and steady motion on level ground. Interrupted blends and live interactions require game testing.
