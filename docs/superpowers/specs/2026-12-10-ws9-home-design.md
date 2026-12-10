# WS9 Design — Public Home Redesign (Phase 1: Home)

**Project:** MCP-WEB-PROJECT

**Status:** approved — Build plan written

**Created:** 2026-12-10

**Last updated:** 2026-12-11

**Approved:** 2026-12-11, by the project owner ("approva e parti"), after all 13 open items in section 24 were resolved one by one. Implementation plan: `docs/superpowers/plans/2026-12-11-ws9-home-build.md`.

**Parent intent:** `intent/frontend-renewal-intent.md`. It supersedes the `intent/intent.md` non-goal "No visual redesign" for the home page only.

**Evidence baseline:**

- `intent/frontend-renewal-intent.md`. The owner accepted all 11 proposed defaults in its open-questions table (section 6).
- The approved mockup `design/mockups/home-manifesto/index.html`, `preview.html` and `assets/`. These are reference only and must not be committed or published as they are.
- Repository inspection performed on 2026-12-10: `mcp-website/app/page.jsx`, `app/HomeClient.jsx`, `app/layout.js`, `app/fonts.js`, `components/pages/*`, `components/TopBar.jsx`, `components/Footer.jsx`, `components/Navigation.jsx`, `app/admin/settings/page.jsx`, `app/admin/layout.jsx`, `services/admin/settings.js`, `lib/fetch.js`, `mcp-website/package.json`, and the backend files `api/public/settings_api.py`, `api/admin/setting_api.py`, `dto/setting_api.py`, `models/settings.py` and `api/decorators/__init__.py`.
- Media metadata read with `ffprobe`/`mdls`, plus WCAG contrast ratios computed from the mockup palette. Section 5 has the figures.

No build, dev or test command was run for this document.

## 1. Intent

WS9 phase 1 replaces the public home page (`/`) with a new visual identity. The identity is black, warm white, orange, green and teal, with bold type, one colour per section, events shown as posters and photos left undarkened. The home ships in two approved variants, **Mix** and **Doel**. An admin can preview either variant and then activate it from the backend without a new release.

The phase changes presentation only, on one route. Ticket purchase, payments, authentication, cookie consent, API contracts, Firestore schemas and every other public page stay as they are. Every function and every piece of content on today's home is either carried into the new home or listed as an explicit owner decision.

## 2. Goals

1. Build the home in two variants that match the mockup on desktop and mobile:
   - **Mix:** orange opening, a giant logo with the pixel animation, a three-column video section with an audio toggle.
   - **Doel:** black opening, a giant logo with video inside the letters that shrinks into the header on scroll, staggered photo columns.
2. Select the active variant with one non-sensitive setting, `home_theme`, through the existing settings endpoints. No new cloud function and no new release are needed to switch.
3. Let an admin preview a variant with live public data before activating it.
4. Put the next event and the path to tickets right after the opening in both variants.
5. Keep all current home content, redesigned: next event, the four "how it works" steps, the membership wallet card, the address explanation, radio, about/manifesto, contact form, newsletter and legal footer data.
6. Keep the opening video at 6 MB or less, down from 51.5 MB, with a poster image shown immediately.
7. Meet WCAG AA contrast. Freeze all animation under `prefers-reduced-motion: reduce`. Pause the scrolling band on hover.
8. Make the home load no slower than it does today, against a baseline measured before Build.

## 3. Non-goals

- Restyling any other public page: events, event detail, radio, about, contact, photos, login, member area or scanner.
- Restyling the admin. WS9 adds one functional control and one preview route and nothing more.
- Variant B ("Nuits").
- Fixing PayPal cancellation or error handling.
- Changing the backend architecture, adding endpoints, or filtering the settings endpoints.
- A site-wide header or footer. The new ones appear on the home only in this phase (decision 4).
- Final marketing copy (decision 6). This spec marks placeholders and does not write the copy.
- Replacing the site-wide font stack. Section 21 only flags the licence check.

## 4. Anti-goals

WS9 phase 1 fails if it produces any of the following:

- a visible flash or switch from one variant to the other on load or on hydration;
- a home that renders both variants and hides one with CSS, which doubles the payload;
- any change to `firebase.json`, triggers, decorators, `function_secrets.py`, or any new public cloud function;
- any change to ticket purchase, PayPal, Apple Pay, login, the member session or the Iubenda cookie consent;
- changes to shared components (`AboutUs`, `ContactUs`, `RadioCard`, `Navigation`, `Footer`) that alter how `/about`, `/contact`, `/radio` or other pages render;
- a public, unauthenticated way to force a variant on `/` (for example `/?theme=doel`), or anything else that makes `/` render per request;
- mockup assets committed as they are: embedded base64 fonts, placeholder photos, `logo.js`, the mockup control bar, or "DATI DI ESEMPIO" data;
- GSAP added without a documented need that the existing tooling cannot meet (decision 9);
- the `design-taste-frontend` skill or its conventions used anywhere in this work (decision 8);
- invented final copy presented as approved.

## 5. Constraints and verified starting conditions

