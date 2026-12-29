# Local development

Run `npm ci` from the project root on a fresh checkout, then start the game with `npm run dev`. Use the local URL printed by Vite. Open `/lab.html` on that server for the movement lab.

If Vite reports “Found another Vite dev process for this project”, open the URL in the message. The running server already picks up source changes. To restart, stop it with Ctrl+C in its own terminal before running `npm run dev` again. Changing the port alone does not clear the project lock.

## Play with friends

Use Node 22.18+ with its built-in TypeScript support. Both `npm run dev` and `npm run preview` mount the room service on the same HTTP server at `/brawl`. A static copy of `dist` alone has no room service. After changes to server modules restart the Node process.

1. Choose **Fighters** to inspect and select Nani, Buni, Nice or Bulalord. Drag the model to turn it and scroll to zoom. **Play** runs a local CPU duel. Choose Easy, Normal or Hard under **Settings → Solo CPU**. Verify optional local recordings with **Test voice**.
2. Open **Private Room** on two to four clients connected to the same server. Enter a nickname and select a fighter. One player selects **Gumawa ng room**. The others use the six-character code and **Sumali**.
3. Each player clicks **Ready**. The host clicks **Simulan**. Once the arena loads, click **Laban!** to capture the pointer. Esc opens the room controls. Gameplay continues unless the host pauses. Results support a unanimous rematch or returning to the lobby.
4. **Open mic** opts into voice. Select a microphone after granting permission, mute individual peers, or use the voice volume slider. M mutes your own mic when the key has no other binding. **Voice off** releases the microphone. Leaving the room also stops the tracks. Settings → Voices & meme clips controls game samples separately.
5. When eliminated, press **1** for Cinematic, **2** for Follow, or **3** for Free. Use **← / →** to cycle survivors. In Free, move with WASD and use Space to rise or Shift to descend.

For a trusted LAN, run `npm run dev -- --host 0.0.0.0` and use the printed network URL on the other device. Do not publish a development server to the internet. Microphones require [a secure origin](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia), generally HTTPS or loopback. A LAN IP over plain HTTP is insufficient for voice.

