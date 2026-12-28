# Physics Playground controls

Select **Click to play** to capture the mouse in a desktop browser.

| Input | Action |
| --- | --- |
| WASD | Move relative to the camera |
| Mouse | Orbit and aim |
| Shift | Sprint |
| Space | Jump |
| Hold left mouse button | Reach and grab with the left hand |
| Hold right mouse button | Reach and grab with the right hand |
| Release a mouse button | Release that hand's grip |
| Tap F with both hands free | Pick up a nearby prop |
| Tap F while carrying | Drop the prop |
| Hold and release F while carrying | Charge and throw |
| Esc | Release the mouse and manual grips; pause F carry aim and cancel charge |

A subtle highlight marks available props. Holding a mouse button extends that arm even when nothing is in reach. Aim at a nearby prop and keep holding to grip it. Walk to drag it, look up to lift it, or turn to swing it. Use both buttons for a stronger lift on one prop or to grip separate props. Release either button to free that hand.

Tap F with both hands free to pick up a nearby prop in front of the character. A clear camera aim takes priority. If the camera is pointed elsewhere, F checks the space in front of the character. Both hands need a clear path within reach. The prop stays carried while you walk, sprint, or turn. Look up or down to raise or lower it and turn the camera to guide it sideways. Tap F again to drop it, or charge and release F to throw. Losing pointer lock cancels charge and pauses aim. Click to play to resume steering the same load.

To hang, aim a reaching hand at a grippable surface and keep its mouse button held. Use WASD to swing, look down to pull up, and look up to lower while still attached. On the practice wall or climbing block, keep one button held, release the other, then look up toward the face and press the free hand's button again to catch a higher point. Look down to pull up to the new grip and repeat with the opposite hand. Releasing the last hand lets the player fall when airborne.

To stand on the step-up platform or the taller climbing block, secure both hands near the top edge on the same face. Look down and move toward the face with WASD. The capsule checks for room to rise and land. Once standing, release both grips to walk normally.

Hold F for at least 0.2 s to throw on release. Full charge takes 1.5 s. The development HUD shows grip state, the carried prop and its weight class, and throw charge and readiness.

## Jointed humanoid QA

Open the development server with `?hybrid=1` to enable the Milestone 1D prototype. Load the same page without that query to compare the standard playground. The existing controls apply in both modes. K triggers a test knockdown in the prototype while the mouse is captured.

1. Walk, sprint, jump, and rotate the camera. Verify the HUD shows the kinematic controller while moving normally.
2. Grab a wall with one hand. Look down to pull up, steer sideways, and rotate the camera. The fixed hand should stay put while the torso and legs move independently. Look up with the free hand idle to lower.
3. At the climbing block, keep the supporting hand held, aim upward with the free hand, and re-grab higher. Look down and repeat. With both wrists near the lip, look down and move into the face to stand on the deck. Release each button and check independent cleanup.
4. Release both hands in midair. Check that the jointed body falls, searches for a clear standing space, and returns to normal locomotion.
5. Pick up a prop with F, then press K while carrying. Check that the prop releases, the body falls, and movement resumes after recovery. Verify F pickup, drop, charge, and throw again after standing.
