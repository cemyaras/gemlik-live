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
- Up to 100 instanced cars, up to 12 boats, animated water.
- Real solar model for today's date (azimuth, elevation, colour grading, sky, ambient, hand-tuned night). Time slider in 15-min steps, Türkiye time, starts at 14:00; day-cycle button (24 h in about 72 s).
- Layer toggles (buildings, streets, green spaces, sea and boats, traffic); data-sources dialog with attribution and the count of estimated heights.
- Balık Pazarı market pass (ESTIMATED art direction from owner-supplied reference photographs, appearance only; `market.ts`, `landmark-buildings.ts`): timber-frame and oriel houses, the salmon mosque look, paving, cafe pavilions, trees, the vaulted covered market. Placement: `node scripts/square-placement.mjs --market` reports 0 building, carriageway or sea violations on 331 instances (last re-run after the polish pass). Not verified on real GPU, iOS or at night. Vault ribs use an oriented bounding box, so they can overhang non-rectangular footprints (unvalidated).
- Waterfront pass (ESTIMATED, owner-supplied reference photographs, appearance only; `waterfront.ts`): pier head hall, lamps, benches, moored ferry and small boats, rock armour, quay paving, cafe kiosks, parked cars and ~22 art-directed apartment blocks with awnings and balconies. Placement: `node scripts/square-placement.mjs --waterfront` (0 building / carriageway / sea violations except flagged pier items); desktop SwiftShader 156 calls / 267,447 triangles. Not verified: real GPU, iOS, night look; the static ferry can be crossed by the roaming boats.
- The study area now includes D575, Gemlik Kavşağı and the Hisar approach described in `DATA_SOURCES.md` §1. The full city-centre boundary remains open under O1.
- Open features: Turkish UI, real weather and current-time start.

See `DATA_SOURCES.md` §1 and §3 for dataset coverage and how mapped, estimated and simulated features are represented.

## 4. Known issues

Severity: **H** visible or accuracy defect with a clear fix, **M** quality or risk, **L** minor. IDs are stable and referenced by ROADMAP and ARCHITECTURE. Geographic measurements here refer to the first extract unless dated separately.

### Geographic accuracy

