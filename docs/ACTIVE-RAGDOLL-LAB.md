# Active Ragdoll Movement Lab

Run `npm run dev` from the project root and open **/lab.html** on the printed local server. Desktop mouse and keyboard required. The game at **/** still boots through its own entry. The lab imports the shared input sampler, orbit camera, physics constants and base humanoid. Its own world never starts PlayerController, HybridRagdoll, F Carry, the menu or Bulalo Breakdown.

## Hands-on QA

1. Click **Enter lab**. Walk in a circle with WASD. Sprint with Shift, jump with Space, change direction, then stop. Watch the alternating knees, trunk lean and settling time. Check for skidding or excessive bounce.
2. At spawn, aim up and down and hold LMB, RMB and both in turn. Each glove should follow with some lag and release independently. Orbit without moving and check that the character can look around without spinning the planted feet.
3. Press R. Aim about 50° up using the HUD, hold LMB and walk straight toward orange **01**. Stop moving when L shows Grip. Hold Shift and drag the mouse **down** roughly 200 px, then release Shift. Watch hips rise from roughly 0.57 m to 0.94 m. Drag up with Shift to lower. Only fixed holds support this action.
4. Pull up again. Without Shift, look up again to around 50°. Hold RMB until R shows Grip, then let go of LMB. Pull down with Shift again. Repeat with alternating hands. Check that each old anchor holds throughout the transfer. Try swinging with A/D and turning the camera. Try the yellow rail and jump toward teal **02**. There is no automatic top-out.
5. Release both buttons, then try Esc and R separately while hanging. Check both hands release and the player lands or resets. Esc releases pointer capture. Click Resume lab to recapture.
6. Walk up to the yellow (8 kg) and red (24 kg) boxes from the front, looking down about 30°. Reach with both hands, back up and raise aim. Compare drag and lift. Gripping a box must never enable wall pulling.

Judge control response, weight, natural wobble, hand placement and comfort in person. The automated checks measure stability and control transitions only.

## Reference and implementation

Reviewed Wobblefolk commit `aa3d2c41c12b81277bd97d1fd0b94a4a82272953` in a separate checkout. The TypeScript implementation is original. No Unity code, binaries or assets were imported.

| System | Wobblefolk source reviewed | Lab design |
| --- | --- | --- |
| Posture | [BalanceController](https://github.com/Atthree/wobblefolk-active-ragdoll/blob/aa3d2c41c12b81277bd97d1fd0b94a4a82272953/Packages/com.wobblefolk.active-ragdoll/Runtime/Balance/BalanceController.cs) probes ground, regulates lift and applies orientation and yaw torques. | A pelvis ray and mass-scaled height spring share support across pelvis and chest. Bounded angular impulses guide the torso and head and allow lean, twist and roll. Ground lift suspends on takeoff or fixed support. |
| Motors | [RagdollBone](https://github.com/Atthree/wobblefolk-active-ragdoll/blob/aa3d2c41c12b81277bd97d1fd0b94a4a82272953/Packages/com.wobblefolk.active-ragdoll/Runtime/Core/RagdollBone.cs) drives target rotations through configurable joint drives. | Spherical links, angular springs and Rapier revolute motors with explicit limits. Every segment remains dynamic. No second locomotion capsule. |
| Gait | [LocomotionController](https://github.com/Atthree/wobblefolk-active-ragdoll/blob/aa3d2c41c12b81277bd97d1fd0b94a4a82272953/Packages/com.wobblefolk.active-ragdoll/Runtime/Locomotion/LocomotionController.cs) phases legs according to speed, shares drive through the trunk and coordinates jump velocity. | Speed advances counterphased hips and knees. Ankle targets use shin orientation. Assisted horizontal traction distributes acceleration across the body. Mass-proportional jump impulses reach all segments. |
| Hands | [ArmController](https://github.com/Atthree/wobblefolk-active-ragdoll/blob/aa3d2c41c12b81277bd97d1fd0b94a4a82272953/Packages/com.wobblefolk.active-ragdoll/Runtime/Arms/ArmController.cs) queries the hand neighborhood and uses local anchors with breakable joints. | A glove projection, shoulder reach and occlusion ray gate per-hand spherical joints. Contacts are suppressed only within the attached pair. Button release, invalidation, reset or capture loss ends the hold. No force break threshold. |
| Climb | [ClimbController](https://github.com/Atthree/wobblefolk-active-ragdoll/blob/aa3d2c41c12b81277bd97d1fd0b94a4a82272953/Packages/com.wobblefolk.active-ragdoll/Runtime/Arms/ClimbController.cs) stages hanging, pull-up and mantle with chest and hip assistance. | Shift drag changes a bounded vertical offset. The trunk receives a mass-scaled impulse, with opposite reaction at the wrist. Higher anchors take more load during handoffs. Space remains a ground jump. |

### Tuning and limits

- 13 dynamic parts, 65 kg total. Fixed 60 Hz, 20 solver iterations, up to four CCD substeps. Gravity is 9.81 m/s² downward.
- Walk and sprint targets are 3.8 and 5.8 m/s. Jump adds 4.05 m/s. Ground acceleration is capped at 21 m/s². Motor caps for hip, knee, ankle and elbow are 68, 48, 24 and 22 N·m respectively.
- Shoulder to elbow length is 0.231 m. Elbow through glove is 0.358 m. Contact tolerance is 22 mm. Aim slews at 6 rad/s yaw and 5 rad/s pitch. Palm assistance caps at 116 N per hand. The upward camera boom compresses near ground while arm aim keeps its range.
- Pull offset is 0.37–0.88 m at 0.61 m/s. Upward assistance caps at 13.6 m/s² with one loaded wrist and 18 m/s² with shared support. Pull is divided 65% chest and 35% pelvis.
- Skin maps interpolated world orientations to the existing draft bones through bind-axis corrections. Only the pelvis translates. Wrist and forearm share one segment. A different rig needs new bind directions, lengths and joint names.
- Foot placement is assisted and can slide. Self-collision is disabled. The joined forearm can overlap its target as the elbow folds. Only the lab's fixed walls and rails support climbing. No mantling, combat, fall recovery state machine or F carry is simulated here.

## Reproduction

Run from the repository root with Node 24. Browser tests use Chrome and playwright-core as in the existing menu suite. Set NODE_PATH to its parent node_modules if installed externally. Set BRAWL_URL to the running Vite root, including the trailing slash.

```sh
npx tsc --noEmit --strict
node --test tests/*.test.mjs
node tests/active-lab.browser.mjs
node tests/menu.browser.mjs
npm run build
node --input-type=module -e "import { build } from 'vite'; await build({ base: './', build: { outDir: 'dist/active-lab', emptyOutDir: false, rolldownOptions: { input: 'lab.html' } } })"
```

The main build clears dist, so build the lab second. Serve dist/active-lab over HTTP for the standalone production preview. The lab browser test uses real keyboard, pointer lock and button actions plus scripted relative mouse deltas. The headless rig test parses the actual GLB and stubs image decoding. The browser loads the textures.

During the experiment, seven fixed-step approaches at 0.73–1.20 radians of initial aim each completed four alternating transfers. Peak chest tilt was 10.5° and the largest transient body joint gap was about 21 mm. These results apply to those scripted paths. They do not establish human playability or stability under arbitrary collisions.

## Wobblefolk reference license

[Upstream MIT license](https://github.com/Atthree/wobblefolk-active-ragdoll/blob/aa3d2c41c12b81277bd97d1fd0b94a4a82272953/LICENSE)

```text
MIT License

Copyright (c) 2026 Abdulkadir Tiryaki

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
