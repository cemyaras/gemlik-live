// Run with node --test scripts/vegetation-clearance.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Matrix4, Vector3 } from "three";

const root = fileURLToPath(new URL("..", import.meta.url));
const { outputFiles } = await build({
  stdin: {
    contents: [
      'export { vegetation } from "./src/landscape";',
      'export { streets } from "./src/mobility";',
      'export { buildRoadProfiles } from "./src/bridges";',
      'export { getHeight, triangulate } from "./src/geography";',
    ].join("\n"),
    resolveDir: root,
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
});
const { vegetation, streets, buildRoadProfiles, getHeight, triangulate } = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`
);
const vectors = JSON.parse(readFileSync(new URL("../public/data/vectors.json", import.meta.url)));
const height = getHeight(JSON.parse(readFileSync(new URL("../public/data/terrain.json", import.meta.url))));
const waterPolygons = [...vectors.water, ...vectors.areas.filter(({ kind }) => kind === "water")];
const profiles = buildRoadProfiles(vectors.roads, vectors.waterways, height, waterPolygons);
const streetsGroup = streets(vectors.roads, height, vectors.water, vectors.bounds, vectors.buildings, profiles);
const streetSurface = streetsGroup.getObjectByName("Street surface").geometry;
const position = streetSurface.attributes.position;

function footprint(points) {
  const xs = points.map(([x]) => x);
  const zs = points.map(([, z]) => z);
  return { points, minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
}
function triangles(features) {
  return features.flatMap(({ rings }) => {
    const { points, faces } = triangulate(rings);
    return faces.map((face) => footprint(face.map((index) => points[index])));
  });
}

// Bucket on X only to keep the full-extract cross-check fast.
function obstacleLookup(triangles) {
  const bins = new Map();
  const bin = (x) => Math.floor(x / 20);
  for (const triangle of triangles) {
    for (let i = bin(triangle.minX); i <= bin(triangle.maxX); i++) {
      if (!bins.has(i)) bins.set(i, []);
      bins.get(i).push(triangle);
    }
  }
  return (x, z, radius) => {
    for (let i = bin(x - radius); i <= bin(x + radius); i++) {
      if (bins.get(i)?.some((triangle) => intersects(x, z, radius, triangle))) return true;
    }
    return false;
  };
}

function intersects(x, z, radius, { points, minX, maxX, minZ, maxZ }) {
  if (maxX < x - radius || minX > x + radius || maxZ < z - radius || minZ > z + radius) return false;
  let positive = false, negative = false, nondegenerate = false;
  for (let i = 0; i < 3; i++) {
    const [ax, az] = points[i], [bx, bz] = points[(i + 1) % 3];
    const dx = bx - ax, dz = bz - az;
    const along = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    if (Math.hypot(x - ax - along * dx, z - az - along * dz) <= radius) return true;
    const cross = dx * (z - az) - dz * (x - ax);
    positive ||= cross > 0;
    negative ||= cross < 0;
    const [cx, cz] = points[(i + 2) % 3];
    nondegenerate ||= dx * (cz - az) !== dz * (cx - ax);
  }
  return nondegenerate && !(positive && negative);
}

test("all vegetation instances clear building footprints and rendered roads and paths", () => {
  // Check generated trees independently of mapped tree placements.
  assert.equal(vectors.trees.length, 0, "Check placement with the extract's actual seed stream");
  const group = vegetation(vectors, height, streetSurface);
  const repeated = vegetation(vectors, height, streetSurface);
  const hitsBuildings = obstacleLookup(triangles(vectors.buildings));
  const hitsPedestrianAreas = obstacleLookup(triangles(vectors.areas.filter(({ kind }) => kind === "pedestrian")));
  const roadTriangles = [];
  for (let i = 0; i < position.count; i += 3) {
    roadTriangles.push(footprint([i, i + 1, i + 2].map((j) => [position.getX(j), position.getZ(j)])));
  }
  const hitsRoads = obstacleLookup(roadTriangles);
  const overlaps = { buildings: 0, roadsAndPaths: 0, pedestrianAreas: 0 };
  const [trunk, broad, spire, pine, olive] = group.children;
  const treeCount = broad.count / 2 + spire.count + pine.count + olive.count;
  const matrix = new Matrix4(), vertex = new Vector3();
  group.children.forEach((mesh, meshIndex) => {
    const duplicate = repeated.children[meshIndex];
    assert.equal(mesh.count, duplicate.count);
    assert.deepEqual(mesh.instanceMatrix.array, duplicate.instanceMatrix.array);
    if (mesh.instanceColor) assert.deepEqual(mesh.instanceColor.array, duplicate.instanceColor.array);
    const vertices = mesh.geometry.attributes.position;
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix);
      const x = matrix.elements[12], z = matrix.elements[14];
      let radius = 0;
      for (let j = 0; j < vertices.count; j++) {
        vertex.fromBufferAttribute(vertices, j).applyMatrix4(matrix);
        radius = Math.max(radius, Math.hypot(vertex.x - x, vertex.z - z));
      }
      overlaps.buildings += Number(hitsBuildings(x, z, radius));
      overlaps.roadsAndPaths += Number(hitsRoads(x, z, radius));
      overlaps.pedestrianAreas += Number(hitsPedestrianAreas(x, z, radius));
    }
  });
  console.log(JSON.stringify({ treeCount, trunks: trunk.count, broadleaf: broad.count / 2, spire: spire.count, pine: pine.count, olive: olive.count, overlaps }));
  assert.ok(treeCount > 0);
  assert.deepEqual(overlaps, { buildings: 0, roadsAndPaths: 0, pedestrianAreas: 0 });
});
