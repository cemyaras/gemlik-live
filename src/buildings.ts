import * as T from "three";
import { bounds, DETAIL_GLSL, hash, random, Triangles, triangulate } from "./geography";
import type { Building, Height, Point } from "./geography";

// Facade atlas: STYLES columns x 2 rows of 128 px tiles (one 3.5 m bay x one 3.1 m floor each). The canvas top row is
// the upper-floor tile, the bottom row the ground-floor (shopfront / entrance) tile; WebGL v=0 is the canvas bottom.
// Every tile has two openings split at u = .44 (the night-window cell rule in the shader below) and plain wall at its
// edges, so tiles of different styles meet without visible seams. All procedural, nothing mapped.
const STYLES = 6;
function facadeAtlas(night = false) {
  const canvas = document.createElement("canvas");
  canvas.width = 128 * STYLES;
  canvas.height = 256;
  const c = canvas.getContext("2d")!;
  c.fillStyle = night ? "#000" : "#fbf4e6";
  c.fillRect(0, 0, canvas.width, 256);
  for (let s = 0; s < STYLES; s++)
    for (let row = 0; row < 2; row++) {
      const ox = s * 128,
        oy = row * 128;
      const box = (col: string, x: number, y: number, w: number, h: number) => {
        c.fillStyle = col;
        c.fillRect(ox + x, oy + y, w, h);
      };
      // Window: dark frame, glass, light reflection, sill. Night: warm emissive glass only.
      const pane = (x: number, y: number, w: number, h: number, glass = "#708c8e") => {
        if (night) return box("#ffc26e", x, y, w, h);
        box("#656e69", x - 3, y - 3, w + 6, h + 6);
        box(glass, x, y, w, h);
        box("#8fa5a4", x + 2, y + 1, Math.max(3, w * 0.36), h - 2);
        box("#b3b8ac", x - 3, y - 3, w + 6, 4);
        box("#b1a994", x - 4, y + h + 2, w + 8, 3);
      };
      if (night) {
        if (row === 0) {
          if (s === 0) (pane(22, 28, 30, 56), pane(62, 22, 30, 66));
          else if (s === 1) (pane(26, 40, 22, 34), pane(66, 40, 22, 34));
          else if (s === 2) (pane(8, 36, 46, 52), pane(60, 36, 60, 52));
          else if (s === 3) (pane(27, 28, 20, 54), pane(75, 28, 20, 54));
          else if (s === 4) (pane(22, 28, 30, 56), pane(62, 42, 56, 44));
          else (pane(24, 18, 22, 70), pane(66, 18, 22, 70));
        } else if (s === 0 || s === 3) {
          pane(10, 48, 44, 48);
          pane(60, 48, 58, 48);
        } else if (s === 2 || s === 4) {
          pane(10, 42, 44, 54);
          pane(60, 42, 58, 54);
        } else {
          pane(70, 46, 24, 34);
        }
        continue;
      }
      if (row === 0) {
        if (s === 0) {
          // residential: window + door onto a concrete balcony with railing
          pane(22, 28, 30, 56);
          pane(62, 22, 30, 66, "#7a9395");
          box("#d3cdbb", 50, 96, 76, 9);
          box("#b6b09f", 50, 105, 76, 3);
          box("#f2eee2", 54, 86, 70, 3);
          for (let x = 56; x < 122; x += 8) box("#9f9a8b", x, 89, 2, 8);
        } else if (s === 1) {
          // older masonry: small windows, quoins, plain render
          box("#eadfc8", 0, 0, 128, 128);
          box("#d1c6ae", 0, 0, 5, 128);
          box("#d1c6ae", 123, 0, 5, 128);
          pane(26, 40, 22, 34, "#5f787a");
          pane(66, 40, 22, 34, "#5f787a");
          box("#c2b79e", 0, 0, 128, 5);
        } else if (s === 2) {
          // modern glass strip block
          box("#e6e2d6", 0, 0, 128, 128);
          box("#cfcabb", 0, 4, 128, 6);
          box("#53707e", 6, 34, 116, 56);
          box("#6f8d9b", 8, 36, 46, 52);
          box("#6f8d9b", 60, 36, 60, 52);
          box("#c9c6b8", 56, 34, 3, 56);
          box("#bfbcae", 0, 98, 128, 5);
        } else if (s === 3) {
          // pastel shutters
          pane(27, 28, 20, 54);
          pane(75, 28, 20, 54);
          for (const x of [17, 47, 65, 95]) box("#6d7f62", x, 25, 9, 60);
          for (const x of [17, 47, 65, 95]) box("#5c6d52", x + 3, 25, 1, 60);
          box("#a4562f", 22, 86, 30, 5);
          box("#a4562f", 70, 86, 30, 5);
        } else if (s === 4) {
          // glass-enclosed balcony
          pane(22, 28, 30, 56);
          box("#e4dfd0", 56, 36, 68, 66);
          box("#7d98a0", 62, 42, 56, 44);
          box("#d9d4c3", 62, 62, 56, 2);
          box("#c9c3b1", 56, 96, 68, 8);
          box("#a39d8c", 56, 104, 68, 3);
        } else {
          // plain stucco, cornice, tall narrow windows
          box("#f0e9d6", 0, 0, 128, 128);
          for (let y = 12; y < 128; y += 10) box("#e6dfcb", 0, y, 128, 2);
          box("#d6cdb6", 0, 0, 128, 7);
          pane(24, 18, 22, 70, "#657f81");
          pane(66, 18, 22, 70, "#657f81");
        }
        continue;
      }
      // ground-floor tiles
      const awning = (a: string, b: string) => {
        for (let x = 0; x < 128; x += 16) {
          box(a, x, 14, 8, 24);
          box(b, x + 8, 14, 8, 24);
        }
        for (let x = 0; x < 128; x += 8) box(x % 16 ? b : a, x, 38, 8, 4);
        box("#8d8878", 0, 11, 128, 3);
      };
      box("#e9e2d0", 0, 100, 128, 28);
      if (s === 0 || s === 3) {
        pane(10, 48, 44, 48);
        pane(60, 48, 58, 48);
        if (s === 0) awning("#c4513f", "#f1ede2");
        else awning("#3f7f6a", "#f1ede2");
        box("#bdb6a4", 0, 104, 128, 24);
      } else if (s === 2 || s === 4) {
        box(s === 2 ? "#4b5560" : "#f4f0e6", 0, 10, 128, 22);
        box(s === 2 ? "#e8d9a8" : "#b4473a", 12, 16, 40, 8);
        box(s === 2 ? "#e8d9a8" : "#3a6d8c", 70, 16, 28, 8);
        pane(10, 42, 44, 54, "#5f7f8c");
        pane(60, 42, 58, 54, "#5f7f8c");
        box("#bdb6a4", 0, 104, 128, 24);
      } else if (s === 1) {
        box("#cfc4ac", 0, 0, 128, 6);
        box("#6b4a35", 22, 30, 28, 70);
        box("#4f3626", 26, 36, 20, 28);
        box("#8b6a4c", 24, 33, 4, 64);
        pane(70, 46, 24, 34, "#5f787a");
        box("#bdb6a4", 0, 104, 128, 24);
      } else {
        box("#cfc9b8", 12, 24, 52, 6);
        box("#44525b", 22, 36, 30, 64);
        box("#6f8d98", 25, 39, 24, 58);
        pane(70, 46, 24, 34);
        box("#bdb6a4", 0, 104, 128, 24);
      }
    }
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  tex.wrapS = tex.wrapT = T.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  return tex;
}

