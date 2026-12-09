# ARCHITECTURE.md — Gemlik Live

Technical reference for source, pipeline and data. Read only the section you need. Product decisions are in `PROJECT_DECISIONS.md`; data provenance, licences and accuracy are in `DATA_SOURCES.md`; known bugs are in `PROJECT_STATUS.md`. Verified against the code on 2026-12-08 (Three.js 0.180.0, Vite 6, TypeScript 5.9, Python 3.12).

## Contents

1. Module map
2. Runtime flow
3. Coordinate system
4. Data contract
5. Rendering conventions
6. Pipeline
7. Build and deployment structure
8. Scalability limits

## 1. Module map

```
pipeline/            Python data build (network only when caches are empty)
  vectors.py         OSM XML (API 0.6 bbox) + Overture buildings (pinned release) -> vectors.json
  terrain.py         Copernicus GLO-30 COG -> 25 m metric grid -> terrain.json
  prepare.py         runs both into a staging dir, validates, then promotes to public/data
public/data/         vectors.json (~490 KB), terrain.json (~10 KB); tracked in git, served as static files
src/
  main.ts            DOM/UI wiring: layers, time slider, dialog, inspection card, locator canvas
  dataset.ts         one shared Promise fetching both JSON files (uses import.meta.env.BASE_URL)
  geography.ts       types, terrain height sampler, hash/RNG, triangulation, Triangles batcher, surface draping
  scene.ts           renderer, camera, controls, lights, sun model, shadows, picking, render loop, City API
  landscape.ts       terrain mesh, cut-section strata, coastline mask, areas, sea shader, procedural trees
  buildings.ts       procedural walls/roofs/facade texture, spatial chunking, rooftop props
  landmarks.ts       mosque domes/minarets and pier deck detail (estimated detail on mapped OSM objects)
  mobility.ts        road ribbons, instanced cars, boats
  style.css          all UI styling
index.html           static UI shell and data-sources dialog
vite.config.ts       base path for GitHub Pages
```

## 2. Runtime flow

`dataset` fetches both JSON files -> `createCity()` builds every mesh on the main thread -> a `requestAnimationFrame` loop renders continuously. No framework, state store, worker or tile streaming. The only runtime network access is same-origin fetching of those two files (policy: `PROJECT_DECISIONS.md` §2).

`main.ts` owns the UI state (hour, layer switches) and drives the `City` API returned by `createCity`: `setHour`, `setLayer`, `zoom`, `reset`, `orientNorth`, and the currently unused `focus`/`dispose`. Layer keys wired between `main.ts` and `scene.ts`: `buildings, roads, parks, vegetation, water, boats, traffic` (`setLayer("shadows")` exists but is not exposed in the UI).

## 3. Coordinate system

- Source CRS WGS84 -> **EPSG:32635 (UTM 35N)**, then the projected centre of the bbox is subtracted. Scene units are **metres**.
- **X = east, Y = up, Z = south** (Z = origin_northing − northing). North is `-Z`.
- Axes follow the UTM **grid**, not true north. At the origin (29.154°E, 40.431°N, zone 35N, central meridian 27°E) the grid convergence is γ = +1.397° (`gridConvergence()` in `geography.ts`, γ = atan(tan Δλ · sin φ), derived at runtime from `origin`; pyproj agrees within 0.0001°). Grid bearing = true bearing − γ, so true north points γ west of `-Z`: true-north vector in scene axes = (−sin γ, −cos γ) in (X, Z). The study-area outline is a slightly skewed parallelogram (`vectors.outline`, 5 points). `scene.ts` rotates the true-east/north sun direction by γ into X/Z, and `orientNorth()` places the camera along the true meridian so true north is up. Check: `scripts/grid_convergence.py`.
- Terrain grid: `terrain.x0/z0` are the scene coordinates of sample `[0,0]`, `dx/dz = 25`, row-major `elevations[j*width + i]`, z increasing southwards. `getHeight()` interpolates on the same triangle diagonal as the terrain mesh (`p,r,q` / `q,r,s`); keep these in sync or draped features float or sink.
- Elevations are metres above EGM2008 (sea = 0). The sea surface is drawn at constant `y = 0.32` (visual choice, not data).
- A single local origin is used. A much larger area will need a decision about origin handling (floating-point precision far from the origin).

