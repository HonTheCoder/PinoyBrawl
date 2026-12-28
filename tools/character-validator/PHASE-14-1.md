# Pinoy Brawl · Phase 14.1 contact study

**Result** — The original Three.js visual assets can stay as delivered. A separate pose adjustment removed the measured warnings in the recorded tests. The live client remains unchanged. Static in-place clips alone cannot know where the player will turn or how far away the wall is.

Open `Compare.html` from the extracted review package in a WebGL 2 browser. Select a route, drag the time slider backward and play at quarter speed. Peak error selects the closest sampled frame within the original worst plant, or the wall impact. The side-by-side review shows the base fighter. The orange ring marks the ankle projection at touchdown. Corresponding poses use identical root transforms. The numeric results in the viewer summarize the validation run.

## What changed in the review pose

The new study reads the current Idle/Run pose, cumulative Run cycles, blend weight, time, previous motion and an optional known wall plane. It does not read future samples, contact labels, path IDs or controller internals. It writes to a separate preview skeleton. The existing GLBs, keyframe tracks, skin, bone names and hand socket offsets stay unchanged.

- With Run at full weight, hold the ankle position and heading in world space during its support phase. Release the correction over the first part of flight. Steer from measured travel, limit steering during fast spins, shorten unreachable swing targets and solve the two leg segments using their approved lengths.
- During a head-on wall approach, progressively tuck the arms, lean away and reserve toe clearance. This only changes the rendered pose. Hand world positions move with the pose, so samples must stay separate from authoritative interaction targets.

## Measurements

| Base replay or lane | Original peak | Adjusted peak |
| --- | ---: | ---: |
| +X, 16 starting phases | 0.652160 mm | <0.001 mm |
| −X, 16 starting phases | 0.521984 mm | <0.001 mm |
| −Z, 16 starting phases | 0.454378 mm | <0.001 mm |
| Straight route | 0.111788 mm | <0.001 mm |
| 90° turn | 396.569195 mm | <0.001 mm |
| 180° reversal | 348.478034 mm | <0.001 mm |
| Wall approach, sole drift | 2.010772 mm | <0.001 mm |
| Wall approach, visual penetration | 326.702414 mm | 0 mm |

The original tests still reproduce the warnings without the adjustment. The three lanes use 548 complete support intervals after the controller warm-up. They measure running with different starting phases. They do not isolate acceleration.

The four recorded routes use 42 full plants. Checks include 101 samples per complete plant and a 120 Hz grid. Each side uses 21 sole points on the base and six roster footwear choices. The wall pass samples the entire base mesh and all default and optional fighter meshes within 1.25 m of the plane. The smallest remaining gap was 4.828 mm at the footwear. The base replay also passed separate 24, 30, 60, 120, 144 and 240 Hz plant and floor checks without inserted contact boundaries. No extra pelvis drop was measured. See `measurements.json` in the package for counts and per-rate movement.

## Integration limits

Only the review tools apply this correction. No new gameplay dependency, GLB, collision change or physics behavior is required for this demonstration. Live adoption requires the gameplay developer to supply synchronized visual pose, ground and obstacle information after mixer evaluation, and coordinate IK and interaction priorities. The validator uses a flat floor, a single known front-facing wall and grounded Idle/Run playback. It measures drift during complete Run contacts and sole penetration over the trace. It makes no guarantee about sliding in partial fades, arbitrary changes of direction, slopes, corners, carried objects or combat.

A production implementation should reset state on discontinuities, use a safe fallback for unreachable targets and skip or blend out corrections during grabs, strikes, airborne states and ragdoll. Profile on target hardware and test network interpolation separately. This study uses the offline leg solver, which may throw on out-of-range poses.

## Reproduce

Use the Phase 14 checkout and source overlay described in `PHASE-14.md`. The review ZIP includes the additional validator files at their repository paths. Run from the clone root with the locked dependencies installed. Supply the extracted Phase 14 directory containing `assets` and `reports`. Use new output paths for the results and viewer.

```powershell
node --experimental-strip-types tools/character-validator/check-integration.mjs
node --experimental-strip-types tools/character-validator/check-gait.mjs --handoff
node --experimental-strip-types tools/character-validator/check-contact-study.mjs "D:/Phase14/handoff" "$env:TEMP/contact-measurements.json"
node tools/character-validator/offline-contact-study.mjs "$env:TEMP/contact-compare.html"
node tools/character-validator/check-roster.mjs "D:/Phase14/handoff" --examples
```

The first two commands show the original baseline. The third independently checks baseline agreement and the adjusted replay. The generated viewer uses a 120 Hz cache for repeatable scrubbing. Node 22.14 may print an experimental type stripping notice when reading the existing TypeScript controller.