| Evidence (2026-12-10) | Design consequence |
|---|---|
| `app/page.jsx` is a server component. It fetches `getNextEvent()` (revalidate 60 s) and `getPublishedEpisodes()` (revalidate 300 s), then renders the client component `HomeClient`. | The variant can be resolved on the server inside the same render, so the HTML contains only one variant and nothing can flash. |
| `HomeClient` renders `HeroSection`, `NextEventSection`, `HowItWorksSection`, `AboutUs`, `RadioSection`, `ContactUs` and `WaveDivider`. | These sections form the parity baseline in section 10. |
| `AboutUs` is also used by `/about` and `ContactUs` by `/contact`. | The new home uses new home-scoped components. Shared components stay unchanged, or any change is proven not to alter other pages. |
| The current hero video `/videos/oneshot.mp4` is 51,508,320 bytes, 1080×1920, 28.1 s, H.264 with AAC at 192 kbps. It is rendered with `filter: brightness(0.42)`. `MobileHeroVideoSmooth.jsx` also references it, but no file imports that component. | The new home stops referencing this file. Deleting it is a separate cleanup, not required here. |
| The mockup clip `assets/video.mp4` is 5,685,410 bytes, 720×1280, 28.1 s, H.264 at about 1.5 Mbps with AAC at 96 kbps. Its poster `video-poster.jpg` is 47,211 bytes. | This shows a ≤6 MB clip with sound is feasible. The final asset still needs owner approval and a rights check (section 21). |
| The public `get_setting?key=…` (`@public_endpoint`) returns `{key, value}` for any key, and `{key, value: null}` with HTTP 200 when the document is missing. | No backend change is needed for `home_theme`. A missing value maps to the default. |
| The admin `set_settings` (`@admin_endpoint`) accepts any key and any value (`SetSettingRequestDTO`, `value: Any`), stored as Firestore `settings/{key}` → `{value}`. | Activating a variant needs no backend change. Value validation sits on the frontend, at the admin control and at the home read. |
| `get_settings` in `api/admin/setting_api.py` is decorated `@public_endpoint`, and without `key` it returns **all** settings with no authentication. | `home_theme` is not sensitive and the intent defers filtering, so WS9 adds none. This existing exposure is reported as open item 9. |
| `lib/fetch.js` `safePublicFetch` has no timeout but passes `fetchOptions` through to `fetch`. | The `home_theme` read needs an explicit timeout and must fall back safely. |
| `app/admin/settings/page.jsx` lists every stored key as a free-text input or a switch. | `home_theme` gets a dedicated, allowlisted control and is hidden from the free-text list. |
| `app/admin/layout.jsx` is a client-side admin gate (`useUser().isAdmin`, otherwise redirect). `TopBar` already hides itself on `/admin`, `/login`, `/dashboard` and `*/guide` through `usePathname`. | The preview route sits under `/admin`. The home hides the global chrome with the same pathname pattern. |
| `app/layout.js` renders `TopBar`, `Footer` and a fixed `.wave-pattern` overlay (opacity 0.1) on every page. It also loads Iubenda (`lazyOnload`), Meta Pixel and the Apple Pay SDK. | On `/` and the preview route, the global `TopBar`, `Footer` and `.wave-pattern` must not render or show. Iubenda, Meta Pixel, Apple Pay and `Toaster` keep their current behaviour. |
| `package.json` has `framer-motion ^12.4.2`, `tailwindcss-animate`, Tailwind 3 and no GSAP. `useReveal` is a plain IntersectionObserver hook. | Every motion in the mockup fits CSS keyframes, framer-motion (`useScroll`/`useTransform`, `useReducedMotion`), IntersectionObserver and a small canvas loop. GSAP is not introduced (section 14). |
| The mockup fonts are embedded Helvetica Neue 400/500/700 and Condensed Black 900, with name strings "Helvetica Neue; 17.0d2e1; 2021-02-05" and Linotype/Adobe copyright, plus Charter Roman ("14.0d2e1", Bitstream copyright). The same families ship in production today as TTF files in `app/fonts/`, alongside `AtlanticoFont-Demo.otf`. | Font licensing blocks Build (section 21, item 1). Its result may reach beyond the home (open item 10). |
| Mockup palette contrast: ink #11100e on paper #f2ecdf = 16.15; ink on orange #ff5a14 = 6.09; paper on green #0f7a46 = 4.58; paper on teal #0a6a74 = 5.36; **paper on orange = 2.65 (fails)**; **ink on green = 3.52 and ink on teal = 3.01 (fail for normal text)**. | Fixed text/background pairings and video scrims are required (section 15). |
| The mockup has no `<h1>`, no `:focus-visible` styles, a placeholder-only email field, a `.mix` play button with no state, and a header that hides its navigation below 860 px and 520 px. | Accessibility and parity requirements in sections 13 and 15 correct these. |
| Hosting is Firebase Hosting with `frameworksBackend` (Next SSR). `next.config.js` sets `images.unoptimized: true`. | Images must be sized and compressed at the source. The budget in section 16 accounts for this. |

## 6. Accepted owner decisions (binding)

| # | Decision |
|---|---|
| 1 | The default variant at launch is **Mix** (orange opening). |
| 2 | "Next event" comes immediately after the opening in **both** variants, unlike the Doel reference, where it follows the photos. |
| 3 | The contact form, membership wallet card, address explanation and legal footer data are all kept and redesigned. |
| 4 | The new header and footer appear on the home only in this phase. |
| 5 | Empty state with no upcoming events: show the latest episode and a newsletter signup invitation. |
| 6 | The owner approves final copy later. "Hear it happen" and similar strings are placeholders. |
| 7 | An admin can preview a variant before activating it. This is a requirement. |
| 8 | The `design-taste-frontend` skill and its conventions are not used. |
| 9 | Use existing animation tooling. GSAP only with a concrete need the existing tooling cannot meet. |
| 10 | The font licence must be verified before Build. This blocks Build. |
| 11 | Design proceeds now. Build follows a separately approved plan and the normal local → staging → production flow. |

