import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const { outputFiles: [moduleFile] } = await build({
  entryPoints: [fileURLToPath(new URL("../src/geography.ts", import.meta.url))],
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
});
const { bounds, contains, getHeight, gridConvergence, hash, random, triangulate } =
  await import(`data:text/javascript;base64,${Buffer.from(moduleFile.contents).toString("base64")}`);

test("terrain interpolates both mesh triangles and clamps outside the grid", () => {
  const height = getHeight({
    x0: 10, z0: 20, dx: 4, dz: 8, width: 2, height: 2,
    elevations: [0, 8, 16, 40],
  });
  assert.equal(height(11, 22), 6);
  assert.equal(height(13, 26), 26);
  assert.equal(height(12, 24), 12);
  assert.equal(height(-100, 200), 16);
  assert.equal(height(14, 28), 40);
});

test("polygon operations honor holes and strip duplicate closure points", () => {
  const rings = [
    [[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]],
    [[1, 1], [1, 3], [3, 3], [3, 1], [1, 1]],
  ];
  assert.deepEqual(bounds(rings[0]), [0, 0, 4, 4]);
  assert.equal(contains([0.5, 0.5], rings), true);
  assert.equal(contains([2, 2], rings), false);
  assert.equal(contains([-1, -1], rings), false);

  const { points, faces } = triangulate(rings);
  assert.equal(points.length, 8);
  const area = faces.reduce((sum, [i, j, k]) => {
    const [[ax, az], [bx, bz], [cx, cz]] = [points[i], points[j], points[k]];
    return sum + Math.abs((bx - ax) * (cz - az) - (cx - ax) * (bz - az)) / 2;
  }, 0);
  assert.equal(area, 12);
});

test("stable feature seeds and UTM grid convergence", () => {
  assert.equal(hash("hello"), 0x4f9f2cab);
  const draw = random(42);
  assert.deepEqual([draw(), draw()], [1083814273 / 2 ** 32, 378494188 / 2 ** 32]);
  assert.equal(gridConvergence(27, 40), 0);
  assert.ok(Math.abs(gridConvergence(29.154, 40.431) * 180 / Math.PI - 1.397) < 0.001);
  assert.ok(gridConvergence(25, 40) < 0);
});
