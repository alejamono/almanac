# Ankhdex UX spec (v4, safari filming build)

One job: point the iPad at something, one tap, a big answer and a true fun fact that reads on camera. Everything else is secondary or gone.

Look stays as is: aged paper spread, Times Now, Ankhway logos, forest #002f30, sand, cream, gold, plum. Landscape only (keep the "turn your iPad" page).

## 1. Screens and taps

Three screens in the loop, three secondary ones behind small rail icons.

**A. Spot (home, always opens here)**
- Left page: live camera viewfinder filling the page (taped photo frame). Right page: one huge round "Spot it" button, nothing else.
- Tap 1: "Spot it" (identifies the centre of the frame), or tap the animal itself in the viewfinder (identifies a 2x crop around the tap, for distant animals). Either way it is one tap.
- Small text link under the button: "From Photos" (file picker, for AirDropped long-lens shots). Picking a photo goes straight to identifying, no extra Identify button.
- If the camera is refused or unavailable, the big button becomes the existing photo input with `capture="environment"`. Same flow, one extra iOS tap.
- No zoom slider, no preview step, no hint paragraphs.

**B. Reveal (the answer)**
- Appears straight after the tap. Left page: their photo as the taped specimen plate. Right page: name, then the hook.
- Tap 2 (optional): "More facts" opens screen C.
- Tap 3: "Catch it" stamps CAUGHT on the plate. Stays on the screen so the stamp is filmed.
- "Not this?" small link shows the top 3 choices (section 5). "Spot another" (camera icon) returns to A.

**C. Entry (more facts and the full article)**
- Left page: plate, name, Latin name, type tag, status chip, "Catch it" button, Back.
- Right page, one scroll: the hook, then Field notes (up to 5 facts, big), then Field data (size, weight, diet, habitat, range, only rows that exist), then "Full article" with the offline Wikipedia sections as tap-to-open headings (lead section open by default).
- Same screen is used when opening from Find or Caught.

**Secondary (small icons at the bottom of the rail, no labels competing with Spot)**
- **Find**: search box and results list. Tap a row to open C. Drop the group pills.
- **Caught**: count ("12 caught"), photo grid, tap to open C. Keep "Copy list".
- **Pack**: one download button and one status line (section 4).

Shortest filmed take: tap Spot it, read the reveal, tap Catch it. Two taps.

## 2. The core loop

1. Point the iPad. Tap once.
2. While it thinks (target under 3 s): the photo freezes on the left page, right page shows "Who's there…" in large italic. No progress bar, no milliseconds.
3. Reveal: name plus one hook line (section 6). Nothing invented.
4. "More facts" for the notes, data and full offline article.
5. "Catch it": the plum CAUGHT stamp lands on the photo, with the date.

To make step 2 fast, load the model at app start in the background (not on the first Identify as now), and keep it in memory. The rail status shows "lens ready" in gold when warm. If Spot it is tapped before it is ready, show "Waking the lens…" once.

## 3. How it looks on camera

Filmed over the shoulder from about a metre, so the test is: can a phone viewer read it in 2 to 3 seconds.

- **Spot**: the viewfinder is the picture. The button is at least 220 px, forest with cream text. Nothing small on the page.
- **Reveal**: this is the money shot.
  - Name in Times Now SemiBold, 84 to 96 px, forest on paper, max two lines (shrink to fit long names).
  - Latin name italic 28 px underneath, type tag beside it. No dex number, no percentages.
  - Hook in a gold-ruled box labelled "Did you know", 40 to 44 px, near-black ink, max 4 lines. One sentence only.
  - Reveal moment: the plate drops in with a slight rotate, the name fades up 300 ms later, the hook 600 ms after that. Total under 1.2 s. One animation, no sound.
  - Buttons along the bottom of the right page, 64 px tall: "Catch it" (filled forest), "More facts" (outline).
- **Catch**: stamp is 2x the current size (about 60 px letters), plum, slams in with a quick scale from 1.6 to 1 and a tiny shake. The button changes to "Caught ✓" (tap again to undo, asks once).
- **Entry**: body text at the current "bigger text" sizes by default (notes 22 px, data 22 px, article 21 px). Remove the bigger text toggle. Drop the ruled-line background on pages with long text so it stays readable.
- **Contrast**: all reading text is #1f2a26 or forest on paper. Italic grey (`--ink2`) is for captions only, never for the name, hook or facts. Screen brightness note in Pack: "turn brightness to full outdoors".

## 4. Cut or hide

