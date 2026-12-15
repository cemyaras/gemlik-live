import * as T from "three";
import {
  contains,
  clipPolygon,
  drapeTerrainTriangle,
  getHeight,
  Triangles,
  surface,
  triangulate,
  random,
  hash,
  bounds,
  DETAIL_GLSL,
} from "./geography";
import type { Point, Rings, Height, Terrain, Vectors } from "./geography";
import { pierDetail } from "./landmarks";

const vertexMat = () =>
  new T.MeshStandardMaterial({
    vertexColors: true,
    side: T.DoubleSide,
    roughness: 0.96,
  });

const vec3 = (hex: string) => {
  const c = new T.Color(hex);
  return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
};
// Procedural ground tone in the fragment shader (no texture). Mode "soil": the terrain mesh blends a beach sand ripple,
// an inland dry-grass/earth tone and steep-slope rock by elevation, slope and noise. Mode "areas": parks, grass,
// sand and paving get low-frequency patchy tone plus fine grain. Estimated look only; the mapped data is unchanged.
function groundDetail(mat: T.MeshStandardMaterial, mode: "soil" | "areas") {
  mat.customProgramCacheKey = () => "ground-" + mode;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      "void main() {",
      "varying vec3 vWP;\nvarying vec3 vWN;\nvoid main() {\n\tvWP = position;\n\tvWN = normal;",
    );
    const soil = `
		float gSlope = 1. - abs(normalize(vWN).y);
		float gLow = dtFbm(vWP.xz * .045);
		float gGrass = smoothstep(2.5, 10., vWP.y + (gLow - .5) * 8.) * (1. - smoothstep(.12, .3, gSlope));
		float gRock = smoothstep(.1, .3, gSlope + (gLow - .5) * .12);
		float gBeach = 1. - smoothstep(.8, 3., vWP.y + (gLow - .5) * 2.);
		vec3 gCol = diffuseColor.rgb;
		gCol = mix(gCol, ${vec3("#b9b283")}, gGrass * .6);
		gCol = mix(gCol, ${vec3("#9d9380")}, gRock * .7);
		gCol *= 1. + (gLow - .5) * .22 + (dtNoise(vWP.xz * 1.8) - .5) * .12 * gFade + gBeach * (dtNoise(vec2(vWP.x * .6 + vWP.z * .25, vWP.z * 1.4)) - .5) * .1;
		diffuseColor.rgb = gCol;`;
    const areas = `
		float gM = dtNoise(vWP.xz * .03);
		vec3 gCol = diffuseColor.rgb * (.88 + .24 * dtFbm(vWP.xz * .09 + 5.) + (dtNoise(vWP.xz * 2.6) - .5) * .1 * gFade);
		gCol *= vec3(1. + .06 * (gM - .5), 1., 1. - .08 * (gM - .5));
		diffuseColor.rgb = gCol;`;
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", `varying vec3 vWP;\nvarying vec3 vWN;\n${DETAIL_GLSL}\nvoid main() {`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>\n\t{\n\t\tfloat gFade = 1. - smoothstep(.1, .35, length(fwidth(vWP.xz)));${mode === "soil" ? soil : areas}\n\t}`,
      );
  };
  return mat;
}

