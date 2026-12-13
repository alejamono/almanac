# Ankhway safari app: UX spec (v6)

One job: point the iPad at something, one tap, a big answer and true lines to say on camera. It must work with no signal.

Look: the approved handheld (`design/v3/`), top bar variation 2 "Cream plate": Ankhway Forest shell, cream plate with the forest-green Ankhway logo, cream buttons, green highlights. Palette: forest #002f30, sand #e7e3e0, cream #efe9dd, green #00876d, plum #814f7f, plus muted earth tones for the type badges. No bright yellow. The iPad is used upright: portrait is the layout to film with. Landscape still works (same handheld, side by side).

## 1. The shell (on every screen)

- **Camera** (round, top right): always goes back to Spot to start on a new animal.
- **Menu** (next to it): Spot, Find, Pack, and Field data and Article when an animal is open.
- **Lens light** (top left): grey = asleep or not packed, blinking = waking, bright green = ready, plum = failed.

There are no dead ends: every screen has the two shell buttons, and Find, Pack and the entry have Back.

## 2. The 10 screens

| No. | Screen | What is on it | Where it goes |
|---|---|---|---|
| 01 | Spot | Live camera, big SPOT IT, iPad camera, From Photos, small Find and Pack | SPOT IT, an iPad camera photo or a chosen photo: Identifying |
| 02 | Identifying | The photo frozen, a scan line, "Who's there…" | Sure: Reveal. Not sure: Which one? |
| 03 | Reveal | Photo, No., name, Latin name, type and status badges, data rows (size, weight, area, diet), SAY THIS one line at a time | More facts: entry. Not this?: Which one? Spot another: Spot |
| 04 | Reveal, all lines | The same with every cue line listed | "One at a time" goes back to 03 |
| 05 | Entry: Field data | Cue lines, field notes, all field data | Tabs; Back |
| 06 | Entry: Article | The Wikipedia article, headings open on a tap | Tabs; Back |
| 07 | Which one? | Three big choices, no percentages, None of these | A choice: Reveal. None of these: Find |
| 08 | Find | Search by name, nickname or Latin name | A result: entry. Back: where you came from |
| 09 | Pack | One download button, progress, what is inside, Trouble? | Back: where you came from |
| 10 | Menu open | The menu over any screen | Close, or tap outside |

Back from an entry returns to the reveal, or to the Find results (same search, same scroll position) if the entry was opened from Find.

## 3. SAY THIS

- Cue lines come from `data/cards.json`, loaded in the background at start. A reveal never waits for them.
- One line at a time, big (about 41 px on an iPad Air; it shrinks to fit, never clips). Tap the panel or the triangle for the next line; after the last it starts again. Dots show where you are. "All lines" lists them; "One at a time" goes back.
- The lines are also at the top of Entry: Field data.
- No card: the panel shows the hook, labelled DID YOU KNOW, with the Wikipedia credit. No hook either: just the name and data.

## 4. When the lens is unsure

Top guess at or above 60% of the score: straight to Reveal. Below: Which one? with the top three. "Not this?" on the reveal shows the next three guesses.

## 5. Pack and offline

- "Download everything for offline" saves the lens (the chosen one), the runtime, all article shards, the cue lines, all photos, fonts and icons. About 380 MB for the Standard lens.
- Files already saved are skipped; failed files are retried three times; progress is shown in MB. If it stops (screen lock, wifi drop), "Finish download" carries on with only what is missing.
- The status line says "Ready for the bush ✓" or exactly how many files are missing and from which groups. "What's inside" ticks each group.
- The screen is kept awake during the download where the iPad allows it.
- Trouble?: Standard or Light lens, Test the lens, Restart the app, Try the live camera again, storage used and allowed, whether storage is protected from clean-up, version.
- The version (v6) is shown small at the top of Pack.

## 6. When something goes wrong

| Problem | What the app says | Way out |
|---|---|---|
| Camera refused or missing | "The camera is off or not allowed. Use the iPad camera instead: tap below, take the photo, then Use Photo." | Big iPad camera button; SPOT IT opens the iPad camera too; From Photos. The app does not request the live camera again until Pack > Trouble? > Try the live camera again |
| Lens will not load | "The lens would not load. Open Pack to check the download." | Open Pack, Find by name, Try again |
| Article not saved | "Article not packed. Open Pack on wifi." | Open Pack; the rest of the entry still shows |
| Lens not sure | Which one? | Three choices, None of these to Find |
| iPad storage full | "The iPad ran out of storage space. Free some space…" | Free space, then Finish download; what is saved is kept |
| Too little space before starting | "Storage looks too small…" | Free space first |
| No signal and pack not finished | Banner on Spot | Open Pack when on wifi |
| Photo cannot be read | "That photo could not be read. Try another one." | Stay on Spot |

## 7. Privacy and network

Photos stay in memory for the current spot only. Nothing is written to storage and nothing is uploaded. Once packed and offline the app makes no network requests. No outside addresses, fonts or scripts.

## 8. Fan favourites and the camera (v6)

- **Fan favourites** (`data/nicknames.json`): the caracal is **Floppa** and the serval is **Sogga**. The nickname is the big name, with "Real name CARACAL" (or SERVAL) and the Latin name under it, and a plum "Fan favourite" ribbon on the photo, on the reveal, the entry and in Find. Find matches the nickname and the real name. The entry shows the photo credit. On the reveal their library photo is shown whole, over a soft copy of itself.
- **One camera stream.** The live camera is requested once when the app opens and the same stream is reused on every return to Spot. Tracks are never stopped by the app. It is requested again only if there is no stream or iPadOS has ended it, and only when Spot is on screen.
- **iPad camera.** A button under SPOT IT opens the iPad's own camera (a file input with `capture="environment"`): no permission question, a full-size photo, straight to Identifying. SPOT IT falls back to it whenever the live view is not running.

## 9. What was removed

v6: the question tab in the entry is gone. The entry has Field data and Article, plus Back.

v5:

The collection feature (button, stamp, counter, tab, list) is gone, and its old storage is deleted at start (the lens choice is kept). The mushroom images are gone. The old app name is gone: the app is called Ankhway everywhere. The "turn your iPad sideways" page is replaced by the portrait layout.

## 10. Data rules

- A hook is one existing article sentence, never written or paraphrased (see `hook.js`).
- A plant-eater diet label that contradicts the diet text is dropped (`tools/fix-data-v5.py`), for example the lilac-breasted roller.
- Article text, notes and hooks always carry the Wikipedia CC BY-SA credit.
