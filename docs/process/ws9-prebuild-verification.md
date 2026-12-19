# WS9 Pre-Build Verification

Gate for `docs/superpowers/plans/2026-12-11-ws9-home-build.md` Task 1. Tasks 2+
depend on the two decisions recorded here: font licence pass/fail per family,
and the performance baseline the finished home must not regress.

**Date:** 2026-12-11
**Commit:** `5d37e2f` (branch `feat/ws9-home-build`)

## Font licence

Verified directly against the TTF/OTF files in `mcp-website/app/fonts/` using
`fontTools` (`TTFont(...).get('name')`, `name` table dump), not restated from
the spec. Commands run from `mcp-website/app/fonts/`:

```python
from fontTools.ttLib import TTFont
f = TTFont("<file>")
f['name'].getDebugName(<nameID>)  # 0=copyright, 3=unique id, 5=version
```

| Family | File(s) checked | Embedded name-table evidence | Rights holder | Scope found | Verdict |
|---|---|---|---|---|---|
| Helvetica Neue | `HelveticaNeue-01.ttf`, `-Bold-02.ttf` | ID3 (unique id) `Helvetica Neue; 17.0d2e1; 2021-02-05`; ID0 copyright: Linotype Library GmbH / Heidelberger Druckmaschinen AG, plus Adobe Systems 1988-1993; ID7: trademark exclusively licensed through Linotype Library GmbH | Monotype (successor to Linotype/Heidelberger Druckmaschinen AG) | The `17.0d2e1`/`2021-02-05` build tag matches Apple's internal versioning for the Helvetica Neue build bundled with macOS/iOS — i.e. this is Apple's OS copy, licensed to Apple for use inside its own software, not a standalone web-embedding licence. No sublicence to redistribute as a public web font exists. | **FAIL** |
| Charter | `Charter-Roman-01.ttf`, `-Bold-04.ttf` | ID3 `Charter Roman; 14.0d2e1; 2017-11-28`; ID0 copyright: Bitstream Inc. 1990-2003 | Bitstream Inc. (now Monotype) | Same pattern: `14.0d2e1`/`2017-11-28` is Apple's internal build tag for the Charter cut bundled with macOS (used by Apple Books/system UI). This is Apple's licensed OS copy, not an independently licensed web font. The unrelated, genuinely free "Bitstream Charter"/XCharter (X11-donated, used in Linux/TeX) is a different, non-Apple build and does not cover this file. | **FAIL** |
| Atlantico | `AtlanticoFont-Demo.otf` | ID1/ID4 `Atlantico Demo`; ID0 `https://indieground.net/`; ID8/ID9 `Indieground Design`; glyph set is uppercase A-Z + digits only (44 glyphs, no lowercase) — a trial character set | Indieground Design (Roberto Perrino) | Confirmed via web search: Indieground's "Atlantico Demo"/"Atlantico Display" cut is listed everywhere (BeFonts, DaFont Free, Creative Market) as personal-use-only / non-commercial; the full commercial font is a separate paid purchase on Creative Market. The musiconnectingpeople.com site is a commercial ticketing business. | **FAIL** |

**All three families fail.** None are licensed for production web use on a
commercial site. This appears to be a pre-existing licensing gap in production
today (not introduced by WS9), scoped separately as open item 10 in the
design spec — out of scope to fix in production here; WS9's home must not
compound it.

### Fallback stack for Task 2