- **G1 (H) Building heights are fake.** Every height is a hash of the ID (6.2, 9.3, 12.4 or 15.5 m). No OSM building has `height`, `building:levels` or `roof:shape`, and no Overture record used carried a height. Skyline and shadows do not reflect Gemlik. Research phase approved (D5); no source chosen.
- **G2 (H, fixed in data, P1.2) Residential streets too wide.** The old `residential` default was 5.2 m plus fixed 0.62 m shoulders per side (134 segments, 15.3 km, about 70 % of the network). The current widths use class defaults, a clearance cap and width-aware shoulders (`DATA_SOURCES.md` §3). The unique overlap area measured by `scripts/road_building_overlap.py` fell from 5,607.8 to 364.4 m² for the road alone and from 10,710.2 to 637.4 m² with the old and current shoulder rules. The historical figures of 5,628 m² and 10,793 m² sum individual pair areas. Road-only overlap fell from 803 to 141 pairs. The earlier 5,379 m² / 562 pair figure used a different threshold and could not be reproduced. These simplified width buffers exclude decorative promenade widening. Residual overlap occurs where footprints sit within about 1 m of a centreline. `traffic()` selects car routes by road class (133 routes, 18.6 km, 100 cars, versus 129 routes and 18.4 km before P1.2). Vehicles use streets at least 1.275 m wide, the minimum scaled car body width. Cars on streets narrower than 2.4 m are slimmed, and their lateral offset is limited so the body fits on straight narrow segments. The owner accepted the 93.5 % reduction in unique road-only overlap. In Chrome 158 on an Apple M3, desktop and coarse-pointer mobile emulation showed a car on the 2 m strip of `w50447350/0` and a simulated car partially occluded by a tree on the marked 6.5 m tertiary road `w260920447/0`. Residential (2.1 m median) and living_street (2.4 m, below its 3.5 m default) are narrower than service (3.8 m, uncapped), an accepted result. With 65 of 134 residential segments at the 2.0 m floor, that median may reflect footprint-to-centreline misregistration or dense frontage. The cause remains unverified.
- **G3 (M) Terrain is a 30 m DSM resampled to 25 m.** It includes roofs and canopy, is flat zero over the sea (786 of 1,849 samples) and interpolates across the shore, so coastal ground slopes artificially. Building bases use the centroid height; buildings on slopes are not terraced.
- **G4 (M) Bridges, culverts and canal/ditch ignored.** 10 bridge ways and 1 culvert are draped on terrain; the canal/ditch is not drawn.
- **G5 (M, fixed, P1.6) Grid north ≠ true north** (γ = +1.397° at the origin). Now `orientNorth()` and the sun azimuth are corrected using `gridConvergence()` (`docs/ARCHITECTURE.md` §3; numeric check `scripts/grid_convergence.py`). Not visually verified (SwiftShader policy): shadow/N alignment needs a browser look.
- **G6 (M) Tiny and clipped footprints render as full buildings:** 27 OSM footprints < 10 m², 10 < 4 m² (sheds, clipping slivers such as `r18998059`).
- **G7 (L) Sea level is a constant 0.32 m** above the datum; the sea polygon has 38 vertices.
- **G8 (L) Floor-height inconsistency:** pipeline fallback 3.1 m/floor, mapped floors 3.0 m/floor, facade `round(h / 3.1)`.
- **G9 (L) Landmarks partly modelled:** the 6 tagged mosques (dome/minaret detail), the clock tower, the shopping centre (art override, glass/V-frame) and the pier have procedural detail; school(s) are still plain boxes. The covered market (Kapalı Çarşı, `w1378077445`) has an estimated flat roof with barrel-vault ribs on a mapped footprint.

### Simulation and rendering bugs *(code)*

- **S1 (H) Stale shadows for moving objects.** Fixed in code (owner choice B, 2026-12-09): cars no longer cast shadows, so nothing that moves casts one. `shadowMap.autoUpdate = false` stays. Browser verification done 2026-12-09 (desktop + mobile on preview; see TASKS.md P1.1); not verified on iOS Safari, real GPU, other hours or 1280×720.
- **S2 (M) Boats move in reverse.** Each boat oscillates along a fixed heading without turning, so half the time it travels stern-first; peak speed is only about 0.1–0.4 m/s. 12 boats × 3 meshes = 36 non-instanced draw calls.
- **S3 (M) Cars teleport and ignore the network.** Position wraps with `% total` at the end of each way; no junctions, braking, signals or night headlights; bridges are draped on terrain.
- **S4 (M) Trees may spawn on buildings or roads.** Seeds ignore buildings (482 m² of park/grass is covered by buildings, *computed*) and paths. Tree count not measured (estimated 100–150).
- **S5 (L) Night look is uniform:** partly mitigated: windows now vary per building/window (seeded) and a night sky gradient exists (see `docs/ARCHITECTURE.md` §5); the quay, pier and plaza now have simulated lamp glow at dusk and at night.
- **S6 (L) Roofs are gable for every non-flat building** including sheds; `roof:shape` is read but only `flat` is honoured.
- **S7 (L) The two inland water polygons are flat colour** while the sea is animated.
- **Saat Kulesi roundabout markings.** Fixed in code within 38 m of the tower. The roundabout and merging approaches omit procedural centre and edge markings and have flush asphalt shoulders. The İskele plaza, furnishings and facade details are artistic estimates (see DATA_SOURCES.md §3).

### Performance and compatibility *(code; unmeasured; no targets approved, see O3)*

