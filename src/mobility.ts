import * as T from "three";
import type { Area, Road, Vectors, Point, Height } from "./geography";
import { Triangles, bounds, contains, random } from "./geography";

const paths = new Set([
  "footway",
  "pedestrian",
  "path",
  "steps",
  "bridleway",
  "cycleway",
  "corridor",
  "track",
]);
const avenue = new Set([
  "primary",
  "secondary",
  "trunk",
  "tertiary",
  "motorway",
]);
const length = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
// Cosmetic road palette by class (estimated look, not mapped): darker asphalt for main streets, lighter paving for
// pedestrian surfaces. Kerbs, sidewalks and markings derive from class and estimated width only.
const asphalt: Record<string, string> = {
  primary: "#76787a",
  trunk: "#76787a",
  motorway: "#76787a",
  secondary: "#808280",
  tertiary: "#8b8c88",
  residential: "#a19f97",
  living_street: "#a8a59a",
  service: "#9a968b",
};
const walkway = new Set(["footway", "pedestrian", "cycleway", "corridor"]);
const SIDEWALK_MIN = { main: 5, minor: 4.4 }; // metres; below this the width is at/near the clearance floor: no extra geometry
const PROMENADE_REACH = 25; // m from the coastline for a footway/pedestrian way to count as waterfront promenade
// Coast = water ring edges that are not the clipped data bounds (the study-area box is not a shoreline).
function coastline(water: Area[], bounds: [number, number, number, number]) {
  const [x0, z0, x1, z1] = bounds,
    near = (v: number, e: number) => Math.abs(v - e) < 25,
    segs: [Point, Point][] = [];
  for (const w of water)
    for (const ring of w.rings)
      for (let i = 1; i < ring.length; i++) {
        const a = ring[i - 1],
          b = ring[i];
        if (
          (near(a[0], x0) && near(b[0], x0)) ||
          (near(a[0], x1) && near(b[0], x1)) ||
          (near(a[1], z0) && near(b[1], z0)) ||
          (near(a[1], z1) && near(b[1], z1))
        )
          continue;
        segs.push([a, b]);
      }
  return (x: number, z: number) => {
    let best = Infinity;
    for (const [a, b] of segs) {
      const dx = b[0] - a[0],
        dz = b[1] - a[1],
        l2 = dx * dx + dz * dz,
        t = l2
          ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2))
          : 0;
      best = Math.min(best, Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz));
    }
    return best;
  };
}
export function streets(
  roads: Road[],
  height: Height,
  water: Area[] = [],
  bounds: [number, number, number, number] = [-1e9, -1e9, 1e9, 1e9],
) {
  const group = new T.Group(),
    surface = new Triangles(),
    coast = coastline(water, bounds);
  for (const r of roads) {
    const path = r.path.filter(
      (v, i, list) => i === 0 || length(v, list[i - 1]) > 0.01,
    );
    if (path.length < 2) continue;
    const pedestrian = paths.has(r.kind),
      main = avenue.has(r.kind),
      w = r.width / 2,
      edge = Math.min(0.62, r.width * 0.1); // keep in sync with SHOULDER_RATIO in pipeline/vectors.py
    const tangents = path.slice(1).map((b, i) => {
      const a = path[i],
        l = length(a, b);
      return [(b[0] - a[0]) / l, (b[1] - a[1]) / l] as Point;
    });
    const normals = path.map((_, i) => {
      const a = tangents[Math.max(0, i - 1)],
        b = tangents[Math.min(tangents.length - 1, i)];
      const x = -a[1] - b[1],
        z = a[0] + b[0],
        l = Math.hypot(x, z);
      if (l < 0.001) return [-b[1], b[0]] as Point;
      const m = Math.max(0.55, (-b[1] * x + b[0] * z) / l);
      return [x / (l * m), z / (l * m)] as Point;
    });
    const walk = pedestrian && walkway.has(r.kind),
      promenade =
        walk &&
        r.kind !== "cycleway" &&
        path.some((p) => coast(p[0], p[1]) < PROMENADE_REACH),
      sidewalk =
        !pedestrian &&
        r.width >= (main ? SIDEWALK_MIN.main : SIDEWALK_MIN.minor);
    // Seaward side of a promenade (+1 = +normal side): sum of which side of each vertex is nearer the coast.
    let seaward = 0;
    if (promenade)
      path.forEach((p, i) => {
        const o = w + 3,
          n = normals[i];
        seaward += Math.sign(
          coast(p[0] - n[0] * o, p[1] - n[1] * o) -
            coast(p[0] + n[0] * o, p[1] + n[1] * o),
        );
      });
    seaward = seaward >= 0 ? 1 : -1;
    const base = new T.Color(
        promenade
          ? "#efe6d3"
          : walk
            ? "#e4d8c1"
            : pedestrian
              ? "#d6c6ab"
              : (asphalt[r.kind] ?? "#a4a29a"),
      ),
      shoulder = new T.Color("#c7bfac"),
      curb = new T.Color(promenade ? "#bdb6a6" : "#bcb6a6"),
      pave = new T.Color("#d4cebe"),
      gutter = base.clone().multiplyScalar(0.84),
      paint = new T.Color("#e6dcc0"),
      solid =
        r.kind === "primary" || r.kind === "trunk" || r.kind === "motorway",
      roadY = pedestrian ? 0.27 : main ? 0.56 : 0.43;
    let travelled = 0;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i],
        n = normals[i - 1],
        m = normals[i],
        len = length(a, b),
        steps = Math.ceil(len / 5);
      const vertex = (
        t: number,
        offset: number,
        lift: number,
      ): [number, number, number] => {
        const x =
          a[0] + t * (b[0] - a[0]) + (n[0] + t * (m[0] - n[0])) * offset;
        const z =
          a[1] + t * (b[1] - a[1]) + (n[1] + t * (m[1] - n[1])) * offset;
        return [x, height(x, z) + lift, z];
      };
      // `flag` rides the `lit` attribute: 1 = paved promenade (block pattern in the road material shader).
      const strip = (
        lo: number,
        hi: number,
        left: number,
        right: number,
        y: number,
        c: T.Color,
        flag = 0,
      ) => {
        const p = vertex(lo, left, y),
          q = vertex(lo, right, y),
          r = vertex(hi, right, y),
          s = vertex(hi, left, y);
        surface.add(p, s, r, c, undefined, flag);
        surface.add(p, r, q, c, undefined, flag);
      };
      // Vertical kerb face along one side of the ribbon.
      const face = (
        lo: number,
        hi: number,
        off: number,
        y0: number,
        y1: number,
        c: T.Color,
      ) => {
        const p = vertex(lo, off, y0),
          q = vertex(lo, off, y1),
          r = vertex(hi, off, y1),
          s = vertex(hi, off, y0);
        surface.add(p, s, r, c, undefined, 0);
        surface.add(p, r, q, c, undefined, 0);
      };
      for (let j = 0; j < steps; j++) {
        const lo = j / steps,
          hi = (j + 1) / steps;
        if (sidewalk) {
          // The raised sidewalk reuses the P1.2 shoulder band, so it never grows past the cleared width.
          for (const side of [-1, 1]) {
            const near = side * w,
              far = side * (w + edge);
            face(lo, hi, near, roadY, roadY + 0.14, curb);
            strip(
              lo,
              hi,
              Math.min(near, far),
              Math.max(near, far),
              roadY + 0.14,
              pave,
            );
            strip(
              lo,
              hi,
              side < 0 ? -w : w - 0.25,
              side < 0 ? -w + 0.25 : w,
              roadY + 0.04,
              gutter,
            );
          }
        } else if (!pedestrian) {
          strip(lo, hi, -w - edge, -w, 0.33, shoulder);
          strip(lo, hi, w, w + edge, 0.33, shoulder);
        }
        strip(lo, hi, -w, w, roadY, base, promenade ? 1 : 0);
        if (promenade) {
          // Kerb line along the water edge: a raised ledge on the seaward side only.
          const edgeAt = seaward * w,
            inner = seaward * (w - 0.18);
          face(lo, hi, edgeAt, roadY, roadY + 0.1, curb);
          strip(
            lo,
            hi,
            Math.min(edgeAt, inner),
            Math.max(edgeAt, inner),
            roadY + 0.1,
            curb,
          );
        }
      }
      // Centre line on main roads only: solid on primary and above, dashed on secondary/tertiary.
      if (main && r.width >= 6) {
        const dash = solid ? 4.2 : 3;
        for (
          let pos = solid ? travelled : Math.ceil(travelled / 8) * 8;
          pos < travelled + len;
          pos += solid ? 4 : 8
        ) {
          strip(
            Math.max(0, (pos - travelled) / len),
            Math.min(1, (pos + dash - travelled) / len),
            -0.12,
            0.12,
            roadY + 0.08,
            paint,
          );
        }
      }
      travelled += len;
    }
  }
  if (surface.positions.length) {
    const mat = new T.MeshStandardMaterial({
      side: T.DoubleSide,
      vertexColors: true,
      roughness: 0.97,
    });
    // Waterfront promenade paving: cheap procedural running-bond block pattern, faded out when blocks drop
    // below a few pixels so the zoomed-out view stays flat and does not shimmer. Same single draw call.
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          "void main() {",
          "attribute float lit;\nvarying float vPave;\nvarying vec2 vPos;\nvoid main() {\n\tvPave = lit;",
        )
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\n\tvPos = transformed.xz;",
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "void main() {",
          "varying float vPave;\nvarying vec2 vPos;\nvoid main() {",
        )
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
	if (vPave > .5) {
		vec2 cell = vPos / vec2(.6, .3);
		cell.x += floor(cell.y) * .5;
		vec2 f = fract(cell);
		float h = fract(sin(dot(floor(cell), vec2(127.1, 311.7))) * 43758.5453);
		float fade = 1. - smoothstep(.25, .7, max(fwidth(cell.x), fwidth(cell.y)));
		float grout = 1. - smoothstep(.0, .09, min(f.x, f.y));
		diffuseColor.rgb *= 1. + fade * ((h - .5) * .08 - grout * .09);
	}`,
        );
    };
    group.add(surface.mesh(mat));
  }
  return group;
}

type Route = {
  path: Point[];
  distances: number[];
  total: number;
  width: number;
  oneWay: Road["oneway"];
};
function route(r: Road): Route {
  const distances = [0];
  for (let i = 1; i < r.path.length; i++)
    distances.push(distances[i - 1] + length(r.path[i - 1], r.path[i]));
  return {
    path: r.path,
    distances,
    total: distances[distances.length - 1],
    width: r.width,
    oneWay: r.oneway,
  };
}
export function traffic(roads: Road[], height: Height) {
  const group = new T.Group(),
    rng = random(9231);
  const routes = roads
    .filter(
      (r) =>
        !paths.has(r.kind) &&
        !["construction", "proposed", "raceway", "platform"].includes(r.kind) &&
        !["private", "no"].includes(
          (r as Road & { access?: string }).access ?? "",
        ),
    )
    .map(route)
    .filter((r) => r.total > 38);
  const count = Math.min(
    100,
    Math.round(routes.reduce((s, r) => s + r.total, 0) / 115),
  );
  const cars = Array.from({ length: count }, () => {
    const r = routes[Math.floor(rng() * routes.length)];
    return {
      r,
      s: rng() * r.total,
      speed: 3.2 + 4 * rng(),
      dir:
        r.oneWay === "-1"
          ? -1
          : r.oneWay === true || r.oneWay === "yes" || rng() > 0.5
            ? 1
            : -1,
    };
  });
  const body = new T.InstancedMesh(
    new T.BoxGeometry(1.7, 0.77, 3.9),
    new T.MeshStandardMaterial({ roughness: 0.56 }),
    count,
  );
  const glass = new T.InstancedMesh(
    new T.BoxGeometry(1.43, 0.61, 1.98),
    new T.MeshStandardMaterial({ color: "#536c73", roughness: 0.35 }),
    count,
  );
  const colors = [
    "#e6e4d5",
    "#faf7e9",
    "#b45442",
    "#53777a",
    "#d4a44e",
    "#596b74",
    "#83918b",
  ];
  cars.forEach((_, i) =>
    body.setColorAt(i, new T.Color(colors[Math.floor(rng() * colors.length)])),
  );
  group.add(body, glass);
  body.frustumCulled = glass.frustumCulled = false;
  const obj = new T.Object3D();
  const update = (dt: number) => {
    cars.forEach((c, i) => {
      const r = c.r;
      c.s = (c.s + c.dir * c.speed * dt + r.total) % r.total;
      let j = 1;
      while (j < r.path.length - 1 && r.distances[j] <= c.s) j++;
      const a = r.path[j - 1],
        b = r.path[j],
        seg = r.distances[j] - r.distances[j - 1],
        f = (c.s - r.distances[j - 1]) / Math.max(0.01, seg);
      const dx = (b[0] - a[0]) / Math.max(0.01, seg),
        dz = (b[1] - a[1]) / Math.max(0.01, seg),
        offset = Math.min(1.55, r.width * 0.19) * c.dir;
      const x = a[0] + f * (b[0] - a[0]) - dz * offset,
        z = a[1] + f * (b[1] - a[1]) + dx * offset;
      obj.rotation.y = Math.atan2(dx * c.dir, dz * c.dir);
      // Narrow streets (estimated widths can be about 2 m): slim the car so it stays on the ribbon.
      obj.scale.set(Math.min(1, Math.max(0.75, r.width / 2.4)), 1, 1);
      obj.position.set(x, height(x, z) + 1.14, z);
      obj.updateMatrix();
      body.setMatrixAt(i, obj.matrix);
      obj.position.y += 0.61;
      obj.updateMatrix();
      glass.setMatrixAt(i, obj.matrix);
    });
    body.instanceMatrix.needsUpdate = glass.instanceMatrix.needsUpdate = true;
  };
  update(0);
  return { group, update };
}

export function boats(v: Vectors) {
  const group = new T.Group(),
    rng = random(1144);
  const fleet: {
    obj: T.Group;
    p: Point;
    heading: number;
    phase: number;
    range: number;
  }[] = [];
  const hullShape = new T.Shape();
  hullShape.moveTo(-1.32, -3.6);
  hullShape.lineTo(1.32, -3.6);
  hullShape.lineTo(1.42, 1.3);
  hullShape.quadraticCurveTo(1.2, 2.8, 0, 4.1);
  hullShape.quadraticCurveTo(-1.2, 2.8, -1.42, 1.3);
  hullShape.closePath();
  const hull = new T.ExtrudeGeometry(hullShape, {
    depth: 0.65,
    bevelEnabled: true,
    bevelSegments: 1,
    steps: 1,
    bevelSize: 0.13,
    bevelThickness: 0.12,
  });
  hull.rotateX(-Math.PI / 2);
  const cabin = new T.BoxGeometry(1.9, 1.1, 2.6),
    lid = new T.BoxGeometry(2.2, 0.19, 2.9);
  const material = (color: string) =>
    new T.MeshStandardMaterial({ color, roughness: 0.76 });
  const white = material("#f1ead9"),
    glass = material("#5b767c"),
    blue = material("#537b8c");
  for (const area of v.water) {
    const [x0, z0, x1, z1] = bounds(area.rings[0]);
    const desired = Math.min(12, Math.round(((x1 - x0) * (z1 - z0)) / 17500));
    for (let k = 0, made = 0; k < 400 && made < desired; k++) {
      const p: Point = [x0 + rng() * (x1 - x0), z0 + rng() * (z1 - z0)];
      const heading = rng() * Math.PI * 2,
        range = 3 + rng() * 8;
      // Buffer every point on the animated route inside the mapped marine polygon.
      let fits = true;
      for (let d = -range - 5; d <= range + 6; d += 1.5)
        for (const lane of [-2, 0, 2]) {
          const x = p[0] + Math.sin(heading) * d + Math.cos(heading) * lane,
            z = p[1] + Math.cos(heading) * d - Math.sin(heading) * lane;
          if (!contains([x, z], area.rings)) fits = false;
        }
      if (!fits || fleet.some((b) => length(b.p, p) < 17)) continue;
      const o = new T.Group(),
        h = new T.Mesh(hull, white),
        c = new T.Mesh(cabin, glass),
        roof = new T.Mesh(lid, rng() > 0.55 ? blue : white);
      c.position.set(0, 1.05, 0.3);
      roof.position.set(0, 1.65, 0.3);
      o.add(h, c, roof);
      o.rotation.y = heading;
      const scale = 0.8 + rng() * 0.8;
      o.scale.setScalar(scale);
      group.add(o);
      fleet.push({ obj: o, p, heading, phase: rng() * 6.28, range });
      made++;
    }
  }
  const update = (time: number) => {
    for (const b of fleet) {
      const phase = time * 0.038 + b.phase,
        t = Math.sin(phase) * b.range;
      b.obj.position.set(
        b.p[0] + Math.sin(b.heading) * t,
        0.35 + Math.sin(time * 0.9 + b.phase) * 0.07,
        b.p[1] + Math.cos(b.heading) * t,
      );
      b.obj.rotation.z = Math.sin(time * 0.7 + b.phase) * 0.024;
    }
  };
  update(0);
  return { group, update };
}
