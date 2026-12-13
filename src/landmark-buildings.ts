import { hash, random } from "./geography";
import type { Building } from "./geography";

// Hand art direction for the Saat Kulesi / İskele square buildings (docs/PROJECT_DECISIONS.md D2/D8). Footprints and
// data heights stay as mapped; only the wall colour, roof form/colour, ground-floor style and a few facade accents
// are overridden. Everything here is ESTIMATED detail informed by owner-supplied reference photographs (appearance
// only): the way ids are matched to the photographs by geometry (scripts/square_context.py) and no exact match is
// claimed. No brand names, logos or sign text: sign bands are blank generic colours (rule 8).

export const LANDMARK_BUILDING_TEXT = {
  artDirection: "Facade and roof colours: estimated art direction from owner-supplied reference photographs, not mapped",
  shoppingCentre: "Shopping centre (glass-clad wall and concrete frame top: estimated detail)",
  domedMosque: "Salmon-pink walls, brick drum and grey lead dome: estimated look from owner-supplied reference photographs, not mapped",
  marketHall: "Covered market (Kapalı Çarşı): footprint mapped, identified by its OSM name; barrel-vault roof and ribs are estimated detail",
  muralWall: "Blank gable wall with a generic abstract mural panel (no text): estimated detail",
  waterfrontRow: "Waterfront apartment row: wall colour, balconies, awnings, roof form and roof tanks are estimated art direction, not mapped",
  waterfrontCafe: "Waterfront cafe (green-roofed pavilion): footprint mapped, use and look are estimated detail",
};

export type LandmarkBuilding = {
  wall: string;
  roof?: "flat" | "hip" | "gable";
  roofColor?: string;
  /** Facade atlas style for the upper floors (see STYLES in buildings.ts). */
  style?: number;
  /** Facade atlas style used on edges that face a street. */
  ground?: number;
  /** Blank generic sign band colour above the ground floor of street edges. */
  sign?: string;
  /** Teal-green glass-clad long walls with a white concrete V-frame along the roof edge (the shopping centre). */
  glass?: string;
  /** Apply `ground` (shopfront) to every edge that faces a mapped lane, not only edges on commercial streets. */
  lane?: boolean;
  /** Extra instanced detail added by market.ts (eaves, oriels, awnings, mural panel, market-hall vaults). */
  detail?: "house" | "oriel" | "mural" | "hall" | "front";
};

const cream = "#e9dcc0",
  ochre = "#d9b46c",
  tile = "#b4573a",
  tileDark = "#9c4a33";

const strip: LandmarkBuilding = { wall: ochre, roof: "hip", roofColor: tile, style: 8, ground: 11, sign: "#a8402f" };
const apartments: LandmarkBuilding = { wall: cream, roof: "hip", roofColor: tileDark, style: 6, ground: 11, sign: "#6f7d86" };

