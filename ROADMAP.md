# ROADMAP.md — Gemlik Live

Prioritised plan aligned with the approved decisions in `docs/PROJECT_DECISIONS.md` (D1–D9). Issue IDs (G, S, F, T) refer to `PROJECT_STATUS.md` §4; open questions (O1–O11) to `PROJECT_DECISIONS.md` §3. Task status is tracked in `TASKS.md`.

Principles: do not rewrite; preserve the visual identity and working features; keep provenance honest (mapped / estimated / simulated); measure before optimising; accuracy and visual quality are balanced (D8). **No performance target, licence permission, data source or technical approach is decided unless it is in PROJECT_DECISIONS.md.** Tasks that depend on an open decision say so under "Gate".

Phase order: P0 → P1 → P2 (research starts early, in parallel) → P3 → P4 → P5 → P6 → P7. Dependencies are noted per task.

## P0 — Foundations and decision gates

| # | Task | Gate / refs | Acceptance |
| --- | --- | --- | --- |
| P0.1 | Decide O1: exact boundary of "entire Gemlik city center" | O1 | Boundary recorded in PROJECT_DECISIONS.md; rough building/road counts and data volume estimated from it |
| P0.2 | Decide O3 inputs: supported browsers and devices, and what performance measurements will be used as targets | O3 | Targets (if any) recorded in PROJECT_DECISIONS.md by the owner, not assumed |
| P0.3 | Baseline measurements of the deployed build on desktop and mobile browsers: frame time, `renderer.info`, startup time, transfer size, memory; screenshots of canonical views (day, dusk, night, zoomed in) | F1–F5, T5 | Raw numbers and screenshots stored (e.g. `docs/baseline/`); no pass/fail thresholds invented |
| P0.4 | Repository licence decision and LICENSE file; review compatibility with ODbL redistribution of `public/data` and Copernicus terms | O4, T1 | LICENSE committed once the owner chooses; third-party notices complete |
| P0.5 | Archive strategy for `data/raw/` (and the future larger raw inputs) | O11, T1 | Documented, reproducible rebuild from archived inputs with checksums |
| P0.6 | Deterministic checks: `scripts/` with a data summary/diff script (counts by source, height sources, bbox, schema), unit tests for `geography.ts` helpers and pipeline helpers (`metres`, `elevation`, `waters`); add `--verify-only` and the tests to CI, and a pull-request trigger | T2, T6 | `npm run check` (or equivalent) runs locally and in CI; silent data changes become visible in review |
| P0.7 | Data manifest committed (counts, bbox, raw-file checksums, retrieval date, OSM/Overture release) and checked by the script | DATA_SOURCES §5 | Manifest mismatch fails the check |
| P0.8 | Housekeeping: delete the stale local branch `fix/github-pages-deploy` (ask first); consolidate redundant `.cache` copies (ask first) | T1, T7 | Done with owner approval |

## P1 — Correctness fixes and cheap foundations

Small, independent, each checked against the P0.3 screenshots.

| # | Task | Issue | Acceptance |
| --- | --- | --- | --- |
| P1.1 | Update the shadow map while cars move (throttled) or stop cars casting shadows | S1 | No frozen car shadows with the day cycle paused |
| P1.2 | Road width calibration: real defaults for `residential`, `living_street` and links; cap width by building clearance; width-aware shoulders; keep `widthSource: "estimated"` | G2 | Road-building overlap area drops from about 5,400 m² to near zero; hierarchy of main streets kept |
| P1.3 | Boats face their direction of travel, turn or loop instead of reversing | S2 | No stern-first travel |
| P1.4 | Cars do not teleport at way ends; headlights at night | S3 | No visible jumps |
| P1.5 | Exclude buildings, roads and paths from tree seeds | S4 | No tree intersects a footprint |
| P1.6 | Correct grid convergence for the compass and sun azimuth | G5 | Shadows and "N" align with true north |
| P1.7 | Footprint cleanup in the pipeline (tiny pieces and clipping slivers), counts logged in `meta` | G6 | No sliver buildings; removals reported |
| P1.8 | Carry OSM building type (`mosque`, `school`…) into `vectors.json` as data only | G9 | New field validated by the pipeline |
| P1.9 | Pipeline hardening: raw-input checksums, OSM snapshot info and retrieval timestamp in `meta`, explicit `--refresh` | T6 | Reproducible rebuild documented |
| P1.10 | i18n infrastructure for Turkish and English: externalise all user-visible strings (`index.html`, `main.ts`, `scene.ts`, dialog), `lang` attribute, language state | D6, T5, O7 | Strings live in one place per language; default-language behaviour per O7; Turkish translation pass can follow without code changes |

