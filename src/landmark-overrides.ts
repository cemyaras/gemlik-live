type MosqueAppearance = {
  domeColor: string;
  facetedShaftChance: number;
  brickDrum?: { color: string; minHeight: number; heightScale: number; radiusScale: number };
};

type LandmarkOverride = {
  kind?: "mosque" | "building";
  mosque?: MosqueAppearance;
  handModelled?: true;
};

// OSM way IDs. These colours and forms preserve the existing artistic treatment.
// The building=yes exception was mapped as a Muslim place of worship.
// Gemlik Cemevi's building=mosque tag would otherwise give it a procedural minaret.
const overrides: ReadonlyMap<string, LandmarkOverride> = new Map([
  ["w317347366", { mosque: { domeColor: "#8e9996", facetedShaftChance: 0.1 } }],
  ["w393247750", { mosque: { domeColor: "#6f7a80", facetedShaftChance: 0.9 } }],
  ["w458084789", { mosque: { domeColor: "#6fa08e", facetedShaftChance: 0.1 } }],
  ["w749755666", { mosque: { domeColor: "#8e9996", facetedShaftChance: 0.9 } }],
  ["w1378078003", { kind: "mosque", mosque: { domeColor: "#6f7a80", facetedShaftChance: 0.1 } }],
  ["w1378078950", { kind: "building" }],
  ["w1378080523", {
    handModelled: true,
    mosque: {
      domeColor: "#8d979c",
      facetedShaftChance: 0.9,
      brickDrum: { color: "#9c4630", minHeight: 3.4, heightScale: 0.95, radiusScale: 1.14 },
    },
  }],
  ["w1378079330", { handModelled: true }], // Shopping centre
  ["w1378077445", { handModelled: true }], // Kapalı Çarşı
]);

export const landmarkOverride = (id: string) => overrides.get(id.split("/")[0]);
