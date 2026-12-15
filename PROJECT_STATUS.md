# PROJECT_STATUS.md — Gemlik Live

Current implementation status and known issues. Technical review of the Codex-built prototype on 2026-12-08, with the git and deployment state re-verified the same day. Method: full read of all source and pipeline files, schema and statistical inspection of the generated data, geometry QA with Shapely, TypeScript type check, `git` and read-only `gh`/`curl` queries. The 490 KB vector file was sampled, not read.

**Limits:** `vite dev` was started (HTTP 200) but **no rendering was observed** (browser tooling declined), so there are no screenshots, frame-rate, memory, startup-time or mobile measurements. Runtime statements are marked *(code)*; data statements *(computed)*. Product decisions and open questions: `docs/PROJECT_DECISIONS.md`. Plan: `ROADMAP.md`.

## 1. Summary

The December 8 review covered the original 1 km² prototype (about 1,900 lines of TypeScript, 640 lines of Python). The pipeline tracked provenance and validated geometry. The review identified the lack of mapped building heights, coarse DSM terrain, rough road widths, simulation bugs, gaps in testing and performance measurement, and an architecture sized for a small extract.

| Check | Result |
| --- | --- |
| `tsc --noEmit` | passes (also run by CI through `npm run build`) |
| `prepare.py --verify-only` | not run during review (read-only; safe to run) |
| Rendering, FPS, mobile | **not observed** |
| Tests / lint | none |
| Git | repository exists, see §2 |
| Deployment | live on GitHub Pages, see §2 |

## 2. Git and deployment (verified 2026-12-08)

| Item | Verified state |
| --- | --- |
| Repository | `https://github.com/cemyaras/gemlik-live` (public). Local clone in this folder |
| Remote / branches | `origin` set. `main` tracks `origin/main`, in sync as of the last fetch (ahead/behind 0; not re-fetched). A local branch `fix/github-pages-deploy` exists at the same commit as `main` and is not on the remote (stale) |
| History | 4 commits on 2026-12-08: initial commit (source, pipeline, data, docs), Jekyll workflow added, Jekyll workflow removed, Vite Pages workflow |
| Working tree | clean at the start of this task; the documentation restructuring described in ROADMAP/PROJECT_DECISIONS is uncommitted |
| Tracked | source, pipeline, `public/` (including `public/data/*.json` and fonts), `package-lock.json`, workflow, docs |
| Not tracked (git-ignored) | `node_modules/`, `.venv*/`, `dist/`, `.cache/`, `data/raw/`, caches, `.env*` |
| Licence | **no LICENSE file; GitHub reports no licence** (open decision O4) |
| Pages | enabled, build type "workflow", source branch `main`, HTTPS enforced. URL `https://cemyaras.github.io/gemlik-live/` |
| Workflow | `.github/workflows/deploy.yml`: on push to `main` and manual dispatch; Node 22, `npm ci`, `npm run build`, uploads `dist/`, deploys with `actions/deploy-pages`. Latest run for commit "Replace Jekyll deploy with Vite GitHub Pages workflow": **success** (31 s). The earlier Jekyll run also succeeded and is obsolete |
| Live site | `/`, `data/vectors.json`, `data/terrain.json`, fonts and `mark.svg` all return HTTP 200 under `/gemlik-live/`. The served JS bundle name (`index-yLGDuemI.js`) matches the local `dist/` build; HTML and CSS reference `/gemlik-live/...` correctly |
| Base path | `vite.config.ts` sets `base: "/gemlik-live/"`; data is fetched via `import.meta.env.BASE_URL` |
| CI gaps | CI runs type check and build only: no data verification, no tests, no lint, no pull-request trigger |

Consequences: every push to `main` publishes immediately, including any change to `public/data/*.json`. `data/raw/` is still not versioned or archived (open decision O11). Whether the site was visually checked in a browser after deployment is **not known**.

## 3. Implemented features (verified by code reading)

