# Physics Playground architecture

The root Vite app loads the playground through `src/main.ts`. The playground runs locally in a desktop browser.

## Character layers

1. **Core controller** — Rapier resolves movement and contact for a position-based kinematic capsule. The controller owns acceleration, facing, grounding and jumping. Gravity drives dynamic props and is integrated for the kinematic player. The world runs at a fixed 60 Hz. The main loop limits catch-up after stalls and interpolates render transforms between steps.
2. **Animated skeleton** — The placeholder is a hierarchy of Three.js groups with procedural movement on the hips, torso, head and limbs. It follows the controller's interpolated feet position and heading. The camera follows the same position and maintains its own mouse-driven orbit. A Rapier sphere cast shortens the orbit around geometry.
3. **Dynamic hybrid ragdoll** — Reserved for a later milestone. A future ragdoll can consume the animated pose and controller momentum and return a recovery transform before normal movement resumes.

World, player and prop colliders have separate interaction groups. Static geometry and dynamic props participate in character and camera queries. The player's own capsule is excluded from the camera query.

## Proposed GLB conventions

The prototype uses Three.js Y-up, one world unit per meter, local +Z visual forward and a feet-level origin centered between the feet. The placeholder is approximately 1.8 m tall. Confirm forward direction, import scale, root alignment and hand socket transforms with the character team before final rig production.

The placeholder uses independent `LeftHandAnchor` and `RightHandAnchor` groups on the animated arms. A shared GLB rig can map these sockets to hand bones for cosmetic attachments and future interactions. Bind imported clips to the visual rig under the controller root. The prototype expects controller-driven translation, so authored root motion will need to be extracted or kept in place. Keep the collider dimensions independent of meshes, socket positions and cosmetics.
