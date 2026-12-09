---
name: visual-validation
description: Use after changing rendering, UI, camera, layers, time of day/sun/shadows or mobile controls in Gemlik Live, before calling such work done, to check it in a real browser (desktop and coarse-pointer viewport, screenshots, console, requests). Not for pipeline/data-only work (use gis-pipeline) and not for implementing rendering code (use threejs-rendering).
---

# Visual validation in Gemlik Live

Read `AGENTS.md` (Commands, "Before calling a change done", rules 1, 3, 8, 9, 11, 14) first. There is no test runner, linter or e2e suite. Playwright is **not** a dependency: never install it or edit `package.json`/lockfile for this.

## 1. Get a browser

1. Use a Playwright MCP / browser tool if your environment provides one.
2. Else, a throwaway script run via `npx` **only if the user approves**; approval must cover browser binary downloads (large). Keep the script and any install in an OS temp dir, never the repo root (it would edit `package.json`/lockfile). `channel: "chrome"` can use installed Chrome instead of downloading. Headless Chromium may need software-GL flags for WebGL.
3. Else report the visual check as **unverified** (section 9). `npm run build` alone proves only type-check and bundling.

## 2. Serve and wait

- `npm run dev` (URL printed by Vite, includes `/gemlik-live/`), or `npm run build` then `npm run preview` (same base path, `vite.config.ts`); use preview for the request check (section 7). Stop the server when done.
- Readiness signal (real, `src/main.ts:192-209`): `#status` ("Preparing city model…") gets `hidden = true` once `createCity` resolves. On failure its text becomes "The 3D model could not load. Check WebGL support and reload." Then wait 2+ animation frames (render loop is `tick` in `src/scene.ts`).
- Coverage text is filled separately by `overview()` (`main.ts:130-191`): also wait for non-empty text in `#coverage` and `#summary` (not visibility: `#coverage` is hidden at ≤720 px), and for `document.fonts.check('16px "DM Sans"')` and `'16px "Instrument Serif"'` (local fonts, `src/style.css:1-10`), or a short settle wait.
- No query parameters and no `window` debug hooks; `renderer`/`city` are not exposed. Drive the UI only through DOM, pointer and keyboard events.

## 3. Viewports

- Desktop: e.g. 1440×900, DPR 1.
- Mobile: phone viewport (e.g. 390×844) with `hasTouch: true`, `isMobile: true` (so `(pointer: coarse)` matches). Also one short-desktop pass, e.g. 1280×720 (`@media (max-height:760px) and (min-width:721px)`, `src/style.css:552`).
- Chromium mobile emulation does not verify iOS Safari (`PROJECT_STATUS.md` F3): report iOS as unverified.
- What differs in code (`style.css:572-685`, `scene.ts`): at ≤720 px the sidebar is hidden and `#mobileControls` ("Controls") toggles `.sidebar.open` (`aria-expanded`); any `pointerdown` on `#city` (mouse too) closes it (`main.ts:108`). `.guide`, `.stage-title`, `.metric` (`#coverage`), `.atlas`, `.place` are hidden. `.touch-hint` ("Pinch to zoom") replaces `.pointer-hint` on coarse pointer or ≤720 px. Home zoom is 1.55 when canvas width <640 and portrait. Zoom limits, DPR cap and shadow-map sizes: `docs/ARCHITECTURE.md` §5.
- Viewport-dependent state is evaluated once: home zoom only in `home()` (`scene.ts:122-131`, not on resize); shadow-map size via `matchMedia("(pointer: coarse)")` at startup (`scene.ts:86`). Set viewport and touch emulation **before navigating** (or press `#reset` for zoom); confirm with `matchMedia('(pointer: coarse)').matches`.

## 4. Interactions (selectors from `index.html` / `main.ts`)

| Feature | Check |
| --- | --- |
| Orbit / pan / zoom | Drag, right-drag, wheel/pinch on `#city`. Zoom, polar and pan are clamped (`scene.ts:43-53,275-288`). Arrow keys pan once the canvas is focused (`tabIndex 0`). Roof details show only when `camera.zoom > 1.25` (`scene.ts:289`): desktop home zoom is 1, so one `#plus` (1.25) keeps them hidden and two presses (1.5625) show them; mobile home (1.55) already shows them. Check both sides. Damping is on: wait several frames before screenshots. |
| Buttons | `#plus`, `#minus` (zoom ×1.25 / ×0.8), `#north`, `#reset` (aria-labels "Zoom in", "Zoom out", "Orient north", "Reset view"). |
| Layers | `#layers button[role=switch]`, `aria-checked`: Buildings, Street network, Green spaces, Sea & boats, Road traffic (`main.ts:24-47`). Toggle off and on; the scene must match. |
| Time | `#hour` range (min 0, max 23.75, step .25, default 14), `#clock` output. Set `value`, then dispatch an `input` event (`oninput`, `main.ts:66`). `#cycle` toggles the day cycle (`aria-pressed`; +0.05 h per 150 ms); moving the slider stops it. |
| Inspection | Click a building (primary button, no drag >5 px, Buildings layer visible; `scene.ts:238-268`). `#inspection` loses `hidden` and shows title (name or "Building"), `source · id`, height with provenance, "Procedural roof and facade". Close with `aria-label="Close feature"`. Clicking elsewhere on the canvas hides it. |
| Data dialog | `#credits`, `#sources` (header tab), `#footSources` open `#dataDialog`; close via `.close` (aria-label "Close data sources"), backdrop click or `Escape`. `#explore` closes it and resets the view. |

