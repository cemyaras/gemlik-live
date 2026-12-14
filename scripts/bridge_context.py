#!/usr/bin/env python3
"""Summarize grade separation and surface waterways in the active OSM extract."""

from collections import defaultdict
from pathlib import Path
from xml.etree import ElementTree

from pyproj import Transformer
from shapely import transform
from shapely.geometry import LineString, Point, box

BBOX = (29.1481, 40.4195, 29.1755, 40.4355)
ORIGIN = (29.154, 40.431)
CACHE = Path(__file__).resolve().parents[1] / "data/raw/vectors"
TAGS = ("highway", "railway", "waterway", "bridge", "tunnel", "layer", "ref", "name")


def main():
    root = ElementTree.parse(CACHE / (",".join(map(str, BBOX)) + ".osm"))
    boundary = box(*BBOX)
    proj = Transformer.from_crs(4326, 32635, always_xy=True)
    east, north = proj.transform(*ORIGIN)

    def local(lon, lat):
        x, y = proj.transform(lon, lat)
        return x - east, north - y

    points = {n.attrib["id"]: (float(n.attrib["lon"]), float(n.attrib["lat"]))
              for n in root.findall("node")}
    ways, node_ways = {}, defaultdict(set)
    for way in root.findall("way"):
        tags = {t.attrib["k"]: t.attrib["v"] for t in way.findall("tag")}
        if not any(key in tags for key in (*TAGS[:3], "bridge", "tunnel", "layer")):
            continue
        if tags.get("area") == "yes" or tags.get("highway") in {"construction", "proposed"}:
            continue
        refs = [nd.attrib["ref"] for nd in way.findall("nd")]
        if len(refs) < 2 or not all(ref in points for ref in refs):
            continue
        line = LineString([points[ref] for ref in refs])
        clipped = line.intersection(boundary)
        if not clipped.length:
            continue
        geom = transform(clipped, local, interleaved=False)
        key = "w" + way.attrib["id"]
        ways[key] = tags, refs, geom, not boundary.covers(line)
        for ref in set(refs):
            node_ways[ref].add(key)

    def coords(point):
        return tuple(round(v, 2) for v in point.coords[0])

    for key, (tags, refs, geom, clipped) in sorted(ways.items()):
        if not any(tag in tags for tag in ("bridge", "tunnel", "layer", "waterway")):
            continue
        print(key, {tag: tags[tag] for tag in TAGS if tag in tags},
              f"length={geom.length:.2f}", f"focus={coords(geom.interpolate(.5, normalized=True))}",
              f"bbox_clipped={clipped}")
        for endpoint in (refs[0], refs[-1]):
            if boundary.covers(Point(points[endpoint])):
                links = {other: {t: ways[other][0][t] for t in TAGS[:7] if t in ways[other][0]}
                         for other in sorted(node_ways[endpoint] - {key})}
                print("  endpoint", endpoint, links)
        if tags.get("bridge", "no") == "no":
            continue
        for other, (other_tags, other_refs, other_geom, _) in sorted(ways.items()):
            if key == other or set(refs) & set(other_refs):
                continue
            if other_tags.get("area") == "yes":
                continue
            cross = geom.intersection(other_geom)
            if not cross.is_empty:
                location = cross.representative_point()
                print("  crossing", other,
                      {t: other_tags[t] for t in TAGS if t in other_tags},
                      coords(location), f"station={geom.project(location):.2f}")


if __name__ == "__main__":
    main()
