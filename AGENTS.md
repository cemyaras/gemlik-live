# AGENTS.md — Gemlik Live

Guide for any agent or developer continuing this project. Read this first, then `PROJECT_STATUS.md`, `ROADMAP.md` and `DATA_SOURCES.md`.

Review baseline: 2026-12-08 (handover from OpenAI Codex). The project is **not a git repository** and has no tests or CI yet (see ROADMAP P0).

## Goal

A geographically accurate, interactive, living 3D miniature of Gemlik, Bursa, Türkiye. Today it covers a single 1.0 km² study area (city centre and waterfront). The visual identity (warm beige/terracotta miniature, cut-section base, DM Sans + Instrument Serif UI, orthographic "atlas" camera) is a deliberate product decision. Preserve it.

## Do not

- Do not rewrite the project or swap the stack (Vite + TypeScript + Three.js, Python pipeline).
- Do not hand-edit `public/data/*.json`. They are generated artefacts; change the pipeline and regenerate.
- Do not read `public/data/vectors.json`, `data/raw/**`, `.cache/**`, `dist/` or `node_modules/` in full. Inspect schemas, `meta`, counts and samples (use `python3 -I` or `jq`; never run an interpreter from inside a data directory).
- Do not introduce API keys, paid services or runtime calls to external geographic APIs. The app ships with local processed data and must work offline after load.
- Do not present estimated or procedural data as real. Every feature must keep its provenance (`source`, `heightSource`, `widthSource`) and the UI must keep saying what is estimated.
- Do not delete `.cache/`, `data/raw/` or `.venv/` without asking. `data/raw/` is the only reproducible record of the OSM snapshot (OSM is cached forever and never refetched automatically).

## Commands

Node 22.12+ (reviewed on Node 23.5, Vite 6.4.6, TypeScript 5.9, Three.js 0.180.0). Python 3.12 venv in `.venv/` (reviewed on 3.12.6).

```sh
npm ci
npm run dev        # Vite dev server
npm run build      # tsc --noEmit && vite build   (overwrites dist/)
npm run preview

.venv/bin/python pipeline/prepare.py                 # rebuild vectors + terrain into public/data (network needed)
.venv/bin/python pipeline/prepare.py --verify-only   # validate existing public/data files
```

`tsc --noEmit` passes cleanly as of the review. There is no lint, formatter config, unit test or e2e test. Validate changes with `tsc`, `prepare.py --verify-only`, and a manual browser check at desktop and a coarse-pointer/mobile viewport.

## Architecture

```
pipeline/            Python 3.12, offline data build (network only when caches are empty)
  vectors.py         OSM XML (API 0.6 bbox) + Overture buildings (pinned release) -> vectors.json
  terrain.py         Copernicus GLO-30 COG -> 25 m metric grid -> terrain.json
  prepare.py         orchestrates both in a staging dir, validates, then promotes
public/data/         vectors.json (~490 KB), terrain.json (~10 KB). Served as static files.
src/
  main.ts            DOM/UI wiring: layers, time slider, dialog, inspection card, locator canvas
  dataset.ts         one shared Promise fetching both JSON files
  geography.ts       types, terrain height sampler, hash/RNG, triangulation, Triangles batcher, surface draping
  scene.ts           renderer, camera, controls, lights, sun model, shadows, picking, render loop, City API
  landscape.ts       terrain mesh, cut-section strata, coastline mask, parks/areas, sea shader, procedural trees
  buildings.ts       procedural walls/roofs/facade texture, spatial chunking, rooftop props
  mobility.ts        road ribbons, instanced cars, boats
  style.css          all UI styling
index.html           static UI shell + data-sources dialog
```

Runtime flow: `dataset` loads both JSON files -> `createCity()` builds all meshes on the main thread -> a `requestAnimationFrame` loop renders continuously. There is no framework, state store, worker or tile streaming.

### Coordinate system (critical)

- Source CRS WGS84 -> **EPSG:32635 (UTM 35N)**, then the projected centre of the bbox is subtracted. Scene units are **metres**.
- **X = east, Y = up, Z = south** (Z = origin_northing − northing). North is therefore `-Z`.
- Axes follow the UTM **grid**, not true north. At Gemlik the grid convergence is about 1.4°, so the study-area outline is a slightly skewed parallelogram (`vectors.outline`, 5 points) and true north differs from `-Z` by about 1.4°. `orientNorth()` points to grid north; the sun azimuth in `scene.ts` is computed in true east/north and mapped straight onto X/Z without correcting for this. Fix both together when working on accuracy.
- Terrain grid: `terrain.x0/z0` are the scene coordinates of sample `[0,0]`, `dx/dz = 25`, row-major `elevations[j*width + i]`, z increasing southwards. `getHeight()` interpolates on the same triangle diagonal as the terrain mesh (`p,r,q` / `q,r,s`); keep these in sync or draped features will float or sink.
- Elevations are metres above EGM2008 (sea = 0). The sea surface is drawn at a constant `y = 0.32` (visual choice, not data).