- Orthographic miniature with orbit, pan, zoom (damping, pan clamped to the study area, keyboard panning), home, zoom and "north" buttons, mobile control drawer, locator mini-map.
- Terrain mesh from the 25 m DEM, clipped to the skewed study outline, with a cut-section base (strata walls, teal under the sea).
- Sea polygon from the OSM coastline with a custom shader (noise swell, glints, shore tint from a blurred mask, day/night tint).
- Extruded buildings with flat, hip, gable or shed roofs, a 14-style facade atlas, pastel-extended wall colours, night window glow, rooftop props (chimneys, tanks, solar heaters) when zoomed in; click-to-inspect card (source, id, height and provenance).
- Road ribbons draped on terrain (class colours, shoulders, dashed centre lines); parks, grass, pedestrian zone and pier draped; procedural trees in green areas.
- Up to 100 instanced cars, up to 12 instanced small boats, a simulated passenger ferry, instanced pedestrians and animated water.
- Real solar model for today's date (azimuth, elevation, colour grading, sky, ambient, hand-tuned night). Time slider in 15-min steps, Türkiye time, starts at 14:00; day-cycle button (24 h in about 72 s).
- Layer toggles (buildings, streets, green spaces, sea and boats, traffic, pedestrians); data-sources dialog with attribution and the count of estimated heights.
- Balık Pazarı market pass (ESTIMATED art direction from owner-supplied reference photographs, appearance only; `market.ts`, `landmark-buildings.ts`): timber-frame and oriel houses, the salmon mosque look, paving, cafe pavilions, trees, the vaulted covered market. Placement: `node scripts/square-placement.mjs --market` reports 0 building, carriageway or sea violations on 331 instances (last re-run after the polish pass). Not verified on real GPU, iOS or at night. Vault ribs use an oriented bounding box, so they can overhang non-rectangular footprints (unvalidated).
- Waterfront pass (ESTIMATED, owner-supplied reference photographs, appearance only; `waterfront.ts`): pier head hall, lamps, benches, moored ferry and small boats, rock armour, quay paving, cafe kiosks, parked cars and ~22 art-directed apartment blocks with awnings and balconies. Placement: `node scripts/square-placement.mjs --waterfront` (0 building / carriageway / sea violations except flagged pier items); desktop SwiftShader 156 calls / 267,447 triangles. Real GPU, iOS and night appearance remain unverified for this pass. P1.3 now reserves a clearance area around the mapped pier for moored vessels.
- The study area now includes D575, Gemlik Kavşağı and the Hisar approach described in `DATA_SOURCES.md` §1. The full city-centre boundary remains open under O1.
- Turkish and English UI with browser-language defaults, a TR/EN control and a saved language preference. Real weather and current-time start are open.

See `DATA_SOURCES.md` §1 and §3 for dataset coverage and how mapped, estimated and simulated features are represented.

## 4. Known issues

Severity: **H** visible or accuracy defect with a clear fix, **M** quality or risk, **L** minor. IDs are stable and referenced by ROADMAP and ARCHITECTURE. Geographic measurements here refer to the first extract unless dated separately.

### Geographic accuracy

