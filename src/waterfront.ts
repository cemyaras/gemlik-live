import * as T from "three";
import { hash, random } from "./geography";
import type { Area, Building, Height, Point, Road } from "./geography";
import { LANDMARK_BUILDINGS } from "./landmark-buildings";

// Waterfront strip detail: the pier (OSM w77362926, read as a long mole), the Atatürk Kordonu / Dr. Ziya Kaya Blv. quay
// promenade, the south promenade and the facade extras of the waterfront apartment row (docs/PROJECT_DECISIONS.md
// D2/D8). Everything here is ESTIMATED detail informed by owner-supplied reference photographs (appearance only): no
// exact match is claimed, no brand names, logos or sign text. Positions are offsets from mapped polylines / outlines
// (footways, roads, the pier ring) and are filtered at build time against building footprints, carriageways and the
// sea (except the intended pier, mole-rock, quay-edge rock and mooring items, flagged in `userData.seaOk`). Seeded from
// ids (rule 13, no Math.random). Static: the ferry and the small boats are moored and do not move, so no shadow-map
// update is needed (rule 14). Five draw calls: boxes, cylinders, rocks (icosahedra), square pyramids (roofs,
// umbrellas) and one vertex-coloured paving mesh.

export const WATERFRONT_TEXT = {
  group: "Waterfront: pier, quay promenade, moored ferry and boats (estimated, owner-supplied reference photographs, appearance only)",
};

/** Counts printed by scripts/square-placement.mjs --waterfront. */
export const waterfrontStats = { placed: 0, rejected: 0, tiles: 0, pier: 0 };

type Part = { m: T.Matrix4; c: T.Color; s: number }; // s: 1 = intended sea item, 2 = building-attached (facade / roof)
const OPEN_KINDS = ["footway", "path", "pedestrian", "steps", "cycleway"];
const PIER_ID = "w77362926";
// Mapped lines the promenade is offset from: the quay footway below the Kordonu road, the south promenade footway,
// and the Kordonu road itself (parked cars on its sea side).
const QUAY_FOOTWAY = "w1217216676";
const SOUTH_FOOTWAY = "w1217216668";
const KORDONU_ROAD = "w260920447";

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
const box4 = (ring: Point[]): [number, number, number, number] => {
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
  return [x0, z0, x1, z1];
};

