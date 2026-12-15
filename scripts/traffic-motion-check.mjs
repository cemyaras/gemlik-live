// Run with node --test scripts/traffic-motion-check.mjs.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Matrix4, Raycaster, Vector3 } from "three";

const { outputFiles } = await build({
  stdin: {
    contents: `export { buildTrafficGraph, traffic } from "./src/traffic";
      export { buildRoadProfiles } from "./src/bridges";
      export { streets } from "./src/mobility";
      export { getHeight } from "./src/geography";`,
    resolveDir: fileURLToPath(new URL("..", import.meta.url)),
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
});
const moduleUrl = `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`;
const { buildRoadProfiles, buildTrafficGraph, getHeight, streets, traffic } = await import(moduleUrl);

const road = (id, path, oneway = "yes", width = 5) => ({ id, kind: "residential", path, oneway, width });
const main = road("main", [[0, 0], [115, 0]]);

function simulate(roads) {
  const model = traffic(roads, () => 0);
  const [body, trim] = model.group.children;
  const matrix = new Matrix4();
  assert.equal(body.count, 1);
  function car() {
    body.getMatrixAt(0, matrix);
    const m = matrix.elements;
    const visibility = body.geometry.getAttribute("carVisibility");
    assert.equal(trim.geometry.getAttribute("carVisibility").getX(0), visibility.getX(0));
    return { x: m[12], y: m[13], z: m[14], dx: m[8], dz: m[10], visibility: visibility.getX(0) };
  }
  function trace(predicate) {
    const samples = [car()];
    while (!predicate(samples.at(-1), samples.at(-2)) && samples.length < 10000) {
      model.update(1 / 120);
      samples.push(car());
    }
    assert.ok(predicate(samples.at(-1), samples.at(-2)), "Car never crossed the expected position");
    return samples;
  }
  return { model, body, car, trace };
}

for (const direction of [1, -1]) {
  test(`car continues through an aligned junction in direction ${direction}`, () => {
    const forward = direction === 1, junctionX = forward ? 115 : 0;
    const first = forward ? main : { ...main, oneway: "-1" };
    // A short/narrow successor receives traffic even though no car initially spawns there.
    const second = forward
      ? road("side", [[115, 0], [125, 3]], "yes", 2)
      : road("side", [[-10, 3], [0, 0]], "-1", 2);
    const { trace } = simulate([first, second]);
    const samples = trace((c) => direction * (c.x - junctionX) > 3);
    const crossing = samples.findIndex((c) => direction * (c.x - junctionX) > 0);
    const a = samples[crossing - 1], b = samples[crossing];
    assert.equal(a.visibility, 1);
    assert.equal(b.visibility, 1);
    assert.ok(Math.hypot(b.x - a.x, b.z - a.z) < 0.1);
    assert.ok(Math.hypot(b.dx - a.dx, b.dz - a.dz) < 0.02);
  });
}

test("entering the middle of an aligned road uses its shared vertex", () => {
  const { trace } = simulate([main, road("side", [[112, 4], [115, 0], [125, 0]])]);
  const samples = trace((c) => c.x > 118);
  const after = samples.findIndex((c) => c.x > 115);
  assert.equal(samples[after].visibility, 1);
  assert.ok(Math.abs(samples[after].z - samples[after - 1].z) < 0.02);
});

for (const [label, roads] of [
  ["a disconnected way", [main]],
  ["an adjoining way with opposing one-way traffic", [main, road("side", [[115, 0], [130, 0]], "-1")]],
]) {
  test(`car fades out and in at ${label}`, () => {
    const { model, car, trace } = simulate(roads);
    const samples = trace((c, previous) => previous && c.x < previous.x - 100);
    assert.ok(samples.some((c) => c.visibility > 0.15 && c.visibility < 0.85));
    assert.ok(samples.at(-2).visibility < 0.01);
    assert.ok(samples.at(-1).visibility < 0.01);
    model.update(1);
    assert.ok(car().visibility > 0.15);
  });
}

test("front and rear lamps follow daylight within the two instanced draws", () => {
  const { model, body } = simulate([main]);
  const [, trim] = model.group.children;
  const shader = {
    vertexShader: "void main() {}",
    fragmentShader: "void main() {\n#include <emissivemap_fragment>\n}",
    uniforms: {},
  };
  trim.material.onBeforeCompile(shader);
  assert.match(shader.vertexShader, /vCarLamp = carLamp/);
  assert.match(shader.fragmentShader, /totalEmissiveRadiance \+= uNight \*.*headlights\s*\+.*taillights/);
  const { position, carLamp } = trim.geometry.attributes;
  const sides = new Set();
  for (let i = 0; i < carLamp.count; i++) {
    const lamp = carLamp.getX(i);
    if (lamp === 0) continue;
    const z = position.getZ(i);
    assert.ok(z * lamp > 1.65, "Front lenses face forward and rear lenses face backward");
    sides.add(`${lamp}:${Math.sign(position.getX(i))}`);
  }
  assert.equal(sides.size, 4);
  assert.equal(model.group.children.length, 2);
  assert.equal(trim.geometry.attributes.carVisibility, body.geometry.attributes.carVisibility);
  model.setDaylight(0);
  assert.equal(shader.uniforms.uNight.value, 1);
  model.setDaylight(0.6);
  assert.equal(shader.uniforms.uNight.value, 0.4);
  model.setDaylight(1);
  assert.equal(shader.uniforms.uNight.value, 0);
});

test("wheels and trim share the car transform and stay within narrow roads", () => {
  const width = 1.275;
  const { model, body } = simulate([{ ...main, width }]);
  const [, trim] = model.group.children;
  const transform = new Matrix4(), trimTransform = new Matrix4(), vertex = new Vector3();
  const positions = trim.geometry.attributes.position;
  body.getMatrixAt(0, transform);
  trim.getMatrixAt(0, trimTransform);
  assert.deepEqual(trimTransform.elements, transform.elements);
  const wheels = new Set();
  for (let i = 0; i < positions.count; i++) {
    vertex.fromBufferAttribute(positions, i);
    if (vertex.y < 1e-6) wheels.add(`${Math.sign(vertex.x)}:${Math.sign(vertex.z)}`);
    vertex.applyMatrix4(trimTransform);
    assert.ok(Math.abs(vertex.z) <= width / 2 + 1e-6);
  }
  assert.equal(wheels.size, 4, "A wheel reaches the road at each corner");
});

for (const [kind, offset, onBridge] of [
  ["residential", 0.43, false],
  ["primary", 0.56, false],
  ["primary", 0.56, true],
]) {
  test(`all tires meet the asphalt on a ${kind} ${onBridge ? "bridge" : "road"}`, () => {
    const road = { ...main, kind, width: 4, bridge: onBridge ? "yes" : undefined };
    const height = () => 7;
    const lift = onBridge ? 3.2 : 0;
    const profiles = onBridge ? new Map([[road.id, { depth: 0.5, sample: () => lift }]]) : undefined;
    const [asphalt] = streets([road], height, [], undefined, [], profiles).children;
    const { group } = traffic([road], height, profiles);
    const [, trim] = group.children;
    const matrix = new Matrix4();
    trim.getMatrixAt(0, matrix);
    const positions = trim.geometry.attributes.position;
    const wheel = new Vector3();
    const ray = new Raycaster();
    const down = new Vector3(0, -1, 0);
    const tested = new Set();
    for (let i = 0; i < positions.count; i++) {
      wheel.fromBufferAttribute(positions, i);
      if (Math.abs(wheel.y) > 1e-6) continue;
      tested.add(`${Math.sign(wheel.x)}:${Math.sign(wheel.z)}`);
      wheel.applyMatrix4(matrix);
      ray.set(new Vector3(wheel.x, wheel.y + 2, wheel.z), down);
      const [hit] = ray.intersectObject(asphalt);
      assert.ok(hit, "A tire touches the rendered road mesh");
      assert.ok(Math.abs(hit.point.y - (height() + offset + lift)) < 1e-6);
      assert.ok(Math.abs(wheel.y - hit.point.y) < 1e-6, "Wheel bottom and asphalt share an elevation");
    }
    assert.equal(tested.size, 4);
  });
}

test("cars blend asphalt elevation between road classes", () => {
  const next = { ...road("next", [[115, 0], [140, 0]]), kind: "primary" };
  const { trace } = simulate([main, next]);
  const samples = trace((car) => car.x > 122);
  const across = samples.findIndex((car) => car.x > 115);
  assert.ok(Math.abs(samples[across].y - samples[across - 1].y) < 0.01);
  assert.ok(Math.abs(samples[0].y - 0.43) < 1e-6);
  assert.ok(Math.abs(samples.at(-1).y - 0.56) < 1e-6);
});

test("cars take a right-angle turn without position, yaw or visibility jumps", () => {
  const { trace } = simulate([main, road("turn", [[115, 0], [115, 24]])]);
  const samples = trace((car) => car.z > 8);
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i];
    assert.ok(Math.hypot(b.x - a.x, b.z - a.z) < 0.12, "Position changes smoothly");
    assert.ok(Math.hypot(b.dx - a.dx, b.dz - a.dz) < 0.045, "Heading changes smoothly");
    assert.equal(b.visibility, 1);
  }
  assert.ok(samples.at(-1).dz > 0.99);
});