- **G1 (H) Most building heights are estimated.** The December 2026 extract has 5,959 fallback estimates (6.2, 9.3, 12.4 or 15.5 m), 7 heights estimated from mapped floors and 1 mapped height. The first extract relied entirely on fallback estimates. Skyline and shadows remain illustrative. Research is approved (D5) and the source decision is open.
- **G2 (H, fixed in data, P1.2) Residential streets too wide.** The old `residential` default was 5.2 m plus fixed 0.62 m shoulders per side (134 segments, 15.3 km, about 70 % of the network). The current widths use class defaults, a clearance cap and width-aware shoulders (`DATA_SOURCES.md` §3). The unique overlap area measured by `scripts/road_building_overlap.py` fell from 5,607.8 to 364.4 m² for the road alone and from 10,710.2 to 637.4 m² with the old and current shoulder rules. The historical figures of 5,628 m² and 10,793 m² sum individual pair areas. Road-only overlap fell from 803 to 141 pairs. The earlier 5,379 m² / 562 pair figure used a different threshold and could not be reproduced. These simplified width buffers exclude decorative promenade widening. Residual overlap occurs where footprints sit within about 1 m of a centreline. `traffic()` selects car routes by road class (133 routes, 18.6 km, 100 cars, versus 129 routes and 18.4 km before P1.2). Vehicles use streets at least 1.275 m wide, the minimum scaled car body width. Cars on streets narrower than 2.4 m are slimmed, and their lateral offset is limited so the body fits on straight narrow segments. The owner accepted the 93.5 % reduction in unique road-only overlap. In Chrome 158 on an Apple M3, desktop and coarse-pointer mobile emulation showed a car on the 2 m strip of `w50447350/0` and a simulated car partially occluded by a tree on the marked 6.5 m tertiary road `w260920447/0`. Residential (2.1 m median) and living_street (2.4 m, below its 3.5 m default) are narrower than service (3.8 m, uncapped), an accepted result. With 65 of 134 residential segments at the 2.0 m floor, that median may reflect footprint-to-centreline misregistration or dense frontage. The cause remains unverified.
- **G3 (M) Terrain is a 30 m DSM resampled to 25 m.** It includes roofs and canopy, is flat zero over the sea (786 of 1,849 samples) and interpolates across the shore, so coastal ground slopes artificially. Building bases use the centroid height; buildings on slopes are not terraced.
- **G4 (M, P2.4 in progress) Bridge and inland water rendering.** The December 2026 regenerated extract preserves grade fields on 35 of 880 road segments, including 32 bridges and 1 road tunnel, and adds 8 linear waterways, including 4 culverts. Road geometry and widths are unchanged. Bridge decks, approaches and surface waterways are implemented. Estimated profiles do not establish surveyed clearances. The D575 crossing was checked on desktop and emulated mobile. The ditch was checked on desktop. At Karsak, inland water now follows the DEM triangle grid and renders with the Water layer. The follow-up confirmed the fix in both browser profiles (capture set `shots-1797188626762`).
- **G5 (M, fixed, P1.6) Grid north ≠ true north** (γ = +1.397° at the origin). Now `orientNorth()` and the sun azimuth are corrected using `gridConvergence()` (`docs/ARCHITECTURE.md` §3; numeric check `scripts/grid_convergence.py`). Not visually verified (SwiftShader policy): shadow/N alignment needs a browser look.
- **G6 (M, P1.7) Tiny and clipped footprints.** The December 2026 footprint cleanup reduced 5,974 buildings to 5,967 (5,705 OSM and 262 Overture), removing 2 narrow boundary fragments and 5 tiny, thin interior OSM footprints. The cleanup also reports 2 degenerate pieces that the previous pipeline already skipped and suppresses 8 Overture replacements. Retained attributes are unchanged. Two compact footprints below 4 m² remain. Wider partial buildings can still occur at study edges.
- **G7 (L) Sea level is a constant 0.32 m** above the datum; the sea polygon has 38 vertices.
- **G8 (L) Floor-height inconsistency:** pipeline fallback 3.1 m/floor, mapped floors 3.0 m/floor, facade `round(h / 3.1)`.
- **G9 (P1.8, P2.6) Landmark types and models.** The extract carries OSM building types and includes 17 mosque-tagged and 20 school-tagged footprints. The landmark renderer uses those tags and an OSM-ID override table. The Gemlik Cemevi override suppresses mosque decoration. The inspection card labels hand-modelled landmarks, including the clock tower, shopping centre and covered market.

### Simulation and rendering bugs *(code)*

The 2026-12-13 integrated browser check used Chrome on an Apple M3 at 1440 × 900 and a coarse-pointer mobile emulation at 390 × 844. It covered day and night, D575, data dialog provenance, and desktop checks of layer toggles, the pier, trees and ditch. Captures are in `.harness/artifacts/CITY-20261213T185401Z/shots-1797188493880/`. Physical mobile devices remain unverified.

