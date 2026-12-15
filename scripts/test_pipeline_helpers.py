"""Deterministic unit tests for vector input parsing and coastline orientation."""

import importlib.util
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

HAS_GIS = all(importlib.util.find_spec(package) for package in ("pyproj", "shapely"))
if HAS_GIS:
    from shapely.geometry import LineString, Point, box

    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from pipeline import prepare, vectors
    from pipeline.vectors import elevation, metres, waters


@unittest.skipUnless(HAS_GIS, "requires the pipeline virtual environment")
class PipelineHelpersTest(unittest.TestCase):
    def test_metres_parses_numbers_and_supported_units(self):
        for value, expected in [(" 2.5 m ", 2.5), (6, 6), ("10 ft", 3.048), ("10'", 3.048)]:
            with self.subTest(value=value):
                self.assertAlmostEqual(metres(value), expected)
        for value in (None, "-4", "4 km", "5-6", "unmapped"):
            with self.subTest(value=value):
                self.assertIsNone(metres(value))

    def test_elevation_precedence_and_seeded_fallback(self):
        self.assertEqual(elevation({"height": "20 ft", "building:levels": "5"}, "w1"), (6.1, "mapped"))
        self.assertEqual(elevation({"height": "0", "num_floors": "3"}, "w1"), (9, "estimated from mapped floors"))
        self.assertEqual(elevation({}, "w1"), (15.5, "estimated"))
        self.assertEqual(elevation({"height": "invalid"}, "w1"), elevation({}, "w1"))

    def test_coastline_selects_only_the_seaward_side(self):
        aoi = box(0, 0, 10, 10)
        coastline = LineString([(5, -2), (5, 12)])
        sea, = waters(aoi, [coastline])
        self.assertEqual(sea.area, 50)
        self.assertTrue(sea.contains(Point(8, 5)))
        reversed_sea, = waters(aoi, [coastline.reverse()])
        self.assertTrue(reversed_sea.contains(Point(2, 5)))
        self.assertEqual(waters(aoi, []), [])
        with self.assertRaisesRegex(ValueError, "failed to divide"):
            waters(aoi, [LineString([(5, 2), (5, 8)])])

    def test_cached_split_osm_snapshot_requires_no_network(self):
        with TemporaryDirectory() as directory, patch.object(vectors.subprocess, "run") as download:
            cache = Path(directory)
            first = cache / "0.0,0.0,2.0,1.0.osm"
            second = cache / "2.0,0.0,4.0,1.0.osm"
            for path in (first, second):
                path.write_text('<osm version="0.6" generator="test"><meta osm_base="2026-01-01T00:00:00Z"/></osm>')
            with patch.object(vectors, "fetch_xml", wraps=vectors.fetch_xml) as fetch:
                recorded = []
                documents = vectors.read_map(
                    (0.0, 0.0, 4.0, 1.0), cache, allow_download=False,
                    record=lambda path, document: recorded.append((path, document.get("generator"))),
                )
                self.assertEqual(len(documents), 2)
                self.assertEqual(recorded, [(first, "test"), (second, "test")])
                self.assertEqual(fetch.call_count, 3)
            download.assert_not_called()

    def test_refresh_rejects_an_existing_cache_before_build(self):
        with TemporaryDirectory() as directory:
            cache = Path(directory)
            original = cache / "keep"
            original.write_text("existing cache")
            args = ["prepare.py", "--refresh", "--raw", str(cache), "--output", str(cache / "output")]
            with patch.object(sys, "argv", args), patch.object(prepare, "build") as build:
                with self.assertRaises(FileExistsError):
                    prepare.main()
                build.assert_not_called()
                self.assertEqual(original.read_text(), "existing cache")
                self.assertFalse((cache / "output").exists())
