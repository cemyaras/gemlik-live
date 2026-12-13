#!/usr/bin/env python3
"""Audit the Yalova road corridor in generated data and optional OSM input."""

import argparse
from collections import Counter
import json
from pathlib import Path
import subprocess
from typing import NamedTuple
from xml.etree import ElementTree

from pyproj import Transformer
from shapely import transform
from shapely.geometry import LineString, Point, box

BBOX = (29.1481, 40.4195, 29.1755, 40.4355)
ORIGIN = (29.154, 40.431)
PINS = {"Hisar": (29.154787, 40.422128), "eastern D575": (29.169130, 40.422615)}
# Shared OSM nodes connect the carriageways, interchange ramps and Hisar approach.
CORRIDOR_JUNCTIONS = (
    ("w23034890", "w35781797"), ("w35781797", "w35781798"),
    ("w35781805", "w35781806"), ("w35781806", "w23034886"),
    ("w23034641", "w23034890"), ("w23034685", "w35781805"),
    ("w23034687", "w23034890"), ("w23034687", "w35781797"),
    ("w23034692", "w23034886"), ("w35781564", "w23034890"),
    ("w1474119602", "w23034890"), ("w600350997", "w23034890"),
    ("w600351001", "w600350997"),
)
HISAR_D575_JUNCTIONS = "w600350997 / w23034890"
CORRIDOR_WAYS = {key for pair in CORRIDOR_JUNCTIONS for key in pair} | {
    "w50454765", "w458032454",
}
LAYERS = ("buildings", "roads", "areas", "water", "trees")
META = (
    "footprintSources", "heightSources", "areaKinds", "overtureMatchedOSM",
    "overtureOverlapSuppressed", "areaM2", "seaM2",
)
LANDMARKS = {"market mosque": "w1378080523", "covered market": "w1378077445",
             "pier": "w77362926", "clock tower": "n11278530111"}


class Road(NamedTuple):
    tags: dict
    nodes: set
    geometry: object
    clipped: bool


def projector(origin):
    transformer = Transformer.from_crs(4326, 32635, always_xy=True)
    east, north = transformer.transform(*origin)

    def local(lon, lat):
        x, y = transformer.transform(lon, lat)
        return x - east, north - y

    return local


def rounded(coords):
    return [round(value, 2) for value in coords]


def raw_roads(path):
    doc = ElementTree.parse(path)
    boundary = box(*BBOX)
    nodes = {"n" + node.get("id"): (float(node.get("lon")), float(node.get("lat")))
             for node in doc.findall("node")}
    inside = {key for key, coords in nodes.items() if boundary.covers(Point(coords))}
    roads = {}
    for way in doc.findall("way"):
        tags = {tag.get("k"): tag.get("v") for tag in way.findall("tag")}
        kind = tags.get("highway")
        if not kind or kind in {"construction", "proposed"} or tags.get("area") == "yes":
            continue
        refs = ["n" + node.get("ref") for node in way.findall("nd")]
        points = [nodes[ref] for ref in refs if ref in nodes]
        if len(points) < 2:
            continue
        line = LineString(points)
        clipped = line.intersection(boundary)
        if clipped.length:
            roads["w" + way.get("id")] = Road(tags, inside.intersection(refs), clipped,
                                               not boundary.covers(line))
    return roads, nodes


def road_report(roads):
    local = projector(ORIGIN)
    lines = {key: transform(road.geometry, local, interleaved=False)
             for key, road in roads.items()}
    mainline = {key for key, road in roads.items()
                if "D575" in road.tags.get("ref", "").split(";")}
    links = {}
    for key, road in roads.items():
        links[key] = sorted(other for other in mainline - {key}
                            if road.nodes & roads[other].nodes)
    selected = mainline | {key for key, connected in links.items() if connected}
    selected |= {key for key, road in roads.items()
                 if any(name in road.tags.get("name", "").casefold()
                        for name in ("yalova", "orhangazi", "orhan gazi"))}
    pins = {}
    for label, coords in PINS.items():
        point = Point(local(*coords))
        distances = sorted((line.distance(point), key) for key, line in lines.items())
        nearest = distances[:4]
        selected.update(key for _, key in nearest)
        pins[label] = {
            "lonLat": coords, "sceneXZ": rounded(point.coords[0]),
            "nearestRoads": {key: round(distance, 2) for distance, key in nearest},
        }
    return {
        "bbox": BBOX, "origin": ORIGIN, "focus": pins,
        "roads": {
            key: {
                "tags": {tag: roads[key].tags[tag]
                         for tag in ("name", "highway", "ref", "bridge", "layer")
                         if tag in roads[key].tags},
                "metresInBbox": round(lines[key].length, 2),
                "clipped": roads[key].clipped, "connectedD575Ways": links[key],
                "boundsLonLat": [round(value, 7) for value in roads[key].geometry.bounds],
            }
            for key in sorted(selected)
        },
    }


