# DATA_SOURCES.md — Gemlik Live

The figures from the 2026-12-08 review refer to the first city-centre extract. Figures marked *computed* were measured on that snapshot. Current coverage is described below.

## 1. Study area and coordinates

The current WGS84 bbox (west / south / east / north) is **29.1481 / 40.4195 / 29.1755 / 40.4355**. The southeast expansion includes the mapped D575 corridor (OSM name `Bursa-Yalova yolu`), Gemlik Kavşağı and connecting roads. The Hisar Yalova Yolu Caddesi reference address lies about 2 m from OSM secondary way `w600350997`, connected to D575 and Akça Caddesi. OSM carries no name on that way.

| Coverage | Expanded extract (2026-12-13) |
| --- | --- |
| Projected area | 4,131,150 m² |
| Marine area delineated by the mapped coastline | 651,303 m² (one polygon) |
| Clipped building footprints | 5,967 (5,705 OpenStreetMap, 262 Overture Maps) |
| Building height sources | 5,959 estimated, 7 estimated from mapped floors, 1 mapped |
| Overture reconciliation | 5,971 candidates, 5,699 matched to OSM, 0 suppressed for overlap with retained footprints, 8 suppressed as replacements for removed slivers |
| Road and path segments | 880, all with estimated widths |
| Linear waterways | 8, including 4 culverts |
| Mapped areas | 9 parks, 5 grass areas, 5 woods, 1 pedestrian area, 1 pier, 5 inland water features |
| Copernicus grid | 97 × 75 samples, 25 m spacing, 0–107.35 m above EGM2008 |

