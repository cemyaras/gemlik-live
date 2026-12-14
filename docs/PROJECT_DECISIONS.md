# PROJECT_DECISIONS.md — Gemlik Live

Single source of truth for product decisions. Recorded 2026-12-08 from the project owner's approval. Agents must not contradict an approved decision or invent one: anything not listed as approved is either derived (a fact that follows from an approved decision) or **OPEN** (section 3).

## 1. Approved decisions

| ID | Topic | Decision |
| --- | --- | --- |
| D1 | Geographic scope | Entire Gemlik city center. The approved incremental expansion includes D575, its Gemlik junction and connecting roads, and the Hisar Yalova Yolu Caddesi approach. See DATA_SOURCES.md §1 for the current extract and O1 for the full boundary. |
| D2 | Visual style | A balance between miniature aesthetics and realism. Refined 2026-12-09: visual target is "stylised realism" (see O2). Gemlik should look recognisably like the real Gemlik (real geography and architecture, detailed, aesthetic). Existing identity (palette, cut-section base, typography, orthographic atlas camera) is preserved unless a later decision changes it. Photo-realistic third-party 3D tiles are not used (runtime external services, section 2). |
| D3 | Platforms | Desktop and mobile web browsers. |
| D4 | Purpose | Personal, non-commercial, open-source project. |
| D5 | Building heights | Research alternative geographic data sources first, before relying on estimates or field surveys. Until a source is chosen, heights stay labelled "estimated". |
| D6 | Languages | Turkish and English. |
| D7 | Simulation | Simulated city activity combined with real weather and current local time. |
| D8 | Priority | Balance geographic accuracy and visual quality. Neither is sacrificed wholesale for the other. Refined 2026-12-09: visual quality is currently prioritised; geographic accuracy is not sacrificed. Estimated values must stay labelled as estimated (D5). |
| D9 | Deployment | GitHub Pages (static hosting). |
| D10 | Third-party asset licences (textures, models) | Recorded 2026-12-10: the owner accepts attribution-required licences CC BY and CC BY-SA for third-party assets. CC0 is not restricted by this answer (the owner did not state it explicitly). This acceptance does not clear CC BY-SA against the ODbL-derived OSM data (OPEN, O5), does not set a size budget (OPEN, O3/O10) and does not waive per-asset recording of source, licence, author and visible attribution (AGENTS.md rule 9). |

## 2. Policy: external services vs the offline principle

The earlier rule "no external services, works offline after load" conflicts with real weather (D7). Resolution:

1. **Geographic data and the core scene never depend on external services at runtime.** Terrain, buildings, roads, water, areas and the procedural simulation load only from same-origin static files and must render fully without any other network access.
2. **Weather is the only approved exception, and it is future work (not implemented).** If added, it must be an optional, isolated layer on top of a complete scene.
3. **Graceful degradation is mandatory.** If the weather source is unreachable, slow, rate-limited, returns invalid data or is blocked, the scene falls back to the existing weather-less rendering without blocking load, throwing visible errors or leaving partial state. Weather must never delay first render.
4. **Honest labelling.** Real weather is shown as real, with its source and fetch time; when unavailable the UI says so or shows nothing, never fabricated "real" conditions. Simulated activity stays labelled simulated.
5. **Privacy and secrets.** No API key may be committed. A static GitHub Pages client cannot keep a secret, so the provider choice (O8) must work without one or accept a public key by explicit decision.
6. The existing API-key-free and offline-tolerant behaviour of everything else is unchanged.

## 3. Open decisions (unresolved; do not assume an answer)

