import * as T from "three";
import { bounds, clipPolygon, contains, drapeTerrainTriangle, Triangles, triangulate } from "./geography";
import type { Area, Height, Point, Road, Terrain, Waterway } from "./geography";

export const PROFILE_STEP = 2.5;
const APPROACH_GRADE = 0.16;
const ROAD_CLEARANCE = 4.6;
const MAX_ESTIMATED_LIFT = 10;
const WATER_LIFT = 0.21;
const WATER_CLEARANCE = 0.38;

export const isBridge = (r: Road) => !!r.bridge && r.bridge !== "no";
export const isTunnel = (r: Road) => !!r.tunnel && r.tunnel !== "no";
export const surfaceWaterway = (w: Waterway) => (!w.tunnel || w.tunnel === "no") && (w.layer ?? 0) >= 0;
const waterWidth = (w: Waterway) => w.width ?? { ditch: 2, stream: 4, canal: 4 }[w.kind];
const pointKey = ([x, z]: Point) => `${x},${z}`;
const length = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const mix = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export const roadPath = (path: Point[]) => path.filter((p, i) => i === 0 || length(p, path[i - 1]) > 0.01);

type Segment = { a: Point; b: Point; distance: number; length: number };
type Node = { point: Point; offset: number; links: [Node, number][] };
type Sample = { distance: number; node: Node };
type Profile = { depth: number; sample: (distance: number) => number };
export type RoadProfiles = ReadonlyMap<string, Profile>;

function segments(path: Point[]) {
  let distance = 0;
  return path.slice(1).map((b, i) => {
    const a = path[i], span = length(a, b);
    const segment = { a, b, distance, length: span };
    distance += span;
    return segment;
  });
}

function intersect(a: Segment, b: Segment) {
  if (Math.max(a.a[0], a.b[0]) < Math.min(b.a[0], b.b[0]) ||
      Math.max(b.a[0], b.b[0]) < Math.min(a.a[0], a.b[0]) ||
      Math.max(a.a[1], a.b[1]) < Math.min(b.a[1], b.b[1]) ||
      Math.max(b.a[1], b.b[1]) < Math.min(a.a[1], a.b[1])) return;
  const ax = a.b[0] - a.a[0], az = a.b[1] - a.a[1],
    bx = b.b[0] - b.a[0], bz = b.b[1] - b.a[1],
    x = b.a[0] - a.a[0], z = b.a[1] - a.a[1],
    cross = ax * bz - az * bx;
  if (Math.abs(cross) < 1e-7) return;
  const t = (x * bz - z * bx) / cross, u = (x * az - z * ax) / cross;
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1)
    return { t, u, sine: Math.abs(cross) / (a.length * b.length) };
}

function mappedWetIntervals(segment: Segment, halfWidth: number, triangles: Point[][]) {
  const { a, b, length: span, distance } = segment;
  const ux = (b[0] - a[0]) / span, uz = (b[1] - a[1]) / span;
  const nx = -uz * halfWidth, nz = ux * halfWidth;
  const p: Point = [a[0] - nx, a[1] - nz], q: Point = [a[0] + nx, a[1] + nz];
  const r: Point = [b[0] + nx, b[1] + nz], s: Point = [b[0] - nx, b[1] - nz];
  const [xmin, zmin, xmax, zmax] = bounds([p, q, r, s]);
  const intervals: [number, number][] = [];
  for (const tri of triangles) {
    if (tri.every(([x]) => x < xmin) || tri.every(([x]) => x > xmax) ||
        tri.every(([, z]) => z < zmin) || tri.every(([, z]) => z > zmax)) continue;
    const overlap = clipPolygon(clipPolygon(clipPolygon(clipPolygon(tri, p, q, -1),
      q, r, -1), r, s, -1), s, p, -1);
    if (overlap.length < 3) continue;
    const stations = overlap.map(([x, z]) => distance + (x - a[0]) * ux + (z - a[1]) * uz);
    intervals.push([Math.min(...stations), Math.max(...stations)]);
  }
  return intervals;
}

function sampler(samples: Sample[]) {
  return (distance: number) => {
    let lo = 0, hi = samples.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (distance < samples[mid].distance) hi = mid;
      else lo = mid;
    }
    const a = samples[lo], b = samples[hi];
    if (distance <= a.distance) return a.node.offset;
    if (distance >= b.distance) return b.node.offset;
    return a.node.offset + (b.node.offset - a.node.offset) * (distance - a.distance) / (b.distance - a.distance);
  };
}

