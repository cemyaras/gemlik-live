import * as T from "three";
import { bounds, DETAIL_GLSL, hash, random, Triangles, triangulate } from "./geography";
import type { Area, Building, Height, Point, Road } from "./geography";
import { landmarkBuilding } from "./landmark-buildings";

// Facade atlas: STYLES columns x 2 rows of 128 px tiles (one 3.5 m bay x one 3.1 m floor each). The canvas top row is
// the upper-floor tile, the bottom row the ground-floor (shopfront / entrance) tile; WebGL v=0 is the canvas bottom.
// Every tile has two openings split at u = .44 (the night-window cell rule in the shader below) and plain wall at its
// edges, so tiles of different styles meet without visible seams. All procedural, nothing mapped.
// Styles 0-5 are the original set; 6 continuous balcony rows with railings, 7 ribbon windows, 8 small punched windows,
// 9 shuttered windows with flower boxes, 10 blank party (side) wall, 11 commercial (wide windows, shopfront + sign band),
// 12 traditional timber-frame house (tall dark-brown framed windows, stone plinth + big dark ground windows),
// 13 timber-clad oriel / balcony block (wood-clad continuous bay band; ground floor = shopfront). 12 and 13 are used
// only by the market-lane art direction (landmark-buildings.ts). Lit encoding floors * 16 + style needs style < 16.
const STYLES = 14;
const BLANK = 10;
const SHOP = 11;
const AWNING_COLORS = ["#aa5343", "#506d86", "#647e65", "#bc9253", "#b7a787", "#766050"];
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
      const pane = (x: number, y: number, w: number, h: number, glass = "#708c8e", frame = "#656e69") => {
        if (night) return box("#ffc26e", x, y, w, h);
        box(frame, x - 3, y - 3, w + 6, h + 6);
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
          else if (s === 5) (pane(24, 18, 22, 70), pane(66, 18, 22, 70));
          else if (s === 6) (pane(20, 28, 30, 58), pane(66, 28, 50, 58));
          else if (s === 7) (pane(3, 37, 50, 42), pane(62, 37, 63, 42));
          else if (s === 8) (pane(26, 46, 18, 26), pane(72, 46, 18, 26));
          else if (s === 9) (pane(27, 30, 20, 50), pane(75, 30, 20, 50));
          else if (s === SHOP) (pane(10, 30, 42, 56), pane(64, 30, 52, 56));
          else if (s === 12) (pane(22, 24, 24, 64), pane(72, 24, 24, 64));
          else if (s === 13) (pane(20, 28, 30, 58), pane(66, 28, 50, 58));
        } else if (s === 0 || s === 3 || s === 6) {
          pane(10, 48, 44, 48);
          pane(60, 48, 58, 48);
        } else if (s === 12) {
          pane(8, 30, 48, 62);
          pane(66, 30, 50, 62);
        } else if (s === 2 || s === 4 || s === 7 || s === 13) {
          pane(10, 42, 44, 54);
          pane(60, 42, 58, 54);
        } else if (s === SHOP) {
          pane(8, 42, 48, 56);
          pane(62, 42, 56, 56);
        } else if (s === BLANK) {
          // blank party wall: nothing lit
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
        } else if (s === 5) {
          // plain stucco, cornice, tall narrow windows
          box("#f0e9d6", 0, 0, 128, 128);
          for (let y = 12; y < 128; y += 10) box("#e6dfcb", 0, y, 128, 2);
          box("#d6cdb6", 0, 0, 128, 7);
          pane(24, 18, 22, 70, "#657f81");
          pane(66, 18, 22, 70, "#657f81");
        } else if (s === 6) {
          // balcony row: sliding door + window behind a continuous slab and railing (reads as a horizontal line)
          pane(20, 28, 30, 58);
          pane(66, 28, 50, 58, "#7a9395");
          box("#f2eee2", 0, 82, 128, 3);
          for (let x = 3; x < 128; x += 7) box("#9f9a8b", x, 85, 2, 11);
          box("#d6d0be", 0, 96, 128, 9);
          box("#b6b09f", 0, 105, 128, 3);
        } else if (s === 7) {
          // ribbon windows: continuous glass band between spandrels
          box("#ece6d6", 0, 0, 128, 128);
          box("#cfc9b8", 0, 0, 128, 6);
          box("#5e7b86", 0, 34, 128, 48);
          box("#7a98a4", 3, 37, 50, 42);
          box("#7a98a4", 62, 37, 63, 42);
          box("#d8d4c6", 56, 34, 3, 48);
          box("#b8b4a4", 0, 84, 128, 5);
        } else if (s === 8) {
          // small punched windows in plain render
          box("#efe6d2", 0, 0, 128, 128);
          box("#e1d8c1", 0, 0, 128, 4);
          pane(26, 46, 18, 26, "#5f787a");
          pane(72, 46, 18, 26, "#5f787a");
        } else if (s === 9) {
          // blue shutters and flower boxes
          pane(27, 30, 20, 50, "#6a8688");
          pane(75, 30, 20, 50, "#6a8688");
          for (const x of [17, 47, 65, 95]) box("#4c6f93", x, 27, 9, 56);
          for (const x of [27, 75]) {
            box("#7a4b34", x, 84, 20, 6);
            for (let i = 0; i < 20; i += 5) box("#5d8a4a", x + i, 80, 4, 5);
          }
        } else if (s === 12) {
          // traditional timber-frame house (estimated): plain plaster, tall dark-brown framed windows, eave shadow band
          box("#f1e8d4", 0, 0, 128, 128);
          box("#cdbd9d", 0, 0, 128, 8);
          pane(22, 24, 24, 64, "#667c7d", "#4a3426");
          pane(72, 24, 24, 64, "#667c7d", "#4a3426");
          box("#4a3426", 33, 24, 2, 64);
          box("#4a3426", 83, 24, 2, 64);
          box("#4a3426", 22, 52, 24, 2);
          box("#4a3426", 72, 52, 24, 2);
          box("#b49c78", 19, 91, 30, 4);
          box("#b49c78", 69, 91, 30, 4);
        } else if (s === 13) {
          // timber-clad oriel / balcony band (estimated): wood slats across the whole bay under the window row
          pane(20, 28, 30, 56);
          pane(66, 28, 50, 56, "#7a9395");
          box("#ece4d2", 0, 0, 128, 4);
          box("#a9805a", 0, 88, 128, 20);
          for (let x = 2; x < 128; x += 6) box("#8a6240", x, 88, 1, 20);
          box("#6f4e34", 0, 86, 128, 3);
          box("#6f4e34", 0, 108, 128, 3);
        } else if (s === BLANK) {
          // party wall: plain render with a faint slab line
          box("#e8dfca", 0, 0, 128, 128);
          box("#ddd4be", 0, 122, 128, 4);
        } else {
          // commercial upper floor: wide windows under a lintel band
          box("#ece4d0", 0, 0, 128, 128);
          box("#cdc6b2", 0, 14, 128, 5);
          pane(10, 30, 42, 56, "#5f7f8c");
          pane(64, 30, 52, 56, "#5f7f8c");
        }
        continue;
      }
      // ground-floor tiles
      if (s === BLANK) {
        box("#e8dfca", 0, 0, 128, 128);
        continue;
      }
      const awning = (a: string, b: string) => {
        for (let x = 0; x < 128; x += 16) {
          box(a, x, 14, 8, 24);
          box(b, x + 8, 14, 8, 24);
        }
        for (let x = 0; x < 128; x += 8) box(x % 16 ? b : a, x, 38, 8, 4);
        box("#8d8878", 0, 11, 128, 3);
      };
      if (s === 12) {
        // stone / red-brown plinth, two big dark-framed windows (estimated)
        box("#f1e8d4", 0, 0, 128, 128);
        box("#cdbd9d", 0, 0, 128, 6);
        pane(8, 30, 48, 62, "#3b3f40", "#4a3426");
        pane(66, 30, 50, 62, "#3b3f40", "#4a3426");
        box("#4a3426", 31, 30, 2, 62);
        box("#4a3426", 90, 30, 2, 62);
        box("#c99a8a", 0, 104, 128, 24);
        continue;
      }
      box("#e9e2d0", 0, 100, 128, 28);
      if (s === 0 || s === 3 || s === 6) {
        pane(10, 48, 44, 48);
        pane(60, 48, 58, 48);
        if (s === 0) awning("#c4513f", "#f1ede2");
        else if (s === 3) awning("#3f7f6a", "#f1ede2");
        else awning("#2f6f8f", "#f1ede2");
        box("#bdb6a4", 0, 104, 128, 24);
      } else if (s === SHOP || s === 13) {
        // shopfront: sign band with lettering blocks, large glass, stall board
        box("#9b3b32", 0, 8, 128, 26);
        box("#f1ead6", 10, 15, 44, 9);
        box("#f1ead6", 70, 15, 30, 9);
        box("#6f2a24", 0, 34, 128, 3);
        pane(8, 42, 48, 56, "#5f7f8c");
        pane(62, 42, 56, 56, "#5f7f8c");
        box("#bdb6a4", 0, 104, 128, 24);
      } else if (s === 2 || s === 4 || s === 7) {
        box(s === 2 ? "#4b5560" : s === 7 ? "#c9ccd0" : "#f4f0e6", 0, 10, 128, 22);
        box(s === 2 ? "#e8d9a8" : s === 7 ? "#2f5d7a" : "#b4473a", 12, 16, 40, 8);
        box(s === 2 ? "#e8d9a8" : s === 7 ? "#2f5d7a" : "#3a6d8c", 70, 16, 28, 8);
        pane(10, 42, 44, 54, "#5f7f8c");
        pane(60, 42, 58, 54, "#5f7f8c");
        box("#bdb6a4", 0, 104, 128, 24);
      } else if (s === 1 || s === 8 || s === 9) {
        box("#cfc4ac", 0, 0, 128, 6);
        box(s === 9 ? "#4c6f93" : "#6b4a35", 22, 30, 28, 70);
        box(s === 9 ? "#3a587a" : "#4f3626", 26, 36, 20, 28);
        box(s === 9 ? "#6389ad" : "#8b6a4c", 24, 33, 4, 64);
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

// Estimated district typology (derived from distance to coast, elevation/slope, distance to main/commercial roads,
// footprint area, floors and neighbours; not a survey). Localisable strings for the inspection card (rule 16).
export type Zone = "waterfront" | "commercial" | "hillside" | "inner";
export const ZONE_TEXT: Record<Zone, string> = {
  waterfront: "Estimated area type: waterfront apartment strip",
  commercial: "Estimated area type: commercial / market street",
  hillside: "Estimated area type: hillside housing",
  inner: "Estimated area type: inner residential",
};
const COMMERCIAL_ROADS = new Set(["primary", "secondary", "trunk", "tertiary", "pedestrian", "living_street"]);
const CELL = 50;

// Coarse spatial grid over line segments: `dist` is exact only within `reach` metres (returns Infinity beyond).
function segmentGrid(segs: [Point, Point][]) {
  const cells = new Map<string, [Point, Point][]>();
  for (const s of segs) {
    const [x0, z0, x1, z1] = bounds(s);
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
      for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
        const k = i + "," + j;
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k)!.push(s);
      }
  }
  return (x: number, z: number, reach: number) => {
    const n = Math.ceil(reach / CELL),
      ci = Math.floor(x / CELL),
      cj = Math.floor(z / CELL);
    let best = Infinity;
    for (let i = ci - n; i <= ci + n; i++)
      for (let j = cj - n; j <= cj + n; j++)
        for (const [a, b] of cells.get(i + "," + j) ?? []) {
          const dx = b[0] - a[0],
            dz = b[1] - a[1],
            l2 = dx * dx + dz * dz,
            t = l2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2)) : 0;
          best = Math.min(best, Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz));
        }
    return best;
  };
}