## 4. Data contract

`vectors.json`: `bbox`, `origin`, `bounds` [xmin,zmin,xmax,zmax], `outline`, `buildings[]`, `roads[]`, `areas[]`, `water[]`, `trees[]`, `meta`.

- Polygons are `rings: [[x,z]...][]` (ring 0 exterior, rest holes, closed, 2-decimal metres).
- `buildings[]`: `id`, `rings`, `height`, `heightSource` (`mapped` | `estimated from mapped floors` | `estimated`), `source` (`OpenStreetMap` | `Overture Maps`), optional `name`, `roofShape`, `overtureId`, `provider`, `heightProvider`. IDs: `w<wayId>`, `r<relationId>`, or Overture UUID; clipped extra pieces get `/<n>`. **IDs seed colours and roofs, so they must stay stable**, otherwise every building changes look.
- `roads[]`: `id`, `path` [[x,z]...], `kind` (OSM highway), `width` (mapped tag, or an estimate capped by building clearance), `widthSource`, `oneway`, `access`, optional `name`.
- `areas[].kind`: `park | grass | wood | pedestrian | pier | sand | water`. `water[]` is the sea polygon derived from the OSM coastline.
- `trees[]` is read by `vegetation()` but empty in the current extract.
- `terrain.json`: `width`, `height`, `x0`, `z0`, `dx`, `dz`, `elevations[]`, plus source, datum, credit, tile URL and SHA-256, processing note.

A schema change must update, together: `pipeline/*.py` (including `validate`), the types in `src/geography.ts`, this section and `DATA_SOURCES.md`.

## 5. Rendering conventions

