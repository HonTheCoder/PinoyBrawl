# Pinoy Brawl playtest and release checklist

This review follows [MasterGuide](../MasterGuide.txt) §§4–6, 15–21, 23, 29 and 30. The current build covers the main vertical slice. Public release still needs asset clearance, network validation and player testing.

## What to play

1. Run `npm run dev`. Open the loopback address it prints. In **Settings**, choose a **Solo CPU** and click **Test voice** with voices on. On this machine you should hear “Paano mo nasabi?” and see **3/3**. Pick a fighter and start solo. Bulalord complains and the other fighter answers. Esc pauses solo. Try watching the entire scene and skipping with Space. Both paths should play all three “Walang aawat!” calls once the arena is playable. In private rooms everyone must vote with Space to skip.
2. Each fighter starts with **180 HP** and **100 balance**. A knockdown can happen at full health. Lowering health to zero opens a three-second finishing window. A ring-out can still eliminate a fighter at full HP. HP alone cannot set a minimum match length.
3. Land a clean bare-hand punch and let the attacker finish. The hit fighter answers. Further hits can trigger a two-person laugh or a longer retort. Try a full windup, several missed swings and an e-bike collision. Weapon back-and-forth depends on contact. A block gets a different reply. Long takes keep their pauses.
4. Look for the winner's own animation and music. Solo numbers are **your** credited eliminations, successful opponent grabs and survival time. Each room member gets their own row. One sustained grip counts once even if the second hand joins. A recent attacker gets ring-out credit within four seconds. An unassisted fall or disconnect gives no elimination. Check Rematch, menu return and a draw.
5. Switch off **Voices & meme clips**. Hit sounds, prop sounds, captions and original victory themes stay on. **Open mic** is separate.
6. In a room with three or four players, get eliminated before the last pair. Check **1** for automatic framing, **2** and **← / →** to follow survivors, **3** for free movement. Use WASD, Space and Shift. Check that the room continues and the camera stops at walls.

## Scope and decisions

| Guide area | Current behavior | Next work |
| --- | --- | --- |
| §§4, 7–14, 29 | Fixed-step physics, two hands, weapon throws, knockdown recovery, traffic, gusts, selective destruction, finale and rematches | Test ledges, close corners and long weapon swings on actual target PCs. Record ring-out versus knockout rates and median round duration before tuning further. |
| §§5–6, 21 | Four selectable fictional fighters, previews, signatures, results, personal stats | Outfits, accessories and persistence. Check visual distinction in mirror matches. |
| §15 | Bulalord leads a 12.4-second edit. The chant plays over live gameplay. | Review the pacing with players. Check all four roles under latency and short displays. |
| §§16–19 | Private rooms for two to four people, interpolation, reconnect, opt-in proximity voice, Cinematic, Follow and Free spectator modes and host pause | Visible synchronized pause and resume countdowns, internet relay tests on different networks, block/report controls, public Quick Play and moderation. |
| §20 | Easy, Normal and Hard with shared HP and recovery rules | Test difficulty spacing with players and validate offline operation with cached assets. |
| §§22–26 | Local Vite server hosts room transport. Chrome tests use simulated pointer capture and synthetic microphone input. | Measure physics, GPU frame time and network jitter at four seats. Test actual mics, browser permissions, packet loss, reconnection, and production hosting over HTTPS and WSS. |

## Audio and rights

The optional soundboard is available through local Vite dev and preview. Its three MP3s are outside the repository in `%LOCALAPPDATA%\PinoyBrawl\soundboard`. They contain adult language. Only loopback clients on the host PC can load them. The room protocol never transmits recordings. A teammate who pulls the repository gets captions, synthesized effects and original scores. The local recordings require separate authorization and installation.

| Event | Local playtest with voices on | Production |
| --- | --- | --- |
| Introduction | Three excerpts of the supplied Bulalord argument | Alternate dialogue captions with prop sounds |
| First playable seconds | All three Walang Aawat calls, including after skip | Live arena effects |
| Fighting | Aray reactions, O sige, missed punch, Paano mo nasabi, Ang galing with laughter, full Mas masarap exchange, Uy bagsak | Speech bubbles and procedural effects |
| Result | The short Wala na, finish na cut starts at 4.89 seconds in the supplied video. Nani's win uses the supplied song audio followed by the New Year greeting. | Four original instrumental themes. Nani gets Kampana, Buni gets Kendeng, Nice gets Kislap and Bulalord gets Sabaw. |

Before distribution, inventory the underlying composition, master recording, original footage, identifiable voices and likenesses, script adaptation, environment signage and artwork. Keep written permission or replace material with cleared alternatives. Review the terms covering generated instrumentals. The build check only verifies which files ship. It does not establish rights. See [IPOPHL's copyright FAQ](https://www.ipophil.gov.ph/help-and-support/copyright/) and [fair use guidance](https://www.ipophil.gov.ph/news/ipophl-releases-statutory-fair-use-guidelines-to-clarify-rules-on-copyright-exceptions/?news_page=219).
