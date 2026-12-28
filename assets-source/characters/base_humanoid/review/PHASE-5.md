# Phase 5 · Idle and Walk validation

**Idle passed. Walk passed at its authored pace and failed ground contact at 3.8 m/s.** Hold the normal-speed Walk assignment for the gameplay controller until the team agrees on a faster gait. Both source clips and the [review GLB](base-motion.glb) remain unchanged.

[Replay the comparison locally](http://127.0.0.1:5187/gait.html) · [Open raw measurements](validation.json) · [Review the validation script](../../../../tools/character-validator/check-gait.mjs)

![Side-by-side contact test at lift-off](foot-contact.png)

## What the shoe does

The controller target is 3.8 m/s at commit `30f2533`. Walk takes 0.96 s per full stride. Each shoe is planted for 0.54 s and moves 0.3825 m backward relative to the body. At target speed the body moves 2.052 m in that time. Subtracting the shoe's backward travel leaves **1.6695 m of forward slide**. This happens on both feet even though the clip loops in place.

| Walk playback | Ground speed | Steps per second | Plant time | Forward slide per plant |
| --- | ---: | ---: | ---: | ---: |
| 1× | 0.70833 m/s | 2.08 | 540 ms | Under 0.02 mm peak |
| 1× | 3.8 m/s | 2.08 | 540 ms | 1.6695 m |
| 1.5× | 3.8 m/s | 3.13 | 360 ms | 0.9855 m |
| 2× | 3.8 m/s | 4.17 | 270 ms | 0.6435 m |
| 5.3647× | 3.8 m/s | 11.18 | 101 ms | Under 0.02 mm peak |

At 1×, the planted shoe is effectively stationary near 0.708 m/s. The earlier 0.0719 mm Walk error measured the distance from its intended model-space path. That test alone cannot certify ground contact at another speed.

## Controller replay

The playground uses `PlaceholderRig`. For this test the unmodified controller and physics world ran in Node. The test replayed their positions and headings on the review GLB in a separate Three.js scene calculation. No gameplay substitution, runtime IK, or procedural wobble was applied.

Each lane used a fresh world, one second settling, one second accelerating and turning, then three seconds recorded at 60 Hz. The test sampled six consecutive contacts per lane with linearly interpolated controller transforms. All recorded ticks were grounded.

| Direction | Mean speed | Contact slide range | Ticks below half target speed |
| --- | ---: | ---: | ---: |
| +X | 3.737 m/s | 1.544–1.670 m | 3 of 180 |
| −Z | 3.723 m/s | 1.545–1.670 m | 4 of 180 |
| −X | 3.721 m/s | 1.542–1.670 m | 4 of 180 |

The brief speed dips warrant a separate gameplay review. Their cause was not established. The constant-speed test reproduces the slide independently.

## Clip and transition checks

- Loaded the saved GLB and tracked 21 sole vertices per foot. Each clip was sampled at 960 intervals per cycle for two cycles. Idle's largest horizontal sole-center drift was 0.0016 mm. Its vertical error stayed below 0.004 mm. Walk's vertical error during support stayed below 0.069 mm, with about 101 mm of clearance at peak lift.
- Verified normalized rotation keys, equal loop endpoints, stable root, zero pelvis Z travel, preserved hand anchors, separate one-arm movement and GLB round-trip consistency. The gloved and bare variants each passed all 192 authored pose samples for skin and glove contact checks.
- Repeated the straight-line measurements with 30, 60 and 120 Hz sampling plus the exact contact boundaries. The JSON entries with Hz equal to zero represent the dense reference of 540 intervals per plant. These are sampling rates, not rendering benchmarks.
- Tested ordinary linear Idle ↔ Walk blends in both directions with 32 Walk phases, eight Idle phases and three durations. The worst sampled dip was 15.41 mm below the floor. For a 0.20 s fade, the smallest worst-case dips were 1.91 mm entering Walk at 71.875% of its cycle and 1.93 mm leaving Walk at 68.75%. These are candidate timings for testing, not implemented settings. Transition timing does not correct steady-state slide.

## Recommendation for the lead developer

Retain Idle and use Walk at low measured speeds. If 3.8 m/s stays the target, review a distinct jog or run with shorter contacts and an airborne phase. For example, four steps per second and 0.10 s of support per foot would require 0.38 m of backward shoe travel at that speed. Validate the new silhouette and step timing before adoption. Simply speeding up the current Walk would require 11.18 steps per second. Use runtime foot placement only for remaining small errors.

This pass covers level, straight motion and illustrative transitions. Final in-game behavior during starts, turns, impacts, slopes and IK remains unverified. No production asset was published.

## Reproduce

Run from the clone root with Node 22.14 and the locked dependencies.

```sh
node tools/character-validator/check.mjs
node tools/character-validator/check-rig.mjs
node tools/character-validator/check-skin.mjs
node tools/character-validator/check-skin.mjs --bare
node tools/character-validator/check-skin.mjs --clips
node tools/character-validator/check-skin.mjs --clips --bare
node tools/character-validator/check-motion.mjs
node --experimental-strip-types tools/character-validator/check-gait.mjs --report
node tools/character-validator/serve.mjs
```

Use `--require-match` on the gait check for a stricter check. It exits with code 1 for this GLB because nominal-speed drift exceeds the test's 0.5 mm tolerance. This tolerance is for diagnostics only. The saved measurements identify the exact GLB by SHA-256.
