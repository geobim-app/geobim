# geoBIM.app

**BIM x GIS = Geospatial Intelligence** · *Apps für den Ingenieurbau. openBIM. openSource.*

[Open the viewer](https://viewer.geobim.app) · [Demo](https://viewer.geobim.app/demo) · [Features](FEATURES.md) · [Changelog](CHANGELOG.md)

![License: MPL 2.0](https://img.shields.io/badge/License-MPL_2.0-brightgreen.svg)
![CesiumJS 1.148.1](https://img.shields.io/badge/CesiumJS-1.148.1-teal.svg)
![No build step](https://img.shields.io/badge/build-none-lightgrey.svg)

![Merendree bridge in split view: reality mesh as built (left) and IFC 4.3 model as designed (right)](.github/images/viewer-split-as-built-as-designed.jpg)

---

## What is geoBIM.app?

geoBIM.app is a web viewer for BIM and infrastructure models in their real surroundings. It streams
IFC models, reality meshes, point clouds and GIS data as OGC 3D Tiles with CesiumJS and places them on
terrain, imagery and city models — in the browser, without installation, for engineers, clients,
authorities and the public.

- **Open formats** — IFC 2x3 / 4 / 4.3 (incl. IfcAlignment), CityGML LoD1/LoD2, 3D Tiles 1.1, glTF, I3S, LAS/LAZ/E57,
  Gaussian splats, GeoJSON, Shapefile, KML, GPX, WMS/WMTS/WFS.
- **Own IFC tiler** — IFC files are converted on the geoBIM.app server with all property sets and
  their georeferencing (`IfcMapConversion`, `IfcSite`), no Cesium ion needed.
- **Works without an account** — guests get open terrain (Mapterhorn), open base maps and the demo
  scenes; Cesium ion is optional.

Part of a small family: the **geoBIM.app** web viewer (this repo), [ifc.geoBIM.app](https://github.com/geobim-app/ifc-geobim)
(IFC viewer for infrastructure, based on ifc-lite), the **geobim-tiler** (server-side IFC → 3D Tiles),
**geoBIM Desktop** (Unreal Engine 5 + Cesium for Unreal, same scene format) and the company website
[geobim.app](https://geobim.app). The tiler and the desktop app are not public.

---

## Features

**Models & data**
- Self-hosted 3D Tiles and GLB models, Cesium ion assets (own account via OAuth), Bentley iTwin iModels, ArcGIS I3S scene layers
- IFC, GLB and point cloud upload (up to 3 GB; IFC and point clouds are tiled on the server, GLBs keep their own materials); move, rotate and save the position of any model
- GIS files by drag & drop (GeoJSON, Shapefile, KML/KMZ, GPX, FlatGeobuf) with CRS from the file
- Gaussian splats as native 3D Tiles (`KHR_gaussian_splatting`)
- Rhino plugin (repo `geobim-rhino`, Rhino 8): upload the selection as IFC 4 or GLB with a plugin token (Account → Rhino plugin); a re-upload replaces the model under the same link

**Terrain & maps**
- Terrain: Mapterhorn (open DGM, no ion), ArcGIS World Elevation, Cesium World Terrain; heights via GCG2016 / EGM2008 geoid
- Base maps: TopPlusOpen, basemap.de, Bavarian DOP20/DTK, Esri, Bing / Google (ion), Terrain (DGM) with height bands, contours, UTM grid and hillshade; Google Photorealistic 3D Tiles, OSM Buildings, swissBUILDINGS3D (swisstopo)
- 59 verified WMS/WMTS/WFS presets, ArcGIS MapServer layers

**Inspect & analyse**
- IFC and Revit filters by class / category, element properties, hide and isolate elements
- Measurements (distance, area, height, vertical, coordinates in WGS84, UTM and Gauß-Krüger)
- Clipping polygons with excavation pit, section planes per model, sections along an IfcAlignment axis, a line or a plan — with a 2D drawing and SVG export
- Site analysis for a drawn site: contours, slope, aspect, cut & fill with volumes, elevation profiles; existing terrain as a LandXML TIN or DXF; grade a planum, level or with a gradient, or linked terraces, with slopes into the terrain and export the whole area with it (LandXML, DXF, GLB, GeoJSON, CSV, PNG, SVG export)
- 4D: construction schedule from the IFC (`IfcTask`) and stage sequencing from properties
- Split view (per model left / right, own base map left), sun and shadows, wind turbine shadow flicker

**Collaborate**
- Scenes: save camera, models, terrain, base map and sun — compatible with geoBIM Desktop's `SavedScenes.json`; demo scenes for everyone
- Share a scene with a link: you pick which models it carries; customers open it without an account, navigate, measure and comment; their comments appear live in your viewer
- Members: invited users get a model area of their own (upload, place, share)
- 3D annotations with categories and inspection data, BCF 2.1 export, saved views, screenshots

**Navigate & present**
- Panel UI with icon rail (default) or classic sidebar; works on phones
- Walk Mode (first person: WASD, mouse, gamepad, collision), Third-Person mode with a character, VR with WebXR (Meta Quest)
- Image-based lighting, HBAO, post-processing, Eye Dome Lighting for point clouds, performance presets (render resolution follows the screen's pixel density; desktops start in Balanced)

**Live data**
- OGC SensorThings API (FROST-Server, MQTT) for structural health monitoring, Pegelonline water levels

**Demo Mode** — open without sign-in: [viewer](https://viewer.geobim.app/demo) with the demo scenes,
[wind turbine shadow flicker](https://viewer.geobim.app/wea-shadow), [bridge inspection](https://viewer.geobim.app/bridge-inspector),
[StageTwin](https://viewer.geobim.app/stage-twin) (shareable 4D construction stages).

The full list with all files is in [FEATURES.md](FEATURES.md).

![Siegtalbrücke: 4D construction schedule from the IFC model, incremental launching in September 2032](.github/images/viewer-4d-construction-schedule.jpg)

---

## Do I need Cesium ion?

No. The viewer runs as a guest with open terrain and base maps, and self-hosted models need no ion at
all. A [Cesium ion](https://cesium.com/platform/cesium-ion/) account (free Community plan available)
adds Cesium World Terrain, Bing / Google imagery, Google Photorealistic 3D Tiles, OSM Buildings and your
own ion assets — connect it from the viewer. Check Cesium's [pricing](https://cesium.com/platform/cesium-ion/pricing/)
for commercial use.

Esri base maps without an API key are meant for development and non-commercial use; set
`GEOBIM_CONFIG.arcgis.apiKey` in `config.js` for production.

---

## Getting started (local)

Requirements: PHP 8 (the viewer needs its small PHP API), Git, a Firebase project for sign-in.

```bash
git clone https://github.com/geobim-app/geobim.git
cd geobim
cp config.example.js config.js     # fill in your Firebase web config
```

```powershell
.\dev\serve.ps1                    # http://localhost:8000/
```

- **Cesium ion (optional):** a token restricted to `http://localhost:8000` in `~/.geobim/ion-dev-token.txt`;
  `api/ion-config.php` hands it to the viewer. Without it the viewer runs like a guest.
- **Server models:** read-only from a folder of tilesets (`-ModelDir`, see `api/_dev.php`); they show
  after signing in with the owner account.
- **Not available locally:** uploads and their conversion, the owner session cookie. Test those on a server.
- **Checks before every commit** (Git Bash, UTF-8 locale): `LC_ALL=C.UTF-8 bash qa-check.sh` — must report 0 errors.
  The load-order check (section 13, `tools/depcheck.js`) needs its parser once: `cd tools && npm ci`.

## Self-hosting and forks

geoBIM.app is static files plus a PHP API under `api/`, served by Apache — no build step. For your own
installation:

- **Owner account:** set your email in `GEOBIM_OWNER_EMAILS` (`api/_owner_auth.php`) and in
  `labUsers` (`core.js`); the owner uploads, places, shares and deletes models.
- **Session secret:** `/etc/geobim/session-secret` (random string) signs the owner session cookie.
- **Members with a model area of their own (optional):** `/etc/geobim/members.json` on the server, e.g.
  `{"name@example.com": {"area": "smith", "label": "Smith", "uid": "<Firebase uid>", "quota_gb": 10}}`.
  A member uploads, places, deletes and shares only the models in `model/users/<area>/`; the owner sees
  them too, prefixed with the label. With `uid`, only that Firebase account gets the area; without it,
  any account with that address does, once Firebase has verified the address (the owner needs a verified
  address too). Format and rules: `api/_members.php`.
- **Models:** `model/` (not in git) holds self-hosted tilesets and GLBs; it must be writable by PHP
  (uploads, saved positions, share links).
- **IFC and point cloud conversion:** the upload hands files to a worker (`scripts/convert_pointcloud.py`)
  that uses py3dtiles for point clouds and the geobim-tiler for IFC. The tiler is not public, so a fork
  converts point clouds but not IFC; use Cesium ion's tiler for IFC instead.
- **Share links:** need the Firestore rules from [DEPLOYMENT.md](DEPLOYMENT.md).
- **Deployment** of geoBIM.app itself (GitHub Action → `staging` / `main`): [DEPLOYMENT.md](DEPLOYMENT.md).

---

## Architecture

| Layer | Technology |
|---|---|
| 3D rendering | CesiumJS 1.148.1 (CDN), 3D Tiles 1.1, PBR neutral tone mapping, HBAO |
| Front end | Vanilla JavaScript modules (IIFE) extending one global `BimViewer` object, no framework, no bundler |
| Back end | PHP 8 API (`api/`): model list and files, uploads, saved positions, share links, ion token |
| Conversion | geobim-tiler (IFC → 3D Tiles with properties and georeferencing), py3dtiles (point clouds), Cesium ion (optional) |
| Auth & data | Firebase Authentication (email / password), Firestore (comments, measurements, scenes) |
| Hosting | Apache on a single VPS, deployed by a GitHub Action |

Each feature is its own module (`feature-name.js` + `feature-name-styles.css`), loaded in a fixed
order from `index.html`. The module reference is at the end of [FEATURES.md](FEATURES.md); project
conventions for contributors are in [CLAUDE.md](CLAUDE.md).

---

## Data and credits

- **Demo scenes:** wind turbine "Animated Wind Turbine" by Glowbox 3D (CC BY 4.0) with live wind from
  Deutscher Wetterdienst via Bright Sky; Merendree reality mesh by erkki.bartczak, Geomatics Research
  Group, KU Leuven (CC BY 4.0); Medical-Dental test files by buildingSMART International (CC BY 4.0);
  terrain DGM1 © Bayerische Vermessungsverwaltung (CC BY 4.0); further IFC 4.3 models by geoBIM.
  Manhattan: [Manhattan in IFC](https://github.com/louistrue/manhattan-ifc) by Louis True and the
  Manhattan IFC contributors (CC BY 4.0, database ODbL 1.0; © OpenStreetMap contributors, NYC Open Data,
  MTA, Digital Reality Lab, Metron3D, Acediscovery), converted to 3D Tiles in 103 cells.
  Full credits appear in the viewer under *Data attribution*.
- **Terrain and maps:** Mapterhorn and its sources, BKG (TopPlusOpen, basemap.de, GCG2016), Bayerische
  Vermessungsverwaltung, swisstopo (swissBUILDINGS3D), NSGI (RDNAPTRANS2018 grid, CC BY 4.0), AHN via PDOK (CC0), Esri, Cesium ion.
- **Bridge monitoring demo** (`sensorthings.js`): a structural health monitoring scenario on
  [FROST-Server](https://github.com/FraunhoferIOSB/FROST-Server) (OGC SensorThings API 1.1), sensor
  typologies after U. Retze, *Beispielhafte Untersuchung zum Einsatz von Monitoringmethoden an einer
  Brücke*, Universität der Bundeswehr München
  ([PDF](https://athene-forschung.unibw.de/doc/85913/85913.pdf)); bridge mesh by the Geomatics Research
  Group, KU Leuven ([UAS-assisted bridge inspections](https://iiw.kuleuven.be/onderzoek/geomatics/uas-assisted-bridge-inspections)).

---

## License

Licensed under the [Mozilla Public License 2.0](LICENSE) (MPL-2.0). You may use, modify and
redistribute geoBIM.app, including commercially. Modified MPL-licensed files must stay under the MPL;
your own modules in separate files may use any license. The name and logo "geoBIM.app" are not covered
by the license.

## Contact

geoBIM.app is developed by [Christof Lorenz](https://www.linkedin.com/in/christoflorenz). Project
implementations, hosting, support and consulting on geospatial BIM, digital twins and CesiumJS:
[geobim.app](https://geobim.app) · [info@geobim.app](mailto:info@geobim.app).
