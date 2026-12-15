export const mainRoadKinds = new Set([
  "primary", "secondary", "trunk", "tertiary", "motorway",
]);

// Vertical offset of the asphalt surface above the terrain and any road profile lift.
export const asphaltOffset = (kind: string) => mainRoadKinds.has(kind) ? 0.56 : 0.43;