## 7. Approaches considered for variant selection

### A — Client-side fetch after hydration

Render a default and then switch after `get_setting` resolves in the browser.

**Rejected.** It flashes the wrong variant whenever the setting is not the default, and it adds a browser round-trip.

### B — Server-side read inside the existing home render (recommended)

`app/page.jsx` reads `home_theme` on the server alongside the next event and episodes, with the same revalidation model, a timeout and an allowlist. It renders only the selected variant.

**Advantages:** no flash by construction, no new endpoint, no backend change, and the cost is one cached GET.

**Disadvantage:** a switch becomes visible only after the revalidation window. Section 11.4 bounds this.

### C — Build-time environment variable

**Rejected.** Every switch would need a new release, which contradicts intent item 2.

### D — Cookie, header or query parameter on `/`

**Rejected.** It makes `/` render per request, which costs performance and caching, and it would expose a public variant override (section 4).

## 8. Visual identity

### 8.1 Tokens

Tokens are defined once as CSS custom properties, scoped to the home root element (for example `[data-home-root]`), so other pages are not affected.

| Token | Value | Use |
|---|---|---|
| `--ink` | `#11100e` | Black sections and text on light or orange backgrounds |
| `--paper` | `#f2ecdf` | Warm white sections and text on ink, green or teal |
| `--orange` | `#ff5a14` | Mix opening, band, join, primary buttons |
| `--green` | `#0f7a46` | Episodes section |
| `--teal` | `#0a6a74` | Radio section |
| `--pad` | `clamp(16px, 3vw, 44px)` | Horizontal page padding |

The plan may convert these values to Tailwind theme entries, provided they stay scoped to the home.

### 8.2 Allowed text/background pairings (WCAG AA)

Only these pairings may carry text. Section 15 has the verification.

| Background | Text | Ratio |
|---|---|---|
| paper | ink | 16.15 |
| ink | paper | 16.15 |
| ink | orange (large text and buttons only) | 6.09 |
| orange | ink | 6.09 |
| green | paper | 4.58 |
| teal | paper | 5.36 |

Forbidden for text: paper on orange, orange on paper, ink on green, ink on teal, and orange on green or teal.

### 8.3 Typography

- Display (`.d` in the mockup): bold sans, weight 700, letter-spacing −0.045em, line-height 0.92. Section headings use `clamp(52px, 9vw, 150px)`.
- Body: the same sans at 400/500. Minimum body size is 16 px, and 18 px for lead paragraphs. No small grey text: muted text still has to meet the pairing table.
- The families are those in the mockup, **subject to the licence check** (section 21, item 1). If the check fails, the identity must survive a licensed substitute with an equivalent bold grotesque. The plan names the fallback stack.
- Fonts are served as subset WOFF2 through `next/font/local`, preloading only the weights the home uses. Base64 embedding as in the mockup is forbidden.

### 8.4 Section and image rules

- Each section has exactly one background colour from the token set.
- Photos and video are shown at natural exposure. No `brightness()` darkening and no dark gradient overlays, except a minimal text scrim where section 15 requires one.
- Events appear as posters: 4:5 image cards on a paper card, with offset vertical rhythm on desktop and a hover tilt (disabled under reduced motion).
- The grain overlay (`.grain`: SVG noise, `mix-blend-mode: multiply`, opacity 0.42) is allowed on the opening and join sections. Contrast is measured with the grain applied.

## 9. Page structure

### 9.1 Section order

| # | Mix (default) | Doel | Colour | Data source |
|---|---|---|---|---|
| 1 | Opening: orange, giant pixel logo, tagline, "Next event ↓" | Opening: ink, giant logo with video in the letters, tagline, "Next event ↓" | orange / ink | Static, plus the video asset in Doel |
| 2 | **Next event** | **Next event** | paper | `getNextEvent()` (existing) |
| 3 | Video triptych with sound toggle and placeholder heading | Staggered photo columns with a short line | orange / ink | Video asset / showcase photos |
| 4 | Manifesto | Manifesto | ink | Static copy, plus 2 inline showcase photos |
| 5 | Scrolling band | Scrolling band | orange | Static |
| 6 | Episodes (past events as posters) | Episodes | green | `getEventPhotoAlbums()` (existing) |
| 7 | MCP radio | MCP radio | teal | `getPublishedEpisodes()` (existing) |
| 8 | Seen on the floor (gallery) | Seen on the floor | paper | Showcase folder (existing source used by `AboutUs`) |
| 9 | Join: how it works (4 steps), wallet card, address explanation, newsletter | Same | orange | Static, plus existing `sendNewsLetterRequest` |
| 10 | Contact | Contact | ink (proposed) | Existing `sendContactRequest` |
| — | Home footer | Home footer | ink | `config/legal-info` (existing) |

Placing items 9 and 10 is a proposal derived from decision 3. It is listed as open item 2.

### 9.2 Component breakdown

Each component is new and lives under a home-scoped folder, for example `components/home/`. Names are illustrative; the plan fixes them.

