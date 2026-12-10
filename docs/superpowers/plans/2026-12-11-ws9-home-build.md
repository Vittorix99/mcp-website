# WS9 Phase 1 — Public Home Redesign: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace `mcp-website`'s public home (`/`) with two selectable visual variants (Mix, Doel), switchable by an admin from a setting with no redeploy, with full content parity and no backend changes.

**Architecture:** New home-scoped components under `mcp-website/components/home/`, assembled by a `HomeVariant` root that `app/page.jsx` renders after resolving `home_theme` server-side (no flash). An admin preview route reuses the same `HomeVariant` before activation. All data comes from existing services; no new Cloud Functions, no new Firestore fields beyond the existing generic `settings/{key}` document.

**Tech Stack:** Next.js App Router (existing), React, framer-motion (existing dependency, no GSAP), CSS custom properties scoped to `[data-home-root]`, Node's built-in `node:test` for pure-logic unit tests (the only test runner already used in this repo — see `lib/emailValidation.test.js`).

**Spec:** `docs/superpowers/specs/2026-12-10-ws9-home-design.md` (approved 2026-12-10, including all 13 owner decisions on open items recorded in its section 24). This plan argues from that spec; where this plan is silent, the spec governs.

## Global Constraints

- Default variant at launch is **Mix** (spec decision 1); a missing/invalid `home_theme` value always resolves to `"mix"`.
- `home_theme` lives at Firestore `settings/home_theme` → `{value: "mix"|"doel"}`. No schema change, no new endpoint, no new Cloud Function (spec §11.1, §4).
- The theme read on `/` happens **server-side inside `app/page.jsx`**, in parallel with `getNextEvent()`/`getPublishedEpisodes()`, with a timeout of **1500 ms or less**, and renders only the resolved variant's HTML — no client-side fetch, no flash (spec §7 approach B, §11.2, §11.3, anti-goal 1).
- No change to `firebase.json`, triggers, decorators, `function_secrets.py`, ticket purchase, PayPal, Apple Pay, login, member session, Iubenda consent, or to `AboutUs`/`ContactUs`/`RadioCard`/`Navigation`/`Footer` behavior on `/about`, `/contact`, `/radio` or other pages (anti-goal list, spec §4).
- No GSAP. Motion uses only framer-motion, CSS keyframes/transitions, IntersectionObserver, or `<canvas>` (spec decision 9, §14).
- No mockup assets committed as-is: no embedded base64 fonts, no placeholder photos, no "DATI DI ESEMPIO" (anti-goal list). Hero video reused is the **real production asset** `mcp-website/public/videos/oneshot.mp4`, compressed per the open-item-3 decision (owner-approved 2026-12-10: already-live video, already-cleared rights); the compressed file and its poster must be produced fresh in this branch (ffmpeg settings: `scale=720:1280`, `libx264 -preset slow -b:v 1400k -maxrate 1500k -bufsize 3000k`, AAC 96k, `+faststart`; poster via `ffmpeg ... -vf "select=eq(n\,15)" -vframes 1 -q:v 3`), not copied from any scratch/temp directory.
- Design tokens (spec §8.1), exact values: `--ink:#11100e; --paper:#f2ecdf; --orange:#ff5a14; --green:#0f7a46; --teal:#0a6a74; --pad:clamp(16px,3vw,44px)`. Scoped to `[data-home-root]` only — never written to global `:root`.
- Allowed text/background pairings only (spec §8.2): paper/ink (16.15), ink/paper (16.15), ink-on-orange large-text-and-buttons-only (6.09), orange-on-ink large-text-and-buttons-only (6.09), paper/green (4.58), paper/teal (5.36). Forbidden: paper-on-orange, orange-on-paper, ink-on-green, ink-on-teal, orange-on-green/teal.
- Performance budget (spec §16): hero/reel video ≤6,291,456 bytes; poster ≤150 KB; each photo ≤250 KB and at most 2× its largest rendered size; CLS ≤0.1; LCP/TBT/total-transfer no worse than the measured baseline (Task 1).
- Breakpoints 860px and 520px (spec §17); verify no horizontal scroll at 360/390/768/1024/1440 without relying on `overflow-x:hidden` on `body`.
- Reduced motion (`prefers-reduced-motion: reduce`, and the explicit "Pause motion" toggle from open item 6) must stop: logo-shrink interpolation, the pixel canvas, video autoplay, the scrolling band, the radio waveform, poster hover-tilt/zoom/button-offset transitions (spec §14 table). Autoplaying video must never start muted-false; the reel mutes automatically below 30% visibility and never autoplays with sound (spec §14).
- `home_theme` must never appear in the admin settings page's generic free-text key/value list (spec §12.1).
- Backend already supports everything this plan needs with **zero backend changes**: `GET get_setting?key=home_theme` (public, already returns `{key,value:null}` HTTP 200 for a missing key) and `POST set_settings` (admin-only, already accepts any key/value) — confirmed by reading `api/public/settings_api.py` and `api/admin/setting_api.py` during Design. Do not touch backend files for this plan.

## Review Focus

1. **Wrong-variant flash or dual-render.** A reasonable visitor expects `/` to show one consistent design on first paint, never a jump from one variant to the other, and never both variants' markup present with one hidden by CSS (anti-goal 1-2). Task 22's test asserts the server HTML contains exactly one variant's root marker.
2. **`home_theme` read failure silently breaking the home.** A slow/erroring/garbled settings read must never crash `/` or show a half-built page — it must render Mix exactly as if the setting were absent. Task 4's unit tests pin every failure shape (timeout, network error, non-200, `null`, unknown string, non-string) to `"mix"`.
3. **`home_theme` leaking into the generic admin settings list as a free-text field**, letting an admin type an arbitrary string into the raw key/value editor and silently break the public home. Task 21's test asserts the generic list excludes the key `"home_theme"`.
4. **Reduced-motion not actually silencing every motion source.** A vestibular-sensitive visitor who sets `prefers-reduced-motion: reduce` (or presses "Pause motion") expects the pixel canvas, logo-shrink, band, waveform and all autoplay to stop — not just some of them. Task 3's hook has a single source of truth consumed by every later motion-producing task; Task 25's checklist re-verifies each one with the media query forced on.
5. **A forbidden contrast pairing used by accident** (e.g., paper text on an orange card, mockup-style) silently shipping unreadable text, since nothing in the type system stops a wrong inline color. Task 25's checklist re-checks every section's actual rendered text/background pair against the allowed-pairings table with a contrast calculator, not by eye.

---

## File Structure

New, home-scoped (does not affect any other route):

```
mcp-website/
  lib/home/
    resolveHomeTheme.js
    resolveHomeTheme.test.js
    excludeHomeTheme.js
    excludeHomeTheme.test.js
  hooks/
    usePauseMotion.js                 (new)
    useReveal.js                      (modified: optional selector param)
  components/home/
    home-tokens.css
    HomeMark.jsx
    OpeningMix.jsx
    OpeningDoel.jsx
    NextEvent.jsx
    Reel.jsx
    PhotoColumns.jsx
    Manifesto.jsx
    Band.jsx
    Episodes.jsx
    Gallery.jsx
    Radio.jsx
    Join.jsx
    Contact.jsx
    HomeHeader.jsx
    HomeFooter.jsx
    HomeVariant.jsx
  components/
    WavePatternOverlay.jsx            (new, replaces inline div in app/layout.js)
  app/
    page.jsx                          (modified: theme read + HomeVariant)
    layout.js                         (modified: use WavePatternOverlay)
    admin/
      layout.jsx                      (modified: full-bleed branch for preview route)
      settings/page.jsx               (modified: Home page card)
      home-preview/page.jsx           (new)
  components/
    TopBar.jsx                        (modified: add preview-route pathname check)
    Footer.jsx                        (modified: add pathname check, currently has none)
  public/videos/oneshot-home.mp4      (new, compressed hero/reel clip, ≤6MB)
  public/videos/oneshot-home-poster.jpg (new, ≤150KB)
docs/process/
  ws9-prebuild-verification.md        (new, Task 1 record)
```