// Old market lanes (Balık Pazarı Camii / Şht. İdris Büyükdönmez Cd. / Avukat Özgür Aksoy Cd.): ids chosen by footprint
// size, mapped height class and distance to the lanes (scripts/market_context.py), not matched to a specific photograph.
// Traditional two-storey timber-frame-style houses: ochre / tan plaster, dark brown frames, deep eaves, stone plinth.
const house: LandmarkBuilding = {
  wall: "#d8b27a", roof: "hip", roofColor: "#a8553d", style: 12, ground: 12, lane: true, detail: "house",
};
// Four-to-five-storey blocks with timber-clad oriel / balcony bays over shop ground floors.
const oriel: LandmarkBuilding = {
  wall: "#efe6d2", roof: "hip", roofColor: "#8a5a45", style: 13, ground: 11, sign: "#4d6b8a", lane: true, detail: "oriel",
};
const lane = (b: LandmarkBuilding): LandmarkBuilding => ({ ...b, lane: true });
const MARKET_BUILDINGS: Record<string, LandmarkBuilding> = {
  // Houses: near the mosque and along both lanes.
  w1378080580: house,
  w1378080576: { ...house, wall: "#cfa874" },
  w1378080585: { ...house, wall: "#dcbf8e", roofColor: "#9c4a33" },
  w1378080349: { ...house, wall: "#cfa874", roofColor: "#9c4a33" },
  w1378080819: house,
  w1378080844: { ...house, wall: "#dcbf8e" },
  w1378080217: { ...house, wall: "#d2a86a" },
  w1378080262: { ...house, wall: "#cfa874" },
  w1378080733: { ...house, wall: "#dcbf8e", roofColor: "#9c4a33" },
  // Oriel blocks.
  w1378080444: oriel,
  w1378080504: { ...oriel, wall: "#e6d9bf", roof: "flat", sign: "#a8402f" },
  w1378080735: { ...oriel, wall: "#f2efe6", sign: "#2f6b8a" },
  w1378080761: { ...oriel, wall: "#e9dcc0", sign: "#5b7a52" },
  w1378080728: { ...oriel, wall: "#dccfb4", roof: "flat", sign: "#8a5a45" },
  w1378080351: { ...oriel, wall: "#f2efe6", sign: "#a8402f" },
  w1378080320: { ...oriel, wall: "#e6d9bf", sign: "#4d6b8a" },
  w1378080239: { ...oriel, wall: "#f2efe6", roof: "flat", sign: "#6f7d86" },
  w1378080195: { ...oriel, wall: "#e9dcc0", sign: "#2f6b8a" },
  w1378080178: { ...oriel, wall: "#dccfb4", sign: "#a8402f" },
  w1378080867: { ...oriel, wall: "#f2efe6", roof: "flat", sign: "#5b7a52" },
  w1378080459: { ...oriel, wall: "#e6d9bf", sign: "#4d6b8a" },
  w1378080123: { ...oriel, wall: "#e9dcc0", sign: "#8a5a45" },
  // Cream / pink-grey apartment blocks with balcony rows.
  w1378080480: { wall: "#e0b8aa", roof: "hip", roofColor: "#8c8a85", style: 8, ground: 11, sign: "#6f7d86", lane: true },
  w1378080539: lane(apartments),
  w1378080418: lane({ ...apartments, wall: "#ecdcc4" }),
  w1378080345: lane(apartments),
  w1378080160: lane({ ...apartments, wall: "#ecdcc4" }),
  // Terracotta-pink / grey five-storey blocks beside the domed building.
  w1378080782: { wall: "#d29a86", roof: "flat", style: 0, ground: 11, sign: "#6f7d86", lane: true, detail: "oriel" },
  w1378080998: { wall: "#bfb8ae", roof: "flat", style: 4, ground: 11, sign: "#a8402f", lane: true, detail: "oriel" },
  // Pink-salmon neighbour with a pale cornice (civic / religious looking building in the owner photographs).
  w1378080582: { wall: "#dba79a", roof: "gable", roofColor: "#8c8a85", style: 5, ground: 11, lane: true },
  // Big blank gable wall with a generic abstract mural panel (no text).
  w1378080531: { wall: "#d8c9a8", roof: "gable", roofColor: "#8a5a45", style: 10, ground: 11, sign: "#6f7d86", lane: true, detail: "mural" },
  // Balık Pazarı Camii: salmon-pink walls, terracotta tile roof; the brick drum and lead dome are in landmarks.ts.
  w1378080523: { wall: "#dba08c", roof: "hip", roofColor: "#b4573a", style: 3 },
  // Kapalı Çarşı (OSM name on w1378077445): mapped footprint; flat roof with estimated barrel-vault ribs (market.ts).
  w1378077445: { wall: "#dcd0b4", roof: "flat", roofColor: "#8f8c85", style: 8, ground: 11, sign: "#4a6f8a", lane: true, detail: "hall" },
};