| Component | Responsibility | Variant-specific |
|---|---|---|
| `HomeVariant` | Root. Takes `variant`, `nextEvent`, `episodes`, `albums` and `latestEpisode`. Sets `data-home-root`, the tokens and the section order. | Yes |
| `HomeHeader` | Fixed header. Its colour follows the section underneath it (section 13). | No |
| `HomeMark` | The giant logo, which shrinks into the header on scroll. In Doel it holds a masked video; in Mix it is solid. | Yes |
| `OpeningMix` | Orange opening with the pixel canvas. | Mix |
| `OpeningDoel` | Ink opening. The video is inside `HomeMark`. | Doel |
| `NextEvent` | Poster (rotated −2.2°, orange offset shadow), facts list and ticket CTA. Includes the empty state. | No |
| `Reel` | Three video columns from one clip at offsets 0 / 9.5 / 19 s, with a sound toggle. Mobile mounts only the centre video. | Mix |
| `PhotoColumns` | Four staggered photos and a short line. | Doel |
| `Manifesto` | Large display paragraph with two inline photo chips, a sub-paragraph and an "Our story →" link to `/about`. | No |
| `Band` | The scrolling band. | No |
| `Episodes` | Up to 6 poster cards, each linking to its album, plus "All events →" linking to `/events`. | No |
| `Radio` | Waveform and up to 3 episodes, with the playback behaviour of today's `RadioCard` (SoundCloud embed on click) and "All on SoundCloud ↗". | No |
| `Gallery` | Four staggered photos and "All galleries →" linking to `/events-foto`. | No |
| `Join` | The four how-it-works steps (with the "never public address" step 04), the Apple/Google Wallet card and newsletter signup. | No |
| `Contact` | The contact form with the same fields, validation and service call as today's `ContactUs`. | No |
| `HomeFooter` | Logo, social links, navigation, legal data, Privacy and Cookie links. | No |

The `NextEvent` facts follow today's `NextEventSection` logic exactly:

- date `DD.MM.YYYY` from `event.date`;
- time `startTime — endTime` when both are present;
- line-up from non-empty `event.lineup`;
- location `event.locationHint || event.location` (open item 13);
- the CTA is "Tickets & Info →" when `status === "active"` and the secondary style otherwise, linking to `routes.events.details` in both cases.

A price ("from €X") is shown only if the existing next-event payload already carries it. No backend field is added (open item 8).

## 10. Content parity map

| Today's home | New home | Status |
|---|---|---|
| Hero video, logo, wordmark, subtitle, "Next Events →" (`/events`), "Our Story" | Opening (per variant), tagline placeholder, "Next event ↓" anchor. The header "Tickets" CTA goes to `/events`. The Manifesto "Our story →" goes to `/about`. | Kept, redesigned |
| `NextEventSection`, hidden when there is no event | `NextEvent` right after the opening. The empty state replaces hiding (section 18). | Kept, improved |
| `HowItWorksSection`: 4 steps, wallet showcase with `apple_wallet.png`/`google_wallet.png`/`tessera-mockup.png`, step 04 address explanation | `Join` | Kept, redesigned |
| `AboutUs`: philosophy copy, ticker, showcase images | `Manifesto`, `Band`, `Gallery` | Kept, redesigned |
| `RadioSection`: episodes, SoundCloud link, "View All Episodes →" (`/radio`) | `Radio`, with the same links and embed behaviour | Kept, redesigned |
| `ContactUs` form | `Contact` | Kept, redesigned |
| Global `Footer`: socials, navigation, newsletter, legal name, address, P.IVA/CF, Privacy and Cookie (Iubenda) | `HomeFooter`, with the newsletter moved into `Join`. Every legal field shown today stays. | Kept, redesigned |
| Global `Navigation`: Events, Radio, Photos, About, Contact, Tickets CTA, Login, member Dashboard, admin link by role, mobile menu | `HomeHeader` with all the same destinations and role-dependent links, including a mobile menu | Kept, redesigned |
| `WaveDivider` | Replaced by the identity's section colour changes | Removed (decorative only) |
| Organization JSON-LD, metadata, canonical | Unchanged | Kept |
| New in the mockup: Episodes posters, band, Mix reel, Doel columns | Added | New |

No other function or content is dropped.

## 11. Variant selection mechanism

### 11.1 Data model

- Firestore document `settings/home_theme` → `{ value: "mix" | "doel" }`, in the existing collection, model and DTOs.
- Allowed values (lowercase strings): `"mix"` and `"doel"`.
- A missing document is valid and means **Mix**. No seed, migration or backfill is needed.
- No schema change, backend change, new endpoint or new function.

### 11.2 Read path (public home)

1. `app/page.jsx` (server) calls the existing public `get_setting?key=home_theme` through `services/admin/settings.getSetting`, or a thin public wrapper over the same endpoint. The call runs in parallel with `getNextEvent()`, the episodes and the albums.
2. It uses the same revalidation model as the next event (`next: { revalidate: 60 }`).
3. It is bounded by a timeout of **1500 ms or less**. The plan must show that the chosen timeout mechanism keeps the Next data cache working, with a test.
4. Normalisation is `resolveHomeTheme(raw)`. If `String(raw?.data?.value ?? "").trim().toLowerCase()` is in the allowlist, it returns that value. Anything else returns `"mix"`: timeout, network error, non-200, `null`, unknown string or a non-string value.
5. The server renders `<HomeVariant variant={resolved} …/>`. Only that variant's components and assets appear in the HTML and the client bundle. Variant-specific components load with dynamic imports or split code, so Mix does not ship Doel's code and the reverse.
6. The client never fetches the theme and never switches variant after hydration.