### Data contract

`vectors.json`: `bbox`, `origin`, `bounds` [xmin,zmin,xmax,zmax], `outline`, `buildings[]`, `roads[]`, `areas[]`, `water[]`, `trees[]`, `meta`.

- Polygons are `rings: [[x,z]...][]` (ring 0 = exterior, rest = holes, closed, 2-decimal metres).
- `buildings[]`: `id`, `rings`, `height`, `heightSource` (`mapped` | `estimated from mapped floors` | `estimated`), `source` (`OpenStreetMap` | `Overture Maps`), optional `name`, `roofShape`, `overtureId`, `provider`, `heightProvider`. IDs: `w<wayId>`, `r<relationId>`, or Overture UUID; clipped extra pieces get `/<n>`. IDs seed colours and roofs, so **IDs must stay stable** or every building's look changes.
- `roads[]`: `id`, `path` [[x,z]...], `kind` (OSM highway), `width`, `widthSource`, `oneway`, `access`, optional `name`.
- `areas[].kind`: `park | grass | wood | pedestrian | pier | sand | water`. `water[]` is the sea polygon derived from the OSM coastline.
- `trees[]` is read by `vegetation()` but is empty in this extract; all trees are procedural.

A schema change must update `pipeline/*.py` (including `validate`), `src/geography.ts` types, `DATA_SOURCES.md` and this section together.

### Rendering conventions

- One non-indexed `BufferGeometry` per chunk, built with the `Triangles` helper (per-vertex colour, flat normals via `computeVertexNormals`). Buildings are chunked in 160 m cells, walls and roofs separately (`userData.owners[faceIndex] -> Building`, used for picking). Keep the owner arrays aligned with triangle order when touching `buildings.ts`.
- Materials use `DoubleSide` and vertex colours. Walls share one 128 px canvas facade texture plus an emissive night texture.
- Shadows: one directional light, `shadowMap.autoUpdate = false`. The map is refreshed only in `setHour` (when the solar angle changed by more than 0.035 rad) and in `setLayer`. Anything that moves and casts a shadow shows a stale shadow unless you also request an update (known bug, see PROJECT_STATUS).
- Layer keys wired between `main.ts` and `scene.ts`: `buildings, roads, parks, vegetation, water, boats, traffic`. `setLayer("shadows")`, `City.focus()` and `City.dispose()` exist but are not used by the UI.
- Camera: orthographic, home direction `(-0.61, 1.06, 1.14)`, zoom 0.48–15, pan clamped to the grid-aligned bounds.
- Time: `main.ts` owns the hour (`setInterval`, 0.05 h per 150 ms); `scene.ts` derives the sun position from the *current real date* (declination, equation of time) and Türkiye time (UTC+3, meridian 45° E). The date cannot be changed from the UI.
- Procedural randomness must be deterministic: seed from `hash(item.id)` (`geography.ts`), never from `Math.random()`.

## Development rules

1. Small, reviewable changes. Run `npm run build` (type check) before declaring anything done.
2. Pipeline changes: keep the staged-build-then-promote flow, keep `validate()` strict, keep provenance fields, and record counts in `meta`. After regenerating, compare counts against `PROJECT_STATUS.md` and update it.
3. Never silently change heights, footprints or coordinates of existing features; call out any data diff (counts by source, `heightSources`, bbox) in the change description.
4. Any new visual element must be labelled in the UI/inspection card as mapped, estimated or simulated.
5. Performance budget (not yet measured; establish a baseline first, ROADMAP P0): target 60 fps on a mid-range phone for the current area; avoid per-frame allocations; use instancing for repeated props; do not add per-building draw calls.
6. Respect licences: OSM/Overture are ODbL (attribution plus share-alike on derived databases); the Copernicus DEM credit string in `terrain.json` must stay visible in the UI. Check the licence before adding any new source (see `DATA_SOURCES.md`).
7. UI text is currently English only (`<html lang="en">`). New user-visible strings should be easy to localise (Turkish is a likely requirement).
8. Keep this file and the three sibling docs current. Update `PROJECT_STATUS.md` whenever a known issue is fixed or discovered.

## Repository hygiene notes

- `.gitignore` excludes `node_modules/ dist/ .venv*/ .cache/ data/raw/ __pycache__/ .ruff_cache/`, so `data/raw/` (the OSM/Overture/DEM snapshot, about 41 MB) would **not** be versioned. Decide how to archive it before relying on reproducibility.
- `.cache/` holds redundant copies (`geo/`, `rebuild-test/`, `verified-vectors.json`, which is byte-identical to `public/data/vectors.json`). Safe to consolidate later, but ask first.
- `scripts/` is empty. `.ruff_cache/` exists but there is no ruff config.