No file outside `mcp-website/` changes. `app/HomeClient.jsx` and the existing section components it composes (`HeroSection`, `NextEventSection`, `HowItWorksSection`, `WaveDivider`) are left in place but stop being imported by `page.jsx` after Task 24 — deleting them is out of scope (same minimal-diff principle the spec already applied to `oneshot.mp4`).

---

### Task 1: Pre-Build verification (font licence + performance baseline)

**Files:**
- Create: `docs/process/ws9-prebuild-verification.md`

This task has no code and is a gate: Tasks 2+ may start once it records a result, but Build's font and performance decisions depend on it.

- [ ] **Step 1:** Identify the licence holder and web-embedding scope for each font family already shipped as TTF in `mcp-website/app/fonts/` and loaded in `app/fonts.js` (Helvetica Neue 400/500/700/900-condensed via Linotype/Monotype, Charter via Bitstream, `AtlanticoFont-Demo.otf`). Record findings — licence holder, scope, pass/fail per family — in `docs/process/ws9-prebuild-verification.md` under a `## Font licence` heading.
- [ ] **Step 2:** If any family fails, name a licensed substitute with an equivalent bold grotesque in the same file, and note it as the fallback stack for Task 2's tokens. If all pass, state that explicitly — the home reuses `helveticaNeue`/`charter` from `app/fonts.js` unchanged (no new font files; see Task 2).
- [ ] **Step 3:** Measure today's production home (`https://` the live site) with Lighthouse (mobile throttled and desktop profiles), 3 runs each. Record median LCP, TBT, CLS and transferred bytes, the date, and the commit, under a `## Performance baseline` heading in the same file.
- [ ] **Step 4: Commit**

```bash
git add docs/process/ws9-prebuild-verification.md
git commit -m "docs: record WS9 pre-Build font licence and performance baseline"
```

---

### Task 2: Home design tokens and CSS scaffolding

**Files:**
- Create: `mcp-website/components/home/home-tokens.css`

**Interfaces:**
- Produces: CSS custom properties `--ink`, `--paper`, `--orange`, `--green`, `--teal`, `--pad`, all read-only outside `[data-home-root]`.

