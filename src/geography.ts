import * as THREE from "three";

export type Point = [number, number];
export type Rings = Point[][];
export type Building = {
  id: string;
  rings: Rings;
  height: number;
  heightSource: string;
  source: string;
  name?: string;
  roofShape?: string;
  buildingType?: string;
  overtureId?: string;
  provider?: string;
  heightProvider?: string;
};
type PedestrianAccess = { generalAccess?: string; foot?: string };
type CrossingTags = { crossing?: string; "crossing:markings"?: string; "crossing:signals"?: string };
export type Road = {
  id: string;
  path: Point[];
  kind: string;
  width: number;
  widthSource?: "mapped" | "estimated";
  name?: string;
  oneway?: string | boolean;
  access?: string;
  bridge?: string;
  layer?: number;
  tunnel?: string;
  lanes?: string;
  "lanes:forward"?: string;
  "lanes:backward"?: string;
  surface?: string;
  maxspeed?: string;
  "maxspeed:forward"?: string;
  "maxspeed:backward"?: string;
  sidewalk?: string;
  "sidewalk:both"?: string;
  "sidewalk:left"?: string;
  "sidewalk:right"?: string;
  footway?: string;
  crossings?: ({ id: string; point: Point } & CrossingTags)[];
} & PedestrianAccess & CrossingTags;
export type Waterway = {
  id: string;
  path: Point[];
  kind: "stream" | "ditch" | "canal";
  layer?: number;
  tunnel?: string;
  name?: string;
  width?: number;
};
export type Area = { id: string; rings: Rings; kind?: string; name?: string } & PedestrianAccess;
export type Vectors = {
  meta: {
    crs: string;
    retrieved: string;
    areaM2: number;
    seaM2: number;
    areaKinds: Record<string, number>;
    footprintSources: Record<string, number>;
    roads: number;
    overtureCandidates: number;
    overtureMatchedOSM: number;
    overtureOverlapSuppressed: number;
    heightSources: Record<string, number>;
    footprintCleanup: {
      removedBySource: Record<"OpenStreetMap" | "Overture Maps", {
        degenerate: number;
        boundarySliver: number;
        tinyThin: number;
      }>;
      overtureSuppressed: number;
    };
    attribution: string;
    overtureRelease: string;
    rawSnapshot?: {
      retrievedUTC: string | null;
      sha256: Record<string, string>;
      osm: {
        apiVersion: string;
        inputs: Record<string, { generator: string | null; osmBase: string | null }>;
      };
    };
  };
  bbox: [number, number, number, number];
  origin: Point;
  bounds: [number, number, number, number];
  outline?: Point[];
  buildings: Building[];
  roads: Road[];
  waterways: Waterway[];
  areas: Area[];
  water: Area[];
  trees: { id: string; point: Point }[];
};
export type Terrain = {
  validSamples: number;
  credit: string;
  width: number;
  height: number;
  x0: number;
  z0: number;
  dx: number;
  dz: number;
  elevations: number[];
};
export type Height = (x: number, z: number) => number;

export function getHeight(t: Terrain): Height {
  return (x, z) => {
    const u = THREE.MathUtils.clamp((x - t.x0) / t.dx, 0, t.width - 1);
    const v = THREE.MathUtils.clamp((z - t.z0) / t.dz, 0, t.height - 1);
    const i = Math.min(t.width - 2, Math.floor(u)),
      j = Math.min(t.height - 2, Math.floor(v));
    const a = u - i,
      b = v - j,
      k = j * t.width + i,
      h = t.elevations;
    // Interpolate across the same diagonal as the terrain triangles.
    return a + b <= 1
      ? h[k] + a * (h[k + 1] - h[k]) + b * (h[k + t.width] - h[k])
      : h[k + t.width + 1] +
          (1 - a) * (h[k + t.width] - h[k + t.width + 1]) +
          (1 - b) * (h[k + 1] - h[k + t.width + 1]);
  };
}