export function waterfrontDetails(
  buildings: Building[],
  roads: Road[],
  areas: Area[],
  water: Area[],
  bounds: [number, number, number, number],
  height: Height,
) {
  waterfrontStats.placed = waterfrontStats.rejected = waterfrontStats.tiles = waterfrontStats.pier = 0;
  const boxes: Part[] = [],
    cyls: Part[] = [],
    rocks: Part[] = [],
    pyramids: Part[] = [];
  const o = new T.Object3D(),
    parent = new T.Object3D(),
    euler = new T.Euler();
  let gy: number | undefined; // ground override (pier deck, water line, roofs)
  let seaOk = false; // parts placed while true are intended pier / mole / mooring / quay-edge items (may stand in the sea)
  let attached = false; // parts placed while true sit on a building facade / roof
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
    list.push({ m: parent.matrix.clone().multiply(o.matrix), c: new T.Color(color), s: seaOk ? 1 : attached ? 2 : 0 });
  };
  // `ly` is the bottom of the part; local x/z are rotated by `yaw` about the pivot (x, z).
  const box = (x: number, z: number, yaw: number, lx: number, ly: number, lz: number, w: number, h: number, d: number, c: string, rx = 0, rz = 0) =>
    put(boxes, x, z, yaw, lx, ly + h / 2, lz, w, h, d, c, rz, rx);
  const cyl = (x: number, z: number, yaw: number, lx: number, ly: number, lz: number, d: number, h: number, c: string) =>
    put(cyls, x, z, yaw, lx, ly + h / 2, lz, d, h, d, c);
  const pyr = (x: number, z: number, yaw: number, lx: number, ly: number, lz: number, w: number, h: number, d: number, c: string) =>
    put(pyramids, x, z, yaw, lx, ly + h / 2, lz, w, h, d, c);
  const rock = (x: number, z: number, yaw: number, lx: number, ly: number, lz: number, w: number, h: number, d: number, c: string) =>
    put(rocks, x, z, yaw, lx, ly, lz, w, h, d, c);

  // --- Obstacles: building footprints, carriageways and the sea, with bounding boxes (build time only).
  const bld = buildings.map((b) => ({ ring: b.rings[0] as Point[], box: box4(b.rings[0]) }));
  const wat = water.map((w) => ({ rings: w.rings as Point[][], box: box4(w.rings[0]) }));
  const carriage = roads
    .filter((r) => !OPEN_KINDS.includes(r.kind))
    .map((r) => {
      const b = box4(r.path);
      return { r, box: [b[0] - r.width, b[1] - r.width, b[2] + r.width, b[3] + r.width] };
    });
  const inSea = (x: number, z: number) =>
    wat.some(
      (w) => x >= w.box[0] && x <= w.box[2] && z >= w.box[1] && z <= w.box[3] && inRing(x, z, w.rings[0]) && !w.rings.slice(1).some((h) => inRing(x, z, h)),
    );
  const buildingDist = (x: number, z: number) => {
    let best = Infinity;
    for (const { ring, box: bx } of bld) {
      if (x < bx[0] - 3 || x > bx[2] + 3 || z < bx[1] - 3 || z > bx[3] + 3) continue; // only distances < 3 m matter
      if (inRing(x, z, ring)) return 0;
      for (let k = 1; k < ring.length; k++) best = Math.min(best, segDist(x, z, ring[k - 1], ring[k]));
    }
    return best;
  };
  const onCarriage = (x: number, z: number) =>
    carriage.some(
      ({ r, box: bx }) =>
        x >= bx[0] && x <= bx[2] && z >= bx[1] && z <= bx[3] && r.path.some((p, k) => k > 0 && segDist(x, z, r.path[k - 1], p) < r.width / 2 - 0.2),
    );
  const pathDist = (x: number, z: number, path: Point[] | undefined) => {
    let best = Infinity;
    if (path) for (let k = 1; k < path.length; k++) best = Math.min(best, segDist(x, z, path[k - 1], path[k]));
    return best;
  };
  const anyRoadDist = (x: number, z: number) => Math.min(...roads.map((r) => pathDist(x, z, r.path)));
  // Coast = water outline edges that are not on the clipped study-area bounds ("which way is the sea").
  const coastEdges: [Point, Point][] = [];
  for (const w of water) {
    const ring = w.rings[0] as Point[];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length];
      const onBound =
        [bounds[0], bounds[2]].some((v) => Math.abs(a[0] - v) < 1 && Math.abs(b[0] - v) < 1) ||
        [bounds[1], bounds[3]].some((v) => Math.abs(a[1] - v) < 1 && Math.abs(b[1] - v) < 1);
      if (!onBound) coastEdges.push([a, b]);
    }
  }
  const coastDist = (x: number, z: number) => {
    let best = Infinity;
    for (const [a, b] of coastEdges) best = Math.min(best, segDist(x, z, a, b));
    return best;
  };
  const foot = (x: number, z: number, yaw: number, w: number, d: number): Point[] => {
    const c = Math.cos(yaw),
      s = Math.sin(yaw),
      pts: Point[] = [[x, z]];
    for (const a of [-w / 2, w / 2]) for (const b of [-d / 2, d / 2]) pts.push([x + a * c + b * s, z - a * s + b * c]);
    return pts;
  };
  /** Footprint clear of every building (pad m), every mapped carriageway and (unless `wet`) the sea. */
  const ok = (x: number, z: number, yaw: number, w: number, d: number, pad = 0.3, wet = false) =>
    foot(x, z, yaw, w, d).every(([px, pz]) => buildingDist(px, pz) >= pad && !onCarriage(px, pz) && (wet || !inSea(px, pz)));
  const keep = (good: boolean) => {
    if (good) waterfrontStats.placed++;
    else waterfrontStats.rejected++;
    return good;
  };
  const lowest = (x: number, z: number, yaw: number, w: number, d: number) =>
    Math.min(...foot(x, z, yaw, w, d).map(([px, pz]) => height(px, pz)));

  // --- Polyline helpers. Samples carry the unit tangent (tx, tz); local +x of a part is the tangent, local +z is
  // (-tz, tx). `sea` is +1 / -1 so that the sea lies towards sea * (tz, -tx) = -sea * (local +z).
  const road = (id: string) => roads.find((r) => r.id.split("/")[0] === id)?.path;
  type Sample = { x: number; z: number; tx: number; tz: number; yaw: number };
  const samples = (path: Point[] | undefined, from: number, to: number, step: number) => {
    const out: Sample[] = [];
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
        out.push({ x: ax + dx * t, z: az + dz * t, tx: dx, tz: dz, yaw: -Math.atan2(dz, dx) });
        next += step;
      }
      run += len;
    }
    return out;
  };
  const lengthOf = (path: Point[] | undefined) =>
    path ? path.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - path[i - 1][0], p[1] - path[i - 1][1]) : 0), 0) : 0;
  const seaSign = (path: Point[] | undefined) => {
    let vote = 0;
    for (const s of samples(path, 5, lengthOf(path) - 5, 25))
      vote += coastDist(s.x + s.tz * 12, s.z - s.tx * 12) < coastDist(s.x - s.tz * 12, s.z + s.tx * 12) ? 1 : -1;
    return vote >= 0 ? 1 : -1;
  };
  /** Point at lateral offset d m from a sample: positive towards the sea, negative landward. */
  const lat = (s: Sample, sea: number, d: number): Point => [s.x + s.tz * sea * d, s.z - s.tx * sea * d];

  // --- Props ---------------------------------------------------------------------------------------------------
  const lamp = (x: number, z: number, yaw: number, arm: number) => {
    // Tall dark-grey pole with one arm pointing along local z * `arm` (+1 / -1).
    cyl(x, z, 0, 0, 0, 0, 0.34, 0.5, "#3a3e40");
    cyl(x, z, 0, 0, 0, 0, 0.2, 6.2, "#464b4e");
    box(x, z, yaw, 0, 6.1, arm * 0.7, 0.09, 0.09, 1.5, "#464b4e");
    box(x, z, yaw, 0, 5.98, arm * 1.45, 0.3, 0.14, 0.7, "#f1eedd");
  };
  const bench = (x: number, z: number, yaw: number, back: number) => {
    // Slatted wooden bench, 1.9 m along local x; the backrest is on local z * `back`.
    box(x, z, yaw, 0, 0.42, 0, 1.9, 0.07, 0.5, "#8a5a3a");
    box(x, z, yaw, 0, 0.62, back * 0.22, 1.9, 0.4, 0.06, "#7d4f31");
    for (const s of [-0.8, 0.8]) box(x, z, yaw, s, 0, 0, 0.07, 0.42, 0.42, "#2f3234");
  };
  const planter = (x: number, z: number, yaw: number, r: () => number) => {
    box(x, z, yaw, 0, 0, 0, 2.8, 0.7, 0.9, "#8a5a38"); // wooden box
    box(x, z, yaw, 0, 0.7, 0, 2.5, 0.06, 0.65, "#4d3a28"); // soil
    for (let k = -1; k <= 1; k++)
      rock(x, z, yaw, k * 0.8, 1.05, 0, 0.8 + r() * 0.3, 0.55 + r() * 0.2, 0.7 + r() * 0.2, r() < 0.5 ? "#5f8a3f" : "#6f9a47");
  };
  const carColors = ["#c8d0d4", "#2f3b4a", "#a22b2b", "#e6e2d6", "#6b7a6a", "#9aa3a8", "#d8c48a", "#363a3f", "#eceae4"];
  const car = (x: number, z: number, yaw: number, c: string) => {
    box(x, z, yaw, 0, 0.25, 0, 4.3, 0.75, 1.8, c);
    box(x, z, yaw, -0.2, 1.0, 0, 2.3, 0.55, 1.62, "#3c4a52");
    box(x, z, yaw, -0.2, 1.52, 0, 2.2, 0.06, 1.6, c);
  };
  // Green- or brown-roofed kiosk (4.4 x 3.2 m), the blank window / sign band on local z * `front` (facing the sea).
  const kiosk = (x: number, z: number, yaw: number, front: number, wall: string, roof: string, w = 4.4, d = 3.2) => {
    box(x, z, yaw, 0, 0, 0, w, 2.6, d, wall);
    box(x, z, yaw, 0, 0.9, front * (d / 2 + 0.02), w - 1, 1.0, 0.05, "#4a5a60"); // counter window
    box(x, z, yaw, 0, 2.15, front * (d / 2 + 0.03), w - 0.6, 0.4, 0.05, "#e4dccb"); // blank sign band (no text)
    pyr(x, z, yaw, 0, 2.6, 0, w + 1.0, 1.3, d + 1.0, roof);
  };
  const umbrella = (x: number, z: number, c: string) => {
    cyl(x, z, 0, 0, 0, 0, 0.07, 2.5, "#e8eae4");
    pyr(x, z, 0, 0, 2.3, 0, 3.0, 0.5, 3.0, c);
    cyl(x, z, 0, 0.9, 0, 0.7, 0.8, 0.72, "#4a3a2c"); // two small tables under the canopy
    cyl(x, z, 0, -0.9, 0, -0.7, 0.8, 0.72, "#4a3a2c");
  };
  const umbrellaColors = ["#f0e8d4", "#3f7f55", "#e8d9b0", "#f0e8d4"];
  const rockColors = ["#8a8a84", "#767874", "#9a9690", "#6f716e"];

  // --- Pier (mapped outline w77362926): frame from its longest edge, l along the pier from the land end, w across.
  const pierArea = areas.find((a) => a.id.split("/")[0] === PIER_ID);
  const pierRing = pierArea?.rings[0] as Point[] | undefined;
  let ferrySide = 0;
  if (pierRing) {
    let ux = 1,
      uz = 0,
      best = 0;
    for (let i = 0; i < pierRing.length; i++) {
      const p = pierRing[i],
        q = pierRing[(i + 1) % pierRing.length],
        len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len > best) ((best = len), (ux = (q[0] - p[0]) / len), (uz = (q[1] - p[1]) / len));
    }
    let tLo = Infinity, tHi = -Infinity, sLo = Infinity, sHi = -Infinity;
    for (const [x, z] of pierRing) {
      const t = x * ux + z * uz,
        s = -x * uz + z * ux;
      tLo = Math.min(tLo, t); tHi = Math.max(tHi, t); sLo = Math.min(sLo, s); sHi = Math.max(sHi, s);
    }
    const sc = (sLo + sHi) / 2,
      half = (sHi - sLo) / 2,
      at = (t: number, s: number): Point => [t * ux - s * uz, t * uz + s * ux],
      loEnd = at(tLo + 4, sc),
      hiEnd = at(tHi - 4, sc),
      rootIsLo = height(loEnd[0], loEnd[1]) >= height(hiEnd[0], hiEnd[1]),
      sgn = rootIsLo ? 1 : -1,
      dx = sgn * ux,
      dz = sgn * uz,
      root = at(rootIsLo ? tLo : tHi, sc),
      L = tHi - tLo,
      yaw = -Math.atan2(dz, dx),
      P = (l: number, w: number): Point => [root[0] + dx * l - dz * w, root[1] + dz * l + dx * w],
      deckY = (x: number, z: number) => Math.max(1.2, height(x, z) + 0.35),
      pr = random(hash(PIER_ID + ":waterfront"));
    const onDeck = (l: number, w: number, fl: number, fw: number) => {
      const [x, z] = P(l, w);
      return foot(x, z, yaw, fl, fw).every(([px, pz]) => inRing(px, pz, pierRing));
    };
    const deckItem = (l: number, w: number, fl: number, fw: number, place: (x: number, z: number) => void) => {
      if (!keep(onDeck(l, w, fl, fw))) return;
      const [x, z] = P(l, w);
      gy = deckY(x, z);
      seaOk = true;
      place(x, z);
      gy = undefined;
      seaOk = false;
      waterfrontStats.pier++;
    };
    // Lamp posts alternate along both edges, benches face the water, bollards close to the edge.
    for (let l = 14, k = 0; l < L - 12; l += 21, k++) {
      const w = (k % 2 ? 1 : -1) * (half - 1.0);
      deckItem(l, w, 0.6, 0.6, (x, z) => lamp(x, z, yaw, -Math.sign(w)));
    }
    for (let l = 26, k = 0; l < L - 20; l += 29, k++) {
      const w = (k % 2 ? 1 : -1) * (half - 2.5);
      deckItem(l, w, 1.9, 0.6, (x, z) => bench(x, z, yaw, -Math.sign(w)));
    }
    for (let l = 7; l < L - 6; l += 6.2) for (const w of [-half + 0.55, half - 0.55]) deckItem(l, w, 0.4, 0.4, (x, z) => cyl(x, z, 0, 0, 0, 0, 0.32, 0.5, "#2f3234"));
    // End waiting hall: pale teal walls, dark window band, orange-brown hip roof (the head platform is in landmarks.ts).
    deckItem(L - 10, 0, 6.8, 5.4, (x, z) => {
      box(x, z, yaw, 0, 0, 0, 6.6, 2.8, 5.2, "#9ec4b8");
      box(x, z, yaw, 0, 0.9, 0, 6.64, 1.0, 5.24, "#3f5a60");
      box(x, z, yaw, 3.31, 0, 0, 0.05, 2.2, 1.1, "#4a3a2c"); // door towards the end
      pyr(x, z, yaw, 0, 2.8, 0, 8.4, 1.9, 7.0, "#b8602c");
    });
    // Small ticket kiosk with an orange hip roof near the land end, and a low open shelter further out.
    deckItem(20, -(half - 3.4), 3.8, 3.2, (x, z) => {
      box(x, z, yaw, 0, 0, 0, 3.6, 2.6, 3.0, "#efe3cb");
      box(x, z, yaw, 0, 0.9, 1.52, 2.6, 0.9, 0.05, "#4a5a60");
      pyr(x, z, yaw, 0, 2.6, 0, 4.8, 1.4, 4.2, "#c8662a");
    });
    deckItem(66, half - 3.6, 6.6, 3.6, (x, z) => {
      for (const sx of [-3, 3]) for (const sz of [-1.5, 1.5]) box(x, z, yaw, sx, 0, sz, 0.12, 2.6, 0.12, "#3f6f6a");
      box(x, z, yaw, 0, 2.6, 0, 6.6, 0.22, 3.6, "#3f6f6a");
      bench(x, z, yaw, 1);
    });
    // Moored white two-deck ferry on the side that is open water, small boats on the other side.
    const sides = [1, -1];
    let lf = 0;
    search: for (const frac of [0.5, 0.42, 0.58, 0.7, 0.34, 0.8]) {
      for (const side of sides) {
        const l = L * frac,
          [x, z] = P(l, side * (half + 5));
        if (!foot(x, z, yaw, 31, 7.4).every(([px, pz]) => inSea(px, pz) && !inRing(px, pz, pierRing) && buildingDist(px, pz) > 1)) continue;
        ferrySide = side;
        lf = l;
        break search;
      }
    }
    if (ferrySide) {
      const [x, z] = P(lf, ferrySide * (half + 5));
      gy = 0;
      seaOk = true;
      box(x, z, yaw, 0, -0.2, 0, 27.6, 1.1, 6.02, "#1f3550"); // dark waterline band
      box(x, z, yaw, 0, 0.9, 0, 28, 1.5, 6, "#f4f2ea"); // white hull
      box(x, z, yaw + Math.PI / 4, 14, -0.2, 0, 4.2, 1.1, 4.2, "#1f3550"); // pointed bow (rotated square)
      box(x, z, yaw + Math.PI / 4, 14, 0.9, 0, 4.2, 1.5, 4.2, "#f4f2ea");
      box(x, z, yaw, -1.5, 2.4, 0, 22, 2.3, 5.2, "#f4f2ea"); // lower deck cabin
      box(x, z, yaw, -1.5, 3.1, 0, 22.1, 0.9, 5.25, "#38505f"); // window band
      box(x, z, yaw, -3.0, 4.7, 0, 13, 2.1, 4.4, "#f4f2ea"); // upper deck
      box(x, z, yaw, -3.0, 5.3, 0, 13.1, 0.8, 4.45, "#38505f");
      box(x, z, yaw, -3.0, 6.8, 0, 13.6, 0.14, 4.7, "#c9ccc8"); // roof
      box(x, z, yaw, 2.2, 6.9, 0, 4, 1.8, 3.6, "#f4f2ea"); // wheelhouse
      box(x, z, yaw, 2.2, 7.4, 0, 4.05, 0.7, 3.65, "#38505f");
      cyl(x, z, yaw, -6.5, 6.9, 0, 1.5, 2.4, "#e9e3d0"); // funnel
      cyl(x, z, yaw, -6.5, 8.4, 0, 1.52, 0.5, "#2f4f7a");
      cyl(x, z, yaw, 2.2, 8.7, 0, 0.14, 3, "#cfd2cf"); // mast
      for (let k = -4; k <= 4; k++) box(x, z, yaw, k * 3, 0.5, -ferrySide * 3.15, 0.5, 0.6, 0.5, "#1c1c1c"); // fenders
      gy = undefined;
      seaOk = false;
      waterfrontStats.pier++;
    }
    const boatSide = ferrySide ? -ferrySide : 1;
    const boatColors = ["#f1ead9", "#537b8c", "#8a5f3a", "#f1ead9", "#a8402f"];
    const boatLs: number[] = [];
    for (const [k, frac] of [0.18, 0.34, 0.6, 0.78, 0.9].entries()) {
      const l = L * frac,
        [x, z] = P(l, boatSide * (half + 2.2 + pr() * 0.6));
      if (!keep(foot(x, z, yaw, 6.4, 2.4).every(([px, pz]) => inSea(px, pz) && !inRing(px, pz, pierRing) && buildingDist(px, pz) > 1))) continue;
      boatLs.push(l);
      const c = boatColors[k % boatColors.length];
      gy = 0.05;
      seaOk = true;
      box(x, z, yaw, 0, 0, 0, 5.0, 0.75, 1.9, c);
      box(x, z, yaw + Math.PI / 4, 2.5, 0, 0, 1.35, 0.75, 1.35, c);
      box(x, z, yaw, -0.6, 0.75, 0, 2.0, 0.85, 1.3, "#f4f2ea");
      box(x, z, yaw, -0.6, 1.05, 0, 2.05, 0.35, 1.32, "#38505f");
      box(x, z, yaw, -0.6, 1.6, 0, 2.3, 0.08, 1.5, "#d9d4c4");
      gy = undefined;
      seaOk = false;
      waterfrontStats.pier++;
    }
    // Rock armour along both flanks of the mole (skipping the ferry berth and the boats).
    for (let l = 5; l < L - 3; l += 3.1)
      for (const side of sides) {
        if (side === ferrySide && Math.abs(l - lf) < 18) continue;
        if (side === boatSide && boatLs.some((b) => Math.abs(l - b) < 4.5)) continue;
        const w = side * (half + 1.4 + pr() * 1.2),
          [x, z] = P(l + pr() * 1.4, w),
          sw = 1.3 + pr() * 1.1;
        if (inRing(x, z, pierRing) || !keep(ok(x, z, 0, sw, sw, 0.3, true))) {
          pr();
          continue;
        }
        gy = 0;
        seaOk = true;
        rock(x, z, pr() * 3, 0, 0.3, 0, sw, 0.6 + pr() * 0.5, sw * (0.8 + pr() * 0.3), rockColors[Math.floor(pr() * rockColors.length)]);
        gy = undefined;
        seaOk = false;
        waterfrontStats.pier++;
      }
  }

  // --- Quay promenades: wall, rock armour, bollards, lamps, benches, planters, cafe kiosks, umbrellas.
  const promenade = (id: string, from: number, to: number, cafes: number[], browns: number[]) => {
    const path = road(id),
      sea = seaSign(path),
      r = random(hash(id + ":waterfront"));
    if (!path) return { path, sea };
    const len = Math.min(to, lengthOf(path) - 3);
    // Low concrete sea wall on the land side of the shore footway.
    for (const s of samples(path, from, len, 4.3)) {
      const [x, z] = lat(s, sea, -0.6);
      if (keep(ok(x, z, s.yaw, 4.4, 0.6, 0.3))) {
        gy = lowest(x, z, s.yaw, 4.4, 0.6);
        box(x, z, s.yaw, 0, 0, 0, 4.3, 0.55, 0.45, "#cfcac0");
        gy = undefined;
      }
    }
    // Rock armour in the water in front of the wall (flagged: stands in the sea by design).
    for (const s of samples(path, from, len, 3.1))
      for (let n = r() < 0.5 ? 1 : 2; n > 0; n--) {
        const d = 0.9 + r() * 2.2,
          [x, z] = lat(s, sea, d),
          sw = 1.2 + r() * 1.2;
        if (!inSea(x, z) || !keep(ok(x, z, 0, sw, sw, 0.3, true))) continue;
        gy = 0;
        seaOk = true;
        rock(x, z, r() * 3, 0, 0.3, 0, sw, 0.6 + r() * 0.6, sw * (0.8 + r() * 0.3), rockColors[Math.floor(r() * rockColors.length)]);
        gy = undefined;
        seaOk = false;
      }
    for (const s of samples(path, from, len, 6.3)) {
      const [x, z] = lat(s, sea, -1.25);
      if (keep(ok(x, z, 0, 0.4, 0.4))) cyl(x, z, 0, 0, 0, 0, 0.3, 0.5, "#2f3234");
    }
    for (const s of samples(path, from + 12, len, 24)) {
      const [x, z] = lat(s, sea, -3.4);
      if (keep(ok(x, z, 0, 0.6, 0.6))) lamp(x, z, s.yaw, sea);
    }
    for (const s of samples(path, from + 18, len, 38)) {
      const [x, z] = lat(s, sea, -2.2);
      if (keep(ok(x, z, s.yaw, 1.9, 0.6))) bench(x, z, s.yaw, sea);
    }
    for (const [i, s] of samples(path, from + 8, len, 9.6).entries()) {
      if (i % 4 === 3) continue; // gaps in the row
      const [x, z] = lat(s, sea, -5.0);
      if (keep(ok(x, z, s.yaw, 2.8, 0.9))) {
        gy = lowest(x, z, s.yaw, 2.8, 0.9);
        planter(x, z, s.yaw, r);
        gy = undefined;
      }
    }
    const place = (at: number, brown: boolean) => {
      const s = samples(path, at, at + 0.1, 1)[0];
      if (!s) return;
      const [x, z] = lat(s, sea, -9.5);
      if (!keep(ok(x, z, s.yaw, 6.4, 5.2, 0.6))) return;
      gy = lowest(x, z, s.yaw, 6.4, 5.2);
      if (brown) kiosk(x, z, s.yaw, -sea, "#b59a78", "#6a4a32", 3.4, 2.8);
      else kiosk(x, z, s.yaw, -sea, "#efe6d2", "#3f7f55");
      gy = undefined;
      if (brown) return;
      // Umbrellas with tables between the kiosk and the sea (sea direction = sea * (tz, -tx)).
      for (let k = 0; k < 3; k++) {
        const px = x + s.tx * (k - 1) * 4.4 + s.tz * sea * 5.2,
          pz = z + s.tz * (k - 1) * 4.4 - s.tx * sea * 5.2;
        if (keep(ok(px, pz, 0, 3.4, 3.4, 0.4))) umbrella(px, pz, umbrellaColors[(k + Math.floor(r() * 3)) % umbrellaColors.length]);
      }
    };
    cafes.forEach((a) => place(a, false));
    browns.forEach((a) => place(a, true));
    return { path, sea };
  };
  const north = promenade(QUAY_FOOTWAY, 4, 400, [74, 158, 262], [116, 210, 330]);
  const south = promenade(SOUTH_FOOTWAY, 4, 280, [120], [190]);

  // --- Parked cars along the sea side of the Kordonu road (nose-in, like the photographs), clear of the paving strip.
  const kordonu = road(KORDONU_ROAD),
    ks = seaSign(kordonu),
    cr = random(hash(KORDONU_ROAD + ":cars"));
  for (const s of samples(kordonu, 14, lengthOf(kordonu) - 8, 2.9)) {
    const c = carColors[Math.floor(cr() * carColors.length)],
      jitter = (cr() - 0.5) * 0.12;
    if (cr() < 0.38) continue; // gaps in the row
    const [x, z] = lat(s, ks, 5.7),
      yaw = s.yaw + Math.PI / 2 + jitter;
    if (pathDist(x, z, north.path) < 8.5 || !keep(ok(x, z, yaw, 4.3, 1.8, 0.5))) continue;
    gy = lowest(x, z, yaw, 4.3, 1.8);
    car(x, z, yaw, c);
    gy = undefined;
  }

  // --- Building-attached extras for the waterfront apartment row (landmark-buildings.ts `detail: "front"`).
  const awnings = ["#a8402f", "#3f6fa8", "#3f7f6a", "#d8c9a0", "#c98a2b", "#efe6d2", "#6b4a35"];
  attached = true;
  for (const b of buildings) {
    const art = LANDMARK_BUILDINGS[b.id.split("/")[0]];
    if (art?.detail !== "front") continue;
    const ring = b.rings[0] as Point[],
      r = random(hash(b.id + ":waterfront-detail")),
      [x0, z0, x1, z1] = box4(ring),
      cx = (x0 + x1) / 2,
      cz = (z0 + z1) / 2,
      base = height(cx, cz),
      floors = Math.max(1, Math.round(b.height / 3.1));
    let a2 = 0;
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i],
        q = ring[(i + 1) % ring.length];
      a2 += p[0] * q[1] - q[0] * p[1];
    }
    const outward = a2 > 0 ? 1 : -1;
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i],
        q = ring[(i + 1) % ring.length],
        len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 4) continue;
      const mx = (p[0] + q[0]) / 2,
        mz = (p[1] + q[1]) / 2,
        nx = (outward * (q[1] - p[1])) / len,
        nz = (outward * (p[0] - q[0])) / len,
        yaw = Math.atan2(nx, nz), // local +z = outward normal
        eb = Math.min(base, height(p[0], p[1]), height(q[0], q[1])),
        seaward = coastDist(mx + nx * 5, mz + nz * 5) < coastDist(mx - nx * 5, mz - nz * 5) - 1 && coastDist(mx + nx * 5, mz + nz * 5) < 110,
        streetward = anyRoadDist(mx + nx * 2.5, mz + nz * 2.5) < 6.5;
      if (streetward) {
        // Awnings over the ground floor, one per ~3.4 m bay (plain colours, blank).
        const bays = Math.floor(len / 3.4);
        for (let k = 0; k < bays; k++) {
          if (r() < 0.3) continue;
          const t = (k + 0.5) / bays,
            x = p[0] + (q[0] - p[0]) * t,
            z = p[1] + (q[1] - p[1]) * t;
          if ([[0, 0.1], [0, 1.7], [-1, 0.1], [1, 0.1], [-1, 1.7], [1, 1.7]].some(([a, d]) => onCarriage(x + nx * d + (q[0] - p[0]) / len * a * 1.5, z + nz * d + (q[1] - p[1]) / len * a * 1.5))) continue;
          gy = eb;
          box(x, z, yaw, 0, 2.7, 0.62, (len / bays) * 0.88, 0.07, 1.3, awnings[Math.floor(r() * awnings.length)], 0.38);
          gy = undefined;
        }
      }
      if (seaward && floors >= 3) {
        // Balcony slabs with a low parapet on a staggered grid (the facade atlas already has balcony rows).
        const bays = Math.floor(len / 3.5);
        for (let k = 0; k < bays; k++) {
          const t = (k + 0.5) / bays,
            x = p[0] + (q[0] - p[0]) * t,
            z = p[1] + (q[1] - p[1]) * t;
          for (let fl = 1; fl < floors; fl++) {
            if ((k + fl) % 2 || r() < 0.3 || onCarriage(x + nx * 1.1, z + nz * 1.1)) continue;
            gy = eb;
            const y = fl * 3.1 + 0.05;
            box(x, z, yaw, 0, y, 0.5, 2.4, 0.12, 1.0, "#d7d2c6");
            box(x, z, yaw, 0, y + 0.12, 0.97, 2.4, 0.55, 0.05, r() < 0.5 ? "#c9c4b8" : "#8a9298");
            gy = undefined;
          }
        }
      }
    }
    if (art.roof === "flat") {
      // Flat terrace: water tank + stair head, a dish; point well inside the footprint (seeded).
      for (let tries = 0; tries < 40; tries++) {
        const x = x0 + r() * (x1 - x0),
          z = z0 + r() * (z1 - z0);
        if (!inRing(x, z, ring) || pathDist(x, z, ring.concat([ring[0]])) < 2.6) continue;
        gy = base + b.height;
        cyl(x, z, 0, 0, 0, 0, 1.5, 1.8, "#d4d6d3");
        box(x, z, 0, 2.0, 0, 0, 2.4, 2.3, 2.4, "#bdb8ae");
        cyl(x, z, 0, -1.6, 0, 0.8, 0.7, 0.1, "#d8d8d2");
        gy = undefined;
        break;
      }
    }
  }
  attached = false;

  // --- Paving strips: dark grey large pavers, light braided border and a red edge line, draped on the terrain.
  const pos: number[] = [],
    col: number[] = [],
    pc = random(hash("waterfront:paving")),
    tone = new T.Color();
  const strip = (path: Point[] | undefined, sea: number, from: number, to: number) => {
    const ss = samples(path, from, Math.min(to, lengthOf(path) - 1), 2.4);
    // bands: lateral start / end (m landward of the footway centre line)
    const bands: [number, number, string, string][] = [
      [0.9, 1.5, "#d9d6cf", "#8d8f91"],
      [1.5, 1.66, "#b4483c", "#b4483c"],
      [1.66, 3.86, "#5f6264", "#6b6d6e"],
      [3.86, 6.06, "#666a6b", "#585b5d"],
    ];
    for (let i = 0; i + 1 < ss.length; i++)
      for (const [b0, b1, c0, c1] of bands) {
        const corners: Point[] = [lat(ss[i], sea, -b0), lat(ss[i], sea, -b1), lat(ss[i + 1], sea, -b1), lat(ss[i + 1], sea, -b0)];
        if (!corners.every(([px, pz]) => buildingDist(px, pz) >= 0.3 && !onCarriage(px, pz) && !inSea(px, pz))) continue;
        tone.set(i % 2 ? c0 : c1).multiplyScalar(0.94 + pc() * 0.12);
        const v = corners.map(([px, pz]) => [px, height(px, pz) + 0.12, pz] as const);
        for (const k of [0, 2, 1, 0, 3, 2]) {
          pos.push(...v[k]);
          col.push(tone.r, tone.g, tone.b);
        }
        waterfrontStats.tiles++;
      }
  };
  strip(north.path, north.sea, 4, 400);
  strip(south.path, south.sea, 4, 280);
  const paving = new T.BufferGeometry();
  paving.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  paving.setAttribute("color", new T.Float32BufferAttribute(col, 3));
  paving.computeVertexNormals();

  // --- Meshes.
  const group = new T.Group();
  group.name = WATERFRONT_TEXT.group;
  const flags: Uint8Array[] = [];
  const mesh = (g: T.BufferGeometry, parts: Part[], roughness: number) => {
    const m = new T.InstancedMesh(g, new T.MeshStandardMaterial({ roughness }), Math.max(1, parts.length));
    parts.forEach((p, i) => {
      m.setMatrixAt(i, p.m);
      m.setColorAt(i, p.c);
    });
    m.count = parts.length;
    m.castShadow = true;
    m.receiveShadow = true;
    flags.push(Uint8Array.from(parts.map((p) => p.s)));
    group.add(m);
  };
  const roof = new T.ConeGeometry(Math.SQRT1_2, 1, 4);
  roof.rotateY(Math.PI / 4); // square base aligned with the local axes, half-width 0.5
  mesh(new T.BoxGeometry(), boxes, 0.85);
  mesh(new T.CylinderGeometry(0.5, 0.5, 1, 6), cyls, 0.8);
  mesh(new T.OctahedronGeometry(0.5, 0), rocks, 0.95);
  mesh(roof, pyramids, 0.9);
  group.userData.seaOk = flags; // per instanced mesh (boxes, cylinders, rocks, pyramids): 1 = intended pier / sea item, 2 = building-attached
  const pavingMesh = new T.Mesh(
    paving,
    new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  );
  pavingMesh.receiveShadow = true;
  group.add(pavingMesh);
  return group;
}
