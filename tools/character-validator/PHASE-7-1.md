# Phase 7.1 · Contact-preserving transitions

[Transition comparison](http://127.0.0.1:5187/transitions.html) · [Path studies](http://127.0.0.1:5187/integration.html) · [Review animations](transitions.glb) · [Measurements and exact timings](transitions.json)

**Ready for character review.** The separate review GLB contains 12 one-shot in-place clips and a reference bone hierarchy. Use the Phase 6 fighter for rendering. Load its scene and the review animations separately with GLTFLoader. Bind the review tracks by name to the fighter's mixer. Keep the original Idle, Walk and Run loops. The four recorded-path studies live only in the validator.

## Timing contract for the gameplay developer

Choose the suffix for the supporting foot, `_L` or `_R`. At the specified time in the source loop, play the transition once at 1× with full weight. At its final key, continue at the indicated time in the destination loop. Times are seconds within each loop. Left and right columns use the same travel and duration. The clip itself never moves the world root.

| Name prefix | Duration | Left entry → exit | Right entry → exit | Forward travel |
| --- | ---: | --- | --- | ---: |
| IdleToWalk | 0.32 | 0 → 0.430 | 0 → 0.910 | 0.11333 m |
| WalkToIdle | 0.32 | 0.110 → 0 | 0.590 → 0 | 0.11333 m |
| IdleToRun | 0.15 | 0 → 0.100 | 0 → 0.350 | 0.19000 m |
| RunToIdle | 0.15 | 0 → 0 | 0.250 → 0 | 0.19000 m |
| WalkToRun | 0.14 | 0.092706 → 0.100 | 0.572706 → 0.350 | 0.31558 m |
| RunToWalk | 0.14 | 0 → 0.447294 | 0.250 → 0.927294 | 0.31558 m |

These samples test specific phase and speed curves. For normalized time u, IdleToRun travels 0.19 × u³ meters, RunToIdle travels 0.19 × [1 − (1 − u)³] meters. Other transitions use linear velocity ramps between 0, 0.708333 and 3.8 m/s as appropriate. See `travelAt` in [the authoring module](author-transitions.mjs). The existing controller owns actual travel. Differences in acceleration, interrupted transitions or phase offsets can reintroduce slip. The Idle connection uses its loop seam. Evaluate matching the upper body from other Idle phases without delaying player input. No runtime scheduling or control changes are included.

## Export checks

At 513 samples per clip, the worst horizontal displacement of a support-sole vertex was 0.07956 mm. The largest depth below the floor across the two soles was 0.11769 mm. The exported endpoint poses differed from the matching source poses by at most 0.00007 mm over the skinned vertices. All 12 clips use the existing local joint tracks. The separate GLB passed the Khronos validator without errors or warnings.

| Matched start and end conditions | Linear blend drift | Authored drift | Linear depth | Authored depth |
| --- | ---: | ---: | ---: | ---: |
| Idle ↔ Walk | 29.241 mm | 0.004 mm | 4.803 mm | 0.002 mm |
| Idle ↔ Run | 78.140 mm | 0.080 mm | 15.211 mm | 0.116 mm |
| Walk ↔ Run | 55.953 mm | 0.053 mm | 7.428 mm | 0.118 mm |

Each cell shows the maximum across both directions and both support feet. The reference crossfade uses the same duration, entry and exit poses and travel as its authored counterpart. The larger figures in Phase 7 came from a sweep across arbitrary phase combinations. They are a separate experiment.

## Earlier warnings

The [original controller replay](PHASE-7.md) rotates the visual root while a Run foot is planted. A timing adjustment alone cannot compensate for a changing heading. Contact targets for the offline studies use known start and end positions and yaw. The reversal includes a gathering step and a deeper knee bend. At the wall, the shoulders lean back, the elbows tuck and the forward toe pulls back. The recorded positions, headings and contact intervals are unchanged.

| Recorded path | Original distance-matched drift | Study drift | Study floor depth |
| --- | ---: | ---: | ---: |
| Start and stop | 0.112 mm | 0.019 mm | 0.056 mm |
| 90° turn | 396.569 mm | 0.019 mm | 0.055 mm |
| 180° reversal | 348.478 mm | 0.119 mm | 0.119 mm |
| Wall approach | 2.011 mm | 0.019 mm | 0.059 mm |

The original 326.70 mm wall overlap was absent in the sampled study. All mesh vertices were checked at 240 Hz within one meter of the wall. Floor checks used 960 Hz. Peak plant drift uses the same 21 sole vertices and complete contact windows as Phase 7. The additional push-off, pivot and final stationary windows were checked separately. Their sampled drift stayed below 0.005 mm. These tests do not cover every instant of possible partial contact.

**The turn, reversal and wall studies depend on future positions in four fixed recordings.** They illustrate feasible visual poses. They are excluded from the transition GLB and cannot guarantee the same result for live player input. The gameplay developer still needs to decide on runtime contact handling, grip offsets, clearance rules and interrupted transitions. No hand sockets, collider dimensions or rig conventions changed.

## Reproduce from the repository root

```sh
node tools/character-validator/pack-character.mjs
node tools/character-validator/check-transitions.mjs --report
node tools/character-validator/check-skin.mjs --transitions
node tools/character-validator/check-skin.mjs --transitions --bare
node tools/character-validator/check-skin.mjs --studies
node tools/character-validator/serve.mjs
```

The transition check reads the saved Phase 7 traces and verifies the Phase 6 GLB hash. Omit `--report` to skip writing the new review GLB and measurements. Select **Authored path study** in the replay, pause at a contact and switch to **Match ground travel** to compare the same instant. The transition page shows the separate exported clips against linear blending.
