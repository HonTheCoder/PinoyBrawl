# PINOY BRAWL • Character update through Phase 6

The shared base fighter is ready for gameplay integration testing. We built the editable model and animations in Three.js and delivered one optimized GLB with Idle, Walk and Run. Gameplay, physics and multiplayer code remain unchanged.

| Phase | Completed |
| --- | --- |
| 1 · Model | Original 1.8 m stylized humanoid with sculpted hair, expressive brows, athletic kit, red boxing gloves and broad shoes. |
| 2 · Rig | Shared 20-bone skeleton with separate hands, arm and leg chains, plus two attachment sockets. Naming and facing remain open for approval. |
| 3 · Skinning | Refined shoulders, elbows, knees and rigid glove binding. Tested the same rig with gloves and bare hands. |
| 4 · Animation | Created looping in-place Idle and Walk. Kept world movement and procedural physics with gameplay. |
| 5 · Validation | Measured foot contact, looping and transitions. Walk fits about 0.71 m/s and slides 1.67 m per plant at 3.8 m/s. |
| 5.1 · Run | Created a dedicated 3.8 m/s Run with four steps per second. At steady speed, peak slip stayed below 0.03 mm per shoe. |
| 6 · Handoff | Reduced GLB size by 21.89% to 816.5 KiB. Preserved all three clips exactly. Khronos reported zero errors and warnings. Tested independent animation for up to eight fighters in a standalone viewer. |

**Gameplay recommendation** — Use Run for the 3.8 m/s target. In replay, matching playback to measured travel reduced peak slip during speed changes from 126.93 mm to 0.65 mm. Two directions still exceeded the 0.5 mm review threshold at the shoe edges. This behavior needs in-game review.

**Next decision** — Confirm scale, facing, root, bone names and grip offsets. The gameplay developer can then test controller binding, transitions, IK, grabbing and full-scene performance. Fighter variants, modular cosmetics, sprint, combat and recovery clips follow base approval.

The package contains `base-humanoid.glb`, the [technical handoff](README.md), validation reports and review media. The character branch is `CHARACTER-&-COSMETICS-ASSIGNMENT`. The handoff is local and has not been pushed.