export function inlandWaterSurface(rings: Rings, t: Terrain, height: Height, dst: Triangles) {
  const { points, faces } = triangulate(rings);
  const color = new T.Color("#78a8a4");
  for (const face of faces)
    drapeTerrainTriangle(face.map((index) => points[index]), t, height, dst, color, 0.18);
}
export function landscape(v: Vectors, t: Terrain) {
  const ground = new T.Group(),
    parks = new T.Group(),
    water = new T.Group();
  const height = getHeight(t),
    [x0, z0, x1, z1] = v.bounds;
  const outline: Point[] = v.outline ?? [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ];
  const sign = Math.sign(
    outline.reduce((sum, p, i) => {
      const q = outline[(i + 1) % outline.length];
      return sum + p[0] * q[1] - p[1] * q[0];
    }, 0),
  );
  const bottom = t.elevations.reduce(
    (lowest, y) => Math.min(lowest, y - 3),
    -11,
  );
  const waterAtEdge = ([x, z]: Point) => {
    // Sample just inside the boundary to classify the exposed side of the cut.
    const p: Point = [
      x + ((x0 + x1) / 2 - x) * 0.001,
      z + ((z0 + z1) / 2 - z) * 0.001,
    ];
    return v.water.some((w) => contains(p, w.rings));
  };
  const soil = new Triangles(),
    strata = new Triangles(),
    sand = new T.Color("#d5c9ae");
  const uv = (p: Point): Point => [
    (p[0] - x0) / (x1 - x0),
    (p[1] - z0) / (z1 - z0),
  ];
  const vert = (p: Point): [number, number, number] => [
    p[0],
    height(...p),
    p[1],
  ];
  for (let row = 0; row < t.height - 1; row++)
    for (let col = 0; col < t.width - 1; col++) {
      const x = t.x0 + col * t.dx,
        z = t.z0 + row * t.dz;
      const p: Point = [x, z],
        q: Point = [x + t.dx, z],
        r: Point = [x, z + t.dz],
        s: Point = [q[0], r[1]];
      for (let polygon of [
        [p, r, q],
        [q, r, s],
      ]) {
        for (let j = 0; j < outline.length; j++)
          polygon = clipPolygon(
            polygon,
            outline[j],
            outline[(j + 1) % outline.length],
            sign,
          );
        for (let i = 1; i < polygon.length - 1; i++) {
          const a = polygon[0],
            b = polygon[i],
            c = polygon[i + 1];
          soil.add(vert(a), vert(b), vert(c), sand, [uv(a), uv(b), uv(c)]);
        }
      }
    }
  // The same coastline mask cuts the measured surface and drives nearshore water colour.
  const mask = document.createElement("canvas");
  mask.width = mask.height = 1024;
  const context = mask.getContext("2d");
  if (!context) throw new Error("Coastline canvas unavailable");
  const ctx = context;
  ctx.fillStyle = "black";
  ctx.fillRect(0, 0, 1024, 1024);
  ctx.fillStyle = "white";
  ctx.beginPath();
  outline.forEach((point, i) => {
    const [u, v] = uv(point);
    if (i === 0) ctx.moveTo(u * 1024, (1 - v) * 1024);
    else ctx.lineTo(u * 1024, (1 - v) * 1024);
  });
  ctx.fill();
  ctx.fillStyle = "black";
  for (const w of v.water) {
    ctx.beginPath();
    for (const ring of w.rings)
      ring.forEach((p, i) => {
        const [u, vv] = uv(p);
        if (!i) ctx.moveTo(u * 1024, (1 - vv) * 1024);
        else ctx.lineTo(u * 1024, (1 - vv) * 1024);
      });
    ctx.fill("evenodd");
  }
  const landMaterial = groundDetail(vertexMat(), "soil");
  landMaterial.alphaMap = new T.CanvasTexture(mask);
  landMaterial.alphaTest = 0.49;
  ground.add(soil.mesh(landMaterial));
  for (let j = 0; j < outline.length; j++) {
    const a = outline[j],
      b = outline[(j + 1) % outline.length],
      count = Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1]) / 5);
    for (let i = 0; i < count; i++) {
      const at = (u: number): Point => [
        a[0] + (b[0] - a[0]) * u,
        a[1] + (b[1] - a[1]) * u,
      ];
      const p = at(i / count),
        q = at((i + 1) / count),
        wet = waterAtEdge(at((i + 0.5) / count));
      const highP = wet ? 0.32 : height(...p),
        highQ = wet ? 0.32 : height(...q);
      const face = (l: number, hp: number, hq: number, color: string) => {
        const c = new T.Color(color),
          aa: [number, number, number] = [p[0], l, p[1]],
          bb: [number, number, number] = [q[0], l, q[1]];
        const cc: [number, number, number] = [q[0], hq, q[1]],
          dd: [number, number, number] = [p[0], hp, p[1]];
        strata.add(aa, bb, cc, c);
        strata.add(aa, cc, dd, c);
      };
      face(bottom, bottom + 2.2, bottom + 2.2, wet ? "#467978" : "#968a72");
      face(bottom + 2.2, highP, highQ, wet ? "#549896" : "#b7a68a");
    }
  }
  const sides = strata.mesh(vertexMat());
  sides.castShadow = true;
  ground.add(sides);
  const layers: Record<string, string> = {
    park: "#91ad72",
    grass: "#9ebc78",
    wood: "#809e67",
    pedestrian: "#d9c7ae",
    pier: "#bcad99",
    sand: "#e2ce9e",
  };
  const areas = new Triangles(), inlandWater = new Triangles();
  for (const a of v.areas) {
    if (a.kind === "pier") {
      // Mapped outline, estimated detail (planks, piles, railings): own textured mesh, see landmarks.ts.
      parks.add(pierDetail(a, height));
      continue;
    }
    if (a.kind === "water") {
      inlandWaterSurface(a.rings, t, height, inlandWater);
      continue;
    }
    const h: Height = (x, z) => height(x, z) + 0.18;
    surface(a.rings, h, areas, layers[a.kind ?? "grass"] ?? "#a9b98d");
  }
  if (areas.positions.length) parks.add(areas.mesh(groundDetail(vertexMat(), "areas")));
  if (inlandWater.positions.length) {
    const waterSurface = inlandWater.mesh(groundDetail(vertexMat(), "areas"));
    waterSurface.name = "Mapped inland water";
    water.add(waterSurface);
  }
  const sea = new Triangles(),
    base = new T.Color("#ffffff");
  for (const w of v.water) {
    const { points, faces } = triangulate(w.rings);
    for (const [i, j, k] of faces) {
      const p = points[i],
        q = points[k],
        r = points[j],
        vert = (p: Point): [number, number, number] => [p[0], 0.32, p[1]];
      sea.add(vert(p), vert(q), vert(r), base, [uv(p), uv(q), uv(r)]);
    }
  }
  // Packed coast-distance proxy (init only): R = wide blur (depth gradient), G = narrow blur (foam line).
  const blurred = (px: number) => {
    const c = document.createElement("canvas");
    c.width = c.height = 512;
    const g = c.getContext("2d");
    if (!g) throw new Error("Coastline blur canvas unavailable");
    const hasFilter = typeof g.filter === "string"; // absent on Safari
    if (hasFilter) {
      g.filter = `blur(${px}px)`;
      g.drawImage(mask, 0, 0, 512, 512);
    } else {
      // No ctx.filter (e.g. Safari; fallback unverified): cheap blur by down- then up-scaling with smoothing.
      const n = Math.max(8, Math.round(512 / (px * 0.7))),
        s = document.createElement("canvas");
      s.width = s.height = n;
      const preview = s.getContext("2d");
      if (!preview) throw new Error("Coastline blur preview unavailable");
      preview.drawImage(mask, 0, 0, n, n);
      g.imageSmoothingQuality = "high";
      g.drawImage(s, 0, 0, 512, 512);
    }
    return g.getImageData(0, 0, 512, 512);
  };
  const wide = blurred(22),
    narrow = blurred(5);
  for (let i = 0; i < wide.data.length; i += 4) {
    wide.data[i + 1] = narrow.data[i];
    wide.data[i + 2] = 0;
    wide.data[i + 3] = 255;
  }
  const shore = document.createElement("canvas");
  shore.width = shore.height = 512;
  shore.getContext("2d")!.putImageData(wide, 0, 0);
  const shoreTex = new T.CanvasTexture(shore);
  const uniforms = {
    uTime: { value: 0 },
    daylight: { value: 1 },
    // Sky reflection tint and sun glint colour, driven by setHour (scene.ts); linear colours.
    uSky: { value: new T.Color("#dbe6e6") },
    uSkyMix: { value: 0.05 },
    uGlint: { value: new T.Color("#fff1d6") },
    shore: { value: shoreTex },
  };
  const waterMat = new T.ShaderMaterial({
    side: T.DoubleSide,
    fog: true,
    uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), ...uniforms },
    vertexShader: `
    varying vec2 p; varying vec2 st; varying vec3 vView;
    #include <fog_pars_vertex>
    void main(){
      p=position.xz;st=uv;
      // Orthographic camera: constant view direction; perspective: towards the eye.
      vView=projectionMatrix[3][3]>.5?normalize(vec3(viewMatrix[0][2],viewMatrix[1][2],viewMatrix[2][2])):normalize(cameraPosition-position);
      vec4 mvPosition=modelViewMatrix*vec4(position,1.);
      gl_Position=projectionMatrix*mvPosition;
      #include <fog_vertex>
    }
  `,
    fragmentShader: `
    varying vec2 p; varying vec2 st; varying vec3 vView; uniform float uTime; uniform float daylight; uniform float uSkyMix; uniform vec3 uSky; uniform vec3 uGlint; uniform sampler2D shore;
    #include <fog_pars_fragment>
    float hash21(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    float noise(vec2 p){
      vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
      return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+1.),f.x),f.y);
    }
    void main(){
      float t=uTime*.65; vec2 bk=texture2D(shore,st).rg; float bank=bk.r;
      float swell=noise(p*.012+vec2(t*.012,0.));
      float ripple=noise(p*.42+vec2(.06,-.03)*t);
      float finePhase=dot(p,vec2(.76,1.34))+ripple*4.+t*1.4;
      float fineDetail=1.-smoothstep(.7,2.5,fwidth(finePhase));
      float glint=smoothstep(.65,1.,sin(finePhase))*smoothstep(.44,.79,ripple)*fineDetail;
      // Analytic wave slope (sum of three travelling sines), no textures.
      vec2 d=vec2(0.);
      d+=vec2(.31,.95)*cos(dot(p,vec2(.31,.95))*.55+t*1.3)*.55;
      d+=vec2(-.8,.6)*cos(dot(p,vec2(-.8,.6))*.93-t*1.7+swell*4.)*.35;
      d+=vec2(.95,-.3)*cos(dot(p,vec2(.95,-.3))*1.7+t*2.1)*.18;
      vec3 n=normalize(vec3(-d.x*.045,1.,-d.y*.045));
      float fres=.04+.96*pow(1.-clamp(dot(n,normalize(vView)),0.,1.),3.);
      // Muted teal at the bank rolling into blue across the wide coast-distance field.
      float depth=smoothstep(.04,.62,bank);
      vec3 deep=vec3(.027,.105,.19),shallows=vec3(.068,.27,.28);
      vec3 c=mix(deep,shallows,clamp(depth+.12*swell-.04,0.,1.));
      c*=1.+(ripple-.5)*.15*fineDetail;
      c=mix(c,uSky,clamp((uSkyMix+.035*swell)*daylight+.05*(1.-daylight)+fres*.48*daylight,0.,1.));
      // Short wavelets move across the narrow coast field in uneven patches.
      float foamNoise=noise(p*.18+vec2(-.02,.035)*t);
      float crest=.33+.075*sin(t*1.65+foamNoise*7.);
      float line=1.-smoothstep(.025,.10,abs(bk.g-crest));
      float foam=line*smoothstep(.50,.77,foamNoise)*mix(.18,1.,daylight);
      c=mix(c,vec3(.50,.63,.60),foam*.38);
      c+=glint*uGlint*(.028*daylight);
      c=mix(c*vec3(.12,.2,.31),c,daylight);
      gl_FragColor=vec4(c,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
    }`,
  });
  if (sea.positions.length) water.add(sea.mesh(waterMat));
  return { ground, parks, water, uniforms, height, bottom };
}