// Spread the minimum deck lifts into connected approaches. Only original path vertices
// can join roads, so a planar crossing between densified segments never creates a junction.
export function buildRoadProfiles(
  roads: Road[], waterways: Waterway[], height: Height, polygons: Area[] = [],
): RoadProfiles {
  const shared = new Map<string, Node>();
  const newNode = (point: Point): Node => ({ point, offset: 0, links: [] });
  const original = (point: Point) => {
    const key = pointKey(point);
    const node = shared.get(key) ?? newNode(point);
    shared.set(key, node);
    return node;
  };
  const network = roads.filter((r) => !isTunnel(r)).map((road) => {
    const path = roadPath(road.path), line = segments(path), samples: Sample[] = [];
    if (line.length) samples.push({ distance: 0, node: original(path[0]) });
    for (const segment of line) {
      const steps = Math.ceil(segment.length / PROFILE_STEP);
      for (let j = 1; j <= steps; j++) {
        const previous = samples[samples.length - 1].node;
        const node = j === steps ? original(segment.b) : newNode(mix(segment.a, segment.b, j / steps));
        const span = segment.length / steps;
        previous.links.push([node, span]);
        node.links.push([previous, span]);
        samples.push({ distance: segment.distance + j * span, node });
      }
    }
    return { road, line, samples, sample: sampler(samples), depth: 0 };
  }).filter((entry) => entry.samples.length > 1);
  const water = waterways.filter(surfaceWaterway).map((w) => ({
    line: segments(roadPath(w.path)), width: waterWidth(w),
  }));
  const mappedWater = polygons.flatMap(({ rings }) => {
    const { points, faces } = triangulate(rings);
    return faces.map((face) => face.map((index) => points[index]));
  });
  const requirements: { node: Node; lift: number; lower: () => number }[] = [];
  for (const upper of network) {
    if (!isBridge(upper.road)) continue;
    const halfWidth = upper.road.width / 2 + Math.min(0.62, upper.road.width * 0.1);
    const wet: [number, number][] = [];
    for (const a of upper.line) {
      wet.push(...mappedWetIntervals(a, halfWidth, mappedWater));
      for (const w of water)
        for (const b of w.line) {
          const hit = intersect(a, b);
          if (hit) {
            const at = a.distance + hit.t * a.length;
            const reach = (w.width / 2 + halfWidth * Math.sqrt(Math.max(0, 1 - hit.sine ** 2))) / hit.sine;
            wet.push([at - reach, at + reach]);
          }
        }
    }
    upper.depth = wet.length ? 0.3 : upper.road.bridge === "viaduct" ? 0.9 : 0.65;
    // Include the samples bracketing each wet interval so interpolated deck heights
    // retain clearance all the way out to the mapped bank and across polygon-only water.
    for (const { node, distance } of upper.samples)
      if (wet.some(([from, to]) => distance >= from - PROFILE_STEP && distance <= to + PROFILE_STEP))
        requirements.push({ node, lift: WATER_LIFT + WATER_CLEARANCE + upper.depth, lower: () => 0 });
    let roadCrossing = false;
    for (const lower of network) {
      if (lower === upper || (lower.road.layer ?? 0) >= (upper.road.layer ?? 1)) continue;
      for (const a of upper.line)
        for (const b of lower.line) {
          const hit = intersect(a, b);
          if (!hit) continue;
          // Test the original endpoint coordinates instead of a reconstructed intersection
          // coordinate, which can differ by an ulp even for an exact junction.
          const aEnd = hit.t < 1e-7 ? a.a : hit.t > 1 - 1e-7 ? a.b : undefined;
          const bEnd = hit.u < 1e-7 ? b.a : hit.u > 1 - 1e-7 ? b.b : undefined;
          if (aEnd && bEnd && pointKey(aEnd) === pointKey(bEnd)) continue;
          const crossPoint = mix(a.a, a.b, hit.t);
          roadCrossing = true;
          const at = a.distance + hit.t * a.length, below = b.distance + hit.u * b.length;
          const corridor = (lower.road.width / 2 + upper.road.width / 2 * Math.sqrt(Math.max(0, 1 - hit.sine ** 2))) /
            Math.max(0.2, hit.sine);
          const reach = Math.min(a.length + corridor, corridor + PROFILE_STEP);
          for (const { node, distance } of upper.samples) {
            if (Math.abs(distance - at) > reach) continue;
            const grade = height(...crossPoint) - height(...node.point);
            requirements.push({
              node,
              lift: grade + ROAD_CLEARANCE + upper.depth + 0.3,
              lower: () => lower.sample(below),
            });
          }
        }
    }
    if (!wet.length && !roadCrossing) {
      const first = upper.samples[0], last = upper.samples[upper.samples.length - 1];
      // An isolated viaduct end can be cut by the study outline. Keep it elevated
      // through that edge, letting the connected end meet the approach.
      for (const end of [first, last])
        if (upper.road.bridge === "viaduct" && end.node.links.length === 1)
          requirements.push({ node: end.node, lift: 4, lower: () => 0 });
      const mid = upper.samples[Math.floor(upper.samples.length / 2)];
      requirements.push({ node: mid.node, lift: Math.min(2, last.distance * APPROACH_GRADE / 2), lower: () => 0 });
    }
  }

  // Iterate after propagation because a lower road may itself be a raised ramp.
  // Bound the estimate if a short loop prevents both clearance and the approach grade.
  for (let round = 0; round < 12; round++) {
    const changed: Node[] = [];
    for (const { node, lift, lower } of requirements) {
      const next = Math.min(MAX_ESTIMATED_LIFT, lift + lower());
      if (next <= node.offset + 0.001) continue;
      node.offset = next;
      changed.push(node);
    }
    if (!changed.length) break;
    for (let i = 0; i < changed.length; i++) {
      const node = changed[i];
      for (const [next, distance] of node.links) {
        const lift = node.offset - distance * APPROACH_GRADE;
        if (lift <= next.offset + 0.001) continue;
        next.offset = lift;
        changed.push(next);
      }
    }
  }
  return new Map(network.filter((r) => r.depth || r.samples.some((s) => s.node.offset > 0))
    .map(({ road, depth, sample }) => [road.id, { depth, sample }]));
}