// Coast = water ring edges that are not the clipped data bounds (same rule as the promenade in mobility.ts).
function coastSegments(water: Area[], box: [number, number, number, number]) {
  const [x0, z0, x1, z1] = box,
    near = (v: number, e: number) => Math.abs(v - e) < 25,
    segs: [Point, Point][] = [];
  for (const w of water)
    for (const ring of w.rings)
      for (let i = 1; i < ring.length; i++) {
        const a = ring[i - 1],
          b = ring[i];
        if (
          (near(a[0], x0) && near(b[0], x0)) ||
          (near(a[0], x1) && near(b[0], x1)) ||
          (near(a[1], z0) && near(b[1], z0)) ||
          (near(a[1], z1) && near(b[1], z1))
        )
          continue;
        segs.push([a, b]);
      }
  return segs;
}

export type Context = { roads: Road[]; water: Area[]; bounds: [number, number, number, number] };

export function architecture(items: Building[], height: Height, context?: Context) {
  const coast = segmentGrid(context ? coastSegments(context.water, context.bounds) : []),
    shopRoads = segmentGrid(
      (context?.roads ?? [])
        .filter((r) => COMMERCIAL_ROADS.has(r.kind))
        .flatMap((r) => r.path.slice(1).map((p, i): [Point, Point] => [r.path[i], p])),
    ),
    // Every mapped road (landmark-buildings.ts `lane`: shopfront / ground style on edges that face a lane, not only on
    // commercial streets).
    anyRoads = segmentGrid(
      (context?.roads ?? []).flatMap((r) => r.path.slice(1).map((p, i): [Point, Point] => [r.path[i], p])),
    );
  // Neighbour index: footprint boxes in a coarse grid (outer ring only), used for typology and party-wall detection.
  type Info = { item: Building; box: readonly [number, number, number, number]; area: number };
  const infos = new Map<string, Info>(),
    buckets = new Map<string, Info[]>();
  for (const item of items) {
    const ring = item.rings[0];
    if (!ring || ring.length < 3) continue;
    let a2 = 0;
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i],
        q = ring[(i + 1) % ring.length];
      a2 += p[0] * q[1] - q[0] * p[1];
    }
    const info = { item, box: bounds(ring), area: Math.abs(a2) / 2 };
    infos.set(item.id, info);
    for (let i = Math.floor((info.box[0] - 1) / CELL); i <= Math.floor((info.box[2] + 1) / CELL); i++)
      for (let j = Math.floor((info.box[1] - 1) / CELL); j <= Math.floor((info.box[3] + 1) / CELL); j++) {
        const k = i + "," + j;
        if (!buckets.has(k)) buckets.set(k, []);
        buckets.get(k)!.push(info);
      }
  }
  const nearby = (x0: number, z0: number, x1: number, z1: number, gap: number, self: string) => {
    const out = new Set<Info>();
    for (let i = Math.floor((x0 - gap) / CELL); i <= Math.floor((x1 + gap) / CELL); i++)
      for (let j = Math.floor((z0 - gap) / CELL); j <= Math.floor((z1 + gap) / CELL); j++)
        for (const o of buckets.get(i + "," + j) ?? [])
          if (
            o.item.id !== self &&
            o.box[0] <= x1 + gap &&
            o.box[2] >= x0 - gap &&
            o.box[1] <= z1 + gap &&
            o.box[3] >= z0 - gap
          )
            out.add(o);
    return out;
  };
  // Height (m) of an attached neighbour whose outer edge runs along a->b (about 0.6 m, parallel), or 0 if none.
  const sharedWith = (a: Point, b: Point, self: string) => {
    const dx = b[0] - a[0],
      dz = b[1] - a[1],
      len = Math.hypot(dx, dz);
    if (len < 2) return 0;
    const ux = dx / len,
      uz = dz / len,
      near = nearby(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]), 0.7, self);
    let best = 0;
    for (const o of near) {
      let hits = 0;
      for (const t of [0.2, 0.5, 0.8]) {
        const px = a[0] + dx * t,
          pz = a[1] + dz * t;
        const ring = o.item.rings[0];
        for (let i = 0; i < ring.length; i++) {
          const c = ring[i],
            d = ring[(i + 1) % ring.length],
            ex = d[0] - c[0],
            ez = d[1] - c[1],
            el = Math.hypot(ex, ez);
          if (el < 0.5 || Math.abs(ex * uz - ez * ux) / el > 0.25) continue;
          const s = Math.max(0, Math.min(1, ((px - c[0]) * ex + (pz - c[1]) * ez) / (el * el)));
          if (Math.hypot(px - c[0] - s * ex, pz - c[1] - s * ez) < 0.7) {
            hits++;
            break;
          }
        }
      }
      if (hits >= 2) best = Math.max(best, o.item.height);
    }
    return best;
  };
  const zones = new Map<string, Zone>();
  // Counters for scripts/facade-stats.mjs (cheap; no per-frame cost).
  const stats = { styles: new Array(STYLES).fill(0) as number[], edges: { blank: 0, shop: 0, sea: 0, own: 0 } };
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
      "attribute float lit;\nvarying float vLit;\nflat varying float vStyle;\nflat varying float vFloors;\nvoid main() {\n\tfloat gPack = floor(lit);\n\tvFloors = floor(gPack / 16.);\n\tvStyle = gPack - vFloors * 16.;\n\tvLit = lit - gPack;",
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
	// Per-building window size variation: the tile is sampled about its centre with a seeded scale (clamped inside the tile).
	vec2 gK = vec2(.9 + .3 * fract(sin(vLit * 91.7) * 43758.5453), .88 + .24 * fract(sin(vLit * 57.3 + 3.1) * 24634.6345));
	vec2 gF = clamp((gFract - .5) * gK + .5, .006, .994);
	vec2 gAtlas = vec2((vStyle + gF.x) / ${STYLES}., (floor(vMapUv.y) < 1. ? 0. : .5) + gF.y * .5);
	vec2 gDx = dFdx(vMapUv) * gK * vec2(1. / ${STYLES}., .5), gDy = dFdy(vMapUv) * gK * vec2(1. / ${STYLES}., .5);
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
      "attribute float lit;\nflat varying float vFacadeTrim;\nvarying vec3 vWP;\nvarying vec3 vWN;\nvoid main() {\n\tvFacadeTrim = lit;\n\tvWP = position;\n\tvWN = normal;",
    );
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", `flat varying float vFacadeTrim;\nvarying vec3 vWP;\nvarying vec3 vWN;\n${DETAIL_GLSL}\nvoid main() {`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
	if (vFacadeTrim < .5) {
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
  const mutedRoofs = ["#9b6a55", "#a8846b", "#8f8a7d", "#b08a62", "#7d6a5e"];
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
  // District palettes (estimated from the owner photo notes: pale waterfront strip, dark brown/grey tall blocks,
  // pastel hillside houses). Picked from the separate ":zone" stream.
  const waterfrontColors = ["#f8f1e3", "#ede0c3", "#e5ddd0", "#dcdad1", "#efe6dc", "#e8dcc3"];
  const darkColors = ["#6f5a4b", "#7a746e", "#8c5a4e", "#5f5f62"];
  const marketColors = ["#ede3d0", "#e7d6b5", "#e6c5a4", "#dde2d5", "#ecd6ce", "#d6cfc2"];
  const hillColors = [...pastelColors, "#e3d08a", "#d89a88", "#b9a98f"];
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
    // Art-direction override (estimated, landmark-buildings.ts): applied after the seeded draws below, no new streams.
    const art = landmarkBuilding(item);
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
    // District typology (estimated, deterministic): see ZONE_TEXT. Own seeded stream, drawn after the original ones.
    const zr = random(hash(item.id + ":zone")),
      q1 = zr(),
      q2 = zr(),
      q3 = zr(),
      q4 = zr();
    const coastDist = coast(cx, cz, 100),
      roadDist = shopRoads(cx, cz, 50),
      slope = Math.hypot(height(cx + 10, cz) - height(cx - 10, cz), height(cx, cz + 10) - height(cx, cz - 10)) / 20,
      neighbours = nearby(x0, z0, x1, z1, 3, item.id).size;
    const zone: Zone =
      coastDist < 60 && floors >= 3
        ? "waterfront"
        : roadDist < 22 && neighbours >= 2 && slope < 0.2
          ? "commercial"
          : coastDist < 95 && floors >= 4
            ? "waterfront"
            : base > 20 || slope > 0.15
              ? "hillside"
              : "inner";
    zones.set(item.id, zone);
    const activeFronts = zone === "waterfront" || zone === "commercial";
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
    else if (zone === "hillside" && floors <= 4 && half <= 23)
      kind = area < 60 && h <= 7 && r1 < 0.3 ? "shed" : r3 < 0.3 ? "hip" : "gable";
    else if (flat0) kind = "flat";
    else if (zone === "commercial" && neighbours >= 3 && r1 < 0.4) kind = "flat";
    else if (area < 60 && h <= 7 && r1 < 0.4) kind = "shed";
    else if (floors >= 5 && r1 < (zone === "waterfront" || zone === "commercial" ? 0.55 : 0.22)) kind = "flat";
    else if (reach < half * 1.7 && r2 < 0.7) kind = "hip";
    else if (r3 < 0.18) kind = "hip";
    else kind = "gable";
    if (art?.roof && !shape) kind = art.roof;
    const flat = kind === "flat";
    if (flat) {
      roof.set(flatColors[Math.floor(r4 * flatColors.length)]);
      if (activeFronts && !art) roof.lerp(new T.Color("#c9baa5"), 0.16);
    }
    else if (!slate) roof.offsetHSL(0, 0, (r5 - 0.5) * 0.08);
    // Less terracotta-dominant skyline: some pitched roofs in muted tile/ochre/grey-brown tones (estimated, own stream).
    if (!flat && !slate) {
      const mr = random(hash(item.id + ":roofmix"));
      if (mr() < (activeFronts ? 0.62 : zone === "hillside" ? 0.2 : 0.32))
        roof.set(mutedRoofs[Math.floor(mr() * mutedRoofs.length)]);
    }
    if (art?.roofColor && !flat) roof.set(art.roofColor);
    // Facade style by floors and footprint (low old buildings vs tall apartment blocks); pastel walls more likely uphill.
    const pick = (opts: number[]) => opts[Math.floor(r6 * opts.length)];
    const style =
      art?.style ??
      (zone === "waterfront" && floors >= 3
        ? pick([6, 6, 7, 0, 4, 6, 2, 5])
        : zone === "commercial"
          ? floors <= 2
            ? pick([11, 1, 8, 3])
            : pick([11, 0, 2, 4, 11, 5, 7])
          : zone === "hillside"
            ? floors <= 3
              ? pick([9, 3, 1, 8, 9, 5, 8, 3])
              : pick([0, 3, 9, 4, 8, 0])
            : floors <= 2
              ? pick([1, 1, 5, 3, 3, 0, 8, 9])
              : floors <= 4
                ? area > 400
                  ? pick([2, 2, 0, 4, 7])
                  : pick([0, 3, 4, 5, 1, 0, 8, 6])
                : pick([0, 4, 2, 0, 4, 3, 5, 6, 7]));
    stats.styles[style]++;
    const wr = random(hash(item.id + ":wall")),
      wallPick = wr(),
      wallIndex = Math.floor(wr() * pastelColors.length);
    if (wallPick < (base > 25 ? 0.5 : 0.22)) tint = new T.Color(pastelColors[wallIndex]);
    // Zone palette (estimated): pale waterfront blocks with some dark brown/grey towers, mixed market street, pastel hillside.
    const zoneColor = (list: string[]) => list[Math.floor(q2 * list.length)];
    if (zone === "waterfront")
      tint = new T.Color(
        floors >= 6 && q1 < 0.14
          ? zoneColor(darkColors)
          : q1 < 0.8
            ? zoneColor(waterfrontColors)
            : zoneColor(["#e8d79a", "#e9c7b9", "#d9e4e8"]),
      );
    else if (zone === "commercial" && q1 < 0.5) tint = new T.Color(zoneColor(marketColors));
    else if (zone === "hillside" && q1 < 0.62) tint = new T.Color(zoneColor(hillColors));
    if (art) tint = new T.Color(art.wall);
    // Window rhythm: bay width 3.0-4.5 m per building (seeded).
    const bayW = 3 + 1.5 * q3;
    const seaStyle = [6, 6, 7, 4, 0][Math.floor(q4 * 5)],
      shopStyle = [SHOP, SHOP, 2, 0, 4, 3][Math.floor(q4 * 6)];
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
      facadeTrim = false,
    ) => {
      chunk.roofs.add(a, b, c, color, undefined, Number(facadeTrim));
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
        // Per-edge facade style: blank party wall where a taller-or-similar neighbour shares the edge, shopfront edges
        // on commercial streets, seaward balcony rows on the waterfront, else the building's own style.
        let edgeStyle = style;
        let wallTint = tint;
        const outer = ring === rings[0];
        const cols = Math.max(1, Math.round(len / bayW));
        if (outer && len > 2) {
          const mx = (a[0] + b[0]) / 2,
            mz = (a[1] + b[1]) / 2,
            nx = (outward * (b[1] - a[1])) / len,
            nz = (outward * (a[0] - b[0])) / len;
          const shared = sharedWith(a, b, item.id);
          const edgeBase = Math.min(base, height(...a), height(...b)); // lowest ground along this edge
          let shopfront = false;
          let seaward = false;
          if (shared > 0 && shared >= h - 3) (edgeStyle = BLANK), stats.edges.blank++;
          else if (art?.glass && len > 18) {
            // Shopping centre: long street-facing walls are glass-clad (ribbon windows) under a concrete V-frame top.
            (edgeStyle = 7), (wallTint = new T.Color(art.glass)), stats.edges.own++;
            const yaw = -Math.atan2(b[1] - a[1], b[0] - a[0]),
              n = Math.floor(len / 5.5);
            for (let k = 0; k < n; k++) {
              const t = (k + 0.5) / n;
              temp.position.set(a[0] + (b[0] - a[0]) * t + nx * 0.3, eave, a[1] + (b[1] - a[1]) * t + nz * 0.3);
              temp.scale.set(1, 1, 1);
              temp.rotation.set(0, yaw, 0);
              for (const s of [-1, 1]) {
                local.position.set(s * 1.0, 2.0, 0);
                local.rotation.set(0, 0, -s * 0.5);
                local.scale.set(0.38, 4.3, 0.45);
                furnishings.push({ matrix: compose(temp, local), color: new T.Color("#f1efe8") });
              }
            }
            temp.position.set((a[0] + b[0]) / 2 + nx * 0.3, eave + 3.9, (a[1] + b[1]) / 2 + nz * 0.3);
            temp.scale.set(len, 0.5, 0.55);
            temp.rotation.set(0, yaw, 0);
            temp.updateMatrix();
            furnishings.push({ matrix: temp.matrix.clone(), color: new T.Color("#f1efe8") });
          } else if (art?.ground !== undefined && len > 3 && (shopRoads(mx, mz, 16) < 14 || (art.lane && anyRoads(mx, mz, 10) < 7))) {
            (edgeStyle = art.ground), stats.edges.shop++;
            if (art.sign) {
              // Blank generic sign band above the ground floor (no text, rule 8).
              temp.position.set(mx + nx * 0.15, edgeBase + 3.35, mz + nz * 0.15);
              temp.scale.set(len * 0.9, 0.7, 0.25);
              temp.rotation.set(0, -Math.atan2(b[1] - a[1], b[0] - a[0]), 0);
              temp.updateMatrix();
              furnishings.push({ matrix: temp.matrix.clone(), color: new T.Color(art.sign) });
            }
          }
          else if (zone === "commercial" && len > 3 && shopRoads(mx, mz, 16) < 14) {
            edgeStyle = shopStyle;
            shopfront = true;
            stats.edges.shop++;
          }
          else if (
            zone === "waterfront" &&
            floors >= 3 &&
            len > 3 &&
            coast(mx + nx * 3, mz + nz * 3, 100) < coast(mx - nx * 3, mz - nz * 3, 100) - 1
          ) {
            edgeStyle = seaStyle;
            seaward = true;
            stats.edges.sea++;
          }
          else stats.edges.own++;
          if (!art && !shared && (shopfront || seaward)) {
            const ux = (b[0] - a[0]) / len,
              uz = (b[1] - a[1]) / len,
              detail = random(hash(item.id + ":front:" + i));
            const adjacent = [...nearby(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]), 1.7, item.id)]
              .map(({ item: other }) => {
                const along = other.rings[0].map(([x, z]) => (x - a[0]) * ux + (z - a[1]) * uz);
                const across = other.rings[0].map(([x, z]) => (x - a[0]) * nx + (z - a[1]) * nz);
                return { left: Math.min(...along), right: Math.max(...along), near: Math.min(...across), far: Math.max(...across) };
              });
            const clear = (left: number, right: number, depth: number) =>
              adjacent.every((o) => o.right < left || o.left > right || o.near > depth + 0.1 || o.far < 0);
            // Accessory faces share the existing roof chunk and its inspection owners.
            type Vertex = [number, number, number];
            const point = (s: number, y: number, d: number): Vertex => [a[0] + ux * s + nx * d, y, a[1] + uz * s + nz * d];
            const quad = (p: Vertex, q: Vertex, r: Vertex, s: Vertex, color: T.Color) => {
              roofTri(p, q, r, color, true);
              roofTri(p, r, s, color, true);
            };
            const band = (l: number, r: number, y: number, h: number, d: number, color: T.Color) =>
              quad(point(l, y, d), point(r, y, d), point(r, y + h, d), point(l, y + h, d), color);
            if (floors >= 3 && (edgeStyle === 6 || edgeStyle === 0 || edgeStyle === 4)) {
              const continuous = edgeStyle === 6;
              const spans = continuous ? 1 : cols;
              const slab = tint.clone().lerp(new T.Color("#ddd9cd"), 0.62);
              const guard = new T.Color(detail() < 0.55 ? "#a3a39c" : "#657678");
              const depth = 0.9 + 0.35 * detail();
              for (let k = 0; k < spans; k++) {
                const l = len * (k + (continuous ? 0.04 : edgeStyle === 4 ? 0.44 : 0.39)) / spans,
                  r = len * (k + 0.96) / spans;
                if (!clear(l, r, depth)) continue;
                const t = (l + r) / (2 * len),
                  bottom = ya + (yb - ya) * t,
                  belowBase = (base - bottom) / 3.1,
                  floorHeight = (eave - bottom) / (floors + belowBase);
                for (let floor = 1; floor < floors; floor++) {
                  // Sit just beneath the window openings in the corresponding facade tile.
                  const y = bottom + (floor + 0.22 + belowBase) * floorHeight;
                  if (y < Math.max(ya, yb) + 2.6 || y > eave - 0.85) continue;
                  quad(point(l, y, 0), point(r, y, 0), point(r, y, depth), point(l, y, depth), slab);
                  quad(point(l, y - 0.23, depth), point(r, y - 0.23, depth), point(r, y - 0.23, 0), point(l, y - 0.23, 0), slab);
                  band(l, r, y - 0.23, 0.23, depth, slab);
                  for (const s of [l, r])
                    quad(point(s, y - 0.23, 0), point(s, y - 0.23, depth), point(s, y, depth), point(s, y, 0), slab);
                  band(l, r, y + 0.08, 0.46, depth - 0.06, guard);
                  band(l, r, y + 0.54, 0.09, depth - 0.06, slab);
                }
              }
            }
            const streetward = shopRoads(mx + nx * 2.5, mz + nz * 2.5, 16) < shopRoads(mx - nx * 2.5, mz - nz * 2.5, 16);
            if (streetward && h > 3.2) {
              const cream = new T.Color("#e9deca");
              for (let k = 0; k < cols; k++) {
                if (detail() < 0.28) continue;
                const l = len * (k + 0.07 + 0.08 * detail()) / cols,
                  r = len * (k + 0.93) / cols,
                  depth = 0.8 + 0.55 * detail(),
                  front = Math.max(base, height(...a), height(...b)) + 2.45;
                if (front + 0.48 >= eave || !clear(l, r, depth)) continue;
                const cloth = new T.Color(AWNING_COLORS[Math.floor(detail() * AWNING_COLORS.length)]);
                const stripes = detail() < 0.36 ? 5 : 1;
                for (let j = 0; j < stripes; j++) {
                  const start = l + (r - l) * j / stripes,
                    end = l + (r - l) * (j + 1) / stripes,
                    color = j % 2 ? cream : cloth;
                  quad(point(start, front + 0.48, 0), point(end, front + 0.48, 0), point(end, front, depth), point(start, front, depth), color);
                  band(start, end, front - 0.16, 0.16, depth, color);
                }
              }
            }
          }
          // Occasional wall-mounted AC units (instanced boxes, estimated positions); none on blank walls.
          if (edgeStyle !== BLANK && len > 5 && floors >= 2) {
            const fr = random(hash(item.id + ":facade:" + i));
            if (fr() < 0.4) {
              const n = 1 + Math.floor(fr() * 2);
              for (let k = 0; k < n; k++) {
                const t = 0.15 + 0.7 * fr(),
                  fl = 1 + Math.floor(fr() * (floors - 1));
                temp.position.set(a[0] + (b[0] - a[0]) * t + nx * 0.2, edgeBase + fl * 3.1 + 0.9, a[1] + (b[1] - a[1]) * t + nz * 0.2);
                temp.scale.set(0.7, 0.5, 0.4);
                temp.rotation.set(0, -Math.atan2(b[1] - a[1], b[0] - a[0]), 0);
                temp.updateMatrix();
                furnishings.push({
                  matrix: temp.matrix.clone(),
                  color: new T.Color(fr() < 0.7 ? "#e3e6e3" : "#c9cdca"),
                });
              }
            }
          }
        }
        const u0: Point = [0, (ya - base) / 3.1],
          u1: Point = [cols, (yb - base) / 3.1];
        // `lit` packs floors * 16 + style (integer part, floors for the under-eave shading) and the night occupancy.
        chunk.walls.add(va, ea, eb, wallTint, [u0, [0, floors], [cols, floors]], floors * 16 + edgeStyle + lit);
        chunk.walls.add(va, eb, vb, wallTint, [u0, [cols, floors], u1], floors * 16 + edgeStyle + lit);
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
  return { group, roofDetails, walls, zones, stats };
}
