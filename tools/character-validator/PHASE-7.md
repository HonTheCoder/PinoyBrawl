# Phase 7 · Base humanoid integration review

**Status — standalone checks complete, gameplay review pending.** The test uses the Phase 6 GLB and existing playground controller at commit `0c1101f`. The running game still uses its placeholder. Rig names, facing, scale and grip transforms await team approval.

[Open the controller replay](http://127.0.0.1:5187/integration.html) · [Recorded data](integration.json) · [GLB handoff](../../assets-source/characters/base_humanoid/handoff/README.md)

## Review with the gameplay developer

1. Select **90° turn** and **Match ground travel**. Choose **Slow replay**. The right sole travels 396.57 mm during the contact from 1.885 to 2.015 s. Switch to fixed playback to compare the same controller path with different foot timing. The forward Run alone cannot hold the planted foot through these heading changes. Decide whether to evaluate a turn pose, a pivot clip or gameplay-owned contact correction before authoring new assets.
2. Select **Wall stop** and **Show wall overlap**. The green mark is the near wall plane. At 5.100 s a glove vertex extends 326.70 mm past it. The final idle frame still reaches 275.22 mm through the wall. The controller stays outside. Review a close-wall arm pose or runtime arm adjustment. The visual mesh must not determine collider size or combat reach.
3. Enable **Skeleton**. Gold markers are the two hand anchors. Confirm the grip target and wrist offsets against a one-hand prop and a rigid two-hand prop in the game. A two-handed object needs a dedicated hold pose or runtime adjustment because free-swing spacing changes.
4. Confirm the feet-level origin, 1.8 m neutral height, Y up, +Z provisional forward, bone mapping and socket transforms with the character team. Keep the current shared rig and in-place clips unchanged until approval.

## Foot drift

Peak horizontal displacement of a planted sole vertex from its own touchdown mark. Both columns replay the same recorded world transforms. A distance clock advances once per 1.90 m. A fixed clock advances once per 0.50 s. Each clock produces its own contact times.

| Input path | Travel-based peak | Fixed 1× peak | Maximum heading lag |
| --- | ---: | ---: | ---: |
| Start and stop | 0.11 mm | 63.34 mm | 0.09° |
| 90° turn | 396.57 mm | 181.55 mm | 33.02° |
| 180° reversal | 348.48 mm | 425.79 mm | 142.54° |
| Approach to wall | 2.01 mm | 63.34 mm | 1.79° |

Distance matching works well in the straight trial. It does not account for a planted point rotating around the feet-level origin or sideways movement. The turn produced more drift with distance matching in this particular timing. Each route uses one initial clip phase. The earlier Phase 5.1 straight-lane tests vary onset phase and direction, so their peak values differ.

The drift statistic covers complete, fully weighted Run plants only. During a fade the viewer instead reports current sole depth. The wall row measures complete contacts on approach. The hand overlap check separately includes the stop and the idle period. These measurements do not establish real gameplay safety margins.

## Transitions

Worst sole penetration in selected **0.20 s** linear crossfades, relative to a static feet-level origin.

| Transition | Arbitrary phase sweep | Same-foot midpoint test |
| --- | ---: | ---: |
| Idle → Run | 21.45 mm | 20.34 mm |
| Run → Idle | 21.87 mm | 10.43 mm |
| Walk → Run | 65.45 mm | 7.70 mm |
| Run → Walk | 61.04 mm | 7.72 mm |

The sweep uses 8 start phases of Idle or Walk, 16 of Run and 49 samples per blend for 0.10, 0.20 and 0.30 s in both directions. The comparison centers a Run plant (0.05 s) and the same Walk plant (0.27 s) at half blend weight. Both feet are tested. Idle uses eight offsets. The comparison shows that timing matters. Residual penetration remains. Test contact-aware transitions in the game before adopting blend settings.

## Mount and hand checks

The loaded GLB's `draft_root` followed interpolated feet and heading in all four paths. Each socket held a test point 12 cm along its local Z axis under a translated and rotating mount. Tests sampled 241 poses in each clip against an independent reference clone.

| Grip measurement | Left | Right |
| --- | --- | --- |
| Rest position relative to feet (m) | +0.5863, 0.4886, 0.0635 | −0.5863, 0.4886, 0.0635 |
| Placeholder position (m) | +0.3400, 0.7100, 0 | −0.3400, 0.7100, 0 |
| Separation from previous rest position | 337.23 mm | 337.23 mm |

The hand names match the placeholder. The rest difference reflects the A pose and proportions. Free-swing anchor spacing spans 0.712–0.752 m in Idle, 0.999–1.101 m in Walk and 1.014–1.167 m in Run. These are geometric observations. No IK, physical grip, ragdoll or multiplayer behavior was implemented or tested.

## Reproduce

From the repository root with the locked dependencies installed, run the following commands.

```sh
node tools/character-validator/pack-character.mjs
node --experimental-strip-types tools/character-validator/check-integration.mjs --report
node tools/character-validator/serve.mjs
```

Omit `--report` for a read-only check. The validator checks the GLB hash and records the existing controller in fresh in-memory worlds at 60 Hz. It settles, aligns down the empty −Z lane and stops before recording. Movement starts at 0.50 s, direction changes are requested at 1.75 s, and ordinary release occurs at 3.00 s. For the wall test the fade starts when the origin comes within 0.345 m of the wall. Input releases at 5.75 s. These are test fixtures.

The viewer samples interpolated position and unwrapped yaw. The route tests use 0.20 s Idle/Run fades. Each complete Run contact uses all 21 flat sole vertices, 101 equally spaced times and any intervening controller ticks. The validator verifies the worst vertex and the start and peak locations against the GLB. Root, heading, floor and near-wall overlap checks run at 120 Hz. The wall check tests all 12,426 vertices when the mount is within 1 m of the wall. The viewer renders the recorded path and a wall reference plane without running the gameplay loop.
