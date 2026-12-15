// Run with node --test scripts/bridge-profile-check.mjs.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { build } from "esbuild";

const { outputFiles } = await build({
  stdin: {
    contents: `export { buildRoadProfiles, isBridge, surfaceWaterway, waterwayMesh } from "./src/bridges";
      export { getHeight, Triangles } from "./src/geography";
      export { inlandWaterSurface } from "./src/landscape";
      export { asphaltOffset } from "./src/road-surface";
      export { streets, traffic } from "./src/mobility";`,
    resolveDir: fileURLToPath(new URL("..", import.meta.url)),
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
});
const {
  buildRoadProfiles, getHeight, isBridge, surfaceWaterway, waterwayMesh, streets, traffic,
  inlandWaterSurface, Triangles, asphaltOffset,
} = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`);

const ground = () => 0;
const flatTerrain = { x0: -25, z0: -25, dx: 50, dz: 50, width: 2, height: 2, elevations: [0, 0, 0, 0] };
const road = (id, path, tags = {}) => ({ id, path, kind: "residential", width: 6, ...tags });
const bridge = (id, path) => road(id, path, { bridge: "yes", layer: 1 });
const lineLength = (path) => path.slice(1).reduce(
  (sum, p, i) => sum + Math.hypot(p[0] - path[i][0], p[1] - path[i][1]), 0,
);
function station(path, [x, z]) {
  let bestDistance = Infinity;
  let bestStation = 0;
  let travelled = 0;
  for (let i = 1; i < path.length; i++) {
    const [a, b] = path[i - 1], [c, d] = path[i];
    const dx = c - a, dz = d - b, l2 = dx * dx + dz * dz;
    if (!l2) continue;
    const length = Math.sqrt(l2);
    const f = Math.max(0, Math.min(1, ((x - a) * dx + (z - b) * dz) / l2));
    const distance = Math.hypot(x - a - f * dx, z - b - f * dz);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestStation = travelled + f * length;
    }
    travelled += length;
  }
  return bestStation;
}

test("a grade-separated crossing stays clear and its connected approach meets the deck", () => {
  const upper = bridge("upper", [[-25, 0], [25, 0]]);
  const lower = road("lower", [[0, -80], [0, 80]]);
  const ramp = road("ramp", [[25, 0], [40, 5], [75, 5]]);
  const profiles = buildRoadProfiles([upper, lower, ramp], [], ground);
  const deck = profiles.get("upper");
  assert.ok(deck.sample(25) - deck.depth > 4.5);
  assert.equal(profiles.has("lower"), false);
  assert.equal(deck.sample(50), profiles.get("ramp").sample(0));
  assert.equal(profiles.get("ramp").sample(lineLength(ramp.path)), 0);
});

test("bridge clearance spans the entire mapped wet interval with or without a centerline", () => {
  const upper = bridge("upper", [[0, 0], [100, 0]]);
  const ditch = { id: "ditch", kind: "ditch", path: [[50, -10], [50, 10]] };
  const polygon = { id: "water", rings: [[[15, -8], [85, -8], [85, 8], [15, 8], [15, -8]]] };
  const sideWater = { id: "side", rings: [[[15, 1], [85, 1], [85, 8], [15, 8], [15, 1]]] };
  for (const area of [polygon, sideWater])
    for (const lines of [[], [ditch]]) {
      const profile = buildRoadProfiles([upper], lines, ground, [area]).get(upper.id);
      for (let distance = 15; distance <= 85; distance += 0.25)
        assert.ok(profile.sample(distance) + 0.43 - profile.depth - 0.18 >= 0.38,
          `Under-deck clearance at ${distance} m over ${area.id}`);
      assert.ok(profile.sample(0) < profile.sample(15));
      assert.ok(profile.sample(100) < profile.sample(85));
    }
});

test("water ribbons skip culverts, inherited underground layers and mapped polygons", () => {
  const ditch = { id: "ditch", kind: "ditch", path: [[-5, 0], [5, 0]] };
  const culvert = { ...ditch, id: "culvert", tunnel: "culvert" };
  const underground = { ...ditch, id: "underground", layer: -1 };
  const existing = { rings: [[[-9, -3], [9, -3], [9, 3], [-9, 3], [-9, -3]]] };
  assert.ok(waterwayMesh([ditch], [], flatTerrain, ground).geometry.attributes.position.count > 0);
  assert.equal(waterwayMesh([culvert, underground], [], flatTerrain, ground).geometry.attributes.position.count, 0);
  assert.equal(waterwayMesh([ditch], [existing], flatTerrain, ground).geometry.attributes.position.count, 0);
});

test("a surface ribbon crossing a DEM ridge remains above both terrain triangles", () => {
  const terrain = { ...flatTerrain, elevations: [0, 20, 25, 0] };
  const height = getHeight(terrain);
  const water = { id: "ridge", kind: "stream", path: [[-20, 1], [20, 1]] };
  const pos = waterwayMesh([water], [], terrain, height).geometry.attributes.position;
  let area = 0;
  for (let i = 0; i < pos.count; i += 3) {
    const a = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const b = [pos.getX(i + 1), pos.getY(i + 1), pos.getZ(i + 1)];
    const c = [pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2)];
    const x = (a[0] + b[0] + c[0]) / 3, y = (a[1] + b[1] + c[1]) / 3, z = (a[2] + b[2] + c[2]) / 3;
    const lift = y - height(x, z);
    assert.ok(Math.min(Math.abs(lift - 0.21), Math.abs(lift - 0.19)) < 1e-5, `Water ribbon lift ${lift}`);
    area += Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0])) / 2;
  }
  assert.ok(Math.abs(area - 40 * 4.36) < 1e-4);
});

test("inland water follows the terrain diagonal without terrain holes or floating triangles", () => {
  const terrain = { x0: 0, z0: 0, dx: 25, dz: 25, width: 2, height: 2, elevations: [0, 20, 25, 0] };
  const rings = [[[2, 2], [20, 2], [20, 21], [2, 21], [2, 2]]];
  const height = getHeight(terrain), mesh = new Triangles();
  inlandWaterSurface(rings, terrain, height, mesh);
  let area = 0;
  for (let i = 0; i < mesh.positions.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = mesh.positions.slice(i, i + 9);
    const x = (ax + bx + cx) / 3, y = (ay + by + cy) / 3, z = (az + bz + cz) / 3;
    assert.ok(Math.abs(y - height(x, z) - 0.18) < 1e-8);
    area += Math.abs((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) / 2;
  }
  assert.ok(Math.abs(area - 18 * 19) < 1e-8);
});

test("the street mesh and traffic share bridge elevation and omit enclosed road tunnels", () => {
  const upper = bridge("upper", [[-60, 0], [60, 0]]);
  const lower = road("lower", [[0, -10], [0, 10]]);
  const hidden = road("hidden", [[200, 0], [360, 0]], { tunnel: "yes", layer: -1 });
  const profiles = buildRoadProfiles([upper, lower, hidden], [], ground);
  const group = streets([upper, lower, hidden], ground, [], undefined, [], profiles);
  const deck = group.getObjectByName("Street surface");
  assert.ok(deck);
  deck.geometry.computeBoundingBox();
  assert.ok(deck.geometry.boundingBox.max.x < 100);
  assert.ok(deck.geometry.boundingBox.max.y > 5);
  const [cars, trim] = traffic([upper, hidden], ground, profiles).group.children;
  assert.equal(cars.count, 1);
  trim.geometry.computeBoundingBox();
  const matrix = trim.instanceMatrix.array;
  const tireBase = matrix[13] + matrix[5] * trim.geometry.boundingBox.min.y;
  const asphalt = ground() + asphaltOffset(upper.kind) + profiles.get("upper").sample(matrix[12] + 60);
  assert.ok(Math.abs(tireBase - asphalt) < 1e-5);
});

test("the active extract has bounded lifts and clearance over the Gemlik Kavşağı ramps", async () => {
  const base = new URL("../public/data/", import.meta.url);
  const [vectors, terrain] = await Promise.all(["vectors", "terrain"].map(async (name) =>
    JSON.parse(await readFile(new URL(`${name}.json`, base), "utf8"))));
  const height = getHeight(terrain);
  const inland = new Triangles();
  for (const area of vectors.areas.filter(({ kind }) => kind === "water"))
    inlandWaterSurface(area.rings, terrain, height, inland);
  console.log("Mapped inland-water triangles", inland.positions.length / 9);
  assert.ok(inland.positions.length > 0);
  const waterPolygons = [...vectors.water, ...vectors.areas.filter(({ kind }) => kind === "water")];
  const profiles = buildRoadProfiles(vectors.roads, vectors.waterways, height, waterPolygons);
  const bridges = vectors.roads.filter(isBridge);
  assert.equal(bridges.length, 32);
  assert.equal(vectors.waterways.filter(surfaceWaterway).length, 4);
  const roadById = (id) => vectors.roads.find((r) => r.id === id + "/0");
  const max = bridges.map((r) => {
    const span = lineLength(r.path), p = profiles.get(r.id);
    return [Math.max(...Array.from({ length: Math.ceil(span) + 1 }, (_, i) => p.sample(i))), r.id];
  }).sort((a, b) => b[0] - a[0]);
  console.log("Maximum bridge lift (m)", max[0]);
  const shared = [roadById("w35781797"), roadById("w23034687"), roadById("w23034890")];
  const join = shared[0].path.find((p) => shared.slice(1).every((r) =>
    r.path.some((q) => p[0] === q[0] && p[1] === q[1])));
  assert.ok(join);
  const offsets = shared.map((r) => profiles.get(r.id)?.sample(station(r.path, join)) ?? 0);
  assert.ok(Math.max(...offsets) - Math.min(...offsets) < 1e-6);
  for (const [upperId, lowerId, point] of [
    ["w35781797", "w23034641", [1353.24, 895.72]],
    ["w35781806", "w23034641", [1354.47, 881.06]],
    ["w35781806", "w23034687", [1340.58, 882.59]],
  ]) {
    const upper = roadById(upperId), lower = roadById(lowerId);
    const deck = profiles.get(upper.id);
    const clearance = deck.sample(station(upper.path, point)) - deck.depth -
      (profiles.get(lower.id)?.sample(station(lower.path, point)) ?? 0);
    console.log(upperId, lowerId, clearance);
    assert.ok(clearance >= 4.5, `${upperId} underside to ${lowerId}: ${clearance} m`);
  }
  assert.ok(max[0][0] < 9, `Unreasonable lift ${max[0]}`);
});
