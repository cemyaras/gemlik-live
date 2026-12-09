import * as T from "three";
import { bounds, hash, random, Triangles, triangulate } from "./geography";
import type { Area, Building, Height, Point } from "./geography";

// Landmark detail (stylised realism, docs/PROJECT_DECISIONS.md D2/D8). Only objects that OpenStreetMap confirms inside
// the study area get detail: the mosque footprints below and the pier. The footprints, their names and the pier outline
// are mapped; domes, minarets, planks, piles and railings are estimated, seeded from hash(id) (rule 13) and never
// presented as surveyed (rule 8).

// Single place for user-visible landmark text (rule 16: Turkish translations go here with the other UI strings).
export const LANDMARK_TEXT = {
  mosque: "Mosque",
  mosqueDetail: "Dome and minaret(s): estimated detail, not mapped",
};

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
      const wall = "#ece3cf",
        cap = "#8e9996";
      put(parts.cyl, x, y0 + 2, z, 1.55, 4, 1.55, wall); // square-ish base, drawn round
      put(parts.cyl, x, y0 + H * 0.34, z, 0.9, H * 0.68, 0.9, wall); // shaft
      put(parts.cyl, x, y0 + H * 0.68 + 0.15, z, 1.5, 0.3, 1.5, "#d6cbb2"); // balcony slab
      put(parts.cyl, x, y0 + H * 0.68 + 0.6, z, 1.25, 0.6, 1.25, wall); // balcony parapet
      put(parts.cyl, x, y0 + H * 0.68 + 0.9 + (H * 0.9 - H * 0.68) / 2, z, 0.68, H * 0.9 - H * 0.68, 0.68, wall); // upper shaft
      put(parts.cone, x, y0 + H * 0.9 + 1.6, z, 0.92, 3.2, 0.92, cap); // pointed cap
      put(parts.cyl, x, y0 + H * 0.9 + 3.6, z, 0.07, 1.2, 0.07, "#c9a85a"); // finial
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
    const n = Math.max(1, Math.round(len / 3)),
      yaw = -Math.atan2(q[1] - p[1], q[0] - p[0]);
    for (let k = 0; k <= n; k++) {
      const t = k / n,
        pt: Point = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      if (!overWater(pt)) continue;
      const y = deckY(pt),
        top = y - 0.15 + rand() * 0.12;
      o.position.set(pt[0], (top - 2.2) / 2 + 0.0, pt[1]);
      o.scale.set(0.24, top + 2.2, 0.24);
      o.rotation.set(0, 0, 0);
      o.updateMatrix();
      piles.push(o.matrix.clone());
      box(pt[0], y + 0.5, pt[1], 0.1, 1, 0.1, 0, rail); // railing post
      if (k < n) {
        const t2 = (k + 1) / n,
          mx = p[0] + (q[0] - p[0]) * ((t + t2) / 2),
          mz = p[1] + (q[1] - p[1]) * ((t + t2) / 2);
        if (overWater([mx, mz]))
          box(mx, y + 0.98, mz, len / n, 0.07, 0.08, yaw, rail); // handrail
      }
    }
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
