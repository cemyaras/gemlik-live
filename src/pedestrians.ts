import * as T from "three";
import { isBridge, isTunnel, roadPath, surfaceWaterway } from "./bridges";
import type { RoadProfiles } from "./bridges";
import { bounds, contains, hash, random } from "./geography";
import type { Height, Point, Rings, Road, Vectors } from "./geography";
import { footpathKinds } from "./traffic";

const walkingKinds = new Set(["footway", "pedestrian", "steps", "path"]);
const spacing = 34;
const clearance = 0.62; // walking silhouette and the maximum distance between clearance probes
const probeStep = 0.25;
const roadLift = 0.27;
const areaLift = 0.18;
const blocked = new Set(["private", "no"]);

type Walkway = Road & { access?: string; foot?: string };
type Way = { id: string; a: Point; b: Point; length: number; sample: (d: number) => number; lift: number; bridge: boolean };
type Barrier =
  | { rings: Rings; water: boolean }
  | { a: Point; b: Point; radius: number; water: boolean };
type Rect = readonly [number, number, number, number];

const distance = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const mix = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

function segmentDistance(p: Point, a: Point, b: Point) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const l2 = dx * dx + dz * dz;
  const t = l2 ? T.MathUtils.clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2, 0, 1) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz);
}

const nearEdge = (p: Point, rings: Rings) => rings.some((ring) => ring.some((b, i) =>
  segmentDistance(p, ring[(i + ring.length - 1) % ring.length], b) < clearance,
));

function barriers(v: Vectors) {
  const cell = 25, grid = new Map<number, Map<number, Barrier[]>>();
  function insert([x0, z0, x1, z1]: Rect, margin: number, entry: Barrier) {
    for (let x = Math.floor((x0 - margin) / cell); x <= Math.floor((x1 + margin) / cell); x++) {
      const column = grid.get(x) ?? new Map<number, Barrier[]>();
      grid.set(x, column);
      for (let z = Math.floor((z0 - margin) / cell); z <= Math.floor((z1 + margin) / cell); z++) {
        const list = column.get(z) ?? [];
        list.push(entry);
        column.set(z, list);
      }
    }
  }
  for (const { rings } of v.buildings) insert(bounds(rings[0]), clearance, { rings, water: false });
  for (const { rings } of [...v.water, ...v.areas.filter((a) => a.kind === "water")]) {
    insert(bounds(rings[0]), clearance, { rings, water: true });
  }
  function corridor(path: Point[], radius: number, water: boolean) {
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      insert(bounds([a, b]), radius + clearance, { a, b, radius, water });
    }
  }
  for (const r of v.roads) {
    if (!isTunnel(r) && !footpathKinds.has(r.kind)) corridor(r.path, r.width / 2, false);
  }
  for (const w of v.waterways ?? []) {
    if (surfaceWaterway(w)) corridor(w.path, (w.width ?? (w.kind === "ditch" ? 2 : 4)) / 2, true);
  }
  return (p: Point, aboveWater: boolean) => {
    const nearby = grid.get(Math.floor(p[0] / cell))?.get(Math.floor(p[1] / cell));
    return !nearby?.some((b) => {
      if (b.water && aboveWater) return false;
      return "rings" in b
        ? contains(p, b.rings) || nearEdge(p, b.rings)
        : segmentDistance(p, b.a, b.b) < b.radius + clearance;
    });
  };
}

