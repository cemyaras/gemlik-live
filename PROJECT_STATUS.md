# PROJECT_STATUS.md — Gemlik Live

Technical review of the Codex-built prototype, 2026-12-08. Method: full read of all source and pipeline files (about 3,250 lines), schema and statistical inspection of the generated data, geometry QA with Shapely, TypeScript type check. The raw 490 KB vector file was sampled, not read.

**Limits of this review:** the app was started with `vite dev` (HTTP 200) but **no rendering was observed**: browser tooling was declined during the session, so there are no screenshots, frame-rate, memory, startup-time or mobile measurements. Everything about runtime behaviour below comes from reading code and is marked *(code)*; data statements are *(computed)*.

## 1. Summary

A working, tidy 1 km² prototype (Vite + TS + Three.js, about 1,900 lines of TS, 640 lines of Python). The data pipeline is careful about provenance and validation. The scene is entirely generated from two small JSON files. The weakest points are: **no real building heights** (100 % estimated), a coarse DSM terrain, rough road widths, a few simulation bugs, and zero test, version-control or performance infrastructure. The architecture is fine for one study area but will not scale to the whole town without tiling and worker-based meshing.

| Check | Result |
| --- | --- |
| `tsc --noEmit` | passes, no errors |
| `prepare.py --verify-only` | not run (it only reads files; safe to run later) |
| Dev server | starts, serves the page (HTTP 200) |
| Rendering, FPS, mobile | **not observed** |
| Tests / lint / CI / git | none |
| Production build | `dist/` is current: JS 568 KB (gzip size not measured), CSS 8 KB |

## 2. Implemented features (all verified by code reading)

- Orthographic miniature with orbit / pan / zoom (OrbitControls, damping, pan clamped to the study area, keyboard panning), home / zoom buttons and "north" reset, mobile control drawer, locator mini-map canvas.
- Terrain mesh from the 25 m DEM, clipped to the skewed study outline, with a cut-section base (strata walls, teal under the sea).
- Sea polygon from the OSM coastline with a custom shader (noise swell, glints, shallow/deep tint from a blurred shoreline mask, day/night tint).
- 1,808 extruded buildings with gable or flat roofs, facade texture, 8 wall and 7 roof colours, night window glow, rooftop props when zoomed in; click-to-inspect card (source, id, height and its provenance, "Procedural roof and facade").
- Road ribbons draped on terrain (class colours, shoulders, dashed centre lines), parks / grass / pedestrian zone / pier draped, procedural trees in green areas.
- Up to 100 instanced cars, up to 12 boats, animated water.
- Real solar model for today's date: sun azimuth/elevation, warm/cool colour grading, sky and ambient colour, hand-tuned night. Time slider (15-min steps, Türkiye time) and a play-day-cycle button (24 h in about 72 s).
- Layer toggles (buildings, streets, green spaces, sea and boats, traffic), data-sources dialog with attribution and the count of estimated heights.

## 3. Data status (see DATA_SOURCES.md for detail)

| Element | Real | Estimated | Procedural / simulated |
| --- | --- | --- | --- |
| Footprints (1,808) | 100 % mapped (OSM 1,781, Overture ML 27) | – | – |
| Heights | 0 | **100 %** (6.2–15.5 m, 4 equal bins) | – |
| Roofs / facades | – | – | 100 % |
| Street centrelines (219 segments, 22.25 km) | 100 % | – | – |
| Street widths | 0 | **100 %** (class defaults) | – |
| Coastline, parks, pier, inland water | mapped | – | – |
| Terrain | measured DSM (30 m, resampled to 25 m) | – | – |
| Trees | 0 | – | 100 % |
| Cars, boats, water motion | – | – | 100 % simulated |

## 4. Known issues

Severity: **H** = visible/accuracy defect with clear fix, **M** = quality or risk, **L** = minor. IDs are stable; reference them in ROADMAP.

