# TASKS.md — Gemlik Live

Single source of truth for task **status** only. Scope and acceptance live in `ROADMAP.md`: the acceptance criterion of a task is the ROADMAP row with the same ID. Issue IDs (S, G, F, T) are in `PROJECT_STATUS.md` §4; open decisions (O1–O11) are in `docs/PROJECT_DECISIONS.md` §3, the source of their OPEN status.

**Priority** is derived only from ROADMAP: the phase (P0 highest … P7 lowest, per "Phase order") plus `early` for tasks named in ROADMAP "Suggested order" as early (P1.1, P1.2, P1.6, P1.7, P1.10, and P2.1 as research in parallel with P1). No other ranking is implied.

**Depends on** lists only dependencies ROADMAP states: task IDs in Gate/refs or acceptance, and phase-level prose (P1 intro → P0.3; P3 intro → P0.1, P0.3; P4 intro → P0.3 baseline). `(soft)` marks a dependency ROADMAP treats as a check or "if any", not a hard prerequisite. "Depends on" is ordering only: a `TODO` row may have unfinished dependencies. References to issues are not dependencies. Decision gates are expressed as BLOCKED.

## Statuses

| Status | Meaning |
| --- | --- |
| `TODO` | Not started; unfinished hard dependencies are checked at task start (see BLOCKED rule). |
| `IN_PROGRESS` | An agent is implementing it. |
| `IN_REVIEW` | Implementation handed to Reviewer (or owner) and awaiting verdict. |
| `DONE` | Finished and verified; evidence is recorded in the row. |
| `BLOCKED` | Cannot proceed; the row names the blocker. |

Transitions: `TODO → IN_PROGRESS → IN_REVIEW → DONE`; `IN_REVIEW → IN_PROGRESS` on review findings; `IN_PROGRESS → DONE` only when no review was required; any → `BLOCKED` with a reason; `BLOCKED → TODO / IN_PROGRESS` once the blocker is resolved.

**DONE rule:** only with verification evidence in the row: the validation commands from AGENTS.md "Commands" that apply, run and passing; the Reviewer verdict if a review was required; and the ROADMAP acceptance criterion met. Never DONE on a claim alone.

**BLOCKED rule:** the row must name the blocker: an OPEN decision ID from `docs/PROJECT_DECISIONS.md` §3, an unfinished dependency, or pending owner approval. At task start the Orchestrator checks dependencies: if any non-soft dependency is not DONE, set BLOCKED naming it (or ask the owner to proceed) instead of IN_PROGRESS; soft dependencies never block. Initial BLOCKED rows are decision gates only: ROADMAP gates the task, in its row or its phase intro (e.g. ROADMAP:53, :78), on a decision that is OPEN.

## How to update

The Orchestrator decides status changes and delegates the edit to Worker, which changes only the Status and Evidence columns: at task start (`IN_PROGRESS`, or `BLOCKED` with reason), at hand-off to Reviewer (`IN_REVIEW`), and at completion (`DONE` with evidence). Evidence format, one line: `build ✓ 2026-12-09; verify-only n/a; review APPROVE; acceptance met: <how>`. Append evidence; do not overwrite existing blocker/notes. When a blocker clears, change the status and keep a short note.

## Tasks

