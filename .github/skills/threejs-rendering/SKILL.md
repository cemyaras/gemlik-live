---
name: threejs-rendering
description: Use when changing Three.js scene, rendering, lighting, sun/time-of-day, shadows, materials, instancing, camera, picking/inspection, layer visibility or per-frame code in src/ of Gemlik Live. Not for pipeline/data work.
---

# Three.js rendering in Gemlik Live

Read `AGENTS.md` rules 8, 12–15 and `docs/ARCHITECTURE.md` §2, §3, §5 first. This file only maps code and records codebase-specific recipes and traps.

## Where things live

| Concern | Location |
| --- | --- |
| Renderer, shadow map, camera, sun/ambient, `setHour`, picking, `tick` loop, `setLayer`, `dispose` | `src/scene.ts` (`createCity`) |
| Height sampler, `hash`/`random`, `triangulate`, `Triangles` batcher, `surface` draping | `src/geography.ts` (`getHeight`, `hash`, `random`, `Triangles`, `surface`) |
| Terrain, sea shader, areas, trees | `src/landscape.ts` (`landscape`, `vegetation`) |
| Walls/roofs chunks, rooftop props | `src/buildings.ts` (`architecture`) |
| Road ribbons, instanced cars, boats | `src/mobility.ts` (`streets`, `traffic`, `boats`) |

## Recipes

**New instanced prop layer** (model on `vegetation` / `traffic`)
1. Own function returning a `T.Group` (plus `update` if animated); one shared geometry/material, one `InstancedMesh` per part.
2. Per-feature variation: `random(hash(item.id))` (as in `architecture`, `buildings.ts:106`). Fixed seeds only for purely procedural sets (`vegetation` `random(140312)`, `traffic` `random(9231)`, `boats` `random(1144)`). Never `Math.random()`.
3. Place on terrain with the `Height` function passed in (AGENTS height rule), not a new sampler.
4. Add the group to the `scene.add(...)` call and the `layers` map in `scene.ts`; add or extend an entry in `layerDefs` in `src/main.ts` (one switch may map several keys); update the layer-key list in `docs/ARCHITECTURE.md` §2. Label mapped / estimated / simulated (rule 8), localisable text (rule 16).
5. Keep it inside `scene` so the `dispose` traversal frees geometry, materials and material textures. It does not free textures held in `ShaderMaterial` uniforms: dispose those by hand (as `land.uniforms.shore.value.dispose()`).

**Moving, shadow-casting things**
- Shadow map refresh and issue S1 (fixed in code: cars do not cast shadows; browser check pending): see ARCHITECTURE §5 and `PROJECT_STATUS.md`; request `renderer.shadowMap.needsUpdate` yourself and do not enable `autoUpdate` unmeasured (rule 15).
- `setMatrixAt` then `instanceMatrix.needsUpdate = true` once per frame (see `traffic`); reuse scratch objects, no per-frame allocation.

**Static geometry batched by chunk**
- Use `Triangles`; keep `userData.owners` aligned with triangle order. Picking in `scene.ts` reads `hit.faceIndex` and only raycasts meshes with `userData.owners` under `build.group`. New pickable things need their own owner mapping and an inspection stating provenance.

## Pitfalls

- Coordinates and grid convergence: ARCHITECTURE §3. Draped features must share the terrain `getHeight`; mind offsets in `surface`/`streets`.
- Moving instanced meshes need `frustumCulled = false` (`mobility.ts:209`) or they vanish.
- `sun.shadow.camera` is sized from `extent * 0.78` (`scene.ts:81-82`): props outside it cast no shadows.
- Night look = emissive walls (`build.walls.emissiveIntensity` in `setHour`, `scene.ts:215`); put time-dependent lighting in `setHour`, not `tick`.
- Rooftop props toggle by zoom (`build.roofDetails.visible = camera.zoom > 1.25`); camera is orthographic, so no fog/FOV assumptions.
- Do not change feature IDs or hash inputs: colours and roofs change.
- No runtime fetches beyond `src/dataset.ts` (rules 11, 17).

## Validate

1. `npm run build` (`tsc --noEmit && vite build`).
2. `npm run dev`, then check in a browser: desktop and a coarse-pointer/mobile viewport (orbit/pan/zoom, layers, time slider incl. paused, shadows, building inspection).
3. If you could not run the browser check, say so plainly; do not claim it passed.
