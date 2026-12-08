import type { Terrain, Vectors } from "./geography";

async function load<T>(file: string): Promise<T> {
  const response = await fetch(import.meta.env.BASE_URL + "data/" + file);
  if (!response.ok)
    throw new Error("Could not load " + file + " (" + response.status + ")");
  return response.json();
}

export const dataset = Promise.all([
  load<Vectors>("vectors.json"),
  load<Terrain>("terrain.json"),
]);
