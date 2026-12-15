import * as T from "three";
import { isBridge, isTunnel, roadPath, surfaceWaterway } from "./bridges";
import type { RoadProfiles } from "./bridges";
import { bounds, contains, hash, random } from "./geography";
import type { Height, Point, Rings, Vectors } from "./geography";
import { footpathKinds } from "./traffic";

const walkingKinds = new Set(["footway", "pedestrian", "steps", "path"]);
const spacing = 34;
const clearance = 0.62; // walking silhouette and the maximum distance between clearance probes
const probeStep = 0.25;
const roadLift = 0.27;
const areaLift = 0.18;
const blocked = new Set(["private", "no"]);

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
  for (const r of v.roads) {
    if (!walkingKinds.has(r.kind) || isTunnel(r) || blocked.has(r.foot ?? r.generalAccess ?? "")) continue;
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
    if (area.kind !== "pedestrian" || blocked.has(area.foot ?? area.generalAccess ?? "")) continue;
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

const jackets = ["#af5c54", "#39768b", "#4c5a74", "#ce9a53", "#508271", "#ded0bc", "#826478"];
const skins = ["#dba987", "#aa755d", "#e2b391", "#805143"];
const trousers = ["#323d53", "#505251", "#505b6b", "#5b4e4a"];
const shoes = new T.Color("#302d30");
const hair = ["#362b2b", "#594031", "#6a5141", "#706360", "#334e58", "#d5c1a3"].map((hex) => new T.Color(hex));
const bags = ["#745446", "#444c52", "#e0c6a4"].map((hex) => new T.Color(hex));
const turn = 0.72;

function groundAt(way: Way, height: Height, x: number, z: number, d: number) {
  return height(x, z) + way.lift + way.sample(d);
}

export function pedestrians(v: Vectors, height: Height, profiles: RoadProfiles) {
  const routes = walkingRoutes(v, height, profiles);
  const people = routes.flatMap((way) => {
    const rng = random(hash(way.id + ":walk"));
    const count = Math.floor(way.length / spacing + rng());
    const dirX = (way.b[0] - way.a[0]) / way.length, dirZ = (way.b[1] - way.a[1]) / way.length;
    const yaw = Math.atan2(dirX, dirZ);
    return Array.from({ length: count }, (_, i) => {
      const style = random(hash(way.id + ":style:" + i));
      const width = way.length / count, start = i * width + 0.55;
      const length = width - 1.1, speed = 1.12 + rng() * 0.43, travel = length / speed;
      const headwear = style() < 0.18;
      return {
        way, start, length, speed, travel, yaw, dirX, dirZ, priority: rng(), size: 0.86 + rng() * 0.24,
        clock: ((i + rng()) / count) * 2 * (travel + turn),
        jacket: new T.Color(jackets[Math.floor(rng() * jackets.length)]),
        skin: new T.Color(skins[Math.floor(rng() * skins.length)]),
        pants: new T.Color(trousers[Math.floor(rng() * trousers.length)]),
        headwear, top: hair[headwear ? 4 + Math.floor(style() * 2) : Math.floor(style() * 4)],
        shoulders: 0.90 + style() * 0.22,
        stridePhase: style(),
        backpack: style() < 0.23 ? bags[Math.floor(style() * bags.length)] : null,
      };
    });
  }).sort((a, b) => a.priority - b.priority);

  const group = new T.Group();
  group.name = "Simulated pedestrians";
  const material = new T.MeshStandardMaterial({ roughness: 0.91 });
  const mesh = (geometry: T.BufferGeometry, surface: T.Material, capacity: number) => {
    const batch = new T.InstancedMesh(geometry, surface, capacity);
    batch.instanceMatrix.setUsage(T.DynamicDrawUsage);
    batch.frustumCulled = false;
    group.add(batch);
    return batch;
  };
  const coat = mesh(new T.CylinderGeometry(1, 0.81, 1, 8), material, people.length);
  const face = mesh(new T.SphereGeometry(0.5, 7, 5), material, people.length * 2);
  const limbs = mesh(new T.BoxGeometry(1, 1, 1), material,
    people.reduce((capacity, p) => capacity + 6 + Number(!!p.backpack), 0));
  for (const batch of [coat, face, limbs]) batch.receiveShadow = true;

  // A single soft footprint batch tracks the local surface without refreshing the sun shadow map.
  const shadowMaterial = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { strength: { value: 0.29 } },
    vertexShader: `
      varying vec2 vStamp;
      void main() {
        vStamp = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float strength;
      varying vec2 vStamp;
      void main() {
        float fade = 1.0 - smoothstep(0.07, 1.0, dot(vStamp, vStamp));
        gl_FragColor = vec4(0.0, 0.0, 0.0, strength * fade);
      }
    `,
  });
  const shadow = mesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), shadowMaterial, people.length);
  let box = 0;
  for (let i = 0; i < people.length; i++) {
    const { jacket, skin, pants, top, backpack } = people[i];
    coat.setColorAt(i, jacket);
    face.setColorAt(i * 2, skin);
    face.setColorAt(i * 2 + 1, top);
    for (let j = 0; j < 2; j++) {
      limbs.setColorAt(box + j, jacket);
      limbs.setColorAt(box + 2 + j, pants);
      limbs.setColorAt(box + 4 + j, shoes);
    }
    box += 6;
    if (backpack) limbs.setColorAt(box++, backpack);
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
    let box = 0;
    for (let i = 0; i < count; i++) {
      const p = people[i], { travel, way, size, dirX, dirZ, speed } = p, half = travel + turn;
      p.clock = (p.clock + dt) % (2 * half);
      const returning = p.clock >= half, local = p.clock % half;
      const phase = Math.min(local, travel);
      const d = p.start + (returning ? travel - phase : phase) * speed;
      const x = way.a[0] + dirX * d, z = way.a[1] + dirZ * d;
      const ground = groundAt(way, height, x, z, d);
      const yaw = p.yaw + (returning ? Math.PI : 0) + Math.PI * T.MathUtils.smoothstep(local, travel, half);
      const sin = Math.sin(yaw), cos = Math.cos(yaw);
      const walking = T.MathUtils.smoothstep(Math.min(phase, travel - phase), 0, 0.35);
      const cycle = phase * speed / (size * 1.38) + p.stridePhase + (returning ? 0.5 : 0);
      const swing = Math.sin(cycle * 2 * Math.PI) * walking;
      const bob = Math.abs(swing) * 0.025;
      root.position.set(x, ground, z);
      root.scale.setScalar(size);
      root.rotation.y = yaw;
      root.updateMatrix();

      const hip = 0.82 + bob;
      write(coat, i, 0, 1.12 + bob, 0.018, 0.214 * p.shoulders, 0.64, 0.148, 0.035);
      write(face, i * 2, 0, 1.54 + bob, 0, 0.26, 0.30, 0.25);
      write(face, i * 2 + 1, 0, 1.63 + bob, p.headwear ? 0.025 : -0.034,
        p.headwear ? 0.285 : 0.27, p.headwear ? 0.13 : 0.19, p.headwear ? 0.33 : 0.23);
      for (let j = 0; j < 2; j++) {
        const side = j ? 1 : -1;
        const step = cycle + j * 0.5;
        const progress = step - Math.floor(step);
        const airborne = T.MathUtils.clamp((progress - 0.56) / 0.44, 0, 1);
        // During stance the shoe moves back at walking speed, keeping its world position fixed.
        const footZ = 1.38 * (0.28 - progress + T.MathUtils.smoothstep(airborne, 0, 1)) * walking;
        const footX = side * 0.109, toeZ = footZ + 0.035;
        const offsetX = (cos * footX + sin * toeZ) * size;
        const offsetZ = (-sin * footX + cos * toeZ) * size;
        const footGround = groundAt(way, height, x + offsetX, z + offsetZ, d + offsetX * dirX + offsetZ * dirZ);
        const footY = (footGround - ground) / size + 0.069 + Math.sin(Math.PI * airborne) * 0.115 * walking;
        const ankle = footY + 0.042, legY = hip - ankle;
        const armPitch = -side * swing * 0.37;
        write(limbs, box + j, side * 0.24 * p.shoulders, 1.13 + bob, -Math.sin(armPitch) * 0.21,
          0.12, 0.51, 0.128, armPitch);
        write(limbs, box + 2 + j, footX, (hip + ankle) / 2, footZ * 0.5,
          0.155, Math.hypot(legY, footZ) + 0.035, 0.145, Math.atan2(-footZ, legY));
        write(limbs, box + 4 + j, footX, footY, toeZ, 0.165, 0.13, 0.255);
      }
      box += 6;
      if (p.backpack) write(limbs, box++, 0, 1.13 + bob, -0.17, 0.29, 0.43, 0.16, 0.035);

      // Approximate the local deck/terrain plane under the footprint, including bridge approach grades.
      const along = groundAt(way, height, x + dirX * 0.5, z + dirZ * 0.5, d + 0.5);
      const across = groundAt(way, height, x + dirZ * 0.5, z - dirX * 0.5, d);
      const shadowWidth = 0.78 * size, shadowLength = 1.10 * size;
      matrix.set(
        dirZ * shadowWidth, 0, dirX * shadowLength, x,
        (across - ground) * 2 * shadowWidth, 1, (along - ground) * 2 * shadowLength, ground + 0.022,
        -dirX * shadowWidth, 0, dirZ * shadowLength, z,
        0, 0, 0, 1,
      );
      shadow.setMatrixAt(i, matrix);
    }
    coat.count = count;
    face.count = count * 2;
    limbs.count = box;
    shadow.count = count;
    for (const batch of batches) batch.instanceMatrix.needsUpdate = true;
  }

  const batches = [coat, face, limbs, shadow];
  function setHour(hour: number) {
    const activity = T.MathUtils.smoothstep(hour, 5, 10) * (1 - T.MathUtils.smoothstep(hour, 18, 23));
    shadowMaterial.uniforms.strength.value = 0.13 + activity * 0.16;
    const next = Math.round(people.length * (0.15 + 0.85 * activity));
    if (next === count) return;
    count = next;
    update(0);
  }
  update(0);
  return { group, update, setHour };
}