For testing across networks use a trusted HTTPS reverse proxy that preserves Host and upgrades WebSockets at `/brawl`. The default peer connection uses local ICE candidates. Configure `VITE_ICE_SERVERS` with a JSON array of RTCIceServer entries for STUN and [TURN relay](https://webrtc.org/getting-started/turn-server). Browser configuration is public. Never embed a long-lived TURN secret. Use short-lived credentials for a private test. Hosting, credential issuance and public matchmaking are outside this local setup.

## Checks without mouse capture

With Node 22.18 or later, run these from the project root.

```sh
node --test tests/*.test.mjs
node tests/room.integration.mjs
npx tsc --strict --noEmit
npm run build
node tests/audio-build.mjs
```

Use `node tests/duel.browser.mjs --levels` to run a full round on each CPU setting. Set `BRAWL_REQUIRE_VOICES=1` on a machine with the three local soundboard files to require audio checks.

With the Vite dev server running, `node tests/duel.browser.mjs` runs a Chrome replay with document-local pointer capture. It checks legacy binding migration, forward brace and dodge, the fence jump, a running crate grab, weapon spawning, walis swings and crate damage. It also checks charged misses, recovery, the audio context, e-bike warning and damage, repeatable and final throws, CPU hand tracking, the first gust, pause and rematch. The other browser suites can use real pointer lock and move the system cursor even in headless mode. The scripts use `playwright-core` and accept the dev server URL through `BRAWL_URL`.

Add `--match` to the Chrome replay to run a full duel after the focused checks. This drives the player to the roadside pole, reverses the camera, and attempts pickups, swings and throws against the live CPU. The first pair is fixed to Walis Tingting and Tabo for this run. The winner and the number of weapons actually used depend on the fight. The replay checks standing separation, camera clearance and sudden changes in camera distance. It samples rendered frames, so it does not measure real-time performance.

With the dev server running, `node tests/rooms.browser.mjs` exercises two isolated Chrome contexts, all four fighter previews, opt-in WebRTC audio with fake devices, the round, results, microphone shutdown and return to solo. The separate four-client integration test starts an ephemeral HTTP server and checks capacity, pause, disconnect, host transfer and reconnection. Both browser replays use document-local pointer capture.

## Duel playtest

Use Play for a local round against the CPU. Use `/?scene=bulalo` on the dev server for solo movement checks.

- Tap Q or E for a punch. Alternate hands after contact for a three-hit combo. Hold either key for power and release to commit. Try a full charge into empty space, a wall and a braced opponent. Only the miss should cause an overstep. C or a legal V dodge cancels the windup.
- Hold one mouse button on the other fighter and strike with the free hand. Hold both to lift and release both to throw. Brace with C and assist a safe recovery with R. The five combat bindings are editable under Settings → Controls. The browser reserves Ctrl+W to close the tab, so legacy Ctrl bindings automatically move to an unused letter.
- Tap V with a movement direction to dodge, or tap V alone to step back. Check the narrow recharge strip under the balance meter. A dodge cannot pass through blocking geometry. Fighters can be hit during the step. Let go of an ordinary carried prop or grip before dodging. Equipped weapons can stay in hand.
- Read [the playtest checklist](PLAYTEST.md) for the optional local audio library, complete intro, reply lines and result music. Land a bare-hand punch and watch for the other fighter to answer. Turn off Voices & meme clips and confirm that bubbles and impacts still work.
- Swing past a fighter, then land a weapon hit after the first bubble clears. Only a hit or block earns a reply. Listen for different impact sounds from the plank, broom, slipper and dipper. Pause in the middle of a line and check that it stops.
- Brace just before a frontal impact. A blue flash and Counter prompt mark a successful timed brace. Release C and immediately strike to use the counter window.
- Aim down and strike a floor crate twice with E. It should split on the first blow and scatter on the second. Try the same with a low walis swing against a dining table. Rematch restores the furniture. The permanent walls, terrace tables and kitchen stock stay intact.
- Approach a crate from the side while looking level. Check that the name beside F matches what you pick up. Press F just before entering reach and keep it down. Release to finish pickup. Tap F again to drop or hold for up to 1.5 seconds to throw. Check that a wall blocks the throw and the crate stays held in a duel.
- All four equipped weapons use the right hand. Q jabs with the free glove. For Walis Tingting and Dos por Dos, compare an E swing with a landed Q followed by E. Only the second should include a step forward. F drops either tool without a launch.
- Tsinelas uses E for a repeatable throw. Expect the same slipper back after 0.9 seconds if the glove is clear. Tap F to drop it or cancel a return. Hold F to throw it away. Tabo uses E to slap and held F to throw.
- Run into the CPU at the striped pole by the road. Try a jab, a sidestep and a retreat. Repeat with the CPU getting up, then with a weapon wedged against the pole. Check that neither fighter stays pinned and the camera can look over the rail.
- Look for two gold pads at 0:17 and two hovering items at 0:20. Rematch changes the pair. Empty slots refill at 1:40. Wind warns at 0:51 and 2:11 and runs for four seconds at 0:55 and 2:15. Check both clocks across pause and rematch.
- Stand on the road in Play. Listen for the horn and watch the arrows. A hit should reduce balance once and push you clear. Knock a water pitcher over and compare stopping distance on the spill and on dry ground.
- Try an unassisted fall, a ledge save and a critical knockout with and without a finishing hit. At 3:00 move toward the center before the boundary closes. Check both fighters and empty pickup pads after Rematch.

## Bulalo playtest

- Face the drainage channel from the striped curb. Check that the water is visible, the foam travels toward the outlet and the e-bike follows the road. Pause and resume to check that neither jumps forward.
- Hold both mouse buttons against the kitchen wall at chest height. Check the shoes against the floor, then aim higher and pull. Release both hands and walk away.
- Pick up the crate near the green fence with F. Charge F while turning past the fence. Check that the ring clears the fighter in open space and that stopping the mouse stops the turn. A red ring means the immediate launch path is blocked.
- With the green fence between the lens and the fighter, strafe past the post in both directions without touching the mouse. Check that the camera looks over the rail and keeps its bearing even when a gust pushes the fighter against it.
- Check both directions along a wall and under a roof at the same sensitivity. The lens should stay on the fighter's side of cover. The field of view stays fixed when a wall forces a closer view.
