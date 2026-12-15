"""Focused tests for mapped grade separation and footprint cleanup."""

from copy import deepcopy
import importlib.util
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from xml.etree import ElementTree as ET

HAS_GIS = all(importlib.util.find_spec(package) for package in ("pyproj", "shapely"))
if HAS_GIS:
    from pyproj import Transformer
    from shapely.geometry import Polygon, box, mapping

    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from pipeline import prepare, vectors


@unittest.skipUnless(HAS_GIS, "requires the pipeline virtual environment")
class VectorCleanupTest(unittest.TestCase):
    def test_footprint_policy(self):
        boundary = box(0, 0, 20, 20).boundary
        cases = [
            (box(0, 0, 0.02, 0.02), "degenerate"),
            (box(0, 5, 0.6, 15), "boundarySliver"),
            (box(2, 5, 2.6, 8), "tinyThin"),
            (box(2, 5, 3.5, 6.5), None),
            (box(0, 5, 3, 9), None),
        ]
        for geometry, expected in cases:
            with self.subTest(footprint=geometry):
                self.assertEqual(vectors.footprint_cleanup_reason(geometry, boundary), expected)

    def test_ingestion_preserves_mapped_grade_and_blocks_overture_reinsertion(self):
        doc = ET.Element("osm")
        project = Transformer.from_crs(4326, 32635, always_xy=True)
        ox, oy = project.transform(*vectors.ORIGIN)

        def add_way(key, points, tags):
            way = ET.SubElement(doc, "way", id=key)
            for i, (x, z) in enumerate(points):
                node_id = f"{key}0{i}"
                if i == len(points) - 1 and points[0] == points[-1]:
                    node_id = f"{key}00"
                else:
                    lon, lat = project.transform(ox + x, oy - z, direction="INVERSE")
                    ET.SubElement(doc, "node", id=node_id, lon=str(lon), lat=str(lat))
                ET.SubElement(way, "nd", ref=node_id)
            for tag, value in tags.items():
                ET.SubElement(way, "tag", k=tag, v=value)

        def overture_record(key, x0, x1, upstream=None, *, z0=0, z1=2):
            corners = [project.transform(ox + x, oy - z, direction="INVERSE")
                       for x, z in ((x0, z0), (x1, z0), (x1, z1), (x0, z1))]
            sources = [{"dataset": "OpenStreetMap", "record_id": upstream}] if upstream else []
            return dict(id=key, geometry=mapping(Polygon(corners)), properties={"sources": sources})

        add_way("1", [(0, 0), (0.6, 0), (0.6, 2), (0, 2), (0, 0)], {"building": "yes"})
        add_way("2", [(5, 0), (6.5, 0), (6.5, 2), (5, 2), (5, 0)], {"building": "school"})
        add_way("3", [(0, -10), (5, -10)], {
            "highway": "secondary", "bridge": "viaduct", "layer": "+1",
            "junction": "roundabout", "motor_vehicle": "no", "access": "private", "foot": "yes",
            "lanes": "2", "surface": "asphalt", "maxspeed": "30", "sidewalk:left": "yes",
        })
        crossing = doc.find("node[@id='301']")
        ET.SubElement(crossing, "tag", k="highway", v="crossing")
        ET.SubElement(crossing, "tag", k="crossing", v="marked")
        add_way("4", [(2, -12), (2, -5)], {"waterway": "ditch", "tunnel": "culvert", "layer": "-1", "width": "4 ft"})
        add_way("5", [(12, -12), (14, -12), (14, -10), (12, -12)], {"waterway": "canal", "natural": "water"})
        add_way("6", [(12, -10), (13, -11)], {"waterway": "canal", "width": "0", "layer": "unmapped"})
        add_way("7", [(20, 0), (26, 0), (26, 6), (20, 6), (20, 0)], {
            "highway": "pedestrian", "area": "yes", "access": "no", "foot": "yes",
        })
        records = [overture_record("known-duplicate", 10, 12, "w1@1"),
                   overture_record("overlap-duplicate", 0, 0.65),
                   overture_record("larger-building", -9.85, 0.15, z1=20),
                   overture_record("matched", 5, 6.5, "w2@1")]
        with TemporaryDirectory() as cache, patch.object(vectors, "read_map", return_value=[doc]), \
                patch.object(vectors, "overture", return_value=records), patch.object(vectors, "waters", return_value=[]):
            result = vectors.prepare(vectors.DEFAULT_BBOX, Path(cache), vectors.RELEASE)
        vectors.validate(result)
        self.assertEqual([b["id"] for b in result["buildings"]], ["w2", "larger-building"])
        self.assertEqual(result["buildings"][0]["overtureId"], "matched")
        self.assertEqual(result["buildings"][0]["buildingType"], "school")
        self.assertNotIn("buildingType", result["buildings"][1])
        self.assertEqual(result["meta"]["footprintCleanup"]["overtureSuppressed"], 2)
        self.assertEqual(result["meta"]["footprintCleanup"]["removedBySource"]["OpenStreetMap"]["tinyThin"], 1)
        self.assertEqual(result["roads"][0]["id"], "w3/0")
        self.assertEqual(result["roads"][0]["bridge"], "viaduct")
        self.assertEqual(result["roads"][0]["layer"], 1)
        road = result["roads"][0]
        self.assertEqual((road["oneway"], road["access"], road["generalAccess"], road["foot"]),
                         ("yes", "no", "private", "yes"))
        self.assertEqual((road["lanes"], road["surface"], road["maxspeed"], road["sidewalk:left"]),
                         ("2", "asphalt", "30", "yes"))
        self.assertEqual(road["crossings"], [{"id": "n301", "point": [5, -10], "crossing": "marked"}])
        culvert, canal = result["waterways"]
        self.assertEqual((culvert["id"], culvert["tunnel"], culvert["layer"]), ("w4/0", "culvert", -1))
        self.assertAlmostEqual(culvert["width"], 1.2192)
        self.assertEqual(canal, {"id": "w6/0", "kind": "canal", "path": [[12, -10], [13, -11]]})
        self.assertEqual(result["areas"][0]["id"], "w5")
        plaza = result["areas"][1]
        self.assertEqual((plaza["kind"], plaza["generalAccess"], plaza["foot"]), ("pedestrian", "no", "yes"))

    def test_explicit_oneway_overrides_mapped_defaults(self):
        for implied in ({"highway": "motorway"}, {"highway": "secondary", "junction": "roundabout"}):
            for tags, expected in ((implied, "yes"), (dict(implied, oneway="no"), "no"),
                                   (dict(implied, oneway="-1"), "-1")):
                with self.subTest(tags=tags):
                    self.assertEqual(vectors.traffic_tags(tags)["oneway"], expected)
        self.assertEqual(vectors.traffic_tags({"highway": "residential"})["oneway"], "no")

    def test_both_validators_reject_bad_grade_waterway_and_cleanup_data(self):
        bbox = list(vectors.DEFAULT_BBOX)
        origin = list(vectors.ORIGIN)
        project = Transformer.from_crs(4326, 32635, always_xy=True)
        terrain = dict(bbox=bbox, crs="EPSG:32635", originUTM=project.transform(*origin),
                       width=2, height=2, x0=0, z0=0, dx=10, dz=10, elevations=[0] * 4)
        clean = dict(
            bbox=bbox, origin=origin, bounds=[0, 0, 10, 10],
            outline=[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]],
            roads=[dict(id="w1/0", path=[[1, 2], [8, 2]], bridge="yes", layer=1)],
            waterways=[dict(id="w2/0", path=[[3, 1], [3, 8]], kind="stream", width=2)],
            buildings=[dict(id="w3", source="OpenStreetMap", height=6, heightSource="mapped",
                            buildingType="school", rings=[[[1, 3], [1, 4], [2, 3], [1, 3]]])],
            areas=[dict(id="w4", kind="pedestrian", rings=[[[5, 3], [5, 4], [6, 3], [5, 3]]])],
            water=[],
            meta=dict(crs="EPSG:32635", footprintCleanup=dict(
                removedBySource={source: dict.fromkeys(vectors.FOOTPRINT_CLEANUP_REASONS, 0)
                                 for source in ("OpenStreetMap", "Overture Maps")},
                overtureSuppressed=0,
            )),
        )
        vectors.validate(clean)
        with TemporaryDirectory() as tmp:
            directory = Path(tmp)
            (directory / "terrain.json").write_text(json.dumps(terrain))
            (directory / "vectors.json").write_text(json.dumps(clean))
            prepare.validate(directory)
            for layer, field, value in [
                ("roads", "bridge", False),
                ("roads", "layer", True),
                ("roads", "layer", 2**53),
                ("roads", "layer", -1.5),
                ("roads", "tunnel", " "),
                ("roads", "lanes", 2),
                ("roads", "crossings", [{"id": "n10", "point": [2, 5]}]),
                ("roads", "crossings", [{"id": "n10", "point": [2, 2], "crossing": False}]),
                ("areas", "generalAccess", True),
                ("buildings", "buildingType", "no"),
                ("buildings", "source", "Overture Maps"),
                ("waterways", "kind", "river"),
                ("waterways", "width", 0),
                ("waterways", "width", float("nan")),
                ("waterways", "width", True),
                ("waterways", "name", 1),
                ("waterways", "path", [[3, 1]]),
                ("waterways", "path", [[3, 1], [3, 1]]),
                ("waterways", "path", [[3, 1], [12, 1]]),
            ]:
                with self.subTest(layer=layer, field=field, value=value):
                    data = deepcopy(clean)
                    data[layer][0][field] = value
                    self.assert_rejected(directory, data)
            data = deepcopy(clean)
            data["waterways"].append(data["waterways"][0])
            self.assert_rejected(directory, data)
            data = deepcopy(clean)
            data["meta"]["footprintCleanup"]["overtureSuppressed"] = -1
            self.assert_rejected(directory, data)
            data = deepcopy(clean)
            del data["waterways"]
            self.assert_rejected(directory, data)

    def assert_rejected(self, directory, data):
        with self.assertRaises(ValueError):
            vectors.validate(data)
        (directory / "vectors.json").write_text(json.dumps(data))
        with self.assertRaises(ValueError):
            prepare.validate(directory)
