# Ankhway safari app

An offline species identifier for safari. Point the iPad at an animal, bird or plant, tap once, and it names it and gives you lines to say on camera. It works with no signal once the pack is downloaded. Static site (GitHub Pages): open it in Safari on the iPad, Add to Home Screen, then Pack > Download everything for offline.

Version 5. The design is `design/v3/`, top bar variation 2 "Cream plate". How to use it: `tutorial/TUTORIAL.md`. What each screen does: `UX-SPEC.md`.

## Files

| File | What it is |
|---|---|
| `index.html`, `style.css`, `app.js` | The app: shell, 11 screens, camera, lens, Pack download |
| `ask.js` | Ask tab: `askArticle(question, sections)`, a pure function (also runs in Node) |
| `hook.js` | Picks the "Did you know" sentence when `hooks.json` has none |
| `sw.js` | Service worker: offline shell, update to a new version |
| `manifest.webmanifest`, `icon-*.png`, `favicon.png`, `splash/` | Name, icons and splash screens, rendered from the real logo in `brand/` by `tools/make-icons.js` |
| `data/entries.json` | 1,791 species: id, names, group, summary |
| `data/dex.json` | Field data per species: number, size, weight, area, diet, status, notes |
| `data/hooks.json` | One "Did you know" sentence per species, word for word from its article |
| `data/cards.json` | Presenter cue lines, `{"id": ["line", ...]}`. Replace the file to change the lines; the format must stay |
| `data/wiki/index.json` + `NNN.json` | Wikipedia articles in shards: `index.map[id]` gives the shard, `shard[id] = {t, s: [[heading, level, text]]}` |
| `data/thumbs/<id>.jpg` | Reference photos for Find and Which one? |
| `model/`, `ort/` | The lens (Standard `l14`, Light `b16`, split in parts listed in `model/manifest.json`) and the onnxruntime-web runtime |
| `tools/` | `make-icons.js` (icons and splash), `fix-data-v5.py` (data fixes), `build-hooks.js` |
| `.orch/e2e-v5.js` | The tests (see below) |

## How it stays offline

- Two caches. `ankhdex-shell-v5` (internal name) holds the app and the small data files and is replaced with each version. `almanac-v1` holds the big downloads (lens, runtime, photos, articles) and is never deleted, so an update does not download 380 MB again.
- Everything is answered from the cache first, so the app opens at once with no signal. Small files are refreshed quietly when there is a connection.
- Pack downloads whatever is missing, skips what is saved, retries each file three times, and can be resumed with "Finish download". It lists exactly which groups are incomplete.
- Photos are never stored and never uploaded. There are no outside addresses in the app.

## Releasing a new version

1. Change the app files.
2. In `sw.js` bump `VERSION` and the `SHELL` cache name; in `index.html` bump the `?v=` tags; in `app.js` bump `VERSION` and `SHELL_CACHE` to match.
3. Deploy. An iPad that opens the app online installs the new version and reloads once by itself.

Replacing only `data/cards.json` (or another small data file) needs no version bump: the iPad picks it up the second time it is opened online, or at once with Pack > Download.

## Tests

```
cd ~/ankhway/ankhdex && python3 -m http.server 8790
node .orch/e2e-v5.js            # everything (about 15 minutes, downloads the pack twice)
node .orch/e2e-v5.js T1 T5      # only some
node .orch/ask-test.js          # Ask unit test (54 questions)
```

`BASE`, `OUT` and `CHROME` can be set in the environment, for example to run against the live address with Linux Chrome: `BASE=https://example.org/app/ CHROME=/usr/bin/google-chrome node .orch/e2e-v5.js`. T4 (update from v4) only runs locally: it needs the v4 snapshot in `../ankhdex-v4-live`. Results go to `.orch/v5-results.md` and `.orch/v5-results.json`, screenshots to `.orch/v5-shots/`.

## Credits

Article text, notes and "Did you know" sentences are from Wikipedia, CC BY-SA, and are shown word for word with that credit.
