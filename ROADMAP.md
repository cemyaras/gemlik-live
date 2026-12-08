# ROADMAP.md — Gemlik Live

Prioritised plan produced by the 2026-12-08 review. IDs (G1, S1, P1, T1 …) refer to `PROJECT_STATUS.md`. Principles: do not rewrite; keep the visual identity; every step must keep provenance honest (mapped / estimated / simulated); measure before optimising.

Nothing below has been started. Items marked **[decision]** need an answer from the project owner before work begins.

## Decisions needed up front

1. **Target extent**: stay at 1 km² polish, or grow to all of central Gemlik / the whole district? This decides whether P3 (tiling) is needed at all.
2. **Target devices and budget**: minimum phone, target FPS, acceptable load time and download size.
3. **Terrain licence**: is a non-commercial dataset acceptable? Is this project commercial or public?
4. **Height data effort**: is the owner willing to survey / map building floors (or provide municipal data)? This is the only route to real heights.
5. **Language**: Turkish UI (and Turkish names/labels) required? Default recommendation: bilingual TR/EN.
6. **Real-time elements**: stay purely simulated, or add scheduled static snapshots (ferries, weather)? Live API calls conflict with the offline principle.

## P0 — Foundations (before any new feature)

| # | Task | Acceptance |
| --- | --- | --- |
| P0.1 | `git init`, baseline commit of source, pipeline and `public/data`; decide how to archive `data/raw/` (git-lfs, release asset or documented zip with checksums) (T1) | Clean history; data snapshot recoverable; `.gitignore` reviewed |
| P0.2 | Performance and visual baseline: run on desktop Chrome, Safari, one mid-range Android and one iPhone; record FPS, `renderer.info` (calls, triangles), startup time, transfer size, JS heap; save screenshots of 4 canonical views (day, dusk, night, zoomed-in) (P1–P5) | Numbers and screenshots stored in `docs/baseline/`; thresholds written into AGENTS.md |
| P0.3 | Add checks: `npm run check` (tsc), `pipeline verify`, a few unit tests for `geography.ts` (height sampler, triangulation, point-in-polygon, hash stability) and pipeline helpers (`metres`, `elevation`, `waters`) (T2) | Runs in < 1 min; fails on broken data or changed hash output |
| P0.4 | Data snapshot guard: script that prints counts/`meta` and compares to a committed `data-manifest.json` (counts, bbox, checksums of raw files) (T6, DATA_SOURCES §5) | Any silent data change is visible in review |
| P0.5 | Resolve the **[decision]** list above and record answers in AGENTS.md | Decisions logged |

## P1 — Correctness fixes with small blast radius

Each is independent, small, and should be verified visually against the P0.2 screenshots.

| # | Task | Issue | Acceptance |
| --- | --- | --- | --- |
| P1.1 | Request a shadow-map update while cars move (throttled, e.g. 10 Hz) or stop casting shadows from cars | S1 | No frozen car shadows with the cycle paused; no FPS regression beyond budget |
| P1.2 | Road width calibration: add real defaults for `residential`, `living_street`, links; derive per-segment width from building clearance (cap by clearance), make shoulders width-aware; keep `widthSource: "estimated"` | G2 | Road-building overlap area drops from about 5,400 m² to near 0; main streets keep their hierarchy |
| P1.3 | Boats: orient along travel, loop or turn around smoothly, plausible speeds, wakes optional | S2 | No stern-first travel |
| P1.4 | Cars: wrap without teleporting (reverse at the end or pick the next connected way), headlights at night | S3 | No visible jumps |
| P1.5 | Exclude buildings/roads/paths from tree seeds; seed OSM `natural=tree` if available | S4 | No tree intersects a footprint |
| P1.6 | Correct grid convergence for the compass and sun azimuth (rotate sun vector by ≈ 1.4°, point "N" to true north) | G5 | Shadows align with true north |
| P1.7 | Footprint cleanup in the pipeline: drop or merge footprints < 4 m² and clip slivers; keep provenance and log how many were removed | G6 | Counts logged in `meta`; no sliver buildings |
| P1.8 | Honour `building=mosque|school` etc. as semantic types in `vectors.json` (data only; styling comes in P2) | G9 | New `kind` field validated |
| P1.9 | Pipeline hardening: checksums for raw inputs, retrieval timestamp and OSM snapshot info in `meta`, explicit `--refresh` flag, clearer errors | T6 | Reproducible rebuild documented |

## P2 — Geographic accuracy (the core promise)