export function hash(s: string) {
  let a = 2166136261;
  for (const c of s) a = Math.imul(a ^ c.charCodeAt(0), 16777619);
  return a >>> 0;
}
export function random(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
/**
 * UTM grid convergence gamma in radians at (lon, lat) in degrees:
 * gamma = atan(tan(dLon) * sin(lat)), dLon measured from the zone's central
 * meridian (zone = floor((lon + 180) / 6) + 1). First-order spherical formula;
 * the neglected terms are far below 0.001 deg inside one zone's central part.
 * Positive east of the central meridian (northern hemisphere): grid bearing =
 * true bearing - gamma, i.e. true north lies gamma to the WEST of grid north.
 */
export function gridConvergence(lon: number, lat: number) {
  const centralMeridian = (Math.floor((lon + 180) / 6) + 1) * 6 - 183,
    dLon = ((lon - centralMeridian) * Math.PI) / 180;
  return Math.atan(Math.tan(dLon) * Math.sin((lat * Math.PI) / 180));
}
export function bounds(ring: Point[]) {
  let x0 = Infinity,
    z0 = Infinity,
    x1 = -Infinity,
    z1 = -Infinity;
  for (const [x, z] of ring) {
    x0 = Math.min(x0, x);
    z0 = Math.min(z0, z);
    x1 = Math.max(x1, x);
    z1 = Math.max(z1, z);
  }
  return [x0, z0, x1, z1] as const;
}
export function inside([x, z]: Point, ring: Point[]) {
  let yes = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = ring[i],
      [c, d] = ring[j];
    if (b > z !== d > z && x < ((c - a) * (z - b)) / (d - b) + a) yes = !yes;
  }
  return yes;
}
export function contains(p: Point, rings: Rings) {
  return inside(p, rings[0]) && !rings.slice(1).some((r) => inside(p, r));
}
export function triangulate(rings: Rings) {
  const clean = rings
    .map((r) =>
      r.length > 1 &&
      r[0][0] === r[r.length - 1][0] &&
      r[0][1] === r[r.length - 1][1]
        ? r.slice(0, -1)
        : r,
    )
    .filter((r) => r.length >= 3);
  if (!clean.length)
    return {
      points: [] as Point[],
      faces: [] as number[][],
      rings: [] as Rings,
    };
  const vectors = clean.map((r) => r.map(([x, z]) => new THREE.Vector2(x, z)));
  return {
    points: clean.flat(),
    faces: THREE.ShapeUtils.triangulateShape(vectors[0], vectors.slice(1)),
    rings: clean,
  };
}

