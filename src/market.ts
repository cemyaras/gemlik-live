import * as T from "three";
import { bounds, hash, random } from "./geography";
import type { Building, Height, Point, Road } from "./geography";
import { LANDMARK_BUILDINGS } from "./landmark-buildings";

// Balık Pazarı / old market lanes detail (docs/PROJECT_DECISIONS.md D2/D8). Everything here is ESTIMATED detail informed
// by owner-supplied reference photographs (appearance only), not surveyed: building ids are chosen by footprint size,
// mapped height class and distance to the lanes (scripts/market_context.py); furniture is placed from fixed anchors
// near the mosque and offsets from mapped road polylines, then kept only where it clears building footprints and
// carriageways (`ok`). Seeded from fixed strings / hash(id) (rule 13, no Math.random). No brand names, logos or text:
// sign bands, banners and the mural are blank generic colour panels (rule 8). Four draw calls: three InstancedMeshes
// (boxes, cylinders, spheres) and one vertex-coloured paving mesh.

export const MARKET_TEXT = {
  group: "Market lane detail, furniture and trees (estimated, owner-supplied reference photographs, appearance only)",
};

// Mosque / covered-market footprint centres (OSM ways w1378080523, w1378077445; scripts/market_context.py output).
const SITES = [
  { id: "w1378080523", x: -108, z: -364 },
  { id: "w1378077445", x: 309.8, z: 169.3 },
];
const SITE_REACH = 130;
/** Lane roads near the mosque (residential, <= 4.6 m wide): drawn in a dark grey cobbled-setts tone (estimated). */
export const isMarketLane = (r: Road) =>
  (r.kind === "residential" || r.kind === "living_street") &&
  r.width <= 4.6 &&
  r.path.some(([x, z]) => Math.hypot(x - SITES[0].x, z - SITES[0].z) < SITE_REACH);
/** Counts printed by scripts/square-placement.mjs: furniture dropped because it would sit on a building or carriageway. */
export const marketStats = { placed: 0, rejected: 0, tiles: 0, free: [0, 0, 0] as number[] };

type Part = { m: T.Matrix4; c: T.Color };
const OPEN_KINDS = ["footway", "path", "pedestrian", "steps", "cycleway"];

const segDist = (x: number, z: number, [ax, az]: Point, [bx, bz]: Point) => {
  const dx = bx - ax,
    dz = bz - az,
    l = dx * dx + dz * dz,
    s = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l)) : 0;
  return Math.hypot(x - ax - s * dx, z - az - s * dz);
};
const inRing = (x: number, z: number, ring: Point[]) => {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i],
      [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
};