- **S1 (H) Stale shadows for moving objects.** Fixed in code (owner choice B, 2026-12-09): cars no longer cast shadows, so nothing that moves casts one. `shadowMap.autoUpdate = false` stays. Browser verification done 2026-12-09 (desktop + mobile on preview; see TASKS.md P1.1); not verified on iOS Safari, real GPU, other hours or 1280×720.
- **S2 (M, P1.3) Boats moved stern-first.** Boats now follow continuous bow-first loops with clearance from shore, piers and other loops.
- **S3 (M, P1.4) Visible car resets.** Cars follow the mapped junction graph and fade at unmatched endpoints before restarting. See the simulation status below.
- **S4 (M, P1.5) Procedural trees could overlap buildings or paths.** Placement now screens tree crowns against building footprints, pedestrian areas and the rendered street mesh. This check covers seeded area-fill trees.
- **S5 (L) Night look is uniform:** partly mitigated: windows now vary per building/window (seeded) and a night sky gradient exists (see `docs/ARCHITECTURE.md` §5); the quay, pier and plaza now have simulated lamp glow at dusk and at night.
- **S6 (L) Roofs are gable for every non-flat building** including sheds; `roof:shape` is read but only `flat` is honoured.
- **S7 (L) The two inland water polygons are flat colour** while the sea is animated.
- **Saat Kulesi roundabout markings.** Fixed in code within 38 m of the tower. The roundabout and merging approaches omit procedural centre and edge markings and have flush asphalt shoulders. The İskele plaza, furnishings and facade details are artistic estimates (see DATA_SOURCES.md §3).

### Simulation

- **P6.2 Road traffic.** The current extract yields 804 eligible ways, 1,929 spans, 1,172 junctions and 7,276 directed transitions, including 4,474 sharp turns. The graph uses mapped geometry and way tags, including implicit one-way travel for roundabouts and motorways with no overriding tag. Turning choices and changes in activity over the day are simulated. The graph has no OSM turn-restriction relations, and the activity model has no measured traffic counts. Round 2 review found that cars remain level while climbing graded bridge decks. Their pitch and roll need to follow the deck so the tyres stay in contact. P6.2 remains open.
- **P6.3 Boats and ferry.** Small boats complete simulated circuits in 118 s. The estimated passenger ferry completes a 145 s circuit near the mapped pier. Both use static map geometry for placement.
- **P6.4 Pedestrians.** Instanced simulated walkers use mapped footways and pedestrian areas and follow terrain and bridge profiles. Their routes are screened against buildings, water and carriageways. Mapped foot access takes precedence over general access on paths and plazas.

### Performance and compatibility

- **F1 (P4.1) Idle and hidden rendering.** The scene renders on demand after camera motion settles with sea, boats, traffic and pedestrians hidden. Hiding the tab pauses animation frames and the day-cycle timer.
- **F2 (P4.2, P4.4) Renderer cost.** Coarse pointers use a lower-cost quality profile (see `docs/ARCHITECTURE.md` §5). In the P4.4 measurement the 12 moving boats shared three draw calls. Reference profiles and comparison metrics are recorded under O3 in `docs/PROJECT_DECISIONS.md`.
- **F3 (M) Browser risks to test:** `CanvasRenderingContext2D.filter = "blur()"` is used for the shoreline mask and contact shadow (Safari/iOS support *not verified*; the shoreline mask now has a feature-tested down/up-scale fallback in `landscape.ts`, also unverified on iOS Safari; the contact-shadow blur has no fallback); WebGL2 required with only a generic error message; `100dvh`, `<dialog>`, `viewport-fit=cover` need an iOS check.
- **F4 (M) Scale ceiling.** All geometry is built on the main thread from one monolithic JSON (no worker, tiles, LOD, binary format). The architecture was sized for the original 1.8k-building extract. Startup samples for the current extract are below.
- **F5 (P4.5) Transfer size.** The data dialog and its icons load on first use. Before this change, GitHub Pages returned HTTP 200 for the same deployed vectors URL with both encodings: 451,650 bytes compressed and 1,687,464 bytes with identity encoding.

#### Performance comparison (2026-12-14)

Single before-and-after samples from working-tree builds served by `vite preview` with `VITE_EXPOSE_RENDERER_INFO=1` in Chrome 158.0.8127.108 on a native M3. Profiles follow O3. Desktop used English (`en-US`, 1440×900, DPR 1). Mobile used Turkish (`tr-TR`, Chrome emulation at 390×844, DPR 2, coarse pointer).

| Metric | Desktop before → after | Mobile before → after |
| --- | ---: | ---: |
| Draw calls | 384 → 351 | 370 → 343 |
| Triangles | 1,267,447 → 1,267,447 | 1,535,333 → 1,535,805 |
| Median / p95 frame interval (ms) | 16.5 / 25.1 → 16.6 / 25.2 | 8.3 / 8.9 → 8.3 / 9.0 |
| Time to ready (ms) | 1,498 → 1,487 | 1,324 → 2,976 |
| JS heap proxy (MB) | 248 → 246 | 261 → 251 |
| Transfer size (bytes) | 772,562 → 776,563 | 709,978 → 713,979 |
| Extra renders while static (count / window) | 60 / 502 ms → 0 / 504 ms | 60 / 502 ms → 0 / 503 ms |