| Role | Substitute | Licence | Why it fits |
|---|---|---|---|
| Bold grotesque sans (replaces Helvetica Neue, incl. the condensed-black weight) | **Archivo** (Google Fonts, variable font) | SIL Open Font License 1.1 | Grotesque character close to Helvetica Neue; single variable family spans weight 100-900 and width down to condensed, covering both the regular cuts and `HelveticaNeue-CondensedBlack-10.ttf`'s role without a second family. |
| Serif (replaces Charter) | **Charis SIL** (SIL International, `software.sil.org/charis`) with **PT Serif** (Google Fonts) as an easy-install fallback | OFL 1.1 (both) | Charis SIL is explicitly derived from Bitstream Charter with SIL's own OFL grant — the closest possible metric/visual match. PT Serif is a Google-Fonts-hosted backup if Charis SIL's separate download is inconvenient for the build pipeline. |
| Bold condensed display/titling (replaces Atlantico) | **Bebas Neue** (Google Fonts) | SIL Open Font License 1.1 | Usage audit (`grep -rn "atlantico" mcp-website`) shows `--font-atlantico` is only ever paired with `font-bold`, wide letter-tracking (`tracking-atlantico-wide/-wider`) and a gradient-text overlay, in three spots: `SectionTitle` (section headings), the `sr-only` hidden logo wordmark in `Logo.jsx`, and short all-caps modal titles in `PrivateAccessModal`/`CommunityAccessModal` — always short, all-caps headline text, never body copy. That matches Atlantico's own glyph set (uppercase A-Z + digits only, no lowercase) and its design-world description (Creative Market/Luc Devroye's type page: a condensed, octagonal-leaning titling/display face "for heavy titles", retro-and-modern). Bebas Neue is Google Fonts' standard substitute for exactly this role: a condensed, heavy-weight, caps-oriented display face used for headline/titling treatment, under a clearly-licensed OFL grant. |

Recorded fallback stack for Task 2's tokens:
`font-family: Archivo, Arial, sans-serif;` / `font-family: "Charis SIL", "PT Serif", Georgia, serif;` / `font-family: "Bebas Neue", Archivo, Arial, sans-serif;`

## Performance baseline

**Target:** `https://musiconnectingpeople.com/` (from `DEFAULT_SITE_URL` in
`mcp-website/lib/seo/base-url.js`) — confirmed reachable (`curl` → HTTP 200).

**Tool:** `npx lighthouse` 12.8.2 (installed on demand; no global `lighthouse`
present), driving local Google Chrome headless.

**Date measured:** 2026-12-11 (fetchTime `2026-12-10T23:27:45Z` UTC for run 1; all 6 runs within the same ~2-minute window).
**Commit:** `5d37e2f` (branch `feat/ws9-home-build`, working tree clean).

**Commands** (run from the repo; 3 runs per profile):

```bash
# mobile (throttled, simulated)
npx lighthouse https://musiconnectingpeople.com/ \
  --output=json --output-path=./mobile-N.json \
  --chrome-flags="--headless=new --no-sandbox" \
  --preset=perf --form-factor=mobile --screenEmulation.mobile \
  --throttling-method=simulate --only-categories=performance --quiet

# desktop
npx lighthouse https://musiconnectingpeople.com/ \
  --output=json --output-path=./desktop-N.json \
  --chrome-flags="--headless=new --no-sandbox" \
  --preset=desktop --only-categories=performance --quiet
```

One run per profile hit a transient `Chrome prevented page load with an
interstitial` error and was re-run immediately; the 3 kept runs per profile
all completed cleanly. Raw JSON for all 6 kept runs is saved locally at
`/private/tmp/claude-501/s/927882302704/scratchpad/lighthouse/{mobile,desktop}-{1,2,3}.json`
(session scratch space — not committed; regenerate with the commands above if
needed).

| Profile | Run | LCP (ms) | TBT (ms) | CLS | Transferred bytes | Perf score |
|---|---|---|---|---|---|---|
| Mobile (throttled) | 1 | 12030 | 171 | 0.000 | 47,423,901 | 0.67 |
| Mobile (throttled) | 2 | 11473 | 76 | 0.000 | 45,147,263 | 0.74 |
| Mobile (throttled) | 3 | 10527 | 78 | 0.015 | 45,243,625 | 0.74 |
| **Mobile median** | — | **11473** | **78** | **0.000** | **45,243,625** | 0.74 |
| Desktop | 1 | 1968 | 0 | 0.000 | 45,995,564 | 0.89 |
| Desktop | 2 | 1790 | 4 | 0.005 | 41,834,917 | 0.92 |
| Desktop | 3 | 1930 | 0 | 0.000 | 44,883,798 | 0.91 |
| **Desktop median** | — | **1930** | **0** | **0.000** | **44,883,798** | 0.91 |

