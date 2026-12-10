import * as T from "three";
import { hash, random } from "./geography";
import type { Height, Point, Road } from "./geography";
import { CLOCK_TOWER } from "./landmarks";

// Saat Kulesi / İskele square furniture (docs/PROJECT_DECISIONS.md D2/D8). Everything here is ESTIMATED detail informed
// by owner-supplied reference photographs (appearance only): positions are hand-placed or offset from mapped roads and
// are not surveyed; nothing is read from the data beyond the road polylines it is aligned to. Seeded from fixed strings
// (rule 13, no Math.random). Five instanced meshes (boxes, cylinders, spheres, cones, pyramids), so five draw calls.

export const SQUARE_TEXT = {
  group: "Square furniture and trees (estimated, owner-supplied reference photographs, appearance only)",
};

type Part = { m: T.Matrix4; c: T.Color };

export function squareFurniture(height: Height, roads: Road[]) {
  const boxes: Part[] = [],
    cyls: Part[] = [],
    spheres: Part[] = [],
    cones: Part[] = [],
    pyramids: Part[] = [];
  const o = new T.Object3D(),
    parent = new T.Object3D(),
    euler = new T.Euler();
  // Part in a local frame (origin x, z at the ground, yaw about y); `rz`/`rx` tilt the part inside that frame.
  const put = (
    list: Part[],
    x: number,
    z: number,
    yaw: number,
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number,
    color: string,
    rz = 0,
    rx = 0,
  ) => {
    parent.position.set(x, height(x, z), z);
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
  const box = (x: number, z: number, yaw: number, lx: number, ly: number, lz: number, w: number, h: number, d: number, c: string) =>
    put(boxes, x, z, yaw, lx, ly + h / 2, lz, w, h, d, c);
  const cyl = (x: number, z: number, lx: number, ly: number, lz: number, d: number, h: number, c: string) =>
    put(cyls, x, z, 0, lx, ly + h / 2, lz, d, h, d, c);

  // Polyline helper: points every `step` m from `from` to `to`, `side` m to the left of the travel direction.
  const road = (id: string) => roads.find((r) => r.id.split("/")[0] === id)?.path;
  const along = (path: Point[] | undefined, from: number, to: number, step: number, side: number) => {
    const out: { x: number; z: number; yaw: number }[] = [];
    if (!path) return out;
    let run = 0;
    let next = from;
    for (let i = 0; i + 1 < path.length && next <= to; i++) {
      const [ax, az] = path[i],
        [bx, bz] = path[i + 1],
        len = Math.hypot(bx - ax, bz - az),
        dx = (bx - ax) / len,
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

  const lamp = (x: number, z: number, yaw: number) => {
    const green = "#2f6b46";
    cyl(x, z, 0, 0, 0, 0.28, 5.6, "#e8eae4");
    cyl(x, z, 0, 0, 0, 0.34, 0.5, green);
    for (const s of [-1, 1]) {
      box(x, z, yaw, 0, 5.4, s * 0.8, 0.07, 0.07, 1.6, green);
      box(x, z, yaw, 0, 5.26, s * 1.5, 0.28, 0.16, 0.5, "#f3efdc");
    }
  };
  const bench = (x: number, z: number, yaw: number) => {
    box(x, z, yaw, 0, 0.42, 0, 0.5, 0.1, 1.8, "#8a5f3a");
    box(x, z, yaw, -0.22, 0.52, 0, 0.08, 0.5, 1.8, "#8a5f3a");
    box(x, z, yaw, 0, 0, -0.8, 0.4, 0.42, 0.1, "#3d3f3c");
    box(x, z, yaw, 0, 0, 0.8, 0.4, 0.42, 0.1, "#3d3f3c");
  };

  // --- Tower roundabout: fountain basin, round bed, brick / green kerb, two dolphins, arrow sign, two lamps.
  const { x: tx, z: tz } = CLOCK_TOWER;
  const rb = random(hash(CLOCK_TOWER.id + ":square"));
  cyl(tx, tz, 0, 0, 0, 15.2, 0.32, "#5b4632"); // soil of the round bed
  cyl(tx, tz, 0, 0, 0, 10.8, 0.58, "#d6d0c2"); // fountain basin wall
  cyl(tx, tz, 0, 0.5, 0, 9.8, 0.1, "#4f9bb8"); // basin water
  const flowers = ["#c8283c", "#e05a78", "#f4eee8", "#d93a4c", "#e9a3b5", "#3f7a3c"];
  for (let i = 0; i < 90; i++) {
    const a = rb() * Math.PI * 2,
      r = 5.9 + rb() * 1.6,
      s = 0.4 + rb() * 0.3,
      c = flowers[Math.floor(rb() * flowers.length)];
    put(spheres, tx + Math.cos(a) * r, tz + Math.sin(a) * r, 0, 0, 0.45, 0, s, s * 0.8, s, c);
  }
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2,
      kx = tx + Math.cos(a) * 7.8,
      kz = tz + Math.sin(a) * 7.8;
    box(kx, kz, -a - Math.PI / 2, 0, 0, 0, 0.5, 0.36, 1.82, i % 2 ? "#2f7a4a" : "#a64b34");
  }
  // Two dolphin shapes (simple spheres: body arc, head, tail fluke) on the planter, either side of the tower.
  for (const s of [-1, 1]) {
    const dx = tx + s * 2.6,
      grey = "#8fa3b0";
    put(spheres, dx, tz, 0, 0, 1.35, 0, 0.55, 1.5, 0.55, grey, s * 0.35);
    put(spheres, dx, tz, 0, -s * 0.5, 2.3, 0, 0.5, 0.5, 0.5, grey);
    put(spheres, dx, tz, 0, -s * 0.74, 2.35, 0, 0.5, 0.18, 0.18, grey, s * 0.2);
    put(spheres, dx, tz, 0, s * 0.45, 0.75, 0, 0.7, 0.28, 0.28, grey);
    put(spheres, dx, tz, 0, s * 0.75, 0.85, 0, 0.18, 0.4, 0.5, "#7d909e");
  }
  cyl(tx + 8.7, tz - 4, 0, 0, 0, 0.12, 2.2, "#4b4f52"); // generic blue arrow sign (no text)
  box(tx + 8.7, tz - 4, -0.5, 0, 1.6, 0, 0.1, 0.8, 0.8, "#2f62b8");
  lamp(tx + 7.1, tz + 7.5, 0.7);
  lamp(tx - 7.4, tz - 7.2, 0.7);

  // --- İskele side (estimated placement): minibus terminal along the residential road, bus stop, flag pole, beds.
  const iskele = road("w600346588");
  const terminal = along(iskele, 6, 27, 6.6, -5.2);
  const buses = "#f1eee2",
    stripe = "#e0b020";
  for (const [k, p] of terminal.entries()) {
    for (const row of [0, 1]) {
      if (row && k > 2) continue;
      const bx = p.x + Math.sin(p.yaw) * row * 4.8,
        bz = p.z + Math.cos(p.yaw) * row * 4.8;
      const y = p.yaw;
      box(bx, bz, y, 0, 0.35, 0, 6, 1.5, 2.1, buses);
      box(bx, bz, y, 0, 0.8, 0, 6.02, 0.3, 2.12, stripe);
      box(bx, bz, y, 0.1, 1.55, 0, 5.2, 0.5, 2.14, "#44525a");
      box(bx, bz, y, 0, 1.95, 0, 5.8, 0.12, 2.0, buses);
      box(bx, bz, y, -2.0, 0.1, 0, 0.5, 0.25, 1.9, "#3d3f3c");
    }
  }
  const stop = terminal[0] ? { x: terminal[0].x - 4.5 * Math.cos(terminal[0].yaw), z: terminal[0].z + 4.5 * Math.sin(terminal[0].yaw), yaw: terminal[0].yaw } : undefined;
  if (stop) {
    box(stop.x, stop.z, stop.yaw, 0, 2.6, 0, 3.2, 0.14, 1.5, "#2f6b46"); // generic bus-stop shelter
    for (const s of [-1, 1]) for (const t of [-1, 1]) box(stop.x, stop.z, stop.yaw, s * 1.5, 0, t * 0.65, 0.08, 2.6, 0.08, "#2f6b46");
    bench(stop.x, stop.z, stop.yaw + Math.PI / 2);
  }
  // Flag pole and round yellow beds on the park fringe.
  cyl(-24.5, -88, 0, 0, 0, 0.2, 9, "#d5d8d4");
  put(boxes, -24.5, -88, 0, 0.9, 8.1, 0, 1.8, 1.1, 0.03, "#c8283c");
  for (const [bx, bz] of [[-12, -93], [-7, -97]] as const) {
    cyl(bx, bz, 0, 0, 0, 3.8, 0.32, "#5b4632");
    for (let i = 0; i < 18; i++) {
      const a = rb() * Math.PI * 2,
        r = rb() * 1.6;
      put(spheres, bx + Math.cos(a) * r, bz + Math.sin(a) * r, 0, 0, 0.42, 0, 0.5, 0.4, 0.5, rb() < 0.7 ? "#f2c418" : "#e8a216");
    }
  }
  lamp(-22, -96, 0);
  lamp(-3, -84, 1.2);
  bench(-6, -86, 0.4);
  bench(-9, -80, -1.2);
  // Dark cobbled paving patch under the terminal (low box, estimated).
  const apron = terminal[1];
  if (apron) box(apron.x + 4, apron.z + 4, apron.yaw, 0, 0.04, 0, 26, 0.06, 10, "#5f6368");

  // --- Quay (estimated): parked cars on both quay roads, sea-side planters + green railing, benches, small kiosk.
  const carColors = ["#c8d0d4", "#2f3b4a", "#a22b2b", "#e6e2d6", "#6b7a6a", "#9aa3a8", "#d8c48a", "#363a3f"];
  const cars = [...along(road("w1510997916"), 6, 50, 5.8, -5.0), ...along(road("w1459870632"), 8, 60, 6.2, -4.8)];
  cars.forEach((p, i) => {
    const c = carColors[Math.floor(rb() * carColors.length)];
    if (i % 5 === 4) return; // gaps in the row
    box(p.x, p.z, p.yaw, 0, 0.25, 0, 4.3, 0.75, 1.8, c);
    box(p.x, p.z, p.yaw, -0.2, 1.0, 0, 2.3, 0.55, 1.62, "#3c4a52");
    box(p.x, p.z, p.yaw, -0.2, 1.52, 0, 2.2, 0.06, 1.6, c);
  });
  const promenade = road("w1500766926");
  for (const p of along(promenade, 14, 78, 9, 2.4)) {
    box(p.x, p.z, p.yaw, 0, 0, 0, 3.4, 0.5, 0.8, "#8a6a48"); // low wooden planter
    cyl(p.x, p.z, 0, 0.5, 0, 0.6, 0.45, "#5f8a3f");
  }
  for (const p of along(promenade, 6, 82, 2.2, 3.4)) cyl(p.x, p.z, 0, 0, 0, 0.07, 1.0, "#2f6b46");
  for (const p of along(promenade, 6, 80, 4.4, 3.4)) box(p.x, p.z, p.yaw, 0, 0.95, 0, 4.6, 0.07, 0.07, "#2f6b46");
  for (const p of along(promenade, 19, 79, 14, -1.4)) bench(p.x, p.z, p.yaw + Math.PI / 2);
  for (const p of along(promenade, 24, 74, 20, -2.8)) lamp(p.x, p.z, p.yaw);
  // Cobbled patch on the promenade and a small hip-roofed brown kiosk (generic, no text).
  box(-60, -62, 0, 0, 0.04, 0, 12, 0.06, 18, "#5f6368");
  box(-55, -72, 0, 0, 0, 0, 3.2, 2.5, 3.2, "#7a5a3c");
  put(pyramids, -55, -72, 0, 0, 2.5 + 0.7, 0, 4.9 * 1.414, 1.4, 4.9 * 1.414, "#a85a2a");
  box(-55, -72, 0, 0, 0.7, 1.62, 1.8, 0.9, 0.06, "#2d3438");

  // --- Trees (estimated): umbrella pines, bare/autumn planes, olives, a few clipped conical shrubs.
  const plane = (x: number, z: number, s = 1) => {
    cyl(x, z, 0, 0, 0, 0.8 * s, 6.9 * s, "#8a8272");
    for (const [dx, dy, dz, k] of [[0, 6.4, 0, 3.0], [1.6, 7.2, 0.8, 2.2], [-1.5, 7.0, -1.0, 2.4], [0.4, 8.2, -1.3, 1.9]] as const) {
      const c = rb() < 0.5 ? "#a8915a" : "#8c7550";
      put(spheres, x, z, 0, dx * s, dy * s, dz * s, k * s, k * 0.75 * s, k * s, c);
    }
  };
  const pine = (x: number, z: number, s = 1) => {
    cyl(x, z, 0, 0, 0, 0.6 * s, 7.4 * s, "#6b4a33");
    put(spheres, x, z, 0, 0, 8.3 * s, 0, 8.2 * s, 2.6 * s, 8.2 * s, "#3f6a3a");
    put(spheres, x, z, 0, 1.2 * s, 9.2 * s, 0.8 * s, 5.2 * s, 1.8 * s, 5.2 * s, "#4a7740");
  };
  const olive = (x: number, z: number) => {
    cyl(x, z, 0, 0, 0, 0.4, 2.0, "#6e6552");
    put(spheres, x, z, 0, 0, 3.0, 0, 3.4, 2.6, 3.4, "#7c8a63");
  };
  for (const [x, z] of [[-8, -95], [-4, -75], [-14, -88], [2, -62], [95, -50], [80, -60]] as const) plane(x, z, 0.9 + rb() * 0.4);
  for (const [x, z] of [[4, -90], [10, -70], [-2, -99], [12, -82], [100, -58]] as const) pine(x, z, 0.9 + rb() * 0.3);
  for (const [x, z] of [[-12, -62], [-7, -68], [-16, -66], [86, -48]] as const) olive(x, z);
  for (const [x, z] of [[-26, -86], [-26, -92], [-25, -80], [-27, -98]] as const) {
    put(cones, x, z, 0, 0, 1.1, 0, 1.5, 2.2, 1.5, "#3a6a35");
  }

  const group = new T.Group();
  group.name = SQUARE_TEXT.group;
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
  mesh(new T.ConeGeometry(0.5, 1, 9), cones, 0.9);
  mesh(new T.ConeGeometry(0.5, 1, 4, 1).rotateY(Math.PI / 4), pyramids, 0.85);
  return group;
}
