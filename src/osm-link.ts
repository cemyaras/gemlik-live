/** Split footprint suffixes share the same source object. */
export function osmObjectUrl(source: string, id: string) {
  if (source !== "OpenStreetMap") return undefined;
  const match = /^([nwr])([1-9]\d*)(?:\/\d+)?$/.exec(id);
  if (!match) return undefined;
  const kind = match[1] === "n" ? "node" : match[1] === "w" ? "way" : "relation";
  return `https://www.openstreetmap.org/${kind}/${match[2]}`;
}
