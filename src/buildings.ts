import * as T from "three";
import { bounds, hash, random, Triangles, triangulate } from "./geography";
import type { Building, Height, Point } from "./geography";

function facadeTexture(night = false) {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = night ? "#000" : "#fbf4e6";
  ctx.fillRect(0, 0, 128, 128);
  if (!night) {
    ctx.fillStyle = "#d8d1be";
    ctx.fillRect(0, 0, 128, 5);
    ctx.fillRect(0, 118, 128, 3);
    ctx.fillStyle = "#e5dccb";
    ctx.fillRect(12, 16, 90, 85);
    ctx.fillStyle = "#656e69";
    ctx.fillRect(21, 22, 73, 67);
    ctx.fillStyle = "#708c8e";
    ctx.fillRect(24, 25, 67, 59);
    ctx.fillStyle = "#82999a";
    ctx.fillRect(26, 26, 27, 55);
    ctx.fillStyle = "#b3b8ac";
    ctx.fillRect(21, 22, 73, 5);
    ctx.fillStyle = "#efebdc";
    ctx.fillRect(55, 25, 4, 61);
    ctx.fillStyle = "#b1a994";
    ctx.fillRect(15, 89, 86, 7);
    ctx.fillStyle = "#fff9eb";
    ctx.fillRect(15, 87, 86, 4);
  } else {
    ctx.fillStyle = "#ffc26e";
    ctx.fillRect(24, 25, 29, 59);
    ctx.fillRect(60, 25, 30, 59);
  }
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

export function architecture(items: Building[], height: Height) {
  const group = new T.Group(),
    roofDetails = new T.Group();
  const walls = new T.MeshStandardMaterial({
    map: facadeTexture(),
    emissiveMap: facadeTexture(true),
    emissive: 0xffd798,
    emissiveIntensity: 0,
    vertexColors: true,
    side: T.DoubleSide,
    roughness: 0.93,
  });
  // Night windows: a seeded per-building occupancy (`lit` attribute) decides, per window cell, whether it glows
  // and whether the light is warm or cool. No extra draw calls or textures; the day look is untouched.
  walls.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "void main() {",
        "attribute float lit;\nvarying float vLit;\nvoid main() {\n\tvLit = lit;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", "varying float vLit;\nvoid main() {")
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
	{
		vec2 cell = vec2(floor(vEmissiveMapUv.x) * 2. + step(.44, fract(vEmissiveMapUv.x)), floor(vEmissiveMapUv.y));
		float h = fract(sin(dot(cell + vLit * 97., vec2(127.1, 311.7))) * 43758.5453);
		float h2 = fract(h * 7.31);
		float on = step(h, vLit) * (.62 + .38 * h2);
		totalEmissiveRadiance *= on * mix(vec3(1.), vec3(.78, .9, 1.12), step(.86, h2));
	}`,
      );
  };
  const mat = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    side: T.DoubleSide,
  });
  const chunks = new Map<
    string,
    {
      walls: Triangles;
      roofs: Triangles;
      wallOwner: Building[];
      roofOwner: Building[];
    }
  >();
  const furnishings: { matrix: T.Matrix4; color: T.Color }[] = [];
  const roofColors = [
    "#b5532f",
    "#a64a2b",
    "#c0603a",
    "#b85a38",
    "#9a4a30",
    "#c27148",
    "#8e4a32",
  ];
  const wallColors = [
    "#f1e4ca",
    "#fff2da",
    "#e1cdb6",
    "#eacbad",
    "#e9d8b6",
    "#f7e8d8",
    "#ead5ba",
    "#eadfcd",
  ];
  const temp = new T.Object3D();
  for (const item of items) {
    const { points, faces, rings } = triangulate(item.rings);
    if (!faces.length) continue;
    const [x0, z0, x1, z1] = bounds(rings[0]),
      cx = (x0 + x1) / 2,
      cz = (z0 + z1) / 2;
    const key = Math.floor(cx / 160) + "," + Math.floor(cz / 160);
    if (!chunks.has(key))
      chunks.set(key, {
        walls: new Triangles(),
        roofs: new Triangles(),
        wallOwner: [],
        roofOwner: [],
      });
    const chunk = chunks.get(key)!,
      rand = random(hash(item.id));
    // Own stream so the roof/prop sequence above stays unchanged: most buildings keep ~half their windows lit.
    const lit = 0.22 + 0.74 * random(hash(item.id + ":lit"))();
    const h = item.height,
      base = height(cx, cz);
    const floors = Math.max(1, Math.round(h / 3.1));
    const tint = new T.Color(
      wallColors[Math.floor(rand() * wallColors.length)],
    );
    const slate = rand() < 0.12;
    const roof = new T.Color(
      slate ? "#89877b" : roofColors[Math.floor(rand() * roofColors.length)],
    );
    let ex = 1,
      ez = 0,
      best = 0;
    for (let i = 0; i < rings[0].length; i++) {
      const a = rings[0][i],
        b = rings[0][(i + 1) % rings[0].length],
        dx = b[0] - a[0],
        dz = b[1] - a[1],
        len = Math.hypot(dx, dz);
      if (len > best) {
        best = len;
        ex = dx / len;
        ez = dz / len;
      }
    }
    const transverse = ([x, z]: Point) => -(x - cx) * ez + (z - cz) * ex;
    const distances = rings[0].map(transverse),
      low = Math.min(...distances),
      high = Math.max(...distances),
      mid = (low + high) / 2,
      half = (high - low) / 2;
    const flat =
      item.roofShape === "flat" ||
      (!item.roofShape && (rand() < 0.2 || half > 23));
    const rise = flat ? 0 : Math.min(half * 0.31, 3.6, h * 0.32);
    const eave = base + h - rise;
    const top = (p: Point) =>
      eave +
      (half > 0.01
        ? rise * Math.max(0, 1 - Math.abs(transverse(p) - mid) / half)
        : 0);
    const roofVertex = (p: Point): [number, number, number] => [
      p[0],
      top(p),
      p[1],
    ];
    for (const ring of rings)
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i],
          b = ring[(i + 1) % ring.length],
          len = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (len < 0.01) continue;
        const ya = Math.min(base - 0.5, height(...a) - 0.45),
          yb = Math.min(base - 0.5, height(...b) - 0.45);
        const va: [number, number, number] = [a[0], ya, a[1]],
          vb: [number, number, number] = [b[0], yb, b[1]];
        const ea: [number, number, number] = [a[0], eave, a[1]],
          eb: [number, number, number] = [b[0], eave, b[1]];
        const cols = Math.max(1, Math.round(len / 3.5)),
          u0: Point = [0, (ya - base) / 3.1],
          u1: Point = [cols, (yb - base) / 3.1];
        chunk.walls.add(va, ea, eb, tint, [u0, [0, floors], [cols, floors]], lit);
        chunk.walls.add(va, eb, vb, tint, [u0, [cols, floors], u1], lit);
        chunk.wallOwner.push(item, item);
        if (!flat) {
          const pa = transverse(a) - mid,
            pb = transverse(b) - mid;
          const wall: Point[] = [a, b];
          if (pa * pb < 0) {
            const t = pa / (pa - pb);
            wall.splice(1, 0, [
              a[0] + (b[0] - a[0]) * t,
              a[1] + (b[1] - a[1]) * t,
            ]);
          }
          for (let j = 1; j < wall.length; j++) {
            const p = wall[j - 1],
              q = wall[j],
              a0: [number, number, number] = [p[0], eave, p[1]],
              b0: [number, number, number] = [q[0], eave, q[1]];
            chunk.roofs.add(a0, roofVertex(p), roofVertex(q), tint);
            chunk.roofs.add(a0, roofVertex(q), b0, tint);
            chunk.roofOwner.push(item, item);
          }
        }
      }
    // Split every footprint triangle on the ridge. This preserves concave outlines and courtyards.
    for (const face of faces) {
      const tri = face.map((i) => points[i]);
      const addRoof = (p: Point[]) => {
        for (let i = 1; i < p.length - 1; i++) {
          chunk.roofs.add(
            roofVertex(p[0]),
            roofVertex(p[i + 1]),
            roofVertex(p[i]),
            roof,
          );
          chunk.roofOwner.push(item);
        }
      };
      if (flat) {
        addRoof(tri);
        continue;
      }
      for (const sign of [-1, 1]) {
        const clipped: Point[] = [];
        for (let i = 0; i < 3; i++) {
          const a = tri[i],
            b = tri[(i + 1) % 3],
            da = (transverse(a) - mid) * sign,
            db = (transverse(b) - mid) * sign;
          if (da >= 0) clipped.push(a);
          if (da * db < 0) {
            const t = da / (da - db);
            clipped.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
          }
        }
        addRoof(clipped);
      }
    }
    if (rand() < 0.55 && best > 7) {
      const tri = faces[Math.floor(rand() * faces.length)].map(
        (i) => points[i],
      );
      const p: Point = [
        (tri[0][0] + tri[1][0] + tri[2][0]) / 3,
        (tri[0][1] + tri[1][1] + tri[2][1]) / 3,
      ];
      temp.position.set(p[0], top(p) + 0.65, p[1]);
      temp.scale.set(flat ? 2.3 : 0.85, 1.4, flat ? 1.35 : 0.95);
      temp.rotation.y = -Math.atan2(ez, ex);
      temp.updateMatrix();
      furnishings.push({
        matrix: temp.matrix.clone(),
        color: new T.Color(flat ? "#a4aaa1" : "#c4ae8f"),
      });
    }
  }
  for (const c of chunks.values())
    for (const [geometry, material, owner] of [
      [c.walls, walls, c.wallOwner],
      [c.roofs, mat, c.roofOwner],
    ] as const) {
      const mesh = geometry.mesh(material);
      mesh.castShadow = true;
      mesh.userData.owners = owner;
      group.add(mesh);
    }
  if (furnishings.length) {
    const m = new T.InstancedMesh(
      new T.BoxGeometry(),
      new T.MeshStandardMaterial({ roughness: 0.87 }),
      furnishings.length,
    );
    furnishings.forEach((f, i) => {
      m.setMatrixAt(i, f.matrix);
      m.setColorAt(i, f.color);
    });
    m.castShadow = true;
    roofDetails.add(m);
  }
  group.add(roofDetails);
  return { group, roofDetails, walls };
}