- One non-indexed `BufferGeometry` per chunk, built with the `Triangles` helper (per-vertex colour, flat normals via `computeVertexNormals`). Buildings are chunked in 160 m cells, walls and roofs separately; `userData.owners[faceIndex] -> Building` powers picking. Keep the owner arrays aligned with triangle order when editing `buildings.ts`.
- Materials use `DoubleSide` and vertex colours. Walls share one material with a 768×256 procedural canvas facade atlas (12 styles × upper/ground-floor tile, 128 px tiles, 1536×256) plus an emissive night atlas of the same layout (about 4 MB for both with mips, no external assets). Repeated props use `InstancedMesh`.
- Facades and roofs (`buildings.ts`, all procedural/estimated, labelled in the data dialog): wall UVs are bay/floor space; the `lit` vertex attribute packs facade style (integer part, chosen from `hash(id + ":roof")` biased by floors and footprint) and night occupancy (fraction). The wall shader patch picks the atlas tile (ground floor = floor index < 1 -> shopfront/entrance row) with `textureGrad`, applies a per-bay brightness hash and keeps the per-window night-lighting rule. Roofs: `roofShape` is honoured (`flat`, `hipped`/`pyramidal`/`half-hipped`, `skillion`/`shed`/`lean_to`, anything else gabled; the current extract has no `roofShape` values); otherwise flat/hip/gable/shed are chosen from footprint and height. Roof height is a piecewise-linear function; each footprint triangle is split along its crease lines. Flat roofs get a 0.5 m parapet and concrete-grey colours, pitched roofs a 0.5 m drooping eave skirt on the outer ring. Roof details (visible at zoom > 1.25): chimneys on pitched roofs, water tanks and solar heaters on terraces, in the existing boxes `InstancedMesh` plus one cylinder `InstancedMesh`. New random streams (`:roof`, `:wall`, `:detail`) are separate from the original colour stream so existing colour picks stay stable.
- District typology and facade variety (`buildings.ts`, estimated, not a survey; nothing in the data changes): `architecture(items, height, context)` classifies each building as `waterfront` (coast < 45 m and ≥ 3 floors, or < 80 m and ≥ 4), `commercial` (within 22 m of a primary/secondary/tertiary/trunk/pedestrian/living_street road, ≥ 2 neighbours within 3 m, slope < 0.2), `hillside` (base elevation > 20 m or slope > 0.15) or `inner`, from the coastline (water ring edges not on the clipped bounds), terrain slope, footprint area, floors and a 50 m spatial grid of footprints and road/coast segments (build time only). The zone biases wall palette (pale waterfront strip with ~14 % dark brown/grey blocks from 6 floors; mixed market colours; pastel/ochre hillside), facade style mix, roof kind (hillside pitched, waterfront/commercial more flat terraces) and ground floor. The zone comes from a new `:zone` stream (`:facade:<edge>` for AC units; existing streams unchanged). It is exposed as `zones` (id → zone) and shown as one line in the inspection card (`ZONE_TEXT`, localisable). Facade atlas styles 6–11: continuous balcony rows with railings, ribbon windows, small punched windows, blue-shuttered windows with flower boxes, blank party wall, commercial (wide windows; shopfront with sign band on the ground floor). The style is chosen per wall edge: an outer-ring edge shared (parallel, ≤ 0.7 m, ≥ 2 of 3 sample points) with a neighbour at least `h − 3 m` tall is a blank party wall; commercial edges within 14 m of a shop road get a shopfront style; waterfront edges facing the sea get balcony/ribbon styles. Per building the bay width (3.0–4.5 m, `:zone` stream) and, in the shader, the window size (tile sampled about its centre with a seeded 0.9–1.2 × 0.88–1.12 scale derived from the occupancy fraction, clamped inside the tile) vary. Wall-mounted AC units (0.7×0.5×0.4 m boxes) are added to the existing roof-detail boxes `InstancedMesh` (no extra draw call; visible at zoom > 1.25 with the roof details). The `lit` integer part is now `floors * 16 + style` (12 styles; the vertex shader splits it by 16; the emissive atlas keeps the same layout and tile openings, so night windows follow the day windows). Building heights are not jittered: drawn height equals the data height shown on the inspection card (heights are 3.1 m multiples when estimated), so floor counts stay consistent.
- Surface detail (step 7, all procedural fragment-shader code, zero downloaded assets, no new textures, draw calls or transfer; `DETAIL_GLSL` value noise in `geography.ts`): the wall patch adds plaster grain, blotchy weathering, rain streaks, base darkening (< 1.2 m above the building base) and under-eave darkening (the `lit` integer part is now `floors * 8 + style`, so the shader knows the wall top). The roof material (`onBeforeCompile`, world-space position and normal varyings) draws terracotta ribs and overlapping courses (saturated vertex colour, pitched), staggered slate courses (grey, pitched), tar blotches and roll seams (grey, near-horizontal) and plain grain on infill and parapets, with a per-building seed from the vertex colour and a per-tile hash; fine detail fades with `fwidth` when zoomed out. `landscape.ts` patches the terrain material (sand, inland dry-grass/earth and steep-slope rock by elevation, slope and noise) and the areas material (patchy tone plus grain); the two ground programs use distinct `customProgramCacheKey`s. Texture memory added: none.
- Shadows: one directional light, `shadowMap.autoUpdate = false`. The map is refreshed only in `setHour` (solar angle change > 0.035 rad) and `setLayer`. Cars do not cast shadows (issue S1); anything that moves and casts a shadow shows a stale shadow unless an update is requested.
- Camera: orthographic, home direction `(-0.61, 1.06, 1.14)`, zoom 0.48–15, pan clamped to the grid-aligned bounds. Pixel ratio capped at 1.75; shadow map 4096² (2048² on coarse pointers).
- Time: `main.ts` advances the hour with `setInterval` (0.05 h per 150 ms while playing); `scene.ts` derives the sun from the **current real date** (declination, equation of time) and Türkiye time (UTC+3, meridian 45° E). The date is not exposed in the UI.
- Measurement hook (opt-in): building with `VITE_EXPOSE_RENDERER_INFO=1` adds `window.__gemlikRenderInfo()` in `scene.ts`, returning a plain copy of `renderer.info.render`/`.memory` and the program count (nothing else is exposed). Without the flag Vite removes it, so normal, CI and deploy builds contain no hook. Used only by `scripts/browser-check.mjs --expose-info`; same-origin, base path unchanged.
- Procedural randomness is deterministic: seed from `hash(item.id)` (`geography.ts`), never `Math.random()`.
- Light and atmosphere (`setHour` in `scene.ts`): everything is driven by sun elevation. `scene.background` is a 4×256 gradient canvas texture (zenith → violet/blue band → horizon haze) redrawn only in `setHour`; no fog, no post-processing. Colour triples night/golden-hour/day set sky, hemisphere ambient and sun colour (golden-orange at low sun, `#fff1d6` at noon); the sea shader gets `uSky`, `uSkyMix`, `uGlint` uniforms from the same curve. Night windows: seeded per-building `lit` vertex attribute (`Triangles.lit`) + per-window-cell hash in an `onBeforeCompile` patch of the wall material, same single wall material and draw calls.
- Roads (`streets` in `mobility.ts`): one merged mesh, one draw call. Asphalt tone by class; where width ≥ 5 m (main) or ≥ 4.4 m (other vehicle roads) the P1.2 shoulder band is drawn as a raised sidewalk (+0.14 m) with a kerb face and a darker gutter strip, so no geometry is added beyond the clearance-capped width; narrower roads keep the flat shoulder. Centre line on main roads ≥ 6 m (solid primary and above, dashed otherwise). Footways/pedestrian ways within 25 m of the coastline (water ring edges excluding the clipped data bounds) are the promenade: paving (flag in the `lit` attribute: 1 dark-grey stone slabs, 3 pinkish-beige interlocking pavers, chosen per road id; 2 light border band, all faded by `fwidth` when zoomed out), a red edge line, a seaward kerb ledge, an estimated drawn width of ~5 m (mapped footway ~2 m; data and centreline unchanged; seaward ≤2.5 m, rest landward, clamped per vertex to keep ≥0.9 m from the coast and ≥0.4 m from building footprints via `footprintClearance`; furniture is skipped where it would land on a footprint), and where the coast is within 9 m a concrete sea wall (vertex-coloured quads in the same mesh) plus one `InstancedMesh` of low-poly rock blocks in front of it. Promenade furniture (double-arm lamps, benches, closed umbrellas, green-roofed kiosks) is 4 more `InstancedMesh`es of merged vertex-coloured templates at seeded estimated positions (`random(hash(road id + ":promenade"))`, drawn after the existing geometry). Layered strips sit ≥0.04 m apart in height (gutter/band +0.04–0.06, red/edge line +0.10, centre line +0.12, kerb trim +0.20) to avoid z-fighting under the orthographic camera. Main roads ≥ 6 m also get white edge lines, and main-road sidewalks a green kerb-top trim. Appearance follows owner-supplied reference photographs (used for appearance only). All of it is cosmetic and listed in the data dialog as estimated. Median flower beds and a distant ridge backdrop are not drawn (the latter would conflict with the cut-out block look).
- Vegetation (`vegetation` in `landscape.ts`, all procedural, labelled estimated/simulated in the data dialog; the photo-informed species set is olive, cypress, poplar, umbrella pine, round broadleaf; palms and plane rows are not confirmed and not modelled): one shared trunk `InstancedMesh` plus four foliage `InstancedMesh`es (broadleaf two-blob, cypress/poplar lathe spire, flattened umbrella-pine canopy, low wide grey-green olive crown) = 5 draw calls. Species are chosen per tree from context (slope > 0.2 or height > 18 m → olive; near buildings/roads → cypress/poplar; low ground, parks and coast → umbrella pine; else broadleaf). Original `rng(140312)` draws keep their order; species, tint and scale come from a separate `random(hash("tree:x,z"))` stream (trees have no id). Seeded area-fill trees (not mapped trees) are dropped when inside a building footprint or within 1.2 m of a road edge (30 m grid lookup at init). Static, so no shadow-map update is needed beyond the existing rules.
- Sea (`landscape.ts`, one water-shader mesh, no extra draw calls): the coastline mask is blurred once at init into a packed 512² texture (R = wide blur → depth gradient turquoise shallows to deep blue, G = 5 px blur → foam band, widened and brightened so it reads at the default zoom); this is a coast-distance proxy, not bathymetry. The fragment shader adds analytic three-sine wave slope, Fresnel sky reflection (`uSky`, ortho-aware view vector), animated foam and the existing sun glint. No textures beyond the mask, no per-frame allocations; labelled estimated/simulated in the data dialog.
- Landmarks (`landmarks.ts`; only objects OSM confirms in the study area; footprints, names and the pier outline are mapped, all detail is estimated and labelled so, rule 8): the six OSM `place_of_worship` + `religion=muslim` footprints (ids listed in `MOSQUES`, because `vectors.json` carries no tags; `LANDMARK_TEXT` holds the UI strings for localisation) get a drum + hemispherical dome sized from footprint area and one minaret (two when area > 500 m²) at the farthest footprint corner, total height an estimate of 20–27 m (never below building height + 7 m); seeded from `hash(id + ":mosque")`; three `InstancedMesh` draws (cylinders, cones, domes) added to the Buildings layer group after the building meshes. Inspecting a mosque adds "Dome and minaret(s): estimated detail, not mapped" (named ones show their OSM name). The pier (`w77362926`) is no longer part of the merged areas mesh: `pierDetail` builds a plank-textured deck (16 cm boards, 2.56 m canvas tile, planks across the pier) with a fascia, plus instanced piles and railing posts/handrails on edges over water (terrain < 0.8 m): 3 draws in the Green spaces group. The "Saat Kulesi" node (`n11278530111`, `historic=memorial`; owner-supplied reference photographs show a clock tower) is not in `vectors.json` (no point features), so `clockTower` places it from its lat/lon with the project projection (constant `CLOCK_TOWER`): one merged vertex-coloured mesh (~13 m, estimated: blue-striped white shaft, clock faces, anchor finial, flower planter) added to the Buildings group, pickable through a pseudo-building record whose card says the detail is estimated. Minaret caps are dark brown. The Ulu Cami, Orhan Gazi Camii, Atatürk monument and Zeytin Müzesi (absent from OSM here) are not modelled. Static, so no extra shadow-map update.
- Close-up check: `--expose-info` builds also add `window.__gemlikFocus(x, z, zoom)` (moves camera target and zoom only), used by `browser-check.mjs --scenario closeup`.
- Draping: areas at +0.18 m, roads +0.27–0.70 m (sidewalk tops), pier ≥ 1.2 m, using the same `getHeight` as the terrain mesh.