test("both directions of an interior junction follow OSM one-way and access tags", () => {
  const from = road("from", [[0, 0], [40, 0], [80, 0]]);
  const legal = road("legal", [[40, 30], [40, 0]], "-1");
  const noEntry = road("noEntry", [[40, -30], [40, 0]], "yes");
  const privateWay = { ...road("private", [[40, 0], [70, 30]]), access: "private" };
  const { ways } = buildTrafficGraph([from, legal, noEntry, privateWay]);
  const [approach, onward] = ways[0].routes;
  assert.deepEqual(approach.path, [[0, 0], [40, 0]]);
  assert.equal(approach.edges[-1], undefined);
  assert.deepEqual(approach.edges[1].exits.map((turn) => turn.edge),
    [onward.edges[1], ways[1].routes[0].edges[-1]]);
  assert.ok(ways[2].routes[0].edges[1].exits.some((turn) => turn.edge === onward.edges[1]));
  assert.equal(ways.length, 3);
});

test("interior crossings stay separated while aligned bridge endpoints meet their approaches", () => {
  const deck = { ...road("deck", [[0, 0], [40, 0], [80, 0]]), bridge: "yes", layer: 1 };
  const crossing = road("below", [[40, -50], [40, 0], [40, 50]]);
  const approach = road("approach", [[80, 0], [110, 6]]);
  const unshared = road("unshared", [[10, -10], [10, 10]]);
  const { ways } = buildTrafficGraph([deck, crossing, approach, unshared]);
  const [deckStart, deckEnd] = ways[0].routes;
  assert.deepEqual(deckStart.edges[1].exits.map((turn) => turn.edge), [deckEnd.edges[1]]);
  assert.deepEqual(deckEnd.edges[1].exits.map((turn) => turn.edge), [ways[2].routes[0].edges[1]]);
  assert.equal(ways[3].routes[0].edges[1].exits.length, 0);
});