| ID | Status | Priority | Depends on | Evidence / notes |
| --- | --- | --- | --- | --- |
| P0.1 | TODO | P0 | – | |
| P0.2 | DONE | P0 | – | Owner decision 2026-12-14 (O3): compare desktop Chrome 1440×900 DPR 1 and Chrome mobile emulation 390×844 DPR 2 with coarse pointer. Compare frame time, load time, memory (JS heap proxy) and download size. Numeric targets are open and physical-device testing is deferred. |
| P0.3 | DONE | P0 | – | baseline measurements started 2026-12-09; local preview build, software GL; Raw numbers + screenshots in docs/baseline/ (desktop 1440x900 and mobile 390x844 emulated, Chrome 158, local vite preview build, NOT the deployed site; software rendering SwiftShader, so frame time/memory not representative of real GPU); startup, transfer, heap, frame time, renderer.info (calls/triangles/geometries/textures via opt-in VITE_EXPOSE_RENDERER_INFO hook, absent from normal build); screenshots day/dusk/night/zoomed; no thresholds invented; artifacts .harness/artifacts/P0.3-BASELINE-20261209T121004Z/round-1,round-2; no independent Reviewer. Not measured: real GPU, iOS Safari, Android, throttled network. |
| P0.4 | TODO | P0 | – | Owner chooses licence |
| P0.5 | TODO | P0 | – | |
| P0.6 | TODO | P0 | – | |
| P0.7 | TODO | P0 | – | |
| P0.8 | TODO | P0 | – | Ask owner before deleting anything |
| P1.1 | DONE | P1 early | P0.3 (soft) | Owner chose option B (cars stop casting shadows) 2026-12-09; build ✓ 2026-12-09; browser check pending; Owner chose option B (cars stop casting shadows) 2026-12-09; 71d8e95 removes car castShadow; build ✓; Reviewer APPROVE-WITH-GAPS (.harness/artifacts/P1.1-BROWSER-20261209T113000Z/round-1 and P1.1-VERIFY-20261209T112000Z/round-1): desktop+mobile browser check passed on preview, pre-fix control ghost ratio 0.471/0.228 vs fixed 0.038/0.049 (pixel check is heuristic), smoke + same-origin ✓, 0 console errors. Not verified: iOS Safari, real GPU, other hours, 1280×720. |
| P1.2 | DONE | P1 early | P0.3 (soft) | road width calibration started 2026-12-09; Road-building overlap (scripts/road_building_overlap.py) 5,628 -> 364 m² road-only (10,793 -> 637 m² with shoulders); secondary 9 / tertiary 6.8 m kept; ids identical, vectors.json deterministic (2 runs same sha256); verify-only + build + smoke ✓; Reviewer APPROVE-WITH-GAPS (round 1-2), round-3 fixes (pedestrian floor, clearance histogram) not re-reviewed; artifacts .harness/artifacts/P1.2-20261209T140000Z/round-1..3. Open: visual check of narrow streets/cars not done (SwiftShader policy), residential median 2.1 m mostly at floor, residential<service inversion, 'near zero' = 94% reduction awaiting owner acceptance; Reopened for current-tree validation and narrow-road car body overhang (straight 2 m segment).; Owner accepted 93.5% unique road-only overlap reduction (5607.8 to 364.4 m², 10710.2 to 637.4 m² with old/current shoulders). Current data validation and round-3 pedestrian floor and histogram reproduced. Narrow-car clearance corrected, 8 Node and 18 Python tests, build, Chrome 158 Apple M3 desktop/mobile closeup and smoke passed. Review and measurement artifacts .harness/artifacts/P1.2-20261212T215045Z/round-1.; Historical pending browser and owner items above are superseded and closed. Round 1 follow-up for hypothetical mapped roads too narrow for a car.; Round 1 follow-up excludes roads below the 1.275 m minimum car body width and tests the boundary. Final code passed 11 Node tests and build. Final Chrome 158 Apple M3 desktop and coarse mobile road closeups passed with zero warnings. Cumulative review evidence: .harness/artifacts/P1.2-20261212T215045Z/round-2.; Reviewer APPROVE round 2 (.harness/artifacts/P1.2-20261212T215045Z/round-2). 11 Node tests, build, verify-only and desktop/mobile checks passed. Owner accepted 93.5% unique road-only overlap reduction. Median width hierarchy preserved: secondary 9 m, tertiary 6.8 m, residential 2.1 m. |
| P1.3 | DONE | P1 | P0.3 (soft) | Boat-loop checks passed for bow alignment and swept-hull clearance; desktop pier capture checked; Round 2 reviewer APPROVE (.harness/artifacts/CITY-20261213T185401Z/round-2); build passed; preview smoke timed out |
| P1.4 | DONE | P1 | P0.3 (soft) | Traffic motion and width checks passed; aligned continuations and endpoint fades verified numerically; headlights checked in desktop and emulated mobile night captures; Round 2 reviewer APPROVE (.harness/artifacts/CITY-20261213T185401Z/round-2); build passed; preview smoke timed out |
| P1.5 | DONE | P1 | P0.3 (soft) | Tree clearance checks passed with zero overlaps across 3,566 trees; desktop tree capture checked; Round 2 reviewer APPROVE (.harness/artifacts/CITY-20261213T185401Z/round-2); build passed; preview smoke timed out |
| P1.6 | DONE | P1 early | P0.3 (soft) | grid convergence for compass and sun azimuth started 2026-12-09; gridConvergence(lon,lat) in src/geography.ts; γ=+1.397° at origin (TS 1.397319° vs pyproj 1.397323°, scripts/grid_convergence.py PASS); sun azimuth rotated into grid axes, orientNorth() aligns to true meridian; build ✓; smoke ✓ desktop+mobile; artifacts .harness/artifacts/P1.6-20261209T153000Z/round-1; no independent Reviewer. Not verified: shadow/N alignment visually in a browser (SwiftShader policy); convergence variation across area (~0.003°) ignored; home view still grid-aligned |
| P1.7 | DONE | P1 early | P0.3 (soft) | Measuring footprint area, thinness and study-area boundary contact before pipeline cleanup.; Python suite 21/21 and data verification passed; seven OSM slivers removed, retained attributes unchanged; stricter duplicate rule preserved the regenerated output; Round 2 reviewer APPROVE (.harness/artifacts/CITY-20261213T185401Z/round-2); build passed; preview smoke timed out |
| P1.8 | TODO | P1 | P0.3 (soft) | |
| P1.9 | TODO | P1 | P0.3 (soft) | |
| P1.10 | DONE | P1 early | P0.3 (soft) | Default-language behaviour needs owner input (O7 OPEN, `PROJECT_DECISIONS.md:40`); do not decide unilaterally; not a gate column in ROADMAP; Owner resolved O7 on 2026-12-14. See docs/PROJECT_DECISIONS.md.; Production build and language checks passed. Native Chrome verified Turkish and English browser defaults, translated UI and original OSM names. Reviewer APPROVE: .harness/artifacts/PERF-20261214T075722Z/round-2 |
| P2.1 | IN_PROGRESS | P2 early | – | Research; no source adopted before O6; Research started with a reproducible local building-height source and terrain sample check. |
| P2.2 | BLOCKED | P2 | P2.1 | Blocked by O6 (OPEN, `PROJECT_DECISIONS.md:39`); ROADMAP:44 |
| P2.3 | TODO | P2 | – | Licence rules apply (O5 OPEN, `PROJECT_DECISIONS.md:38`) |
| P2.4 | DONE | P2 | – | Bridge and ribbon tests passed; data verification and coverage audit passed; D575 clearance about 4.90 m in the model; D575 and Karsak checked on desktop and emulated mobile; Round 2 reviewer APPROVE (.harness/artifacts/CITY-20261213T185401Z/round-2); build passed; preview smoke timed out |
| P2.5 | TODO | P2 | – | |
| P2.6 | TODO | P2 | – | |
| P2.7 | TODO | P2 | P0.6 | ROADMAP:49 |
| P3.1 | BLOCKED | P3 | P0.1, P0.3 | Blocked by O1 (OPEN, `PROJECT_DECISIONS.md:34`); ROADMAP:57 |
| P3.2 | BLOCKED | P3 | P0.1, P0.3 | Blocked by O10 (OPEN, `PROJECT_DECISIONS.md:43`); ROADMAP:58 |
| P3.3 | BLOCKED | P3 | P0.1, P0.3 | Blocked by O1 (OPEN, `PROJECT_DECISIONS.md:34`); ROADMAP:53 |
| P3.4 | BLOCKED | P3 | P0.1, P0.2 (soft), P0.3 | Blocked by O1 (OPEN, `PROJECT_DECISIONS.md:34`); ROADMAP:53; P0.2 per ROADMAP:60 "if any" |
| P3.5 | BLOCKED | P3 | P0.1, P0.3 | Blocked by O1 (OPEN, `PROJECT_DECISIONS.md:34`); ROADMAP:53 |
| P3.6 | BLOCKED | P3 | P0.1, P0.3 | Blocked by O1 (OPEN, `PROJECT_DECISIONS.md:34`); ROADMAP:53 |
| P4.1 | DONE | P4 | P0.3 | Targets from owner (O3 OPEN); only measure and compare; Production build passed. Native Chrome desktop and emulated mobile dropped from 60 idle renders to zero over about 0.5 s and zoom woke one frame. Native same-window tab switch held frame and day-cycle time for 600 ms and both resumed on return. Reviewer APPROVE: .harness/artifacts/PERF-20261214T075722Z/round-2 |
| P4.2 | DONE | P4 | P0.2, P0.3 | ROADMAP:71; Production build passed. Native Chrome compared both O3 profiles. Coarse-pointer mobile canvas width fell from 682 to 585 px and MSAA was disabled. Frame, ready, JS heap and transfer samples recorded in PROJECT_STATUS.md. Reviewer APPROVE: .harness/artifacts/PERF-20261214T075722Z/round-2 |
| P4.3 | TODO | P4 | P0.3 | |
| P4.4 | DONE | P4 | P0.3 | Production build and boat loop checks passed. Twelve moving boats share three instanced draw calls. Native Chrome scene draw calls fell from 384 to 351 on desktop and 370 to 343 on emulated mobile. Reviewer APPROVE: .harness/artifacts/PERF-20261214T075722Z/round-2 |
| P4.5 | TODO | P4 | P0.3 | |
| P5.1 | BLOCKED | P5 | – | Blocked by O2 (OPEN, `PROJECT_DECISIONS.md:35`); ROADMAP:78 |
| P5.2 | BLOCKED | P5 | – | Blocked by O2 (`PROJECT_DECISIONS.md:35`); ROADMAP:78 |
| P5.3 | BLOCKED | P5 | P0.3 | Blocked by O2 (`PROJECT_DECISIONS.md:35`); ROADMAP:78, :84 |
| P5.4 | BLOCKED | P5 | – | Blocked by O2 (`PROJECT_DECISIONS.md:35`); ROADMAP:78 |
| P5.5 | BLOCKED | P5 | P2.6 | Blocked by O2 (`PROJECT_DECISIONS.md:35`); ROADMAP:78, :86 |
| P6.1 | BLOCKED | P6 | – | Blocked by O9 (OPEN, `PROJECT_DECISIONS.md:42`); ROADMAP:92 |
| P6.2 | IN_PROGRESS | P6 | – | |
| P6.3 | IN_PROGRESS | P6 | – | |
| P6.4 | IN_PROGRESS | P6 | – | |
| P6.5 | TODO | P6 | – | Research and design only; outcome feeds O8 |
| P6.6 | BLOCKED | P6 | P6.5 | Blocked by O8 (OPEN, `PROJECT_DECISIONS.md:41`); ROADMAP:97 |
| P7.1 | DONE | P7 | – | Switcher per O7 (OPEN, `PROJECT_DECISIONS.md:40`); not a gate column in ROADMAP; Owner resolved O7 on 2026-12-14. See docs/PROJECT_DECISIONS.md.; Production build passed. Native Chrome verified TR and EN switching, saved selection after reload and no horizontal overflow at 320, 721, 768 and 800 px in either locale. Reviewer APPROVE: .harness/artifacts/PERF-20261214T075722Z/round-2 |
| P7.2 | TODO | P7 | – | |
| P7.3 | TODO | P7 | – | |
| P7.4 | TODO | P7 | – | |
| P7.5 | TODO | P7 | – | |
