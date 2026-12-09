import * as T from "three";
import {
  contains,
  getHeight,
  Triangles,
  surface,
  triangulate,
  random,
  bounds,
} from "./geography";
import type { Point, Height, Terrain, Vectors } from "./geography";

const vertexMat = () =>
  new T.MeshStandardMaterial({
    vertexColors: true,
    side: T.DoubleSide,
    roughness: 0.96,
  });

function clip(subject: Point[], a: Point, b: Point, sign: number) {
  const result: Point[] = [];
  const side = (p: Point) =>
    sign * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
  for (let i = 0; i < subject.length; i++) {
    const p = subject[i],
      q = subject[(i + 1) % subject.length],
      dp = side(p),
      dq = side(q);
    if (dp >= 0) result.push(p);
    if (dp * dq < 0) {
      const t = dp / (dp - dq);
      result.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
    }
  }
  return result;
}
export function landscape(v: Vectors, t: Terrain) {
  const ground = new T.Group(),
    parks = new T.Group(),
    water = new T.Group();
  const height = getHeight(t),
    [x0, z0, x1, z1] = v.bounds;
  const outline: Point[] = (v as Vectors & { outline?: Point[] }).outline ?? [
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
          polygon = clip(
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
  const ctx = mask.getContext("2d")!;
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
  const landMaterial = vertexMat();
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
    water: "#78a8a4",
  };
  const areas = new Triangles();
  for (const a of v.areas) {
    const pier = a.kind === "pier";
    const h: Height = pier
      ? (x, z) => Math.max(1.2, height(x, z) + 0.35)
      : (x, z) => height(x, z) + 0.18;
    surface(a.rings, h, areas, layers[a.kind ?? "grass"] ?? "#a9b98d");
  }
  if (areas.positions.length) parks.add(areas.mesh(vertexMat()));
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
    const g = c.getContext("2d")!;
    g.filter = `blur(${px}px)`;
    g.drawImage(mask, 0, 0, 512, 512);
    return g.getImageData(0, 0, 512, 512);
  };
  const wide = blurred(22),
    narrow = blurred(2.5);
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
    uniforms,
    vertexShader: `
    varying vec2 p; varying vec2 st; varying vec3 vView;
    void main(){
      p=position.xz;st=uv;
      // Orthographic camera: constant view direction; perspective: towards the eye.
      vView=projectionMatrix[3][3]>.5?normalize(vec3(viewMatrix[0][2],viewMatrix[1][2],viewMatrix[2][2])):normalize(cameraPosition-position);
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }
  `,
    fragmentShader: `
    varying vec2 p; varying vec2 st; varying vec3 vView; uniform float uTime; uniform float daylight; uniform float uSkyMix; uniform vec3 uSky; uniform vec3 uGlint; uniform sampler2D shore;
    float hash21(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    float noise(vec2 p){
      vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
      return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+1.),f.x),f.y);
    }
    void main(){
      float t=uTime*.65; vec2 bk=texture2D(shore,st).rg; float bank=bk.r;
      float swell=noise(p*.012+vec2(t*.012,0.));
      float fleck=sin(p.y*.89+p.x*.18+noise(p*.10)*3.1+t);
      float glint=smoothstep(.80,.998,fleck)*smoothstep(.50,.84,noise(vec2(p.x*.12,p.y*.26)+t*.02))*smoothstep(.22,.80,swell);
      // Analytic wave slope (sum of three travelling sines), no textures.
      vec2 d=vec2(0.);
      d+=vec2(.31,.95)*cos(dot(p,vec2(.31,.95))*.55+t*1.3)*.55;
      d+=vec2(-.8,.6)*cos(dot(p,vec2(-.8,.6))*.93-t*1.7+swell*4.)*.35;
      d+=vec2(.95,-.3)*cos(dot(p,vec2(.95,-.3))*1.7+t*2.1)*.18;
      vec3 n=normalize(vec3(-d.x*.045,1.,-d.y*.045));
      float fres=.04+.96*pow(1.-clamp(dot(n,normalize(vView)),0.,1.),3.);
      // Depth: wide coast-distance field, turquoise shallows to deep blue.
      float depth=smoothstep(.04,.62,bank);
      vec3 deep=vec3(.03,.15,.29),shallows=vec3(.12,.50,.50);
      vec3 c=mix(deep,shallows,clamp(depth+.12*swell-.04,0.,1.));
      c=mix(c,uSky,clamp((uSkyMix+.05*swell)*daylight+.05*(1.-daylight)+fres*.55*daylight,0.,1.));
      // Foam: narrow band at the shoreline, breaking in slow pulses.
      float line=smoothstep(.2,.46,bk.g)*(1.-smoothstep(.5,.62,bk.g));
      float foam=line*(.55+.45*sin(bk.g*40.-t*2.2+noise(p*.35)*6.))*smoothstep(.25,.7,noise(p*.5+t*.1)+.3);
      c=mix(c,vec3(.93,.96,.95),clamp(foam,0.,1.)*.75);
      c+=glint*uGlint*.17*clamp(1.-fwidth(fleck)*.4,0.,1.);
      c=mix(c*vec3(.12,.2,.31),c,daylight);
      gl_FragColor=vec4(c,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  });
  if (sea.positions.length) water.add(sea.mesh(waterMat));
  return { ground, parks, water, uniforms, height, bottom };
}

export function vegetation(v: Vectors, height: Height) {
  const group = new T.Group(),
    rng = random(140312),
    seeds = v.trees.map((t) => t.point);
  for (const a of v.areas) {
    if (!["park", "wood", "grass"].includes(a.kind ?? "")) continue;
    const [x0, z0, x1, z1] = bounds(a.rings[0]);
    const step = a.kind === "wood" ? 9 : a.kind === "park" ? 13 : 24;
    for (let x = x0; x < x1; x += step)
      for (let z = z0; z < z1; z += step) {
        const p: Point = [x + rng() * step, z + rng() * step];
        if (contains(p, a.rings)) seeds.push(p);
      }
  }
  const trunk = new T.InstancedMesh(
    new T.CylinderGeometry(0.18, 0.31, 1, 6),
    new T.MeshStandardMaterial({ color: "#716546" }),
    seeds.length,
  );
  const foliage = new T.InstancedMesh(
    new T.IcosahedronGeometry(1, 1),
    new T.MeshStandardMaterial({ flatShading: true, roughness: 0.95 }),
    seeds.length * 2,
  );
  const palette = [
    "#638349",
    "#849859",
    "#739353",
    "#99aa62",
    "#577d50",
    "#648758",
  ];
  const obj = new T.Object3D();
  seeds.forEach(([x, z], i) => {
    const y = height(x, z),
      h = 4 + rng() * 4.7,
      r = 1.6 + rng() * 1.4;
    obj.position.set(x, y + h * 0.28, z);
    obj.scale.set(1, h * 0.56, 1);
    obj.rotation.set(0, rng() * 6.28, 0);
    obj.updateMatrix();
    trunk.setMatrixAt(i, obj.matrix);
    const color = palette[Math.floor(rng() * palette.length)];
    for (let j = 0; j < 2; j++) {
      obj.position.set(
        x + (j - 0.5) * r * 0.59,
        y + h * (0.63 + 0.13 * j),
        z + (j - 0.5) * r * 0.31,
      );
      obj.scale.set(r * (1 - 0.2 * j), h * 0.35, r * (0.82 + 0.1 * j));
      obj.rotation.y = rng() * 6.28;
      obj.updateMatrix();
      foliage.setMatrixAt(i * 2 + j, obj.matrix);
      foliage.setColorAt(
        i * 2 + j,
        new T.Color(color).offsetHSL(0, 0, j * 0.02),
      );
    }
  });
  trunk.castShadow = foliage.castShadow = true;
  foliage.receiveShadow = true;
  group.add(trunk, foliage);
  return group;
}