test("Gemlik graph contains connected roads and sharp turns and shows fewer night cars", async (t) => {
  const load = async (name) => JSON.parse(await readFile(new URL(`../public/data/${name}.json`, import.meta.url)));
  const [vectors, terrain] = await Promise.all([load("vectors"), load("terrain")]);
  const height = getHeight(terrain);
  const profiles = buildRoadProfiles(vectors.roads, vectors.waterways ?? [], height,
    [...vectors.water, ...vectors.areas.filter((a) => a.kind === "water")]);
  const { stats } = buildTrafficGraph(vectors.roads, profiles);
  assert.ok(stats.intersections > 0);
  assert.ok(stats.sharpTurns > 0);
  const model = traffic(vectors.roads, height, profiles);
  const [body, trim] = model.group.children;
  const { carVisibility } = body.geometry.attributes;
  const visible = () => [...carVisibility.array].filter((value) => value >= 0.5).length;
  model.setHour(14);
  const day = body.count, visibleDay = visible();
  model.setHour(2);
  const night = body.count, visibleNight = visible();
  assert.equal(body.count, trim.count);
  assert.ok(day > night && night > 0);
  assert.ok(visibleDay > visibleNight && visibleNight > 0);
  model.setHour(14);
  assert.equal(body.count, day);
  assert.equal(visible(), visibleDay);
  const current = new Matrix4();
  const previous = new Float32Array(day * 4);
  let maxVisibleStep = 0, visibleJumps = 0;
  for (let frame = 0; frame < 2700; frame++) {
    if (frame > 0) model.update(1 / 30);
    for (let i = 0; i < day; i++) {
      body.getMatrixAt(i, current);
      const [x, y, z] = current.elements.slice(12, 15);
      const opacity = carVisibility.getX(i), j = i * 4;
      if (frame > 0 && opacity >= 1 / 32 && previous[j + 3] >= 1 / 32) {
        const step = Math.hypot(x - previous[j], y - previous[j + 1], z - previous[j + 2]);
        maxVisibleStep = Math.max(maxVisibleStep, step);
        if (step > 2) visibleJumps++;
      }
      previous.set([x, y, z, opacity], j);
    }
  }
  t.diagnostic(JSON.stringify({ ...stats, day, night, visibleDay, visibleNight, maxVisibleStep, visibleJumps }));
  assert.equal(visibleJumps, 0);

});
