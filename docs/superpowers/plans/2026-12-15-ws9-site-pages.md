# WS9 Phase 2 — Public Site Pages Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring every public page of the site onto the WS9 visual identity already shipped on the home, with one site-wide header and footer, without changing any behaviour.

**Architecture:** The home's shared primitives (tokens, type, buttons, colour sections, header, footer, underline fields, focus rules) move into one shared stylesheet scoped by a `data-ws9` attribute; the home keeps only its own sections. A `SiteHeader`/`SiteFooter` pair (the home header without the giant-logo opening, the home footer) replaces `TopBar`/`Footer` in `app/layout.js`. Each page is then restyled on that system, keeping its data loading, handlers and copy.

**Tech Stack:** Next.js 15 App Router, React 18, plain CSS (WS9 tokens). No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-10-ws9-home-design.md` (identity, tokens, accessibility rules — binding) plus the owner decisions below. Branch `feat/ws9-site-pages` stacks on `feat/ws9-home-build`.

## Owner decisions (15/12/2026)

1. Every public page gets the new look: events, event page and guide, photos, radio, about, contact, login, member area, error pages.
2. Ticket purchase and PayPal: **style only.** Purchase, participant, waitlist, private-access and PayPal logic stays byte-for-byte equivalent; only markup classes and CSS change.
3. The new header and footer apply site-wide.
4. Font stays Helvetica Neue (`--hn`); logo `logo_white.png` mask; English copy on the home is final. Copy on other pages stays as it is today.

## Global Constraints

- Parity: every function, link, form, modal and state reachable on a page today stays reachable. No API, DTO, Firestore or route change.
- Payment-flow files (`components/pages/events/PayPalSection.jsx`, `event-types/EventPurchaseContent.jsx`, `SelectParticipants.jsx`, `QuantitySelector.jsx`, `ParticipantsInfoPanel.jsx`, `modals/*`, `components/pages/modals/*`) may change only `className`, wrapper markup and CSS. No change to state, effects, handlers, props, validation or request code.
- Auth files (`app/login/**`, `app/dashboard/**`, `components/auth/**`): same rule — presentation only.
- Same identity as the home: palette `--ink #11100e`, `--paper #f2ecdf`, `--orange`, `--green`, `--teal`; one colour per section; display type `.d`; `.btn` / `.btn.fill`; posters with offset shadow; photos not darkened; grain only on orange sections.
- Accessibility as on the home: focus ring ≥3:1 per surface; underline fields focus by thickening the underline; touch targets ≥44px; visible labels on inputs; text contrast ≥4.5:1; `prefers-reduced-motion` and the Pause-motion toggle respected.
- No text overlaps at 360, 390, 768, 860, 1024, 1440, 1920 px widths (checked with the overlap script used on the home).
- No new dependencies; Tailwind classes may remain in untouched internals, but restyled surfaces use the WS9 CSS.
- Admin (`/admin*`, `/admin-next*`) is out of scope and must look unchanged.

## Review Focus

1. Purchase flow on the event page: quantity, participants, member/non-member, waitlist, private access, PayPal render and error states all still work (existing `tests/paypal-section.test.cjs`, `tests/select-participants.test.cjs` must pass).
2. Login with email link and the verify page: every state (sent, error, expired, verified) still renders and is readable.
3. Member area with no purchases / no wallet / no events: empty states readable, no broken layout.
4. Event pages with missing fields (no image, no price, no location hint, past event, sold out).
5. Long titles and long Italian copy wrapping on 360 px without overlapping the header.

---

### Task 1: Shared WS9 base, site header and footer

**Files:**
- Create: `mcp-website/components/site/ws9-base.css`, `components/site/SiteHeader.jsx`, `components/site/SiteFooter.jsx`, `components/site/SiteShell.jsx`
- Modify: `mcp-website/app/layout.js`, `components/home/home-tokens.css`, `components/home/HomeVariant.jsx`, `components/TopBar.jsx` / `components/Footer.jsx` (retired from the layout, files kept until Task 8)

**Interfaces:**
- Produces: `[data-ws9]` scope with the shared classes (`.d`, `.btn`, `.btn.fill`, `.c-paper|ink|orange|green|teal`, `.grain`, `.head`, `.uform`, `.field`, `.poster`, focus rules, breakpoints 860/520); `SiteHeader` (small mark always, same nav, account logic, menu dialog, login modal, colour-under-header detection); `SiteFooter` (= `HomeFooter`); `SiteShell({children})` renders header + `<main data-ws9>` + footer for every route except `/`, `/admin*`, `/admin-next*`, `/events/[slug]/guide`.
- [ ] Move shared rules from `home-tokens.css` into `ws9-base.css` with the `[data-ws9]` scope; the home root also carries `data-ws9`.
- [ ] Screenshot the home (Mix and Doel, 1440 and 390, full page) before and after: pixel output must be unchanged.
- [ ] Build `SiteHeader` from `HomeHeader` (share code, no copy-paste of the scroll/colour logic), `SiteFooter` from `HomeFooter`, wire `SiteShell` in `app/layout.js`.
- [ ] Verify: eslint 0 errors; `npm run test:config` passes; overlap script clean on `/events` and `/about` with the new chrome.
- [ ] Commit.

**Owner checkpoint after Task 2:** the coordinator shows the owner `/events` with the new header/footer on localhost before Tasks 3–8 start.

### Task 2: Events list (`/events`, `EventsClient.jsx`, `EventCard.jsx`)
- [ ] Hero head (`h2.d` "Events") on paper; upcoming events as posters (image, title, date, CTA), past events as the home's Episodes cards; filters/tabs kept.
- [ ] States: loading, empty, error, sold out, member-only.
- [ ] Verify (as Task 1) at all widths; commit.

### Task 3: Event page and guide (`/events/[slug]`, `content.jsx`, purchase components, `/events/[slug]/guide`)
- [ ] Layout like the home's Next event: poster left, facts table right, purchase block below on paper; modals restyled (ink surface, `.btn`), PayPal container untouched.
- [ ] Guide page: readable single-column document in the WS9 type, printable.
- [ ] Verify: `tests/paypal-section.test.cjs` and `tests/select-participants.test.cjs` pass; diff of payment-flow files shows only class/markup/CSS changes (reviewer checks); local flow up to PayPal button render on an emulator event; commit.

### Task 4: Photos (`/events-foto`, `/events-foto/[slug]`, `EventPhotosClient.jsx`, `MasonGallery.jsx`, `ImageModal.jsx`)
- [ ] Album index as Episodes cards on green; album page: title head, masonry strip like the home gallery, lightbox on ink with keyboard navigation kept.
- [ ] Verify and commit.

### Task 5: Radio (`/radio`, `RadioClient.jsx`, `/radio/[slug]`, `EpisodeClient.jsx`, `RadioCard.jsx`)
- [ ] Teal sections, `.wave`, mixes grid like the home Radio; episode page with artwork poster, embed player, tracklist/description.
- [ ] Verify and commit.

### Task 6: About and contact (`AboutUs.jsx`, `ContactUs.jsx`)
- [ ] About: manifesto-style ink section + paper text sections; contact: reuse the home Contact form styling (underline fields, visible labels, aria-live result).
- [ ] Verify and commit.

### Task 7: Login, verify, member area (`app/login/**`, `app/dashboard/**`)
- [ ] Presentation only: paper/ink panels, underline fields, `.btn.fill`; member area cards (membership, wallet buttons, purchases, attended events) on the WS9 grid; every state rendered.
- [ ] Verify with the emulator user flow already used by `test:config` fixtures where available; commit.

### Task 8: Error pages and cleanup
- [ ] `/error`, `/error/not-admin`, `/error/page-dimension`, `not-found` in WS9 style.
- [ ] Remove `TopBar`, `Footer`, `WavePatternOverlay` and dead styles only if no remaining import (grep proves it); body background follows the page.
- [ ] Full checks: eslint, `npm run test:config`, `npm run build`, overlap script on every public route at all widths; commit.

### Final
- Whole-branch review (Sonnet high), one fix wave, scoped re-review; then owner test on localhost and the integration choice.
