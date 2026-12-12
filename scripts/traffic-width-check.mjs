// Run with node --test scripts/traffic-width-check.mjs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Matrix4, Vector3 } from "three";

const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL("../src/mobility.ts", import.meta.url))],
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
});
const moduleUrl = `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`;
const { traffic } = await import(moduleUrl);

const tolerance = 1e-6;
function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `Expected ${expected}, got ${actual}`);
}

const straightRoad = {
  id: "straight-test-road",
  kind: "residential",
  path: [[0, 0], [115, 0]],
};

test("road below minimum car width produces no traffic", () => {
  const { group, update } = traffic([{ ...straightRoad, width: 1.274 }], () => 0);
  update(0.5);
  for (const mesh of group.children) assert.equal(mesh.count, 0);
});

for (const { width, scale, offset } of [
  { width: 1.275, scale: 0.75, offset: 0 },
  { width: 2, scale: 2 / 2.4, offset: 1 - 0.85 * (2 / 2.4) },
  { width: 2.7, scale: 1, offset: 1.35 - 0.85 },
  { width: 4, scale: 1, offset: 0.76 },
  { width: 10, scale: 1, offset: 1.55 },
]) {
  for (const direction of [1, -1]) {
    test(`${width} m road, direction ${direction}`, () => {
      const road = {
        ...straightRoad,
        width,
        oneway: direction === 1 ? "yes" : "-1",
      };
      const { group, update } = traffic([road], () => 0);
      const [body, glass] = group.children;
      assert.equal(body.count, 1);
      const matrix = new Matrix4();
      body.getMatrixAt(0, matrix);
      const startX = matrix.elements[12];
      update(0.5);
      body.getMatrixAt(0, matrix);
      const center = new Vector3().setFromMatrixPosition(matrix);
      const front = new Vector3(0, 0, 1).applyMatrix4(matrix).sub(center);
      near(front.x, direction);
      assert.equal(Math.sign(center.x - startX), direction);
      near(center.z, offset * direction);
      const bodyScale = Math.hypot(...matrix.elements.slice(0, 3));
      near(bodyScale, scale);

      const vertices = body.geometry.attributes.position;
      const vertex = new Vector3();
      for (let i = 0; i < vertices.count; i++) {
        vertex.fromBufferAttribute(vertices, i).applyMatrix4(matrix);
        assert.ok(Math.abs(vertex.z) <= width / 2 + tolerance, `Body crosses road edge at z=${vertex.z}`);
      }
      glass.getMatrixAt(0, matrix);
      near(matrix.elements[14], center.z);
      near(Math.hypot(...matrix.elements.slice(0, 3)), scale);
    });
  }
}