// Waterfront strip (Atatürk Kordonu / Dr. Ziya Kaya Blv., the pier root and the south promenade): blocks within ~60 m
// of the coast that face the sea across a quay road, picked by geometry with scripts/waterfront_context.py (ids,
// heights and bearings only; no match with any photographed building is claimed). 4-6 storeys, cream / pale-yellow /
// grey / pale-pink walls, a few darker blocks, balcony rows (style 6 mostly), cluttered shop ground floors with blank
// sign bands, terracotta hips or flat terraces (tanks, dishes and balcony slabs / awnings come from waterfront.ts).
const WATERFRONT_WALLS = ["#e9dcc0", "#e8dbb4", "#d8d4c8", "#e3cec1", "#d3dada", "#f2ebdf"];
const WATERFRONT_DARK = ["#a39a8e", "#8f8a85", "#b09a86"];
const WATERFRONT_ROOFS = ["#aa644d", "#b3785e", "#8e8174", "#a18d7a", "#9c5542"];
const WATERFRONT_SIGNS = ["#6f7d86", "#a8402f", "#4d6b8a", "#5b7a52", "#8a5a45", "#2f6b8a"];
const waterfront = (id: string): LandmarkBuilding => {
  const r = random(hash(id + ":waterfront")),
    pick = <T>(l: T[]) => l[Math.floor(r() * l.length)];
  const dark = r() < 0.17,
    flat = r() < 0.45;
  return {
    wall: dark ? pick(WATERFRONT_DARK) : pick(WATERFRONT_WALLS),
    roof: flat ? "flat" : "hip",
    roofColor: pick(WATERFRONT_ROOFS),
    style: pick([6, 6, 6, 8, 0, 4, 6, 7]),
    ground: 11,
    sign: pick(WATERFRONT_SIGNS),
    lane: true,
    detail: "front",
  };
};
const WATERFRONT_IDS = [
  // Atatürk Kordonu Blvd. / Dr. Ziya Kaya Blv. row facing the quay promenade (north to south), then the pier-root block.
  "w1378081187", "w1378081078", "w1378080831", "w1378080337", "w1378080095", "w1378080019", "w1378079946",
  "w1378079734", "w1378079647", "w1217216679",
  // South promenade row (beach end side of the study area).
  "w1378077555", "w1378077462", "w1378077368", "w1378077220", "w1378077287", "w1378076986", "w1378076886",
  "w1378076768", "w1378076641", "w1378076528", "w1378076069", "6013a014-62ad-474e-9397-dc089727fa35",
];
const WATERFRONT_BUILDINGS: Record<string, LandmarkBuilding> = Object.fromEntries(WATERFRONT_IDS.map((id) => [id, waterfront(id)]));
// Low wide building at the south quay (unnamed in the data): estimated as a flat-roofed terminal / market hall look.
WATERFRONT_BUILDINGS["w1217216669"] = { wall: "#d6d2c6", roof: "flat", roofColor: "#8f8c85", style: 7, ground: 11, sign: "#4d6b8a", lane: true };
// The small building on the quay edge (7 m from the coast): a cafe pavilion with a green hip roof.
WATERFRONT_BUILDINGS["84eeb7c3-4583-4bad-81ec-08a67e827835"] = {
  wall: "#efe6d2", roof: "hip", roofColor: "#4f7a4a", style: 11, ground: 11, sign: "#5b7a52", lane: true,
};

export const LANDMARK_BUILDINGS: Record<string, LandmarkBuilding> = {
  ...WATERFRONT_BUILDINGS,
  ...MARKET_BUILDINGS,
  // Shopping centre north of the tower (OSM name only; shown as a generic "shopping centre").
  w1378079330: { wall: cream, roof: "flat", style: 7, ground: 11, sign: "#8d948f", glass: "#3b8a82" },
  // Dense small strip west of the tower: ochre / cream two-three storey old buildings, terracotta hips, red awnings.
  w1378078822: strip,
  w1378078853: { ...strip, wall: cream },
  w1378078777: strip,
  w1378078873: { ...strip, wall: cream },
  w1378078789: strip,
  w1378078803: { ...strip, wall: cream },
  w1378078910: strip,
  w1378078793: { ...strip, wall: cream },
  // East (Dere Sk. side).
  w1378078880: { ...apartments, wall: "#e4cf9c" },
  w1378078916: { ...strip, wall: "#e4cf9c" },
  // South (İstiklal Cd. side): cream apartment blocks with balconies.
  w1378078410: apartments,
  w1378078449: apartments,
  w1378078380: { ...apartments, wall: "#ecdcc4" },
  w1378078346: apartments,
  w1378078234: { ...apartments, wall: "#ecdcc4" },
  w1378078481: { ...strip, wall: cream },
};

export const landmarkBuilding = (item: Building): LandmarkBuilding | undefined =>
  LANDMARK_BUILDINGS[item.id.split("/")[0]];