export function walkingRoutes(v: Vectors, height: Height, profiles: RoadProfiles) {
  const routes: Way[] = [], clear = barriers(v);
  function add(id: string, a: Point, b: Point, lift: number, bridge: boolean, sample: (d: number) => number, area?: Rings) {
    const length = distance(a, b), steps = Math.ceil(length / probeStep);
    let start = -1;
    // Keep contiguous safe portions of each segment. This leaves gaps wherever paths meet carriageways.
    if (length < 3) return;
    for (let i = 0; i <= steps + 1; i++) {
      let valid = false;
      if (i <= steps) {
        const d = (i / steps) * length;
        const p = mix(a, b, i / steps);
        const deck = sample(d) + lift;
        const aboveWater = bridge && deck >= 0.44 && height(p[0], p[1]) + deck >= 0.60;
        valid = clear(p, aboveWater) && (!area || (contains(p, area) && !nearEdge(p, area)));
      }
      if (valid) {
        if (start < 0) start = i;
      } else if (start >= 0) {
        const from = start / steps, to = (i - 1) / steps, span = (to - from) * length;
        if (span >= 3) routes.push({
          id: `${id}:${start}`, a: mix(a, b, from), b: mix(a, b, to), length: span,
          lift, bridge, sample: (d) => sample(d + from * length),
        });
        start = -1;
      }
    }
  }
  for (const r of v.roads as Walkway[]) {
    if (!walkingKinds.has(r.kind) || isTunnel(r) || blocked.has(r.foot ?? r.access ?? "")) continue;
    const path = roadPath(r.path), bridge = isBridge(r), profile = profiles.get(r.id);
    let station = 0;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i], offset = station;
      add(`${r.id}:${i}`, a, b, roadLift, bridge, (d) => profile?.sample(offset + d) ?? 0);
      station += distance(a, b);
    }
  }
  // Interior routes use parallel chords of the mapped polygon rather than points on its perimeter.
  for (const area of v.areas) {
    if (area.kind !== "pedestrian") continue;
    const [x0, z0, x1, z1] = bounds(area.rings[0]), alongX = x1 - x0 >= z1 - z0;
    const across = alongX ? 1 : 0, along = 1 - across;
    const lo = alongX ? z0 : x0, hi = alongX ? z1 : x1;
    // Distribute rows across the short axis, using the centreline for small plazas.
    const rows = Math.max(1, Math.round((hi - lo) / 5));
    for (let row = 0; row < rows; row++) {
      const level = lo + (row + 0.5) * (hi - lo) / rows, crossings: number[] = [];
      for (const ring of area.rings) {
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i], b = ring[(i + 1) % ring.length];
          if ((a[across] > level) === (b[across] > level)) continue;
          const t = (level - a[across]) / (b[across] - a[across]);
          crossings.push(a[along] + t * (b[along] - a[along]));
        }
      }
      crossings.sort((a, b) => a - b);
      for (let i = 1; i < crossings.length; i += 2) {
        const a: Point = alongX ? [crossings[i - 1], level] : [level, crossings[i - 1]];
        const b: Point = alongX ? [crossings[i], level] : [level, crossings[i]];
        add(`${area.id}:${row}:${i}`, a, b, areaLift, false, () => 0, area.rings);
      }
    }
  }
  return routes;
}

const jackets = ["#aa5552", "#35809a", "#356679", "#d69d43", "#49936f", "#d3bcac", "#745483"];
const skins = ["#dba987", "#aa755d", "#e2b391", "#805143"];
const trousers = ["#323d53", "#505251", "#505b6b", "#5b4e4a"];
const shoes = new T.Color("#292c32");
const hair = new T.Color("#504035");
const turn = 0.72;

