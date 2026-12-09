---
name: gis-pipeline
description: Use when changing or reviewing the Python data pipeline (pipeline/prepare.py, terrain.py, vectors.py), the public/data schema (vectors.json, terrain.json), terrain/DEM handling, OSM or Overture ingestion, coordinates/projection/CRS, provenance fields or data validation in Gemlik Live. Not for Three.js rendering, scene, UI or camera code (use the threejs-rendering skill).
---

# GIS pipeline and data contracts in Gemlik Live

Read `AGENTS.md` rules 5–10, 12, 13 first, then `docs/ARCHITECTURE.md` §3, §4, §6; `DATA_SOURCES.md` only if provenance matters. This file records traps and checklists, not the contract itself. Open decisions (do not assume): O1 city-centre boundary, O4 code licence, O5 restrictive-licence datasets, O6 height source, O11 archiving `data/raw/` (`docs/PROJECT_DECISIONS.md` §3). D5: heights stay labelled "estimated" until a source is chosen.

## Coordinates (details: ARCHITECTURE §3)

- Both `vectors.py` (`Transformer.from_crs(4326, 32635, always_xy=True)`) and `terrain.py` (`CRS = "EPSG:32635"`) project WGS84 to UTM 35N and subtract the projected bbox centre. Keep the two origins identical: `validate` compares only `bbox` and `crs`, not origins.
- UTM **grid**, not true north (convergence about 1.4°, `DATA_SOURCES.md` §1).
- `--bbox` order is WEST SOUTH EAST NORTH in WGS84. `prepare.py` and `vectors.py` take four floats; `terrain.py` takes one comma string (`prepare.py` converts). Output flag: `--output` in `prepare.py`/`vectors.py`, but `--out` in `terrain.py`.
- Terrain spacing is 25 m (`terrain.py --spacing`; `prepare.py` does not pass it). `terrain.generate` fails unless every sample is finite. The runtime `getHeight()` must stay on the same triangle diagonal as the mesh (ARCHITECTURE §3).
- The DEM is a surface model (canopy and buildings included), EGM2008 heights; do not describe it as bare earth.

## Flow (details: ARCHITECTURE §6)

`prepare.py` → subprocess `vectors.py` then `terrain.py` into a temp dir next to the output dir (`tempfile.TemporaryDirectory(dir=args.output.parent)`) → `validate(staged)` → move both files into `public/data`.

| Stage | Function(s) | Cache (git-ignored) |
| --- | --- | --- |
| OSM map XML via `curl`, bbox subdivided on API-limit errors | `fetch_xml`, `read_map` | `data/raw/vectors/<bbox>.osm`, `relation-<id>.osm` |
| Overture buildings via `overturemaps` CLI, release pinned (`RELEASE`) | `overture` | `data/raw/vectors/buildings-<release>-<bbox>.geojson` |
| Features, AOI clipping, metric transform, Overture reconcile, coastline → sea | `prepare`, `waters` | – |
| Copernicus GLO-30 tiles via `curl`, SHA-256 recorded per tile | `get_tile`, `generate` | `data/raw/dem/<tile>.tif` (e.g. `N40E029.tif`) |

- Caches are never refreshed automatically. Same cache + same code gives the same features; `meta.retrieved` and `processedUTC` change every run, so ignore them when diffing.
- Heights: `elevation()` uses explicit `height` → `building:levels` × 3 → 2–5 floors × 3.1 m picked from a `sha256` of the ID (no `random`). Inconsistent floor height is known issue G8.
- Stable IDs: `w<way>`, `r<relation>`, Overture UUID, trees `n<id>`, extra clipped pieces `/<n>`, roads `<ref>/<n>`, sea `coast/<n>`. Rendering seeds colours/roofs from them, so changing the ID scheme restyles the city (AGENTS rule 13).
- OSM wins; Overture is matched by upstream OSM `record_id` (adds `overtureId`, may upgrade an `estimated` height and set `heightProvider`), else added as `source: "Overture Maps"` unless it overlaps an OSM footprint by > 10 % of the smaller area.

