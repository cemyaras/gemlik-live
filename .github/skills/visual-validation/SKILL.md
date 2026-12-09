---
name: visual-validation
description: Use after changing rendering, UI, camera, layers, time of day/sun/shadows or mobile controls in Gemlik Live, before calling such work done, to check it in a real browser (desktop and coarse-pointer viewport, screenshots, console, requests). Not for pipeline/data-only work (use gis-pipeline) and not for implementing rendering code (use threejs-rendering).
---

# Visual validation in Gemlik Live

Read `AGENTS.md` (Commands, "Before calling a change done") first. No test runner or e2e suite exists. Playwright is a dev dependency used only by `scripts/browser-check.mjs`; do not add other dependencies.

## Policy (mandatory)

- **Routine browser checks take at most 60 seconds in total**, including server start and build.
- **One browser at a time.** Never start a second while one is running.
- **On timeout:** close the browser and related processes (dev/preview server, Chrome) and report the check as **not verified**.
- **`--scenario baseline`** (P0.3 measurements + screenshots, light): run with `--preview --profile desktop` and then `--profile mobile` as separate invocations; results under SwiftShader are not GPU performance. `--expose-info` (with `--preview`/dev) sets `VITE_EXPOSE_RENDERER_INFO=1`; `--only renderinfo` records just `renderer.info` (default view, night, zoomed) without screenshots/frame/transfer capture.
- **SwiftShader (software GL, the script default):** no heavy visual tests (`p1-1-shadows` pixel scenario, many frames, long waits). Smoke only; report the rest as unverified.
- **No pixel-comparison algorithms.** Use screenshots + visual inspection, or an existing tool.
- **Comprehensive tests only when the task explicitly requires them** (`--comprehensive`).

## 1. Run

- `npm run check:browser -- --scenario smoke` (desktop + mobile profiles, installed Chrome, 60 s global deadline; exit 3 = timeout). Or a Playwright MCP/browser tool if available. Else report **not verified** (section 8). `npm run build` alone proves only type-check and bundling.
- Manual: `npm run dev` (URL incl. `/gemlik-live/`) or `npm run build` + `npm run preview` (use preview for the request check). Stop the server when done.
- Ready: `#status` gets `hidden = true` once the city loads (on failure its text says "could not load"); also wait for non-empty `#summary`/`#coverage` (`#coverage` hidden at ≤720 px), fonts, and 2+ animation frames.
- No query parameters or `window` debug hooks in normal builds; drive the UI via DOM, pointer and keyboard only. Sole exception: the opt-in `VITE_EXPOSE_RENDERER_INFO=1` build (`--expose-info`) exposes a read-only `window.__gemlikRenderInfo()`; never ship or measure "production" with it.

## 2. Viewports

- Desktop 1440×900 DPR 1; mobile 390×844 with `hasTouch` + `isMobile` (`(pointer: coarse)` matches); optionally 1280×720 (short desktop).
- Set viewport/touch **before navigating**: home zoom and shadow-map size are evaluated once at startup.
- At ≤720 px the sidebar is behind `#mobileControls` (`.sidebar.open`); a `pointerdown` on `#city` closes it. Chromium emulation does not verify iOS Safari: report iOS as unverified.

## 3. Interactions

| Feature | Check |
| --- | --- |
| Orbit/pan/zoom | Drag, right-drag, wheel/pinch on `#city`; arrow keys when focused. Roof details only at zoom >1.25 (desktop needs two `#plus`). Wait for damping before screenshots. |
| Buttons | `#plus`, `#minus`, `#north`, `#reset` |
| Layers | `#layers button[role=switch]` (`aria-checked`): Buildings, Street network, Green spaces, Sea & boats, Road traffic |
| Time | `#hour` (0–23.75), set `value` then dispatch `input`; `#clock`; `#cycle` (`aria-pressed`) |
| Inspection | Click a building: `#inspection` shows title, `source · id`, height provenance; close via `aria-label="Close feature"` |
| Data dialog | `#credits`, `#sources`, `#footSources` open `#dataDialog`; close via `.close`, backdrop or `Escape` |

## 4. Day and night

Check 14:00 (default), 02:00 and a dawn/dusk hour: sun, sky, sea and wall emission change; the `bed` shadow plane hides at night. Shadows refresh only on layer toggles or sun-angle change; verify they follow slider moves and that moving cars cast none (S1 in `PROJECT_STATUS.md`). Only walls glow at night.

## 5. Fixed settings for comparisons

Same machine, browser, flags, viewport, DPR 1, explicit hour, `#reset` + fixed zoom steps, cycle stopped, dialog/inspection closed. Sun depends on today's date; the sea shader always animates, so hide "Sea & boats" and "Road traffic" for static comparisons. Keep screenshots out of the repo (OS temp or `.harness/artifacts`). State that the comparison was visual, not pixel-level.

## 6. Console, requests, performance

Record console errors/warnings and failed requests. Request check on `preview`: everything must be same-origin under `/gemlik-live/`; flag any external request (AGENTS rule 11). `renderer.info` is reachable only in an `--expose-info` build (local measurement build, not the production bundle); otherwise report it as not measured. Performance targets are OPEN (`docs/PROJECT_DECISIONS.md` §3): report raw numbers with browser, viewport, DPR and renderer, without judging.

## 7. Regression checklist

- [ ] Visual identity unchanged (orthographic miniature, palette, `#locator`; no approved baseline, O2 OPEN).
- [ ] Orbit/pan/zoom, buttons, layers, time slider, inspection, data dialog work on desktop and mobile.
- [ ] Provenance visible (inspection card; dialog sections "Mapped geography", "Measured surface", "Estimated & simulated"; new elements labelled, rule 8).
- [ ] Attribution visible: © OpenStreetMap, Overture, Copernicus in the dialog; footer `#footSources` (rule 9).
- [ ] New text localisable (English only today, rule 16).
- [ ] No console errors, no external requests.

## 8. If validation cannot be done

> **Not verified:** <what: desktop, mobile, night, picking…>. **Reason:** <no browser tool / timeout / WebGL unavailable / SwiftShader limits…>. **Verified instead:** <e.g. `npm run build` passed; code reading of X>. **Risk:** <what could be broken>. **Needs manual check:** <list>.

Never report a check you did not observe. Record evidence in the relevant `TASKS.md` row (rule 18); update `PROJECT_STATUS.md` only if you found or fixed an issue (rule 4).