def summary(vectors, terrain):
    return {
        "bbox": vectors["bbox"], "origin": vectors["origin"], "bounds": vectors["bounds"],
        "counts": {layer: len(vectors[layer]) for layer in LAYERS},
        **{field: vectors["meta"][field] for field in META},
        "roadWidthSources": dict(Counter(road["widthSource"] for road in vectors["roads"])),
        "terrain": {
            "originUTM": terrain["originUTM"], "grid": [terrain["width"], terrain["height"]],
            "rangeMetres": terrain["rangeMetres"],
            "tiles": {tile["url"]: tile["sha256"] for tile in terrain["tiles"]},
        },
    }


def load_baseline(revision, filename):
    return json.loads(subprocess.check_output(["git", "show", f"{revision}:public/data/{filename}"]))


def connected_vertices(paths):
    """Return vertices and whether all fragments share a connected component."""
    fragments = [{tuple(point) for point in path} for path in paths]
    if not fragments or any(len(fragment) < 2 for fragment in fragments):
        return set(), False
    connected = fragments.pop()
    while fragments:
        touching = [fragment for fragment in fragments if connected & fragment]
        if not touching:
            return connected, False
        connected.update(*touching)
        fragments = [fragment for fragment in fragments if fragment not in touching]
    return connected, True


def generated_report(output, selected_roads, nodes, baseline):
    after = json.loads((output / "vectors.json").read_text())
    terrain = json.loads((output / "terrain.json").read_text())
    ids = {layer: {rec["id"] for rec in after[layer]} for layer in LAYERS}
    generated = {}
    paths = {}
    for road in after["roads"]:
        key = road["id"].split("/")[0]
        generated.setdefault(key, []).append(road["id"])
        paths.setdefault(key, []).append(road["path"])
    retained = {key: sorted(generated.get(key, [])) for key in sorted(selected_roads)}
    geometry = {key: connected_vertices(paths.get(key, [])) for key in CORRIDOR_WAYS}
    junctions = {
        f"{left} / {right}": sorted(geometry[left][0] & geometry[right][0])
        for left, right in CORRIDOR_JUNCTIONS
    }
    local = projector(after["origin"])
    landmarks = {
        label: {"osmID": key, "retained": key in ids["buildings"] | ids["areas"]}
        for label, key in LANDMARKS.items() if label != "clock tower"
    }
    if nodes is not None:
        clock_id = LANDMARKS["clock tower"]
        clock = nodes.get(clock_id)
        landmarks["clock tower"] = {"osmID": clock_id, "rawNodePresent": clock is not None,
                                     "sceneXZ": rounded(local(*clock)) if clock else None}
    report = {
        "dataset": summary(after, terrain),
        "expectedBBox": after["bbox"] == list(BBOX),
        "expectedOrigin": after["origin"] == list(ORIGIN),
        "focusXZ": {name: rounded(local(*coords)) for name, coords in PINS.items()},
        "landmarks": landmarks,
        "missingLandmarks": [
            label for label, details in landmarks.items()
            if not details.get("retained", details.get("rawNodePresent"))
        ],
        "generatedRoadIDs": retained,
        "missingRoadIDs": [key for key, segments in retained.items() if not segments],
        "junctionsXZ": junctions,
        "missingJunctions": [
            pair for pair, vertices in junctions.items()
            if len(vertices) < (2 if pair == HISAR_D575_JUNCTIONS else 1)
        ],
        "disconnectedWays": sorted(key for key, (_, connected) in geometry.items() if not connected),
    }
    if baseline:
        before = load_baseline(baseline, "vectors.json")
        old_ids = {layer: {rec["id"] for rec in before[layer]} for layer in LAYERS}
        report["baselineDataset"] = summary(before, load_baseline(baseline, "terrain.json"))
        report["idCounts"] = {
            layer: {"added": len(ids[layer] - old_ids[layer]),
                    "removed": len(old_ids[layer] - ids[layer])} for layer in LAYERS
        }
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path("public/data"),
                        help="Directory containing generated vectors and terrain")
    parser.add_argument("--osm", type=Path, help="Optional expanded OSM cache file")
    parser.add_argument("--baseline", help="Optional Git revision for a dataset comparison")
    args = parser.parse_args()
    report = {}
    nodes = None
    selected = set(CORRIDOR_WAYS)
    if args.osm:
        roads, nodes = raw_roads(args.osm)
        report["osm"] = road_report(roads)
        selected.update(report["osm"]["roads"])
    generated = generated_report(args.output, selected, nodes, args.baseline)
    report["generated"] = generated
    print(json.dumps(report, indent=2, ensure_ascii=False))
    failures = ("missingLandmarks", "missingRoadIDs", "missingJunctions", "disconnectedWays")
    if any(generated[key] for key in failures) or not (
        generated["expectedBBox"] and generated["expectedOrigin"]
    ):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