| # | Task | Issue | Acceptance |
| --- | --- | --- | --- |
| P2.1 | **Real building heights.** Strategy (needs the owner's decision): (a) survey ~50 landmark and street-front buildings, tag `building:levels` in OSM (and `height` where known), (b) use municipal zoning data if obtainable, (c) replace the uniform hash with a neighbourhood-aware prior (coastal strip low-rise, centre 4–7 floors) clearly labelled "estimated", (d) validate a sample against photos | G1 | Share of `mapped`/`mapped floors` heights reported in `meta` and UI; error estimate on a surveyed sample |
| P2.2 | Terrain upgrade: evaluate a bare-earth DTM or LiDAR/contour data **[decision on licence]**; otherwise reduce DSM bias (smooth under footprints, enforce coastline at 0 m, fix shoreline cells); keep native resolution honest | G3, G7 | Shoreline buildings sit at plausible heights; terrain error estimate documented |
| P2.3 | Bridges, culverts, canal/ditch: use `bridge`, `layer`, `tunnel`, `waterway` to lift/skip/draw them | G4 | Bridges span the canal; culvert not drawn on the surface |
| P2.4 | Road attributes: use `lanes`, `surface`, `maxspeed`, `sidewalk` when present; render crossings, stops, parking from OSM tags | G2 | Documented list of consumed tags |
| P2.5 | Landmarks: mosques with domes and minarets, school, market hall, mall, pier, ferry terminal; data-driven from OSM tags plus a small curated overrides file (`data/landmarks.json`, hand-authored and flagged as such) | G9 | At least the top 5–10 landmarks recognisable; each labelled "modelled by hand" |
| P2.6 | Accuracy report: script that compares the scene to the sources (footprint area, road length, height coverage, vertical error) and prints a table for DATA_SOURCES.md | – | Report is part of the pipeline output |

## P3 — Rendering quality (preserve identity)

| # | Task | Issue | Acceptance |
| --- | --- | --- | --- |
| P3.1 | Roof variety: hip, shed, pyramidal for small/square buildings, honour `roof:shape`, vary eave heights; terrace buildings on slopes | S6, G3 | Fewer identical gables; skyline looks less repetitive |
| P3.2 | Facade variety: several facade textures or a shader-driven window grid keyed by building class, storefront ground floors along main streets, balconies; keep the palette | – | No more than one texture-set per material to keep draw calls low |
| P3.3 | Night: per-building window lit probability, street lamps along roads (instanced), car headlights, moon/stars, softer dusk transition | S5 | Night view is clearly richer without FPS loss |
| P3.4 | Water: foam at shoreline, ferry wakes, apply the water style to the two inland polygons, reflections/sky tint tuned to the time of day | S7 | No tone shift in the identity; passes visual review |
| P3.5 | Day-cycle polish: UI date/season control, reduce `setInterval` drift by driving time from the render loop | – | Hour progression is smooth and pausable |

## P4 — Performance and mobile

Start only after P0.2 numbers exist; targets come from the decisions.

| # | Task | Issue | Acceptance |
| --- | --- | --- | --- |
| P4.1 | Render on demand (dirty flag) when idle and no animation is active; pause timers in hidden tabs | P1 | Near-zero GPU use when idle |
| P4.2 | Quality tiers: pixel ratio, MSAA, shadow map size and PCF type by device class; optional "performance mode" toggle | P2 | Target FPS reached on the reference phone |
| P4.3 | Safari/iOS compatibility pass (canvas `filter` fallback via manual blur, `dvh`, dialog, WebGL context loss) with a clear error for unsupported devices | P3 | Verified on real iOS device |
| P4.4 | Reduce main-thread startup: build meshes in a worker or incrementally with a progress UI | P4 | Interaction possible sooner; no long task over agreed budget |
| P4.5 | Compact data: typed arrays / binary format, gzip or brotli on the host, code-split the dialog and icons | P5 | Measured transfer reduction |
| P4.6 | Instance boats and other repeated props | S2 | Draw calls down |

## P5 — Scale to a larger area (only if the extent decision requires it)

| # | Task | Acceptance |
| --- | --- | --- |
| P5.1 | Parameterise the pipeline for multiple tiles (bbox tiling, Overpass for OSM, multiple Copernicus tiles are already handled) | Whole-district build runs unattended |
| P5.2 | Tiled/streamed vector and terrain data with a manifest; spatial index; frustum and distance culling; LOD for buildings (box mesh far away, detail near) | Smooth navigation over the larger area within the memory budget |
| P5.3 | Multi-tile coordinate handling (single local origin vs per-tile origins; avoid float jitter far from the origin) | No jitter at the farthest tile |
| P5.4 | Overture/OSM reconciliation tested on larger areas (duplicate suppression, height merging) | Sample QA report |

## P6 — Simulation depth

| # | Task | Acceptance |
| --- | --- | --- |
| P6.1 | Road graph from OSM (junction topology, one-ways, turn choices); cars follow the graph; density varies with time of day | Cars never teleport; rush-hour variation visible |
| P6.2 | Ferries/boats on plausible routes and a pier/port with schedule-like behaviour (static data only unless the owner approves live feeds) | Labelled as simulated |
| P6.3 | Pedestrians on footways/pedestrian zones (instanced, low cost) | Density and speed plausible |
| P6.4 | Weather and sea state presets | Visual only; clearly labelled |

## P7 — Product polish

| # | Task | Acceptance |
| --- | --- | --- |
| P7.1 | Turkish/English UI (i18n), Turkish place names, `lang` attribute (T5) | Language switch works; strings externalised |
| P7.2 | Accessibility: `prefers-reduced-motion`, keyboard-accessible inspection, focus states, contrast review | Basic WCAG pass |
| P7.3 | Richer inspection: POI name, type, height provenance per building, link to OSM object | Card shows real data when available |
| P7.4 | Deployment guide, hosting config for compression and caching, analytics-free privacy statement | Documented, reproducible deploy |
| P7.5 | Tidy repo: consolidate `.cache`, typed `Vectors`/`Road` fields without casts, remove unused API or wire it up (T3, T4, T7) | tsc strict clean with no casts |

## Suggested order

P0 → P1.1, P1.2, P1.6, P1.7 (quick visible wins) → P2.1 (real heights, biggest impact on credibility) → P4 baseline-driven items → P2.3–P2.5 → P3 → P6 / P5 depending on the extent decision → P7.
