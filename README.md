# Gemlik Live

A navigable Three.js miniature of Gemlik city center and the Gulf of Gemlik, Bursa, Türkiye. The Vite app ships with processed, local geographic data and fonts. Opening the scene requires WebGL 2 and no geographic API keys.

## Run

Use Node 22.12+ and npm. From this directory:

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. For a production build run `npm run build`, followed by `npm run preview` to inspect it locally. Deploy the contents of `dist/` at a web origin's root.

Drag to orbit, right-drag or use two fingers to pan, and scroll or pinch to zoom. Tap a building to inspect its source and height classification. The time slider uses Türkiye local time. Select **Play day cycle** for a continuous lighting transition.

## First geographic extract

| Coverage | Validated result |
| --- | --- |
| WGS84 extent, west / south / east / north | 29.1481 / 40.4265 / 29.1599 / 40.4355 |
| Projected area | 1,000,691 m² |
| Marine area delineated by the mapped coastline | 430,336 m² (43.0%) |
| Clipped building polygon pieces | 1,808 (1,781 OpenStreetMap, 27 additional Overture) |
| Mapped road and path segments | 219 |
| Other mapped areas | 5 parks, 1 grass area, 1 pedestrian area, 1 pier, 2 inland water features |
| Copernicus grid | 43 × 43 valid samples, 25 m output spacing, 0–47.58 m above EGM2008 |

### Data and accuracy

- **Mapped.** The [OSM map API](https://wiki.openstreetmap.org/wiki/API_v0.6#Retrieving_map_data_by_bounding_box:_GET_/api/0.6/map) supplies nodes, ways and multipolygons. The pipeline preserves footprint rings and courtyard holes, clips to the requested extent and polygonizes the directed coastline. Road centerlines come from mapped ways. The [Overture buildings release](https://docs.overturemaps.org/guides/buildings/) is pinned to `2026-11-18.0`. Upstream OSM IDs and overlap checks prevent duplicate representations across sources. This extract had 1,810 Overture candidates before reconciliation and clipping.
- **Measured surface.** The [Copernicus GLO-30 source](https://registry.opendata.aws/copernicus-dem/) is a digital surface model. Bilinear resampling places the roughly 30 m observations on a common grid. The 25 m spacing adds no native measurement detail. Canopies and rooftops can raise apparent ground level. This limits the vertical accuracy of streets and building bases.
- **Estimated geometry.** Explicit source heights take precedence. Tagged floor counts use 3 m per floor. When both are missing, a stable feature-ID seed assigns 2–5 floors at 3.1 m per floor. All 1,808 heights in this extract use this fallback. Roof styling, window spacing, facade colours and widths of untagged roads are illustrative.
- **Simulated activity.** Cars use mapped road geometry and boats animate within the marine polygon. The extract contains no individually mapped trees. Trees added to mapped green spaces are decorative. Vehicle and boat positions are simulated.

## Rebuild or change the study area

The Python pipeline uses Python 3.12+, curl, and the dependencies below. The checked-in processed files can be used independently of this environment.

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -r pipeline/requirements.txt
.venv/bin/python pipeline/prepare.py
.venv/bin/python pipeline/prepare.py --verify-only
```

Pass `--bbox WEST SOUTH EAST NORTH` to change the extent within the Gemlik region. Use `--output PATH` to build a separate extract, and `--release RELEASE` to choose a different available Overture release. The pipeline downloads and validates both layers in staging before replacing the processed files. Raw inputs are cached in `data/raw/`; archive that directory with the JSON outputs to reproduce a particular OSM snapshot. To fetch newer OSM data, start with a fresh vector cache. The DEM JSON records the source tile URL, SHA-256, vertical datum and processing method.

Both pipelines project WGS84 to UTM zone 35N (EPSG:32635) and subtract the projected center of the geographic bounding box. Scene units are metres, with X east, Y up and Z south along the projected grid. The bounding box outline follows the projected geographic corners.

- `pipeline/vectors.py` fetches, reconciles and clips the mapped layers, and records per-feature provenance.
- `pipeline/terrain.py` retrieves the intersecting Copernicus GeoTIFFs and mosaics them into the metric elevation grid.
- `pipeline/prepare.py` checks the common extent, coverage, geometry and height metadata.
- `src/` contains the TypeScript scene, procedural architecture, simulation and responsive controls.

The current browser build loads one study area at startup. Buildings are batched spatially within it. Larger regional deployments will also need streamed geographic tiles and device performance testing.

## Credits

Vector data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [Overture Maps Foundation and its data providers](https://docs.overturemaps.org/attribution/), including Microsoft. The combined extract is available under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).

Terrain produced using Copernicus WorldDEM-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.

Visual inspiration: [Indiranagar, Live](https://indiranagar-live.vercel.app/). DM Sans and Instrument Serif are bundled with their SIL Open Font Licenses. Icons by Lucide (ISC).
