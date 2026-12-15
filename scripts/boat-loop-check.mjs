// Run with node --test scripts/boat-loop-check.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Matrix4, Vector3 } from "three";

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
const { areas, water, bounds } = JSON.parse(readFileSync(new URL("../public/data/vectors.json", import.meta.url), "utf8"));
const vectors = { areas, water, bounds };
const piers = areas.filter((a) => a.kind === "pier" || a.id.split("/")[0] === "w77362926");
const smallPeriod = 118;
const ferryPeriod = 145;
const stepSize = 0.25;

function distanceToEdges(center, rings) {
  let distance = Infinity;
  for (const ring of rings) {
    for (const [i, [x, z]] of ring.entries()) {
      const [endX, endZ] = ring[(i + 1) % ring.length];
      const dx = endX - x, dz = endZ - z;
      const span = dx * dx + dz * dz;
      const along = span ? Math.max(0, Math.min(1, ((center.x - x) * dx + (center.z - z) * dz) / span)) : 0;
      distance = Math.min(distance, Math.hypot(center.x - x - along * dx, center.z - z - along * dz));
    }
  }
  return distance;
}

function geometryRadius(parts) {
  let radius = 0;
  const vertex = new Vector3();
  for (const part of parts) {
    const vertices = part.geometry.attributes.position;
    for (let i = 0; i < vertices.count; i++)
      radius = Math.max(radius, vertex.fromBufferAttribute(vertices, i).length());
  }
  return radius;
}

function recordRoute(sample, period, radius, parts, slot) {
  const start = sample(0);
  const scale = new Vector3().setFromMatrixScale(start).x;
  let previous = new Vector3().setFromMatrixPosition(start).setY(0);
  let heading = new Vector3(0, 0, -1).transformDirection(start);
  let nearPier = Infinity, farPier = 0, nearestTime = 0;
  const centers = [previous];
  const vertex = new Vector3();
  for (let t = stepSize; t <= period; t += stepSize) {
    const matrix = sample(t);
    const center = new Vector3().setFromMatrixPosition(matrix).setY(0);
    const travel = center.clone().sub(previous);
    assert.ok(travel.length() > 0.05 && travel.length() < 1.1, "motion stays continuous");
    const nextHeading = new Vector3(0, 0, -1).transformDirection(matrix);
    assert.ok(nextHeading.dot(travel.normalize()) > 0.998, "bow leads the motion");
    assert.ok(nextHeading.dot(heading) > 0.998, "heading turns smoothly");
    heading = nextHeading;
    previous = center;
    centers.push(center);
    const point = [center.x, center.z];
    assert.ok(water.some((a) => contains(point, a.rings) && distanceToEdges(center, a.rings) > radius * scale));
    for (const a of piers) {
      const distance = distanceToEdges(center, a.rings);
      assert.ok(!contains(point, a.rings) && distance > radius * scale + 10, "clearance includes moored boats");
      if (distance < nearPier) {
        nearPier = distance;
        nearestTime = t;
      }
      farPier = Math.max(farPier, distance);
    }
    for (const part of parts) {
      const vertices = part.geometry.attributes.position;
      if (part.isInstancedMesh)
        assert.ok(sample(t, part, slot).equals(matrix), "all parts follow the same pose");
      for (let i = 0; i < vertices.count && part.isInstancedMesh; i++) {
        vertex.fromBufferAttribute(vertices, i).applyMatrix4(matrix);
        assert.ok(part.boundingSphere.containsPoint(vertex), "bounds cover the full movement");
      }
    }
  }
  assert.ok(previous.distanceTo(centers[0]) < 1e-4, "route closes smoothly");
  return { centers, radius: radius * scale, nearPier, farPier, nearestTime };
}

