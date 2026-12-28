# Phase 14 · Roster verification

Use a separate checkout of `CHARACTER-&-COSMETICS-ASSIGNMENT` at `b51c61c6beb5915b51b137b69533a05648ca8607` for reproduction. The handoff's `source/` mirrors repository paths. Apply it to that checkout to include Nice and the roster tools. Install the locked dependencies with `npm ci` there if necessary. Tested with Node 22.14.0 and Three.js 0.188.0. Run commands from the project root.

## Verify the extracted handoff

```powershell
node tools/character-validator/check-roster.mjs "D:/path/to/extracted/handoff" --examples
```

Pass the directory containing `assets`, `review` and `docs`. The command reads the package. Add `--report` only when generating a new report, as rewriting a signed-off report can invalidate the checksum manifest.

## Build a fresh modular set

Use a new staging directory outside the checkout. The packer and review exporter use exclusive creation. In PowerShell, run each line after the previous command succeeds.

```powershell
$out = Join-Path $env:TEMP ("pinoy-roster-" + [guid]::NewGuid())
node tools/character-validator/pack-roster.mjs $out
New-Item -ItemType Directory -Path "$out/review/Nice" -Force
node tools/character-validator/review-nice.mjs "$out/review/Nice"
node tools/character-validator/check-roster.mjs $out --report
```

This produces the modular set plus Nice's full reference export. For the optional `--examples` check, also copy the supplied `review/Nani` and `review/Buni` directories into the new review directory. These four standalone examples come from the earlier character reviews. Presentation media, archive checksums and Khronos reports are separate from the modular build.

## What is tested

- Verify the rig lock, base and shared file hashes, rest transforms, inverse bind matrices, bone hierarchy and both hand sockets. Compare Nice's compact model to its full export. Check Nani and Buni against their recorded file hashes.
- Compare 22 joint and socket world matrices with a reference actor at 33 times for each of 32 shared clips on five other actors. Advance each mixer independently and verify the other five stay still.
- For each wardrobe, verify visibility, one visible material, color isolation, distinct combinations and triangle counts. Test 21 sole vertices per foot at 1,025 times per support interval on both footwear choices for Walk, Run and Sprint. The flat-ground tolerance is 0.5 mm for both peak horizontal drift and absolute vertical deviation.
- The separate `check-nani.mjs`, `check-buni.mjs` and `check-nice.mjs` suites sample skinning and contacts. The roster validator reads their recorded sample counts from each fighter's `checks.json`. Re-run the individual suites after authoring changes. Exhaustive wardrobe enumeration checks appearance states. Pose sampling checks selected contacts and does not prove every possible costume intersection is clear.
- Check the controller replay separately. Use Run at 3.8 m/s. Direction changes, walls and unsynchronized blends still require gameplay integration testing. See [transition timing](PHASE-7-1.md) for matched support phases. None of the roster commands deploys files to the client or changes gameplay.

