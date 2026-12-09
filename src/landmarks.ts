import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { bounds, hash, random, Triangles, triangulate } from "./geography";
import type { Area, Building, Height, Point } from "./geography";
import clockTowerData from "./clock-tower.json";

// Landmark detail (stylised realism, docs/PROJECT_DECISIONS.md D2/D8). Only objects that OpenStreetMap confirms inside
// the study area get detail: the mosque footprints below and the pier. The footprints, their names and the pier outline
// are mapped; domes, minarets, planks, piles and railings are estimated, seeded from hash(id) (rule 13) and never
// presented as surveyed (rule 8).

// Single place for user-visible landmark text (rule 16: Turkish translations go here with the other UI strings).
export const LANDMARK_TEXT = {
  mosque: "Mosque",
  mosqueDetail: "Dome and minaret(s): estimated detail, not mapped",
  clockKind: "Landmark (OSM point)",
  clockSource: "OpenStreetMap · n11278530111 (mapped position, tagged as memorial)",
  clockHeight: "~13 m · estimated height",
  clockDetail: "Clock tower (identified from owner-supplied reference photographs): detail estimated, not mapped",
};

// "Saat Kulesi": OSM node n11278530111 (historic=memorial; the owner's reference photographs show a clock tower).
// vectors.json carries no point features, so the position is placed from the node's lat/lon with the project
// projection (UTM 35N minus the projected bbox centre 29.154 E / 40.431 N; same maths as pipeline/vectors.py `local`):
// lat 40.4318172, lon 29.1553894 -> x 115.65, z -93.59. Size, shape and colours are estimated (appearance only).
// The values live in clock-tower.json so scripts/browser-check.mjs and scripts/clock_tower_overlap.py share them.
export const CLOCK_TOWER: { id: string; name: string; x: number; z: number; height: number } = clockTowerData;

// OSM ways tagged amenity=place_of_worship + religion=muslim (building=mosque, one plain building=yes). vectors.json
// carries no tags other than `name`, so the ids are listed here instead of changing the data schema.
const MOSQUES = [
  "w317347366",
  "w393247750",
  "w458084789", // Emetullah Hatun Cami
  "w749755666", // Asım Kocabıyık Camii
  "w1378078003",
  "w1378080523", // Balık Pazarı Yeni Cami
];
export const isMosque = (b: Building) => MOSQUES.includes(b.id.split("/")[0]);

