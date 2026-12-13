"""Build and check matching terrain and vector extracts before promoting them for Vite."""
import argparse
import json
import math
from pathlib import Path
import subprocess
import sys
import tempfile

from pyproj import Transformer
from shapely.geometry import LineString, Polygon

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_BBOX = [29.1481, 40.4195, 29.1755, 40.4355]


def validate(directory):
    terrain = json.loads((directory / "terrain.json").read_text())
    vectors = json.loads((directory / "vectors.json").read_text())
    if vectors["bbox"] != terrain["bbox"]:
        raise ValueError("Vector and elevation extents differ")
    rows, cols = terrain["height"], terrain["width"]
    elevations = terrain["elevations"]
    if len(elevations) != rows * cols or not all(map(math.isfinite, elevations)):
        raise ValueError("Incomplete elevation grid")
    west, north, east, south = vectors["bounds"]
    if not (terrain["x0"] <= west < east <= terrain["x0"] + (cols - 1) * terrain["dx"]
            and terrain["z0"] <= north < south <= terrain["z0"] + (rows - 1) * terrain["dz"]):
        raise ValueError("Terrain does not cover the vector extract")
    if vectors["meta"]["crs"] != terrain["crs"]:
        raise ValueError("Vector and elevation coordinate systems differ")
    project = Transformer.from_crs("EPSG:4326", terrain["crs"], always_xy=True)
    origin_distance = math.dist(project.transform(*vectors["origin"]), terrain["originUTM"])
    if not math.isfinite(origin_distance) or origin_distance > 1e-6:
        raise ValueError("Vector and elevation origins differ")
    for layer in ["buildings", "roads", "water", "areas"]:
        feature_ids = [item["id"] for item in vectors[layer]]
        if len(set(feature_ids)) != len(feature_ids):
            raise ValueError(f"Duplicate IDs in {layer}")
        for feature in vectors[layer]:
            parts = [feature["path"]] if layer == "roads" else feature["rings"]
            minimum = 2 if layer == "roads" else 3
            if not parts or any(len(part) < minimum for part in parts):
                raise ValueError(f"Empty or degenerate geometry: {feature['id']}")
            geometry = LineString(parts[0]) if layer == "roads" else Polygon(parts[0], parts[1:])
            if not geometry.is_valid or geometry.is_empty:
                raise ValueError(f"Invalid {layer} geometry: {feature['id']}")
            for part in parts:
                for x, z in part:
                    if not (west - .1 <= x <= east + .1 and north - .1 <= z <= south + .1):
                        raise ValueError(f"Geometry outside extract: {feature['id']}")
    for building in vectors["buildings"]:
        if not building["source"] or not building["heightSource"] or building["height"] <= 0:
            raise ValueError(f"Missing building provenance or dimensions: {building['id']}")
    print(f"Verified {len(vectors['buildings'])} footprints, {len(vectors['roads'])} road segments, "
          f"{len(vectors['water'])} water polygons and {len(elevations)} elevation samples.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bbox", nargs=4, type=float, default=DEFAULT_BBOX,
                        metavar=("WEST", "SOUTH", "EAST", "NORTH"))
    parser.add_argument("--release", default="2026-11-18.0", help="Overture release")
    parser.add_argument("--output", type=Path, default=ROOT / "public/data")
    parser.add_argument("--verify-only", action="store_true", help="Validate the existing processed files")
    args = parser.parse_args()
    if args.verify_only:
        validate(args.output)
        return
    args.output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.output.parent) as stage:
        staged = Path(stage)
        bbox = [str(n) for n in args.bbox]
        subprocess.run([sys.executable, str(ROOT / "pipeline/vectors.py"), "--bbox", *bbox,
                        "--release", args.release, "--output", str(staged / "vectors.json")], check=True)
        subprocess.run([sys.executable, str(ROOT / "pipeline/terrain.py"), "--bbox", ",".join(bbox),
                        "--out", str(staged / "terrain.json")], check=True)
        validate(staged)
        for filename in ["vectors.json", "terrain.json"]:
            (staged / filename).replace(args.output / filename)


if __name__ == "__main__":
    main()