export function marketDetails(buildings: Building[], roads: Road[], height: Height) {
  marketStats.placed = marketStats.rejected = marketStats.tiles = 0;
  const boxes: Part[] = [],
    cyls: Part[] = [],
    spheres: Part[] = [];
  const o = new T.Object3D(),
    parent = new T.Object3D(),
    euler = new T.Euler();
  let gy: number | undefined;
  const put = (
    list: Part[], x: number, z: number, yaw: number, lx: number, ly: number, lz: number,
    sx: number, sy: number, sz: number, color: string, rz = 0, rx = 0,
  ) => {
    parent.position.set(x, gy ?? height(x, z), z);
    parent.rotation.set(0, yaw, 0);
    parent.scale.set(1, 1, 1);
    parent.updateMatrix();
    o.position.set(lx, ly, lz);
    euler.set(rx, 0, rz);
    o.rotation.copy(euler);
    o.scale.set(sx, sy, sz);
    o.updateMatrix();
    list.push({ m: parent.matrix.clone().multiply(o.matrix), c: new T.Color(color) });
  };
  const box = (x: number, z: number, yaw: number, lx: number, ly: number, lz: number, w: number, h: number, d: number, c: string, rx = 0, rz = 0) =>
    put(boxes, x, z, yaw, lx, ly + h / 2, lz, w, h, d, c, rz, rx);
  const cyl = (x: number, z: number, lx: number, ly: number, lz: number, d: number, h: number, c: string) =>
    put(cyls, x, z, 0, lx, ly + h / 2, lz, d, h, d, c);
  const ball = (x: number, z: number, lx: number, ly: number, lz: number, w: number, h: number, c: string) =>
    put(spheres, x, z, 0, lx, ly, lz, w, h, w, c);

  // --- Nearby footprints and carriageways (only used to keep estimated furniture clear of them).
  const near = SITES.flatMap((s) =>
    buildings
      .filter((b) => b.rings[0].some(([x, z]) => Math.hypot(x - s.x, z - s.z) < SITE_REACH + 40))
      .map((b) => ({ b, ring: b.rings[0] as Point[], box: bounds(b.rings[0]) })),
  );
  const carriage = roads.filter(
    (r) =>
      !OPEN_KINDS.includes(r.kind) &&
      SITES.some((s) => r.path.some(([x, z]) => Math.hypot(x - s.x, z - s.z) < SITE_REACH + 40)),
  );
  const anyRoad = (x: number, z: number) => {
    let best = Infinity;
    for (const r of roads) for (let k = 1; k < r.path.length; k++) best = Math.min(best, segDist(x, z, r.path[k - 1], r.path[k]));
    return best;
  };
  const buildingDist = (x: number, z: number) => {
    let best = Infinity;
    for (const { ring, box: bx } of near) {
      if (x < bx[0] - 3 || x > bx[2] + 3 || z < bx[1] - 3 || z > bx[3] + 3) continue; // only distances < 3 m matter
      if (inRing(x, z, ring)) return 0;
      for (let k = 1; k < ring.length; k++) best = Math.min(best, segDist(x, z, ring[k - 1], ring[k]));
    }
    return best;
  };
  const foot = (x: number, z: number, yaw: number, w: number, d: number): Point[] => {
    const c = Math.cos(yaw),
      s = Math.sin(yaw),
      pts: Point[] = [[x, z]];
    for (const a of [-w / 2, w / 2]) for (const b of [-d / 2, d / 2]) pts.push([x + a * c + b * s, z - a * s + b * c]);
    return pts;
  };
  /** Footprint clear of every building (pad m) and of every mapped carriageway. */
  const ok = (x: number, z: number, yaw: number, w: number, d: number, pad = 0.3) => {
    const pts = foot(x, z, yaw, w, d);
    return pts.every(
      ([px, pz]) =>
        buildingDist(px, pz) >= pad &&
        !carriage.some((r) => r.path.some((p, k) => k > 0 && segDist(px, pz, r.path[k - 1], p) < r.width / 2 - 0.2)),
    );
  };
  const keep = (good: boolean) => {
    if (good) marketStats.placed++;
    else marketStats.rejected++;
    return good;
  };
  const lowest = (x: number, z: number, yaw: number, w: number, d: number) =>
    Math.min(...foot(x, z, yaw, w, d).map(([px, pz]) => height(px, pz)));

  const along = (path: Point[] | undefined, from: number, to: number, step: number, side: number) => {
    const out: { x: number; z: number; yaw: number }[] = [];
    if (!path) return out;
    let run = 0,
      next = from;
    for (let i = 0; i + 1 < path.length && next <= to; i++) {
      const [ax, az] = path[i],
        [bx, bz] = path[i + 1],
        len = Math.hypot(bx - ax, bz - az);
      if (!len) continue;
      const dx = (bx - ax) / len,
        dz = (bz - az) / len;
      while (next <= run + len && next <= to) {
        const t = next - run;
        out.push({ x: ax + dx * t + dz * side, z: az + dz * t - dx * side, yaw: -Math.atan2(dz, dx) });
        next += step;
      }
      run += len;
    }
    return out;
  };
  const road = (id: string) => roads.find((r) => r.id.split("/")[0] === id)?.path;

  // --- Props.
  const cloths = ["#b3262f", "#b3262f", "#a8302a", "#c04a2c"];
  const woods = ["#3b2f28", "#4a3426", "#8a5f3a"];
  const rs = random(hash("market:furniture"));
  const chair = (x: number, z: number, yaw: number, lx: number, lz: number, face: number, c: string) => {
    // seat + back in the table frame; the back sits on the far side from the table (`face` = yaw about the seat)
    const sx = x + Math.cos(yaw) * lx + Math.sin(yaw) * lz,
      sz = z - Math.sin(yaw) * lx + Math.cos(yaw) * lz;
    box(sx, sz, yaw + face, 0, 0.42, 0, 0.42, 0.06, 0.42, c);
    box(sx, sz, yaw + face, 0, 0, 0, 0.1, 0.42, 0.1, "#2f2a26");
    box(sx, sz, yaw + face, 0, 0.5, -0.2, 0.42, 0.5, 0.05, c);
  };
  const table = (x: number, z: number, yaw: number) => {
    if (!keep(ok(x, z, yaw, 2.4, 2.4, 0.3))) return;
    cyl(x, z, 0, 0, 0, 0.12, 0.72, "#2f2a26");
    box(x, z, yaw, 0, 0.72, 0, 0.9, 0.05, 0.9, cloths[Math.floor(rs() * cloths.length)]);
    box(x, z, yaw, 0, 0.5, 0, 0.92, 0.22, 0.92, cloths[0]); // cloth skirt
    const c = woods[Math.floor(rs() * woods.length)];
    chair(x, z, yaw, 0, -0.85, 0, c);
    chair(x, z, yaw, 0, 0.85, Math.PI, c);
    if (rs() < 0.6) chair(x, z, yaw, 0.85, 0, -Math.PI / 2, c);
  };
  const planter = (x: number, z: number, yaw: number, w = 1.8, d = 0.7) => {
    if (!keep(ok(x, z, yaw, w, d, 0.2))) return;
    box(x, z, yaw, 0, 0, 0, w, 0.55, d, "#8a6a48");
    box(x, z, yaw, 0, 0.55, 0, w - 0.1, 0.12, d - 0.1, "#4a3a2c");
    for (let i = 0; i < 3; i++) ball(x, z, (i - 1) * (w / 3.2), 0.85, 0, 0.55, 0.45, rs() < 0.6 ? "#4f7a3f" : "#6f9446");
  };
  const scooter = (x: number, z: number, yaw: number) => {
    if (!keep(ok(x, z, yaw, 1.8, 0.7, 0.2))) return;
    const c = ["#d6d6d0", "#3a3d40", "#9aa3a8", "#b3262f"][Math.floor(rs() * 4)];
    put(cyls, x, z, yaw, 0.6, 0.22, 0, 0.44, 0.1, 0.44, "#25272a", 0, Math.PI / 2);
    put(cyls, x, z, yaw, -0.6, 0.22, 0, 0.44, 0.1, 0.44, "#25272a", 0, Math.PI / 2);
    box(x, z, yaw, 0, 0.3, 0, 1.4, 0.3, 0.32, c);
    box(x, z, yaw, -0.15, 0.58, 0, 0.7, 0.1, 0.3, "#2a2a2c");
    box(x, z, yaw, 0.65, 0.5, 0, 0.1, 0.6, 0.45, c);
  };
  const car = (x: number, z: number, yaw: number) => {
    const c = ["#c8d0d4", "#2f3b4a", "#a22b2b", "#e6e2d6", "#6b7a6a", "#9aa3a8", "#363a3f"][Math.floor(rs() * 7)];
    if (!keep(ok(x, z, yaw, 3.6, 1.6, 0.2))) return;
    gy = lowest(x, z, yaw, 3.6, 1.6);
    box(x, z, yaw, 0, 0.22, 0, 3.6, 0.7, 1.6, c);
    box(x, z, yaw, -0.2, 0.92, 0, 2.0, 0.5, 1.45, "#3c4a52");
    box(x, z, yaw, -0.2, 1.42, 0, 1.9, 0.06, 1.42, c);
    gy = undefined;
  };
  const hydrant = (x: number, z: number) => {
    if (!keep(ok(x, z, 0, 0.4, 0.4, 0.2))) return;
    cyl(x, z, 0, 0, 0, 0.18, 1.0, "#b3262f");
    cyl(x, z, 0, 1.0, 0, 0.24, 0.1, "#8e1f27");
  };
  // Large old plane tree in spring leaf (estimated; the bare / autumn plane of square-furniture.ts is a different season):
  // trunk, angled limbs and a crown of flattened leaf blobs.
  const plane = (x: number, z: number, s = 1.6) => {
    if (!keep(ok(x, z, 0, 1.4 * s, 1.4 * s, 0.4))) return;
    // Thick, short trunk (about 3 m x s) with a wide spreading crown.
    cyl(x, z, 0, 0, 0, 1.25 * s, 3.4 * s, "#8a8272");
    const phase = rs() * Math.PI * 2,
      greens = ["#7c9c4a", "#8fae55", "#6b8f43", "#9bb45e"];
    for (let k = 0; k < 6; k++) {
      const yaw = phase + (k / 6) * Math.PI * 2 + rs() * 0.4,
        a = 0.85 + rs() * 0.4,
        len = (3.0 + rs() * 1.4) * s,
        sa = Math.sin(a),
        ca = Math.cos(a);
      put(cyls, x, z, yaw, (sa * len) / 2, 3.1 * s + (ca * len) / 2, 0, 0.34 * s, len, 0.34 * s, "#7d7566", -a);
      put(spheres, x, z, yaw, sa * len * 1.05, 3.1 * s + ca * len + 0.9 * s, 0, 5.0 * s, 2.8 * s, 5.0 * s, greens[Math.floor(rs() * 4)]);
    }
    put(spheres, x, z, 0, 0, 5.6 * s, 0, 6.0 * s, 3.0 * s, 6.0 * s, greens[0]);
  };
  const smallTree = (x: number, z: number) => {
    if (!keep(ok(x, z, 0, 1.2, 1.2, 0.3))) return;
    cyl(x, z, 0, 0, 0, 0.36, 1.8, "#6b5a45");
    ball(x, z, 0, 2.7, 0, 3.0, 2.2, "#6f9446");
  };
  /** Wooden pergola cafe pavilion: posts, plank roof, cream canvas tarp on one half, wooden half-wall. */
  const pavilion = (x: number, z: number, yaw: number, w: number, d: number) => {
    if (!keep(ok(x, z, yaw, w, d, 0.4))) return;
    // Roof / floor level = highest post ground; every post is set on its own terrain height and runs up to the roof.
    const px = w / 2 - 0.15,
      pz = d / 2 - 0.15,
      c = Math.cos(yaw),
      s = Math.sin(yaw),
      ground = (a: number, b: number) => height(x + a * c + b * s, z - a * s + b * c),
      top = Math.max(...[-1, 1].flatMap((a) => [-1, 1].map((b) => ground(a * px, b * pz))));
    for (const a of [-1, 1])
      for (const b of [-1, 1]) {
        gy = ground(a * px, b * pz) - 0.15; // sunk slightly so no gap shows on rough terrain
        box(x, z, yaw, a * px, 0, b * pz, 0.2, top - gy + 2.7, 0.2, "#4a3426");
      }
    gy = top;
    box(x, z, yaw, 0, 2.7, 0, w, 0.18, d, "#6b4a35");
    for (let i = -1; i <= 1; i++) box(x, z, yaw, 0, 2.88, (i * d) / 3, w + 0.3, 0.1, 0.16, "#4a3426");
    box(x, z, yaw, -w / 4, 2.98, 0, w / 2 + 0.4, 0.06, d + 0.5, "#e8e0cc", 0, 0); // canvas tarp over one half
    const back = Math.min(ground(-px, -pz), ground(px, -pz)) - 0.15;
    gy = back;
    box(x, z, yaw, 0, 0, -pz, w - 0.2, top - back + 1.0, 0.12, "#7a5a3c"); // wooden half-wall at the back, reaching the ground
    gy = undefined;
    for (const [lx, lz] of [[-w / 4, -0.2], [w / 4, -0.2]] as const) table(x + Math.cos(yaw) * lx, z - Math.sin(yaw) * lx + lz * 0, yaw);
  };

  // Mosque frame: nearby mosque ring for the hoarding fence and the plaza anchors.
  const mosque = near.find((n) => n.b.id.split("/")[0] === SITES[0].id);
  // --- Plaza north of the lane junction, cafe pavilion under a huge plane tree (anchors from scripts/market_context.py).
  pavilion(-110.5, -390, 0, 9, 5.5);
  plane(-109.5, -387, 1.8);
  for (const [x, z, yaw] of [[-120, -394, 0.2], [-116, -395.5, -0.1], [-101, -392, 0.1], [-103.5, -394.5, 0], [-98, -388.5, 0.3]] as const)
    table(x, z, yaw);
  for (const [x, z, yaw] of [[-117, -386, 0], [-113, -385.5, 0], [-104, -385.5, 0]] as const) planter(x, z, yaw, 2.2);
  // --- Small square south of the mosque: tree planters, plane tree by Sehit Idris side, benches of tables, scooters.
  plane(-95, -351, 1.5);
  for (const [x, z] of [[-117, -353], [-108, -347], [-100, -355.5], [-113, -343.5]] as const) smallTree(x, z);
  for (const [x, z, yaw] of [[-118.5, -350, 0], [-103, -349.5, 0.2], [-99.5, -347, 0.4]] as const) planter(x, z, yaw, 2.0);
  pavilion(-114, -349, 0, 6, 4);
  for (const [x, z, yaw] of [[-96, -361, 1.4], [-97, -366, 1.2], [-118, -346, 0.3], [-104, -386.5, 0.5], [-100, -355, -0.8]] as const)
    scooter(x, z, yaw);
  hydrant(-93.8, -358);
  hydrant(-127.2, -392);
  // --- Lane-side tables, planters, parked small cars and scooters offset from the mapped lane centrelines.
  const ozgur = [road("w458286216"), road("w1459870626")],
    idris = road("w50447447");
  const laneSide = (path: Point[] | undefined, from: number, to: number, step: number, side: number, fn: (p: { x: number; z: number; yaw: number }) => void) =>
    along(path, from, to, step, side).forEach(fn);
  for (const p of ozgur) {
    laneSide(p, 6, 70, 13, 2.5, (q) => car(q.x, q.z, q.yaw));
    laneSide(p, 11, 70, 19, -2.6, (q) => planter(q.x, q.z, q.yaw, 1.8));
    laneSide(p, 14, 70, 23, 2.8, (q) => scooter(q.x, q.z, q.yaw + Math.PI / 2));
  }
  laneSide(idris, 4, 90, 11, -2.7, (q) => table(q.x, q.z, q.yaw));
  laneSide(idris, 8, 90, 17, 2.6, (q) => car(q.x, q.z, q.yaw));
  laneSide(idris, 12, 90, 25, 2.4, (q) => planter(q.x, q.z, q.yaw, 1.6));
  // Huge planes at lane junctions (kept only where clear).
  for (const [x, z] of [[-128, -338], [-135, -414], [-84, -410], [-128, -318]] as const) plane(x, z, 1.5 + rs() * 0.4);

  // --- Hoarding (construction fence with blank banner panels) around the domed building's south and east sides.
  if (mosque) {
    const ring = mosque.ring.slice(0, -1);
    let best = 0,
      ux = 1,
      uz = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length],
        len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len > best) ((best = len), (ux = (b[0] - a[0]) / len), (uz = (b[1] - a[1]) / len));
    }
    const vx = -uz,
      vz = ux;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, z] of ring) {
      const pu = x * ux + z * uz,
        pv = x * vx + z * vz;
      u0 = Math.min(u0, pu); u1 = Math.max(u1, pu); v0 = Math.min(v0, pv); v1 = Math.max(v1, pv);
    }
    const w = (p: number, q: number): Point => [p * ux + q * vx, p * uz + q * vz]; // (u, v) -> scene xz
    const gap = 2.4;
    const sides: { a: Point; b: Point }[] = [
      { a: w(u0 - gap, v0 - gap), b: w(u1 + gap, v0 - gap) },
      { a: w(u0 - gap, v1 + gap), b: w(u1 + gap, v1 + gap) },
      { a: w(u0 - gap, v0 - gap), b: w(u0 - gap, v1 + gap) },
      { a: w(u1 + gap, v0 - gap), b: w(u1 + gap, v1 + gap) },
    ];
    // Keep the sides whose midpoint is south or east of the mosque centre (the plaza sides in the photographs).
    const cxm = (u0 + u1) / 2 * ux + (v0 + v1) / 2 * vx,
      czm = (u0 + u1) / 2 * uz + (v0 + v1) / 2 * vz;
    const panel = ["#ece4d4", "#dfe6ea", "#e9dcc0"];
    for (const [si, { a, b }] of sides.entries()) {
      const mx = (a[0] + b[0]) / 2,
        mz = (a[1] + b[1]) / 2;
      if (mz < czm + 3 && mx < cxm + 3) continue;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]),
        n = Math.max(1, Math.round(len / 3.6)),
        yaw = -Math.atan2(b[1] - a[1], b[0] - a[0]);
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n,
          x = a[0] + (b[0] - a[0]) * t,
          z = a[1] + (b[1] - a[1]) * t;
        if (!keep(ok(x, z, yaw, len / n, 0.3, 0.2))) continue;
        gy = lowest(x, z, yaw, len / n, 0.3);
        box(x, z, yaw, 0, 0, 0, len / n - 0.05, 2.1, 0.1, panel[(k + si) % panel.length]);
        box(x, z, yaw, 0, 0.1, 0.06, len / n - 0.05, 0.45, 0.04, "#2f4f7a"); // generic blue band (blank, no text)
        box(x, z, yaw, 0, 1.55, 0.06, (len / n) * 0.55, 0.28, 0.04, "#9a2f2c"); // blank red band
        gy = undefined;
      }
    }
  }

  // --- Building-attached detail (eaves, oriels, awnings, dishes, mural, market-hall vaults).
  marketStats.free = [boxes.length, cyls.length, spheres.length]; // instances before this index are free-standing props
  const stripes = [["#6b4a35", "#efe6d2"], ["#3f6fa8", "#efe6d2"], ["#3f7f6a", "#efe6d2"], ["#c4513f", "#efe6d2"], ["#d8c9a0", "#d8c9a0"]];
  for (const { b, ring } of near) {
    const art = LANDMARK_BUILDINGS[b.id.split("/")[0]];
    if (!art?.detail) continue;
    const r = random(hash(b.id + ":market"));
    const n = ring.length;
    let a2 = 0,
      best = 0,
      ux = 1,
      uz = 0,
      x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const p = ring[i],
        q = ring[(i + 1) % n],
        len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      a2 += p[0] * q[1] - q[0] * p[1];
      if (len > best) ((best = len), (ux = (q[0] - p[0]) / len), (uz = (q[1] - p[1]) / len));
      x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]);
    }
    const cx = (x0 + x1) / 2,
      cz = (z0 + z1) / 2,
      outward = a2 > 0 ? 1 : -1,
      h = b.height,
      base = height(cx, cz),
      floors = Math.max(1, Math.round(h / 3.1));
    let tLo = Infinity, tHi = -Infinity, lLo = Infinity, lHi = -Infinity;
    for (const [x, z] of ring) {
      const t = -(x - cx) * uz + (z - cz) * ux,
        l = (x - cx) * ux + (z - cz) * uz;
      tLo = Math.min(tLo, t); tHi = Math.max(tHi, t); lLo = Math.min(lLo, l); lHi = Math.max(lHi, l);
    }
    const half = (tHi - tLo) / 2;
    const rise = art.roof === "flat" ? 0 : Math.min(half * (art.roof === "hip" ? 0.36 : 0.31), 3.6, h * 0.32);
    const eave = base + h - rise;
    if (art.detail === "hall") {
      // Barrel vaults on the flat roof: lying cylinders across the short axis, one per ~7 m bay (estimated).
      const nb = Math.max(2, Math.floor((lHi - lLo) / 7)),
        step = (lHi - lLo) / nb,
        span = tHi - tLo - 1.2,
        tm = (tHi + tLo) / 2,
        lm = (lHi + lLo) / 2,
        yaw = Math.atan2(-uz, ux); // local x = long axis
      for (let k = 0; k < nb; k++) {
        const l = lLo + (k + 0.5) * step - lm,
          x = cx + ux * (l + lm) - uz * tm,
          z = cz + uz * (l + lm) + ux * tm;
        gy = base + h - 0.3; // vault axis just under the roof plane, crown ~1.3 m above it
        put(cyls, x, z, yaw, 0, 0, 0, step * 0.92, span, 3.2, "#8f8c85", 0, Math.PI / 2);
        gy = undefined;
      }
      continue;
    }
    // Edges that face a lane / street.
    for (let i = 0; i < n; i++) {
      const p = ring[i],
        q = ring[(i + 1) % n],
        len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 3) continue;
      const mx = (p[0] + q[0]) / 2,
        mz = (p[1] + q[1]) / 2,
        nx = (outward * (q[1] - p[1])) / len,
        nz = (outward * (p[0] - q[0])) / len,
        yaw = Math.atan2(nx, nz), // local +z = outward normal
        eb = Math.min(base, height(p[0], p[1]), height(q[0], q[1]));
      if (art.detail === "house") {
        // Deep eaves with a dark fascia and a pale trim line on every edge (traditional timber-frame look).
        gy = eave;
        box(mx, mz, yaw, 0, -0.14, 0.85, len + 1.8, 0.2, 1.7, "#3e2b21");
        box(mx, mz, yaw, 0, -0.55, 1.68, len + 1.8, 0.45, 0.14, "#2f2019");
        box(mx, mz, yaw, 0, -0.02, 1.7, len + 1.8, 0.07, 0.16, "#e6d6ae");
        gy = undefined;
        // Dark timber beam at the first-floor line (jettied upper floor over the ochre plaster).
        if (floors >= 2) {
          gy = eb;
          box(mx, mz, yaw, 0, 3.0, 0.1, len + 0.3, 0.3, 0.2, "#3e2b21");
          gy = undefined;
        }
      }
      if (anyRoad(mx + nx * 2.5, mz + nz * 2.5) > 5.5) continue; // street-facing edges only
      if (art.detail === "mural") {
        if (len < 9 || h < 9) continue;
        const pw = len * 0.7,
          ph = Math.min(h * 0.55, 7.4);
        gy = eb;
        box(mx, mz, yaw, 0, 3.3, 0.06, pw, ph, 0.12, "#e4dccb"); // paper-white frame
        box(mx, mz, yaw, 0, 3.55, 0.13, pw - 0.6, ph - 0.5, 0.06, "#5b8f58"); // generic abstract mural colour field
        box(mx, mz, yaw, -pw * 0.12, 3.9, 0.18, pw * 0.38, ph * 0.5, 0.05, "#c4513f");
        box(mx, mz, yaw, pw * 0.16, 4.6, 0.18, pw * 0.26, ph * 0.38, 0.05, "#d9b44a");
        box(mx, mz, yaw, pw * 0.05, 3.7, 0.19, pw * 0.5, ph * 0.2, 0.05, "#3f4b52");
        put(cyls, mx, mz, yaw, -pw * 0.28, 3.55 + ph * 0.75, 0.2, pw * 0.14, 0.05, pw * 0.14, "#f1ede2", 0, Math.PI / 2);
        gy = undefined;
        continue;
      }
      if (art.detail === "oriel") {
        // Timber-clad oriels (cumba) on upper floors and awning + dishes (estimated, seeded).
        const bays = Math.min(3, Math.floor(len / 5));
        for (let k = 0; k < bays; k++) {
          const t = (k + 0.5) / bays,
            x = p[0] + (q[0] - p[0]) * t,
            z = p[1] + (q[1] - p[1]) * t;
          for (let fl = 2; fl <= Math.min(floors - 1, 4); fl++) {
            if (r() < 0.25) continue;
            gy = eb;
            const y = fl * 3.1 + 0.4;
            box(x, z, yaw, 0, y, 0.4, 2.5, 2.3, 0.8, "#9a6e48");
            box(x, z, yaw, 0, y + 0.45, 0.82, 1.9, 1.2, 0.05, "#566a70");
            box(x, z, yaw, 0, y + 2.3, 0.45, 2.7, 0.1, 1.0, "#5a4336");
            gy = undefined;
          }
        }
      }
      if (art.detail === "oriel" || art.detail === "house") {
        if (art.detail === "house" && i % 2) continue;
        // Awning over the ground floor: striped brown / white on the houses, plain colours on shop rows.
        const aw = Math.max(1, Math.floor((len - 1) / 3)),
          sc = art.detail === "house" ? stripes[0] : stripes[Math.floor(r() * stripes.length)];
        if (r() < 0.75)
          for (let k = 0; k < aw; k++) {
            const t = (k + 0.5) / aw,
              x = p[0] + (q[0] - p[0]) * t,
              z = p[1] + (q[1] - p[1]) * t,
              wd = (len / aw) * 0.9;
            gy = eb;
            for (let s = 0; s < 4; s++)
              box(x, z, yaw, -wd / 2 + (s + 0.5) * (wd / 4), 2.75, 0.6, wd / 4, 0.07, 1.25, sc[s % 2], 0.35);
            gy = undefined;
          }
        // A satellite dish or two on upper floors.
        if (art.detail === "oriel" && floors >= 3 && r() < 0.6) {
          for (let k = 0; k < 2; k++) {
            const t = 0.2 + 0.6 * r(),
              x = p[0] + (q[0] - p[0]) * t,
              z = p[1] + (q[1] - p[1]) * t;
            gy = eb;
            put(cyls, x, z, yaw, 0, (1 + Math.floor(r() * (floors - 1))) * 3.1 + 1.4, 0.3, 0.7, 0.12, 0.7, "#d8d8d2", 0, Math.PI / 2 - 0.5);
            gy = undefined;
          }
        }
      }
    }
  }

  // --- Diamond brick paving on the open squares: dark grey / reddish brown rhombi on a 45-degree lattice, one mesh.
  const tileGeo = (() => {
    const pos: number[] = [],
      col: number[] = [],
      s = 0.95, // tile side (m)
      cdark = new T.Color("#787a7a"),
      cmid = new T.Color("#8a7c74"),
      cred = new T.Color("#9a6a58"),
      c = new T.Color(),
      pr = random(hash("market:paving")),
      ca = Math.SQRT1_2;
    const patches: [number, number, number, number][] = [
      // x0, x1, z0, z1 (scene metres): the small square south of the mosque, the strip east of it, the north plaza.
      [-124, -91, -358, -342],
      [-101, -91, -374, -356],
      [-125, -93, -399, -383],
    ];
    for (const [x0, x1, z0, z1] of patches)
      for (let i = -40; i < 40; i++)
        for (let j = -40; j < 40; j++) {
          // lattice rotated by 45 degrees about the patch centre: tile (i, j) -> centre
          const mx = (x0 + x1) / 2,
            mz = (z0 + z1) / 2,
            cx = mx + (i - j) * s * ca,
            cz = mz + (i + j) * s * ca;
          if (cx < x0 || cx > x1 || cz < z0 || cz > z1) continue;
          const d = s * ca,
            corners: Point[] = [[cx, cz - d], [cx + d, cz], [cx, cz + d], [cx - d, cz]];
          if (!corners.every(([px, pz]) => ok(px, pz, 0, 0.1, 0.1, 0.15))) continue;
          // diagonal bands (one red per three) with a random mid tone mixed in: reads as a woven brick pattern, not a checkerboard
          const band = (((i + 2 * j) % 3) + 3) % 3;
          c.copy(band === 0 ? cred : pr() < 0.25 ? cmid : cdark).multiplyScalar(0.95 + pr() * 0.1);
          const v = corners.map(([px, pz]) => [px, height(px, pz) + 0.1, pz] as const);
          for (const k of [0, 2, 1, 0, 3, 2]) {
            pos.push(...v[k]);
            col.push(c.r, c.g, c.b);
          }
          marketStats.tiles++;
        }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    return g;
  })();

  const group = new T.Group();
  group.name = MARKET_TEXT.group;
  const mesh = (g: T.BufferGeometry, parts: Part[], roughness: number) => {
    const m = new T.InstancedMesh(g, new T.MeshStandardMaterial({ roughness }), Math.max(1, parts.length));
    parts.forEach((p, i) => {
      m.setMatrixAt(i, p.m);
      m.setColorAt(i, p.c);
    });
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  };
  mesh(new T.BoxGeometry(), boxes, 0.85);
  mesh(new T.CylinderGeometry(0.5, 0.5, 1, 14), cyls, 0.8);
  mesh(new T.SphereGeometry(0.5, 10, 7), spheres, 0.9);
  const paving = new T.Mesh(
    tileGeo,
    new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  );
  paving.receiveShadow = true;
  group.add(paving);
  return group;
}