/** Dome + minaret(s) for mosque footprints: three InstancedMesh draw calls in total. */
export function mosqueDetails(items: Building[], height: Height) {
  const group = new T.Group();
  group.name = "mosque details (estimated)";
  const parts = {
    cyl: [] as { m: T.Matrix4; c: T.Color }[],
    cone: [] as { m: T.Matrix4; c: T.Color }[],
    dome: [] as { m: T.Matrix4; c: T.Color }[],
  };
  const o = new T.Object3D();
  const put = (
    list: { m: T.Matrix4; c: T.Color }[],
    x: number, y: number, z: number, sx: number, sy: number, sz: number, hex: string,
  ) => {
    o.position.set(x, y, z);
    o.scale.set(sx, sy, sz);
    o.updateMatrix();
    list.push({ m: o.matrix.clone(), c: new T.Color(hex) });
  };
  for (const item of items.filter(isMosque)) {
    const ring = item.rings[0].slice(0, -1);
    if (ring.length < 3) continue;
    const [x0, z0, x1, z1] = bounds(item.rings[0]),
      cx = (x0 + x1) / 2,
      cz = (z0 + z1) / 2,
      base = height(cx, cz),
      roofY = base + item.height;
    let area = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length];
      area += a[0] * b[1] - b[0] * a[1];
    }
    area = Math.abs(area) / 2;
    const rand = random(hash(item.id + ":mosque"));
    // Central dome on a short drum, sized from the footprint (estimated).
    const r = Math.min(6.5, Math.max(2.2, Math.sqrt(area) * 0.2)),
      drum = r * 0.45;
    put(parts.cyl, cx, roofY - 0.6 + (drum + 0.6) / 2, cz, r * 1.02, drum + 0.6, r * 1.02, "#e6dcc6");
    put(parts.dome, cx, roofY + drum, cz, r, r * 0.88, r, rand() < 0.5 ? "#8e9996" : "#a0a9a4");
    put(parts.cone, cx, roofY + drum + r * 0.88 + 0.6, cz, 0.22, 1.5, 0.22, "#c9a85a");
    // Minarets: the footprint corner farthest from the centre, plus a second on larger buildings.
    const corners = ring
      .map((p) => ({ p, d: Math.hypot(p[0] - cx, p[1] - cz) }))
      .sort((a, b) => b.d - a.d);
    const picks: Point[] = [corners[rand() < 0.7 ? 0 : 1].p];
    if (area > 500) {
      const first = picks[0];
      picks.push(
        corners.reduce((best, c) =>
          Math.hypot(c.p[0] - first[0], c.p[1] - first[1]) >
          Math.hypot(best.p[0] - first[0], best.p[1] - first[1])
            ? c
            : best,
        ).p,
      );
    }
    for (const p of picks) {
      // Pull the shaft 1 m inside the corner so it stands on the footprint.
      const d = Math.hypot(p[0] - cx, p[1] - cz) || 1,
        x = p[0] + ((cx - p[0]) / d) * 1,
        z = p[1] + ((cz - p[1]) / d) * 1,
        y0 = Math.min(height(x, z), base) - 0.5,
        H = Math.max(item.height + 7, 20 + rand() * 7) + (base - y0); // estimated total height above its foot
      const wall = "#f3ecdb",
        cap = "#5a4034", // dark-brown conical cap (owner-supplied reference photographs)
        trim = "#c8b896";
      put(parts.cyl, x, y0 + 2.25, z, 1.95, 4.5, 1.95, wall); // square-ish base, drawn round
      put(parts.cyl, x, y0 + H * 0.34, z, 1.15, H * 0.68, 1.15, wall); // shaft
      put(parts.cyl, x, y0 + H * 0.68 - 0.2, z, 1.45, 0.4, 1.45, trim); // corbel band under the balcony
      put(parts.cyl, x, y0 + H * 0.68 + 0.25, z, 2.15, 0.5, 2.15, trim); // balcony (serefe) slab, wider than shaft
      put(parts.cyl, x, y0 + H * 0.68 + 0.95, z, 1.8, 0.9, 1.8, wall); // balcony parapet
      put(parts.cyl, x, y0 + H * 0.68 + 1.5, z, 2.0, 0.2, 2.0, trim); // parapet rim
      put(parts.cyl, x, y0 + H * 0.68 + 1.6 + (H * 0.9 - H * 0.68) / 2, z, 0.88, H * 0.9 - H * 0.68, 0.88, wall); // upper shaft
      put(parts.cyl, x, y0 + H * 0.9 + 1.7, z, 1.05, 0.3, 1.05, trim); // cap collar
      put(parts.cone, x, y0 + H * 0.9 + 3.5, z, 1.2, 3.8, 1.2, cap); // conical cap
      put(parts.cyl, x, y0 + H * 0.9 + 6, z, 0.12, 1.6, 0.12, "#c9a85a"); // finial
    }
  }
  const mat = new T.MeshStandardMaterial({ roughness: 0.78 });
  const geos = {
    cyl: new T.CylinderGeometry(1, 1, 1, 12),
    cone: new T.ConeGeometry(1, 1, 12),
    dome: new T.SphereGeometry(1, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2),
  };
  for (const key of ["cyl", "cone", "dome"] as const) {
    const list = parts[key];
    if (!list.length) continue;
    const m = new T.InstancedMesh(geos[key], mat, list.length);
    list.forEach((it, i) => {
      m.setMatrixAt(i, it.m);
      m.setColorAt(i, it.c);
    });
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }
  return group;
}