export function architecture(items: Building[], height: Height) {
  const group = new T.Group(),
    roofDetails = new T.Group();
  const walls = new T.MeshStandardMaterial({
    map: facadeAtlas(),
    emissiveMap: facadeAtlas(true),
    emissive: 0xffd798,
    emissiveIntensity: 0,
    vertexColors: true,
    side: T.DoubleSide,
    roughness: 0.93,
  });
  // Wall UVs stay in bay/floor space (u = bays along the wall, v = floors above the building base). The `lit` vertex
  // attribute packs the facade style (integer part) and the night occupancy (fraction, < 1). The patch below picks the
  // atlas tile (ground floor = v < 1 -> shop row) with textureGrad on the continuous UV gradients, so there are no
  // mip seams at tile borders. Night windows: a seeded per-building occupancy decides, per window cell, whether it
  // glows and whether the light is warm or cool. Still one material, no extra draw calls; the emissive atlas has the
  // same layout as the day atlas.
  walls.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      "void main() {",
      "attribute float lit;\nvarying float vLit;\nflat varying float vStyle;\nflat varying float vFloors;\nvoid main() {\n\tfloat gPack = floor(lit);\n\tvFloors = floor(gPack / 8.);\n\tvStyle = gPack - vFloors * 8.;\n\tvLit = lit - gPack;",
    );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "void main() {",
        `varying float vLit;\nflat varying float vStyle;\nflat varying float vFloors;\n${DETAIL_GLSL}\nvoid main() {`,
      )
      .replace(
        "#include <map_fragment>",
        `vec2 gFract = fract(vMapUv);
	vec2 gCell = vec2(floor(vMapUv.x) * 2. + step(.44, gFract.x), floor(vMapUv.y));
	vec2 gAtlas = vec2((vStyle + gFract.x) / ${STYLES}., (floor(vMapUv.y) < 1. ? 0. : .5) + gFract.y * .5);
	vec2 gDx = dFdx(vMapUv) * vec2(1. / ${STYLES}., .5), gDy = dFdy(vMapUv) * vec2(1. / ${STYLES}., .5);
	float gHash = fract(sin(dot(floor(vMapUv) + vLit * 53., vec2(12.9898, 78.233))) * 43758.5453);
	diffuseColor *= textureGrad(map, gAtlas, gDx, gDy) * (.94 + .12 * gHash);
	{
		// Plaster grain, weathering and AO-like darkening (metres along the wall / above the base; no texture).
		vec2 wp = vec2(vMapUv.x * 3.5 + vLit * 173., vMapUv.y * 3.1);
		float wFw = max(fwidth(wp.x), fwidth(wp.y));
		float wGrain = dtNoise(wp * 16.) - .5;
		float wBlot = dtFbm(wp * vec2(.35, .3)) - .5;
		float wStreak = dtNoise(vec2(wp.x * 3.2, wp.y * .3 + vLit * 40.));
		float wBase = mix(.72, 1., smoothstep(0., 1.2, wp.y));
		float wEave = mix(.82, 1., smoothstep(0., .9, (vFloors - vMapUv.y) * 3.1));
		diffuseColor.rgb *= wBase * wEave * (1. + .14 * wBlot + .1 * wGrain * (1. - smoothstep(.05, .2, wFw))) * (1. - .09 * wStreak * smoothstep(1.2, 4., wp.y));
	}`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `totalEmissiveRadiance *= textureGrad(emissiveMap, gAtlas, gDx, gDy).rgb;
	{
		float h = fract(sin(dot(gCell + vLit * 97., vec2(127.1, 311.7))) * 43758.5453);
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
  // Roof surface detail, procedural in the fragment shader (no texture, no extra draw calls). Surfaces are told apart
  // by the face normal (pitched / flat / near-vertical infill and parapets) and the vertex colour saturation
  // (terracotta vs grey slate / tar). Pitched tiles: Marsilya-like ribs down the slope plus overlapping courses;
  // slate: staggered small courses; flat: tar blotches and roll seams. A per-building seed (from the vertex colour,
  // which is per building) and a per-tile hash vary the tone. Everything is estimated, not mapped.
  mat.customProgramCacheKey = () => "roof-detail";
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      "void main() {",
      "varying vec3 vWP;\nvarying vec3 vWN;\nvoid main() {\n\tvWP = position;\n\tvWN = normal;",
    );
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", `varying vec3 vWP;\nvarying vec3 vWN;\n${DETAIL_GLSL}\nvoid main() {`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
	{
		vec3 rn = normalize(vWN);
		if (rn.y < 0.) rn = -rn;
		float rSat = max(vColor.r, max(vColor.g, vColor.b)) - min(vColor.r, min(vColor.g, vColor.b));
		float rSeed = dtHash(vec2(vColor.r * 91.7 + vColor.g * 37.3, vColor.b * 53.1));
		float rFw = length(fwidth(vWP.xz));
		float rShade = 1.;
		if (rn.y > .35) {
			float rLen = length(rn.xz);
			vec2 dir = rLen > 1e-3 ? rn.xz / rLen : vec2(0., 1.);
			float across = dot(vWP.xz, vec2(-dir.y, dir.x));
			float down = dot(vWP.xz, dir) / max(rn.y, .4);
			if (rSat > .15) {
				// terracotta (Marsilya / alaturka): ribs every 0.24 m, courses every 0.34 m
				float ac = across / .24, dn = down / .34;
				float course = fract(dn);
				float rib = .5 + .5 * cos(6.2832 * ac);
				float tile = dtHash(vec2(floor(ac), floor(dn)) + rSeed * 40.);
				float s = (1. - .2 * (1. - smoothstep(0., .2, course))) * (.8 + .2 * rib) * (.92 + .16 * tile);
				rShade = mix(.91, s, 1. - smoothstep(.14, .36, rFw));
			} else if (rn.y > .985) {
				// flat roof: tar / membrane blotches and roll seams
				float blot = dtFbm(vWP.xz * .55 + rSeed * 30.);
				float sf = fract(vWP.x / 1.1 + rSeed * 9.);
				float seam = 1. - .12 * (1. - smoothstep(0., .03, min(sf, 1. - sf) * 1.1));
				float s = (.86 + .26 * blot) * mix(1., seam, 1. - smoothstep(.1, .3, rFw));
				rShade = s * (.96 + .08 * dtNoise(vWP.xz * 9.) * (1. - smoothstep(.04, .12, rFw)));
			} else {
				// slate: staggered courses 0.2 m high, 0.3 m wide
				float dn = down / .2, row = floor(dn);
				float ac = across / .3 + .5 * mod(row, 2.);
				float edge = 1. - .22 * (1. - smoothstep(0., .12, fract(dn)));
				float tile = dtHash(vec2(floor(ac), row) + rSeed * 40.);
				float s = edge * (.86 + .24 * tile);
				rShade = mix(.92, s, 1. - smoothstep(.1, .3, rFw));
			}
		} else {
			// gable infill, parapet: plain render grain
			rShade = .96 + .08 * dtNoise(vec2(vWP.x + vWP.z, vWP.y) * 12.) * (1. - smoothstep(.05, .15, rFw));
		}
		diffuseColor.rgb *= rShade * (.94 + .12 * rSeed);
	}`,
      );
  };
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
  // Added for facade/roof variety (drawn from separate seeded streams so the colour picks above stay stable).
  const pastelColors = [
    "#f4d9d0",
    "#dbe6d6",
    "#f2e8b4",
    "#d3e2ec",
    "#ecc9a2",
    "#fbf9f1",
    "#e7d3dc",
    "#c9dfd8",
  ];
  const flatColors = ["#8b8e8a", "#9a9a94", "#7e817f", "#a39e94", "#6f7476"];
  const chimneyColors = ["#a8654a", "#b9b2a4", "#9a8f80"];
  const tankColors = ["#d9dddc", "#7f93a6", "#c9ccc4", "#e8e6dc"];
  const detailCylinders: { matrix: T.Matrix4; color: T.Color }[] = [];
  const temp = new T.Object3D(),
    local = new T.Object3D();
  const compose = (parent: T.Object3D, child: T.Object3D) => {
    parent.updateMatrix();
    child.updateMatrix();
    return parent.matrix.clone().multiply(child.matrix);
  };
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
    let tint = new T.Color(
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
    const along = ([x, z]: Point) => (x - cx) * ex + (z - cz) * ez;
    const distances = rings[0].map(transverse),
      low = Math.min(...distances),
      high = Math.max(...distances),
      mid = (low + high) / 2,
      half = (high - low) / 2;
    const lengths = rings[0].map(along),
      lmid = (Math.min(...lengths) + Math.max(...lengths)) / 2,
      reach = (Math.max(...lengths) - Math.min(...lengths)) / 2;
    const flat0 =
      item.roofShape === "flat" ||
      (!item.roofShape && (rand() < 0.1 || half > 23));
    // Roof/facade variety: separate seeded streams, drawn after the original ones (rule 13).
    const rr = random(hash(item.id + ":roof")),
      r1 = rr(),
      r2 = rr(),
      r3 = rr(),
      r4 = rr(),
      r5 = rr(),
      r6 = rr();
    let area = 0;
    for (let i = 0; i < rings[0].length; i++) {
      const a = rings[0][i],
        b = rings[0][(i + 1) % rings[0].length];
      area += a[0] * b[1] - b[0] * a[1];
    }
    const outward = area > 0 ? 1 : -1;
    area = Math.abs(area) / 2;
    // Mapped roof:shape is honoured; otherwise pick from footprint compactness, size and height.
    const shape = item.roofShape;
    let kind: "flat" | "gable" | "hip" | "shed";
    if (shape)
      kind =
        shape === "flat"
          ? "flat"
          : shape === "hipped" || shape === "pyramidal" || shape === "half-hipped"
            ? "hip"
            : shape === "skillion" || shape === "shed" || shape === "lean_to"
              ? "shed"
              : "gable";
    else if (flat0) kind = "flat";
    else if (area < 60 && h <= 7 && r1 < 0.4) kind = "shed";
    else if (floors >= 5 && r1 < 0.22) kind = "flat";
    else if (reach < half * 1.7 && r2 < 0.7) kind = "hip";
    else if (r3 < 0.18) kind = "hip";
    else kind = "gable";
    const flat = kind === "flat";
    if (flat) roof.set(flatColors[Math.floor(r4 * flatColors.length)]);
    else if (!slate) roof.offsetHSL(0, 0, (r5 - 0.5) * 0.08);
    // Facade style by floors and footprint (low old buildings vs tall apartment blocks); pastel walls more likely uphill.
    const pick = (opts: number[]) => opts[Math.floor(r6 * opts.length)];
    const style =
      floors <= 2
        ? pick([1, 1, 5, 3, 3, 0])
        : floors <= 4
          ? area > 400
            ? pick([2, 2, 0, 4])
            : pick([0, 3, 4, 5, 1, 0])
          : pick([0, 4, 2, 0, 4, 3, 5]);
    const wr = random(hash(item.id + ":wall")),
      wallPick = wr(),
      wallIndex = Math.floor(wr() * pastelColors.length);
    if (wallPick < (base > 25 ? 0.5 : 0.22)) tint = new T.Color(pastelColors[wallIndex]);
    const rise = flat
      ? 0
      : kind === "shed"
        ? Math.min(half * 0.44, 2, h * 0.3)
        : Math.min(half * (kind === "hip" ? 0.36 : 0.31), 3.6, h * 0.32);
    const eave = base + h - rise;
    // Roof height above the eave as a piecewise-linear function; `creases` lists its fold lines (f = 0), so every
    // footprint triangle is split along them and stays planar per piece (concave outlines and courtyards still work).
    const hipK = Math.max(0, reach - half);
    const rel = (p: Point): [number, number] => [
      transverse(p) - mid,
      along(p) - lmid,
    ];
    const creases: ((p: Point) => number)[] =
      kind === "gable"
        ? [(p) => rel(p)[0]]
        : kind === "hip"
          ? [
              (p) => rel(p)[0],
              (p) => rel(p)[1] + rel(p)[0] - hipK,
              (p) => rel(p)[1] - rel(p)[0] - hipK,
              (p) => rel(p)[1] + rel(p)[0] + hipK,
              (p) => rel(p)[1] - rel(p)[0] + hipK,
            ]
          : [];
    const top = (p: Point) => {
      if (half <= 0.01 || kind === "flat") return eave;
      const [t, l] = rel(p);
      if (kind === "shed")
        return eave + rise * Math.min(1, Math.max(0, (t + half) / (2 * half)));
      const g =
        kind === "hip"
          ? Math.min(1 - Math.abs(t) / half, (reach - Math.abs(l)) / half)
          : 1 - Math.abs(t) / half;
      return eave + rise * Math.max(0, g);
    };
    const roofVertex = (p: Point): [number, number, number] => [
      p[0],
      top(p),
      p[1],
    ];
    const roofTri = (
      a: [number, number, number],
      b: [number, number, number],
      c: [number, number, number],
      color: T.Color,
    ) => {
      chunk.roofs.add(a, b, c, color);
      chunk.roofOwner.push(item);
    };
    // Split a polygon by f = 0 into [f >= 0, f <= 0] parts (windings kept).
    const split = (poly: Point[], f: (p: Point) => number) => {
      const pos: Point[] = [],
        neg: Point[] = [];
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i],
          b = poly[(i + 1) % poly.length],
          fa = f(a),
          fb = f(b);
        if (fa >= 0) pos.push(a);
        if (fa <= 0) neg.push(a);
        if (fa * fb < 0) {
          const t = fa / (fa - fb),
            q: Point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
          pos.push(q);
          neg.push(q);
        }
      }
      return [pos, neg].filter((p) => p.length >= 3);
    };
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
        // `lit` packs floors * 8 + style (integer part, floors for the under-eave shading) and the night occupancy.
        chunk.walls.add(va, ea, eb, tint, [u0, [0, floors], [cols, floors]], floors * 8 + style + lit);
        chunk.walls.add(va, eb, vb, tint, [u0, [cols, floors], u1], floors * 8 + style + lit);
        chunk.wallOwner.push(item, item);
        if (flat) {
          // Parapet lip around the terrace roof (zero-thickness, double-sided).
          const pa: [number, number, number] = [a[0], eave + 0.5, a[1]],
            pb: [number, number, number] = [b[0], eave + 0.5, b[1]];
          roofTri(ea, pa, pb, tint);
          roofTri(ea, pb, eb, tint);
        } else {
          // Gable ends / hip faces: wall infill up to the roof, split where the edge crosses a crease.
          const ts = [0, 1];
          for (const f of creases) {
            const fa = f(a),
              fb = f(b);
            if (fa * fb < 0) ts.push(fa / (fa - fb));
          }
          ts.sort((m, n) => m - n);
          for (let j = 1; j < ts.length; j++) {
            const lerp = (t: number): Point => [
              a[0] + (b[0] - a[0]) * t,
              a[1] + (b[1] - a[1]) * t,
            ];
            const p = lerp(ts[j - 1]),
              q = lerp(ts[j]),
              a0: [number, number, number] = [p[0], eave, p[1]],
              b0: [number, number, number] = [q[0], eave, q[1]];
            if (top(p) - eave < 0.01 && top(q) - eave < 0.01) continue;
            roofTri(a0, roofVertex(p), roofVertex(q), tint);
            roofTri(a0, roofVertex(q), b0, tint);
          }
          // Eave overhang on the outer ring: a short drooping skirt, outwards.
          if (ring === rings[0] && len > 1.5) {
            const nx = (outward * (b[1] - a[1])) / len,
              nz = (outward * (a[0] - b[0])) / len,
              o = 0.5;
            const oa: [number, number, number] = [
                a[0] + nx * o,
                top(a) - 0.16,
                a[1] + nz * o,
              ],
              ob: [number, number, number] = [
                b[0] + nx * o,
                top(b) - 0.16,
                b[1] + nz * o,
              ];
            roofTri(roofVertex(a), oa, ob, roof);
            roofTri(roofVertex(a), ob, roofVertex(b), roof);
          }
        }
      }
    // Split every footprint triangle on the creases. This preserves concave outlines and courtyards.
    for (const face of faces) {
      const tri = face.map((i) => points[i]);
      let pieces: Point[][] = [tri];
      for (const f of creases) pieces = pieces.flatMap((p) => split(p, f));
      for (const p of pieces)
        for (let i = 1; i < p.length - 1; i++)
          roofTri(roofVertex(p[0]), roofVertex(p[i + 1]), roofVertex(p[i]), roof);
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
    // Procedural roof details (own seeded stream): chimneys on pitched roofs; water tank and solar water heater
    // on terraces. Anchored on the centroid of the largest footprint triangle, so they stay on the roof.
    const dr = random(hash(item.id + ":detail")),
      d1 = dr(),
      d2 = dr(),
      d3 = dr(),
      d4 = dr();
    if (area > 30 && best > 6) {
      let big = faces[0],
        bigArea = 0;
      for (const f of faces) {
        const [a, b, c] = f.map((i) => points[i]);
        const ar = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
        if (ar > bigArea) ((bigArea = ar), (big = f));
      }
      if (bigArea > 10) {
        const [a, b, c] = big.map((i) => points[i]);
        const p: Point = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3];
        const yaw = -Math.atan2(ez, ex);
        if (!flat && d1 < 0.4) {
          temp.position.set(p[0], top(p) + 0.6, p[1]);
          temp.scale.set(0.6, 1.9, 0.6);
          temp.rotation.set(0, yaw, 0);
          temp.updateMatrix();
          furnishings.push({
            matrix: temp.matrix.clone(),
            color: new T.Color(chimneyColors[Math.floor(d2 * chimneyColors.length)]),
          });
        } else if (flat) {
          if (d1 < 0.5) {
            // vertical water tank, offset from the centroid so it rarely overlaps the stairwell box
            const q: Point = [p[0] + (a[0] - p[0]) * 0.45, p[1] + (a[1] - p[1]) * 0.45];
            temp.position.set(q[0], eave + 0.55, q[1]);
            temp.scale.set(1.1, 1.1, 1.1);
            temp.rotation.set(0, 0, 0);
            temp.updateMatrix();
            detailCylinders.push({
              matrix: temp.matrix.clone(),
              color: new T.Color(tankColors[Math.floor(d2 * tankColors.length)]),
            });
          }
          if (d3 < 0.45) {
            // solar water heater: tilted panel facing south with its drum lying across the high edge
            const q: Point = [p[0] + (b[0] - p[0]) * 0.45, p[1] + (b[1] - p[1]) * 0.45];
            temp.position.set(q[0], eave, q[1]);
            temp.scale.set(1, 1, 1);
            temp.rotation.set(0, d4 < 0.5 ? 0 : Math.PI, 0);
            local.position.set(0, 0.45, 0.1);
            local.rotation.set(0.6, 0, 0);
            local.scale.set(1.1, 0.07, 1.8);
            furnishings.push({
              matrix: compose(temp, local),
              color: new T.Color("#2f4a66"),
            });
            local.position.set(0, 0.95, -0.7);
            local.rotation.set(0, 0, Math.PI / 2);
            local.scale.set(0.5, 1.2, 0.5);
            detailCylinders.push({
              matrix: compose(temp, local),
              color: new T.Color("#e6e8e4"),
            });
          }
        }
      }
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
  if (detailCylinders.length) {
    const m = new T.InstancedMesh(
      new T.CylinderGeometry(0.5, 0.5, 1, 10),
      new T.MeshStandardMaterial({ roughness: 0.6 }),
      detailCylinders.length,
    );
    detailCylinders.forEach((f, i) => {
      m.setMatrixAt(i, f.matrix);
      m.setColorAt(i, f.color);
    });
    m.castShadow = true;
    roofDetails.add(m);
  }
  group.add(roofDetails);
  return { group, roofDetails, walls };
}
