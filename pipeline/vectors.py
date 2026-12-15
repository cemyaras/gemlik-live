"""Prepare mapped Gemlik features from OSM XML and Overture GeoJSON, in local metres."""

import argparse
from collections import Counter
from datetime import datetime, timezone
import hashlib
import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys
import xml.etree.ElementTree as ET

from pyproj import Transformer
from shapely import STRtree, make_valid, transform
from shapely.geometry import box, shape, LineString, Polygon, Point
from shapely.ops import polygonize, unary_union

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_BBOX = (29.1481, 40.4195, 29.1755, 40.4355)
# Fixed WGS84 origin keeps existing scene coordinates independent of extract bounds.
ORIGIN = (29.154, 40.431)
RELEASE = "2026-11-18.0"
# Estimated carriageway widths (m) by OSM highway class. These are project estimates for a
# provenance-labelled placeholder (widthSource "estimated"), not surveyed values: main roads are
# typical two-lane urban widths; residential is one lane plus parking, living_street and service are
# narrower. Further capped per road by building clearance (see calibrate_widths).
WIDTHS = {
    "secondary": 9,
    "primary": 11,
    "tertiary": 7,
    "residential": 4.5,
    "living_street": 3.5,
    "service": 3.8,
    "footway": 2,
    "steps": 1.6,
    "pedestrian": 4,
    "path": 1.5,
    "cycleway": 2.5,
}
DEFAULT_WIDTH = 5.2  # classes not listed above
LINK_SHARE = 0.65  # a *_link slip road is narrower than its parent class
LINK_MIN = 4.0
PATH_KINDS = {"footway", "steps", "pedestrian", "path", "cycleway", "bridleway", "corridor", "track"}
MIN_WIDTH = 2.0  # narrowest plausible street (alley); tighter means the footprints, not the road, are suspect
MIN_PATH_WIDTH = 1.2
MIN_PEDESTRIAN_WIDTH = 2.5  # estimate: pedestrian streets stay at least as wide as a footway (2 m)
MAIN_KINDS = {"primary", "secondary", "tertiary", "trunk", "motorway"}
MIN_MAIN_WIDTH = 4.5  # keeps main streets above residential even where a footprint pinches them
CLEARANCE_MARGIN = 0.2  # m kept between road edge (incl. shoulder) and footprint
SHOULDER_RATIO = 0.1  # shoulder per side as share of width; src/mobility.ts uses min(0.62, width * 0.1)
OSM = "https://api.openstreetmap.org/api/0.6"
WATERWAY_KINDS = ("stream", "ditch", "canal")
SMALL_FOOTPRINT_AREA = 4
FOOTPRINT_INSET = 0.5
FOOTPRINT_BOUNDARY_TOLERANCE = 0.02
FOOTPRINT_CLEANUP_REASONS = ("degenerate", "boundarySliver", "tinyThin")
MAX_SAFE_LAYER = 2**53 - 1
ROAD_TAGS = (
    "lanes", "lanes:forward", "lanes:backward",
    "surface", "maxspeed", "maxspeed:forward", "maxspeed:backward",
    "sidewalk", "sidewalk:both", "sidewalk:left", "sidewalk:right",
    "footway", "crossing", "crossing:markings", "crossing:signals",
)
CROSSING_TAGS = ("crossing", "crossing:markings", "crossing:signals")


def mapped_tags(t, keys):
    return {key: t[key].strip() for key in keys if t.get(key, "").strip()}


def pedestrian_access_tags(t):
    result = mapped_tags(t, ("foot",))
    if t.get("access", "").strip():
        result["generalAccess"] = t["access"].strip()
    return result


def traffic_tags(t):
    implicit_oneway = t.get("junction") == "roundabout" or t["highway"] == "motorway"
    return dict(
        oneway=t.get("oneway", "").strip() or ("yes" if implicit_oneway else "no"),
        access=next((t[key].strip() for key in ("motor_vehicle", "vehicle", "access")
                     if t.get(key, "").strip()), "yes"),
        **pedestrian_access_tags(t),
    )


