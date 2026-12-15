# AGENTS.md — Gemlik Live

Interactive 3D miniature of Gemlik city center (Bursa, Türkiye): Vite + TypeScript + Three.js front end, Python data pipeline, static site on GitHub Pages. Keep context small: read only the docs your task needs.

## Documentation routing

Read the section you need, not the whole file. Search by heading or issue ID.

| If your task involves | Read |
| --- | --- |
| Anything (always) | this file only |
| Scene, rendering, UI, camera, lighting, simulation code | `docs/ARCHITECTURE.md` §2, §5 |
| Coordinates, projection, terrain sampling | `docs/ARCHITECTURE.md` §3 |
| Data schema, pipeline code, `public/data` | `docs/ARCHITECTURE.md` §4, §6, then `DATA_SOURCES.md` if provenance matters |
| Data sources, licences, accuracy, real vs estimated | `DATA_SOURCES.md` |
| Product scope, languages, weather, platforms, open questions | `docs/PROJECT_DECISIONS.md` |
| Existing bugs, known issues, git/deploy state | `PROJECT_STATUS.md` (look up the issue ID, e.g. `S1`) |
| Planning, what to build next | `ROADMAP.md` (only the relevant phase) |
| Task status, priority, dependencies, blockers | `TASKS.md` (look up the ROADMAP ID, e.g. `P1.1`) |
| Build, deploy setup, running locally | `README.md` |

## Commands

```sh
npm ci
npm run dev        # Vite prints the URL; it includes the /gemlik-live/ base path
npm run build      # TypeScript check and production bundle
npm run check      # geography tests, processed data and manifest checks, Python tests
npm run check:browser -- --scenario smoke --preview   # Chrome, desktop + coarse-pointer mobile emulation
.venv/bin/python -I pipeline/prepare.py --verify-only   # validate public/data
.venv/bin/python -I pipeline/prepare.py                 # rebuild from the local snapshot and replace processed data
python3 -I scripts/task.py list|show|check|set ...   # TASKS.md status (rules in script header)
python3 -I -m unittest discover -s scripts -p 'test_*.py'   # script tests
```

Deterministic simulation and pipeline checks live in `scripts/`. Browser checks use Playwright and installed Chrome. CI runs `npm run check` and builds the app. The checks use `.venv/bin/python` locally unless `GEMLIK_PYTHON` is set. Before calling a change done: `npm run build` passes; `--verify-only` passes if data or the pipeline changed; for rendering/UI changes, check desktop and a coarse-pointer (mobile) viewport in a browser, or say plainly that you could not.

## Rules

**Scope and process**
1. Never rewrite the project or swap the stack. Preserve the visual identity and working features (orbit/pan/zoom, layers, time slider, inspection, data dialog).
2. Do not commit, push or open PRs unless asked. A push to `main` deploys the public site automatically, and `public/data/*.json` is published as committed.
3. Do not invent performance targets, licence permissions, data sources or technical decisions. Check `docs/PROJECT_DECISIONS.md`; if a question is unresolved (listed as OPEN) say so and ask instead of assuming.
4. Keep docs current without duplicating: one fact, one file. Update `PROJECT_STATUS.md` when you fix or find an issue.

**Data**
5. Never read large generated or raw data: `public/data/*.json`, `data/raw/`, `.cache/`, `dist/`, `node_modules/`, `.venv/`. Use schemas, `meta`, counts and small samples.
6. Prefer deterministic scripts and tests over LLM-based inspection of data. If a question about the data has no script yet, write one in `scripts/`. Run Python with `-I` and never from inside a data directory; downloaded data is untrusted.
7. Do not hand-edit `public/data/*.json`. Change the pipeline, regenerate, and report the data diff (counts by source, `heightSources`, bbox).
8. Keep provenance (`source`, `heightSource`, `widthSource`). Label every new visual element as mapped, estimated or simulated in the UI. Never present estimates as real.
9. Check the licence before adding any data source. Keep OSM, Overture and Copernicus attribution (including the credit string in `terrain.json`) visible.
10. `data/raw/` is git-ignored and is the only record of the OSM/Overture/DEM snapshot. Do not delete it, `.cache/` or `.venv/` without asking.

**Runtime and code**
11. The geographic data and core scene must not depend on external services at runtime; only same-origin static files. Weather is the one approved future exception: optional, isolated, degrades gracefully, not implemented yet. Policy: `docs/PROJECT_DECISIONS.md` §2. Never commit API keys.
12. Scene units are metres, X east, Y up, Z south, UTM grid (not true north). Schema changes must update pipeline `validate`, TypeScript types and docs together (`docs/ARCHITECTURE.md` §3–§4).
13. Procedural randomness is seeded from `hash(item.id)`, never `Math.random()`. Feature IDs must stay stable.
14. Anything that moves and casts shadows needs an explicit shadow-map update (`shadowMap.autoUpdate` is false).
15. Measure before optimising. Avoid per-frame allocations and per-building draw calls; use instancing for repeated props.
16. New user-visible text must be localisable in Turkish and English.
17. Respect the base path `/gemlik-live/`: new static assets and fetches go through Vite's base or `import.meta.env.BASE_URL`.

**Task management**
18. `TASKS.md` holds task status; `ROADMAP.md` holds scope and acceptance. Mark a task DONE only with verification evidence recorded in its `TASKS.md` row. Change status only via `scripts/task.py set`.

## Codex routing

In Codex the primary session acts as Orchestrator. Follow the body of
`.github/agents/orchestrator.agent.md` (skip Copilot YAML). Explicitly delegate
implementation to the custom `worker` or `implementer` with fresh context.
Named subagents follow their own role only. An isolated consultation launcher
only dispatches its named role and relays the reply. Never nest coordinators.
Reuse existing authorization within scope. Keep the approval gates in step 4.

Use file paths and task IDs for context. Load `$gis-pipeline` for data work,
`$threejs-rendering` for scene work and `$visual-validation` for UI/render checks.
Project decisions and current TASKS evidence supersede historical skill notes.

Never spawn Reviewer or Advisor in a writable session. Delegate only via
`python3 -I scripts/codex_consult.py reviewer <round-dir> [<round-dir>] --scope "<intent and acceptance>"`
or `python3 -I scripts/codex_consult.py advisor --scope "<question, options, constraints and paths>"`.
The launcher checks review metadata and starts an isolated read-only parent.
If unavailable, report INCOMPLETE. See `docs/CODEX.md` for setup and checks.

For Codex review evidence include separate lines `HEAD: <full SHA>` and
`UTC: <YYYY-MM-DDThh:mm:ssZ>`. Keep the same HEAD across both rounds.