export function waterwayMesh(waterways: Waterway[], polygons: Area[], terrain: Terrain, height: Height) {
  const surface = new Triangles(), shoreline = new T.Color("#8c927b");
  const colors = { ditch: new T.Color("#547e79"), stream: new T.Color("#4e8c88"), canal: new T.Color("#5b8580") };
  for (const w of waterways.filter(surfaceWaterway)) {
    const path = roadPath(w.path), line = segments(path), width = waterWidth(w);
    if (!line.length) continue;
    const frames = line.map(({ a, b, length: span }) =>
      [-(b[1] - a[1]) / span, (b[0] - a[0]) / span] as Point);
    const normals = path.map((_, i): Point => {
      const a = frames[Math.max(0, i - 1)], b = frames[Math.min(i, frames.length - 1)];
      const x = a[0] + b[0], z = a[1] + b[1];
      const m = x * b[0] + z * b[1];
      return m > 0.8 ? [x / m, z / m] : b;
    });
    for (let i = 0; i < line.length; i++) {
      const { a, b, length: span } = line[i], steps = Math.ceil(span / PROFILE_STEP);
      const vertex = (t: number, off: number): Point => {
        const [x, z] = mix(a, b, t), [nx, nz] = mix(normals[i], normals[i + 1], t);
        return [x + off * nx, z + off * nz];
      };
      const strip = (lo: number, hi: number, left: number, right: number, lift: number, color: T.Color) => {
        const p = vertex(lo, left), q = vertex(lo, right), r = vertex(hi, right), s = vertex(hi, left);
        drapeTerrainTriangle([p, s, r], terrain, height, surface, color, lift);
        drapeTerrainTriangle([p, r, q], terrain, height, surface, color, lift);
      };
      for (let j = 0; j < steps; j++) {
        const lo = j / steps, hi = (j + 1) / steps, p = mix(a, b, (lo + hi) / 2);
        if (polygons.some((area) => contains(p, area.rings))) continue;
        const half = width / 2;
        strip(lo, hi, -half, half, WATER_LIFT, colors[w.kind]);
        strip(lo, hi, -half - 0.18, -half, WATER_LIFT - 0.02, shoreline);
        strip(lo, hi, half, half + 0.18, WATER_LIFT - 0.02, shoreline);
      }
    }
  }
  const mesh = surface.mesh(new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.74, side: T.DoubleSide }));
  mesh.name = "Surface waterways";
  return mesh;
}