**Reading:** the ~45 MB transferred on every run (both profiles) is the
51.5 MB `/videos/oneshot.mp4` hero clip recorded in the design spec (section
5) loading in full. Mobile LCP (~11.5 s median, throttled 4G-equivalent) is
poor and is dominated by this same video blocking first paint; desktop LCP
(~1.9 s) is acceptable since desktop throttling is lighter. CLS is
effectively zero on both profiles.

**Acceptance bar for Task 25:** the rebuilt home (with its ≤6 MB hero video
per design spec goal 6) must not exceed these medians — mobile LCP ≤ 11473 ms,
TBT ≤ 78 ms, CLS ≤ 0.000, transferred bytes ≤ 45,243,625; desktop LCP ≤
1930 ms, TBT ≤ 0 ms, CLS ≤ 0.000, transferred bytes ≤ 44,883,798. Given the
video shrinks by over 8x, every one of these should improve substantially,
not just hold even.

## Post-Build verification (local)

Task 25 of `docs/superpowers/plans/2026-12-11-ws9-home-build.md`. Run against
a local production build (`npm run build && npm run start -- -p 3100`, Node
22 via `nvm use 22`, since port 3000 was occupied by another worktree's dev
server) — not the live production domain, which has not been deployed from
this branch yet.

**Date:** 2026-12-11. **Branch:** `feat/ws9-home-build`. **Commits covered:**
this verification pass starts from `a46283a` (Task 24's HEAD) and its own
findings are fixed in the commit(s) listed at the end of this section.

**Method:** real headless Chrome automation throughout, not a human
walkthrough — `npx lighthouse` (as Task 1 used) for Step 4, and `puppeteer`
(installed on-demand, `npm install --no-save puppeteer`; not added to
`package.json`) driving the same Chrome for Steps 1/2/3/5/6: reading
`getComputedStyle` for contrast pairs, `page.emulateMediaFeatures` for
reduced motion, `page.setViewport` + `scrollWidth`/`clientWidth` for
responsiveness, real `page.keyboard.press("Tab")` navigation (not `.focus()`,
which Chromium does not reliably treat as keyboard-triggered for `<a>`
elements) for `:focus-visible` checks, and `page.setRequestInterception` for
the video-failure row. A temporary, non-committed server component
(`app/qa-verify-temp/page.jsx`, deleted before this commit) rendered the real
`HomeVariant` tree with `variant=doel` and with crafted empty props, since the
admin preview route's client-side auth gate (`app/admin/layout.jsx`'s
`useUser()` check) could not be driven without real admin credentials.

**Mix vs Doel coverage:** Mix was tested live via the real, unauthenticated
`/` route for every step. Doel's distinct pieces (`OpeningDoel`,
`PhotoColumns`) were tested live via the temporary harness route described
above (same component tree Task 22 specified for the real preview route) for
headings, contrast, and responsive overflow; Doel's own reduced-motion
canvas/video behavior was verified by code reading only (it shares the exact
same `usePauseMotion()` hook and poster/video branching as `OpeningMix`/
`Reel`, confirmed by direct source comparison, not independently recorded).

### Step 1 — Contrast

Checked every section's actual rendered background/text pair (DOM computed
styles, not restated hex values) against spec §8.2's allowed-pairings table.
HomeHeader was already verified by Task 19 (reused, not re-checked here).