### 11.3 No-flash guarantee

The variant is fixed in the server HTML, so first paint is always the final variant. The fallback is also server-side (Mix). There is no client default followed by a correction.

### 11.4 Propagation

- After activation, the public home shows the new variant at the next revalidation of `/`, within the existing 60 s window plus any Hosting CDN caching.
- Requirement: in staging, the change is visible within **120 s** of activation. The plan measures this and corrects the admin confirmation text if it differs.
- A failed read during a revalidation renders Mix for at most one revalidation window, then heals itself. This is accepted.
- `/` keeps its current rendering mode. The theme read must not use `cookies()`, `headers()` or `searchParams` on `/`.

## 12. Admin selection and preview

### 12.1 Settings page control

A dedicated "Home page" card at the top of `app/admin/settings/page.jsx`, built from existing admin UI components and not restyled:

- a two-option selector, **Mix** and **Doel**, showing the active variant. A missing or invalid stored value shows as "Mix (default)";
- a **Preview** button for each variant, opening `/admin/home-preview?variant=<value>` in a new tab;
- an **Activate** button. It opens a confirmation dialog: "Activate <variant> on the public home? It will be visible within about 2 minutes." On confirm it calls the existing `setSetting("home_theme", value)`, with values limited to the allowlist. It shows a success or error toast;
- `home_theme` is excluded from the generic key/value list, so nobody can enter a free-text value there.

### 12.2 Preview route

- Route: `/admin/home-preview?variant=mix|doel`, inside the existing admin layout, which provides the existing client-side `isAdmin` gate and redirect.
- For this pathname, the admin layout renders the children full-bleed, without the sidebar chrome. The auth gate stays the same.
- The page is a server component. It loads the same public data as `/` (next event, episodes, albums, showcase) and renders `<HomeVariant variant={param}/>`. An unknown `variant` parameter returns Mix plus a warning in the banner.
- A fixed, non-dismissable preview banner sits above the header. It does not overlap the opening content (it adds offset) and reads: "PREVIEW — <variant> — <active | not active>". It has two actions:
  - **Activate this variant** (same confirm flow as 12.1);
  - **Close**.
- The preview shows only public data, so the client-side gate protects user experience, not secrets. The preview never writes anything except through the explicit Activate action. It is `noindex`, and robots already disallow `/admin`.
- The preview must behave exactly like the public variant: the same components, data, motion and reduced-motion handling. Only the banner differs.

## 13. Home header and footer

### 13.1 Global chrome suppression

- `TopBar` and `Footer` return `null` when the pathname is `/` or starts with `/admin/home-preview`, following the existing `TopBar` pathname pattern.
- The `.wave-pattern` overlay in `app/layout.js` must not show over the home or the preview. The plan picks the mechanism, for example a pathname-aware client wrapper or a scoped CSS rule.
- All other pages keep their current header, footer and overlay unchanged.

### 13.2 `HomeHeader`

- Fixed, 68 px tall. On desktop the left side carries the navigation links Events, Radio, Photos, About and Contact (the current routes). The right side carries the account entry and the **Tickets** button (`/events`).
- The account entry reproduces today's role logic from `Navigation`: Login when signed out, member Dashboard, and the admin link for admins.
- Below 860 px, a menu button opens a full-screen menu with **all** the destinations above. The mockup hides links on mobile without a replacement, and that is not acceptable (parity). The mockup has no menu design (open item 11).
- The colour follows the section under the header. On orange sections the Tickets button inverts to ink, as in the mockup. Detection uses IntersectionObserver or one rAF-throttled read per scroll, never a `getComputedStyle` sweep of every section on every scroll event.
- The header gets a solid background once the opening has scrolled past.

### 13.3 `HomeMark` (giant logo)

- The source is a vector SVG mask, not the mockup's base64 PNG (`logo.js` / `--logo`). `public/bimi-logo.svg` (223×100, aspect matching 1835/824) is a candidate (open item 5).
- It starts at `min(90vw, 62vh × 2.227)`, centred, and eases (cubic out) to 96 px wide in the header over the first 75% of the viewport height of scroll.
- In Doel the clip plays inside the letters, fading out as the logo shrinks. In Mix the logo is solid ink.
- It is the page's single `<h1>`, a link to the top with the accessible name "Music Connecting People".

### 13.4 `HomeFooter`

Ink background with a full-width logo and Instagram, SoundCloud, Contact, Privacy and Cookie links (the Iubenda URLs from `config/legal-info`). It shows the legal name, address and P.IVA/CF, the same fields as today. It must keep the bottom padding the mockup reserves (110 px) only if a fixed element needs it. Otherwise standard padding.

## 14. Motion and animation tooling

Decision 9 applies: existing tools only.

