import type { Building } from "./geography";

// Hand art direction for the Saat Kulesi / İskele square buildings (docs/PROJECT_DECISIONS.md D2/D8). Footprints and
// data heights stay as mapped; only the wall colour, roof form/colour, ground-floor style and a few facade accents
// are overridden. Everything here is ESTIMATED detail informed by owner-supplied reference photographs (appearance
// only): the way ids are matched to the photographs by geometry (scripts/square_context.py) and no exact match is
// claimed. No brand names, logos or sign text: sign bands are blank generic colours (rule 8).

export const LANDMARK_BUILDING_TEXT = {
  artDirection: "Facade and roof colours: estimated art direction from owner-supplied reference photographs, not mapped",
  shoppingCentre: "Shopping centre (glass-clad wall and concrete frame top: estimated detail)",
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
};

const cream = "#e9dcc0",
  ochre = "#d9b46c",
  tile = "#b4573a",
  tileDark = "#9c4a33";

const strip: LandmarkBuilding = { wall: ochre, roof: "hip", roofColor: tile, style: 8, ground: 11, sign: "#a8402f" };
const apartments: LandmarkBuilding = { wall: cream, roof: "hip", roofColor: tileDark, style: 6, ground: 11, sign: "#6f7d86" };

export const LANDMARK_BUILDINGS: Record<string, LandmarkBuilding> = {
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
