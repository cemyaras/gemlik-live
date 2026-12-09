# Baseline measurements (P0.3)

Raw numbers and screenshots of the current tree, measured once with the repository's Playwright script. **This is NOT the deployed GitHub Pages site**: it is a local production build (`npm run build`) served by `vite preview` on 127.0.0.1; nothing external was fetched. No pass/fail thresholds are defined here (targets are OPEN, `docs/PROJECT_DECISIONS.md` §3).

> **All frame-time and memory numbers below are software rendering (SwiftShader), NOT representative of real GPU performance.** Do not read them as device performance.

## Setup

| | |
| --- | --- |
| Date (UTC) | 2026-12-09 (run ~12:10Z) |
| Git HEAD | `3de88214c4e1f0e1a0b3a647295c8eba53d7e2b9` plus uncommitted working-tree changes (the `baseline` scenario in `scripts/browser-check.mjs`; the opt-in renderer.info hook in `src/scene.ts` was added only for the later renderer.info run and is absent from the normal build used for the other numbers) |
| Browser | Google Chrome 158.0.8127.108 (as reported by Playwright), headless, macOS |
| GL renderer | `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (LLVM 10.0.0) (0x0000C0DE)), SwiftShader driver)` (both profiles) |
| Profiles | desktop 1440×900 DPR 1; mobile 390×844 DPR 2, `hasTouch`+`isMobile` (coarse pointer) |

Commands (one invocation per profile, each inside the 60 s global deadline; each builds then serves with `vite preview`):

```sh
npm run check:browser -- --scenario baseline --preview --profile desktop --out <dir>/desktop
npm run check:browser -- --scenario baseline --preview --profile mobile  --out <dir>/mobile
```

`desktop.json` / `mobile.json` are the unedited `report.json` files (numbers under `profiles.<name>.info`; console warnings included: four Chrome "GPU stall due to ReadPixels" driver messages per run, 0 errors, no external requests).

## Numbers (single run)

| Metric | Desktop | Mobile |
| --- | --- | --- |
| Startup (goto → `#status` hidden and summary filled, wall clock, ±polling) | 4287 ms | 3980 ms |
| Frame time, default view, rAF deltas over ~3 s: mean | 129.9 ms | 104.6 ms |
| median | 116.7 ms | 100.0 ms |
| p95 | 166.7 ms | 150.0 ms |
| fps (1000 / mean) | 7.7 | 9.6 |
| frames in window | 24 (3116 ms) | 29 (3033 ms) |
| JS heap used / total (`performance.memory`, approximate, Chrome-only) | 17.8 MB / 60.7 MB | 17.8 MB / 60.7 MB |
| Resources loaded | 9 entries | 8 entries (see note) |
| Transfer size, total (incl. headers) | 400,419 B | 337,835 B |
| Encoded body, total | 398,066 B | 335,782 B |
| Decoded body, total | 1,197,588 B | 1,135,304 B |

Main resources (identical in both profiles; transfer / decoded): JS chunk 148,852 / 568,508 B; `data/vectors.json` 130,399 / 493,413 B; `data/terrain.json` 3,525 / 9,682 B; CSS 2,923 / 7,966 B; HTML 2,609 / 6,761 B; fonts `dm-sans.ttf` 48,580 B and `instrument-serif.ttf` 62,584 B (uncompressed). Per-resource rows are in the JSON (`info.resources.rows`; only sizes, no data contents).

Notes:
- `vite preview` serves compressed text assets (encoded body ≪ decoded). GitHub Pages compression may differ; transfer sizes are not those of the deployed site.
- Mobile list has one fewer entry because `instrument-serif.ttf` had not been requested when the snapshot was taken (cause not investigated); sizes otherwise match. Cold cache, localhost (no network latency).
- Startup is wall clock from the script (including Playwright polling), under software GL, so it is dominated by SwiftShader and cold start.
- Frame time uses the real default view with the sea shader and traffic animating, day cycle off.

## Screenshots

`desktop-{day,dusk,night,zoomed}.png`, `mobile-{day,dusk,night,zoomed}.png`: full-page screenshots through the real controls (cycle off, `#reset`, 1.5 s settle for damping). Day = 14:00 after `#reset`; dusk = lowest-sun slot picked for the run date (today's sun, 17:15 shown in `#clock`; the script estimates it with the `src/scene.ts` formula and approximate Gemlik coordinates, so it is "low sun", not an exact twilight definition; in December 19:00 would already be night); night = 02:00; zoomed = `#reset`, `#plus` ×3, 14:00. Sun position depends on the date, so re-runs in other seasons differ. Compare visually, not pixel-level.

## renderer.info (added later, separate run)

Measured on 2026-12-09 (HEAD `3de88214c4e1f0e1a0b3a647295c8eba53d7e2b9` plus uncommitted changes) in a **local measurement build** made with `VITE_EXPOSE_RENDERER_INFO=1` (opt-in `window.__gemlikRenderInfo()` hook, see `docs/ARCHITECTURE.md` §5). It is NOT the deployed site and NOT the production bundle (normal builds contain no hook). Same Chrome, SwiftShader GL and profiles as above; the screenshots and the numbers above were not re-taken. Raw: `render-info-desktop.json`, `render-info-mobile.json` (full `report.json`; values under `profiles.<name>.info.renderInfo`; their page screenshot is not stored).

```sh
npm run check:browser -- --scenario baseline --only renderinfo --expose-info --preview --profile desktop|mobile --out <dir>
```

Values are those of the last `render()` call (`autoReset`) after the view settled, via real controls (`#reset`, hour, `#plus` ×3). Counts are not GPU timings, so they do not depend on software GL, but they do depend on viewport/camera (frustum) and the run date's sun.

| View | Desktop calls / triangles | Mobile calls / triangles |
| --- | --- | --- |
| Default view, 14:00 | 125 / 116,847 | 120 / 126,898 |
| Night, 02:00 | 124 / 116,845 | 119 / 126,896 |
| Zoomed (`#plus` ×3), 14:00 | 90 / 121,384 | 81 / 115,660 |

Points and lines are 0 in all views. Geometries 92–93, textures 6, programs 13 (default) and 16 (after night/zoomed, i.e. compiled lazily) on both profiles. Single run; a frame that also refreshes the shadow map would count the shadow pass too.

## Not measured

- Real device GPU performance (only SwiftShader software GL was available).
- iOS Safari, Android browsers, other desktop browsers (only Chrome; mobile profile is Chromium emulation).
- Throttled network / real latency, GitHub Pages compression and caching, warm-cache startup.
- Memory beyond the approximate JS heap (no GPU memory, no process memory).

## Caveats

Single run, one machine, one browser, software GL, cold localhost cache; no repeated runs, so variance is unknown. Numbers are raw observations, not targets.