| ID | Question | Notes |
| --- | --- | --- |
| O1 | Exact boundary of "entire Gemlik city center" (bbox or polygon, sea and hinterland included?) | The full boundary remains open. The incremental D575 and Hisar expansion in D1 has its own extract boundary. |
| O2 | What "balance between miniature and realism" means in concrete terms | **Decided in principle 2026-12-09** as "stylised realism" (see D2, D8). The concrete checklist is still to be written from the reference set; no performance targets are implied. Approved visual work order: (1) reference set and light/atmosphere pass; (2) road/pavement design; (3) roof and facade variety; (4) sea and shoreline; (5) vegetation; (6) landmarks (hand-modelled, labelled); (7) textures/PBR only after O3/O10 and licences are settled. |
| O3 | Performance comparison profiles, supported browser/device matrix and performance targets | **Owner decision 2026-12-14 (P0.2).** Compare desktop Chrome (1440×900, DPR 1) and Chrome mobile emulation (390×844, DPR 2, coarse pointer) using frame time, load time, JS heap as a memory proxy, and download size. Numeric targets remain open. Physical-device testing is deferred. **Owner answer 2026-12-10 (download size only):** the first-load budget may be "a few MB" (birkaç MB). This is a provisional guideline, not an approved target; the exact figure is **OPEN** and must be fixed before any texture is added. The P0.3 baseline transfer sizes (local `vite preview` build, not the deployed site; see `docs/baseline/README.md`): desktop 400,419 B, mobile 337,835 B (`docs/baseline/desktop.json`, `mobile.json`). |
| O4 | Code licence for the public repository | The GitHub repository is public and currently has no LICENSE file. Compatibility with ODbL data redistribution (README states the combined extract is ODbL 1.0) and Copernicus terms must be reviewed. Nothing here grants or assumes any permission. |
| O5 | Acceptability of datasets whose licence restricts commercial use or redistribution | "Non-commercial" (D4) does not by itself settle open-source redistribution or share-alike compatibility. Decide per dataset after a licence check. **Owner answer 2026-12-10 (assets):** CC BY and CC BY-SA third-party textures/models are accepted (see D10). **OPEN:** whether CC BY-SA share-alike is compatible with the ODbL-derived OSM data and outputs must be checked per asset; no verdict yet. |
| O6 | Which building-height source to adopt after the D5 research, and whether manual tagging or field survey is an acceptable fallback | Research must finish first (ROADMAP P2.1). |
| O7 | Default language, language selection, and OSM place names | **Owner decision 2026-12-14.** Default to Turkish when the browser language is `tr` or a Turkish variant such as `tr-TR`. Default to English otherwise. Remember an explicit TR or EN choice across visits. Display OSM place names as supplied.
| O8 | Weather provider and scope: fields used, refresh interval, attribution, key handling, visual effects | Must satisfy section 2. Do not implement before decided. |
| O9 | Meaning of "current local time": Gemlik local time (Türkiye, UTC+3) or the viewer's device time, and whether the manual time slider and day cycle stay | The app currently starts at a fixed 14:00 and uses Türkiye time; existing controls are working features that should be preserved unless decided otherwise. |
| O10 | Data size and hosting budget on GitHub Pages | Hosting limits must be checked against current GitHub documentation; none are assumed here. **Owner answer 2026-12-10:** a first-load budget of "a few MB" may be used as a provisional guideline (see O3); the exact number is **OPEN**. GitHub Pages limits are still not checked. |
| O11 | How to archive `data/raw/` (OSM, Overture, DEM snapshots; git-ignored today) | Needed for reproducible rebuilds. |

## 4. Derived constraints (facts that follow from the decisions)

- GitHub Pages serves static files only: no server-side processing, no secret storage, no custom headers. All data is prebuilt by the pipeline and shipped in the repository build (workflow in `.github/workflows/deploy.yml`, base path in `vite.config.ts`; see README "Deploy to GitHub Pages").
- Entire city center (D1) is larger than the current monolithic-JSON, main-thread approach was designed for (see ARCHITECTURE.md "Scalability limits").
- All new user-visible text must be localisable in Turkish and English (D6). O7 defines language selection and handling of OSM place names.
- Mobile (D3) means the touch and coarse-pointer paths must be tested for every UI/rendering change.