## 5. Day and night

- Check at least 14:00 (default), 02:00 and a dawn/dusk hour. `setHour` (`scene.ts:185-223`) changes sun position/colour/intensity, ambient light, sky colour, sea shader `daylight`, and wall `emissiveIntensity` (rises at night); the `bed` shadow plane is hidden when the sun is down.
- Shadows refresh only when `renderer.shadowMap.needsUpdate` is set (`autoUpdate = false`, `scene.ts:35`): on layer toggles or when the sun angle changes >0.035 rad (`scene.ts:216-222,301`). Verify shadows follow slider moves and toggles, and that nothing moving casts one. Issue S1 in `PROJECT_STATUS.md`: browser check with cars moving and the cycle paused is still pending.
- Only building walls have night emission in code; do not expect street lamps.

## 6. Before/after screenshots

- Take the baseline from unchanged code (separate worktree or the deployed site) with identical settings. Store images in the session workspace or OS temp dir; never commit them and never put them in `public/` or the repo.
- Fix: viewport, DPR 1, hour (set explicitly), camera (`#reset`, then fixed `#plus`/wheel steps), layer state, dialog closed, `#inspection` hidden, day cycle stopped.
- Traps: sun position depends on today's date (`scene.ts:170-178`): compare on the same day or fix the page clock if your tool can. Cars (`cars.update(dt)`) and boats (`elapsed`) move in real time; the sea shader animates with `uTime` and cannot be paused: hide "Road traffic" and "Sea & boats" for static comparisons and expect small water differences. Software/headless WebGL (and MSAA) differs from GPU output: compare only same machine, browser and flags. Wait for damping to settle.
- Use a pixel-diff tool only if one is available; otherwise do a side-by-side visual inspection and say it was visual, not pixel-level.

## 7. Console, requests, performance

- Record console errors/warnings (the app logs load failures, `main.ts:191,209`) and failed requests. Do the external-request check on `npm run preview`, not dev (dev serves `/@vite`, HMR websocket, etc.). All requests must be same-origin under `/gemlik-live/` (data via `import.meta.env.BASE_URL`: `data/vectors.json`, `data/terrain.json`, `src/dataset.ts:4`). Flag any external request (AGENTS rule 11); dialog links are opened only by user click.
- `renderer.info` is **not reachable** without a code change, so draw calls/triangles cannot be measured; do not add a hook just for this. For frame time, count `requestAnimationFrame` callbacks in the page or take a browser performance trace.
- Performance targets and the browser/device matrix are **OPEN** (`docs/PROJECT_DECISIONS.md` §3, O3). Report raw numbers with browser, viewport, DPR and renderer (GPU or software); do not judge them against a target.

## 8. Regression checklist

- [ ] Visual identity unchanged (`docs/PROJECT_DECISIONS.md` O2 is OPEN: no approved reference baseline yet, so judge against pre-change screenshots; orthographic miniature, palette, locator mini-map `#locator`).
- [ ] Orbit/pan/zoom, buttons, layers, time slider, inspection, data dialog work on desktop and mobile.
- [ ] Provenance visible: inspection card source/height provenance; dialog sections "Mapped geography", "Measured surface", "Estimated & simulated"; any new element labelled mapped/estimated/simulated (rule 8).
- [ ] Attribution visible: © OpenStreetMap, Overture attribution, Copernicus credit (appended from `terrain.json`) in the dialog; footer `#footSources` "OSM · Overture · Copernicus DEM" (rule 9).
- [ ] New text localisable; the UI is English only today (rule 16).
- [ ] No console errors, no external requests.

## 9. If validation cannot be done

State exactly:

> **Not verified:** <what: desktop, mobile, night, picking…>. **Reason:** <no browser tool / npx download not approved / WebGL unavailable…>. **Verified instead:** <e.g. `npm run build` passed; code reading of X>. **Risk:** <what could be broken>. **Needs manual check:** <list>.

Never report a check you did not observe. Record verification evidence in the relevant `TASKS.md` row (rule 18), e.g. P1.1 (S1 browser check pending). Update `PROJECT_STATUS.md` only if you found or fixed an issue (rule 4).