## P2 — Geographic data accuracy

| # | Task | Gate / refs | Acceptance |
| --- | --- | --- | --- |
| P2.1 | **Research alternative building-height sources** before relying on estimates or surveys (D5). Examine classes such as national/municipal data, satellite-derived or ML height products, DSM-minus-DTM, LiDAR, richer OSM/Overture attributes. For each candidate record: coverage of Gemlik, resolution and accuracy, licence and fitness for an open-source, non-commercial, redistributable project (O4, O5), reproducibility in the pipeline, attribution | G1, O5, O6 | Written comparison appended to `DATA_SOURCES.md` §6 with licence evidence and a small sample check; recommendation to the owner. No source adopted before the owner decides (O6) |
| P2.2 | Integrate the chosen height source (or keep labelled estimates where coverage is missing); height provenance per building stays visible | G1, O6 | `heightSources` in `meta` and the UI reflect the new mix; accuracy checked on a sample |
| P2.3 | Terrain: evaluate bare-earth or higher-resolution elevation data, subject to the licence rules; otherwise reduce DSM bias (shoreline cells, area under footprints); keep stated resolution honest | G3, G7, O5 | Documented error discussion; shoreline buildings at plausible heights |
| P2.4 | Bridges, culverts and canal/ditch from `bridge`, `layer`, `tunnel`, `waterway` | G4 | Bridges span the canal; culverts not drawn on the surface |
| P2.5 | Road attributes (`lanes`, `surface`, `maxspeed`, sidewalks, crossings) when present; list consumed tags | G2 | Tag list documented |
| P2.6 | Landmarks: data-driven from OSM types plus a small hand-authored overrides file, labelled as hand-modelled | G9 | Top landmarks recognisable; each labelled |
| P2.7 | Accuracy report script (footprint area, road length, height coverage by provenance) printed after each pipeline run | P0.6 | Table pasted into DATA_SOURCES.md on each rebuild |

## P3 — Scale to the entire city center (D1)

Depends on P0.1 (boundary) and P0.3 (baseline). Format and architecture decisions here are open and must be recorded in PROJECT_DECISIONS.md before implementation.

| # | Task | Refs | Acceptance |
| --- | --- | --- | --- |
| P3.1 | Pipeline for the full boundary: tiling of vector and terrain inputs, Overpass or equivalent for OSM at this size, multi-tile DEM, reconciliation QA of Overture against OSM at scale | T6, O1 | Unattended full rebuild; QA report |
| P3.2 | Data delivery design within GitHub Pages limits (check current GitHub limits; budget in O10): tile manifest, compact/binary encoding, compression | O10, F4, F5 | Size budget agreed and recorded; measured sizes |
| P3.3 | Runtime streaming of tiles with spatial index, culling and LOD for distant buildings | F4 | Navigation over the full area without loading everything up front |
| P3.4 | Mesh generation off the main thread or incrementally, with a progress indicator | F4 | No long blocking task at startup (measured, per P0.2 targets if any) |
| P3.5 | Origin and precision strategy for a larger area | ARCHITECTURE §3 | No jitter at the farthest point |
| P3.6 | Update the locator mini-map, layer UI and inspection for the larger area | – | Works at full scale |

## P4 — Performance and mobile (D3)

Targets come from the owner (O3); until then only measure and compare against the P0.3 baseline.

