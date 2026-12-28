# Phase 4 • Base humanoid loops

[Review GLB](../review/base-motion.glb) · [Side-by-side preview](../review/idle-walk.mp4) · [Character Studio](../../../../tools/character-validator/README.md)

Both clips use the same provisional 20-bone rig. The feet-level mount, facing group, root joint and hand sockets have no animation tracks. The pelvis moves locally along X and Y, with constant Z. Rotation tracks use local quaternions. Sampling the limb geometry during authoring keeps the shoe marks consistent. Ordinary Three.js clip playback is sufficient. No gameplay IK, wobble, grab constraints or physics have been baked into the clips.

| Clip | Loop | Timing and intent |
| --- | --- | --- |
| Idle | 3.20 s | Soft guard, breathing, weight shift and a glance. Both feet remain planted. |
| Walk | 0.96 s | Two steps, with opposite glove swing, hip lift and counter-rotation of the upper body. |

## Walk timing for integration

The draft faces local +Z. Left contact starts at 0 s, right contact at 0.48 s. A foot is down for 0.54 s, then swings for 0.42 s. The sole moves backward uniformly by 0.3825 m during support. The root stays still. Ground speed corresponding to the clip at 1× is 0.68 m per 0.96 s, about **0.708 m/s**.

The playground currently uses 3.8 m/s for walking. Directly playing this clip at 1× at that speed would cause visible sliding. Matching by playback speed alone would require about 5.36× and would lose the intended cadence. Review locomotion blending, stride and contact handling with the gameplay developer before integrating. The clip does not change the controller or grant gameplay reach.

## Authoring and validation

Build the clips from a fresh rig in bind pose. The factories read the rig's current joint names, so regenerate after an approved rename. Each clip contains 96 key intervals and an exact closing key. The same clip data works on the gloved and bare-hand variants. The preview uses one of each clip on separate copies of the gloved rig.

Run from the clone root with the locked dependencies installed.

```sh
node tools/character-validator/check-motion.mjs --save-review
node tools/character-validator/check-skin.mjs --clips
node tools/character-validator/check-skin.mjs --clips --bare
```

The motion check reimports the binary and samples two periods per clip, comparing the shoe paths, world root and deformed mesh against the source. The skin checks inspect 192 authored poses per variant for folds, limb contact and hand clipping against the torso and same-side shorts and leg. These are asset checks. The gameplay integration pass is still pending.
