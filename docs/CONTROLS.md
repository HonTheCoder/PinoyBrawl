# Pinoy Brawl controls

Select **Play** to enter Bulalo Breakdown with the integrated humanoid. **Settings** changes mouse sensitivity, camera Y inversion, graphics quality and supported fullscreen. Y inversion applies to view direction only. A downward Shift drag still pulls up.

Esc releases the mouse and manual grips and pauses local public gameplay. Use **Resume** to continue, or **Return to main menu** to reset the session. If fullscreen consumes Esc, press it again to release the mouse.

Development routes use **Click to play**. Open `/?scene=playground` for the original course, `/?hybrid=1` for the jointed prototype, `/?hybrid=1&character=base` for the humanoid course, or `/?scene=bulalo` for arena diagnostics. Production ignores these test flags.

| Input | Action |
| --- | --- |
| WASD | Move relative to the camera |
| Mouse | Orbit freely and aim free hands. Fixed grips stay put. |
| Shift | Sprint while grounded and moving without a support grip |
| W + look down | Pull up while moving into a wall supported by a locked hand |
| Shift + drag down / up | Manually pull up / lower while anchored. Hold Shift through the stroke. |
| Space | Jump during normal movement. Suspended jumps are discarded. |
| Hold left mouse button | Reach and grab with the left hand |
| Hold right mouse button | Reach and grab with the right hand |
| Release a mouse button | Release that hand's grip |
| Tap F with both hands free | Pick up a nearby prop |
| Tap F while carrying | Drop the prop |
| Hold and release F while carrying | Charge and throw |
| Esc | Release the mouse and manual grips; pause F carry aim and cancel charge |

A subtle highlight marks available props. Holding a mouse button extends that arm even when nothing is in reach. Aim at a nearby prop and keep holding to grip it. Walk to drag it, look up to lift it, or turn to swing it. Use both buttons for a stronger lift on one prop or to grip separate props. Release either button to free that hand.

Tap F with both hands free to pick up a nearby prop in front of the character. A clear camera aim takes priority. If the camera is pointed elsewhere, F checks the space in front of the character. Both hands need a clear path within reach. The prop stays carried while you walk, sprint, or turn. Look up or down to raise or lower it and turn the camera to guide it sideways. Tap F again to drop it, or charge and release F to throw. Losing pointer lock cancels charge and pauses aim. Click to play to resume steering the same load.

To hang, aim at a grippable surface and keep the mouse button held until the hand locks. Use WASD to swing. Orbit freely to plan the next reach. Hold Shift and drag down to pull up or drag up to lower. Release Shift to stop the stroke. Gravity and momentum still act on the body.

For an alternating climb, look up and hold one mouse button until the wrist locks. Hold W into the wall and look down to pull your body up. Look higher and hold the other mouse button. Wait for the new wrist to lock before releasing the first. Repeat on the opposite side. Releasing the final hand while airborne lets the player fall.

Walk into a low fixed curb to step up. On a low ledge, one locked hand is enough to pull over the lip. Use both hands near the top of a taller platform. Hold W toward the face and look down, or use a downward Shift drag while moving into it. The capsule checks for room to rise and land. Release the grips after standing.

Hold F for at least 0.2 s to throw on release. Full charge takes 1.5 s. The development HUD shows grip state, the carried prop and its weight class, and throw charge and readiness.

## Jointed humanoid QA

Compare the jointed prototype and the original course using the development routes above. K triggers a test knockdown in hybrid development scenes while the mouse is captured.

1. Walk, sprint, jump, and rotate the camera. Verify the HUD shows the kinematic controller while moving normally.
2. Grab a wall with one hand. Orbit without Shift and check for zero pull aid. Shift-drag down, steer sideways, then Shift-drag up. The fixed hand should stay put while the torso and legs move independently.
3. At the climbing block, aim upward with the free hand and re-grab higher. Shift-drag down and repeat. With both wrists near the lip, Shift-drag down while moving into the face to stand on the deck. Release each button and check independent cleanup.
4. Release both hands in midair. Check that the jointed body falls, searches for a clear standing space, and returns to normal locomotion.
5. Pick up a prop with F, then press K while carrying. Check that the prop releases, the body falls, and movement resumes after recovery. Verify F pickup, drop, charge, and throw again after standing.