type Vertex = [number, number, number];
export class Triangles {
  positions: number[] = [];
  colors: number[] = [];
  uvs: number[] = [];
  lit: number[] = [];
  add(
    a: Vertex,
    b: Vertex,
    c: Vertex,
    color: THREE.Color,
    uv?: [Point, Point, Point],
    lit?: number,
  ) {
    this.positions.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) this.colors.push(color.r, color.g, color.b);
    if (uv) this.uvs.push(...uv[0], ...uv[1], ...uv[2]);
    if (lit !== undefined) this.lit.push(lit, lit, lit);
  }
  mesh(mat: THREE.Material) {
    const g = new THREE.BufferGeometry();
    g.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(this.positions, 3),
    );
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
    if (this.uvs.length)
      g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uvs, 2));
    if (this.lit.length)
      g.setAttribute("lit", new THREE.Float32BufferAttribute(this.lit, 1));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mat);
    mesh.receiveShadow = true;
    return mesh;
  }
}
export function clipPolygon(subject: Point[], a: Point, b: Point, sign: number) {
  const result: Point[] = [];
  const side = (p: Point) =>
    sign * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
  for (let i = 0; i < subject.length; i++) {
    const p = subject[i],
      q = subject[(i + 1) % subject.length],
      dp = side(p),
      dq = side(q);
    if (dp >= 0) result.push(p);
    if (dp * dq < 0) {
      const t = dp / (dp - dq);
      result.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
    }
  }
  return result;
}
// Clip the input triangle to the DEM grid, including the same diagonal as getHeight.
export function drapeTerrainTriangle(
  tri: Point[], t: Terrain, height: Height, dst: Triangles, color: THREE.Color, lift: number,
) {
  const [xmin, zmin, xmax, zmax] = bounds(tri);
  const firstCol = Math.max(0, Math.floor((xmin - t.x0) / t.dx));
  const lastCol = Math.min(t.width - 2, Math.floor((xmax - t.x0) / t.dx));
  const firstRow = Math.max(0, Math.floor((zmin - t.z0) / t.dz));
  const lastRow = Math.min(t.height - 2, Math.floor((zmax - t.z0) / t.dz));
  const vertex = ([x, z]: Point): Vertex => [x, height(x, z) + lift, z];
  for (let row = firstRow; row <= lastRow; row++)
    for (let col = firstCol; col <= lastCol; col++) {
      const x = t.x0 + col * t.dx, z = t.z0 + row * t.dz;
      const p: Point = [x, z], q: Point = [x + t.dx, z];
      const r: Point = [x, z + t.dz], s: Point = [x + t.dx, z + t.dz];
      const cell = clipPolygon(clipPolygon(clipPolygon(clipPolygon(tri, p, r, -1), r, s, -1), s, q, -1), q, p, -1);
      if (cell.length < 3) continue;
      for (const half of [clipPolygon(cell, r, q, -1), clipPolygon(cell, q, r, -1)])
        for (let i = 1; i < half.length - 1; i++)
          dst.add(vertex(half[0]), vertex(half[i]), vertex(half[i + 1]), color);
    }
}
// Drape polygon interiors as well as their boundaries over the elevation surface.
export function surface(
  rings: Rings,
  height: Height,
  dst: Triangles,
  hex: string,
  step = 14,
) {
  const { points, faces } = triangulate(rings),
    color = new THREE.Color(hex);
  function triangle(a: Point, b: Point, c: Point, depth: number) {
    const edges = [
      Math.hypot(a[0] - b[0], a[1] - b[1]),
      Math.hypot(b[0] - c[0], b[1] - c[1]),
      Math.hypot(c[0] - a[0], c[1] - a[1]),
    ];
    const longest = Math.max(...edges);
    if (longest > step && depth < 17) {
      const i = edges.indexOf(longest),
        p = [a, b, c],
        e = p[i],
        f = p[(i + 1) % 3],
        g = p[(i + 2) % 3];
      const m: Point = [(e[0] + f[0]) / 2, (e[1] + f[1]) / 2];
      triangle(e, m, g, depth + 1);
      triangle(m, f, g, depth + 1);
      return;
    }
    const v = ([x, z]: Point): Vertex => [x, height(x, z), z];
    dst.add(v(a), v(c), v(b), color);
  }
  for (const [a, b, c] of faces) triangle(points[a], points[b], points[c], 0);
}

// Shared GLSL value noise for procedural surface detail (walls, roofs, ground). No textures: evaluated in the fragment
// shader, so it costs no texture memory or transfer. `dt*` prefix avoids clashes with three.js shader chunks.
export const DETAIL_GLSL = `
float dtHash(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}
float dtNoise(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	f = f * f * (3. - 2. * f);
	return mix(mix(dtHash(i), dtHash(i + vec2(1., 0.)), f.x), mix(dtHash(i + vec2(0., 1.)), dtHash(i + vec2(1., 1.)), f.x), f.y);
}
float dtFbm(vec2 p) {
	return .5 * dtNoise(p) + .25 * dtNoise(p * 2.03 + 7.1) + .125 * dtNoise(p * 4.1 + 3.7);
}
`;
