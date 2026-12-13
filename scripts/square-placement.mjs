#!/usr/bin/env node
// Deterministic placement check of the estimated square furniture (src/square-furniture.ts); prints counts and ids only.
//   node scripts/square-placement.mjs
// Builds the furniture group, takes every instance's footprint (oriented box from its matrix) and tests it against
// building footprints, carriageways (road polyline within width/2) and water polygons, plus terrain relief under long
// parts (floating/buried on slopes). Instances within 12 m of the clock tower are the roundabout itself and are not
// tested against roads. Nothing from the data files is echoed beyond feature ids.
import { build } from "esbuild";
import { readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(tmpdir(), `square-placement-${process.pid}.mjs`);
await build({
  stdin: {
    contents:
      'export { squareFurniture } from "./src/square-furniture"; export { marketDetails, marketStats } from "./src/market"; export { waterfrontDetails, waterfrontStats } from "./src/waterfront"; export { getHeight } from "./src/geography"; export { CLOCK_TOWER } from "./src/landmarks";',
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: out,
  logLevel: "error",
});
const { squareFurniture, marketDetails, marketStats, waterfrontDetails, waterfrontStats, getHeight, CLOCK_TOWER } = await import(pathToFileURL(out).href);
rmSync(out, { force: true });

const v = JSON.parse(readFileSync(path.join(root, "public/data/vectors.json"), "utf8"));
const t = JSON.parse(readFileSync(path.join(root, "public/data/terrain.json"), "utf8"));
const height = getHeight(t);
// --market checks src/market.ts instead: free-standing props only (building-attached eaves/oriels/awnings/vaults are
// intentionally on facades and skipped), plus the paving tile count and the props the generator itself rejected.
const market = process.argv.includes("--market");
// --waterfront checks src/waterfront.ts: the pier, mole rocks, moored ferry / boats and quay-edge rocks are flagged as
// intended sea items (group.userData.seaOk) and are exempt from the sea test only; building / carriageway tests apply
// to everything. Building-attached awnings, balcony slabs and roof tanks sit on facades / roofs: footprint overlap
// with their own building is intended, so they are tested for carriageway and sea only (they come first in `limit`).
const waterfront = process.argv.includes("--waterfront");
const group = waterfront
  ? waterfrontDetails(v.buildings, v.roads, v.areas, v.water, v.bounds, height)
  : market
    ? marketDetails(v.buildings, v.roads, height)
    : squareFurniture(height, v.roads);

const inRing = (x, z, ring) => {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
};
const segDist = (x, z, [ax, az], [bx, bz]) => {
  const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz;
  const s = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l)) : 0;
  return Math.hypot(x - ax - s * dx, z - az - s * dz);
};
const bb = (rings) => {
  const r = rings[0];
  return [Math.min(...r.map((p) => p[0])), Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[0])), Math.max(...r.map((p) => p[1]))];
};
const bld = v.buildings.map((b) => ({ id: b.id, rings: b.rings, box: bb(b.rings) }));
const wat = v.water.map((w) => ({ id: w.id, rings: w.rings, box: bb(w.rings) }));
const carriage = v.roads.filter((r) => !["footway", "path", "pedestrian", "steps", "cycleway"].includes(r.kind));
const hit = (list, x, z) => list.find((o) => x >= o.box[0] && x <= o.box[2] && z >= o.box[1] && z <= o.box[3] && inRing(x, z, o.rings[0]) && !o.rings.slice(1).some((h) => inRing(x, z, h)));

const names = waterfront ? ["box", "cyl", "rock", "pyramid", "crown"] : ["box", "cyl", "sphere", "cone", "pyramid"];
const viol = { building: new Map(), road: new Map(), sea: new Map() };
const relief = [];
const m = { e: null };
let total = 0;
const flagCount = [0, 0, 0];
group.children.forEach((mesh, mi) => {
  if (!mesh.instanceMatrix) return; // paving decal mesh
  const e = mesh.instanceMatrix.array;
  const limit = market ? marketStats.free[mi] : mesh.count;
  for (let i = 0; i < limit; i++) {
    total++;
    const flag = waterfront ? group.userData.seaOk[mi][i] : 0; // 1 = intended sea item, 2 = building-attached
    flagCount[flag]++;
    const a = e.subarray(i * 16, i * 16 + 16);
    // Footprint corners (and centre) of the unit box in xz; row-major from column-major matrix.
    const pts = [[0, 0]];
    for (const sx of [-0.5, 0.5]) for (const sz of [-0.5, 0.5]) pts.push([sx, sz]);
    const world = pts.map(([px, pz]) => [a[0] * px + a[8] * pz + a[12], a[2] * px + a[10] * pz + a[14]]);
    const [cx, cz] = world[0];
    const tag = `${names[mi]}#${i}@${cx.toFixed(0)},${cz.toFixed(0)}`;
    // Market spheres are tree crowns: they may overhang lanes/facades (the trunk cylinder is what is checked), so only sea is tested.
    const canopy = market && names[mi] === "sphere";
    const nearTower = Math.hypot(cx - CLOCK_TOWER.x, cz - CLOCK_TOWER.z) < 12;
    for (const [x, z] of canopy || flag === 2 ? [] : world) {
      const b = hit(bld, x, z);
      if (b) { viol.building.set(tag, b.id); break; }
    }
    for (const [x, z] of flag === 1 ? [] : world) {
      const w = hit(wat, x, z);
      if (w) { viol.sea.set(tag, w.id); break; }
    }
    if (!nearTower && !canopy)
      for (const [x, z] of world) {
        const r = carriage.find((r) => r.path.some((p, k) => k && segDist(x, z, r.path[k - 1], p) < r.width / 2 - 0.2));
        if (r) { viol.road.set(tag, r.id); break; }
      }
    const ext = Math.max(...world.map(([x, z]) => Math.hypot(x - cx, z - cz))) * 2;
    if (ext > 5 && !canopy) {
      const hs = world.map(([x, z]) => height(x, z));
      const rel = Math.max(...hs) - Math.min(...hs);
      if (rel > 0.4) relief.push(`${tag} ${rel.toFixed(2)}m`);
    }
  }
});
console.log(`instances checked: ${total}`);
if (waterfront) {
  const tris = group.children.reduce((s, c) => s + (c.geometry.index ? c.geometry.index.count : c.geometry.attributes.position.count) / 3 * (c.instanceMatrix ? c.count : 1), 0);
  console.log(`waterfront: placed ${waterfrontStats.placed}, rejected by generator ${waterfrontStats.rejected}, paving tiles ${waterfrontStats.tiles}, pier/mole items ${waterfrontStats.pier}, planting islands ${waterfrontStats.islands}`);
  console.log(`  instances per mesh (${names.join(", ")}): ${group.children.filter((c) => c.instanceMatrix).map((c) => c.count).join(", ")}`);
  console.log(`  intended sea items (sea test exempt): ${flagCount[1]}, building-attached (building test exempt): ${flagCount[2]}, draw calls: ${group.children.length}, triangles: ${Math.round(tris)}`);
}
if (market) console.log(`market: placed ${marketStats.placed}, rejected by generator ${marketStats.rejected}, paving tiles ${marketStats.tiles}`);
for (const k of Object.keys(viol)) {
  console.log(`${k} violations: ${viol[k].size}`);
  for (const [tag, id] of viol[k]) console.log(`  ${tag} -> ${id}`);
}
console.log(`long parts (>5 m) with terrain relief > 0.4 m under footprint: ${relief.length}`);
for (const r of relief) console.log(`  ${r}`);