## 6. Pipeline

- `prepare.py` builds into a staging directory inside `public/`, validates (`--verify-only` runs the same validation on existing files), then replaces `public/data/*.json`.
- Inputs are cached in `data/raw/` (git-ignored) and never refreshed automatically; delete them to refetch. OSM is fetched with `curl` (subdividing the bbox on API limits); Overture via the `overturemaps` CLI at a pinned release; DEM via `curl` from the Copernicus AWS bucket.
- OSM geometry wins; Overture records are matched by upstream OSM `record_id`, and non-OSM Overture footprints are added unless they overlap an OSM footprint by more than 10 % of the smaller area.
- Height fallback: explicit `height` -> `building:levels`×3 m -> hash of ID giving 2–5 floors × 3.1 m.
- Validation checks structure, IDs, geometry validity and extents. It does not check accuracy.

## 7. Build and deployment structure

- `npm run build` = `tsc --noEmit && vite build`. Output `dist/` is generated and git-ignored.
- `vite.config.ts` sets `base: "/gemlik-live/"`. Vite rewrites the absolute `/mark.svg` and font URLs to the base (verified in the served HTML/CSS); data is fetched through `import.meta.env.BASE_URL`. Any new static asset must respect the base path.
- `.github/workflows/deploy.yml` builds on push to `main` and deploys `dist/` via GitHub Pages. Current deployment status lives in `PROJECT_STATUS.md`; setup steps in README.

## 8. Scalability limits

Fine for about 1.8k buildings; not for the whole city center without changes: monolithic JSON and rings as nested arrays, all meshes generated on the main thread at startup, no tiles, LOD, workers or binary format, continuous rendering, one local origin. Planned work: `ROADMAP.md` P3 and P4.