export function pedestrians(v: Vectors, height: Height, profiles: RoadProfiles) {
  const routes = walkingRoutes(v, height, profiles);
  const people = routes.flatMap((way) => {
    const rng = random(hash(way.id + ":walk"));
    const count = Math.floor(way.length / spacing + rng());
    const yaw = Math.atan2(way.b[0] - way.a[0], way.b[1] - way.a[1]);
    return Array.from({ length: count }, (_, i) => {
      const width = way.length / count, start = i * width + 0.55;
      const length = width - 1.1, speed = 1.12 + rng() * 0.43, travel = length / speed;
      return {
        way, start, length, speed, travel, yaw, priority: rng(), size: 0.86 + rng() * 0.24,
        clock: ((i + rng()) / count) * 2 * (travel + turn),
        jacket: new T.Color(jackets[Math.floor(rng() * jackets.length)]),
        skin: new T.Color(skins[Math.floor(rng() * skins.length)]),
        pants: new T.Color(trousers[Math.floor(rng() * trousers.length)]),
      };
    });
  }).sort((a, b) => a.priority - b.priority);

  const group = new T.Group();
  group.name = "Simulated pedestrians";
  const material = new T.MeshStandardMaterial({ roughness: 0.91 });
  const mesh = (geometry: T.BufferGeometry, multiples: number) => {
    const batch = new T.InstancedMesh(geometry, material, people.length * multiples);
    batch.instanceMatrix.setUsage(T.DynamicDrawUsage);
    batch.frustumCulled = false;
    batch.receiveShadow = true;
    group.add(batch);
    return batch;
  };
  const coat = mesh(new T.CylinderGeometry(0.83, 1, 1, 6), 1);
  const face = mesh(new T.SphereGeometry(0.5, 7, 5), 2);
  const limbs = mesh(new T.BoxGeometry(1, 1, 1), 6);
  for (let i = 0; i < people.length; i++) {
    const { jacket, skin, pants } = people[i];
    coat.setColorAt(i, jacket);
    face.setColorAt(i * 2, skin);
    face.setColorAt(i * 2 + 1, hair);
    for (let j = 0; j < 2; j++) {
      limbs.setColorAt(i * 6 + j, jacket);
      limbs.setColorAt(i * 6 + 2 + j, pants);
      limbs.setColorAt(i * 6 + 4 + j, shoes);
    }
  }

  const root = new T.Object3D(), part = new T.Object3D(), matrix = new T.Matrix4();
  let count = people.length;
  function write(mesh: T.InstancedMesh, i: number, x: number, y: number, z: number,
    sx: number, sy: number, sz: number, pitch = 0) {
    part.position.set(x, y, z);
    part.scale.set(sx, sy, sz);
    part.rotation.x = pitch;
    part.updateMatrix();
    matrix.multiplyMatrices(root.matrix, part.matrix);
    mesh.setMatrixAt(i, matrix);
  }

  function update(dt: number) {
    for (let i = 0; i < count; i++) {
      const p = people[i], { travel, way } = p, half = travel + turn;
      p.clock = (p.clock + dt) % (2 * half);
      const returning = p.clock >= half, local = p.clock % half;
      const phase = Math.min(local, travel);
      const d = p.start + (returning ? travel - phase : phase) * p.speed;
      const fraction = d / way.length;
      const x = way.a[0] + (way.b[0] - way.a[0]) * fraction;
      const z = way.a[1] + (way.b[1] - way.a[1]) * fraction;
      const gait = Math.sin(p.clock * p.speed * 8) * 0.48 * T.MathUtils.smoothstep(Math.min(phase, travel - phase), 0, 0.35);
      root.position.set(x, height(x, z) + way.lift + way.sample(d), z);
      root.scale.setScalar(p.size);
      root.rotation.y = p.yaw + (returning ? Math.PI : 0) + Math.PI * T.MathUtils.smoothstep(local, travel, half);
      root.updateMatrix();
      write(coat, i, 0, 1.11 + Math.abs(gait) * 0.06, 0, 0.225, 0.62, 0.145);
      write(face, i * 2, 0, 1.56 + Math.abs(gait) * 0.06, 0.01, 0.27, 0.29, 0.27);
      write(face, i * 2 + 1, 0, 1.64 + Math.abs(gait) * 0.06, -0.02, 0.28, 0.19, 0.25);
      for (let j = 0; j < 2; j++) {
        const side = j ? 1 : -1, swing = side * gait;
        const footZ = -0.67 * Math.sin(swing);
        const footY = 0.08 + 0.67 * (1 - Math.cos(swing));
        write(limbs, i * 6 + j, side * 0.242, 1.12, -footZ * 0.39, 0.115, 0.54, 0.13, -swing * 0.75);
        write(limbs, i * 6 + 2 + j, side * 0.105, (0.80 + footY) / 2, footZ * 0.5, 0.16, 0.74, 0.16, swing);
        write(limbs, i * 6 + 4 + j, side * 0.105, footY, footZ + 0.042, 0.17, 0.14, 0.27);
      }
    }
    coat.count = count;
    face.count = count * 2;
    limbs.count = count * 6;
    coat.instanceMatrix.needsUpdate = true;
    face.instanceMatrix.needsUpdate = true;
    limbs.instanceMatrix.needsUpdate = true;
  }

  function setHour(hour: number) {
    const activity = T.MathUtils.smoothstep(hour, 5, 10) * (1 - T.MathUtils.smoothstep(hour, 18, 23));
    const next = Math.round(people.length * (0.15 + 0.85 * activity));
    if (next === count) return;
    count = next;
    update(0);
  }
  update(0);
  return { group, update, setHour };
}