### Geographic accuracy

- **G1 (H) Building heights are fake.** Every height is a hash of the ID (6.2, 9.3, 12.4 or 15.5 m). OSM has no `height`/`building:levels`/`roof:shape` on any building here, and no Overture record used carried height. The skyline and shadows therefore do not reflect Gemlik.
- **G2 (H) Residential streets are too wide.** `residential` is not in `WIDTHS`, so it gets 5.2 m (134 segments, 15.3 km, 70 % of the network), plus 0.62 m shoulders per side rendered by `streets()`. Median clearance from centreline to nearest building on residential roads is only 2.8 m, so about 4,700 m² of residential ribbon overlaps building footprints (5,379 m² in 562 road-building overlaps over all classes; *computed* with flat-capped buffers). Visible as asphalt cutting into buildings. Secondary (9 m) and tertiary (7 m) overlap less (about 450 m² and 400 m²).
- **G3 (M) Terrain is a 30 m DSM resampled to 25 m.** It includes roofs and canopy, is flat zero over the sea (786 of 1,849 samples), and is interpolated across the shore, so coastal ground slopes artificially. Building bases use the centroid height (flat roof/eave per building); the wall skirt hides floating corners but buildings on slopes are not terraced.
- **G4 (M) Bridges, culverts and canal/ditch ignored.** 10 bridge ways and 1 culvert are draped on the terrain; the canal/ditch is not drawn.
- **G5 (M) Grid north ≠ true north.** About 1.4° offset between scene `-Z` and true north. `orientNorth()` and the sun azimuth do not correct it, so shadows are rotated about 1.4° relative to the map and the "N" button points to grid north.
- **G6 (M) Tiny and clipped footprints** render as full buildings with roofs: 27 OSM footprints < 10 m², 10 < 4 m² (sheds, edge-clipping slivers such as `r18998059`).
- **G7 (L) Sea level is a constant 0.32 m** above the DEM datum; sea polygon has only 38 vertices (accuracy of the OSM coastline).
- **G8 (L) Floor-height inconsistency.** Pipeline fallback uses 3.1 m/floor, mapped-floor conversion 3.0 m/floor, facade uses `round(h / 3.1)`.
- **G9 (L) Landmarks not modelled.** Mosques (5 tagged), school(s), the Kapalı Çarşı market, the mall and the pier are plain boxes; no minarets, domes or distinct materials, although OSM and the names exist.

### Simulation and rendering bugs *(code)*

- **S1 (H) Stale shadows for moving objects.** `renderer.shadowMap.autoUpdate = false`, updated only when the solar angle changes by > 0.035 rad or a layer toggles, yet cars set `castShadow = true`. With the day cycle paused, car shadows freeze where they were last rendered, while cars drive on.
- **S2 (M) Boats move in reverse.** Each boat oscillates `sin(phase) * range` along a fixed heading without turning, so half of the time it travels stern-first. Peak speed is only about 0.1–0.4 m/s, so boats mostly bob in place. 12 boats × 3 meshes is also 36 non-instanced draw calls.
- **S3 (M) Cars teleport and ignore the network.** Position wraps with `% total` at each way's end (jump from end to start); cars on different ways never interact, no junction turning, no braking, no signals, no night headlights. Routes include bridges draped on terrain.
- **S4 (M) Trees may spawn on buildings or roads.** Seeds are random points inside park/grass/wood polygons without excluding buildings (482 m² of park/grass is covered by buildings, *computed*) or paths. Number of trees not measured (estimated at about 100–150).
- **S5 (L) Night look is uniform.** One emissive window texture lights all windows of all buildings equally; no street lamps, no moon or stars, sky colour is a flat lerp.
- **S6 (L) Roofs are gable for every non-flat building**, including 6 m sheds; `roof:shape` is read but only `flat` is used; ridge direction follows the longest edge.
- **S7 (L) Water on the two inland water polygons is flat colour** while the sea is animated.