/** Clock tower on a round planter: one merged vertex-coloured mesh (1 draw call), pickable via userData.owners. */
export function clockTower(height: Height) {
  const { x: cx, z: cz } = CLOCK_TOWER,
    y0 = height(cx, cz),
    rand = random(hash(CLOCK_TOWER.id + ":clock")),
    parts: T.BufferGeometry[] = [],
    col = new T.Color();
  // Local frame: tower axis at the origin; `yaw` turns the part around the axis; then translated to the ground.
  const add = (g: T.BufferGeometry, hex: string, x: number, y: number, z: number, yaw = 0) => {
    g.translate(x, y, z);
    g.rotateY(yaw);
    g.translate(cx, y0, cz);
    col.set(hex);
    const n = g.attributes.position.count,
      c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.set([col.r, col.g, col.b], i * 3);
    g.setAttribute("color", new T.BufferAttribute(c, 3));
    parts.push(g.index ? g.toNonIndexed() : g);
  };
  const white = "#f3f1ea",
    blue = "#2f5fb0",
    dark = "#3c3f45";
  add(new T.CylinderGeometry(3.6, 3.6, 0.7, 20), "#c8c2b4", 0, 0.35, 0); // round planter
  add(new T.CylinderGeometry(3.3, 3.3, 0.06, 20), "#5d4a36", 0, 0.72, 0); // soil
  const flowers = ["#c8372d", "#e8b82a", "#d9505a", "#e6c23a"];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + rand() * 0.3,
      r = 2.2 + rand() * 0.9;
    add(new T.IcosahedronGeometry(0.3 + rand() * 0.12, 0), flowers[Math.floor(rand() * flowers.length)], Math.cos(a) * r, 0.9, Math.sin(a) * r);
  }
  add(new T.BoxGeometry(3, 0.9, 3), "#e9e6dc", 0, 1.15, 0); // plinth
  add(new T.BoxGeometry(2.2, 3, 2.2), white, 0, 3.1, 0); // base block (y 1.6-4.6)
  add(new T.BoxGeometry(1.8, 3.8, 1.8), white, 0, 6.5, 0); // shaft (4.6-8.4)
  for (let k = 0; k < 4; k++) {
    const yaw = (k * Math.PI) / 2;
    for (const ox of [-0.5, 0.5]) add(new T.BoxGeometry(0.2, 3.2, 0.08), blue, ox, 6.5, 0.92, yaw); // blue stripes
    add(new T.BoxGeometry(0.26, 2.4, 0.08), "#5f8a4e", 0, 6.5, 0.93, yaw); // laurel relief (estimated)
    add(new T.BoxGeometry(0.2, 2.2, 0.08), blue, -0.5, 3.1, 1.12, yaw);
    add(new T.BoxGeometry(0.2, 2.2, 0.08), blue, 0.5, 3.1, 1.12, yaw);
    add(new T.CylinderGeometry(0.9, 0.9, 0.06, 16).rotateX(Math.PI / 2), dark, 0, 9.6, 1.17, yaw); // clock rim
    add(new T.CylinderGeometry(0.78, 0.78, 0.06, 16).rotateX(Math.PI / 2), "#fbfaf4", 0, 9.6, 1.2, yaw); // clock face
    add(new T.BoxGeometry(0.07, 0.55, 0.04), dark, 0, 9.8, 1.25, yaw); // hands
    add(new T.BoxGeometry(0.42, 0.07, 0.04), dark, 0.15, 9.6, 1.25, yaw);
  }
  add(new T.BoxGeometry(2.3, 2.4, 2.3), white, 0, 9.6, 0); // clock head (8.4-10.8)
  add(new T.ConeGeometry(1.75, 0.8, 4).rotateY(Math.PI / 4), "#6d7378", 0, 11.2, 0); // cap
  add(new T.CylinderGeometry(0.06, 0.06, 1.1, 6), dark, 0, 12.1, 0); // anchor finial: shank, stock, ring
  add(new T.BoxGeometry(0.6, 0.07, 0.07), dark, 0, 12.4, 0);
  add(new T.TorusGeometry(0.13, 0.03, 5, 10), dark, 0, 12.8, 0);
  const geo = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  const mesh = new T.Mesh(geo, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 }));
  mesh.name = "clock tower (mapped point, estimated detail)";
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  // Picking: a pseudo building record so the inspection card can state provenance (rule 8).
  const record: Building = {
    id: CLOCK_TOWER.id,
    rings: [],
    height: CLOCK_TOWER.height,
    heightSource: "estimated",
    source: "OpenStreetMap",
    name: CLOCK_TOWER.name,
  };
  mesh.userData.owners = new Array<Building>(geo.attributes.position.count / 3).fill(record);
  return mesh;
}