Frame intervals use 35 animation-frame intervals. Time to ready is measured from navigation start until the loading status is hidden, the summary is nonempty and the first render has run. Transfer size sums navigation and resource `transferSize`. One zoom action woke exactly one frame in each static profile after the change. The mobile backing canvas width dropped from 682 px to 585 px and multisample antialiasing was disabled. Mobile took longer to reach ready in the first after sample (2,976 ms) and in a repeat (1,778 ms, `compare-1797236837063`). The cause is unconfirmed. A deterministic test with mocked visibility events, animation frames and timers verified the pause and resume path. A native Chrome same-window tab switch confirmed that the displayed time and rendered frame count held steady for 600 ms with `document.hidden=true` and resumed when the tab became visible. Physical-device tests remain deferred under O3.

Screenshots are in `.harness/artifacts/PERF-20261214T075722Z/` under `compare-1797235808224/before-*` and `compare-1797236190868/after-*`.

### Code quality and tooling

- **T1 (M) Reproducibility gaps in the repo.** `data/raw/` is git-ignored with no archive; no LICENSE file; a stale local branch `fix/github-pages-deploy`.
- **T2 (H) No tests, lint or formatter; CI only type-checks and builds.** Data validation (`--verify-only`) is not part of CI.
- **T3 (M) Type debt:** `Vectors.outline` and `Road.access` accessed through casts; `trees` lacks an id; `Vectors.meta` is partial; unused API (`City.focus`, `City.dispose`, `"shadows"` layer).
- **T4 (M) UI/DOM coupling:** `main.ts` appends dialog text via `querySelectorAll("article")[1|2]`, tying it to `index.html` order.
- **T5a (L, 2026-12-10) Promenade follow-ups done:** drawn promenade band widened to an estimated ~5 m (data unchanged, clamped to sea/buildings), layered road strips separated to ≥0.04 m against z-fighting, build-stamp label moved to `src/ui-text.ts`, clock-tower constant shared via `src/clock-tower.json` (footprint checked with `scripts/clock_tower_overlap.py`: 0 building/road overlaps). SwiftShader only; real-GPU z-fighting not verified.
- **T5 (M) Localisation and accessibility.** Chrome checks verified English and Turkish defaults, switching through TR/EN and preference persistence after reload (P1.10, P7.1, O7). Both languages fit without horizontal overflow at 320, 721, 768 and 800 px in Chrome. Native desktop Chrome and coarse-pointer mobile emulation passed forward and backward Tab through the dialog fallback after the compatibility fix. P4.3 and P7.2 remain in review. Physical iOS and Android verification remains open.
- **T6 (M) Pipeline robustness:** OSM and DEM caches never expire and OSM/Overture files carry no checksum; shells out to `curl` and the `overturemaps` binary; OSM API bbox limits force subdivision for larger areas (Overpass would suit the city-center scope better); the staging directory is created inside `public/`, so an interrupted run can leave temp files there; README coverage table is maintained by hand.
- **T7 (L) Hygiene:** 334 MB `.venv`, redundant `.cache` copies (byte-identical to `public/data/vectors.json`), empty `scripts/`, `.ruff_cache` without config.

## 5. First-extract README verification (2026-12-08)

README coverage numbers match the generated data (bbox, 1,000,691 m², 430,336 m² sea, 1,808 pieces: 1,781 OSM / 27 Overture, 219 road segments, area kinds, 43 × 43 grid with 0–47.58 m, 1,810 Overture candidates, all heights estimated). Its deployment section matches the repository and the live site (§2).

## 6. Not yet known (needs measurement)

Performance across physical phones, time spent separately on JSON parsing and mesh generation, gzip and Brotli transfer sizes on the deployed site, behavior on iOS Safari and Android browsers, visual overlap beyond the geometry QA, actual building heights, and live rendering on GitHub Pages.