Remove from the loop entirely:
- Preview step, zoom slider, separate Identify button, "New photo" button.
- "Top guesses" list of 5 rows with percentages and the "(123 ms)" timing.
- Hint paragraphs on Spot, the empty-state sketch and quote on the right page.
- Dex numbers ("No. 0001") everywhere except small on the Caught grid.
- "Bigger text for filming" toggle (big is the default).
- Source and "check with your guide" paragraph on every entry: replace with one small "Source: Wikipedia" line at the foot of the article.
- Family line, "The Antelope mammal" category line, duplicate status chip.
- Group pills on Find, per-group pills and progress meter on Caught.
- "0 of 1791 caught" in the rail becomes "12 caught".
- Rail labels shrink: Spot is the only large item; Find, Caught, Pack are small icons at the bottom.

Tuck into Pack (one small screen):
- One button: "Download everything for offline". One line: "Ready for the bush ✓ (372 MB saved)" or "Missing 14 files, tap to finish".
- The readiness check runs by itself when Pack opens and after a download. No separate Check button.
- Under a closed "Trouble?" fold: Standard or Light lens choice, "Test the lens" self-test, storage numbers. Standard is the default and nobody needs to see the choice.
- If the model fails to load on Spot, show one plain line: "Lens would not load. Open Pack." and Find still works.

## 5. When the model is unsure

- Confident (top guess at or above 60% of the score, tune on real photos): go straight to Reveal.
- Unsure (below that): show "Which one?" with the top 3 only, as three big cards across the spread: reference thumbnail, name at 40 px, type tag. No percentages. Tap one and it goes to Reveal with the same animation.
- A fourth small option: "None of these" opens Find with the keyboard up.
- On Reveal, "Not this?" shows the same three cards (guesses 2 to 4).
- Good on camera too: "is it a kudu or a nyala?" is content.

## 6. Choosing the hook

The hook is one existing sentence. Never written, never paraphrased, never merged from two sentences.

Candidates, in order of preference: `facts` in entries.json and `notes` in dex.json, the `sum` sentences after the first, `flav`, then lead-section sentences of the wiki article.

Score each candidate sentence, highest wins:
- +3 has a number with a unit or a count (kg, m, km/h, litres, years, "230 L", "up to 40").
- +3 has a superlative or record word (largest, fastest, tallest, heaviest, only, sole, longest, most, oldest, deadliest, rarest).
- +2 has a surprising verb or behaviour (kill, spit, sprint, swallow, mimic, pronk, bury, steal, sleep, dive, fake, venom, poison).
- +1 has an origin or name story ("name comes from", "known as", "called").
- −3 is taxonomy or admin (described by, subspecies, genus, family, IUCN, classified, synonym, listed as).
- −2 is only where it lives ("native to", "found in", "inhabits") with no number.
- −2 starts with a dangling reference (This, These, However, Also, Both) that needs the sentence before it.
- Length: must be 40 to 150 characters after trimming. Longer ones are out unless they can be trimmed.

Allowed trims (cutting only, no new words): drop bracketed unit conversions "(330 lb)"; cut at a semicolon or at ", with" / ", and" if what is left is a full sentence within the length. A leading "It" or "They" stays as written (the name sits right above it, so "It is the largest living terrestrial animal" reads fine).

Fallback: if nothing scores above 0, use the first sentence of `sum` (trimmed the same way). If there is no text at all (47 entries have none), show no hook box, just the name and "More facts".

Do it at build time: write the result into dex.json as `hook` so the 1,791 lines can be skimmed for bad picks before the trip. The app only reads `hook`; the same rules run in the app as a fallback when the field is missing.

Example (elephant): "It is the largest living terrestrial animal." (trimmed at ", with"). Next best: "The average adult consumes about 150 kg of vegetation and 230 L of water each day."

## 7. Wiki articles and the download budget

- Shards `data/wiki/NNN.json` are fetched only when an entry is opened (screen C), kept in memory for the session, and served cache-first by the service worker from `almanac-v1`.
- Reveal never waits on a shard: the hook comes from dex.json.
- Pack adds every shard to the download list and the readiness check.
- If a shard is missing offline, the article block says "Article not packed. Open Pack on wifi." and the rest of the entry still shows.
- Budget for Standard: lens 306 MB + lens tables 11 MB + runtime 11 MB + thumbnails 39 MB + data 2 MB = about 370 MB today. Wiki shards must stay under 70 MB to hold the 450 MB line (text only, no images, no reference lists).
- The Light lens files are not downloaded unless chosen under "Trouble?".
