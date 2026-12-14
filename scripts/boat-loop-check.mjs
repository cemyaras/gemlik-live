// Run with node --test scripts/boat-loop-check.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Line3, Matrix4, Vector3 } from "three";

const { outputFiles } = await build({
  stdin: {
    contents: 'export { boats } from "./src/mobility"; export { contains } from "./src/geography";',
    resolveDir: fileURLToPath(new URL("../", import.meta.url)),
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
});
const moduleUrl = `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`;
const { boats, contains } = await import(moduleUrl);
const { areas, water } = JSON.parse(readFileSync(new URL("../public/data/vectors.json", import.meta.url), "utf8"));
const vectors = { areas, water };
const period = 2 * Math.PI / 0.038;

function boatTransforms(hulls) {
  return Array.from({ length: hulls.count }, (_, i) => {
    const matrix = new Matrix4();
    hulls.getMatrixAt(i, matrix);
    return matrix;
  });
}

function clearOfEdges(center, rings, radius) {
  const closest = new Vector3();
  return rings.every((ring) =>
    ring.every(([x, z], i) => {
      const [endX, endZ] = ring[(i + 1) % ring.length];
      if (x === endX && z === endZ) return center.distanceTo(new Vector3(x, 0, z)) > radius;
      const edge = new Line3(new Vector3(x, 0, z), new Vector3(endX, 0, endZ));
      return center.distanceTo(edge.closestPointToPoint(center, true, closest)) > radius;
    }),
  );
}

test("the fleet steers continuously bow-first and completes its loops", () => {
  const { group, update } = boats(vectors);
  const [hulls] = group.children;
  assert.ok(hulls.count > 1, "expected multiple simulated boats");
  const positions = () => boatTransforms(hulls).map((matrix) =>
    new Vector3().setFromMatrixPosition(matrix).setY(0),
  );
  const start = positions();
  const subdivisions = 180;
  const forwards = () => boatTransforms(hulls).map((matrix) =>
    new Vector3(0, 0, -1).transformDirection(matrix),
  );
  let previous = forwards();
  for (let step = 1; step <= subdivisions; step++) {
    const time = period * step / subdivisions;
    update(time - 0.01);
    const before = positions();
    update(time);
    const after = positions();
    const forward = forwards();
    for (const [i, heading] of forward.entries()) {
      const travel = after[i].sub(before[i]);
      assert.ok(travel.length() > 0.001);
      assert.ok(heading.dot(travel.normalize()) > 0.9999, "bow must lead the motion");
      assert.ok(heading.dot(previous[i]) > 0.999, "heading must turn smoothly through the loop");
    }
    previous = forward;
  }
  for (const [i, end] of positions().entries()) assert.ok(end.distanceTo(start[i]) < 1e-4);
});

test("full loops have room for each scaled hull in mapped water, clear of the pier and other boats", () => {
  const { group, update } = boats(vectors);
  const [hulls] = group.children;
  const piers = areas.filter((a) => a.kind === "pier" || a.id.split("/")[0] === "w77362926");
  assert.ok(piers.length > 0, "expected mapped pier fixture");
  const starts = boatTransforms(hulls).map((matrix) => new Vector3().setFromMatrixPosition(matrix).setY(0));
  update(period / 2);
  const disks = boatTransforms(hulls).map((matrix, i) => {
    const center = new Vector3().setFromMatrixPosition(matrix).setY(0).lerp(starts[i], 0.5);
    let hullRadius = 0;
    const scale = new Vector3().setFromMatrixScale(matrix).x;
    const vertex = new Vector3();
    for (const mesh of group.children) {
      const vertices = mesh.geometry.attributes.position;
      for (let j = 0; j < vertices.count; j++) {
        vertex.fromBufferAttribute(vertices, j);
        hullRadius = Math.max(hullRadius, vertex.length() * scale);
      }
    }
    return { center, radius: center.distanceTo(starts[i]) + hullRadius };
  });
  for (const [i, { center, radius }] of disks.entries()) {
    const point = [center.x, center.z];
    assert.ok(water.some((a) => contains(point, a.rings) && clearOfEdges(center, a.rings, radius)));
    assert.ok(piers.every((a) => !contains(point, a.rings) && clearOfEdges(center, a.rings, radius + 10)));
    assert.ok(disks.slice(0, i).every((b) => center.distanceTo(b.center) > radius + b.radius));
  }
});

test("the fleet uses three draw calls with valid bounds throughout its motion", (t) => {
  const { group, update } = boats(vectors);
  const [hulls, cabins, roofs] = group.children;
  assert.equal(group.children.length, 3);
  assert.ok(group.children.every((part) =>
    part.isInstancedMesh && part.count === hulls.count && part.frustumCulled && part.boundingSphere,
  ));
  t.diagnostic(`Fleet draw calls with all ${hulls.count} boats in view: ${hulls.count * 3} before, 3 after`);
  assert.equal(hulls.material.color.getHexString(), "f1ead9");
  assert.equal(cabins.material.color.getHexString(), "5b767c");
  assert.equal(roofs.material.color.getHexString(), "ffffff");
  const matrix = new Matrix4();
  const vertex = new Vector3();
  for (let step = 0; step <= 180; step++) {
    update(period * step / 180);
    const transforms = boatTransforms(hulls);
    for (const part of group.children) {
      const vertices = part.geometry.attributes.position;
      for (let i = 0; i < part.count; i++) {
        part.getMatrixAt(i, matrix);
        assert.ok(matrix.equals(transforms[i]), "all parts must follow the same pose");
        for (let j = 0; j < vertices.count; j++) {
          vertex.fromBufferAttribute(vertices, j).applyMatrix4(matrix);
          assert.ok(part.boundingSphere.containsPoint(vertex), "bounds must contain all rendered vertices");
        }
      }
    }
  }
});