function plankTexture() {
  // 2.56 m square tile of 16 cm deck boards, boards run along u (across the pier). Procedural, seeded.
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!,
    rand = random(hash("pier:planks")),
    tones = ["#b9a07a", "#ad9570", "#c2aa84", "#a78d68", "#b49b76"];
  for (let row = 0; row < 16; row++) {
    g.fillStyle = tones[Math.floor(rand() * tones.length)];
    g.fillRect(0, row * 16, 256, 16);
    g.fillStyle = "rgba(70,52,32,.16)";
    for (let k = 0; k < 4; k++) g.fillRect(0, row * 16 + 3 + rand() * 10, 256, 1);
    g.fillStyle = "rgba(48,34,20,.55)"; // butt joint
    g.fillRect(Math.floor(rand() * 250), row * 16, 2, 16);
    g.fillStyle = "rgba(48,34,20,.65)"; // gap between boards
    g.fillRect(0, row * 16, 256, 2);
  }
  const tex = new T.CanvasTexture(c);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Mapped pier outline with estimated detail: plank deck + fascia, piles and railings (3 draw calls). */
export function pierDetail(a: Area, height: Height) {
  const group = new T.Group();
  group.name = "pier (mapped outline, estimated detail)";
  const { points, faces, rings } = triangulate(a.rings);
  if (!faces.length) return group;
  const ring = rings[0],
    deckY = ([x, z]: Point) => Math.max(1.2, height(x, z) + 0.35);
  // Planks run across the pier: u across the longest edge, v along it.
  let ex = 1,
    ez = 0,
    best = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i],
      q = ring[(i + 1) % ring.length],
      len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len > best) {
      best = len;
      ex = (q[0] - p[0]) / len;
      ez = (q[1] - p[1]) / len;
    }
  }
  const [ox, oz] = ring[0],
    S = 2.56,
    along = ([x, z]: Point) => ((x - ox) * ex + (z - oz) * ez) / S,
    across = ([x, z]: Point) => (-(x - ox) * ez + (z - oz) * ex) / S;
  const deck = new Triangles(),
    white = new T.Color("#ffffff"),
    fascia = new T.Color("#8f7a5c"),
    v3 = (p: Point, y = deckY(p)): [number, number, number] => [p[0], y, p[1]];
  const uv = (p: Point): Point => [across(p), along(p)];
  for (const [i, j, k] of faces)
    deck.add(v3(points[i]), v3(points[k]), v3(points[j]), white, [
      uv(points[i]),
      uv(points[k]),
      uv(points[j]),
    ]);
  const thick = 0.4;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i],
      q = ring[(i + 1) % ring.length],
      yp = deckY(p),
      yq = deckY(q),
      s = (pt: Point, y: number): Point => [along(pt), y / S];
    deck.add(v3(p, yp), v3(p, yp - thick), v3(q, yq - thick), fascia, [s(p, yp), s(p, yp - thick), s(q, yq - thick)]);
    deck.add(v3(p, yp), v3(q, yq - thick), v3(q, yq), fascia, [s(p, yp), s(q, yq - thick), s(q, yq)]);
  }
  const deckMesh = deck.mesh(
    new T.MeshStandardMaterial({
      map: plankTexture(),
      vertexColors: true,
      side: T.DoubleSide,
      roughness: 0.9,
    }),
  );
  deckMesh.castShadow = true;
  group.add(deckMesh);
  // Piles and railings along every outline edge that is over water (land edge: no rail, no piles).
  const rand = random(hash(a.id + ":pier")),
    piles: T.Matrix4[] = [],
    boxes: { m: T.Matrix4; c: T.Color }[] = [],
    o = new T.Object3D(),
    headWood = new T.Color("#8f7a5c"),
    wood = new T.Color("#6d5a41"),
    rail = new T.Color("#c9b894");
  const overWater = (p: Point) => height(p[0], p[1]) < 0.8;
  const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw: number, c: T.Color) => {
    o.position.set(x, y, z);
    o.scale.set(sx, sy, sz);
    o.rotation.set(0, yaw, 0);
    o.updateMatrix();
    boxes.push({ m: o.matrix.clone(), c });
  };
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i],
      q = ring[(i + 1) % ring.length],
      len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 0.5) continue;
    const n = Math.max(1, Math.round(len / 2.5)),
      yaw = -Math.atan2(q[1] - p[1], q[0] - p[0]);
    for (let k = 0; k <= n; k++) {
      const t = k / n,
        pt: Point = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      if (!overWater(pt)) continue;
      const y = deckY(pt),
        top = y - 0.15 + rand() * 0.12;
      o.position.set(pt[0], (top - 2.4) / 2, pt[1]);
      o.scale.set(0.4, top + 2.4, 0.4);
      o.rotation.set(0, 0, 0);
      o.updateMatrix();
      piles.push(o.matrix.clone());
      box(pt[0], y + 0.55, pt[1], 0.16, 1.1, 0.16, 0, rail); // railing post
      if (k < n) {
        const t2 = (k + 1) / n,
          mx = p[0] + (q[0] - p[0]) * ((t + t2) / 2),
          mz = p[1] + (q[1] - p[1]) * ((t + t2) / 2);
        if (overWater([mx, mz]))
          {
          box(mx, y + 1.08, mz, len / n, 0.12, 0.14, yaw, rail); // handrail
          box(mx, y + 0.6, mz, len / n, 0.06, 0.06, yaw, rail); // mid rail
        }
      }
    }
  }
  // Estimated end head (T-end): the outline vertex farthest from the land side, with a wider platform on piles.
  const wet = ring.filter(overWater);
  if (wet.length) {
    const lx = ring.filter((p) => !overWater(p)),
      src = lx.length ? lx : ring,
      lcx = src.reduce((s, p) => s + p[0], 0) / src.length,
      lcz = src.reduce((s, p) => s + p[1], 0) / src.length,
      tip = wet.reduce((b, p) => (Math.hypot(p[0] - lcx, p[1] - lcz) > Math.hypot(b[0] - lcx, b[1] - lcz) ? p : b)),
      d = Math.hypot(tip[0] - lcx, tip[1] - lcz) || 1,
      dx = (tip[0] - lcx) / d,
      dz = (tip[1] - lcz) / d,
      yaw = -Math.atan2(dz, dx),
      hx = tip[0] - dx * 1.5,
      hz = tip[1] - dz * 1.5,
      hy = deckY(tip),
      nx = -dz,
      nz = dx;
    box(hx, hy - 0.2, hz, 6, 0.4, 9, yaw, headWood); // head platform, 6 m along x 9 m across
    box(hx, hy - 0.02, hz, 5.7, 0.04, 8.7, yaw, new T.Color("#b49b76")); // plank top
    for (const [u, w] of [[-2.6, -4], [-2.6, 4], [2.6, -4], [2.6, 4], [0, -4], [0, 4]]) {
      const px = hx + dx * u + nx * w,
        pz = hz + dz * u + nz * w;
      o.position.set(px, (hy - 0.4 - 2.4) / 2, pz);
      o.scale.set(0.5, hy - 0.4 + 2.4, 0.5);
      o.rotation.set(0, 0, 0);
      o.updateMatrix();
      piles.push(o.matrix.clone());
    }
    for (const w of [-4.4, 4.4])
      box(hx + dx * 2.7 + nx * w, hy + 0.55, hz + dz * 2.7 + nz * w, 0.16, 1.1, 0.16, 0, rail);
    box(hx + dx * 2.85, hy + 1.08, hz + dz * 2.85, 0.14, 0.12, 8.8, yaw, rail); // end handrail
  }
  const pileMesh = new T.InstancedMesh(new T.CylinderGeometry(0.5, 0.5, 1, 7), new T.MeshStandardMaterial({ color: wood, roughness: 0.95 }), Math.max(1, piles.length));
  piles.forEach((m, i) => pileMesh.setMatrixAt(i, m));
  pileMesh.count = piles.length;
  const boxMesh = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshStandardMaterial({ roughness: 0.85 }), Math.max(1, boxes.length));
  boxes.forEach((b, i) => {
    boxMesh.setMatrixAt(i, b.m);
    boxMesh.setColorAt(i, b.c);
  });
  boxMesh.count = boxes.length;
  for (const m of [pileMesh, boxMesh]) {
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }
  return group;
}
