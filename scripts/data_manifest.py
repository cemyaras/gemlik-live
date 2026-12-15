"""Summarize, compare and verify processed Gemlik data and its raw-cache manifest."""

import argparse
from collections import Counter
from datetime import date
import difflib
import hashlib
import json
from pathlib import Path
import re
import shutil
import sys
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "public/data"
MANIFEST = ROOT / "docs/data-manifest.json"
LAYERS = ("buildings", "roads", "waterways", "areas", "water", "trees")
RAW_SUFFIXES = {"vectors": {".osm", ".geojson"}, "dem": {".tif"}}


def formatted(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, indent=2) + "\n"


def file_digest(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def content_digest(data, timestamp):
    # Ignore only the documented timestamp; all substantive changes affect the hash.
    data = dict(data)
    if timestamp == "retrieved":
        data["meta"] = dict(data["meta"])
        del data["meta"][timestamp]
    else:
        del data[timestamp]
    serialized = json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(serialized.encode()).hexdigest()


def summary(directory):
    vectors = json.loads((directory / "vectors.json").read_text())
    terrain = json.loads((directory / "terrain.json").read_text())
    return {
        "bbox": vectors["bbox"],
        "bounds": vectors["bounds"],
        "origin": vectors["origin"],
        "crs": vectors["meta"]["crs"],
        "counts": {layer: len(vectors[layer]) for layer in LAYERS},
        "footprintSources": dict(Counter(b["source"] for b in vectors["buildings"])),
        "footprintCleanup": vectors["meta"]["footprintCleanup"],
        "heightSources": dict(Counter(b["heightSource"] for b in vectors["buildings"])),
        "areaKinds": dict(Counter(a["kind"] for a in vectors["areas"])),
        "terrain": {key: terrain[key] for key in ("width", "height", "validSamples", "rangeMetres", "tiles")},
        "overtureRelease": vectors["meta"]["overtureRelease"],
        "rawSnapshot": vectors["meta"].get("rawSnapshot"),
        "schema": {
            "vectorFields": sorted(vectors),
            "vectorMetadataFields": sorted(vectors["meta"]),
            "featureFields": {
                layer: sorted({key for feature in vectors[layer] for key in feature})
                for layer in LAYERS
            },
            "terrainFields": sorted(terrain),
        },
        "contentSha256": {
            "vectors.json": content_digest(vectors, "retrieved"),
            "terrain.json": content_digest(terrain, "processedUTC"),
        },
        "processed": {"vectorsDate": vectors["meta"]["retrieved"], "terrainUTC": terrain["processedUTC"]},
    }


def raw_inventory(directory):
    files = {}
    for subdirectory, suffixes in RAW_SUFFIXES.items():
        for path in sorted((directory / subdirectory).iterdir()):
            if path.is_file() and path.suffix in suffixes:
                files[path.relative_to(directory).as_posix()] = file_digest(path)
    receipt = directory / "retrieval.json"
    if receipt.exists():
        files[receipt.name] = file_digest(receipt)
    return files


def validate_manifest(manifest):
    if manifest["version"] != 1:
        raise ValueError("Unsupported data manifest version")
    sources = manifest["raw"]
    if sources["osmApiVersion"] != "0.6":
        raise ValueError("Unexpected OSM API version")
    if sources["retrievedDate"] is not None:
        date.fromisoformat(sources["retrievedDate"])
    files = sources["sha256"]
    processed = manifest["processedData"]
    snapshot = processed.get("rawSnapshot")
    if snapshot is not None:
        if any(files.get(path) != digest for path, digest in snapshot["sha256"].items()):
            raise ValueError("Archive checksums disagree with processed input checksums")
        retrieved = snapshot["retrievedUTC"]
        if retrieved and sources["retrievedDate"] != retrieved[:10]:
            raise ValueError("Archive retrieval date disagrees with processed retrieval timestamp")
        if retrieved and "retrieval.json" not in files:
            raise ValueError("Missing raw snapshot retrieval record")
    bbox = ",".join(map(str, processed["bbox"]))
    overture = f"vectors/buildings-{processed['overtureRelease']}-{bbox}.geojson"
    required = {overture}
    # API-limited map requests may have been split across multiple cached files.
    if not any(path.startswith("vectors/") and path.endswith(".osm") and "," in path for path in files):
        raise ValueError("Manifest is missing the OSM map extract")
    for tile in processed["terrain"]["tiles"]:
        match = re.search(r"([NS]\d{2})_00_([EW]\d{3})_00_DEM\.tif$", tile["url"])
        if not match:
            raise ValueError(f"Unrecognized DEM tile URL: {tile['url']}")
        filename = f"dem/{''.join(match.groups())}.tif"
        required.add(filename)
        if files.get(filename) != tile["sha256"]:
            raise ValueError(f"DEM checksum in manifest disagrees with terrain metadata: {filename}")
    if required.difference(files):
        raise ValueError(f"Manifest missing input(s): {', '.join(sorted(required.difference(files)))}")
    for name, digest in files.items():
        path = Path(name)
        valid_path = name == "retrieval.json" or (
            len(path.parts) == 2 and path.parts[0] in RAW_SUFFIXES
            and name == path.as_posix() and path.suffix in RAW_SUFFIXES[path.parts[0]]
        )
        if not valid_path or not re.fullmatch(r"[0-9a-f]{64}", digest):
            raise ValueError(f"Invalid archive checksum entry: {name}")


def diff(expected, actual, before, after):
    return "".join(difflib.unified_diff(
        formatted(expected).splitlines(keepends=True), formatted(actual).splitlines(keepends=True),
        fromfile=str(before), tofile=str(after),
    ))


def verify_raw(manifest, directory):
    changes = diff(manifest["raw"]["sha256"], raw_inventory(directory), MANIFEST, directory)
    if changes:
        raise ValueError(f"Raw archive checksum mismatch\n{changes}")


def verify_rebuild(manifest, raw):
    sys.path.insert(0, str(ROOT))
    from pipeline import prepare

    expected = manifest["processedData"]
    with TemporaryDirectory(prefix="gemlik-rebuild-") as directory:
        stage = Path(directory)
        cache = stage / "raw"
        for filename in manifest["raw"]["sha256"]:
            target = cache / filename
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(raw / filename, target)
        verify_raw(manifest, cache)
        prepare.build(stage, expected["bbox"], expected["overtureRelease"], cache)
        actual = summary(stage)
        actual.pop("processed")
        expected = {key: value for key, value in expected.items() if key != "processed"}
        changes = diff(expected, actual, MANIFEST, "offline rebuild")
        if changes:
            raise ValueError(f"Rebuilt data differs from the manifest\n{changes}")
    print("Offline rebuild matches the manifest excluding processing timestamps.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=DATA, help="Directory of processed data")
    parser.add_argument("--manifest", type=Path, default=MANIFEST)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("summary", help="Print a compact summary of the processed data")
    compare = commands.add_parser("diff", help="Compare another extract against --data")
    compare.add_argument("before", type=Path)
    check = commands.add_parser("check", help="Verify the processed data and optionally the raw checksums")
    check.add_argument("--raw", type=Path)
    generate = commands.add_parser("generate", help="Print a new manifest for review")
    generate.add_argument("--raw", type=Path, required=True)
    generate.add_argument("--retrieved-date", type=date.fromisoformat, help="Documented date of input retrieval")
    rebuild = commands.add_parser("verify-rebuild", help="Verify checksums and reproduce data offline in a scratch directory")
    rebuild.add_argument("--raw", type=Path, required=True)
    args = parser.parse_args()

    try:
        if args.command == "summary":
            print(formatted(summary(args.data)), end="")
        elif args.command == "diff":
            changes = diff(summary(args.before), summary(args.data), args.before, args.data)
            print(changes or "No summary differences.")
        elif args.command == "generate":
            processed = summary(args.data)
            snapshot = processed["rawSnapshot"]
            retrieved = snapshot["retrievedUTC"] if snapshot else None
            date_recorded = args.retrieved_date.isoformat() if args.retrieved_date else (retrieved[:10] if retrieved else None)
            manifest = {
                "version": 1,
                "processedData": processed,
                "raw": {
                    "osmApiVersion": "0.6",
                    "retrievedDate": date_recorded,
                    "sha256": raw_inventory(args.raw),
                },
            }
            validate_manifest(manifest)
            print(formatted(manifest), end="")
        else:
            manifest = json.loads(args.manifest.read_text())
            validate_manifest(manifest)
            if args.command == "check":
                changes = diff(manifest["processedData"], summary(args.data), args.manifest, args.data)
                if changes:
                    raise ValueError(f"Processed data manifest mismatch\n{changes}")
                print("Processed data matches the manifest.")
            if args.raw:
                verify_raw(manifest, args.raw)
                print("Raw archive matches the manifest checksums.")
            if args.command == "verify-rebuild":
                verify_rebuild(manifest, args.raw)
    except (OSError, ValueError, KeyError, TypeError, RuntimeError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