- [ ] **Step 1:** Create `home-tokens.css` defining the tokens from Global Constraints, scoped: `[data-home-root]{--ink:#11100e;--paper:#f2ecdf;--orange:#ff5a14;--green:#0f7a46;--teal:#0a6a74;--pad:clamp(16px,3vw,44px);background:var(--paper);color:var(--ink)}`.
- [ ] **Step 2:** Add the display-type base rule scoped the same way: `[data-home-root] .h-d{font-family:var(--font-helvetica),Helvetica,Arial,sans-serif;font-weight:700;letter-spacing:-0.045em;line-height:0.92}` (per Task 1's licence result — if Task 1 named a substitute, use that family here instead of `--font-helvetica`).
- [ ] **Step 3:** Add a focus-visible rule scoped to home only: `[data-home-root] :focus-visible{outline:3px solid var(--orange);outline-offset:2px}` — satisfies spec §15.5 without touching any other page's focus style.
- [ ] **Step 4:** Verify the file has no selector outside `[data-home-root]` (`grep -v '\[data-home-root\]' home-tokens.css` must show no rule bodies) — this is the test: a scoping leak is the one way this file can break another page.
- [ ] **Step 5: Commit**

```bash
git add mcp-website/components/home/home-tokens.css
git commit -m "feat(home): add scoped design tokens for WS9 home"
```

---

### Task 3: Motion and reduced-motion infrastructure

**Files:**
- Create: `mcp-website/hooks/usePauseMotion.js`
- Modify: `mcp-website/hooks/useReveal.js`
- Test: `mcp-website/hooks/usePauseMotion.test.js`

**Interfaces:**
- Produces: `usePauseMotion(): { paused: boolean, toggle: () => void }`. `paused` is `true` when either `prefers-reduced-motion: reduce` is active OR the user has toggled pause (persisted in `localStorage` under key `"mcp_home_pause_motion"`). Every later home component that animates (Tasks 5-13) consumes this hook and must render its static/no-autoplay fallback when `paused === true`.
- Produces: `useReveal(selector = ".reveal")` — existing callers (`HowItWorksSection`, `ContactUs`, `AboutUs`, `NextEventSection`) call it with no argument and keep their current behavior unchanged.

- [ ] **Step 1: Write the failing test** for the pure merge logic extracted into a testable helper `computePaused(reducedMotionMql, storedFlag)`:

```js
import test from "node:test"
import assert from "node:assert/strict"
import { computePaused } from "./usePauseMotion.js"

test("computePaused is true when prefers-reduced-motion matches", () => {
  assert.equal(computePaused(true, false), true)
})
test("computePaused is true when the stored toggle is set", () => {
  assert.equal(computePaused(false, true), true)
})
test("computePaused is false when neither is set", () => {
  assert.equal(computePaused(false, false), false)
})
```

- [ ] **Step 2: Run test to verify it fails.** Run: `node --test mcp-website/hooks/usePauseMotion.test.js`. Expected: FAIL, `computePaused` not exported.
- [ ] **Step 3: Implement.** In `usePauseMotion.js`, export `computePaused(reducedMotionMql, storedFlag)` returning `reducedMotionMql || storedFlag`, and the hook `usePauseMotion()` that: reads `window.matchMedia("(prefers-reduced-motion: reduce)")` and subscribes to its `change` event; reads/writes the `localStorage` flag; returns `{ paused: computePaused(mqlMatches, storedFlag), toggle }` where `toggle` flips and persists the stored flag. Guard all `window`/`localStorage` access for SSR (return `{paused:false, toggle:() => {}}` when `typeof window === "undefined"`).
- [ ] **Step 4: Run test to verify it passes.** Run: `node --test mcp-website/hooks/usePauseMotion.test.js`. Expected: PASS, 3/3.
- [ ] **Step 5: Modify `useReveal.js`** to accept `(selector = ".reveal")` and use it in place of the hardcoded `".reveal"` string in both the `querySelectorAll` and the class name added on intersect. Keep the class added on intersect equal to `"visible"` regardless of selector (existing CSS depends on `.visible`, unchanged).
- [ ] **Step 6: Verify no regression.** Run: `npm run lint` from `mcp-website/`. Expected: no new errors. Manually grep every existing call site (`grep -rn "useReveal(" mcp-website/components mcp-website/app`) and confirm each still calls `useReveal()` with zero arguments.
- [ ] **Step 7: Commit**

```bash
git add mcp-website/hooks/usePauseMotion.js mcp-website/hooks/usePauseMotion.test.js mcp-website/hooks/useReveal.js
git commit -m "feat(home): add pause-motion hook and generalize useReveal selector"
```

---

### Task 4: `resolveHomeTheme`

**Files:**
- Create: `mcp-website/lib/home/resolveHomeTheme.js`
- Test: `mcp-website/lib/home/resolveHomeTheme.test.js`

**Interfaces:**
- Produces: `resolveHomeTheme(settingResult: {success: boolean, data?: {value?: unknown}, error?: unknown} | null | undefined): "mix" | "doel"`. Consumed by Task 24 (the `/` server read) and Task 22 (the preview route's `variant` query-param normalisation, by wrapping the raw param in the same `{success:true, data:{value}}` shape — no second normalization function is written).

- [ ] **Step 1: Write the failing tests**, covering the Review Focus #2 failure shapes verbatim from spec §11.2 step 4:

```js
import test from "node:test"
import assert from "node:assert/strict"
import { resolveHomeTheme } from "./resolveHomeTheme.js"

test("returns mix for a missing setting (success:false)", () => {
  assert.equal(resolveHomeTheme({ success: false, error: "timeout" }), "mix")
})
test("returns mix when value is null", () => {
  assert.equal(resolveHomeTheme({ success: true, data: { value: null } }), "mix")
})
test("returns mix for an unknown string value", () => {
  assert.equal(resolveHomeTheme({ success: true, data: { value: "nuits" } }), "mix")
})
test("returns mix for a non-string value", () => {
  assert.equal(resolveHomeTheme({ success: true, data: { value: 42 } }), "mix")
})
test("returns mix for null/undefined input", () => {
  assert.equal(resolveHomeTheme(null), "mix")
  assert.equal(resolveHomeTheme(undefined), "mix")
})
test("returns doel for the exact lowercase value", () => {
  assert.equal(resolveHomeTheme({ success: true, data: { value: "doel" } }), "doel")
})
test("trims and lowercases before matching", () => {
  assert.equal(resolveHomeTheme({ success: true, data: { value: " DOEL  " } }), "doel")
})
```

- [ ] **Step 2: Run test to verify it fails.** Run: `node --test mcp-website/lib/home/resolveHomeTheme.test.js`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `resolveHomeTheme(settingResult)`** per spec §11.2 step 4 exactly: compute `String(settingResult?.data?.value ?? "").trim().toLowerCase()`; return it if it is `"mix"` or `"doel"`; otherwise return `"mix"`.
- [ ] **Step 4: Run test to verify it passes.** Run: `node --test mcp-website/lib/home/resolveHomeTheme.test.js`. Expected: PASS, 7/7.
- [ ] **Step 5: Commit**

```bash
git add mcp-website/lib/home/resolveHomeTheme.js mcp-website/lib/home/resolveHomeTheme.test.js
git commit -m "feat(home): add resolveHomeTheme with mix fallback"
```

---

### Task 5: `HomeMark` (giant logo)

**Files:**
- Create: `mcp-website/components/home/HomeMark.jsx`
- Create: `mcp-website/public/videos/oneshot-home.mp4` (binary, via ffmpeg)
- Create: `mcp-website/public/videos/oneshot-home-poster.jpg` (binary, via ffmpeg)

**Interfaces:**
- Consumes: `usePauseMotion()` (Task 3).
- Produces: `<HomeMark variant="mix"|"doel" shrunk={boolean} />`. `shrunk` is passed by `HomeHeader` (Task 19) once scroll has passed 75% of viewport height; `HomeMark` itself does not read scroll position — that responsibility stays in `HomeHeader`/`HomeVariant` so there is exactly one scroll listener (spec §13.2 forbids a per-section `getComputedStyle` sweep).
- Produces: `mcp-website/public/videos/oneshot-home.mp4` and `oneshot-home-poster.jpg`, the one compressed clip/poster pair the whole plan reuses — Task 9's `Reel` reuses these same two files; it does not re-run ffmpeg.
- Is the page's single `<h1>`: renders `<h1><a href="#top" aria-label="Music Connecting People">…</a></h1>`.

- [ ] **Step 1 (asset):** Produce the compressed clip and poster from the real production source now, since this task is the first to need them. Source `mcp-website/public/videos/oneshot.mp4`. Command exactly per Global Constraints' ffmpeg settings. Verify the clip is ≤6,291,456 bytes (`stat -f%z mcp-website/public/videos/oneshot-home.mp4`) and the poster ≤150 KB.
- [ ] **Step 2:** Implement `HomeMark` using `/public/bimi-logo.svg` as a CSS luminance mask (`mask-image: url(/bimi-logo.svg)`, `mask-size: contain`, `mask-repeat: no-repeat`), exactly the mechanism the mockup's `.logo{...mask:var(--logo)...}` already uses, but pointing at the real file instead of an embedded base64 PNG (anti-goal: no mockup assets committed as-is).
- [ ] **Step 3:** `variant="doel"`: render a `<video src="/videos/oneshot-home.mp4" poster="/videos/oneshot-home-poster.jpg">` (the Step 1 asset) behind the mask with `mix-blend-mode` unnecessary since the mask itself clips it to the logo shape; `muted loop playsinline aria-hidden="true"`; when `usePauseMotion().paused` is true, do not autoplay — show the poster frame only (a static `<img>` in place of `<video>`).
- [ ] **Step 4:** `variant="mix"`: render the mask filled with solid `var(--ink)` (`background:var(--ink)` behind the mask), no video.
- [ ] **Step 5:** Size: `width:min(90vw, 62vh * 2.227)` when `!shrunk`, `width:96px` when `shrunk`, transition `width 0.3s cubic-bezier(0,0,0.2,1)` guarded by `usePauseMotion().paused` (no transition, snap directly, when paused).
- [ ] **Step 6:** Manual verification: run `npm run dev` in `mcp-website/`, visit a throwaway route or Storybook-less check via temporarily rendering `<HomeMark variant="doel" shrunk={false}/>` inside `app/admin/home-preview/page.jsx` once Task 22 exists (defer final visual check to Task 22's own verification step; for now, verify with `npm run build` that the component compiles with no type/lint errors: `npm run lint`).
- [ ] **Step 7: Commit**

```bash
git add mcp-website/components/home/HomeMark.jsx mcp-website/public/videos/oneshot-home.mp4 mcp-website/public/videos/oneshot-home-poster.jpg
git commit -m "feat(home): add HomeMark giant-logo component and compressed hero asset"
```

---

### Task 6: `OpeningMix`

**Files:**
- Create: `mcp-website/components/home/OpeningMix.jsx`

**Interfaces:**
- Consumes: `HomeMark` (Task 5), `usePauseMotion()` (Task 3).
- Produces: `<OpeningMix tagline={string} />`. Tagline defaults to the placeholder `"A safe, emotionally immersive way of partying."` (spec §21 placeholder list; final copy is a later owner decision, not this plan's job).

- [ ] **Step 1:** Render `background:var(--orange)`, full `100svh`/`min-height:560px` section containing `<HomeMark variant="mix" shrunk={false}/>`, the tagline in `.h-d`, and a `"Next event ↓"` anchor link to `#next`.
- [ ] **Step 2:** Add the pixel-disturbance `<canvas>` behind the content: ~420ms tick interval, active only while the section is in the viewport (`IntersectionObserver`) AND `document.visibilityState === "visible"` AND `!usePauseMotion().paused`. When any of those is false, render one static frame (draw once, no `setInterval`).
- [ ] **Step 3:** Manual check: `npm run lint` passes; visually confirmed in Task 22's preview-route check.
- [ ] **Step 4: Commit**

```bash
git add mcp-website/components/home/OpeningMix.jsx
git commit -m "feat(home): add OpeningMix section with pixel canvas"
```

---

### Task 7: `OpeningDoel`

**Files:**
- Create: `mcp-website/components/home/OpeningDoel.jsx`

**Interfaces:**
- Consumes: `HomeMark` (Task 5).
- Produces: `<OpeningDoel tagline={string} />`. Same tagline default as Task 6.

- [ ] **Step 1:** Render `background:var(--ink)`, full-height section with `<HomeMark variant="doel" shrunk={false}/>` (the video-in-letters effect lives entirely inside `HomeMark`), tagline in `.h-d` with `color:var(--paper)`, and the same `"Next event ↓"` anchor.
- [ ] **Step 2:** Manual check: `npm run lint` passes; visually confirmed in Task 22.
- [ ] **Step 3: Commit**

```bash
git add mcp-website/components/home/OpeningDoel.jsx
git commit -m "feat(home): add OpeningDoel section"
```

---

### Task 8: `NextEvent`

**Files:**
- Create: `mcp-website/components/home/NextEvent.jsx`

**Interfaces:**
- Consumes: `event` prop shaped like `getNextEvent()`'s `events[0]` (fields used: `date`, `startTime`, `endTime`, `lineup`, `locationHint`, `location`, `status`, `slug`, `title`, `price` if present); `latestEpisode` and a newsletter submit for the empty state.
- Produces: `<NextEvent event={Event|null} latestEpisode={Episode|null} />`.

- [ ] **Step 1:** When `event` is present, render the facts exactly as `NextEventSection`'s existing logic (spec §9.2): date `DD.MM.YYYY` parsed the same way; `startTime — endTime` when both present; non-empty `lineup` entries; location via `event.locationHint || event.location` (open item 13 — kept exactly, per the owner's 2026-12-10 decision to preserve parity); CTA `"Tickets & Info →"` linking to `routes.events.details(event.slug)` when `status === "active"`, otherwise a secondary-style CTA to the same href. Show a price line `"from €<price>"` only if `event.price` (or whatever field the existing payload already carries — confirm the exact field name against `getNextEvent()`'s real payload before writing this step's code, do not invent a new backend field) is present; otherwise omit the price line entirely (open item 8).
- [ ] **Step 2:** When `event` is `null`, render `latestEpisode`'s title/summary and a newsletter signup form in the same paper-colored slot (spec decision 5, §18), calling `sendNewsLetterRequest({email})` from `@/services/newsLetter` on submit — same call Task 18's `Join`/Task 20's `HomeFooter` already use elsewhere, each with its own local form state.
- [ ] **Step 3:** Contrast: paper background, ink text only (allowed pairing).
- [ ] **Step 4: Commit**

```bash
git add mcp-website/components/home/NextEvent.jsx
git commit -m "feat(home): add NextEvent section with empty-state fallback"
```

---

### Task 9: `Reel` (Mix video triptych)

**Files:**
- Create: `mcp-website/components/home/Reel.jsx`

**Interfaces:**
- Consumes: `usePauseMotion()` (Task 3); `mcp-website/public/videos/oneshot-home.mp4` and `oneshot-home-poster.jpg`, already produced by Task 5 Step 1 — this task does not run ffmpeg again, it only reads those two files (they must already exist on disk; if Task 5 has not landed yet, this task is blocked, not independently runnable).
- Produces: `<Reel heading={string} />`. Heading defaults to the placeholder `"Hear it happen"`.

- [ ] **Step 1:** Render three `<video>` columns, all three using `src="/videos/oneshot-home.mp4"` (Task 5's asset) at three time offsets (`0`, `9.5`, `19`s — set via a `currentTime` seek on `loadedmetadata`, since one `<video>` element can only hold one playhead; three separate elements each seek independently), `loop muted playsinline`, two `aria-hidden="true"`, the center one with `aria-label="Open air MCP party"`. Mobile (`<520px`): mount only the center video (the other two are not rendered at all, not just hidden — spec §17, §16).
- [ ] **Step 2:** Overlay `heading` in `.h-d` plus a `<button aria-pressed={soundOn}>Sound on ♪</button>` toggling the center video's `muted` property. Auto-mute when the section is less than 30% visible (`IntersectionObserver` with a 0.3 threshold) and never start with `muted={false}` on mount.
- [ ] **Step 3:** When `usePauseMotion().paused`, do not autoplay any of the three videos — show each one's `poster="/videos/oneshot-home-poster.jpg"` only, and hide the sound toggle (no audio source is playing to toggle).
- [ ] **Step 4: Commit**

```bash
git add mcp-website/components/home/Reel.jsx
git commit -m "feat(home): add Reel section reusing the compressed hero clip"
```

---

### Task 10: `PhotoColumns` (Doel)

**Files:**
- Create: `mcp-website/components/home/PhotoColumns.jsx`

**Interfaces:**
- Consumes: `getImageUrls("foto/showcase")` / `getImageUrlsFromBucket("foto/showcase", bucket)` from `@/config/firebaseStorage` — same functions and same `SHOWCASE_FOLDER` constant `AboutUs.jsx` already uses (open item 4 decision).
- Produces: `<PhotoColumns line={string} />`.

- [ ] **Step 1:** Fetch showcase images the same way `AboutUs.jsx` does (copy its fallback-bucket pattern, do not import from `AboutUs.jsx` itself — that file is a shared component out of scope for modification per anti-goals), pick up to 4 at random, render as staggered columns with natural exposure (no `brightness()` filter — spec §8.4).
- [ ] **Step 2:** Render `line` under/over the columns in `.h-d`, `color:var(--paper)` on `var(--ink)` background.
- [ ] **Step 3: Commit**

```bash
git add mcp-website/components/home/PhotoColumns.jsx
git commit -m "feat(home): add PhotoColumns section for Doel variant"
```

---

### Task 11: `Manifesto`

**Files:**
- Create: `mcp-website/components/home/Manifesto.jsx`

**Interfaces:**
- Produces: `<Manifesto />` — static content, two inline showcase photo chips (reuse the same showcase-fetch pattern as Task 10, 2 images instead of 4), an "Our story →" link to `routes.about`.

- [ ] **Step 1:** Render the manifesto paragraph and sub-paragraph as placeholders (spec §21 placeholder list: "the manifesto sentence and sub-paragraph" — carry over `AboutUs.jsx`'s existing English philosophy copy verbatim as the placeholder text, since it is already approved production copy in English, satisfying open item 1's "full English" decision without inventing new copy).
- [ ] **Step 2:** `background:var(--ink)`, text `color:var(--paper)` (allowed pairing).
- [ ] **Step 3: Commit**

```bash
git add mcp-website/components/home/Manifesto.jsx
git commit -m "feat(home): add Manifesto section"
```

---

### Task 12: `Band`

**Files:**
- Create: `mcp-website/components/home/Band.jsx`

**Interfaces:**
- Consumes: `usePauseMotion()` (Task 3).
- Produces: `<Band />` — fixed text `"Music connecting people ✳ Since 2022 ✳ Events ✳ Radio ✳ Community"`, repeated.

- [ ] **Step 1:** Implement as a new component (do **not** reuse or modify the shared `Ticker.jsx` — that component has no reduced-motion or hover-pause handling and is used by `AboutUs.jsx` on `/about`; changing it risks anti-goal "shared components altering other pages"). Use CSS `@keyframes marquee` at 38s linear, `animation-play-state: paused` on `:hover` (spec intent item 5) and under `prefers-reduced-motion: reduce` or `usePauseMotion().paused`.
- [ ] **Step 2:** `background:var(--orange)`, text `color:var(--ink)` (allowed pairing, large text).
- [ ] **Step 3: Commit**

```bash
git add mcp-website/components/home/Band.jsx
git commit -m "feat(home): add Band marquee with hover and reduced-motion pause"
```

---

### Task 13: `Episodes`

**Files:**
- Create: `mcp-website/components/home/Episodes.jsx`

**Interfaces:**
- Consumes: `getEventPhotoAlbums()` from `@/lib/event-photo-albums` → `{events, error}` (no built-in limit — confirmed by reading the function; this component slices itself, same pattern `RadioSection.jsx` already uses for its own 6-item cap).
- Produces: `<Episodes albums={Album[]} />` where `albums` is the already-sliced `events.slice(0, 6)` passed down from `HomeVariant` (Task 20), each rendered as a poster card linking to `routes.events.foto.details(album.slug)` ("PHOTOS →"), plus a section-level `"All events →"` link to `routes.events.allevents` (open item 12 decision).

- [ ] **Step 1:** Render up to 6 poster cards (4:5 aspect, `var(--paper)` card background, offset vertical rhythm on desktop, hover tilt disabled when `usePauseMotion().paused`).
- [ ] **Step 2:** `background:var(--green)`, heading text `color:var(--paper)` (allowed pairing).
- [ ] **Step 3: Commit**

```bash
git add mcp-website/components/home/Episodes.jsx
git commit -m "feat(home): add Episodes poster grid"
```

---

### Task 14: `Gallery`

**Files:**
- Create: `mcp-website/components/home/Gallery.jsx`

**Interfaces:**
- Consumes: same showcase-fetch pattern as Task 10 (4 images this time, matching the mockup's 4-photo strip).
- Produces: `<Gallery />` — `"All galleries →"` link to `routes.events.foto.gallery`.

- [ ] **Step 1:** Render 4 staggered photos, natural exposure, `background:var(--paper)`, `color:var(--ink)` (allowed pairing).
- [ ] **Step 2: Commit**

```bash
git add mcp-website/components/home/Gallery.jsx
git commit -m "feat(home): add Gallery section"
```

---

### Task 15: `Radio`

**Files:**
- Create: `mcp-website/components/home/Radio.jsx`

**Interfaces:**
- Consumes: `episodes` prop (already fetched by `page.jsx`/preview route via existing `getPublishedEpisodes()`), `RadioCard` from `@/components/pages/RadioCard` (reused unmodified — same props `{episode, index}` `RadioSection.jsx` already passes it).
- Produces: `<Radio episodes={Episode[]} />`.

- [ ] **Step 1:** Sort and slice to 6 exactly as `RadioSection.jsx` does (`[...episodes].sort((a,b) => (b.episodeNumber||0)-(a.episodeNumber||0)).slice(0,6)`), render each via the reused `RadioCard`, plus `"All on SoundCloud ↗"` (external link, unchanged URL) and `"All on SoundCloud ↗"` → actually per spec §9.2 both the external SoundCloud link and `"View All Episodes →"` to `routes.radio` when `episodes.length > 6` — reuse both conditions from `RadioSection.jsx` verbatim.
- [ ] **Step 2:** Add the CSS-mask waveform decoration (6s keyframes), paused under `usePauseMotion().paused`.
- [ ] **Step 3:** `background:var(--teal)`, text `color:var(--paper)` (allowed pairing).
- [ ] **Step 4: Commit**

```bash
git add mcp-website/components/home/Radio.jsx
git commit -m "feat(home): add Radio section reusing RadioCard"
```

---

### Task 16: `Join`

**Files:**
- Create: `mcp-website/components/home/Join.jsx`

**Interfaces:**
- Consumes: `sendNewsLetterRequest({email})` from `@/services/newsLetter` (same call `Footer.jsx` already makes).
- Produces: `<Join />` — the 4 how-it-works steps (including step 04's "never public address" copy), the wallet card (`/apple_wallet.png`, `/google_wallet.png`, `/tessera-mockup.png` — same public assets `HowItWorksSection.jsx` already references), and the newsletter form.

- [ ] **Step 1:** Translate `HowItWorksSection.jsx`'s 4 step titles/bodies to English as this task's placeholder copy (open item 1: full English decision; these are still placeholders per spec decision 6, final copy is a later owner pass — do not invent new content beyond a direct translation of the existing approved Italian copy).
- [ ] **Step 2:** Render the wallet card exactly as `HowItWorksSection.jsx` does (same three images, same "Apple Wallet / Google Wallet" labels), and the newsletter form with a visible `<label>` (not placeholder-only — spec §15.6).
- [ ] **Step 3:** `background:var(--orange)`, text `color:var(--ink)` (allowed pairing).
- [ ] **Step 4: Commit**

```bash
git add mcp-website/components/home/Join.jsx
git commit -m "feat(home): add Join section with how-it-works and newsletter"
```

---

### Task 17: `Contact`

**Files:**
- Create: `mcp-website/components/home/Contact.jsx`

**Interfaces:**
- Consumes: `sendContactRequest(form)` from `@/services/contactService`, `form = {name, email, message}` → `{success, message}` (exact existing signature, read from `ContactUs.jsx`).
- Produces: `<Contact />`.

- [ ] **Step 1:** Reuse the exact same submit flow as `ContactUs.jsx` (same service call, same field set, same success/error states) with visible labels, new home styling (`background:var(--ink)`, `color:var(--paper)`).
- [ ] **Step 2:** `aria-live` region for the success/error message (spec §15.6).
- [ ] **Step 3: Commit**

```bash
git add mcp-website/components/home/Contact.jsx
git commit -m "feat(home): add Contact section reusing sendContactRequest"
```

---

### Task 18: `HomeFooter`

**Files:**
- Create: `mcp-website/components/home/HomeFooter.jsx`

**Interfaces:**
- Consumes: `legalInfo`, `socialLinks`, `iubendaLinks` from `@/config/legal-info` (same constants `Footer.jsx` already imports), `usePauseMotion()` (Task 3).
- Produces: `<HomeFooter />`.

- [ ] **Step 1:** Render the full-width logo, Instagram/YouTube social links (`socialLinks.instagram`, `socialLinks.youtube` — note: spec text says "SoundCloud" but the real `socialLinks` constant has `instagram`/`youtube`, not `soundcloud`; use the real constant's actual keys, not the spec's paraphrase), Contact link (`routes.contact`), Privacy/Cookie links (`iubendaLinks.privacyPolicy`, `iubendaLinks.cookiePolicy`), and `legalInfo.name`/`.address`/`.vat`/`.fiscalCode` — every field `Footer.jsx` shows today, unchanged values.
- [ ] **Step 2:** Add the "Pause motion" toggle button here (open item 6's proposal; footer chosen over header to keep `HomeHeader` — Task 19 — to navigation/account concerns only): `<button aria-pressed={paused} onClick={toggle}>Pause motion</button>` wired to `usePauseMotion()`.
- [ ] **Step 3:** `background:var(--ink)`, text `color:var(--paper)` (allowed pairing).
- [ ] **Step 4: Commit**

```bash
git add mcp-website/components/home/HomeFooter.jsx
git commit -m "feat(home): add HomeFooter with legal data and pause-motion toggle"
```

---

### Task 19: `HomeHeader`

**Files:**
- Create: `mcp-website/components/home/HomeHeader.jsx`

**Interfaces:**
- Consumes: `useUser()` from `@/contexts/userContext` → `{user, isAdmin, loading}` (exact shape confirmed by reading `contexts/userContext.js`), `routes` from `@/config/routes`, `HomeMark` (Task 5).
- Produces: `<HomeHeader />` — fixed 68px header; manages the single scroll listener that computes `shrunk` and the active section's color, passed down to `HomeMark` and used for the header's own background/Tickets-button color-follow (spec §13.2).

- [ ] **Step 1:** Desktop (`≥860px`): left side renders the 5 nav links (`Events→/events, Radio→/radio, Photos→/events-foto, About→/about, Contact→/contact`, same hrefs `Navigation.jsx`'s `NAV_LINKS` already uses); right side renders the account entry reusing `Navigation.jsx`'s exact role logic (`!user` → "Area soci" + staff-login button; `user && !isAdmin` → "Area soci"/dashboard link; `user && isAdmin` → Admin link to `routes.admin.dashboard`) and a "Tickets" button to `routes.events.allevents`.
- [ ] **Step 2:** Below `860px`: a menu button that opens a full-screen overlay listing all the same destinations plus the same account entry — reuse `Navigation.jsx`'s existing mobile-overlay pattern (burger icon + fixed full-screen `<div>` with the nav list) as the structural model, restyled to the home's identity. This closes open item 11 without inventing a new interaction pattern.
- [ ] **Step 3:** One scroll listener (rAF-throttled or `IntersectionObserver` per section boundary — spec §13.2 forbids a `getComputedStyle` sweep every scroll event) sets: (a) `shrunk` passed to `HomeMark`; (b) a solid header background once the opening has scrolled past; (c) the Tickets button's color (inverts to ink when the section under the header is orange).
- [ ] **Step 4: Commit**

```bash
git add mcp-website/components/home/HomeHeader.jsx
git commit -m "feat(home): add HomeHeader with mobile menu and role-based account entry"
```

---

### Task 20: `HomeVariant`

**Files:**
- Create: `mcp-website/components/home/HomeVariant.jsx`

**Interfaces:**
- Consumes: every component from Tasks 5-19.
- Produces: `<HomeVariant variant={"mix"|"doel"} nextEvent={Event|null} latestEpisode={Episode|null} episodes={Episode[]} albums={Album[]} />`. This is what both `page.jsx` (Task 24) and the preview route (Task 22) render. Sets `data-home-root` on its outermost element and `data-home-variant={variant}` (Review Focus #1's test target).

- [ ] **Step 1:** Render, in order, per spec §9.1: `HomeHeader`, then (`variant==="mix" ? OpeningMix : OpeningDoel`), `NextEvent`, (`variant==="mix" ? Reel : PhotoColumns`), `Manifesto`, `Band`, `Episodes` (passing `albums.slice(0,6)`), `Radio` (passing `episodes`), `Gallery`, `Join`, `Contact`, `HomeFooter`.
- [ ] **Step 2:** Code-split the variant-specific pieces with `next/dynamic`, so the unselected variant's component code is not in the bundle (spec §11.2 step 5). These components are named exports (this codebase never uses `export default` — confirmed in `AboutUs.jsx`, `ContactUs.jsx`, `Footer.jsx`, `RadioCard.jsx`), so each dynamic import must resolve the named export explicitly: `dynamic(() => import("./OpeningMix").then(mod => mod.OpeningMix))`, and the same `.then(mod => mod.X)` pattern for `OpeningDoel`, `Reel`, `PhotoColumns`.
- [ ] **Step 3:** Import `home-tokens.css` here (the single entry point, so no other file needs to import it).
- [ ] **Step 4:** Manual verification via Task 22's preview route once it exists: confirm `document.querySelector('[data-home-variant]')` shows exactly one value and no DOM nodes belonging to the other variant's component exist (`document.querySelectorAll('[data-home-root] [data-variant-only]')` — add a `data-variant-only={variant}` attribute to each variant-specific component's root for this check, or simply confirm via React DevTools that `OpeningDoel`/`Reel` are not mounted when `variant==="mix"`).
- [ ] **Step 5: Commit**

```bash
git add mcp-website/components/home/HomeVariant.jsx
git commit -m "feat(home): add HomeVariant root assembling both variants"
```

---

### Task 21: Admin "Home page" settings card

**Files:**
- Modify: `mcp-website/app/admin/settings/page.jsx`
- Create: `mcp-website/lib/home/excludeHomeTheme.js`
- Test: `mcp-website/lib/home/excludeHomeTheme.test.js`

**Interfaces:**
- Consumes: `getSetting("home_theme")`, `setSetting("home_theme", value)` from `@/services/admin/settings` (exact existing functions), `resolveHomeTheme` (Task 4), `Button`/`Input`/`Switch` from `@/components/ui/*` (already imported in this file), `Dialog` from `@/components/ui/dialog` (confirmed present in this repo).

- [ ] **Step 1: Write the failing test.** Since this file has no existing test harness and this repo has no component-test runner, this task's correctness gate is the Review Focus #3 requirement expressed as an assertion on a pure helper, kept in its own file (not inlined in the page component) so it is unit-testable with `node:test`:

```js
import test from "node:test"
import assert from "node:assert/strict"
import { excludeHomeTheme } from "./excludeHomeTheme.js"

test("excludeHomeTheme drops the home_theme key from the generic list", () => {
  const input = { home_theme: "doel", payment_blocked: false }
  assert.deepEqual(excludeHomeTheme(input), { payment_blocked: false })
})
test("excludeHomeTheme is a no-op when home_theme is absent", () => {
  assert.deepEqual(excludeHomeTheme({ payment_blocked: false }), { payment_blocked: false })
})
```

- [ ] **Step 2: Run test to verify it fails.** Run: `node --test mcp-website/lib/home/excludeHomeTheme.test.js`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `excludeHomeTheme(map)`** in `mcp-website/lib/home/excludeHomeTheme.js`: return a shallow copy of `map` with the `"home_theme"` key deleted.
- [ ] **Step 4: Run test to verify it passes.** Expected: PASS, 2/2.
- [ ] **Step 5:** In `app/admin/settings/page.jsx`, call `excludeHomeTheme(normalized)` before `setSettings(...)` so `"home_theme"` never appears in the free-text list (Review Focus #3).
- [ ] **Step 6:** Add a dedicated "Home page" `Card` above the generic list: fetch `getSetting("home_theme")` on mount, display the resolved variant via `resolveHomeTheme(result)` with the label `"Mix (default)"` when the raw value is missing/invalid; two buttons `Preview Mix` / `Preview Doel` each opening `/admin/home-preview?variant=mix` / `=doel` in a new tab (`window.open(url, "_blank")`); one `Activate` button per variant opening a `Dialog` with the confirmation text `"Activate <variant> on the public home? It will be visible within about 2 minutes."` — on confirm, call `setSetting("home_theme", variant)` and show a success/error toast via the existing `toast` import.
- [ ] **Step 7: Commit**

```bash
git add mcp-website/app/admin/settings/page.jsx mcp-website/lib/home/excludeHomeTheme.js mcp-website/lib/home/excludeHomeTheme.test.js
git commit -m "feat(admin): add Home page variant card with preview and activate"
```

---

### Task 22: Preview route and admin layout full-bleed branch

**Files:**
- Create: `mcp-website/app/admin/home-preview/page.jsx`
- Modify: `mcp-website/app/admin/layout.jsx`

**Interfaces:**
- Consumes: `HomeVariant` (Task 20), `getNextEvent`, `getPublishedEpisodes`, `getEventPhotoAlbums` (same calls `page.jsx` will make in Task 24).

- [ ] **Step 1:** In `app/admin/home-preview/page.jsx` (server component), read `searchParams.variant`; normalize by reusing `resolveHomeTheme` itself (Task 4) rather than duplicating its allowlist check — wrap the raw param in the same shape it already accepts: `const variant = resolveHomeTheme({ success: true, data: { value: searchParams?.variant } })`. This is the one normalization function in the whole plan; both the preview route and `page.jsx` (Task 24) call it, never reimplement it. Fetch the same public data `page.jsx` will fetch; render a fixed, non-dismissable banner (`"PREVIEW — <variant> — <active|not active>"`, where "active" compares against the real current `home_theme` fetched via `getSetting`) with `Activate this variant` (same confirm-dialog flow as Task 21, extracted into a small shared `ActivateVariantDialog` component used by both the settings page and this banner) and `Close` (navigates back to `routes.admin.settings`); render `<HomeVariant variant={variant} .../>` below the banner. Add `export const metadata = { robots: { index: false, follow: false } }`.
- [ ] **Step 2:** In `app/admin/layout.jsx`, import `usePathname` from `next/navigation`. After the existing `loading`/`!user || !isAdmin` guards (unchanged — spec §12.2 "the auth gate stays the same"), branch: if `pathname?.startsWith("/admin/home-preview")`, return `<ErrorProvider><Suspense fallback={<AdminLoading/>}>{children}</Suspense></ErrorProvider>` (no `SidebarProvider`/`CustomSidebar`/`SidebarInset` wrapper); otherwise return the existing sidebar-wrapped JSX unchanged.
- [ ] **Step 3:** Manual verification: `npm run dev`, sign in as an admin, visit `/admin/home-preview?variant=mix` and `?variant=doel`, confirm no sidebar chrome renders and the banner shows correctly; visit `/admin/home-preview?variant=bogus` and confirm it falls back to Mix with a warning in the banner.
- [ ] **Step 4: Commit**

```bash
git add mcp-website/app/admin/home-preview/page.jsx mcp-website/app/admin/layout.jsx
git commit -m "feat(admin): add home-preview route with full-bleed layout"
```

---

### Task 23: Global chrome suppression

**Files:**
- Modify: `mcp-website/components/TopBar.jsx`
- Modify: `mcp-website/components/Footer.jsx`
- Create: `mcp-website/components/WavePatternOverlay.jsx`
- Modify: `mcp-website/app/layout.js`

**Interfaces:**
- Produces: `<WavePatternOverlay />`, a `"use client"` component that calls `usePathname()` and renders the existing `<div className="wave-pattern fixed inset-0 opacity-10 pointer-events-none" />` unless the pathname is `"/"` or starts with `"/admin/home-preview"`.

- [ ] **Step 1:** In `TopBar.jsx`, add `pathname === "/" || pathname?.startsWith("/admin/home-preview")` to the existing `||`-chain of early-return conditions (alongside the current `/admin`, `/login`, `/dashboard`, `*/guide` checks). Note `/admin/home-preview` already starts with `/admin`, so this specific addition is redundant for TopBar's own check order but kept for clarity and to make the condition self-documenting; the one addition that actually changes behavior here is `pathname === "/"`.
- [ ] **Step 2:** In `Footer.jsx` (already `"use client"`), add `const pathname = usePathname()` (new import) and an early `if (pathname === "/" || pathname?.startsWith("/admin/home-preview")) return null` before its existing render — this file currently has no pathname check at all.
- [ ] **Step 3:** Create `WavePatternOverlay.jsx` per the Interfaces block above. In `app/layout.js`, replace the inline `<div className="wave-pattern .../>` with `<WavePatternOverlay />` and import it.
- [ ] **Step 4:** Manual verification: `npm run dev`, confirm `/about`, `/contact`, `/radio` still show the global nav, footer and wave overlay unchanged; confirm `/` and `/admin/home-preview?variant=mix` show none of the three (the home's own `HomeHeader`/`HomeFooter` from Tasks 18-19 are what's visible instead, once Task 24 wires `/` — until then, `/` will show a blank gap where the global chrome used to be, which is expected and temporary mid-plan).
- [ ] **Step 5: Commit**

```bash
git add mcp-website/components/TopBar.jsx mcp-website/components/Footer.jsx mcp-website/components/WavePatternOverlay.jsx mcp-website/app/layout.js
git commit -m "feat(home): suppress global chrome on home and preview routes"
```

---

### Task 24: Final integration — wire `/` to `HomeVariant`

**Files:**
- Modify: `mcp-website/app/page.jsx`

**Interfaces:**
- Consumes: `resolveHomeTheme` (Task 4), `getSetting("home_theme")` from `@/services/admin/settings` (the existing public wrapper — same function the preview route uses), `HomeVariant` (Task 20).

- [ ] **Step 1: Write the failing test.** This is an integration point with no existing test harness for server components in this repo; the gate is Review Focus #1, expressed as a manual-but-precise verification script rather than an automated test (consistent with this repo's actual tooling): after Step 2, run `npm run build && npm run start` in `mcp-website/`, then `curl -s http://localhost:3000/ | grep -o 'data-home-variant="[a-z]*"'` — expected exactly one match, and `curl -s http://localhost:3000/ | grep -c 'data-home-root'` — expected `1`. Before Step 2, run the same `curl` against the still-unmodified page and confirm it currently has **no** `data-home-root` match (proving the test is meaningful, i.e. it would fail today).
- [ ] **Step 2: Implement.** In `app/page.jsx`, add alongside the existing `getNextEvent()`/`getPublishedEpisodes()` try/catch blocks a third parallel read: `let variant = "mix"; try { const themeRes = await getSetting("home_theme"); /* AbortSignal.timeout for the ≤1500ms bound, applied via fetchOptions on a thin call or by racing Promise.race with a timeout promise since getSetting() itself takes no options param */ variant = resolveHomeTheme(themeRes) } catch { /* variant stays "mix" */ }`. Also fetch `albums` via `getEventPhotoAlbums()` (new import, same pattern as the other two fetches, same try/catch-to-empty-array style). Replace the `<HomeClient nextEvent={nextEvent} radioEpisodes={radioEpisodes} />` line with `<HomeVariant variant={variant} nextEvent={nextEvent} episodes={radioEpisodes} albums={albums.events ?? []} latestEpisode={radioEpisodes[0] ?? null} />`.
- [ ] **Step 3: Run the verification script from Step 1 again.** Expected: exactly one `data-home-variant` match, `data-home-root` count `1`.
- [ ] **Step 4:** Confirm the 1500ms timeout bound: since `getSetting()` takes no options parameter, implement the bound as `await Promise.race([getSetting("home_theme"), new Promise((_, reject) => setTimeout(() => reject(new Error("home_theme timeout")), 1500))])` inside the try block, so a slow backend cannot delay `/`'s render past 1.5s before falling back to Mix.
- [ ] **Step 5:** Manual check: stop the Firestore emulator/backend entirely, reload `/` locally, confirm it still renders (Mix) within the timeout instead of hanging.
- [ ] **Step 6: Commit**

```bash
git add mcp-website/app/page.jsx
git commit -m "feat(home): wire / to server-resolved HomeVariant with mix fallback"
```

---

### Task 25: Cross-cutting verification pass

**Files:** none (verification only; fixes discovered here go back into the relevant Task's files via small follow-up commits on this same branch, not a new task)

- [ ] **Step 1 — Contrast (Review Focus #5):** for every section built in Tasks 6-18, read the actual rendered background/text color pair from the DOM (devtools) and check it against the Global Constraints' allowed-pairings table with a contrast calculator (e.g. WebAIM). Record any mismatch found and fix it in the owning task's file before continuing.
- [ ] **Step 2 — Reduced motion (Review Focus #4):** with devtools' "Emulate CSS prefers-reduced-motion: reduce" forced on, reload `/` and the preview route for both variants; confirm: the pixel canvas draws once and stops, `HomeMark`'s shrink has no transition, the `Reel`/`OpeningDoel` videos show posters only, `Band` is static, the radio waveform is static, poster hover-tilt is absent. Separately, use the "Pause motion" toggle (Task 18) with reduced-motion OFF and confirm it produces the identical frozen state.
- [ ] **Step 3 — Responsive (spec §17):** check widths 360, 390, 768, 1024, 1440 for both variants and the preview route; confirm `document.documentElement.scrollWidth <= document.documentElement.clientWidth` at each width via the console, not by eye.
- [ ] **Step 4 — Performance (spec §16, against Task 1's baseline):** run Lighthouse on the built `/` (both variants activated in turn via the admin card) at the same mobile/desktop profiles Task 1 used; confirm LCP/TBT/CLS/total-transfer are no worse than Task 1's recorded numbers, and that the inactive variant's JS is absent from the network panel (code-splitting check for Task 20 Step 2).
- [ ] **Step 5 — Accessibility sweep (spec §15):** confirm exactly one `<h1>` on `/`, sensible heading order, every interactive element shows the `:focus-visible` ring from Task 2, the sound toggle has `aria-pressed`, the newsletter/contact forms have visible labels and `aria-live` feedback.
- [ ] **Step 6 — Empty/failure states (spec §18):** locally force `getNextEvent()` to return no events and confirm the `NextEvent` empty state (Task 8 Step 2) renders instead of a broken slot; force the theme read to error and confirm Mix renders (already covered by Task 24 Step 5, re-confirm here against the final integrated page).
- [ ] **Step 7:** Record a short pass/fail note per step in `docs/process/ws9-prebuild-verification.md` under a new `## Post-Build verification (local)` heading, then commit.

```bash
git add docs/process/ws9-prebuild-verification.md
git commit -m "docs: record WS9 local verification pass before staging"
```

---

## Self-Review

**Spec coverage:** §1-4 (intent/goals/non-goals/anti-goals) → Global Constraints + every task's scope boundary. §5 (constraints/evidence) → reused verbatim as exact function/constant names throughout (e.g. `getSetting`, `safePublicFetch`, `getEventPhotoAlbums`, `legalInfo`). §6 (11 decisions) → decisions 1/7/9/11 in Global Constraints and Task 4/21/22; decisions 2-6,8,10 embedded in Tasks 8,16,18,2. §7 (approach B) → Task 24. §8 (visual identity) → Task 2 + per-section color assignments in Tasks 6-18. §9 (page structure/components) → Tasks 5-20 map 1:1 to the component table. §10 (parity map) → every "kept" row has an owning task (Reel/OpeningMix/OpeningDoel/NextEvent/Join/Manifesto+Band+Gallery/Radio/Contact/HomeFooter/HomeHeader); `WaveDivider` removal is implicit (not reused by any new component). §11 (variant mechanism) → Tasks 4, 24. §12 (admin/preview) → Tasks 21, 22. §13 (header/footer/mark) → Tasks 5, 18, 19, 23. §14 (motion) → Task 3 + consumed everywhere. §15 (a11y) → Task 2 (focus), Task 25 Step 5, plus per-component steps. §16 (performance) → Task 9 (video/poster), Task 25 Step 4. §17 (responsive) → Task 25 Step 3. §18 (empty/failure) → Task 8 Step 2, Task 25 Step 6. §19 (security/privacy) → no task adds a backend change or a public variant-forcing mechanism; covered implicitly by Global Constraints' "zero backend changes" line. §20 (rollout/rollback) → out of this plan's scope by design (Build plan stops before deploy; rollout follows the existing release process once this branch is reviewed). §21 (pre-Build blockers) → Task 1 (font/perf), Task 9 (media), logo already resolved (uses `bimi-logo.svg` directly, Task 5). §22 (acceptance criteria) → not individually enumerated as tasks since they are restatements of §2/§15/§16 already covered; Task 25 is the acceptance-criteria verification pass. §24 (13 open-item decisions) → each decision's concrete consequence is in the task that implements it (copy language → Task 11/16 English; placement → Task 16/17/18; video rights → Task 9; photos → Tasks 10/14; logo → Task 5; pause control → Task 18; no legacy fallback → absent by design, nothing to build; price-if-present → Task 8; settings exposure → explicitly out of scope, Global Constraints; fonts → Task 1/2; mobile menu → Task 19; episode links → Task 13; location parity → Task 8).

**Step scan:** every code step names an exact file, exact function/component signature, and the specific values the spec pins (hex colors, timeouts, byte budgets, breakpoints). No step says "handle edge cases" or leaves a type undefined elsewhere used.

**Type consistency:** `resolveHomeTheme(settingResult)` (Task 4) is called identically in Task 24; `usePauseMotion()`'s `{paused, toggle}` shape is referenced identically in Tasks 5,6,8 (indirectly via Reel/Band/etc.),9,12,13,15,18; `HomeVariant`'s props (`variant, nextEvent, latestEpisode, episodes, albums`) match exactly what Task 24 Step 2 passes and what Tasks 8/13/15 expect to receive as their own props from `HomeVariant`.

**Review Focus:** all 5 items have an owning test or verification step (Task 4's unit tests for #2; Task 21 Step 1-4 for #3; Task 24 Step 1/3 for #1; Task 3's hook + Task 25 Step 2 for #4; Task 25 Step 1 for #5).

**Proportion:** this plan is longer than the spec because the spec is itself unusually large (19 content sections plus 13 decisions) and because every task cites the exact existing function signatures discovered by reading the real codebase rather than inventing them — those citations are what let an implementer who has not read this codebase avoid re-deriving them. No task includes a full component's JSX body; styling and layout details the signature doesn't fix are left to the implementer, as intended.

---

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-12-11-ws9-home-build.md`. Please review the plan. Which execution approach would you prefer?

- **Subagent-driven** — A fresh subagent implements each task and a fresh reviewer checks it before the next one starts, then a whole-branch review at the end. Most thorough; costs a fresh context per task and per review.
- **Native** — I implement every task myself in this session, then one fresh reviewer on the most capable model checks the whole branch. Cheapest and fastest; no independent review until the end.

For this plan I recommend **subagent-driven**, because it has 25 tasks touching 30+ files with real interface dependencies between them (HomeVariant alone depends on 15 earlier tasks), and a shipped mistake here is a public-facing visual regression on the site's own home page, not an internal tool — the per-task review gate is worth its cost here. Does the plan capture what you want, and which execution approach should we use?