test("small craft and ferry follow separate elongated loops in mapped water", (t) => {
  assert.ok(piers.length);
  const { group, update } = boats(vectors);
  const [hulls, cabins, roofs, ferry] = group.children;
  assert.equal(group.children.length, 5);
  assert.ok(ferry.isMesh && !ferry.isInstancedMesh && ferry.name.includes("simulated"));
  const parts = [hulls, cabins, roofs];
  assert.equal(hulls.count, 12);
  assert.deepEqual(parts.map((part) => part.material.color.getHexString()), ["f1ead9", "5b767c", "ffffff"]);
  assert.ok(parts.every((part) =>
    part.isInstancedMesh && part.count === hulls.count && part.frustumCulled && part.boundingSphere,
  ));
  const smallRadius = geometryRadius(parts);
  const routes = Array.from({ length: hulls.count }, (_, slot) => recordRoute((time, part = hulls) => {
    update(time);
    const matrix = new Matrix4();
    part.getMatrixAt(slot, matrix);
    return matrix;
  }, smallPeriod, smallRadius, parts, slot));
  const ferryRoute = recordRoute((time) => {
    update(time);
    ferry.updateMatrix();
    return ferry.matrix.clone();
  }, ferryPeriod, geometryRadius([ferry]), [ferry]);
  routes.push(ferryRoute);
  assert.ok(ferryRoute.nearPier < 45 && ferryRoute.farPier > 110, "ferry approaches and leaves the pier");
  for (const [i, a] of routes.entries()) {
    const half = (a.centers.length - 1) / 2;
    const diameters = a.centers.slice(0, half).map((p, j) => p.distanceTo(a.centers[j + half]));
    assert.ok(Math.max(...diameters) > 60, "vessels travel beyond their original small circles");
    assert.ok(Math.max(...diameters) / Math.min(...diameters) > 1.7, "routes are elongated");
    for (const b of routes.slice(0, i)) {
      const clearance = (a.radius + b.radius) ** 2;
      assert.ok(a.centers.every((p) => b.centers.every((q) => p.distanceToSquared(q) > clearance)),
        "swept routes remain separated regardless of phase");
    }
  }
  for (const time of [1, ferryRoute.nearestTime]) {
    update(time);
    t.diagnostic(`Ferry at ${time} s: x=${ferry.position.x.toFixed(2)}, z=${ferry.position.z.toFixed(2)}`);
  }
  t.diagnostic(`Ferry distance to mapped pier: ${ferryRoute.nearPier.toFixed(2)}–${ferryRoute.farPier.toFixed(2)} m`);
  t.diagnostic("Draw calls with everything visible: 3 for the 12 small craft, 1 for the ferry, 1 for their wakes");
});

test("without a mapped pier, small boats still animate and the ferry is omitted", () => {
  const { group, update } = boats({ ...vectors, areas: [] });
  assert.equal(group.children.length, 4);
  const [hulls] = group.children;
  const before = new Matrix4(), after = new Matrix4();
  hulls.getMatrixAt(0, before);
  update(1);
  hulls.getMatrixAt(0, after);
  assert.ok(!before.equals(after));
});

test("the batched wakes trail the boats and their full strips clear water and pier edges", () => {
  const { group, update } = boats(vectors);
  const [hulls, , , ferry, wakes] = group.children;
  assert.equal(wakes.name, "boat wakes (simulated)");
  assert.ok(wakes.isMesh && wakes.material.transparent && !wakes.material.depthWrite);
  const positions = wakes.geometry.attributes.position;
  const count = hulls.count + 1;
  const stride = positions.count / count;
  assert.equal(wakes.geometry.index.count, count * (stride / 2 - 1) * 6);
  const pose = new Matrix4(), heading = new Vector3(), center = new Vector3();
  const point = new Vector3(), midpoint = new Vector3(), trail = new Vector3();
  const corners = Array.from({ length: 4 }, () => new Vector3());
  for (let t = 0; t <= ferryPeriod; t++) {
    update(t);
    for (let slot = 0; slot < count; slot++) {
      if (slot < hulls.count) hulls.getMatrixAt(slot, pose);
      else {
        ferry.updateMatrix();
        pose.copy(ferry.matrix);
      }
      center.setFromMatrixPosition(pose);
      heading.set(0, 0, -1).transformDirection(pose);
      const first = slot * stride;
      trail.fromBufferAttribute(positions, first)
        .add(point.fromBufferAttribute(positions, first + 1)).multiplyScalar(0.5).sub(center);
      assert.ok(trail.dot(heading) < -2.6, "the wake starts behind the boat");
      for (let row = 0; row < stride - 2; row += 2) {
        midpoint.set(0, 0, 0);
        for (const [i, corner] of corners.entries()) {
          corner.fromBufferAttribute(positions, first + row + i);
          assert.ok(corner.y > 0.32 && wakes.geometry.boundingSphere.containsPoint(corner));
          midpoint.add(corner);
        }
        midpoint.multiplyScalar(0.25);
        const radius = Math.max(...corners.map((corner) => corner.distanceTo(midpoint)));
        const location = [midpoint.x, midpoint.z];
        // Test a disk enclosing both triangles, including the space between sampled vertices.
        assert.ok(water.some((a) => contains(location, a.rings) && distanceToEdges(midpoint, a.rings) > radius),
          "wake triangles remain within mapped water");
        assert.ok(piers.every((a) => !contains(location, a.rings) &&
          distanceToEdges(midpoint, a.rings) > radius + 10), "wake clears the pier and moored craft");
      }
    }
  }
});

test("no mapped water creates no wake or vessels", () => {
  const { group, update } = boats({ ...vectors, water: [] });
  assert.equal(group.children.length, 0);
  update(10);
});