function segmentGap(p: Point, a: Point, b: Point) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz);
}

export function vegetation(v: Vectors, height: Height, roadSurface?: T.BufferGeometry) {
  const group = new T.Group(),
    rng = random(140312),
    seeds = v.trees.map((t) => t.point),
    mapped = seeds.length,
    parkSeeds = new Set<number>();
  for (const a of v.areas) {
    if (!["park", "wood", "grass"].includes(a.kind ?? "")) continue;
    const [x0, z0, x1, z1] = bounds(a.rings[0]);
    const step = a.kind === "wood" ? 9 : a.kind === "park" ? 13 : 24;
    for (let x = x0; x < x1; x += step)
      for (let z = z0; z < z1; z += step) {
        const p: Point = [x + rng() * step, z + rng() * step];
        if (contains(p, a.rings)) {
          if (a.kind === "park") parkSeeds.add(seeds.length);
          seeds.push(p);
        }
      }
  }
  // Coarse 30 m grids of building footprints and road segments (init only): used to keep
  // seeded trees off buildings/roads and to pick species by context.
  const cell = 30,
    key = (cx: number, cz: number) => cx * 100003 + cz,
    bGrid = new Map<number, Rings[]>(),
    pathGrid = new Map<number, Rings[]>(),
    rGrid = new Map<number, [Point, Point, number][]>(),
    put = <S>(g: Map<number, S[]>, b: readonly number[], item: S) => {
      for (let cx = Math.floor(b[0] / cell); cx <= Math.floor(b[2] / cell); cx++)
        for (let cz = Math.floor(b[1] / cell); cz <= Math.floor(b[3] / cell); cz++) {
          const k = key(cx, cz);
          g.get(k)?.push(item) ?? g.set(k, [item]);
        }
    };
  for (const b of v.buildings) put(bGrid, bounds(b.rings[0]), b.rings);
  for (const area of v.areas)
    if (area.kind === "pedestrian") put(pathGrid, bounds(area.rings[0]), area.rings);
  // Use the merged street triangles so widened promenade paths, shoulders and joins
  // follow the same geometry as the visible surface.
  const positions = roadSurface?.getAttribute("position");
  if (positions)
    for (let i = 0; i < positions.count; i += 3) {
      const ring: Point[] = [];
      for (let j = i; j < i + 3; j++) ring.push([positions.getX(j), positions.getZ(j)]);
      put(pathGrid, bounds(ring), [ring]);
    }
  for (const r of v.roads)
    for (let i = 1; i < r.path.length; i++) {
      const a = r.path[i - 1],
        b = r.path[i];
      put(
        rGrid,
        [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])],
        [a, b, r.width / 2],
      );
    }
  const near = <S>(g: Map<number, S[]>, [x, z]: Point) => {
    const cx = Math.floor(x / cell),
      cz = Math.floor(z / cell),
      out: S[] = [];
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) out.push(...(g.get(key(cx + i, cz + j)) ?? []));
    return out;
  };
  const roadGap = (p: Point) => {
    let best = Infinity;
    for (const [a, b, hw] of near(rGrid, p))
      best = Math.min(best, segmentGap(p, a, b) - hw);
    return best;
  };
  const intersects = (p: Point, radius: number, rings: Rings) =>
    contains(p, rings) ||
    rings.some((ring) => ring.some((a, i) => segmentGap(p, a, ring[(i + 1) % ring.length]) <= radius));
  const blocked = (p: Point, radius: number) => {
    // Every crown radius is below one cell. Only visit cells crossed by this disk's bounding box.
    const padded = radius + 0.001;
    for (let cx = Math.floor((p[0] - padded) / cell); cx <= Math.floor((p[0] + padded) / cell); cx++)
      for (let cz = Math.floor((p[1] - padded) / cell); cz <= Math.floor((p[1] + padded) / cell); cz++) {
        const k = key(cx, cz);
        if (bGrid.get(k)?.some((rings) => intersects(p, padded, rings)) ||
            pathGrid.get(k)?.some((rings) => intersects(p, padded, rings))) return true;
      }
    return false;
  };
  // One shared trunk mesh plus one foliage InstancedMesh per silhouette (5 draw calls in total).
  const trunk = new T.InstancedMesh(
    new T.CylinderGeometry(0.18, 0.31, 1, 6),
    new T.MeshStandardMaterial({ color: "#716546" }),
    seeds.length,
  );
  const leaf = new T.MeshStandardMaterial({ flatShading: true, roughness: 0.95 });
  // Narrow cypress/poplar profile: lathe, base at y=0, unit height and radius.
  const spire = new T.LatheGeometry(
    [[0.001, 0], [0.62, 0.06], [1, 0.3], [0.82, 0.64], [0.4, 0.88], [0.001, 1]].map(
      ([x, y]) => new T.Vector2(x, y),
    ),
    7,
  );
  const blob = new T.IcosahedronGeometry(1, 1);
  const meshes = {
    broad: new T.InstancedMesh(blob, leaf, seeds.length * 2),
    spire: new T.InstancedMesh(spire, leaf, seeds.length),
    pine: new T.InstancedMesh(blob, leaf, seeds.length),
    olive: new T.InstancedMesh(blob, leaf, seeds.length),
  };
  type Species = keyof typeof meshes;
  const used = { broad: 0, spire: 0, pine: 0, olive: 0 };
  const palettes: Record<Species | "poplar", string[]> = {
    broad: ["#638349", "#849859", "#739353", "#99aa62", "#577d50", "#648758"],
    spire: ["#3b5a3c", "#34513a", "#425f3d"],
    poplar: ["#6c9145", "#7d9d4c", "#5f8541"],
    pine: ["#4d6e43", "#587a48", "#46663f"],
    olive: ["#899a74", "#7c8d6c", "#95a481", "#74866b"],
  };
  const obj = new T.Object3D(),
    colour = new T.Color();
  let kept = 0;
  seeds.forEach((p, i) => {
    const [x, z] = p,
      y = height(x, z),
      h = 4 + rng() * 4.7,
      r = 1.6 + rng() * 1.4,
      spin = rng() * 6.28,
      pick = rng(),
      spin0 = rng() * 6.28,
      spin1 = rng() * 6.28,
      // Species/variation streams are separate from `rng` (rule 13); trees have no id, so
      // seed from the rounded position, which is stable for a given extract.
      hs = random(hash(`tree:${x.toFixed(1)},${z.toFixed(1)}`));
    const seeded = i >= mapped;
    const road = roadGap(p);
    if (seeded && road < 1.2) return;
    const slope =
        Math.hypot(height(x + 8, z) - height(x - 8, z), height(x, z + 8) - height(x, z - 8)) / 16,
      urban = near(bGrid, p).length >= 3 || road < 18,
      u = hs(),
      park = parkSeeds.has(i);
    let sp: Species | "poplar" = "broad";
    if (slope > 0.2 || y > 18) sp = u < 0.6 ? "olive" : u < 0.68 ? "spire" : "broad";
    else if (y < 7 && (park || !urban)) sp = u < 0.4 ? "pine" : u < 0.48 ? "spire" : "broad";
    else if (urban) sp = u < 0.16 ? "spire" : u < 0.3 ? "poplar" : u < 0.34 ? "pine" : "broad";
    else sp = u < 0.05 ? "spire" : u < 0.12 ? "olive" : "broad";
    const mesh = sp === "poplar" ? meshes.spire : meshes[sp],
      key2: Species = sp === "poplar" ? "spire" : sp,
      palette = palettes[sp],
      tint = new T.Color(palette[Math.floor(hs() * palette.length)]).offsetHSL(
        (hs() - 0.5) * 0.03,
        (hs() - 0.5) * 0.08,
        (hs() - 0.5) * 0.07,
      ),
      k = 0.82 + hs() * 0.4;
    const place = (
      px: number, py: number, pz: number, sx: number, sy: number, sz: number, ry: number, m: T.InstancedMesh, n: number,
    ) => {
      obj.position.set(px, py, pz);
      obj.scale.set(sx, sy, sz);
      obj.rotation.set(0, ry, 0);
      obj.updateMatrix();
      m.setMatrixAt(n, obj.matrix);
    };
    const trunkAt = (th: number, tw: number) => {
      place(x, y + th / 2, z, tw, th, tw, spin, trunk, kept);
      kept++;
    };
    if (key2 === "broad") {
      const crowns = [0, 1].map((j): { point: Point; sx: number; sz: number } => ({
        point: [x + (j - 0.5) * r * 0.59, z + (j - 0.5) * r * 0.31],
        sx: r * (1 - 0.2 * j),
        sz: r * (0.82 + 0.1 * j),
      }));
      if (seeded && (blocked(p, 0.31) ||
          crowns.some(({ point, sx, sz }) => blocked(point, Math.max(sx, sz))))) return;
      trunkAt(h * 0.56, 1);
      crowns.forEach(({ point: [px, pz], sx, sz }, j) => {
        place(
          px, y + h * (0.63 + 0.13 * j), pz,
          sx, h * 0.35, sz, j ? spin1 : spin0, meshes.broad, used.broad,
        );
        meshes.broad.setColorAt(used.broad++, colour.copy(tint).offsetHSL(0, 0, j * 0.02));
      });
    } else if (key2 === "spire") {
      const poplar = sp === "poplar",
        radius = (poplar ? 1.3 : 1.6) * k,
        sh = (poplar ? 9 : 7) + hs() * (poplar ? 5 : 4.5) * k;
      if (seeded && blocked(p, radius)) return;
      place(x, y - 0.3, z, radius, sh, radius, spin, meshes.spire, used.spire);
      meshes.spire.setColorAt(used.spire++, tint);
    } else if (key2 === "pine") {
      const th = 5.5 + hs() * 2.5;
      if (seeded && blocked(p, 3.6 * k)) return;
      trunkAt(th, 0.8);
      place(x, y + th + 0.4, z, 3.6 * k, 1.5, 3.1 * k, spin, meshes.pine, used.pine);
      meshes.pine.setColorAt(used.pine++, tint);
    } else {
      const th = 1.1 + hs() * 0.5;
      if (seeded && blocked(p, 2.3 * k)) return;
      trunkAt(th, 1.15);
      place(x, y + th + 0.7, z, 2.3 * k, 1.35, 2.1 * k, spin, meshes.olive, used.olive);
      meshes.olive.setColorAt(used.olive++, tint);
    }
  });
  trunk.count = kept;
  const species: Species[] = ["broad", "spire", "pine", "olive"];
  for (const name of species) {
    const m = meshes[name];
    m.count = used[name];
    m.castShadow = true;
    m.receiveShadow = true;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }
  trunk.castShadow = true;
  group.add(trunk, ...Object.values(meshes));
  return group;
}