- **F1 (M) Always-on rendering.** `requestAnimationFrame` renders every frame even when idle; the day-cycle `setInterval` runs in hidden tabs.
- **F2 (M) Likely mobile cost drivers** (geometry is light, roughly 100–150 k triangles estimated): MSAA with pixel ratio up to 1.75, PCF-soft 4096² shadow map (2048² on coarse pointers), ACES tone mapping. Draw calls roughly 130–160 (estimate). Needs a measured baseline (first software-GL numbers: `docs/baseline/README.md`; real-GPU/mobile still open).
- **F3 (M) Browser risks to test:** `CanvasRenderingContext2D.filter = "blur()"` is used for the shoreline mask and contact shadow (Safari/iOS support *not verified*; the shoreline mask now has a feature-tested down/up-scale fallback in `landscape.ts`, also unverified on iOS Safari; the contact-shadow blur has no fallback); WebGL2 required with only a generic error message; `100dvh`, `<dialog>`, `viewport-fit=cover` need an iOS check.
- **F4 (M) Scale ceiling.** All geometry is built on the main thread from one monolithic JSON (no worker, tiles, LOD, binary format). Fine for 1.8k buildings, not for the whole city center. Startup time not measured.
- **F5 (L) Single 568 KB JS chunk** (gzip not measured); icons inlined via `import.meta.glob`.

### Code quality and tooling

- **T1 (M) Reproducibility gaps in the repo.** `data/raw/` is git-ignored with no archive; no LICENSE file; a stale local branch `fix/github-pages-deploy`.
- **T2 (H) No tests, lint or formatter; CI only type-checks and builds.** Data validation (`--verify-only`) is not part of CI.
- **T3 (M) Type debt:** `Vectors.outline` and `Road.access` accessed through casts; `trees` lacks an id; `Vectors.meta` is partial; unused API (`City.focus`, `City.dispose`, `"shadows"` layer).
- **T4 (M) UI/DOM coupling:** `main.ts` appends dialog text via `querySelectorAll("article")[1|2]`, tying it to `index.html` order.
- **T5a (L, 2026-12-10) Promenade follow-ups done:** drawn promenade band widened to an estimated ~5 m (data unchanged, clamped to sea/buildings), layered road strips separated to ≥0.04 m against z-fighting, build-stamp label moved to `src/ui-text.ts`, clock-tower constant shared via `src/clock-tower.json` (footprint checked with `scripts/clock_tower_overlap.py`: 0 building/road overlaps). SwiftShader only; real-GPU z-fighting not verified.
- **T5 (M) English-only UI** (`lang="en"`, strings hard-coded in `index.html`, `main.ts` and `scene.ts`), no `prefers-reduced-motion`, no keyboard-accessible inspection. Turkish is required (D6).
- **T6 (M) Pipeline robustness:** OSM and DEM caches never expire and OSM/Overture files carry no checksum; shells out to `curl` and the `overturemaps` binary; OSM API bbox limits force subdivision for larger areas (Overpass would suit the city-center scope better); the staging directory is created inside `public/`, so an interrupted run can leave temp files there; README coverage table is maintained by hand.
- **T7 (L) Hygiene:** 334 MB `.venv`, redundant `.cache` copies (byte-identical to `public/data/vectors.json`), empty `scripts/`, `.ruff_cache` without config.

## 5. First-extract README verification (2026-12-08)

README coverage numbers match the generated data (bbox, 1,000,691 m², 430,336 m² sea, 1,808 pieces: 1,781 OSM / 27 Overture, 219 road segments, area kinds, 43 × 43 grid with 0–47.58 m, 1,810 Overture candidates, all heights estimated). Its deployment section matches the repository and the live site (§2).

## 6. Not yet known (needs measurement)

Frame time and memory on desktop and real phones; startup time (JSON parse plus mesh generation); gzip/brotli transfer size; behaviour on iOS Safari and Android browsers; visual overlap problems beyond the geometry QA; how real building heights compare with the 6–15 m estimate; whether the deployed site renders correctly in a browser.