| # | Task | Issue | Acceptance |
| --- | --- | --- | --- |
| P4.1 | Render on demand when idle; pause timers in hidden tabs | F1 | Near-zero GPU use when idle |
| P4.2 | Quality tiers for pixel ratio, MSAA, shadow resolution and shadow type by device class; optional performance mode | F2 | Compared with baseline on the reference devices chosen in P0.2 |
| P4.3 | Safari/iOS and Android pass: canvas `filter` fallback, `dvh`, dialog, WebGL context loss, clear unsupported-device message | F3 | Verified on real devices |
| P4.4 | Instance boats and other repeated props; reduce draw calls | S2, F2 | Draw calls compared with baseline |
| P4.5 | Code-split dialog and icons; compression on the host | F5 | Transfer size compared with baseline |

## P5 — Visual quality: miniature meets realism (D2, D8)

Needs the concrete criteria from O2 first.

| # | Task | Issue | Acceptance |
| --- | --- | --- | --- |
| P5.1 | Roof variety (hip, shed, pyramidal), honour `roof:shape`, terrace buildings on slopes | S6, G3 | Less repetition at skyline level |
| P5.2 | Facade variety and ground-floor storefronts keyed by building type and street class, within the existing palette | – | No per-building draw calls added |
| P5.3 | Night: window-lit probability per building, street lamps, car headlights, moon/stars | S5 | Richer night look, measured against baseline |
| P5.4 | Water polish: foam, wakes, style for the inland polygons | S7 | Identity preserved |
| P5.5 | Landmark modelling quality pass (domes, minarets, pier) | G9, P2.6 | Reviewed by the owner |

## P6 — Living city: real time, weather, simulation (D7)

| # | Task | Gate / refs | Acceptance |
| --- | --- | --- | --- |
| P6.1 | Start at the real current time; define time source and controls | O9 | Behaviour matches O9; manual slider and day cycle kept unless the owner decides otherwise; sun date handling documented |
| P6.2 | Road graph from OSM (junctions, one-ways, turns); cars follow it; activity varies with local time | S3 | No teleporting; time-of-day variation visible; labelled simulated |
| P6.3 | Boats and ferries on plausible routes using static data only | – | Labelled simulated |
| P6.4 | Pedestrians on footways and pedestrian areas (instanced) | – | Labelled simulated |
| P6.5 | **Weather research and design (no implementation yet):** provider options (licence, CORS, key requirement, rate limits, attribution, availability), fields used, refresh, visual effects, and the module boundary required by `PROJECT_DECISIONS.md` §2 | O8 | Options and recommendation written down; owner decision recorded |
| P6.6 | Weather integration after P6.5 and O8: optional isolated module, timeout and fallback to the weather-less scene, "real vs unavailable" labelling, no committed keys | O8, PROJECT_DECISIONS §2 | Scene identical to today when the source is blocked or offline; first render never waits on weather |

## P7 — Product and project polish

| # | Task | Refs | Acceptance |
| --- | --- | --- | --- |
| P7.1 | Turkish translation review, Turkish place-name handling, language switcher per O7 | D6, O7 | Full UI in both languages |
| P7.2 | Accessibility: `prefers-reduced-motion`, keyboard-accessible inspection, focus states, contrast | T5 | Reviewed against the owner's accessibility expectations (not yet defined) |
| P7.3 | Richer inspection card (type, provenance, link to the OSM object) | – | Shows real data where available |
| P7.4 | Type and UI-coupling cleanup (casts, unused API, dialog indexing) | T3, T4 | `tsc` strict clean without the casts |
| P7.5 | Contributor docs for the open-source repository (README updates, how to rebuild data, how to deploy), kept consistent with AGENTS.md | D4 | A new contributor can build, validate and deploy from the docs |

## Suggested order

P0 decisions and baseline → P1.1, P1.2, P1.6, P1.7, P1.10 (quick visible wins plus i18n foundation) → P2.1 research in parallel with P1 → P3 (scale) → P4 → P2.2–P2.7 as sources are chosen → P5 → P6 → P7.
