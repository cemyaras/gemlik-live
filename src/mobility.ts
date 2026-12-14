import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Area, Building, Road, Vectors, Point, Height } from "./geography";
import { Triangles, bounds, contains, hash, random } from "./geography";
import { isMarketLane } from "./market";
import clockTower from "./clock-tower.json";
import { footpathKinds } from "./traffic";
import { isBridge, isTunnel, PROFILE_STEP, roadPath } from "./bridges";
import type { RoadProfiles } from "./bridges";
export { traffic } from "./traffic";

// Promenade street furniture templates (estimated look from owner-supplied reference photographs): each is one merged
// vertex-coloured geometry drawn as one InstancedMesh. Local frame: +z = front, origin on the ground.
function furniture(parts: [T.BufferGeometry, string, number, number, number][]) {
  const c = new T.Color(),
    list = parts.map(([g, hex, x, y, z]) => {
      g.translate(x, y, z);
      c.set(hex);
      const n = g.attributes.position.count,
        a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
      g.setAttribute("color", new T.BufferAttribute(a, 3));
      return g.index ? g.toNonIndexed() : g;
    }),
    merged = mergeGeometries(list)!;
  list.forEach((g) => g.dispose());
  return merged;
}
const box = (w: number, h: number, d: number) => new T.BoxGeometry(w, h, d);
const cyl = (r0: number, r1: number, h: number, s = 6) => new T.CylinderGeometry(r0, r1, h, s);
const furnitureGeometry = {
  // Double-arm street lamp: pole, cross arm across the path, a lamp head at each end.
  lamp: () =>
    furniture([
      [cyl(0.08, 0.11, 5.2), "#3a3d42", 0, 2.6, 0],
      [box(2.6, 0.08, 0.08), "#3a3d42", 0, 5.1, 0],
      [box(0.5, 0.1, 0.22), "#e8e3d2", -1.3, 5.02, 0],
      [box(0.5, 0.1, 0.22), "#e8e3d2", 1.3, 5.02, 0],
    ]),
  // Wooden-slat bench with a dark metal frame; the backrest is behind (-z).
  bench: () =>
    furniture([
      [box(1.7, 0.06, 0.45), "#6b4a35", 0, 0.45, 0.05],
      [box(1.7, 0.34, 0.05), "#6b4a35", 0, 0.74, -0.2],
      [box(0.06, 0.45, 0.5), "#33363a", -0.75, 0.22, 0],
      [box(0.06, 0.45, 0.5), "#33363a", 0.75, 0.22, 0],
    ]),
  // Closed cream umbrella on a weighted base.
  umbrella: () =>
    furniture([
      [cyl(0.03, 0.03, 2.5), "#f4f2ec", 0, 1.25, 0],
      [cyl(0.2, 0.02, 1.7, 7), "#e7dcc6", 0, 2.1, 0],
      [box(0.8, 0.14, 0.8), "#d8d6cf", 0, 0.07, 0],
    ]),
  // Small cafe kiosk with a green pyramid roof.
  kiosk: () =>
    furniture([
      [box(3, 2.2, 2.4), "#ddd5c2", 0, 1.1, 0],
      [new T.ConeGeometry(2.9, 0.9, 4).rotateY(Math.PI / 4), "#4f8a55", 0, 2.65, 0],
      [box(1.6, 0.9, 0.05), "#8a6a4a", 0, 1.3, 1.22],
    ]),
};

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
const TOWER_JUNCTION_RADIUS = 38; // m: includes the split approach roads that merge into the roundabout
const PROMENADE_REACH = 25; // m from the coastline for a footway/pedestrian way to count as waterfront promenade
// Rendered promenade band (estimated from owner-supplied photographs: ~5-8 m wide; the mapped footway is ~2 m). Only the
// drawn band widens, the mapped width and centreline in the data are unchanged. It is clamped per vertex so it stops
// short of the sea and building footprints.
const PROMENADE_TARGET = 5; // m total drawn width
const PROMENADE_SEA_CLEAR = 0.9; // m kept between the seaward edge (ledge/wall) and the coastline
const PROMENADE_BUILDING_CLEAR = 0.4; // m kept between the band and any building footprint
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
// Distance from a point to the nearest building footprint (0 inside one), over the buildings near a bounding box.
function footprintClearance(buildings: Building[]) {
  const boxes = buildings.map((b) => {
    const pts = b.rings.flat();
    return {
      rings: b.rings,
      x0: Math.min(...pts.map((p) => p[0])),
      x1: Math.max(...pts.map((p) => p[0])),
      z0: Math.min(...pts.map((p) => p[1])),
      z1: Math.max(...pts.map((p) => p[1])),
    };
  });
  return (path: Point[], pad: number) => {
    const x0 = Math.min(...path.map((p) => p[0])) - pad,
      x1 = Math.max(...path.map((p) => p[0])) + pad,
      z0 = Math.min(...path.map((p) => p[1])) - pad,
      z1 = Math.max(...path.map((p) => p[1])) + pad,
      near = boxes.filter((b) => b.x1 >= x0 && b.x0 <= x1 && b.z1 >= z0 && b.z0 <= z1);
    return (x: number, z: number) => {
      let best = Infinity;
      for (const b of near) {
        let inside = false;
        for (const ring of b.rings)
          for (let i = 1; i < ring.length; i++) {
            const [ax, az] = ring[i - 1],
              [bx, bz] = ring[i];
            if (az > z !== bz > z && x < ax + ((z - az) / (bz - az)) * (bx - ax)) inside = !inside;
            const dx = bx - ax,
              dz = bz - az,
              l2 = dx * dx + dz * dz,
              t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
            best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz));
          }
        if (inside) return 0;
      }
      return best;
    };
  };
}
export function streets(
  roads: Road[],
  height: Height,
  water: Area[] = [],
  bounds: [number, number, number, number] = [-1e9, -1e9, 1e9, 1e9],
  buildings: Building[] = [],
  profiles?: RoadProfiles,
) {
  const group = new T.Group(),
    surface = new Triangles(),
    coast = coastline(water, bounds),
    clearance = footprintClearance(buildings),
    // Promenade props (estimated positions, seeded per road id): rock blocks and furniture instances.
    rocks: { m: T.Matrix4; c: T.Color }[] = [],
    props = {
      lamp: [] as T.Matrix4[],
      bench: [] as T.Matrix4[],
      umbrella: [] as T.Matrix4[],
      kiosk: [] as T.Matrix4[],
    },
    o = new T.Object3D(),
    put = (list: T.Matrix4[], x: number, y: number, z: number, yaw: number, s = 1) => {
      o.position.set(x, y, z);
      o.rotation.set(0, yaw, 0);
      o.scale.setScalar(s);
      o.updateMatrix();
      list.push(o.matrix.clone());
    };
  const fascia = new T.Color("#aaa59a"), rail = new T.Color("#747b7b");
  for (const r of roads) {
    if (isTunnel(r)) continue;
    const bridge = isBridge(r), profile = profiles?.get(r.id), path = roadPath(r.path);
    if (path.length < 2) continue;
    const pedestrian = footpathKinds.has(r.kind),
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
      cobbled = isMarketLane(r), // dark grey setts tone on the old market lanes (estimated, market.ts)
      promenade =
        !bridge && walk &&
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
    // Drawn half-widths per vertex (seaward / landward of the centreline). Non-promenade roads use the mapped half-width.
    // Promenade: seaward grows to 2.5 m where the coast allows, landward fills the rest up to the 5 m target; both stop
    // short of the sea and of building footprints (sampled every ~2.5 m along each segment, min per vertex).
    const hs = path.map(() => w),
      hl = path.map(() => w),
      onPath = promenade ? clearance(path, PROMENADE_TARGET + 3) : () => Infinity;
    if (promenade) {
      const seaMax = path.map(() => Infinity),
        landMax = path.map(() => Infinity);
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1],
          b = path[i],
          k = Math.max(1, Math.ceil(length(a, b) / 2.5));
        for (let j = 0; j <= k; j++) {
          const x = a[0] + ((b[0] - a[0]) * j) / k,
            z = a[1] + ((b[1] - a[1]) * j) / k,
            sea = coast(x, z) - PROMENADE_SEA_CLEAR,
            land = onPath(x, z) - PROMENADE_BUILDING_CLEAR;
          for (const v of [i - 1, i]) {
            seaMax[v] = Math.min(seaMax[v], sea);
            landMax[v] = Math.min(landMax[v], land);
          }
        }
      }
      path.forEach((_, i) => {
        hs[i] = Math.max(w, Math.min(PROMENADE_TARGET / 2, seaMax[i]));
        hl[i] = Math.max(w, Math.min(PROMENADE_TARGET - hs[i], landMax[i]));
      });
    }
    // Promenade variants (estimated): dark grey stone slabs (flag 1) or pinkish-beige interlocking pavers (flag 3),
    // chosen per road id; a light border band (flag 2) with a red edge line runs along both sides.
    const pr = random(hash(r.id + ":promenade")),
      pink = pr() < 0.45,
      band = new T.Color("#d2d2cd"),
      redLine = new T.Color("#b8574e"),
      concrete = { top: new T.Color("#d6d4cc"), sea: new T.Color("#aeaca4"), land: new T.Color("#bfbdb5") },
      pitch = { lamp: 24, bench: 34, umbrella: 28, kiosk: 130 },
      next = {
        lamp: pr() * pitch.lamp,
        bench: pr() * pitch.bench,
        umbrella: pr() * pitch.umbrella,
        kiosk: 40 + pr() * pitch.kiosk,
      };
    const base = new T.Color(
        promenade
          ? pink
            ? "#d9c0ae"
            : "#6c6f74"
          : walk
            ? "#e4d8c1"
            : pedestrian
              ? "#d6c6ab"
              : (cobbled ? "#7c7b78" : asphalt[r.kind]) ?? "#a4a29a",
      ),
      shoulder = new T.Color("#c7bfac"),
      curb = new T.Color(promenade ? "#bdb6a6" : "#bcb6a6"),
      pave = new T.Color("#d4cebe"),
      gutter = base.clone().multiplyScalar(0.84),
      paint = new T.Color("#e6dcc0"),
      edgeLine = new T.Color("#ecebe4"), // white edge line (estimated)
      kerbTrim = new T.Color("#4d8a63"), // green-painted kerb top (owner-supplied reference photographs; main roads only)
      solid =
        r.kind === "primary" || r.kind === "trunk" || r.kind === "motorway",
      roadY = pedestrian ? 0.27 : main ? 0.56 : 0.43;
    const total = bridge ? path.slice(1).reduce((sum, p, i) => sum + length(path[i], p), 0) : 0;
    let travelled = 0;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i],
        n = normals[i - 1],
        m = normals[i],
        len = length(a, b),
        steps = Math.ceil(len / (profile ? PROFILE_STEP : 5));
      const vertex = (
        t: number,
        offset: number,
        lift: number,
      ): [number, number, number] => {
        const x =
          a[0] + t * (b[0] - a[0]) + (n[0] + t * (m[0] - n[0])) * offset;
        const z =
          a[1] + t * (b[1] - a[1]) + (n[1] + t * (m[1] - n[1])) * offset;
        return [x, height(x, z) + (profile?.sample(travelled + t * len) ?? 0) + lift, z];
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
      const splitAtTower = (
        lo: number,
        hi: number,
        offset: number,
        outside: (lo: number, hi: number) => void,
        inside?: (lo: number, hi: number) => void,
      ) => {
        // Split at the junction boundary independently of the road's 5 m subdivisions.
        const [x0, , z0] = vertex(lo, offset, 0);
        const [x1, , z1] = vertex(hi, offset, 0);
        const dx = x1 - x0,
          dz = z1 - z0,
          x = x0 - clockTower.x,
          z = z0 - clockTower.z,
          lengthSq = dx * dx + dz * dz,
          projection = x * dx + z * dz,
          distanceSq = x * x + z * z - TOWER_JUNCTION_RADIUS ** 2,
          crossing = projection * projection - lengthSq * distanceSq;
        if (crossing <= 0) {
          if (distanceSq < 0) inside?.(lo, hi);
          else outside(lo, hi);
          return;
        }
        const reach = Math.sqrt(crossing),
          enter = lo + ((-projection - reach) / lengthSq) * (hi - lo),
          exit = lo + ((-projection + reach) / lengthSq) * (hi - lo);
        if (enter > lo) outside(lo, Math.min(hi, enter));
        if (exit < hi) outside(Math.max(lo, exit), hi);
        if (enter < hi && exit > lo) inside?.(Math.max(lo, enter), Math.min(hi, exit));
      };
      const marking = (lo: number, hi: number, left: number, right: number, y: number, color: T.Color) =>
        splitAtTower(lo, hi, (left + right) / 2, (from, to) => strip(from, to, left, right, y, color));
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
      // Half-widths at parameter t of this segment: seaward / landward, and the +normal / -normal side.
      const wsAt = (t: number) => hs[i - 1] + (hs[i] - hs[i - 1]) * t,
        wlAt = (t: number) => hl[i - 1] + (hl[i] - hl[i - 1]) * t;
      const wallHere =
        promenade &&
        coast((a[0] + b[0]) / 2 + (n[0] + m[0]) * 0.5 * seaward * w, (a[1] + b[1]) / 2 + (n[1] + m[1]) * 0.5 * seaward * w) <
          9;
      for (let j = 0; j < steps; j++) {
        const lo = j / steps,
          hi = (j + 1) / steps;
        if (bridge && profile) {
          const outer = pedestrian ? w : w + edge;
          const deckTop = pedestrian ? roadY : sidewalk ? roadY + 0.14 : 0.33;
          const bottom = roadY - profile.depth;
          strip(lo, hi, -outer, outer, bottom, fascia);
          for (const side of [-1, 1]) {
            const off = side * outer;
            face(lo, hi, off, bottom, deckTop, fascia);
            // Leave the ends open where the mapped span meets another way.
            const guardStart = Math.max(lo, (0.75 - travelled) / len);
            const guardEnd = Math.min(hi, (total - 0.75 - travelled) / len);
            if (guardStart < guardEnd) {
              const inner = off - side * Math.min(0.14, outer / 4);
              const top = deckTop + (pedestrian ? 0.9 : 0.65);
              face(guardStart, guardEnd, off, deckTop, top, rail);
              face(guardStart, guardEnd, inner, deckTop, top, rail);
              strip(guardStart, guardEnd, Math.min(off, inner), Math.max(off, inner), top, rail);
            }
          }
        }
        if (!pedestrian) {
          for (const side of [-1, 1]) {
            const near = side * w,
              far = side * (w + edge),
              left = Math.min(near, far),
              right = Math.max(near, far);
            splitAtTower(
              lo,
              hi,
              (near + far) / 2,
              (from, to) => {
                if (!sidewalk) {
                  strip(from, to, left, right, 0.33, shoulder);
                  return;
                }
                // The raised sidewalk reuses the P1.2 shoulder band.
                face(from, to, near, roadY, roadY + 0.14, curb);
                strip(from, to, left, right, roadY + 0.14, pave);
                if (main)
                  strip(from, to, Math.min(near, side * (w + 0.12)), Math.max(near, side * (w + 0.12)), roadY + 0.2, kerbTrim);
                strip(from, to, side < 0 ? -w : w - 0.25, side < 0 ? -w + 0.25 : w, roadY + 0.04, gutter);
              },
              // Keep the full ribbon filled where the merging roads cross each other's shoulders.
              (from, to) => strip(from, to, left, right, roadY, base),
            );
          }
        }
        const mid = (lo + hi) / 2,
          wS = wsAt(mid),
          wL = wlAt(mid),
          wPlus = seaward > 0 ? wS : wL, // half-width on the +normal side
          wMinus = seaward > 0 ? wL : wS;
        strip(lo, hi, promenade ? -wMinus : -w, promenade ? wPlus : w, roadY, base, promenade ? (pink ? 3 : 1) : 0);
        if (promenade) {
          // Kerb line along the water edge: a raised ledge on the seaward side only.
          const edgeAt = seaward * wS,
            inner = seaward * (wS - 0.18);
          face(lo, hi, edgeAt, roadY, roadY + 0.14, curb);
          strip(
            lo,
            hi,
            Math.min(edgeAt, inner),
            Math.max(edgeAt, inner),
            roadY + 0.14,
            curb,
          );
          // Light border band (flag 2) with a red edge line on both sides; the seaward one sits inside the ledge.
          for (const side of [-1, 1]) {
            const o0 = side * ((side === seaward ? wS : wL) - (side === seaward ? 0.18 : 0)),
              o1 = o0 - side * 0.34;
            strip(lo, hi, Math.min(o0, o1), Math.max(o0, o1), roadY + 0.06, band, 2);
            const o2 = o1 - side * 0.07;
            strip(lo, hi, Math.min(o1, o2), Math.max(o1, o2), roadY + 0.1, redLine);
          }
          if (wallHere) {
            // Concrete sea wall on the seaward edge (kerb ledge side): top, sea face and land face.
            const wo = seaward * wS,
              wf = seaward * (wS + 0.45),
              top = roadY + 0.55;
            strip(lo, hi, Math.min(wo, wf), Math.max(wo, wf), top, concrete.top);
            face(lo, hi, wf, -0.7, top, concrete.sea);
            face(lo, hi, wo, roadY + 0.14, top, concrete.land);
            // Rock breakwater blocks in front of the wall (instanced, seeded per road).
            for (let k = 0; k < 2; k++) {
              const t = lo + (hi - lo) * pr(),
                off = seaward * (wS + 0.8 + pr() * 2.8),
                s = 0.7 + pr() * 1.1,
                tone = 0.78 + pr() * 0.3,
                yaw = pr() * 6.28,
                p = vertex(t, off, 0);
              o.position.set(p[0], Math.max(p[1], 0.2) + s * 0.12, p[2]);
              o.rotation.set(pr() * 0.6, yaw, pr() * 0.6);
              o.scale.set(s * 1.25, s * 0.7, s);
              o.updateMatrix();
              rocks.push({ m: o.matrix.clone(), c: new T.Color(0x8a8880).multiplyScalar(tone) });
            }
          }
        } else if (main && !pedestrian && r.width >= 6) {
          // White edge lines just inside the kerb/gutter (estimated marking, not mapped).
          for (const side of [-1, 1]) {
            const o0 = side * (w - 0.5);
            marking(lo, hi, Math.min(o0, o0 - side * 0.13), Math.max(o0, o0 - side * 0.13), roadY + 0.1, edgeLine);
          }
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
          marking(
            Math.max(0, (pos - travelled) / len),
            Math.min(1, (pos + dash - travelled) / len),
            -0.12,
            0.12,
            roadY + 0.12,
            paint,
          );
        }
      }
      // Promenade furniture at estimated positions along the path (seeded per road id; none of it is mapped).
      if (promenade) {
        const nrm = (t: number): Point => [n[0] + t * (m[0] - n[0]), n[1] + t * (m[1] - n[1])];
        for (const kind of ["lamp", "bench", "umbrella", "kiosk"] as const) {
          while (next[kind] < travelled + len) {
            const t = Math.max(0, (next[kind] - travelled) / len),
              [nx, nz] = nrm(t),
              nl = Math.hypot(nx, nz) || 1,
              ux = (nx / nl) * seaward,
              uz = (nz / nl) * seaward, // unit vector towards the sea
              side =
                kind === "bench"
                  ? wsAt(t) - 0.75
                  : kind === "lamp"
                    ? -(wlAt(t) - 0.25)
                    : -(wlAt(t) + (kind === "kiosk" ? 2.4 : 1.3)),
              p = vertex(t, seaward * side, 0.2);
            // Keep furniture off building footprints (estimated positions): skip it where one is too close.
            if (onPath(p[0], p[2]) < (kind === "kiosk" ? 2 : kind === "umbrella" ? 1.2 : 0.5)) {
              next[kind] += pitch[kind] * (0.8 + pr() * 0.4);
              continue;
            }
            if (kind === "lamp") put(props.lamp, p[0], p[1], p[2], Math.atan2(-uz, ux));
            else if (kind === "bench") put(props.bench, p[0], p[1], p[2], Math.atan2(ux, uz));
            else if (kind === "umbrella") put(props.umbrella, p[0], p[1], p[2], pr() * 6.28);
            else put(props.kiosk, p[0], p[1], p[2], Math.atan2(ux, uz));
            next[kind] += pitch[kind] * (0.8 + pr() * 0.4);
          }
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
		float kind = floor(vPave + .5); // 1 dark stone slabs, 2 border band, 3 pink interlocking pavers
		if (kind < 1.5) {
			vec2 cell = vPos / vec2(.9, .45);
			cell.x += floor(cell.y) * .5;
			vec2 f = fract(cell);
			float h = fract(sin(dot(floor(cell), vec2(127.1, 311.7))) * 43758.5453);
			float fade = 1. - smoothstep(.25, .7, max(fwidth(cell.x), fwidth(cell.y)));
			float grout = 1. - smoothstep(.0, .07, min(f.x, f.y));
			diffuseColor.rgb *= 1. + fade * ((h - .5) * .26 - grout * .16);
		} else if (kind < 2.5) {
			vec2 cell = vPos / .26;
			vec2 id = floor(cell);
			float chk = mod(id.x + id.y, 2.);
			float h = fract(sin(dot(id, vec2(41.3, 289.1))) * 43758.5453);
			float fade = 1. - smoothstep(.3, .8, max(fwidth(cell.x), fwidth(cell.y)));
			diffuseColor.rgb *= 1. + fade * (chk * .1 - .1 + (h - .5) * .12);
		} else {
			vec2 q = vec2(vPos.x + vPos.y, vPos.x - vPos.y) / .62;
			vec2 f = fract(q);
			float h = fract(sin(dot(floor(q), vec2(127.1, 311.7))) * 43758.5453);
			float fade = 1. - smoothstep(.25, .7, max(fwidth(q.x), fwidth(q.y)));
			float grout = 1. - smoothstep(.0, .07, min(f.x, f.y));
			diffuseColor.rgb *= 1. + fade * ((h - .5) * .1 - grout * .13);
		}
	}`,
        );
    };
    const streetSurface = surface.mesh(mat);
    streetSurface.name = "Street surface";
    group.add(streetSurface);
  }
  if (rocks.length) {
    const m = new T.InstancedMesh(
      new T.IcosahedronGeometry(0.5, 0),
      new T.MeshStandardMaterial({ roughness: 1, flatShading: true }),
      rocks.length,
    );
    rocks.forEach((it, i) => {
      m.setMatrixAt(i, it.m);
      m.setColorAt(i, it.c);
    });
    m.name = "breakwater rocks (estimated)";
    m.castShadow = true;
    group.add(m);
  }
  const looks = {
    lamp: furnitureGeometry.lamp,
    bench: furnitureGeometry.bench,
    umbrella: furnitureGeometry.umbrella,
    kiosk: furnitureGeometry.kiosk,
  };
  for (const kind of ["lamp", "bench", "umbrella", "kiosk"] as const) {
    const list = props[kind];
    if (!list.length) continue;
    const m = new T.InstancedMesh(
      looks[kind](),
      new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }),
      list.length,
    );
    list.forEach((mx, i) => m.setMatrixAt(i, mx));
    m.name = `promenade ${kind} (estimated)`;
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }
  return group;
}

export function boats(v: Vectors) {
  const group = new T.Group(),
    rng = random(1144);
  const turn = 2 * Math.PI;
  type Route = {
    p: Point;
    along: number;
    across: number;
    dx: number;
    dz: number;
    phase: number;
    period: number;
    samples: Point[];
    clearance: number;
  };
  const fleet: { route: Route; scale: number; blueRoof: boolean }[] = [];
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
  // A full rotation of the scaled hull, including its bevel and roll, fits inside this radius.
  const vertices = hull.attributes.position;
  let hullRadius = 0;
  for (let i = 0; i < vertices.count; i++)
    hullRadius = Math.max(hullRadius, Math.hypot(vertices.getX(i), vertices.getY(i), vertices.getZ(i)));
  const piers = v.areas.filter((a) => a.kind === "pier" || a.id.split("/")[0] === "w77362926");
  const clearsEdges = ([x, z]: Point, rings: Point[][], clearance: number) =>
    rings.every((ring) =>
      ring.every(([ax, az], i) => {
        const [bx, bz] = ring[(i + 1) % ring.length],
          dx = bx - ax,
          dz = bz - az,
          span = dx * dx + dz * dz,
          t = span ? T.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / span, 0, 1) : 0;
        return Math.hypot(x - ax - dx * t, z - az - dz * t) > clearance;
      }),
    );
  // Fixed sampling plus a conservative arc-length margin covers the continuous swept hull.
  const sampleCount = 64;
  const route = (
    p: Point, along: number, across: number, angle: number, phase: number, period: number, radius: number,
  ): Route => {
    const dx = Math.cos(angle), dz = Math.sin(angle);
    return {
      p, along, across, dx, dz, phase, period,
      samples: Array.from({ length: sampleCount }, (_, i): Point => {
        const a = turn * i / sampleCount;
        return [
          p[0] + dx * along * Math.cos(a) - dz * across * Math.sin(a),
          p[1] + dz * along * Math.cos(a) + dx * across * Math.sin(a),
        ];
      }),
      clearance: radius + along * Math.PI / sampleCount,
    };
  };
  // The moored craft and pier armour are contained in a 10 m margin around the mapped outline.
  const fits = (r: Route, area: Area) => r.samples.every((p) =>
    contains(p, area.rings) && clearsEdges(p, area.rings, r.clearance) &&
    piers.every((a) => !contains(p, a.rings) && clearsEdges(p, a.rings, r.clearance + 10)),
  );
  const separated = (a: Route, b: Route) => {
    if (length(a.p, b.p) > a.along + b.along + a.clearance + b.clearance) return true;
    return a.samples.every((p) => b.samples.every((q) => length(p, q) > a.clearance + b.clearance));
  };

  // The miniature ferry swings around in the basin beside the outer half of the pier.
  // Reserve its route first so small craft never enter its turning or approach lane.
  const ferryPier = piers.find((a) => a.id.split("/")[0] === "w77362926") ?? piers[0];
  const ferryScale = 3;
  let ferryRoute: Route | undefined;
  if (ferryPier) {
    const ring = ferryPier.rings[0];
    let edge = 0;
    for (let i = 1; i < ring.length; i++)
      if (length(ring[i], ring[(i + 1) % ring.length]) > length(ring[edge], ring[(edge + 1) % ring.length])) edge = i;
    const [ax, az] = ring[edge], [bx, bz] = ring[(edge + 1) % ring.length];
    const normal = Math.atan2(bz - az, bx - ax) + Math.PI / 2;
    search: for (const frac of [0.5, 0.7, 0.3])
      for (const side of [0, Math.PI])
        for (const offset of [0, -0.35, 0.35, -0.7, 0.7, -1.05, 1.05]) {
          const angle = normal + side + offset;
          const along = 76, across = 40, standOff = 35;
          const r = route([
            ax + (bx - ax) * frac + (along + standOff) * Math.cos(angle),
            az + (bz - az) * frac + (along + standOff) * Math.sin(angle),
          ], along, across, angle, Math.PI - 0.62, 145, ferryScale * hullRadius);
          if (v.water.some((area) => fits(r, area))) {
            ferryRoute = r;
            break search;
          }
        }
  }

  const coastDistance = coastline(v.water, v.bounds);
  for (const area of v.water) {
    const [x0, z0, x1, z1] = bounds(area.rings[0]);
    const desired = Math.min(12, Math.round(((x1 - x0) * (z1 - z0)) / 17500));
    for (let k = 0, made = 0; k < 500 && made < desired; k++) {
      const p: Point = [x0 + rng() * (x1 - x0), z0 + rng() * (z1 - z0)];
      if (!contains(p, area.rings)) continue;
      const [x, z] = p;
      // Orient the long part of the loop along the local shoreline.
      const slopeX = coastDistance(x + 3, z) - coastDistance(x - 3, z);
      const slopeZ = coastDistance(x, z + 3) - coastDistance(x, z - 3);
      const angle = Math.atan2(slopeZ, slopeX) + Math.PI / 2;
      const scale = 0.8 + rng() * 0.8;
      const r = route(p, 32 + rng() * 27, 12 + rng() * 6, Number.isFinite(angle) ? angle : Math.PI / 2,
        rng() * turn, 118, scale * hullRadius);
      if (!fits(r, area) || (ferryRoute && !separated(r, ferryRoute))) continue;
      if (fleet.some((b) => !separated(r, b.route))) continue;
      fleet.push({ route: r, scale, blueRoof: rng() > 0.55 });
      made++;
    }
  }
  const cabin = new T.BoxGeometry(1.9, 1.1, 2.6).translate(0, 1.05, 0.3),
    lid = new T.BoxGeometry(2.2, 0.19, 2.9).translate(0, 1.65, 0.3);
  const batch = (geometry: T.BufferGeometry, color: string) =>
    new T.InstancedMesh(geometry, new T.MeshStandardMaterial({ color, roughness: 0.76 }), fleet.length);
  const hulls = batch(hull, "#f1ead9"),
    cabins = batch(cabin, "#5b767c"),
    roofs = batch(lid, "#ffffff");
  const parts = [hulls, cabins, roofs];
  const white = new T.Color("#f1ead9"),
    blue = new T.Color("#537b8c");
  const pose = new T.Object3D();
  const sweptBounds = new T.Box3();
  const corner = new T.Vector3();
  for (const [i, b] of fleet.entries()) {
    roofs.setColorAt(i, b.blueRoof ? blue : white);
    // Both superstructure parts fit inside the hull's radius around the boat origin.
    const yReach = b.scale * hullRadius;
    for (const [x, z] of b.route.samples) {
      const pad = b.route.clearance;
      sweptBounds.expandByPoint(corner.set(x - pad, 0.28 - yReach, z - pad));
      sweptBounds.expandByPoint(corner.set(x + pad, 0.42 + yReach, z + pad));
    }
  }
  if (fleet.length) {
    // Fixed bounds cover the entire orbit and bob, even when a boat starts offscreen.
    const sweptSphere = sweptBounds.getBoundingSphere(new T.Sphere());
    for (const part of parts) {
      part.boundingSphere = sweptSphere;
      part.instanceMatrix.setUsage(T.DynamicDrawUsage);
      group.add(part);
    }
  }
  const ferry = ferryRoute && new T.Mesh(
    furniture([
      [hull.clone().scale(3, 0.95, 3), "#236171", 0, 0, 0],
      [hull.clone().scale(2.97, 1.15, 2.98), "#f5f0e4", 0, 0.6, 0],
      [box(6.5, 2.4, 15), "#f5f0e4", 0, 2, 1],
      [box(6.55, 0.9, 14), "#38505f", 0, 2.4, 1],
      [box(6.9, 0.25, 16), "#236171", 0, 3.25, 1],
      [box(4.6, 2, 8), "#f5f0e4", 0, 4.25, 1],
      [box(4.65, 0.8, 8.05), "#38505f", 0, 4.5, 1],
      [box(5.1, 0.2, 8.6), "#f5f0e4", 0, 5.35, 1],
      [cyl(0.68, 0.8, 1.75), "#ce6343", 0, 6.15, 4.1],
    ]),
    new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.76 }),
  );
  if (ferry) {
    ferry.name = "passenger ferry (simulated)";
    group.add(ferry);
  }

  function place(object: T.Object3D, r: Route, time: number, scale: number) {
    const phase = (time % r.period) / r.period * turn + r.phase;
    const u = Math.cos(phase), w = Math.sin(phase);
    const along = r.along * u, across = r.across * w;
    object.position.set(
      r.p[0] + r.dx * along - r.dz * across,
      0.35 + Math.sin(time * 0.9 + r.phase) * 0.07,
      r.p[1] + r.dz * along + r.dx * across,
    );
    const du = -r.along * w, dw = r.across * u;
    const dx = r.dx * du - r.dz * dw, dz = r.dz * du + r.dx * dw;
    // Extrusion rotates the pointed bow to local -Z.
    object.rotation.set(0, Math.atan2(-dx, -dz), Math.sin(time * 0.7 + r.phase) * 0.024, "YXZ");
    object.scale.setScalar(scale);
  }
  const update = (time: number) => {
    for (let i = 0; i < fleet.length; i++) {
      const b = fleet[i];
      place(pose, b.route, time, b.scale);
      pose.updateMatrix();
      for (let j = 0; j < parts.length; j++) parts[j].setMatrixAt(i, pose.matrix);
    }
    for (let j = 0; j < parts.length; j++) parts[j].instanceMatrix.needsUpdate = true;
    if (ferry && ferryRoute) place(ferry, ferryRoute, time, 1);
  };
  update(0);
  return { group, update };
}
