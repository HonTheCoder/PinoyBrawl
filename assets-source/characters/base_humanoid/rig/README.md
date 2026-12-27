# Shared humanoid • Phase 3 skinning review

The [Three.js draft](draft-rig.mjs) follows the [playground architecture](../../../../docs/ARCHITECTURE.md) at commit `30f2533`. The model and tests live outside the game. The draft supplies a visual hierarchy and attachment nodes. The gameplay developer still owns controller binding, IK, collision, procedural motion and ragdoll.

## Reference frame under review

- The neutral A pose measures 1.800 m from the soles to the hair tip. The scene uses meters and Y up. The feet-level mount has identity transforms. The current study faces +Z with the character's left toward +X.
- The game can mount `root` at the interpolated feet position and apply heading there. The draft's separate facing group rotates the mesh, bones and sockets together. Pass a yaw in radians via `facingYaw` for axis tests. The preview does not animate world translation.
- Each role below currently receives the prefix `draft_`. Pass a `names` object keyed by role to evaluate another naming scheme. For example, `createDraftHumanoid({ names: { leftHand: 'test_L' }, facingYaw: Math.PI })` exercises the alternative config. Names and facing are provisional.

## Twenty joint roles

| Parent | Chain | Joint purpose |
| --- | --- | --- |
| Facing group | root → pelvis → spine → chest → neck → head | Ground reference, body sway and head motion |
| chest | leftShoulder → leftUpperArm → leftForearm → leftHand | Clavicle, shoulder pivot, elbow, wrist |
| chest | rightShoulder → rightUpperArm → rightForearm → rightHand | Clavicle, shoulder pivot, elbow, wrist |
| pelvis | leftThigh → leftShin → leftFoot | Hip, knee, ankle |
| pelvis | rightThigh → rightShin → rightFoot | Hip, knee, ankle |

At rest the bone bases are aligned with the model axes. Local translations encode segment directions. The elbows sit slightly behind the shoulder-to-wrist line and knees sit slightly ahead of the hip-to-ankle line. A two-segment arm solver can use the upper arm, forearm and hand pivots. Account for the socket offset when converting a desired grip position to a wrist target.

## Hand socket review

The original [placeholder](../../../../src/animation/PlaceholderRig.ts) uses the exact names below. Both are non-bone children of the associated hand. Local socket orientations are identity for review. Coordinates are XYZ in meters, rounded to four decimals.

| Group | Offset from wrist | Draft rest position relative to feet | Placeholder before animation |
| --- | --- | --- | --- |
| LeftHandAnchor | (+0.0586, −0.1007, +0.0274) | (+0.5863, 0.4886, 0.0635) | (+0.3400, 0.7100, 0) |
| RightHandAnchor | (−0.0586, −0.1007, +0.0274) | (−0.5863, 0.4886, 0.0635) | (−0.3400, 0.7100, 0) |

The wider, lower rest positions reflect the A pose and hand proportions. The draft and the placeholder have different limb lengths. Do not copy the placeholder's local transforms into the new rig. Resolve gameplay reach and contacts from the controller's approved rules. Switching between red gloves and bare hands leaves the skeleton and socket transforms identical.

## Handoff checks

Review the name map, axis, scale reference, root and palm offsets with the gameplay developer before freezing the rig. Test a one-hand grip and a two-handed prop in the playground after the developer connects the visual rig. Animated transitions, runtime IK, physical contacts and recovery still need validation.

## Skin binding

[Skin weights](skin-weights.mjs) are generated once at model construction. They travel in standard glTF joint indices and weights. No runtime deformation scripts or extra bones are required.

- The jersey shares a small amount of shoulder motion at its upper corners. The sleeve cap blends with the clavicle near the torso, while the trim follows the upper arm.
- Elbow and knee weights use a broader transition on the inside of each bend. Support rings distribute compression across the forearm and around the knee. The shorts blend the upper thigh with the pelvis.
- The wrist transition starts farther up the forearm when gloves are present. Each glove, including its thumb, trim and cuff, is rigidly bound to one hand. The bare-hand variant uses the same pivots and sockets.
- The eight inspection poses include an approximately 109° elbow and knee flexion test. Test angles are visual checks and do not specify gameplay joint limits.

The surface consists of intentionally overlapping closed forms. The automated checks sample limb contact and face orientation. They do not detect every possible self-intersection or establish a safe range for ragdoll simulation.

See the [viewer and test commands](../../../../tools/character-validator/README.md) and the [skeleton overlay](../review/draft-skeleton.png).