| Motion | Tool | Reduced motion |
|---|---|---|
| Logo shrink on scroll | framer-motion `useScroll` + `useTransform`, or CSS scroll-linked with a JS fallback | No interpolation. The giant logo sits in normal flow in the opening and scrolls away, and the small header logo is always shown. |
| Pixel disturbance (Mix) | `<canvas>`, about 420 ms ticks, active only while the opening is visible and `document.visibilityState === "visible"` | No ticking. One static frame, or none. |
| Video autoplay | IntersectionObserver: play while visible, pause off-screen | No autoplay. The poster is shown. The user can start the reel with an explicit control. |
| Sound toggle (Mix) | Native `<video>` | Unchanged. Mutes automatically when the reel is less than 30% visible. Never autoplays with sound. |
| Scrolling band | CSS keyframes (38 s linear) | No animation, static text |
| Radio waveform | CSS mask keyframes (6 s) | No animation |
| Poster hover tilt, image zoom, button offset | CSS transitions | No transforms. Only colour or outline feedback remains. |
| Section reveals (if used) | Existing `useReveal` or framer-motion | Content is visible immediately |

- framer-motion runs under `MotionConfig reducedMotion="user"`. CSS uses `@media (prefers-reduced-motion: reduce)`. JS checks `matchMedia` and reacts to changes while the page is open.
- The band sets `animation-play-state: paused` on `:hover` (intent item 5).
- **GSAP is not introduced.** If Build finds a concrete need, it returns to design review with a written justification.

## 15. Accessibility requirements

1. **Contrast (WCAG 2.x AA):** text at least 4.5:1, large text (≥24 px, or ≥18.66 px bold) and UI component boundaries at least 3:1. Only the pairings in 8.2 are used. Placeholder text also meets 4.5:1.
2. **Text over video or photo** (Mix reel heading, any caption): a scrim or solid text plate must guarantee the ratio on the worst frame. The mockup's `text-shadow` alone does not count. Verify on the brightest frame.
3. **Grain:** measure contrast with the grain overlay on.
4. **Headings:** one `<h1>` (section 13.3), section `<h2>`s, card `<h3>`s, in logical order.
5. **Focus:** a visible `:focus-visible` indicator on every interactive element, at least 3:1 against adjacent colours on every section background. No `outline: none` without a replacement.
6. **Forms:** newsletter and contact fields have visible labels, not placeholder-only. Errors are announced through `aria-live` and success messages are announced too.
7. **Media:**
   - decorative videos and the canvas are `aria-hidden`;
   - the main reel video has an accessible name;
   - the sound toggle is a `<button>` with `aria-pressed`;
   - radio play controls have per-episode names ("Play <episode title>") and announce their state.
