"""Build and check matching terrain and vector extracts before promoting them for Vite."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
import math
from pathlib import Path
import re
import sys
import tempfile

from pyproj import Transformer

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_BBOX = [29.1481, 40.4195, 29.1755, 40.4355]

# Isolated script execution (-I) omits the project directory from sys.path.
sys.path.insert(0, str(ROOT))
from pipeline import vectors
from pipeline.vectors import validate as validate_vectors
from scripts.accuracy_report import report

RAW = ROOT / "data/raw"
RETRIEVAL_RECORD = "retrieval.json"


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
    validate_vectors(vectors)
    validate_snapshot(vectors["meta"].get("rawSnapshot"), terrain)
    for layer in ["buildings", "roads", "water", "areas", "waterways"]:
        for feature in vectors[layer]:
            parts = [feature["path"]] if layer in ("roads", "waterways") else feature["rings"]
            for part in parts:
                for x, z in part:
                    if not (west - .1 <= x <= east + .1 and north - .1 <= z <= south + .1):
                        raise ValueError(f"Geometry outside extract: {feature['id']}")
    print(f"Verified {len(vectors['buildings'])} footprints, {len(vectors['roads'])} road segments, "
          f"{len(vectors['waterways'])} waterway segments, {len(vectors['water'])} water polygons "
          f"and {len(elevations)} elevation samples.")
    return vectors


def validate_snapshot(snapshot, terrain_data):
    if snapshot is None:
        return  # Legacy outputs predate the snapshot record.
    if not isinstance(snapshot, dict) or set(snapshot) != {"retrievedUTC", "osm", "sha256"}:
        raise ValueError("Invalid raw snapshot metadata")
    retrieved = snapshot["retrievedUTC"]
    if retrieved is not None:
        if not isinstance(retrieved, str) or datetime.fromisoformat(retrieved).utcoffset() != timezone.utc.utcoffset(None):
            raise ValueError("Invalid UTC retrieval timestamp")
    osm, hashes = snapshot["osm"], snapshot["sha256"]
    if not isinstance(hashes, dict) or not isinstance(osm, dict) or set(osm) != {"apiVersion", "inputs"}:
        raise ValueError("Invalid OSM snapshot metadata")
    if osm["apiVersion"] != "0.6" or not isinstance(osm["inputs"], dict) or not osm["inputs"]:
        raise ValueError("Invalid OSM API version or snapshot inputs")
    for filename, digest in hashes.items():
        path = Path(filename)
        if (len(path.parts) != 2 or path.as_posix() != filename
                or (path.parts[0], path.suffix) not in {("vectors", ".osm"), ("vectors", ".geojson"), ("dem", ".tif")}
                or not isinstance(digest, str) or not re.fullmatch("[0-9a-f]{64}", digest)):
            raise ValueError(f"Invalid raw input checksum: {filename}")
    if set(osm["inputs"]) != {path for path in hashes if path.endswith(".osm")}:
        raise ValueError("OSM input metadata does not match the raw input checksum paths")
    for info in osm["inputs"].values():
        if (not isinstance(info, dict) or set(info) != {"generator", "osmBase"}
                or any(value is not None and not isinstance(value, str) for value in info.values())):
            raise ValueError("Invalid OSM input metadata")
    if sorted(digest for path, digest in hashes.items() if path.startswith("dem/")) != sorted(
        tile["sha256"] for tile in terrain_data["tiles"]
    ):
        raise ValueError("Snapshot checksums do not match the DEM tiles")


def build(directory, bbox, release, raw, *, refresh=False):
    from pipeline import terrain

    hashes, osm_inputs = {}, {}

    def record(path, document=None, *, digest=None):
        filename = path.relative_to(raw).as_posix()
        if digest is None:
            with path.open("rb") as input_file:
                digest = hashlib.file_digest(input_file, "sha256").hexdigest()
        hashes[filename] = digest
        if document is not None:
            osm_inputs[filename] = {"generator": document.get("generator"), "osmBase": None}
            metadata = document.find("meta")
            if metadata is not None:
                osm_inputs[filename]["osmBase"] = metadata.get("osm_base")

    vector_data = vectors.prepare(bbox, raw / "vectors", release, allow_download=refresh, record=record)
    terrain_data = terrain.generate(bbox, 25, raw / "dem", allow_download=refresh, record=record)
    receipt = raw / RETRIEVAL_RECORD
    retrieved = None
    if refresh:
        retrieved = datetime.now(timezone.utc).isoformat()
    elif receipt.exists():
        recorded = json.loads(receipt.read_text())
        if recorded["sha256"] != hashes:
            raise ValueError("Raw input checksums do not match the retrieval record")
        retrieved = recorded["retrievedUTC"]
    vector_data["meta"]["rawSnapshot"] = {
        "retrievedUTC": retrieved,
        "sha256": hashes,
        "osm": {"apiVersion": "0.6", "inputs": osm_inputs},
    }
    for filename, data in [("vectors.json", vector_data), ("terrain.json", terrain_data)]:
        (directory / filename).write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False))
    validated_vectors = validate(directory)
    if refresh:
        with receipt.open("x") as output:
            json.dump({"retrievedUTC": retrieved, "sha256": hashes}, output, indent=2)
            output.write("\n")
    return validated_vectors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bbox", nargs=4, type=float, default=DEFAULT_BBOX,
                        metavar=("WEST", "SOUTH", "EAST", "NORTH"))
    parser.add_argument("--release", default=vectors.RELEASE, help="Overture release")
    parser.add_argument("--output", type=Path, default=ROOT / "public/data")
    parser.add_argument("--raw", type=Path, help="Raw snapshot directory (default: data/raw)")
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--verify-only", action="store_true", help="Validate the existing processed files")
    modes.add_argument("--refresh", action="store_true", help="Download inputs into a new --raw directory")
    args = parser.parse_args()
    if args.verify_only:
        print(report(validate(args.output)))
        return
    if args.refresh and args.raw is None:
        parser.error("--refresh requires --raw with a new snapshot directory")
    raw = args.raw or RAW
    if args.refresh:
        raw.mkdir(parents=True, exist_ok=False)
    elif not raw.is_dir():
        parser.error(f"Raw snapshot does not exist: {raw}")
    args.output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.output.parent) as stage:
        staged = Path(stage)
        validated_vectors = build(staged, args.bbox, args.release, raw, refresh=args.refresh)
        for filename in ["vectors.json", "terrain.json"]:
            (staged / filename).replace(args.output / filename)
    print(report(validated_vectors))


if __name__ == "__main__":
    main()