The scene origin stays at 29.1540°E, 40.4310°N for both terrain and vectors. See [Coordinate system](docs/ARCHITECTURE.md#3-coordinate-system).

### First extract (2026-12-08)

| Item | Value |
| --- | --- |
| WGS84 bbox (W / S / E / N) | 29.1481 / 40.4265 / 29.1599 / 40.4355 |
| Centre (origin) | 29.1540 E, 40.4310 N |
| Projected area | 1,000,691 m² (about 1,025 m × 999 m) |
| Sea inside bbox | 430,336 m² (43.0 %); land about 570,355 m² |
| CRS | EPSG:32635 (UTM 35N) minus projected centre. Scene axes: X east, Y up, Z south, metres |
| Scale factor at centre | about 1.00001 (negligible; *computed* from the transverse Mercator formula) |
| Grid convergence | about 1.4° (*computed*; visible as the skew of `vectors.outline`). Scene "north" (`-Z`) is grid north, not true north |
| Vertical datum | EGM2008 orthometric heights; sea level = 0 m |

Coordinates are rounded to 0.01 m, which is irrelevant next to the real horizontal error (OSM digitisation, typically a few metres).

## 2. Sources

Snapshot dates, feature counts and measurements in this section refer to the first extract.

### 2.1 OpenStreetMap (primary vector source)

- Retrieved 2026-12-08 via `https://api.openstreetmap.org/api/0.6/map?bbox=…` (single request; the code subdivides if API limits are hit), plus `relation/<id>/full` for multipolygons whose members fall outside the bbox (one: relation 18998059).
- Raw cache: `data/raw/vectors/29.1481,40.4265,29.1599,40.4355.osm` (about 2.7 MB; 10,789 nodes, 2,043 ways, 32 relations; *computed*). **The cache is never refreshed automatically**; delete it to fetch a newer snapshot.
- Licence: ODbL 1.0, © OpenStreetMap contributors.
- Used: building polygons (ways and multipolygon relations); `highway` ways; area features (`leisure=park|garden|playground`, `landuse=grass|meadow|village_green|forest`, `natural=wood|grassland|sand|beach|water`, `man_made=pier`, `highway=pedestrian` with `area=yes`); `natural=coastline` (5 ways) for the sea polygon; `natural=tree` nodes (none in the extract); tags `height`, `building:levels`/`num_floors`, `roof:shape`, `width`, `oneway`, `motor_vehicle`/`access`, `name`.
- Found in the extract (*computed*): 1,780 building ways (1,768 `yes`, 7 `school`, 5 `mosque`) and 3 multipolygon relations; **0 buildings carry `height`, `building:levels` or `roof:shape`**; 220 highway ways (134 residential, 29 footway, 25 secondary, 16 tertiary, 7 service, 5 steps, 2 pedestrian, 1 tertiary_link); 5 parks, 1 grass, 2 `natural=water`, 1 pier; 12 pharmacy nodes and 13 bus stops.
- **Preserved from OSM:** Road `bridge`, `tunnel` and integer `layer` tags. Linear streams, ditches and canals retain their alignments and available tunnel, layer, name and width tags.
- **Present in OSM but ignored by the pipeline:** `surface`, `maxspeed`, `lanes`, `landuse=residential` (7), `amenity=parking|marketplace|place_of_worship|school`, `place=square`, `shop=mall`, POI nodes (pharmacy, cafe, hotel, memorial, bus stops), `public_transport` platforms and stop positions, and the `building=mosque|school` type (so mosques render as ordinary buildings).

### 2.2 Overture Maps buildings

- Release pinned in code: `2026-11-18.0`; downloaded with the `overturemaps` 2.1.1 CLI (`building` type, GeoJSON). Raw cache: `data/raw/vectors/buildings-2026-11-18.0-<bbox>.geojson` (about 1 MB).
- Licence: ODbL 1.0 as stated in the project README; attribution to the Overture Maps Foundation and its data providers, including Microsoft (*terms not re-verified in this review; check the Overture attribution page before redistributing*).
- Result (*computed*): 1,810 candidate features; 1,780 matched to an OSM way by the upstream OSM `record_id` (Overture only contributes `overtureId`); **27 added** as new footprints (`provider: "Microsoft ML Buildings"`, median about 30 m², largest 1,278 m²); 0 suppressed by the overlap rule; 3 candidates dropped (underground or empty after clipping; *inferred*, not logged).
- **No Overture record used here supplied a height or floor count**: `heightProvider` is absent on every building.

### 2.3 Copernicus GLO-30 DEM

- Tile `Copernicus_DSM_COG_10_N40_00_E029_00_DEM` from `https://copernicus-dem-30m.s3.amazonaws.com/` (AWS Open Data, 2021 release). SHA-256 `825c5cbb1dc27aca11a4229436490e6591d7e5fb646db6a45ce71c817d8eca96`, 3600 × 3600 px. Cache: `data/raw/dem/N40E029.tif`.
- It is a **Digital Surface Model** (buildings and vegetation included), about 30 m native posting, orthometric EGM2008. Absolute vertical accuracy is metres, worse in urban and steep terrain (*exact figure not verified here*).
- Processing: bilinear reprojection to a 43 × 43 UTM grid at 25 m spacing, covering x/z −525…525 m. The 25 m spacing is finer than the 30 m source, so it **adds no real detail**.
- Result (*computed*): range 0.0–47.58 m; max grid slope 0.386 (about 21°); **786 of 1,849 samples are ≤ 0 m** (the sea surface, flat zeros). Land rises to the north and east.
- Credit (must stay visible): "produced using Copernicus WorldDEM-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018 provided under COPERNICUS by the European Union and ESA; all rights reserved."

### 2.4 Bundled assets (not geographic)

DM Sans and Instrument Serif (SIL OFL, licence files in `public/fonts/`), Lucide icons (ISC, `lucide-static`), visual inspiration credit to "Indiranagar, Live". No map tiles, imagery, photos or analytics.

## 3. Lineage: real, estimated or procedural

Counts and statistics in this table refer to the first extract.

| Element | Status | Detail |
| --- | --- | --- |
| Building footprints (1,808 records) | **Real (mapped)** | 1,781 OSM, 27 Overture/Microsoft ML. Quality = OSM digitisation. 10 footprints are < 4 m² and 27 OSM footprints < 10 m² (sheds or clipping slivers; e.g. `r18998059` is a 13 m² triangle left by clipping at the SE edge). |
| Building heights | **Mapped or estimated** | A mapped `height` takes precedence. Mapped `building:levels` gives an estimate at 3 m per floor. The fallback uses a feature-ID hash to choose 2–5 floors at 3.1 m each. See §1 for the current height-source counts. |
| Roof shape and colour | **Procedural** | Gable along the longest edge for about 80 % of buildings (flat for 20 %, or when half-width > 23 m). `roof:shape` is read but only `flat` is honoured. Colours come from a fixed palette by ID hash. |
| Facades, windows, night lighting | **Procedural** | One shared atlas of fourteen facade styles (balconies with railings, ribbon, punched and shuttered windows, blank party walls, shopfronts with sign bands; ground-floor row plus upper-floor row), one window bay per 3.0–4.5 m (seeded per building), one floor per 3.1 m, seeded window-size variation and wall-mounted AC units. Style, palette and roof mix follow an estimated district type (waterfront strip, market street, hillside, inner residential) derived from coast distance, slope, road distance, footprint and neighbours; party walls are detected from shared footprint edges. This is an estimate shaped by owner-supplied photo impressions, not a survey of any real facade; building heights and floor counts are unchanged. |
| Roof shapes and roof details | **Procedural / estimated** | Flat, hip, gable and shed roofs picked from footprint and height (mapped `roof:shape` honoured if present; none in this extract); chimneys, water tanks and solar heaters are seeded decoration, not mapped. |
| Roof, wall and ground surface texture | **Procedural** | Terracotta ribs/courses, slate, tar, plaster grain, weathering, base/eave darkening and terrain/area tone variation are fragment-shader noise (seeded from vertex colour and position), no downloaded textures or images, so no third-party licence applies. Not mapped and not tied to any real material. |
| Rooftop props | **Procedural** | About 55 % of buildings with an edge > 7 m get a box, visible only when zoomed in. |
| Street centrelines | **Real (mapped)** | 219 segments, 22.25 km, OSM geometry clipped to the bbox. |
| Street widths | **Estimated (100 %)** | Class defaults (`WIDTHS` in `pipeline/vectors.py`, project estimates, not surveyed): primary 11, secondary 9, tertiary 7, residential 4.5, service 3.8, living_street 3.5, pedestrian 4, cycleway 2.5, footway 2, steps 1.6, path 1.5 m; `*_link` is 65 % of its parent class (at least 4 m); anything else 5.2 m. Each estimated width is then capped by building clearance: the smallest distance from the centreline (sampled every about 2 m) to any footprint, minus 0.2 m, with the 10 % shoulder per side included, rounded down to 0.1 m, never above the default. Floors: 4.5 m for primary, secondary, tertiary, trunk and motorway; 2.5 m for pedestrian (estimate, so it never falls below a footway); 1.2 m for other paths; 2.0 m for everything else. Mapped `width` tags are never capped (none exist in the extract). Result (*computed*): residential median 2.1 m, secondary 9, tertiary 6.8; where a footprint sits within about 1 m of a centreline the floor wins and a small overlap remains (`scripts/road_building_overlap.py`). 65 of 134 residential segments sit at the 2.0 m floor and 18 at the 4.5 m default, so the 2.1 m median is mostly the floor. It may reflect footprint-to-centreline misregistration or dense frontage; this is unverified and needs a visual check. Capped residential (2.1 m) and living_street (2.4 m, below its 3.5 m default) end up narrower than service (3.8 m, uncapped). |
| Road surface, kerbs, sidewalks, markings, promenade | **Procedural** | Asphalt tone by class, paler paving for pedestrian ways; the shoulder band on both sides, `min(0.62, 0.1 × width)` m each (`src/mobility.ts`, same ratio as the pipeline clearance cap), becomes a raised sidewalk with a kerb face on main roads ≥ 5 m and other vehicle roads ≥ 4.4 m wide (never wider than the cleared width), a plain flat shoulder otherwise; dashed centre line on main roads ≥ 6 m wide (solid on primary and above); white edge lines on main roads ≥ 6 m; green-painted kerb top on main-road sidewalks. A footway or pedestrian way within 25 m of the coastline is drawn as paved promenade (dark-grey stone slabs or pinkish-beige interlocking pavers chosen per road id, light border band with a red edge line, concrete sea wall where the coast is within 9 m, instanced rock breakwater blocks, and instanced double-arm lamps, benches, closed umbrellas and green-roofed kiosks at seeded estimated spots along the path). The look follows owner-supplied reference photographs, used for appearance only. None of this is mapped. |
| Coastline / sea polygon | **Real (mapped), coarse** | From 5 OSM coastline ways; a 38-vertex polygon. The sea plane at a constant 0.32 m is a visual choice. Water colours use distance from the mapped coast as a proxy for depth. Ripples, reflections and shoreline foam are simulated. |
| Parks, grass, pedestrian zone, pier | **Real (mapped)** | 5 parks, 1 grass (21.5k m² together), 1 pedestrian area, 1 pier (2,101 m²). Draped at +0.18 m (pier at least 1.2 m). |
| Mosque footprints and names | **Real (mapped)** | Six OSM `place_of_worship` + `religion=muslim` buildings (3 named in `name`: Emetullah Hatun Cami, Asım Kocabıyık Camii, Balık Pazarı Yeni Cami); the footprint is the same OSM polygon as any building, its height is still estimated. |
| Mosque domes and minarets | **Estimated** | Drawn on those six footprints only: dome radius from footprint area, one minaret (two above 500 m²) at a footprint corner, 20–27 m tall, dark-brown conical caps. Position, count, size and shape are not surveyed. |
| Saat Kulesi (clock tower) | **Mapped position, estimated detail** | OSM node `n11278530111` (`historic=memorial`; vectors.json has no point features, so it is placed from its lat/lon 40.4318172, 29.1553894 with the project projection: x 115.65, z −93.59). The owner's reference photographs show it is a clock tower, so it is modelled as one: ~13 m tall (estimated), white shaft with blue stripes, clock faces, anchor finial, round planter with red/yellow flowers. Shape and size are estimates, used for appearance only. |
| Pier deck detail | **Estimated** | The pier outline (`w77362926`) is mapped; plank texture, fascia, piles and railings are generated, not surveyed. |
| Not modelled | n/a | Ulu Cami, Orhan Gazi Camii, Atatürk monument and Zeytin Müzesi are not in the OSM extract. A distant mountain-ridge backdrop is not drawn (the scene is a cut-out block). Kapalı Çarşı (`w1378077445`): the OSM way carries `name=Kapalı Çarşı` in the extract (`public/data/vectors.json`); its footprint is mapped, its height is estimated and its flat roof with barrel-vault ribs is estimated (see the market row below). |
| Square buildings and furniture (İskele / Saat Kulesi) | **Estimated** | Buildings use mapped footprints and the extract’s estimated heights. Wall and roof colours, facade styles, sign bands and the shopping centre's glass wall and frame top are art direction. Round bed, basin, dolphins, kerb, lamps, minibuses, parked cars, planters, railing, kiosk, pines, plane trees and olives are generated and hand-placed (some offset from mapped roads). Informed only by owner-supplied reference photographs, appearance only; no exact match is claimed. No extra web sources were used. |
| Balık Pazarı / old market lanes (Şht. İdris Büyükdönmez Cd., Avukat Özgür Aksoy Cd., Kapalı Çarşı) | **Estimated** | Buildings use mapped footprints and the extract’s estimated heights. The lanes use mapped centrelines. About 33 buildings get estimated art direction (timber-frame houses, timber-clad oriel blocks, pink-grey blocks, one blank gable wall with a generic abstract mural panel, the salmon-walled domed look of Balık Pazarı Camii `w1378080523`, the estimated vaulted flat roof of the covered market, identified by its OSM name), picked by geometry, not matched to real buildings. Diamond two-tone paving, cobbled lane tone, cafe tables, pavilions, plane trees, planters, scooters, parked cars, hoarding and awnings are generated and hand-placed; sign bands and panels are blank (no names, logos or text). Informed only by owner-supplied reference photographs, appearance only; no exact match is claimed. No extra web sources were used. |
| Waterfront pier and quay (Atatürk Kordonu / Dr. Ziya Kaya Blv. / İskele Cd.) | **Estimated** | The pier outline (`w77362926`), quay and road centrelines, and building footprints come from mapped geometry. Building heights come from the extract’s estimates. The pier hall, kiosk, lamps, benches, bollards, moored ferry and small boats, rock armour, quay and plaza paving, raised beds of olives and shrubs with water-facing seating, cafe kiosks, parked cars and the facade colours, roofs, awnings and balconies of ~22 waterfront apartment blocks are art direction from owner-supplied reference photographs, appearance only; no exact matches claimed. Lamp halos and pools on the quay, pier and plaza are simulated at dusk and at night. Generated in `src/waterfront.ts` and `src/quay-lights.ts`. See the context listing `scripts/waterfront_context.py` (reads the vectors, writes nothing). |
| Appearance references | n/a | Owner-supplied reference photographs, used for appearance only (not data, not in the repository). |
| Inland water polygons | **Real (mapped)** | Mapped polygon outlines are draped on the DEM triangle grid and rendered with a flat colour. The display elevation is derived from the DEM. |
| Bridge and waterway alignments | **Mapped (OSM)** | Road bridge and tunnel tags, integer layers, and linear stream, ditch and canal geometry are carried through from the extract. Culverts remain in the data and are omitted from the visible water surface. |
| Bridge decks and waterway widths | **Estimated where unavailable** | Bridge deck and approach heights, fascia and rail details, water-surface ribbons and widths for waterways without a mapped width are estimates. |
| Terrain | **Measured, coarse** | 25 m grid from a DSM. Contains building and canopy bias; flat zero over the sea; interpolated across the coastline. |
| Trees | **Procedural** | OSM has no `natural=tree` nodes here. Instanced trees are scattered inside park, grass and wood polygons (every 13 m for parks, 24 m for grass, 9 m for wood) with fixed seed 140312. Procedural tree crowns are checked against building footprints, pedestrian areas and rendered street surfaces. |
| Cars | **Simulated** | At most 100 cars on non-service, non-pedestrian roads, speed 3.2–7.2 m/s, right-hand lane offset, direction from `oneway`. Aligned routes can continue at shared vertices. Cars fade at unmatched endpoints. Headlights are simulated at dusk and at night. Traffic levels and signals are outside the model. |
| Boats | **Simulated** | Seeded boats travel bow-first around 9–18 m radius loops inside the sea polygon, with clearance from shore, piers and other loops. Routes and vessels are simulated. |
| Sun position | **Computed** | Real solar geometry for today's date at the centre, Türkiye time (UTC+3). Not corrected for grid convergence (about 1.4°). |
| Sky, water look, lighting colours | **Art direction** | Hand-picked colours. |

## 4. Known data limitations

Counts and dates in this section refer to the first extract.

1. Most building heights are estimated (see §1). Height-dependent details such as skyline, shadows and view corridors remain illustrative.
2. DSM terrain mixes in building and tree height; coastal cells are biased by interpolation between sea (0 m) and land. Building bases are taken at the footprint centroid.
3. The road extract retains optional OSM lane, surface, speed, sidewalk and crossing tags where mapped (see the data contract in `docs/ARCHITECTURE.md` §4). Route continuations use shared vertices and compatible headings. Sidewalks and street furniture are estimated. Bridge deck elevations and road clearances are estimated from the terrain and mapped crossings. Explicit road tunnels are omitted from the visible streets and traffic.
4. The OSM snapshot is a single point in time (2026-12-08) and is cached without refresh. The Overture release is pinned.
5. Footprints are clipped to the study outline, so partial buildings can remain along edges. The cleanup removes degenerate pieces and selected narrow boundary and tiny interior fragments (see `docs/ARCHITECTURE.md` §6).
6. Landmark semantics are used only for the six mosques (dome/minaret) and the pier (deck detail); school and mall tags are not used in rendering.
7. Only 7 buildings have a name.

## 5. Reproducibility

The pinned Python tools and a verified raw snapshot can reproduce the processed
extract offline. The manifest records checksums for the archived cache.
`vectors.meta.rawSnapshot` identifies the inputs used for this extract and stores
the OSM response metadata when supplied. The expanded snapshot's UTC retrieval
time is undocumented. The vector processing date and terrain processing
timestamp are recorded separately. [Manifest](docs/data-manifest.json) ·
[Verification and refresh instructions](docs/rebuild.md)

The table measures coverage and geometry of the current extract. It uses
projected footprint area and road centerline length. The provenance breakdown
does not measure positional or vertical accuracy.

| Footprint source | Height provenance | Footprints | Share of footprints | Footprint area (m²) |
| --- | --- | ---: | ---: | ---: |
| OpenStreetMap | estimated | 5,697 | 95.5% | 911,881.43 |
| OpenStreetMap | estimated from mapped floors | 7 | 0.1% | 5,005.07 |
| OpenStreetMap | mapped | 1 | 0.0% | 260.59 |
| Overture Maps | estimated | 262 | 4.4% | 35,653.36 |

| Road source | Width provenance | Road length (m) |
| --- | --- | ---: |
| OpenStreetMap | estimated | 108,478.60 |

## 6. Candidate sources for later work

### Building-height research (P2.1)

- **Bursa Büyükşehir Belediyesi / BUSKİ.** The municipality reports 520,000 photogrammetric building models across all 17 districts, including Gemlik. It calculated per-building heights from roof and ground elevations and reports centimetre precision. Independent accuracy and building-level Gemlik coverage remain unverified. The inputs date to November–December 2017 in about 500 km² of settled areas and 2016 elsewhere. The project describes SHP conversion. A public download, redistribution licence and required credit remain unverified. [Bursa project](https://akillisehir.bursa.bel.tr/proje/uc-boyutlu-bina-modeli-uretim/) · [Gemlik district](https://www.bursa.bel.tr/dosyalar/resimler/meclis_imar/208_Sit_Hisar_5000.pdf#page=5)
- **National data and LiDAR.** TKGM documents CityGML/CityJSON exports and names Amasya and Kütahya as pilot viewers. Gemlik coverage, access, accuracy and reuse terms are unverified. An openly redistributable classified LiDAR point cloud for the bbox was not identified. HGM's 12 m SAM12 is a TanDEM-X-derived terrain model offered only to public institutions. A future local point-cloud or model export would need capture dates, density or resolution, quality metrics, the vertical datum and written public reuse terms with credit. [TKGM project](https://www.tkgm.gov.tr/harita-dairesi-baskanligi/projeler/3-boyutlu-kent-modelleri-ve-kadastro-projesi) · [HGM SAM12](https://www.harita.gov.tr/urun/sayisal-arazi-modeli-sam12-yalnizca-kamu-kurumlari-icin/492)
- **Microsoft Global ML Building Footprints.** Microsoft models height above ground per detected footprint, in metres, with `null` for missing values in the November 2026 release (`-1` in older releases). Its footprint confidence scores describe detection. Gemlik heights and local vertical accuracy in the direct release remain unverified. The direct release states CDLA Permissive 2.0, which requires making the licence text available when sharing the data, including modified data. Overture separately lists its Buildings theme as ODbL. Pin a direct release and tile keys, retain provider credit and provenance, and check terms for the combined output before publishing matched estimates. [Microsoft dataset](https://github.com/microsoft/GlobalMLBuildingFootprints/blob/main/README.md?plain=1) · [CDLA terms](https://cdla.dev/permissive-2-0/) · [Overture attribution](https://docs.overturemaps.org/attribution/)
- **GlobalBuildingAtlas.** Global 3 m PlanetScope-derived height grid and per-building LoD1 estimates. The study reports 5.5 m global average LoD1 height RMSE. Gemlik match coverage and accuracy remain unverified. Pin the raster release and tile checksums for a local comparison. Heights and LoD1 data are CC BY-NC 4.0 with author credit, subject to O5. [Study and data links](https://essd.copernicus.org/articles/17/6647/2025/) · [Dataset licence by component](https://github.com/zhu-xlab/GlobalBuildingAtlas#globalbuildingatlas)
- **Satellite height grids.** JRC's GHS-BUILT-H R2023A offers global average net building heights for 2018 at 100 m or 3 arc-seconds. Reported errors of 1.97 m MAE and 3.55 m RMSE were calculated against 100 m aggregates. The European Commission authorizes reuse with source acknowledgement. The 10 m Copernicus Urban Atlas Building Block Height 2021 raster uses stereo imagery and LiDAR in selected urban areas. Confirm Gemlik coverage before sampling and credit CLMS and disclose modifications when reusing it. These grids are candidates for block-level comparisons. [JRC dataset and terms](https://data.jrc.ec.europa.eu/dataset/85005901-3a49-48dd-9d19-6261354f56fe) · [JRC validation, §2.2.3](https://human-settlement.emergency.copernicus.eu/documents/GHSL_Data_Package_2023.pdf#page=35) · [Copernicus 10 m product](https://land.copernicus.eu/en/products/urban-atlas/building-height-2021) · [CLMS data policy](https://land.copernicus.eu/en/data-policy)
- **DSM minus DTM.** GLO-30 includes surfaces such as roofs and canopy. FABDEM V1-2 models bare terrain from the same product at nominal 30 m spacing and has CC BY-NC-SA 4.0 terms. Subtraction gives a modelled correction influenced by canopy, mixed cells and slopes. Use it only as a coarse diagnostic. Pin aligned tiles and retain the §2.3 Copernicus notice and the FABDEM author citation if assessed under O5. [Copernicus DEM specs and terms](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM) · [FABDEM V1-2 and citation](https://research-information.bris.ac.uk/en/datasets/fabdem-v1-2/)
- **OSM and Overture.** Known heights can be reused with footprint and height provenance kept separate. Heights inferred from floor counts remain estimates. Both published building datasets use ODbL with source attribution. Pinned snapshots and attribute checks can be repeated offline. [OSM copyright](https://www.openstreetmap.org/copyright) · [Overture building schema](https://docs.overturemaps.org/schema/v1.18.0/reference/buildings/building/) · [Overture attribution](https://docs.overturemaps.org/attribution/)

`.venv/bin/python -I scripts/height_source_sample.py` checked the expanded Gemlik extract in §1. Of 5,704 cached OSM building ways, one had a positive `height` and seven had positive `building:levels`. Seven bbox building relations and one supplemental building relation lacked both. Of 5,971 pinned Overture candidates, one had a positive `height` and seven had positive `num_floors`. The final 5,967 footprints include one mapped height, seven estimates from mapped floors and 5,959 other estimates. Six evenly spaced IDs from each footprint source's sorted published features were sampled. Their 3 × 3 nearby DSM windows span 0.71 m to 10.56 m in elevation, with a median span of 4.90 m. This measures local surface variation. Individual roof heights require independent checks.

Prioritize a licensed Bursa/BUSKİ export, then check the 10 m Urban Atlas coverage and direct Microsoft height availability. Record the release, licence, checksums, match coverage and independent local height checks before any proposal to adopt the data. No external candidate samples were retrieved for this comparison. O5 and O6 remain open, and the project continues to label estimated heights.

### Bare-earth terrain and shoreline bases (P2.3)

- **Current surface model.** GLO-30 has nominal 30 m posting (one arc-second). The 25 m UTM grid is a bilinear resample. The published vertical specification is less than 4 m absolute error at the 90th percentile for the surface product. Local ground error is unknown. Roofs and canopy can raise the sampled surface, while mixed land and sea cells can lower land elevations. Keep the EGM2008 datum and §2.3 credit when comparing grids. [Copernicus DEM specifications and terms](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM)
- **Bare-earth alternatives.** FABDEM covers the region at nominal 30 m posting and estimates ground by removing built and vegetation effects from GLO-30. It retains the source grid's nominal resolution. The study reports a reduction in mean absolute error from 1.61 m to 1.12 m in built areas and from 5.15 m to 2.88 m in forests across its validation sites. Gemlik accuracy is unverified and CC BY-NC-SA 4.0 reuse depends on O5. Request the municipal DTM and metadata alongside the building models above. HGM SAM12 has finer 12 m posting, with public-institution access and public redistribution terms unverified. Pin source revisions and checksums and reconcile vertical datums before comparing any candidate against the current grid. [FABDEM release](https://research-information.bris.ac.uk/en/datasets/fabdem-v1-2/) · [FABDEM validation](https://doi.org/10.1088/1748-9326/ac4d4f) · [HGM elevation catalogue](https://www.harita.gov.tr/urunler/yukseklik-verileri-grid/1)
- **Local check.** On the expanded extract, five footprints of at least 120 m² lie within 25 m of the mapped sea boundary after removing the study-area boundary with a 0.1 m buffer. Sampling the same terrain triangles as the runtime at each footprint's bounding-box centre gave bases of 1.62–3.19 m above EGM2008 (median 3.12 m). The range across each exterior ring's vertices was 1.60–2.67 m. The sample bases are above the 0.32 m drawn sea plane and plausible for near-shore land. Their within-footprint variation shows why a single base needs scrutiny. Independent ground elevations and a visual comparison are still needed to establish accuracy and identify visible artefacts.

Keep the current grid pending a local comparison with a usable DTM. If access or redistribution terms block adoption, evaluate land-only interpolation near the mapped coastline and robust sampling of nearby land outside footprints. Compare both with the existing bases and adjacent quay and road elevations. Preserve slope where the land actually rises, treat corrected heights as estimates and compare the same shoreline views before proposing a pipeline change.

### Other candidates

- Marine/ferry traffic: AIS or ferry timetables. Runtime calls to external services are not allowed for geographic data (`docs/PROJECT_DECISIONS.md` §2), so any such data would have to be baked into static files.
- Road detail: add `width`, `lanes`, `bridge` to OSM by mapping; street-level imagery projects (licence to verify).