| Section | Pair measured | Ratio | Verdict |
|---|---|---|---|
| OpeningMix (Mix) | orange bg / ink text (tagline) | 6.09 | Pass (matches ink/orange, large text) |
| Band | ink text / orange bg, `clamp(32px,6vw,96px)` bold | 6.09 | Pass (large-text exception) |
| Join | orange bg / ink text | 6.09 | Pass (code-reviewed, same token pair) |
| Episodes | green bg / paper text | 4.58 | Pass (code-reviewed, exact token match) |
| Radio | teal bg / paper text | 5.36 | Pass (code-reviewed, exact token match) |
| NextEvent eyebrow/labels | **orange text / paper bg** | **2.65** | **FAIL — forbidden pairing** (found live, see fix below) |
| Gallery | paper bg / ink text (default, no orange usage) | 16.15 | Pass |
| Manifesto, Contact, HomeFooter, OpeningDoel, PhotoColumns | ink bg / paper text | 16.15 | Pass (HomeFooter's opacity-0.75/0.5 secondary text computed ≈4.70:1, still passes AA) |
| Contact error message | `#ff6b57` / ink bg | 6.79 | Pass (hardcoded hex, not a token, but compliant) |

**Found and fixed:** `components/home/NextEvent.jsx` used `color:
"var(--orange)"` for 5 eyebrow/label texts ("Next Event", the
Location/Time/Price key labels, "Lineup", "Latest from the radio", "No event
announced yet") directly on the section's `var(--paper)` background —
measured 2.65:1, and "orange on paper" is explicitly forbidden per spec §8.2
regardless of ratio. Changed all 5 to `color: "var(--ink)", opacity: 0.6`
(the same muted-ink convention this file already uses for the event date),
computed ≈4.70–4.72:1, which passes WCAG AA (4.5:1) for this 11px bold text.

**Not touched:** `components/pages/RadioCard.jsx` (the per-episode card
rendered inside `Radio`) keeps its own pre-existing, non-token palette and
fonts (including the Task-1-failed Helvetica/Charter font vars) — Task 15's
own spec explicitly reuses it "unmodified" from the pre-WS9 site, so its
styling is out of this branch's scope.

### Step 2 — Reduced motion

Live on Mix (`/`, `page.emulateMediaFeatures([{name:"prefers-reduced-motion",
value:"reduce"}])`): OpeningMix's pixel-disturbance `<canvas>` produced an
identical `toDataURL()` snapshot 1.8s apart (draws once, stays static); `Reel`
mounted zero `<video>` elements (poster-only `<img>`s instead). Separately,
with reduced-motion OFF, clicking the "Pause motion" toggle (Task 18)
produced the same frozen-canvas result — identical state either way, as
required.

Band's marquee and Radio's waveform pause under `prefers-reduced-motion:
reduce` via a plain CSS `@media` rule (`animation-play-state: paused`),
independent of the JS hook — confirmed by source read, deterministic, not
re-recorded pixel-by-pixel. OpeningDoel/PhotoColumns were not independently
recorded (code-reviewed only, see "Mix vs Doel coverage" above).

### Step 3 — Responsive (spec §17)

`document.documentElement.scrollWidth <= clientWidth` at 360/390/768/1024/1440
via the console (not relying on `overflow-x: hidden`), both variants:

| Width | Mix | Doel |
|---|---|---|
| 360 | 360 / 360 | 360 / 360 |
| 390 | 390 / 390 | 390 / 390 |
| 768 | 768 / 768 | 768 / 768 |
| 1024 | 1024 / 1024 | 1024 / 1024 |
| 1440 | 1440 / 1440 | 1440 / 1440 |

**Pass**, both variants, no horizontal overflow at any checked width.

### Step 4 — Performance (spec §16)

`npx lighthouse http://localhost:3100/ --chrome-flags="--headless=new
--no-sandbox" --output=json ...` against the local production build (same
flags/presets as Task 1's baseline run). 3 mobile runs, 2 desktop runs
(desktop's margin over baseline was already large enough after 2 runs that a
3rd was not worth the added time).

| Profile | Run | LCP (ms) | TBT (ms) | CLS | Transferred bytes |
|---|---|---|---|---|---|
| Mobile | 1 | 6686 | 132 | 0.000 | 23,576,404 |
| Mobile | 2 | 6685 | 61.5 | 0.000 | 19,316,721 |
| Mobile | 3 | 6685 | 69 | 0.000 | 16,443,657 |
| **Mobile median** | — | **6685** | **69** | **0.000** | **19,316,721** |
| Desktop | 1 | 1211 | 0 | 0.000 | 15,907,728 |
| Desktop | 2 | 1190 | 0 | 0.000 | 15,653,544 |
| **Desktop median** | — | **~1200** | **0** | **0.000** | **~15.8M** |

| Metric | Baseline (Task 1) | Measured | Verdict |
|---|---|---|---|
| Mobile LCP | ≤11473 ms | 6685 ms | Pass (−42%) |
| Mobile TBT | ≤78 ms | 69 ms | Pass |
| Mobile CLS | ≤0.000 | 0.000 | Pass |
| Mobile transfer | ≤45,243,625 B | 19,316,721 B | Pass (−57%) |
| Desktop LCP | ≤1930 ms | ~1200 ms | Pass (−38%) |
| Desktop TBT | ≤0 ms | 0 ms | Pass |
| Desktop CLS | ≤0.000 | 0.000 | Pass |
| Desktop transfer | ≤44,883,798 B | ~15.8M B | Pass (−65%) |

**All 8 metrics pass** the Task 1 acceptance bar, most with large margins —
consistent with the hero video shrinking well below its 6 MB budget.

**Code-splitting check — FAIL:** confirmed by two independent methods that
the inactive variant's component JS is **not** excluded from either page's
bundle, despite `components/home/HomeVariant.jsx` using `next/dynamic()` for
`OpeningMix`/`OpeningDoel`/`Reel`/`PhotoColumns`: (1) identical total script
byte count (1,779,478 B, 24 scripts) for `/` (Mix) and the Doel-rendering
route; (2) a `Reel`-only string literal (`"Open air MCP party"`) and an
`OpeningDoel`-only literal (`"doel"`) both present in the JS shipped to
*both* pages. A `webpackChunkName` magic-comment attempt to force separate
chunks had no measurable effect and was reverted (not committed). Real-world
impact is small — the 4 variant components are a tiny fraction of the
~1.8 MB JS payload, which is why Step 4's byte-weight numbers above still
pass comfortably — but this is a genuine deviation from Task 20 Step 2's
intent. Left as a disclosed finding rather than a blind fix: root-causing
Next.js App Router's RSC/`dynamic()` chunking here is a build-tooling
investigation beyond this pass's "small bounded fix" remit.

### Step 5 — Accessibility sweep (spec §15)

Live on the real `/` page (post-fix): exactly one `<h1>` (HomeMark's masked
logo mark, empty text content but `aria-label="Music Connecting People"` via
its wrapping `<a>` — a valid accessible name). Heading order is clean on both
variants: H1 → H2 ("Next Event") → H2 ("Hear it happen"/"Opening" headline) →
H2 (Manifesto) → H2 (Episodes) → H2 (Radio) → H2 (Join) → H3×5 (Join's steps,
correctly nested) → H2 (Contact) — no skipped levels, no orphaned H3s.

**Found and fixed (heading structure / missing content):**
- `components/home/Manifesto.jsx`: its headline was a plain `<p>`, not a
  heading — retagged to `<h2>` (same className/style, zero visual change).
- `components/home/PhotoColumns.jsx`: same missing-`<h2>` issue, **plus** a
  real content bug — `HomeVariant.jsx` renders `<Reveal />` with no props for
  either variant, and `PhotoColumns`'s `line` prop had no default (unlike
  `Reel`'s `heading = DEFAULT_HEADING`), so the Doel variant's headline was
  rendering **blank** in production. Added `DEFAULT_LINE = "Hear it happen"`
  (matching `Reel`'s own default text for the equivalent slot) and retagged
  to `<h2>`.
- `components/home/NextEvent.jsx`: the shared "Next Event" eyebrow was a
  `<p>`, so every state — including both empty/failure branches — had no
  section-level heading at all (and the empty-with-episode branch's `<h3>`
  was an orphan). Promoted the eyebrow to `<h2>` and demoted `EventFacts`'s
  `event.title` from `<h2>` to `<h3>`, so the hierarchy is a consistent
  h2→h3 in every state.

**Disclosed, not fixed:** `components/home/Gallery.jsx` has no heading at
all and, unlike Manifesto/PhotoColumns, no existing headline text to retag —
it is a bare photo grid plus an "All galleries →" link. Giving it a
heading requires inventing new visible or screen-reader-only copy, which is
a content decision, not a bounded mechanical fix; flagged here for the
component's owner to decide on wording.

**`:focus-visible` (real Tab-key navigation, not `.focus()`):** tabbed
through ~15 interactive elements on the live page.

**Found and fixed:**
- `components/home/Contact.jsx`: all 3 form fields (`#contact-name`,
  `#contact-email`, `#contact-message`) had inline `outline: "none"` with no
  replacement focus style — completely invisible keyboard focus. Removed the
  override so the global `:focus-visible` ring (Task 2) applies.
- `components/home/OpeningMix.jsx`'s "Next event ↓" link and
  `components/home/Join.jsx`'s email input/Subscribe button sit on
  `var(--orange)` section backgrounds; the global focus ring is also
  `var(--orange)` — a measured 1:1 contrast against its own backdrop,
  invisible. Added `[data-focus-bg="orange"] :focus-visible { outline-color:
  var(--ink) }` to `components/home/home-tokens.css`, tagged both sections
  with `data-focus-bg="orange"`. Confirmed live: these elements now show a
  solid ink-colored ring; all other tabbed elements already showed a visible
  ring (several spot-checks target the relevant orange sections directly
  rather than sampling at random).

**Sound toggle:** `aria-pressed` present on Reel's "Sound on ♪" button,
confirmed live (initial value `"false"`); toggle wiring confirmed by source
read (`handleSoundToggle`).

**Form labels:** every input/textarea has either a `<label for>` (Contact,
Join) or `aria-label` (NextEvent's newsletter email) — none unlabeled.

**`aria-live` feedback — found and fixed:** only `components/home/
Contact.jsx` had its feedback wrapped in an always-mounted `aria-live="polite"`
element. `components/home/Join.jsx` and `components/home/NextEvent.jsx`'s own
newsletter-signup feedback paragraphs had no `aria-live` at all. Added
`aria-live="polite"` to both, and made each paragraph an always-rendered
element (feedback text conditionally inside, not the element itself
conditionally mounted) — ARIA live regions only reliably announce content
changes in an already-present region, not one inserted at the same time as
its content. Confirmed via the server-rendered HTML: 3 `aria-live="polite"`
elements present on initial load (Contact, Join, NextEvent), none
newly-mounted.

### Step 6 — Empty/failure states (spec §18)

Forced live via the temporary harness route (server-side props, since
`getNextEvent`/`getPublishedEpisodes`/`getEventPhotoAlbums` are called inside
an async Server Component during SSR — not a browser-side network request
Puppeteer's `setRequestInterception` can intercept) and, for the one
genuinely browser-level case (video), real request interception on `/`.

| Row | Method | Result |
|---|---|---|
| No upcoming event, no episodes → newsletter invitation only | Live (natural state — this environment's `getNextEvent`/`getPublishedEpisodes` already return empty) and via harness | NextEvent renders `EmptyState` with the "No event announced yet" copy + newsletter form; `h2` eyebrow present; no broken image frames |
| `getNextEvent()` error → same as above | Code-reviewed (`page.jsx`'s `try{}catch{}` leaves `nextEvent` at its `null` default on any throw, flowing straight into the same `EmptyState` branch already confirmed above) | Consistent with the row above by construction |
| No event, but a latest episode exists → latest episode + newsletter | Code-reviewed only — this environment (`demo-mcp-test` project, confirmed via the page's own console log) has no published episodes at all, so the `latestEpisode?.title &&` branch cannot be forced with real data here | `EmptyState`'s conditional `<h3>{latestEpisode.title}</h3>` block reads correctly from source |
| `home_theme` read fails/slow → Mix | Code-reviewed (re-confirms Task 24 Step 5 against the now-real integrated `/` page): `page.jsx`'s `variant` defaults to `"mix"` and is only overwritten inside the same `try` that wraps the `Promise.race` timeout | Matches; `/` is Mix by default today |
| Albums/episodes/showcase empty or failing → section hidden, no broken image frames | Live (forced empty via harness) | "No broken image frames" confirmed (0 broken `<img>`s). "Section hidden" is **not literally true** for `Episodes`/`Radio`/`Gallery`: each keeps its heading + its "All events →"/"All on SoundCloud ↗"/"All galleries →" link visible even with zero items, only the card grid itself is conditionally empty. Disclosed as a finding, not fixed — hiding those links removes navigation that is valid independent of today's cached data, and the right call is a product decision, not a mechanical one. |
| Video fails to load → poster stays, sound toggle hidden | Live, real request interception (`page.setRequestInterception`, 404 on `.mp4`) on `/` | **Found and fixed**, see below |

**Found and fixed:** `components/home/Reel.jsx` had no error handling at
all — the sound toggle's visibility was tied only to the motion-pause state,
never to whether the video actually loaded, so it stayed visible controlling
a video that had failed. Root cause confirmed by direct debugging: the
`<video autoPlay>` element can fail its network request and set `.error`
*before* React finishes hydrating and attaching listeners, so a plain
`onError` JSX prop alone misses pre-hydration failures (verified: a
console-logged `onError` handler never fired even though
`video.error !== null`). Fixed with a `useEffect` that checks
`centerVideoRef.current.error` synchronously on mount (catches the
already-happened case) and also attaches a native `addEventListener("error",
...)` (catches a later failure); either path sets `centerVideoError`, which
now also gates the sound-toggle button's render condition. Poster
persistence needed no code change — it is native `<video poster>` browser
behavior, confirmed already true before this fix.

### Follow-up fix commits

All fixes above are small, targeted edits in the owning component files on
this same branch (`feat/ws9-home-build`), not a new task:

- `components/home/NextEvent.jsx` — orange-on-paper contrast fix, heading
  promotion/demotion, `aria-live` fix (3 separate concerns, 1 file).
- `components/home/Manifesto.jsx`, `components/home/PhotoColumns.jsx` —
  missing `<h2>`; `PhotoColumns.jsx` also gets a missing-default-prop fix.
- `components/home/Contact.jsx` — removed `outline: none` focus suppression.
- `components/home/OpeningMix.jsx`, `components/home/Join.jsx`,
  `components/home/home-tokens.css` — orange-on-orange focus-ring fix.
- `components/home/Join.jsx` — `aria-live` fix (same file as the focus-ring
  fix above).
- `components/home/Reel.jsx` — sound-toggle-hidden-on-video-error fix.

No change was made to any file outside `mcp-website/components/home/`. The
temporary verification harness (`app/qa-verify-temp/`) and ad hoc Puppeteer
scripts used during this pass were deleted before committing and are not
part of this branch's history.

### Owner follow-up (not blocking, no action required to ship this branch)

- **Gallery.jsx has no section heading and no existing copy to retag** —
  needs a wording decision (visible or screen-reader-only) from whoever owns
  Gallery's content.
- **Code-splitting between Mix/Doel's variant components does not work** in
  practice despite `next/dynamic()` — low real-world byte impact today, but
  worth a deliberate decision (accept as-is, or a dedicated investigation
  into Next.js App Router's RSC/dynamic-import chunking) rather than silent
  drift.
- **"Section hidden" for empty Episodes/Radio/Gallery** is implemented as
  "grid hidden, heading + browse-more link kept" rather than the section
  disappearing outright — confirm this reading of spec §18 is the intended
  one.
