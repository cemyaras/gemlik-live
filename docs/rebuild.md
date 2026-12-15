# Verifying and rebuilding the geographic extract

Run these commands from the repository root with the Node dependencies and the
Python environment from `pipeline/requirements.txt` installed.

```sh
npm run check
python3 -I scripts/data_manifest.py summary
python3 -I scripts/data_manifest.py diff /path/to/earlier/processed/data
```

`npm run check` validates the processed files, checks them against
[data-manifest.json](data-manifest.json), and runs the deterministic JavaScript
and Python tests. Set `GEMLIK_PYTHON` to select an interpreter in place of
`.venv/bin/python`. The data summary covers the output schema, bbox, counts,
footprint and height provenance, terrain metadata, processing dates, and
content hashes. Each content hash ignores the timestamp the generator sets on
each run. All other output is included, so geometry changes also appear in a
diff even when feature counts stay the same.

## Verify a raw snapshot

A snapshot contains the cached `vectors/` and `dem/` files with the relative
paths in the manifest and the `retrieval.json` record for a refreshed snapshot.
The current manifest inventories the supported files in
the local cache, including inputs for the earlier, smaller extract. It omits
partial downloads and resume state. Keep the snapshot and the Git revision
containing its manifest together. The manifest records the OSM API version,
the pinned Overture release and the DEM checksums. Input retrieval is recorded
when documented. The dates on the processed files record when the pipeline ran.

```sh
python3 -I scripts/data_manifest.py check --raw /path/to/snapshot
.venv/bin/python -I scripts/data_manifest.py verify-rebuild --raw /path/to/snapshot
```

The first command checks the processed files and reports missing, extra, or
changed archive inputs. The second copies the verified raw files to a scratch
directory, runs the vector and terrain generators offline, validates the
rebuilt extract, and checks its summary and content hashes against the
manifest. The scratch directory is removed automatically. The commands leave
the original snapshot and `public/data/` intact.

The storage and custody decision is tracked as O11 in
[PROJECT_DECISIONS.md](PROJECT_DECISIONS.md#3-open-decisions-unresolved-do-not-assume-an-answer).
The manifest can verify a copy restored from storage once that location is
chosen.

## Rebuild from cache or start a new snapshot

The combined pipeline uses the existing cache by default. Supply `--raw` to
select a snapshot directory and `--output` to review the extract before
publishing it.

```sh
.venv/bin/python -I pipeline/prepare.py --raw data/raw --output /tmp/gemlik-extract
```

Use `--refresh` when you intend to download new inputs. Select a directory
that does not yet exist. Existing caches stay available for earlier rebuilds.

```sh
.venv/bin/python -I pipeline/prepare.py --refresh --raw data/raw/snapshots/my-snapshot --output /tmp/gemlik-refreshed
```

The pipeline records the successful refresh time in the raw snapshot and in
`vectors.meta.rawSnapshot.retrievedUTC`. It also records SHA-256 checksums for the
inputs used and per-file OSM metadata when present. Earlier caches with no
retrieval record get a null timestamp.

## Refresh the manifest after an intended rebuild

Use the pipeline for an intended data update. Supply its exact raw cache and
review the generated manifest before replacing the existing one.

```sh
python3 -I scripts/data_manifest.py generate --raw data/raw > /tmp/gemlik-data-manifest.json
diff -u docs/data-manifest.json /tmp/gemlik-data-manifest.json
```

For a legacy cache with independently documented retrieval, pass
`--retrieved-date YYYY-MM-DD` to `generate`. After `--refresh`, the manifest
uses the date from the pipeline's retrieval record. Install the reviewed manifest at
`docs/data-manifest.json`, then rerun `npm run check` and the offline rebuild
verification. Both the rebuild and `--verify-only` print the geographic coverage
table. Copy the table from the rebuilt extract into
[DATA_SOURCES.md §5](../DATA_SOURCES.md#5-reproducibility). To print the table
alone, run `python3 -I scripts/accuracy_report.py`.