def fetch_xml(url, path, *, allow_download=True):
    if not path.exists():
        if not allow_download:
            raise FileNotFoundError(f"Missing cached OSM input: {path}")
        tmp = path.with_suffix(".part")
        download = subprocess.run(
            [
                "curl",
                "--fail-with-body",
                "-LsS",
                "--retry",
                "3",
                "--max-time",
                "180",
                url,
                "-o",
                str(tmp),
            ]
        )
        if download.returncode == 22 and tmp.exists():
            details = tmp.read_text(errors="replace").lower()
            if any(
                marker in details
                for marker in ("too many nodes", "too large", "maximum bbox")
            ):
                raise OverflowError("OSM map extract exceeds API limits")
        download.check_returncode()
        ET.parse(tmp)
        tmp.replace(path)
    return ET.parse(path).getroot()


def read_map(bounds, cache, depth=0, *, allow_download=True, record=None):
    key = ",".join(map(str, bounds))
    path = cache / f"{key}.osm"
    try:
        document = fetch_xml(f"{OSM}/map?bbox={key}", path, allow_download=allow_download)
    except (OverflowError, FileNotFoundError) as error:
        if depth >= 8 or (allow_download and isinstance(error, FileNotFoundError)):
            raise
    else:
        if record is not None:
            record(path, document)
        return [document]

    # Match the subdivision used for OSM API size limits when reading cached parts.
    w, s, e, n = bounds
    if e - w > n - s:
        mid = (w + e) / 2
        halves = [(w, s, mid, n), (mid, s, e, n)]
    else:
        mid = (s + n) / 2
        halves = [(w, s, e, mid), (w, mid, e, n)]
    return [
        doc for half in halves
        for doc in read_map(half, cache, depth + 1, allow_download=allow_download, record=record)
    ]


def overture_path(bounds, cache, release):
    key = ",".join(map(str, bounds))
    return cache / f"buildings-{release}-{key}.geojson"


def overture(bounds, cache, release, *, allow_download=True):
    key = ",".join(map(str, bounds))
    path = overture_path(bounds, cache, release)
    if not path.exists():
        if not allow_download:
            raise FileNotFoundError(f"Missing cached Overture input: {path}")
        tmp = path.with_suffix(".part")
        env = os.environ.copy()
        if Path("/etc/ssl/cert.pem").exists():
            env.setdefault("SSL_CERT_FILE", "/etc/ssl/cert.pem")
        subprocess.run(
            [
                str(Path(sys.executable).with_name("overturemaps")),
                "download",
                f"--bbox={key}",
                "-r",
                release,
                "-f",
                "geojson",
                "-t",
                "building",
                "-o",
                str(tmp),
            ],
            env=env,
            check=True,
        )
        json.loads(tmp.read_text())
        tmp.replace(path)
    return json.loads(path.read_text())["features"]


def tags(elem):
    return {t.get("k"): t.get("v") for t in elem.findall("tag")}


def parts(geom, kind):
    if geom.is_empty:
        return
    if geom.geom_type == kind:
        yield geom
    elif hasattr(geom, "geoms"):
        for member in geom.geoms:
            yield from parts(member, kind)


def area_kind(t):
    if t.get("man_made") == "pier":
        return "pier"
    if t.get("highway") == "pedestrian" and t.get("area") == "yes":
        return "pedestrian"
    if t.get("leisure") in ("park", "garden", "playground"):
        return "park"
    if t.get("natural") == "water":
        return "water"
    if (
        t.get("landuse") in ("grass", "meadow", "village_green")
        or t.get("natural") == "grassland"
    ):
        return "grass"
    if t.get("landuse") == "forest" or t.get("natural") == "wood":
        return "wood"
    if t.get("natural") in ("sand", "beach"):
        return "sand"


