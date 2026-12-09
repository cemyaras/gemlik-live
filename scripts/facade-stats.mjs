#!/usr/bin/env node
// Deterministic counts of the estimated district typology and facade styles (src/buildings.ts), printed as counts only.
//   node scripts/facade-stats.mjs
// Bundles architecture() + getHeight() with esbuild (a Vite dependency), stubs the canvas the facade atlas draws on,
// runs it on public/data/vectors.json + terrain.json and prints shares. Nothing from the data files is echoed.
import { build } from "esbuild";
import { readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(tmpdir(), `facade-stats-${process.pid}.mjs`);
await build({
  stdin: {
    contents: 'export { architecture } from "./src/buildings"; export { getHeight } from "./src/geography";',
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: out,
  logLevel: "error",
  define: { "import.meta.env.VITE_EXPOSE_RENDERER_INFO": '"0"' },
});
const noop = new Proxy(function () {}, { get: () => noop, apply: () => noop, set: () => true });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => noop }) };
const { architecture, getHeight } = await import(pathToFileURL(out).href);
rmSync(out, { force: true });

const v = JSON.parse(readFileSync(path.join(root, "public/data/vectors.json"), "utf8"));
const t = JSON.parse(readFileSync(path.join(root, "public/data/terrain.json"), "utf8"));
const b = architecture(v.buildings, getHeight(t), { roads: v.roads, water: v.water, bounds: v.bounds });

const pct = (n, d) => `${n} (${((100 * n) / d).toFixed(1)}%)`;
const total = v.buildings.length;
const zoneCount = {};
for (const z of b.zones.values()) zoneCount[z] = (zoneCount[z] ?? 0) + 1;
const NAMES = ["0 plain", "1", "2", "3", "4", "5", "6 balcony", "7", "8 shutters", "9", "10 blank", "11 shop"];
console.log(`buildings with zone: ${b.zones.size} of ${total}`);
for (const [z, n] of Object.entries(zoneCount)) console.log(`zone ${z}: ${pct(n, b.zones.size)}`);
const sn = b.stats.styles.reduce((a, c) => a + c, 0);
b.stats.styles.forEach((n, i) => console.log(`style ${NAMES[i] ?? i}: ${pct(n, sn)}`));
const e = b.stats.edges;
const et = e.blank + e.shop + e.sea + e.own;
console.log(`outer wall edges > 2 m: ${et}`);
for (const k of Object.keys(e)) console.log(`edge ${k}: ${pct(e[k], et)}`);

// Close-up targets for browser-check.mjs: per zone, the building with most same-zone buildings within 45 m.
const mid = new Map(v.buildings.map((f) => {
  const xs = f.rings[0].map((p) => p[0]), zs = f.rings[0].map((p) => p[1]);
  return [f.id, [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2]];
}));
for (const z of Object.keys(zoneCount)) {
  const ids = [...b.zones].filter(([, k]) => k === z).map(([id]) => id);
  let best = ["", -1];
  for (const id of ids) {
    const [x, y] = mid.get(id);
    const n = ids.filter((o) => Math.hypot(mid.get(o)[0] - x, mid.get(o)[1] - y) < 45).length;
    if (n > best[1]) best = [id, n];
  }
  console.log(`cluster ${z}: ${best[0]} (${best[1]} same-zone within 45 m)`);
}