## Validation: what the code really checks

Two validators, both raise `ValueError`:
- `vectors.validate` (before writing `vectors.json`, after 2-decimal rounding): unique IDs per layer; non-empty, shapely-valid geometry covered by the outline buffered 0.05 m; `height > 0` and non-empty `heightSource`. Layers: buildings, roads, areas, water.
- `prepare.validate` (also `--verify-only`): `bbox` and `crs` equal in both files; elevation count = `width*height`, all finite; terrain covers `vectors.bounds`; unique IDs; ≥ 3 points per ring, ≥ 2 per road; validity; coordinates within bounds ± 0.1 m; non-empty `source` and `heightSource`, `height > 0`.

**Not checked** (add a check if you rely on it): ring closure and winding direction, `widthSource`/`width`, `meta` counts, `trees`, `terrain.credit`/`tiles`, allowed `heightSource` values, origin equality, accuracy of any value.

## Provenance (AGENTS rules 8–9; sources and licences: `DATA_SOURCES.md` §2–3)

- Per feature: buildings `source`, `heightSource` (`mapped` | `estimated from mapped floors` | `estimated`), optional `provider`, `heightProvider`; roads `widthSource` (`mapped` | `estimated`; estimated width from `WIDTHS`/`default_width`, capped by building clearance, `DATA_SOURCES.md` §3).
- `vectors.meta.attribution` and `terrain.credit` (`CREDIT` in `terrain.py`) must stay intact and visible in the UI. Terrain also records tile `url`/`sha256`, `source`, `verticalDatum`, `processing`.
- Never relabel an estimate as `mapped`. A new derived attribute needs its own `...Source` field and a mapped/estimated/simulated label in the UI. New sources need a licence check first (rule 9, O5); do not state licence terms that are not in `DATA_SOURCES.md`.

## Pitfalls

- Schema change = `vectors.py`/`terrain.py` + both `validate`s + TypeScript types in `src/geography.ts` + `docs/ARCHITECTURE.md` §4 + `DATA_SOURCES.md`, in one change. The TS `Vectors`/`Road` types are a subset today (no `widthSource`, `access`, `outline`, `heightProvider`), so a passing `tsc` does not prove the contract.
- `public/data/*.json` is generated and published as committed: never hand-edit; regenerate. `prepare.py` moves the two files one after another, not atomically as a pair.
- Run `.venv/bin/python -I pipeline/...`, never with cwd inside `data/` or `public/data` (untrusted input; rule 6). Put new helper scripts in `scripts/`.
- Do not delete or refetch `data/raw/`, `.cache/`, `.venv/` without asking: raw files are the only snapshot (O11) and have no checksums. Dependencies are pinned in `pipeline/requirements.txt`; do not change them unasked.
- The Overture release is pinned twice: `RELEASE` in `vectors.py` and the hardcoded `--release` default in `prepare.py` (passed to `vectors.py`). Bump both.
- `vectors.py` runs the `overturemaps` binary found next to `sys.executable`: run from the venv.
- A coastline that does not divide the AOI raises `ValueError` (inspect OSM continuity).
- A network rebuild (`prepare.py` without `--verify-only`) replaces committed data: run it only when asked.
- Never read `public/data/*.json`, `data/raw/`, `.cache/`, `dist/`; inspect `meta`, counts and schemas through a small script.

## Validation commands

```sh
.venv/bin/python -I pipeline/prepare.py --verify-only   # validates public/data (--output DIR for another dir)
npm run build                                           # tsc --noEmit && vite build; required if types or contract changed
```

Data diff report (after regenerating, rule 7): compare old (`git show HEAD:public/data/vectors.json`, piped into a throwaway Python script, never printed) with new and report feature counts per layer, `meta.footprintSources`, `meta.heightSources`, `meta.areaKinds`, `meta.overtureMatchedOSM` / `overtureOverlapSuppressed`, `bbox`/`bounds`, terrain `width`×`height`, `rangeMetres`, tile `sha256`, and IDs added/removed. No test runner or CI data check exists yet.