8. **Motion:** section 14. With reduced motion, everything that moves on its own stops.
9. **Pause, stop, hide:** the band pauses on hover. Open item 6 covers keyboard and touch users and full WCAG 2.2.2 conformance.
10. **Touch targets:** at least 44×44 px (the mockup's `.btn` already has `min-height: 44px`).
11. **Images:** meaningful photos get alt text from event and episode data. Decorative inline chips get `alt=""`.
12. **Language:** the `lang` attribute matches the copy language (open item 1).

## 16. Performance budget

| Item | Budget |
|---|---|
| Opening/reel video | **6 MB or less** (6,291,456 bytes), H.264/AAC MP4, at most 720p, vertical as in the mockup. One file serves Doel and Mix. |
| Poster | **150 KB or less**, shown immediately. Same aspect as the video. In Doel it is preloaded as the LCP candidate. |
| Video loading | Doel: `preload="metadata"`, playback starts after first paint. Mix: the reel stays at `preload="none"` until it is within one viewport of being visible. Non-rendered mobile reel columns are **not mounted** (`display: none` is not enough). |
| Photos | Every image is resized and compressed at the source (no Next optimisation: `unoptimized: true`). Each image is at most 2× its largest rendered size and **250 KB or less**. Every `<img>` has explicit width/height or aspect-ratio. |
| Fonts | Subset WOFF2 for the weights used only. Preload at most 2 files. |
| Variant code | Only the active variant's components are shipped (11.2 item 5). |
| Layout stability | CLS **0.1 or less** in both variants. Client-loaded showcase photos keep reserved space. |
| Load time | LCP, total transfer before interaction (excluding video bytes streamed after LCP) and TBT are each **no worse than the measured baseline** of today's home, on mobile and desktop. |

**Baseline (pre-Build task, section 21 item 2):** before Build, measure today's production home with Lighthouse or an equivalent lab tool:

- mobile (throttled) and desktop profiles;
- 3 runs each, recording the median LCP, TBT, CLS and transferred bytes;
- the date and the commit.

No baseline number exists yet, and this spec does not invent one. The new home is measured the same way in staging before production.

## 17. Responsive behaviour

- Breakpoints follow the mockup: 860 px and 520 px.
- Verify at widths 360, 390, 768, 1024 and 1440. There must be no horizontal scroll: `document.documentElement.scrollWidth <= clientWidth`, checked **without** relying on `overflow-x: hidden` on `body` to hide overflow.
- Mobile layouts:
  - Next event and Join use one column;
  - posters and mixes use 2 columns, then 1 below 520 px;
  - the reel shows only the centre video;
  - Doel columns and the gallery drop their large offsets as in the mockup;
  - the opening foot stacks.
- Opening height uses `100svh` with a `min-height` of 560 px.

## 18. Empty and failure states

| Condition | Behaviour |
|---|---|
| No upcoming event (`getNextEvent` empty) | The `NextEvent` slot shows the **latest episode** and a **newsletter signup** in the same paper section (decision 5). The episode comes from the already fetched episodes, with `getLatestEpisode` as fallback. Signup uses the existing `sendNewsLetterRequest`. |
| `getNextEvent` error | Same as the empty state. The ticket CTA in the header still links to `/events`. |
| No episodes and no event | The section shows the newsletter invitation only. |
| `home_theme` read fails or is slow | Mix, rendered on the server (section 11). |
| Albums, episodes or showcase empty or failing | The section is hidden. No broken image frames. |
| Video fails to load | The poster stays. The sound toggle is hidden. |
| JavaScript disabled or failed | The server HTML shows the full content, links, poster and next event. Motion is absent. |
| No `IntersectionObserver` or `matchMedia` | Treat as reduced motion: posters, no autoplay. |

## 19. Security and privacy properties

- `home_theme` is public and not sensitive. No filtering is added (intent: "il filtro va valutato in Design"; evaluated: not needed for this key).
- Only admins write `home_theme`, through the existing `@admin_endpoint` `set_settings`. The frontend sends only allowlisted values, and the public read path treats anything else as Mix.
- The public `/` exposes no way to choose a variant.
- The preview route renders public data only.
- No new secrets and no `NEXT_PUBLIC_*` additions beyond existing values.
- Third-party behaviour stays the same: SoundCloud embeds load on click as today, and Iubenda consent, Meta Pixel and Apple Pay are untouched.
- Existing settings-endpoint exposure is reported, not changed (open item 9).

## 20. Rollout and rollback

1. **Local:** emulators plus the local frontend. Check both variants, preview, activation, empty states, reduced motion and the responsive widths.
2. **Staging:**
   - deploy through the normal pipeline and run the checks in section 22;
   - measure the performance budget against the baseline;
   - check that activation propagates within 120 s;
   - the owner tests both variants personally (owner-operated check).
3. **Production:** only with explicit owner approval. Deploy with `home_theme` absent, so the home shows Mix (decision 1). Run the standard public post-release checks and confirm ticket purchase works unchanged.
4. **Rollback:**
   - for a variant problem, switch to the other variant from the admin (no redeploy);
   - for a redesign problem, roll back through the existing release rollback (previous build);
   - setting data needs no rollback, because a missing or invalid value means Mix.
   - A no-redeploy fallback to the old home is not part of this design (open item 7).

## 21. Pre-Build blocking tasks

Build planning may start once the design is approved. Of the original four blockers, items 3 and 4 are now closed by the 2026-12-10 open-items decisions; items 1 and 2 remain open and still gate Build start.

1. **Font licence (decision 10).** Confirm that a valid **web-embedding** licence covers each family used:
   - Helvetica Neue 400/500/700 and Condensed Black 900 (Linotype/Monotype). The embedded files carry Apple system-font build strings "17.0d2e1", so a web licence cannot be assumed;
   - Charter, if used (the build string "14.0d2e1" is also a system-font build);
   - any substitute.
   Record the licence holder and scope. If the check fails, choose a licensed substitute before Build. This check is not resolved in this document.
2. **Performance baseline.** Measure as in section 16 and record the figures in the plan.
3. ~~**Final media.**~~ *Closed (open item 3).* Final clip is the real production hero video (`oneshot.mp4`), already cleared and live; compressed version (4.5 MB) already produced. Poster and photo set per open item 4.
4. ~~**Vector logo.**~~ *Closed (open item 5).* Owner confirmed: use `public/bimi-logo.svg` as it exists now.
5. **Copy.** Placeholders are listed below. Final strings may arrive during Build, but production needs owner-approved copy. (Language is now settled — full English, open item 1 — the strings themselves are not yet finalized.)

Placeholder strings in the mockup, none of them approved:

- "A safe, emotionally immersive way of partying."
- "Day and night, indoors and outside."
- "Next up: Episode XX"
- "Hear it happen"
- the manifesto sentence and sub-paragraph
- the band text "Music connecting people ✳ Since 2022 ✳ Events ✳ Radio ✳ Community"
- "Episodes", "MCP radio", "Seen on the floor", "Join the community"
- the wallet sentence
- button labels

## 22. Acceptance criteria

The design is built correctly when all of these are demonstrated in staging (owner-reported results are recorded as such):

1. With `home_theme` absent, `null`, `"MIX"`, `"foo"`, `42`, or the read timing out or failing, `/` renders Mix. A unit test covers `resolveHomeTheme` with every case.
2. With `home_theme = "doel"`, `/` renders Doel. The server HTML contains only one variant's sections and assets. Verify by inspecting the HTML for the other variant's markers and media.
3. Throttled reloads and a cold cache show no visible variant switch. Record the first frame and the frame after hydration and confirm they show the same variant.
4. An admin can open the preview of either variant from settings. The banner shows the active or inactive state. Activate requires confirmation, and the public home changes within 120 s.
5. Non-admins hitting `/admin/home-preview` are redirected as on other admin pages. The generic settings list does not show `home_theme`.
6. Both variants match the mockup's section order, as amended by decision 2, plus identity, colours and layout at 360, 390, 768, 1024 and 1440 px, with no horizontal scroll (section 17).
7. Every item in the section 10 parity map is present and works: the next-event CTA states, the four steps with wallet and address text, radio embed and links, contact submission, newsletter submission, legal data, every navigation destination including the role-dependent links, and the mobile menu.
8. The video is 6,291,456 bytes or less. The poster is visible on first paint. The old 51.5 MB file is not requested by `/`.
9. An automated audit (for example axe) plus a manual check show no AA contrast failures on either variant, including text over video and grain. Focus is visible everywhere.
10. With `prefers-reduced-motion: reduce`, nothing animates on its own: the band, waveform, canvas, logo interpolation, autoplay and hover transforms all stop. Hovering the band pauses it when motion is allowed.
11. The section 16 performance metrics in staging are no worse than the recorded baseline, and CLS is 0.1 or less.
12. The empty state shows the latest episode and newsletter signup when no event exists.
13. `/about`, `/contact`, `/radio`, `/events` and other pages render as before (visual comparison or snapshot). The global header, footer and overlay are unchanged there.
14. No diff touches `firebase.json`, triggers, decorators, `function_secrets.py`, backend services or DTOs, payment, auth or cookie-consent code, and no new cloud function exists.
15. Ticket purchase works unchanged, checked in staging with sandbox. The production post-release public checks pass.
16. `mcp-website/package.json` gains no GSAP dependency.

## 23. Explicitly out of scope (restated from the intent's "Fuori ambito")

Anyone building from this spec must not extend into:

- other public pages: events, radio, about, contact, photos, login, member area, scanner;
- an admin visual redesign. Only the home-theme control and the preview route are added;
- Variant B ("Nuits");
- fixing PayPal payment cancellation or errors;
- backend architecture changes, including adding filtering or auth to the settings endpoints;
- a site-wide header or footer, deferred by decision 4;
- deleting `oneshot.mp4` or the unused `MobileHeroVideoSmooth.jsx`. That is optional cleanup that needs its own small change;
- replacing site-wide fonts, unless the owner decides so under open item 10.

## 24. Open items for owner

These came up while reading the mockup and code. Neither the 11 accepted decisions nor the intent's constraints answer them. **All 13 resolved by the owner on 2026-12-10**, one by one; decisions are binding on the plan and Build like section 6.

1. **Copy language.** *Decided: full English* — including how-it-works and the address explanation, departing from today's mixed EN/IT and from the proposal that kept IT for those two.
2. **Placement of retained content (decision 3).** *Decided: spec proposal* — four steps, wallet card and address explanation inside the orange Join section with the newsletter; contact form in its own ink section before the footer; legal data in the new footer.
3. **Final video and audio rights.** *Decided: the real production hero video* (`mcp-website/public/videos/oneshot.mp4`, already live) is final. People and audio track are already cleared for public playback with sound — it is the current hero video. Use the compressed version already produced for this phase (ffmpeg, 4.5 MB, ≤6 MB budget met) rather than the mockup's own placeholder clip.
4. **Photo sources.** *Decided: spec proposal* — Doel columns, manifesto chips and gallery from the existing `foto/showcase` storage folder; episodes use the latest 6 albums from `getEventPhotoAlbums()`. No new admin curation this phase.
5. **Vector logo.** *Decided (2026-12-10, earlier in session): use what exists now* — `public/bimi-logo.svg` as-is. No new official SVG requested for this phase.
6. **Pause control (WCAG 2.2.2).** *Decided: spec proposal* — add a visible "Pause motion" toggle in the home header or footer, stopping band/canvas/waveform/looping video. Not in the mockup; Build adds it.
7. **No-redeploy fallback to the old home.** *Decided: spec proposal* — no `home_theme = "legacy"` fallback. Rollback uses the previous release, as today.
8. **Price on the ticket CTA.** *Decided: spec proposal* — show "from €X" only if the existing next-event payload already carries a price, with no backend change. Otherwise the CTA has no price.
9. **Settings endpoint exposure (security, outside WS9).** `get_settings` in `api/admin/setting_api.py` was `@public_endpoint`, returning **all** stored settings with no authentication when called without `key`; public `get_setting` returned any key's real value. *Status: analyzed and fixed separately from WS9*, on branch `fix/settings-endpoint-exposure` (commit `1f80978`) — `get_settings` is now `@admin_endpoint`; `get_setting` only serves an explicit allowlist (`payment_blocked`, `company_iban`, `company_intestatario`), returning `null` for any other key whether or not it exists. Implemented and tested; **not yet pushed or merged**, pending a separate owner go-ahead distinct from this WS9 approval. WS9 itself still makes no backend changes.
10. **Fonts beyond the home.** *Decided: defer* — no site-wide font/licence decision now. If the pre-Build licence check (section 21) fails, the owner decides then, even though that would go beyond WS9 phase 1.
11. **Mobile menu design.** *Decided: design during Build* — not added to the mockup first; Build designs it, owner reviews in staging.
12. **Episodes section links.** *Decided: spec proposal* — cards link to their own photo album; the section button links to `/events`.
13. **Public location on the next event.** *Decided: keep today's logic exactly* — `event.locationHint || event.location`, unchanged for parity, even though this can show the full address when no hint is set. (Note: this is an existing behavior, not introduced by WS9; it stays as today's accepted risk.)

## 25. Gate

This design awaits owner approval. Approval authorises writing the WS9 phase 1 implementation plan only. It does not authorise code changes, asset commits, staging or production deployment, setting changes in any cloud environment, or any change to the settings-endpoint exposure or site-wide fonts. Build starts only after the plan is approved and the pre-Build blocking tasks in section 21 are closed.
