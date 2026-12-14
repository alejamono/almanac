# Ankhway safari app

An offline species identifier for safari. Point the iPad at an animal, bird or plant, tap once, and it names it and gives you lines to say on camera. It works with no signal once the pack is downloaded. Static site (GitHub Pages): open it in Safari on the iPad, Add to Home Screen, then Pack > Download everything for offline. Use the iPad upright (portrait).

Version 6. The design is `design/v3/`, top bar variation 2 "Cream plate". How to use it: `tutorial/TUTORIAL.md`. What each screen does: `UX-SPEC.md`.

## Files

| File | What it is |
|---|---|
| `index.html`, `style.css`, `app.js` | The app: shell, 10 screens, camera, lens, Pack download |
| `hook.js` | Picks the "Did you know" sentence when `hooks.json` has none |
| `sw.js` | Service worker: offline shell, update to a new version |
| `manifest.webmanifest`, `icon-*.png`, `favicon.png`, `splash/` | Name, icons and splash screens, rendered from the real logo in `brand/` by `tools/make-icons.js` |
| `data/entries.json` | 1,791 species: id, names, group, summary |
| `data/dex.json` | Field data per species: number, size, weight, area, diet, status, notes |
| `data/hooks.json` | One "Did you know" sentence per species, word for word from its article |
| `data/nicknames.json` | Fan favourites: `{"id": {nick, badge, credit}}`. The nickname is the big name, the real name sits under it, a plum ribbon goes on the photo, and the photo credit shows on the entry. Floppa is the caracal, Sogga is the serval |
| `data/cards.json` | Presenter cue lines, `{"id": ["line", ...]}`. Replace the file to change the lines; the format must stay |
| `data/wiki/index.json` + `NNN.json` | Wikipedia articles in shards: `index.map[id]` gives the shard, `shard[id] = {t, s: [[heading, level, text]]}` |
| `data/thumbs/<id>.jpg` | Reference photos for Find and Which one? |
| `model/`, `ort/` | The lens (Standard `l14`, Light `b16`, split in parts listed in `model/manifest.json`) and the onnxruntime-web runtime |
| `tools/` | `make-icons.js` (icons and splash), `fix-data-v5.py` (v5 data fixes; the v6 fixes are listed in `.orch/v6-data-fixes.md`), `build-hooks.js` |
| `.orch/e2e-v6.js` | The tests (see below) |

## How it stays offline

- Two caches. `ankhdex-shell-v7` (internal name) holds the app and the small data files and is replaced with each version. `almanac-v1` holds the big downloads (lens, runtime, photos, articles) and is never deleted, so an update does not download 380 MB again.
- Everything is answered from the cache first, so the app opens at once with no signal. Small files are refreshed quietly when there is a connection.
- Pack downloads whatever is missing, skips what is saved, retries each file three times, and can be resumed with "Finish download". It lists exactly which groups are incomplete.
- The camera is requested once per app session and the same stream is kept until the app closes (iPadOS wants permission again each time a Home Screen app requests the camera). "iPad camera" opens the iPad's own camera through a file input instead, which needs no permission. If the live camera is refused the app remembers it (`localStorage` key `ankhway-cam`) and SPOT IT uses the iPad camera; Pack > Trouble? > "Try the live camera again" clears that.
- Photos are never stored and never uploaded. There are no outside addresses in the app.

## Releasing a new version

1. Change the app files.
2. In `sw.js` bump `VERSION` and the `SHELL` cache name; in `index.html` bump the `?v=` tags; in `app.js` bump `VERSION` and `SHELL_CACHE` to match.
3. Deploy. An iPad that opens the app online installs the new version and reloads once by itself.

Replacing only `data/cards.json` (or another small data file) needs no version bump: the iPad picks it up the second time it is opened online, or at once with Pack > Download.

## Tests

```
cd ~/ankhway/ankhdex && python3 -m http.server 8790
node .orch/e2e-v6.js            # everything (about 20 minutes, downloads the pack several times)
node .orch/e2e-v6.js T1 T5      # only some (S, T1 to T9, N)
node .orch/shots-v6.js ship     # portrait screenshots into .orch/v6-shots/
```

`BASE`, `OUT` and `CHROME` can be set in the environment, for example to run against the live address with Linux Chrome: `BASE=https://example.org/app/ CHROME=/usr/bin/google-chrome node .orch/e2e-v6.js`. T4 (update from v4 and from v5) only runs locally: it needs the snapshots in `../ankhdex-v4-live` and `../ankhdex-v5-live`. T9 (camera) runs in Chromium and in Playwright WebKit. Results go to `.orch/v6-results.md` and `.orch/v6-results.json`, screenshots to `.orch/v6-test-shots/`.

## Credits

Article text, notes and "Did you know" sentences are from Wikipedia, CC BY-SA, and are shown word for word with that credit. Caracal photo: Derek Keats, CC BY 2.0. Serval photo: Diego Delso, CC BY-SA 4.0. Both from Wikimedia Commons.
