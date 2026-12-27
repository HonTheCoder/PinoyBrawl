# Phase 5.1 • In-place Run at 3.8 m/s

[Character Studio](http://127.0.0.1:5187/) · [Compare shoe contact](http://127.0.0.1:5187/gait.html) · [Video](run-3-8.mp4) · [Review GLB](base-motion-run.glb) · [Measurements](validation-run.json) · [Animation source](../animations/run.mjs)

**Ready for review at steady speed.** At 3.8 m/s and 1× playback, horizontal drift stayed below 0.030 mm across both soles. The existing controller sometimes traveled less than expected. At fixed playback, drift then reached 126.93 mm. The distance-based playback experiment reduced the worst case to 0.653 mm or less. It runs only inside the validator.

## Clip and handoff

The review GLB contains Idle, Walk and Run. The first two clips match the original [two-clip GLB](base-motion.glb) in duration, track names, interpolation, timestamps and values. The shared draft rig, skin weights, hand sockets and mount are unchanged. The study uses meters, Y up and local +Z forward. Names and facing still need team approval.

| Run at 1× | Value |
| --- | --- |
| Full cycle | 0.50 s, 1.90 m of corresponding ground travel |
| Cadence | 4 steps/s, 0.95 m per step |
| Left support | 0.00–0.10 s |
| Right support | 0.25–0.35 s |
| Both feet airborne | 0.10–0.25 s and 0.35–0.50 s |
| Backward movement per plant | 0.38 m |
| Tracks | 19 local quaternions and one pelvis position, 161 samples each including the closing key |

The shorter contact supports the character's short legs. The recovery arc lifts the heel and brings the knee forward. The shoulders counter the hips and the gloves clear the shorts. The pelvis stays at constant local Z. There are no root, facing, socket or world position keys. The GLB has no runtime IK, physics or procedural wobble.

For the gameplay developer, review advancing Run by **one cycle per 1.90 m of actual forward ground travel** during straight running. The controller calls its 3.8 m/s target `WALK_SPEED`. Keep the existing Walk for its authored 0.708 m/s pace. Run has only been evaluated for forward travel. Turns, sidesteps, collisions, slopes, starts, stops, crossfades involving Run and 5.8 m/s sprint remain outside this test. No integration changes are included.

## Steady-speed results

![Contact comparison](run-contact.png)

The viewer shows the horizontal displacement of the selected sole center along the lane at the current point in its plant. Its two-second replay normalizes the two different contact lengths. The automated check measures the peak horizontal distance of each of 21 flat-sole vertices per shoe from its own landing mark, including lateral motion. The frame schedules sample the imported clip at 24, 30, 60, 90, 120, 144 and 240 Hz with eight offsets each, plus 2,001 equally spaced samples per contact. These are sampling schedules, not GPU frame-rate benchmarks.

| Measurement | Left | Right |
| --- | ---: | ---: |
| Peak horizontal drift | 0.029362 mm | 0.029355 mm |
| Horizontal drift at lift-off | 0.000014 mm | 0.000014 mm |
| Maximum absolute floor error in support | 0.121197 mm | 0.121197 mm |
| Peak clearance of lowest sole point | 113.42 mm | 113.42 mm |

The steady-speed check enforces a 0.5 mm review tolerance. The small vertical error includes slight floor penetration between keys. The swing check found positive clearance from 5 ms after takeoff until 5 ms before touchdown. Walk at the same 3.8 m/s and 1× playback slides 1.6695 m over its 0.54 s contact.

## Controller replay

The validator runs the existing controller and playground in memory. Each lane settles for 60 ticks and moves forward for 60 ticks before recording 180 ticks at 60 Hz. Eleven of 540 recorded ticks fell below half the target speed. Two playback comparisons use the same interpolated positions and headings. Each cell shows the worst horizontal displacement during a complete plant across 16 phase offsets, including tick boundaries and 101 samples per contact.

| Lane | Mean speed | Fixed 1×, full sole | Distance matched, full sole | Distance matched, center |
| --- | ---: | ---: | ---: | ---: |
| +X | 3.74 m/s | 63.441 mm | 0.652 mm | 0.441 mm |
| −Z | 3.72 m/s | 63.418 mm | 0.454 mm | 0.332 mm |
| −X | 3.72 m/s | 126.926 mm | 0.522 mm | 0.386 mm |

**Two distance-matched lanes still exceed 0.5 mm at the sole perimeter.** Matching travel compensates for speed differences. Small changes in heading and sideways travel can still move the shoe edges. Check these cases again during gameplay integration. The replay records warnings separately from the steady-speed gate.

## Reproduce from the clone root

```sh
node tools/character-validator/check-rig.mjs
node tools/character-validator/check-skin.mjs --clips
node tools/character-validator/check-skin.mjs --clips --bare
node tools/character-validator/check-skin.mjs --run
node tools/character-validator/check-skin.mjs --run --bare
node tools/character-validator/check-motion.mjs --with-run --save-review
node --experimental-strip-types tools/character-validator/check-gait.mjs --run --report --require-match
node tools/character-validator/serve.mjs
```

The Run skin checks cover 160 unique keys and 160 midpoints per variant. The motion check exports and reloads the GLB, verifies the original clips, loop seams, root, shoe support and source-to-import pose agreement. The gait check reads the saved file. Its Run results live in `run` and `traces[].runReplay`. The original Walk rate comparisons and Idle/Walk fades remain in the report for reference. The viewer verifies the report's SHA-256 against the file before displaying either pane.