### Performance and compatibility *(code; unmeasured)*

- **P1 (M) Always-on rendering.** `requestAnimationFrame` renders every frame even when nothing changes; no idle throttling. On phones this costs battery and heat. The day-cycle `setInterval` keeps running in hidden tabs.
- **P2 (M) Mobile cost drivers** (not geometry; geometry is light, roughly 100–150 k triangles estimated): MSAA with pixel ratio up to 1.75, PCF-soft shadow map 4096² (2048² on coarse pointers), ACES tone mapping, per-frame shadow-casting instances. Draw calls roughly 130–160 (estimate). Needs a measured baseline.
- **P3 (M) Browser support risks to test:** `CanvasRenderingContext2D.filter = "blur()"` is used for the shoreline mask and the contact shadow (support in Safari/iOS is *not verified*; without it the shoreline tint is hard-edged); WebGL2 required with no fallback message except a generic error; `100dvh`, `<dialog>` and `viewport-fit=cover` need an iOS check.
- **P4 (M) Scale ceiling.** All geometry is generated on the main thread at startup from one monolithic JSON (no worker, no tiles, no LOD, no binary format). `Math.min(...array)` spreads, per-building array pushes, `Triangles` using JS arrays are fine for 1.8k buildings but not for tens of thousands. Startup time not measured.
- **P5 (L) Single 568 KB JS chunk**, no code splitting; `lucide-static` icons are inlined via `import.meta.glob`.

### Code quality and tooling

- **T1 (H) No version control.** The folder is not a git repo; no history of the Codex session; `data/raw/` is git-ignored.
- **T2 (H) No tests, lint, formatter, CI.** Validation is limited to `tsc` and `prepare.py --verify-only` (structural checks only).
- **T3 (M) Type debt:** `Vectors.outline` and `Road.access` accessed through casts; `trees` lacks an id; `Vectors.meta` is a partial type; unused API surface (`City.focus`, `City.dispose`, `"shadows"` layer, `Building.roofShape` handling).
- **T4 (M) UI/DOM coupling:** `main.ts` appends dialog text via `querySelectorAll("article")[1|2]`, tying it to `index.html` order; icons keyed by string lists in a `import.meta.glob`.
- **T5 (M) UI is English-only** (`lang="en"`), no i18n, no `prefers-reduced-motion` handling (day cycle and water animate regardless), canvas has an aria-label but no keyboard-accessible building inspection.
- **T6 (M) Pipeline robustness:** OSM and DEM caches never expire and carry no checksum for OSM/Overture; shells out to `curl` and the `overturemaps` binary; OSM API bbox limits would force subdivision for larger areas (Overpass would be better); the staging directory is created inside `public/` (next to `public/data`), so an interrupted run can leave temp files there; `README.md` states a coverage table that is manually maintained.
- **T7 (L) Hygiene:** 334 MB `.venv`, 145 MB `node_modules`, redundant `.cache` copies, empty `scripts/`, `.ruff_cache` without config. `index.html` references `/mark.svg` with an absolute path (Vite rewrites it, but deployment is root-only as the README says).

## 5. Verified README claims

README coverage numbers match the generated data: bbox, 1,000,691 m², 430,336 m² sea, 1,808 pieces (1,781 OSM / 27 Overture), 219 road segments, 5 parks / 1 grass / 1 pedestrian / 1 pier / 2 inland water, 43 × 43 grid with 0–47.58 m range, 1,810 Overture candidates, all heights estimated. The README is accurate and should be kept; extend it rather than replacing it.

## 6. Not yet known (needs measurement)

Frame time and memory on desktop and real phones; startup time (JSON parse plus mesh generation); gzip/brotli transfer size; draw-call and triangle counts from `renderer.info`; behaviour on iOS Safari; visual overlap problems beyond what the geometry QA found; how Gemlik's real building heights compare with the 6–15 m estimate.
