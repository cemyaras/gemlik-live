// Run with node --test scripts/pedestrian-check.mjs.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { build } from "esbuild";
import { Matrix4, Vector3 } from "three";

const { outputFiles } = await build({
  stdin: {
    contents: `export { pedestrians, walkingRoutes } from "./src/pedestrians";
      export { bounds, contains, getHeight } from "./src/geography";
      export { buildRoadProfiles } from "./src/bridges";`,
    resolveDir: fileURLToPath(new URL("..", import.meta.url)),
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
});
const { pedestrians, walkingRoutes, bounds, contains, getHeight, buildRoadProfiles } =
  await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`);
const load = async (name) => JSON.parse(await readFile(new URL(`../public/data/${name}.json`, import.meta.url)));
const [vectors, terrain] = await Promise.all([load("vectors"), load("terrain")]);
const height = getHeight(terrain);
const polygons = [...vectors.water, ...vectors.areas.filter((a) => a.kind === "water")];
const profiles = buildRoadProfiles(vectors.roads, vectors.waterways, height, polygons);
const routes = walkingRoutes(vectors, height, profiles);

function headPositions(group) {
  const faces = group.children[1], matrix = new Matrix4();
  return Array.from({ length: faces.count / 2 }, (_, i) => {
    faces.getMatrixAt(i * 2, matrix);
    return matrix.elements.slice(12, 15);
  });
}

test("pedestrian access follows foot before general access on paths and plazas", () => {
  const roads = [
    { id: "motor-restricted", access: "no" },
    { id: "private-path", generalAccess: "private" },
    { id: "allowed-path", generalAccess: "private", foot: "yes" },
    { id: "closed-path", generalAccess: "yes", foot: "no" },
  ].map((road, i) => ({ ...road, kind: "footway", path: [[0, 20 * i], [15, 20 * i]] }));
  const areas = [
    { id: "private-plaza", generalAccess: "private" },
    { id: "allowed-plaza", generalAccess: "no", foot: "yes" },
    { id: "closed-plaza", generalAccess: "yes", foot: "no" },
  ].map((area, i) => {
    const z = 100 + i * 20;
    return { ...area, kind: "pedestrian",
      rings: [[[0, z], [15, z], [15, z + 10], [0, z + 10], [0, z]]] };
  });
  const routes = walkingRoutes({ roads, areas, buildings: [], water: [] }, () => 0, new Map());
  assert.deepEqual(new Set(routes.map((route) => route.id.split(":")[0])),
    new Set(["motor-restricted", "allowed-path", "allowed-plaza"]));
});

test("mapped promenade and pedestrian plaza have visibly moving local figures", () => {
  const sim = pedestrians(vectors, height, profiles);
  const other = pedestrians(vectors, height, profiles);
  const start = headPositions(sim.group);
  assert.deepEqual(start, headPositions(other.group));
  assert.equal(sim.group.children.length, 4);
  const area = vectors.areas.find((a) => a.id === "w1217216670");
  function onPromenade(x, z) {
    return routes.filter((r) => r.id.startsWith("w1217216676")).some(({ a, b, length }) =>
      Math.hypot(x - a[0], z - a[1]) + Math.hypot(x - b[0], z - b[1]) - length < 0.005,
    );
  }
  const plaza = start.filter(([x, , z]) => contains([x, z], area.rings));
  const quay = start.filter(([x, , z]) => onPromenade(x, z));
  assert.ok(plaza.length, "plaza should contain pedestrians");
  assert.ok(quay.length, "north promenade should contain pedestrians");
  sim.update(0.1);
  assert.notDeepEqual(start, headPositions(sim.group));
  sim.setHour(2);
  const night = headPositions(sim.group).length;
  assert.ok(night > 0 && night < start.length);
  assert.equal(sim.group.children[3].count, night);
  sim.setHour(14);
  assert.equal(headPositions(sim.group).length, start.length);
  assert.equal(sim.group.children[3].count, start.length);
  console.log({ routes: routes.length, day: start.length, night, plaza, quay: quay.slice(0, 4) });
});

test("walking keeps a shoe grounded and the contact shadow follows the bridge deck", () => {
  const road = { id: "test-bridge", kind: "footway", bridge: "yes", width: 2, path: [[0, 0], [34, 0]] };
  const ground = (x, z) => 0.04 * x - 0.1 * z;
  const profile = (d) => 2 + d * 0.12;
  const deck = (x, z) => ground(x, z) + profile(x) + 0.27;
  const sim = pedestrians(
    { roads: [road], areas: [], buildings: [], water: [] },
    ground,
    new Map([[road.id, { depth: 0, sample: profile }]]),
  );
  const [, , limbs, shadow] = sim.group.children;
  const matrix = new Matrix4();
  const p = new Vector3();
  assert.equal(shadow.count, 1);
  assert.equal(shadow.castShadow, false);
  assert.equal(shadow.material.depthWrite, false);
  let stepsWithLift = 0;
  for (let frame = 0; frame < 100; frame++) {
    sim.update(1 / 60);
    shadow.getMatrixAt(0, matrix);
    for (const x of [-0.5, 0.5]) {
      for (const z of [-0.5, 0.5]) {
        p.set(x, 0, z).applyMatrix4(matrix);
        assert.ok(Math.abs(p.y - deck(p.x, p.z) - 0.022) < 0.0001);
      }
    }
    const lift = [4, 5].map((index) => {
      limbs.getMatrixAt(index, matrix);
      p.set(0, -0.5, 0).applyMatrix4(matrix);
      return p.y - deck(p.x, p.z);
    });
    assert.ok(Math.min(...lift) >= 0 && Math.min(...lift) < 0.005);
    if (Math.max(...lift) > 0.07) stepsWithLift++;
  }
  assert.ok(stepsWithLift > 0);
});

test("every mapped route stays out of buildings and roads, and clears surface water on a bridge", () => {
  const bounded = (item) => ({ ...item, box: bounds(item.rings[0]) });
  const buildings = vectors.buildings.map(bounded);
  const water = polygons.map(bounded);
  const hit = (p, item) => p[0] >= item.box[0] && p[0] <= item.box[2] &&
    p[1] >= item.box[1] && p[1] <= item.box[3] && contains(p, item.rings);
  const vehicleKinds = new Set(["primary", "primary_link", "secondary", "secondary_link", "tertiary",
    "tertiary_link", "residential", "service", "living_street", "trunk", "trunk_link", "motorway"]);
  const strips = vectors.roads.filter((r) => vehicleKinds.has(r.kind) && (!r.tunnel || r.tunnel === "no"))
    .flatMap((r) => r.path.slice(1).map(([x, z], i) => {
      const [a, b] = r.path[i], radius = r.width / 2;
      return { a, b, x, z, radius, box: [Math.min(a, x) - radius, Math.min(b, z) - radius,
        Math.max(a, x) + radius, Math.max(b, z) + radius] };
    }));
  const onRoad = ([x, z], { a, b, x: c, z: d, radius, box }) => {
    if (x < box[0] || x > box[2] || z < box[1] || z > box[3]) return false;
    const dx = c - a, dz = d - b;
    const t = Math.max(0, Math.min(1, ((x - a) * dx + (z - b) * dz) / (dx ** 2 + dz ** 2) || 0));
    return Math.hypot(x - a - t * dx, z - b - t * dz) <= radius;
  };
  let overWater = 0, elevated = 0;
  for (const way of routes) {
    const steps = Math.ceil(way.length / 0.5);
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const p = [way.a[0] + f * (way.b[0] - way.a[0]), way.a[1] + f * (way.b[1] - way.a[1])];
      assert.ok(!buildings.some((b) => hit(p, b)), way.id);
      assert.ok(!strips.some((r) => onRoad(p, r)), way.id);
      const lift = way.lift + way.sample(f * way.length);
      if (way.bridge && lift > 0.44) elevated++;
      if (water.some((w) => hit(p, w))) {
        overWater++;
        assert.ok(way.bridge && lift >= 0.44 && height(...p) + lift >= 0.60, way.id);
      }
    }
  }
  assert.ok(elevated > 0);
  console.log({ overWater, elevated });
});
