// Run with node --test scripts/traffic-motion-check.mjs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Matrix4 } from "three";

const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL("../src/traffic.ts", import.meta.url))],
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
});
const moduleUrl = `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`;
const { traffic } = await import(moduleUrl);

const road = (id, path, oneway = "yes", width = 5) => ({ id, kind: "residential", path, oneway, width });
const main = road("main", [[0, 0], [115, 0]]);

function simulate(roads) {
  const model = traffic(roads, () => 0);
  const [body, glass] = model.group.children;
  const matrix = new Matrix4();
  assert.equal(body.count, 1);
  function car() {
    body.getMatrixAt(0, matrix);
    const m = matrix.elements;
    const visibility = body.geometry.getAttribute("carVisibility");
    assert.equal(glass.geometry.getAttribute("carVisibility").getX(0), visibility.getX(0));
    return { x: m[12], z: m[14], dx: m[8], dz: m[10], visibility: visibility.getX(0) };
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

test("headlights follow daylight on the body material without extra draw calls", () => {
  const { model, body } = simulate([main]);
  const shader = {
    vertexShader: "void main() {}",
    fragmentShader: "void main() {\n#include <emissivemap_fragment>\n}",
    uniforms: {},
  };
  body.material.onBeforeCompile(shader);
  assert.match(shader.fragmentShader, /totalEmissiveRadiance \+= .*lamps \* uNight/);
  assert.equal(model.group.children.length, 2);
  model.setDaylight(0);
  assert.equal(shader.uniforms.uNight.value, 1);
  model.setDaylight(0.6);
  assert.equal(shader.uniforms.uNight.value, 0.4);
  model.setDaylight(1);
  assert.equal(shader.uniforms.uNight.value, 0);
});