def waters(bbox, coasts):
    """OSM coastline is directed with sea on the right in geographic coordinates."""
    lines = [
        segment
        for line in coasts
        for segment in parts(line.intersection(bbox), "LineString")
    ]
    if not lines:
        return []
    cells = list(polygonize(unary_union([bbox.boundary, *lines])))
    selected = set()
    for line in lines:
        for (ax, ay), (bx, by) in zip(line.coords, list(line.coords)[1:]):
            dx, dy = bx - ax, by - ay
            length = math.hypot(dx, dy)
            if length == 0:
                continue
            probe = Point(
                (ax + bx) / 2 + dy / length * 1e-8, (ay + by) / 2 - dx / length * 1e-8
            )
            selected.update(i for i, cell in enumerate(cells) if cell.contains(probe))
    if len(cells) == 1 and selected:
        raise ValueError("Coastline failed to divide this AOI. Inspect OSM continuity.")
    return [cells[i] for i in sorted(selected)]


def metres(value):
    match = re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*(m|ft|\')?\s*", str(value or ""))
    if match:
        return float(match[1]) * (0.3048 if match[2] in ("ft", "'") else 1)


def grade_tags(t, *, road=False):
    keys = ("bridge", "tunnel") if road else ("tunnel",)
    grade = {key: t[key].strip() for key in keys if t.get(key, "").strip()}
    layer = t.get("layer", "").strip()
    if re.fullmatch(r"[+-]?[0-9]{1,16}", layer) and abs(int(layer)) <= MAX_SAFE_LAYER:
        grade["layer"] = int(layer)
    return grade


def footprint_cleanup_reason(footprint, boundary):
    if footprint.area < 0.05:
        return "degenerate"
    at_boundary = footprint.distance(boundary) <= FOOTPRINT_BOUNDARY_TOLERANCE
    if (at_boundary or footprint.area < SMALL_FOOTPRINT_AREA) and footprint.buffer(-FOOTPRINT_INSET).is_empty:
        return "boundarySliver" if at_boundary else "tinyThin"


def default_width(kind):
    if kind in WIDTHS:
        return WIDTHS[kind]
    parent = kind[: -len("_link")] if kind.endswith("_link") else None
    if parent in WIDTHS:
        return max(LINK_MIN, round(WIDTHS[parent] * LINK_SHARE, 1))
    return DEFAULT_WIDTH


def calibrate_widths(roads, building_geoms):
    """Cap estimated road widths so road plus shoulder stays clear of footprints.

    Clearance is the smallest distance from the centreline (sampled every ~2 m, ends included) to
    any footprint. The ribbon is symmetric, so width = 2 * (clearance - margin) / (1 + 2 * shoulder
    ratio), never above the class default and never below MIN_WIDTH (MIN_PATH_WIDTH for paths).
    Mapped `width` tags are never changed. Floors keep main streets above residential (see MIN_*).
    """
    if not building_geoms:
        return
    index = STRtree(building_geoms)
    for rec in roads:
        if rec["widthSource"] != "estimated":
            continue
        line = LineString(rec["path"])
        count = max(2, math.ceil(line.length / 2) + 1)
        points = [line.interpolate(i / (count - 1), normalized=True) for i in range(count)]
        _, dist = index.query_nearest(points, return_distance=True, all_matches=False)
        fit = 2 * (float(min(dist)) - CLEARANCE_MARGIN) / (1 + 2 * SHOULDER_RATIO)
        floor = (
            MIN_PEDESTRIAN_WIDTH
            if rec["kind"] == "pedestrian"
            else MIN_PATH_WIDTH
            if rec["kind"] in PATH_KINDS
            else MIN_MAIN_WIDTH
            if rec["kind"] in MAIN_KINDS
            else MIN_WIDTH
        )
        fit = math.floor(fit * 10) / 10  # round down so rounding never reintroduces overlap
        rec["width"] = max(min(rec["width"], floor), min(rec["width"], fit))


def elevation(t, ref):
    height = metres(t.get("height"))
    if height and height > 0:
        return round(height, 2), "mapped"
    floors = metres(t.get("building:levels") or t.get("num_floors"))
    if floors and floors > 0:
        return round(3 * floors, 2), "estimated from mapped floors"
    seed = int.from_bytes(hashlib.sha256(ref.encode()).digest()[:4], "big")
    return 3.1 * (2 + seed % 4), "estimated"


def prepare(bounds, cache, release, *, allow_download=True, record=None):
    w, s, e, n = bounds
    if not (-180 <= w < e <= 180 and -90 <= s < n <= 90):
        raise ValueError("Expected west,south,east,north")
    aoi = box(*bounds)
    transformer = Transformer.from_crs(4326, 32635, always_xy=True)
    ox, oy = transformer.transform(*ORIGIN)

    def local(x, y, z=None):
        east, north = transformer.transform(x, y)
        return east - ox, oy - north

    def metric(geom):
        return transform(geom, local, interleaved=False)

    outline = metric(aoi)

    def within_outline(geom):
        # A geographic bbox edge can curve in UTM, while the scene cuts along straight edges.
        projected = metric(geom)
        return projected if outline.covers(projected) else projected.intersection(outline)

    def path(line):
        return [[round(x, 2), round(z, 2)] for x, z in line.coords]

    def rings(poly):
        return [path(r) for r in [poly.exterior, *poly.interiors]]

    cache.mkdir(parents=True, exist_ok=True)
    nodes, ways, relations = {}, {}, {}

    def ingest(doc):
        for node in doc.findall("node"):
            nodes[node.get("id")] = (
                float(node.get("lon")),
                float(node.get("lat")),
                tags(node),
            )
        for way in doc.findall("way"):
            ways[way.get("id")] = way
        for relation in doc.findall("relation"):
            relations[relation.get("id")] = relation

    for doc in read_map(bounds, cache, allow_download=allow_download, record=record):
        ingest(doc)
    over = overture(bounds, cache, release, allow_download=allow_download)
    if record is not None:
        record(overture_path(bounds, cache, release))
    relevant = [
        r
        for r in relations.values()
        if tags(r).get("type") == "multipolygon"
        and ("building" in tags(r) or area_kind(tags(r)))
    ]
    for rel in relevant:
        if any(
            m.get("type") == "way" and m.get("ref") not in ways
            for m in rel.findall("member")
        ):
            rid = rel.get("id")
            relation_path = cache / f"relation-{rid}.osm"
            document = fetch_xml(f"{OSM}/relation/{rid}/full", relation_path, allow_download=allow_download)
            if record is not None:
                record(relation_path, document)
            ingest(document)

    def wayline(way):
        return LineString([nodes[nd.get("ref")][:2] for nd in way.findall("nd")])

    coast, buildings, building_geoms, roads, waterways, areas, trees = [], [], [], [], [], [], []
    osm_refs = {}
    footprint_boundary = outline.boundary
    removed_by_source = {
        source: dict.fromkeys(FOOTPRINT_CLEANUP_REASONS, 0)
        for source in ("OpenStreetMap", "Overture Maps")
    }
    removed_osm_geoms = []
    removed_osm_refs = set()

    def add_polygon(poly, t, ref, source, provider=None):
        kind = area_kind(t)
        if not t.get("building") and not kind:
            return
        clipped = within_outline(make_valid(poly).intersection(aoi))
        is_building = t.get("building") and t["building"] != "no"
        for i, g in enumerate(parts(clipped, "Polygon")):
            if is_building:
                reason = footprint_cleanup_reason(g, footprint_boundary)
                if reason:
                    removed_by_source[source][reason] += 1
                    if source == "OpenStreetMap":
                        removed_osm_refs.add(ref)
                        removed_osm_geoms.append(g)
                    continue
            elif g.area < 0.05:
                continue
            rec = dict(id=ref if i == 0 else f"{ref}/{i}", rings=rings(g))
            if t.get("name"):
                rec["name"] = t["name"]
            if is_building:
                height, derivation = elevation(t, ref)
                rec.update(
                    height=round(height, 2), heightSource=derivation, source=source
                )
                if provider:
                    rec["provider"] = provider
                if t.get("roof:shape"):
                    rec["roofShape"] = t["roof:shape"]
                if source == "OpenStreetMap":
                    rec.update(buildingType=t["building"])
                osm_refs.setdefault(ref, []).append(len(buildings))
                buildings.append(rec)
                building_geoms.append(g)
            elif kind:
                areas.append(dict(rec, kind=kind, **pedestrian_access_tags(t)) if kind == "pedestrian"
                             else dict(rec, kind=kind))

    owned = set()
    for rel in relevant:
        groups = {"outer": [], "inner": []}
        for m in rel.findall("member"):
            role = m.get("role") or "outer"
            if m.get("type") == "way" and role in groups:
                groups[role].append(wayline(ways[m.get("ref")]))
                owned.add(m.get("ref"))
        outer = unary_union(list(polygonize(groups["outer"])))
        inner = unary_union(list(polygonize(groups["inner"])))
        add_polygon(
            outer.difference(inner), tags(rel), "r" + rel.get("id"), "OpenStreetMap"
        )

    for key, way in ways.items():
        t = tags(way)
        if not t:
            continue
        line = wayline(way)
        ref = "w" + key
        if t.get("natural") == "coastline":
            coast.append(line)
        if line.is_ring and key not in owned:
            add_polygon(Polygon(line), t, ref, "OpenStreetMap")
        if (
            "highway" in t
            and t.get("area") != "yes"
            and t["highway"] not in ("construction", "proposed")
        ):
            width = metres(t.get("width"))
            clipped = within_outline(line.intersection(aoi))
            crossing_nodes = []
            for node_ref in dict.fromkeys(nd.get("ref") for nd in way.findall("nd")):
                lon, lat, node_tags = nodes[node_ref]
                if node_tags.get("highway") == "crossing":
                    point = local(lon, lat)
                    crossing_nodes.append((Point(point), dict(
                        id="n" + node_ref, point=[round(v, 2) for v in point],
                        **mapped_tags(node_tags, CROSSING_TAGS),
                    )))
            for i, g in enumerate(parts(clipped, "LineString")):
                rec = dict(
                    id=f"{ref}/{i}",
                    path=path(g),
                    kind=t["highway"],
                    width=width or default_width(t["highway"]),
                    widthSource="mapped" if width else "estimated",
                    **traffic_tags(t),
                    **mapped_tags(t, ROAD_TAGS),
                    **grade_tags(t, road=True),
                )
                crossings = [crossing for point, crossing in crossing_nodes if g.distance(point) < 1e-6]
                if crossings:
                    rec["crossings"] = crossings
                if t.get("name"):
                    rec["name"] = t["name"]
                roads.append(rec)
        if t.get("waterway") in WATERWAY_KINDS and t.get("area") != "yes" and not (
            line.is_ring and area_kind(t) == "water"
        ):
            width = metres(t.get("width"))
            clipped = within_outline(line.intersection(aoi))
            for i, g in enumerate(parts(clipped, "LineString")):
                points = path(g)
                if all(point == points[0] for point in points):
                    continue
                rec = dict(id=f"{ref}/{i}", path=points, kind=t["waterway"], **grade_tags(t))
                if t.get("name", "").strip():
                    rec["name"] = t["name"]
                if width and math.isfinite(width):
                    rec["width"] = width
                waterways.append(rec)

    for key, (x, y, t) in nodes.items():
        if t.get("natural") == "tree" and aoi.covers(Point(x, y)):
            point = local(x, y)
            if outline.covers(Point(point)):
                trees.append(dict(id="n" + key, point=[round(v, 2) for v in point]))

    # Prefer current OSM geometry. Where an upstream OSM identifier is available,
    # reconcile attributes directly. For other providers reject overlapping footprints.
    index = STRtree(building_geoms)
    removed_index = STRtree(removed_osm_geoms)
    cleanup_suppressed = 0
    suppressed = matched = 0
    for item in over:
        p = item["properties"]
        if p.get("is_underground"):
            continue
        sources = p.get("sources") or []
        osm_ref = next(
            (
                a["record_id"].split("@")[0]
                for a in sources
                if a.get("dataset") == "OpenStreetMap" and a.get("record_id")
            ),
            None,
        )
        if osm_ref in osm_refs:
            matched += 1
            for j in osm_refs[osm_ref]:
                b = buildings[j]
                b["overtureId"] = item["id"]
                if b["heightSource"] == "estimated" and (
                    p.get("height") or p.get("num_floors")
                ):
                    b["height"], b["heightSource"] = elevation(p, item["id"])
                    b["heightProvider"] = "Overture Maps"
            continue
        if osm_ref in removed_osm_refs:
            cleanup_suppressed += 1
            continue
        geo = make_valid(shape(item["geometry"])).intersection(aoi)
        if geo.is_empty:
            continue
        g = within_outline(geo)
        if g.is_empty:
            continue
        if any(
            g.intersection(building_geoms[k]).area
            > 0.1 * min(g.area, building_geoms[k].area)
            for k in index.query(g)
        ):
            suppressed += 1
            continue
        # A rejected footprint has no priority over independent mapped buildings.
        # Without a shared ID, require most of the combined footprint to overlap.
        for k in removed_index.query(g):
            removed = removed_osm_geoms[k]
            overlap = g.intersection(removed).area
            if overlap > 0.5 * (g.area + removed.area - overlap):
                cleanup_suppressed += 1
                break
        else:
            add_polygon(
                geo,
                dict(
                    building="yes",
                    height=p.get("height"),
                    num_floors=p.get("num_floors"),
                    name=(p.get("names") or {}).get("primary"),
                ),
                item["id"],
                "Overture Maps",
                ", ".join(sorted({a["dataset"] for a in sources})),
            )

    calibrate_widths(roads, building_geoms)

    sea = [piece for g in waters(aoi, coast) for piece in parts(within_outline(g), "Polygon")]
    water = [dict(id=f"coast/{i}", rings=rings(g)) for i, g in enumerate(sea)]
    meta = dict(
        crs="EPSG:32635",
        retrieved=datetime.now(timezone.utc).date().isoformat(),
        areaM2=round(outline.area),
        seaM2=round(sum(g.area for g in sea)),
        overtureRelease=release,
        overtureCandidates=len(over),
        overtureMatchedOSM=matched,
        overtureOverlapSuppressed=suppressed,
        footprintSources=dict(Counter(b["source"] for b in buildings)),
        footprintCleanup=dict(removedBySource=removed_by_source, overtureSuppressed=cleanup_suppressed),
        heightSources=dict(Counter(b["heightSource"] for b in buildings)),
        areaKinds=dict(Counter(a["kind"] for a in areas)),
        roads=len(roads),
        attribution="© OpenStreetMap contributors, Overture Maps Foundation and Microsoft. ODbL 1.0.",
    )
    return dict(
        bbox=bounds,
        origin=ORIGIN,
        bounds=[round(v, 2) for v in outline.bounds],
        outline=rings(outline)[0],
        buildings=buildings,
        roads=roads,
        waterways=waterways,
        areas=areas,
        water=water,
        trees=trees,
        meta=meta,
    )


def validate(data):
    """Check the packed result after coordinate rounding, before replacing a previous build."""
    boundary = Polygon(data["outline"]).buffer(0.05)
    cleanup = data["meta"].get("footprintCleanup")
    if not isinstance(cleanup, dict):
        raise ValueError("Missing footprint cleanup counts")
    by_source = cleanup.get("removedBySource")
    if not isinstance(by_source, dict) or set(by_source) != {"OpenStreetMap", "Overture Maps"}:
        raise ValueError("Invalid footprint cleanup sources")
    counts = [cleanup.get("overtureSuppressed")]
    for source_counts in by_source.values():
        if not isinstance(source_counts, dict) or set(source_counts) != set(FOOTPRINT_CLEANUP_REASONS):
            raise ValueError("Invalid footprint cleanup reasons")
        counts.extend(source_counts.values())
    if any(type(count) is not int or count < 0 for count in counts):
        raise ValueError("Invalid footprint cleanup count")
    if not isinstance(data.get("waterways"), list):
        raise ValueError("Missing or invalid waterways list")
    for layer in ("buildings", "roads", "areas", "water", "waterways"):
        ids = set()
        for feature in data[layer]:
            key = feature.get("id")
            if not isinstance(key, str) or not key.strip():
                raise ValueError(f"Missing or invalid {layer} ID")
            if key in ids:
                raise ValueError(f"Duplicate {layer} ID {key}")
            ids.add(key)
            if layer in ("roads", "waterways"):
                points = feature.get("path", [])
                if not isinstance(points, list) or len(points) < 2 or any(
                    not isinstance(point, list) or len(point) != 2 or not all(
                        type(coordinate) in (int, float) and math.isfinite(coordinate) for coordinate in point
                    ) for point in points
                ):
                    raise ValueError(f"Invalid {layer} path {key}")
                geometry = LineString(points)
                string_tags = (
                    ("bridge", "tunnel", "access", "oneway", "generalAccess", "foot", *ROAD_TAGS)
                    if layer == "roads" else ("tunnel", "name")
                )
                for tag in string_tags:
                    if tag in feature and (not isinstance(feature[tag], str) or not feature[tag].strip()):
                        raise ValueError(f"Invalid {layer} {tag} {key}")
                if "layer" in feature and (
                    type(feature["layer"]) is not int or abs(feature["layer"]) > MAX_SAFE_LAYER
                ):
                    raise ValueError(f"Invalid {layer} layer {key}")
                if layer == "waterways":
                    if feature.get("kind") not in WATERWAY_KINDS:
                        raise ValueError(f"Invalid waterway kind {key}")
                    if "width" in feature and (
                        type(feature["width"]) not in (int, float)
                        or not math.isfinite(feature["width"]) or feature["width"] <= 0
                    ):
                        raise ValueError(f"Invalid waterway width {key}")
                if layer == "roads" and "crossings" in feature:
                    crossings = feature["crossings"]
                    if not isinstance(crossings, list) or not crossings:
                        raise ValueError(f"Invalid road crossings {key}")
                    crossing_ids = set()
                    for crossing in crossings:
                        cid = crossing.get("id") if isinstance(crossing, dict) else None
                        if not isinstance(cid, str) or not re.fullmatch(r"n[0-9]+", cid) or cid in crossing_ids:
                            raise ValueError(f"Invalid road crossing ID {key}")
                        crossing_ids.add(cid)
                        point = crossing.get("point")
                        if not isinstance(point, list) or len(point) != 2 or not all(
                            type(v) in (int, float) and math.isfinite(v) for v in point
                        ) or geometry.distance(Point(point)) > 0.05:
                            raise ValueError(f"Invalid road crossing point {key}")
                        for tag in CROSSING_TAGS:
                            if tag in crossing and (not isinstance(crossing[tag], str) or not crossing[tag].strip()):
                                raise ValueError(f"Invalid road crossing {tag} {key}")
            else:
                rings = feature.get("rings", [])
                if not rings or any(len(ring) < 3 for ring in rings):
                    raise ValueError(f"Empty or degenerate {layer} geometry {key}")
                exterior, *holes = rings
                geometry = Polygon(exterior, holes)
                if layer == "buildings" and "buildingType" in feature:
                    value = feature["buildingType"]
                    if feature.get("source") != "OpenStreetMap" or not isinstance(value, str) or not value.strip() or value == "no":
                        raise ValueError(f"Invalid mapped building type {key}")
                if layer == "areas":
                    for tag in ("generalAccess", "foot"):
                        if tag in feature and (not isinstance(feature[tag], str) or not feature[tag].strip()):
                            raise ValueError(f"Invalid area {tag} {key}")
            if (
                geometry.is_empty
                or not geometry.is_valid
                or not boundary.covers(geometry)
            ):
                raise ValueError(f"Invalid or out-of-bounds {layer} geometry {key}")
    if not all(b["source"] and b["height"] > 0 and b["heightSource"] for b in data["buildings"]):
        raise ValueError("Missing building provenance or dimensions")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--bbox", nargs=4, type=float, default=DEFAULT_BBOX)
    cli.add_argument("--release", default=RELEASE)
    cli.add_argument("--cache", type=Path, default=ROOT / "data/raw/vectors")
    cli.add_argument("--output", type=Path, default=ROOT / "public/data/vectors.json")
    args = cli.parse_args()
    data = prepare(args.bbox, args.cache, args.release)
    validate(data)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    tmp = args.output.with_suffix(".tmp")
    tmp.write_text(
        json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    )
    tmp.replace(args.output)
    print(json.dumps(data["meta"], indent=2))
