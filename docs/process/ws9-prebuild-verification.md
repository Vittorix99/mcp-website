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
