# geoBIM.app — Feature Reference

**CesiumJS 1.148.1** | Vanilla JavaScript | No build step

---

## 1. Authentication & Configuration

| Feature | Description | Files |
|---|---|---|
| Guest Access | The viewer opens without login as a guest with the restricted demo Cesium Ion token (read from the server, not in the repo). Guests don't see Ion terrain/imagery by ID, geoid, bathymetry, Gaussian Splats, Inspection, STA/IoT Live or Connect to Cesium ion. | `auth.js`, `auth-gate.js`, `auth-styles.css`, `api/ion-config.php` |
| Email/Password Login | Closable sign-in dialog opened from the sidebar ("Guest · Sign in") or the demo banners; account badge with Sign out. | `auth-gate.js`, `account-ui.js` |
| External Config | Firebase credentials in `config.js` (gitignored). Template provided as `config.example.js`. | `config.js`, `config.example.js` |
| Splash Screen | Branded landing page with About, Features and Shortcuts tabs and "Enter Viewer" button; version shown here and in the About dialog. | `splash-screen.js` |
| Privacy Policy | German privacy policy for viewer.geobim.app and beta.geobim.app at `/datenschutz` (also `/privacy`), linked from the splash screen and the About dialog: hosting and logs, browser storage and the two cookies (`geobim_owner`, `geobim_share`), Firebase sign-in and Firestore content, uploads and share links, and every external service the browser contacts, grouped by when (every visit, signed in / Cesium ion, only with a feature). A new external service needs a row there in the same commit. | `datenschutz.html`, `legal-styles.css`, `.htaccess` |
| Onboarding Tour | Spotlight tour on the first visit, guests included (not in `/demo`, share links or StageTwin): 9 steps in the panel UI (welcome, tools, account, load a model, element properties, measure, clip, sun & time, About & help), 4 on the phone (welcome, tools, search, ready), 6 in the classic sidebar; own tours for Bridge Inspector and WEA shadow. Modal: arrow keys page, Esc ends, focus stays in the tooltip, app shortcuts pause; follows resize and rotation. Restart via About & help → "Guided Tour" or About → "Take a guided tour". | `onboarding.js`, `onboarding-styles.css`, `panels-ui.js`, `ui-about-section.js` |
| Guests without Cesium ion | Without a sign-in (guest, `/demo`) nothing comes from Cesium ion: Mapterhorn open terrain, TopPlusOpen and the open base maps, server models from `model/guest-models.json`, the iTwin demo, OpenStreetMap Nominatim search; any remaining ion request fails fast. | `guest-no-ion.js` |
| Owner Session | `model/` (uploaded tilesets, GLBs, raw IFCs) is owner-only on the server: `api/model-file.php` checks an HttpOnly session cookie that this module sets after sign-in. Owner and members count only with a verified email address. Tile files (GLB, JSON, B3DM …) are sent gzip-compressed when the browser accepts it (about half the size for meshopt tiles). | `owner-session.js` |
| About & Feedback | About dialog with About, Features, Shortcuts and Feedback tabs (feedback stored in Firestore). | `about-feedback.js`, `ui-about-section.js` |
| Cesium Ion Connect | OAuth2 PKCE flow to link personal Cesium Ion accounts. Browse and load private assets. Token persistence via localStorage with automatic refresh. Falls back to server-side demo token. | `ion-auth.js`, `ion-auth-styles.css`, `api/ion-config.php` |

---

## 2. Asset & Model Management

| Feature | Description | Files |
|---|---|---|
| Cesium Ion Asset Loading | Load 3D Tiles from Ion via REST API. Guests see the live list of assets the demo token may read (`DEMO_ASSETS` as fallback). Tile content polling after flyTo. | `core.js`, `ui.js` |
| IFC Upload (own tiler) | Upload `.ifc`; the server tiler converts to 3D Tiles 1.1 (glTF + `EXT_mesh_features` + `EXT_structural_metadata`) with all property sets (`className`, `globalId`, …), georeferenced from `IfcMapConversion` / `IfcSite` / upload position, optional EPSG code and ±0.00 height; `alignments.json` for IfcAlignment. Owner only. | `pointcloud-upload.js`, `ui-assets-section.js`, `api/pointcloud-upload.php`, `scripts/convert_pointcloud.py` |
| Bentley iTwin Demo | "Load iTwin demo" in the Assets section: station iModel, surrounding-area iModel and reality mesh from the iTwin platform (CesiumJS Sandcastle sample, public share key, expires 2027-01-01) via `Cesium.ITwinData`, with five camera views (Birdseye, Station, Platform, Atrium, Roof). | `itwin-demo.js`, `itwin-demo-styles.css`, `core.js` `loadITwinModel()` |
| Your iModels (Preview) | Sign in with a Bentley account (OAuth2 + PKCE), pick an iTwin and an iModel (or enter an iModel ID) and load it as an asset; a missing mesh export is started and polled until it is complete. Element edges and 2D outlines of the export are hidden. | `itwin-models.js`, `itwin-auth.js`, `itwin-display.js` |
| Upload by Drag & Drop | Drop an IFC, CityGML, GLB or point cloud file on the viewer or the upload area; choice of height reference for IFC. A GLB is stored as is (no conversion) at Lon/Lat or the view centre; the API also takes a height above sea level (converted with the viewer's geoid) and `replace=<id>`. Owner and members. | `pointcloud-upload.js`, `ui-assets-section.js`, `api/pointcloud-upload.php`, `api/_geoid.php` |
| Member Model Areas | Invited accounts (server file `/etc/geobim/members.json`, optionally bound to a Firebase uid) get their own area `model/users/<area>/`: upload IFC, GLB and point clouds, place, delete and share only their own models, quota per member (default 10 GB). The owner sees all member models with a name prefix. With `"plugin_tokens": true` a member can create Rhino plugin tokens that upload into their area. | `owner-session.js`, `ui-assets-section.js`, `api/_members.php`, `api/_owner_auth.php` |
| GLB Materials | A GLB with its own material (texture, metallic, or a colour other than the exporters' neutral grey) keeps it and reflects the static KTX2 HDRI; GLBs without one get the procedural concrete shader as before ("PBR On/Off"). | `core.js`, `ibl.js` |
| Rhino plugin | geoBIM.app for Rhino (repo `geobim-rhino`, Rhino 8): `GeoBIMUpload` writes IFC 4 from the selected objects (one element per object, colours, `Pset_Rhino`, user text, IFC class from user text `IfcClass` or a layer named like `IfcWall`; georeferenced from map coordinates → `IfcMapConversion`, else the EarthAnchorPoint → `IfcSite` RefLatitude/RefLongitude + TrueNorth), uploads it with a plugin token, follows the conversion and opens `?model=<slug>`; the place search outside Switzerland can be switched off without a plugin update via `plugin/rhino.json`; the next upload of the same document replaces the model. Tokens: Account panel → Rhino plugin (create, copy once, revoke); owner and members with `plugin_tokens` (a token uploads into the model area of the account that created it; the owner sees and revokes all tokens); accepted only by upload, job status and `plugin-whoami.php`. | `plugin-tokens.js`, `model-link.js`, `api/plugin-tokens.php`, `api/_plugin_tokens.php`, `api/plugin-whoami.php`, `api/pointcloud-upload.php` |
| Point Cloud Upload | LAS/LAZ/E57/PLY up to 3 GB with progress bar; georeferenced LAS/LAZ land in place (CRS from header or UTM heuristic, GCG2016 geoid). Owner only. | `pointcloud-upload.js`, `api/pointcloud-upload.php`, `scripts/convert_pointcloud.py` |
| CityGML Upload | CityGML 1.0/2.0 (`.gml`, `.citygml`) with LoD1/LoD2 buildings becomes 3D Tiles on the server (`geobim_citygml.py` from the geobim-tiler, instead of Cesium ion's import): one feature per building with all attributes, generic attributes and address; roofs red, walls light grey. Placed by the file's `srsName` (AdV URNs, EPSG, compound), heights above sea level lifted via GCG2016/EGM2008; EPSG in the upload form only for files without one, Lon/Lat not used. Owner and members. | `ui-assets-section.js`, `pointcloud-upload.js`, `api/pointcloud-upload.php`, `scripts/convert_pointcloud.py` |
| Asset Visibility Toggle | Show/hide individual loaded assets. | `core.js`, `ui.js` |
| Asset Opacity Control | Adjust transparency per asset (0–1 slider). | `core.js`, `ui.js` |
| Asset Unloading | Remove assets from viewer with full cleanup of UI and references. | `core.js`, `ui.js` |
| Zoom to Asset | Fly camera to asset bounding sphere. | `core.js` |
| Transform Mode | Move and rotate any 3D Tiles asset or GLB in place with an Ion-style gizmo (axis arrows + heading ring); toolbar button or **X**. | `glb-gizmo.js` |

---

## 3. Layer & Terrain Management

| Feature | Description | Files |
|---|---|---|
| Basemap Switcher | With Cesium ion (signed in): Bing Aerial with Labels (default), Bing Aerial, Bing Roads, Google Maps Contour, Google Maps Sat Labels; for everyone: TopPlusOpen (default for guests), the open base maps and Esri base maps below, No Basemap. Never two at once. | `layerManager.js` |
| OGC Service Presets | 59 verified WMS/WMTS/WFS services as a grouped dropdown (international, Rhineland-Palatinate, Bavaria, Netherlands/PDOK, Norway); picking one fills the URL and runs discovery. | `layerManager.js`, `ui-layer-section.js` |
| Terrain Providers | Cesium World Terrain (default when signed in; with vertex normals for relief shading and a water mask), Cesium World Bathymetry, custom terrain via Ion Asset ID; Mapterhorn open terrain (no ion, default for guests); ArcGIS World Elevation. | `layerManager.js`, `mapterhorn-terrain.js`, `arcgis.js` |
| Ion Terrain & Imagery Assets | Ion assets of type TERRAIN / IMAGERY appear in the Layers section instead of the asset list. | `ion-layer-assets.js` |
| GIS Files | GeoJSON, Shapefile, KML/KMZ, GPX and FlatGeobuf by drag & drop or file picker, read in the browser: draped on the terrain or with the file's heights; CRS from the file (or picked), converted with proj4; attributes in the InfoBox. Nothing is uploaded. | `gis-files.js` |
| GPX Camera Flight | Play a timed GPX track: a marker runs along the track, the camera follows, looks from above or stays free; the clock (and sun) follows the track's time. | `gis-track-player.js` |
| Open Basemaps (BKG, Bavaria) | TopPlusOpen Grey (worldwide) and basemap.de color / grey (Germany only, official AdV base map), open data dl-de/by-2-0; Bavaria (geoservices.bayern.de, CC BY 4.0, Bavaria only): Orthophoto DOP20, City Map DOK, Topographic Map DTK25, Parcel Map (ALKIS), Terrain Relief. No Cesium ion — also for guests and share links. | `open-basemaps.js` |
| Terrain (DGM) basemap | A basemap that shows the terrain itself instead of imagery: hypsometric bands (one colour per contour interval), contours (every 5th bold), a metric grid on round UTM coordinates (EPSG shown, meridian convergence included) and hillshade. Contour interval, colour range and grid spacing follow the view; heights on NHN (GCG2016) or EGM2008. Legend panel with toggles for bands, contours, grid and hillshade. Works on every terrain; grid only in 3D. | `terrain-style.js` |
| ArcGIS | Esri World Imagery / Streets / Topographic / Light Gray Canvas / Dark Gray Canvas base maps; ArcGIS MapServer URLs as imagery layers in the OGC list; ArcGIS World Elevation terrain (lifted to the ellipsoid via GCG2016/EGM2008); I3S scene layers as assets (demo block „Esri ArcGIS“ in Assets: Turanga Library, San Francisco 3D, own SceneServer URL) with Building Scene Layer filters (Full model / Overview, disciplines, categories, level) and element fields in the InfoBox. Optional key `GEOBIM_CONFIG.arcgis.apiKey`. | `arcgis.js` |
| OSM Buildings | Toggle OpenStreetMap 3D building footprints. Auto-disabled when Google 3D Tiles active. | `core.js` |
| swissBUILDINGS3D | swisstopo buildings of Switzerland and Liechtenstein as 3D Tiles from `3d.geo.admin.ch` (the tileset map.geo.admin.ch uses: 3.0 Beta where available, else 2.0), in the 3D Layers list; no ion, also for guests. The tiles carry LN02 heights, so the layer is lifted by EGM2008 at the view centre, the same lift Mapterhorn gets — buildings and Mapterhorn terrain line up (roof heights within DACH_MIN–DACH_MAX, tested in Zürich and Zermatt). InfoBox shows EGID, object type, building and roof heights, capture and revision date. Credit "© swisstopo" while active. 3D mode only. | `swissbuildings3d.js`, `mapterhorn-terrain.js` |
| Google 3D Tiles | Photorealistic 3D buildings (Ion Asset 2275207). 3 quality presets: Performance, Balanced, Quality. | `core.js` |
| Globe Transparency | Toggle terrain translucency and adjust opacity (0–1) for underground viewing. | `core.js` |
| Globe Fade by Distance | Distance-based terrain transparency with configurable near/far alpha. | `core.js` |
| Underground Mode | Disable terrain collision detection for below-ground camera navigation. | `core.js` |

---

## 4. IFC & Revit Filtering

| Feature | Description | Files |
|---|---|---|
| IFC Entity Filter | Filter 3D Tiles by 42 IFC entity classes (IfcWall, IfcDoor, IfcBearing, etc.) with color-coded visualization. | `features.js`, `core.js` |
| IFC Auto-Detection | Auto-detect IFC property name (className, IfcEntity, etc.) from tile content; the value must start with `Ifc`. Assets without a detected property are not styled. | `features.js`, `core.js` |
| Revit Category Filter | Filter by 43 Revit categories with English/German name mapping, including the names used by German Revit exports (e.g., "Wände", "Fassadenpfosten", "Allgemeines Modell"). | `features.js`, `core.js` |
| Other (not listed) | Extra entry in both lists: while enabled, types not in the list stay visible and only deselected types are hidden. | `features.js`, `core.js` |
| Select/Deselect All | Bulk toggle all IFC entities or Revit categories on/off. | `features.js` |
| Manual Property Override | Override auto-detected IFC property name per asset via dropdown. | `features.js` |
| Storey Filter | Switch storeys on/off (geoBIM tiler `storey`, Revit level names); complete and ordered by elevation when the tileset lists its storeys in `extras.geobim.storeys`. | `model-scope.js` |
| Isolate | One element, one IFC class / Revit category or one storey; the rest is ghosted or hidden. **I** isolates the selected element, **Shift+I** or Esc ends it. | `model-scope.js` |

---

## 5. Feature Selection & Properties

| Feature | Description | Files |
|---|---|---|
| Element Selection | Left-click to select 3D elements. Lime green highlight on selection. | `features.js` |
| Property Display | Popup info box with properties grouped by: Identification, Geometry, Material, Building Physics, Manufacturer, OSM. | `features.js` |
| Silhouette Outline | Post-processing glow outline on selected elements. 6 color options, adjustable strength. | `features.js` |
| Hide Individual Elements | Click-to-hide mode (H key). Undo per element or show all (Shift+H). Persists across style changes. | `hideFeatures.js` |

---

## 6. Measurements

| Feature | Description | Files |
|---|---|---|
| Distance | Click 2 points. Shows total, horizontal, and vertical distance with glow line. | `measurement.js` |
| Area | Click 3+ points, right-click or Enter to finish. Polygon area + perimeter with semi-transparent fill. | `measurement.js` |
| Height over Terrain | Click one point. Shows height above terrain, terrain elevation, and WGS84 height. | `measurement.js` |
| Vertical Distance | Click 2 points. Shows +/- height difference with direction indicator. | `measurement.js` |
| Coordinate Picking | Click one point. Shows lat/lon (7 decimals), WGS84 height, terrain height, height above sea level, plus UTM (ETRS89 in Europe) and Gauß-Krüger (DHDN, BeTA2007 grid, Germany only). Copy-to-clipboard button. | `measurement.js`, `projected-coords.js` |
| Touch | On touchscreens a tap places clip points; Finish / Cancel bars replace right-click, Enter and Esc for clipping and measuring. | `touch-draw.js` |

---

## 7. Clipping & Section Planes

| Feature | Description | Files |
|---|---|---|
| Polygon Clipping | Draw arbitrary polygons via right-click. Cyan numbered markers, dashed lines. Min 3 points. | `clipping.js` |
| Rectangle Clipping | 3-point rectangle mode: corner 1, corner 2 (edge), corner 3 (width). Live preview. | `clipping.js` |
| Excavation Pit | Fills each clipping hole with a pit instead of a view through the globe: walls along the polygon edge from the terrain (Google 3D Tiles surface when on) down to a floor at lowest edge height − depth, teal cut edge. "Excavation pit" on/off and "Pit depth" 2–200 m (default 20 m) in the clip options, remembered per browser. Hidden when clipping is off, inverse or in split view. | `clipping-pit.js` |
| Per-Asset Clipping Planes | Axis-aligned section planes (X, Y, Z) per loaded tileset with flip and distance sliders. One asset at a time. Guarded against a CesiumJS crash when a plane collection is replaced. | `clipping-planes.js`, `clipping-planes-guard.js` |
| Alignment Section | Section plane perpendicular to an IfcAlignment axis, moved by station (slider, km+m input, ±1/±10 m steps), flip, look-along-axis camera, axis line with IfcReferent markers. Self-hosted IFC tilesets with `alignments.json` from the geobim tiler. | `alignment-section.js` |
| Cross Section (2D) | Cut edges of all elements at the alignment station as SVG in a floating panel (right of axis / above axis, grid, element hover, zoom and pan). Follows the station slider live; sliced in the browser from the tileset's GLB tiles. | `section-profile.js` |
| Placement save | Lon / Lat / Height fields for self-hosted IFC tilesets (synced with the gizmo), non-georeferenced tilesets load at the view centre like GLBs; owner-only "Save position" / "Reset" for tilesets (tileset.json root.transform) and GLBs (model/placements.json), verified server-side via Firebase ID token. | `placement-save.js`, `api/placement-save.php` |
| Inverse Clipping | Flip clipping inside/outside. | `clipping.js` |
| Terrain Clipping | Toggle terrain inclusion in clipping (Buildings Only vs. Buildings + Terrain). | `clipping.js` |
| Clipping Visualization | Show/hide cyan polygon fill while clipping stays active. | `clipping.js` |
| Polygon Management | Remove last polygon (DEL), remove specific polygon by ID, clear all, flip orientation (F). | `clipping.js` |

---

## 7a. Site Analysis (Terrain)

| Feature | Description | Files |
|---|---|---|
| Site area | Draw a polygon (right-click or tap adds points, double right-click or Enter finishes, Backspace undoes, Esc cancels) or a 2-corner rectangle, or take a clipping polygon. Several sites at once, each with area, perimeter, zoom and remove. Up to 25 km². | `site-analysis.js`, `ui-site-section.js` |
| Site list | One line per site with name, area and state (not analyzed, planum level, planums inside, plot boundary, warning when a grading crosses the plot); one card open at a time, its outline wider on the map. The card has the tabs Analysis, Grading and Export; a dot marks tabs with something shown on the map. Sites can be renamed (also on the map and in exports). Height source and grid resolution are folded under "Terrain data". | `site-analysis.js`, `ui-site-section.js` |
| Height source | **Mapterhorn DGM** (default): source tiles read directly at native resolution, orthometric, bare earth (≈ 1 m DGM in most of Germany, 30 m Copernicus elsewhere), independent of the terrain shown, no ion token. **Active terrain / Google 3D Tiles**: `sampleTerrainMostDetailed` / `sampleHeightMostDetailed` (loaded assets excluded), minus the geoid (GCG2016 / EGM2008) at the site centre. Shows the real data resolution and warns when the grid is finer. | `site-analysis.js`, `mapterhorn-terrain.js` (`sampleOrtho`, `dataZoomAt`) |
| Height source AHN (Netherlands) | Official ground model of the Netherlands (AHN DTM, 0.5 m, NAP, CC0), read as GeoTIFF from PDOK's WCS; larger areas in averaged 1 / 2.5 / 5 m cells. No ground height below buildings and on water: spanned smoothly, share shown and written into the exports. One-click switch for Dutch sites analyzed with Mapterhorn. | `site-analysis-ahn.js`, `projected-coords.js` |
| Height grid | 0.5–10 m cells, at most 250 000 per site (coarsened automatically with a note), sampled in blocks with progress and Cancel. Statistics: min / median / max height, mean slope, share steeper than 15°. | `site-analysis.js` |
| Terrain export (LandXML) | The sampled existing terrain of the site (area plus one grid cell) as a LandXML 1.2 TIN, e.g. as existing ground in Civil 3D: UTM/ETRS89 with EPSG, orthometric heights, source and attribution in the surface description. Not offered for Google 3D Tiles (surface model with buildings and trees). Note in the card above 100 000 points (≈ 130 bytes per point, at most ≈ 32 MB at 250 000 cells). | `site-analysis.js` |
| Terrain export (DXF) | The existing terrain for plain AutoCAD, one DXF R12 file with layers: site outline, minor and major contours as polylines at their elevation (interval as set in the card), heights as text, terrain surface as 3DFACE, and a text block with EPSG, height datum, units and source. UTM/ETRS89 in metres. The surface can be switched off; it is thinned to the resolution of the source data and to about 50 000 triangles. Not offered for Google 3D Tiles. | `site-analysis-dxf.js` |
| Export in RD New (Netherlands) | Sites in the Netherlands: LandXML and DXF exports (terrain, terrain with planum, planum and slopes) in Amersfoort / RD New (EPSG:28992) instead of UTM, chosen in the Export tab and remembered in the browser. Official RDNAPTRANS2018 grid. Heights are labelled "about NAP": the Mapterhorn terrain contains trees, roofs and coarse data in places. | `site-analysis-rd.js`, `projected-coords.js` |
| Contours | Marching squares on the grid, interval auto or 0.25–100 m, every 5th line bold and labelled, cut at the site boundary, ground polylines on terrain and 3D Tiles. Export GeoJSON (height as Z). | `site-analysis.js` |
| Slope / Aspect | Horn method; slope in 8 classes (0–2 … > 45°), aspect in 8 directions + flat (< 2°) with an aspect rose. Canvas rasters on ground rectangles with opacity and legend. Export PNG with legend. | `site-analysis.js`, `site-analysis-styles.css` |
| Cut & fill | Balanced grade level (cut = fill, bisection) or a fixed level; cut red, fill blue by depth; volumes, swell factor, connected regions with area and volume (click flies there). Export CSV (`;`, decimal comma) and PNG. | `site-analysis.js` |
| Elevation profile | Line with any number of points, sampled every 1 m (max. 5 000 points); floating panel with SVG chart, length, Δh, min / max, up / down, max grade over 10 m, vertical exaggeration (fit, 1–10×); hovering shows the point in 3D. Export CSV and SVG. | `site-analysis.js` |
| Grading | Planum (balanced incl. slopes, cut only = highest level without fill, fill only = lowest level without cut, both with slopes on that side only, or fixed level at the site centre), level or with a gradient of 0–15 % falling towards a compass direction or along the terrain (direction of the plane fitted to the site); slopes start at the planum height of the nearest edge point and run out to the existing terrain (default cut 1:1.5, fill 1:2): R = min(max(T, t − d/nF), t + d/nC). Volumes split into planum and slopes, slope edge line, optional depth raster. Applied to the terrain itself by wrapping the active heightmap provider (Mapterhorn, ArcGIS) — imagery, models, measurements, walk mode and profile follow; Cesium World Terrain / Google 3D Tiles: hint. Profile shows existing and graded line. Export LandXML 1.2 (graded + existing TIN, UTM/ETRS89 with EPSG) and GLB (local metres, origin in `asset.extras.geobim`). | `site-analysis.js` |
| Terraces | Graded sites linked into a terrace group ("Terraces: Link with…"): each keeps its planum (level or gradient, own level), the group samples one grid over all terraces plus the slope band, so no volume is counted twice; outside the planums R = min(max(T, max_i(P_i − d_i/nF_i)), min_i(P_i + d_i/nC_i)). "Balance all terraces" moves every planum by one common shift so cut = fill for the group (cut-only / fill-only terraces then get both slopes, with a note). Warning where terraces are too close for their slopes; one surface for terrain, profile, LandXML and GLB (`terraces` in `asset.extras.geobim`); saved with the scene; Unlink returns to single gradings. | `site-analysis.js` |
| Plot boundary check | Mark a site as plot boundary (checkbox in its card, dash-dotted outline, saved with scenes). Every grading is checked against it: overrun up to m, area, cut and fill outside, a table of the places by side with fly-to, and the area outside coloured on the map; otherwise the smallest distance to the boundary. Several marked sites count together. As fine as the grading grid. | `site-analysis-plot.js` |
| Planned terrain export | Terrain of a site with all applied gradings inside it built in (draw a larger site around the graded one). LandXML 1.2: one TIN of the whole area. DXF R12: planned and existing contours, planum edge and slope edge as 3D polylines, planned surface as 3DFACE (at most about 50,000 plus the edges), levels and volumes as text, each on its own layer. The planum outlines are triangle edges, so the planum is level up to its edge; the outer slope edge is as fine as the grid. UTM/ETRS89 with EPSG. A note says when a grading reaches beyond the area. | `site-analysis-planned.js` |
| Scenes | Sites, settings, layers (visibility, opacity), cut & fill settings and the profile are saved with a scene (field `siteAnalysis`, plus a summary of the results); grids are sampled again and layers recomputed when the scene is loaded. Loading a scene without the field, or "New empty scene", removes the sites. Not in share links. | `site-analysis-scenes.js`, `site-analysis.js` |

---

## 7b. Route (Alignment & Earthworks)

| Feature | Description | Files |
|---|---|---|
| Draw a Route | Tangent points on the map (right-click or tap), dragged later; insert and remove points. A radius per point; if curves do not fit, the largest possible radius is given. Calculated in UTM, in RD New in the Netherlands. | `route-design.js`, `ui-route-section.js`, `route-geometry.js` |
| Trace a Track | “Trace track”: points along an existing track or a rough line become straights and curves with even radii, as few as an adjustable distance allows (starts at 1 m). Shows the largest distance to the traced points, also after changes by hand; saved with the route. | `route-trace.js`, `route-design.js` |
| Suggested Radii | “Suggest radii” in the Axis tab sets every radius from speed, side friction, crossfall, vehicles and the room between the points, with the reason per point; too tight curves are marked with the possible speed. Undo. Assumptions are editable, no check against a standard. | `route-design.js`, `route-geometry.js` |
| Gradient | Starts along the smoothed terrain within the largest grade; grade points with station, height and vertical curve radius in a table. | `route-design.js`, `route-geometry.js` |
| Cross-section | Widths, crossfall (crown or one way), pavement depth, cut and fill slopes. V-shaped ditch on the left, right or both sides, built where that side lies in cut. Topsoil stripping in cm. Passing places and other stretches get their own widths and slopes from station to station, with an even transition. | `route-design.js`, `route-earthworks.js` |
| Earthworks | Cut, fill, surplus or missing volume, topsoil as a volume of its own (cut and fill then count from the stripped terrain), greatest cut and fill on the axis; warnings with stations (tight curves, overlapping slopes, missing heights). Height sources as in the site analysis. Concept study, not for construction. | `route-design.js`, `route-earthworks.js` |
| Elevation View | Gradient over the terrain with cut and fill, mass curve below; grade points are dragged with live volumes, the pointer shows the station on the map. Phones: view only. | `route-profile.js` |
| Cross-section View | Terrain, formation level, slopes, pavement and areas of cut and fill at one station, same scale in both directions; follows the pointer in the elevation view or a typed station, shown as a line on the map. | `route-section-view.js`, `route-earthworks.js` |
| Route in the Terrain | Earthworks change the terrain of the map down to the formation level, the road lies on it as a surface; mountain button per route. Needs Mapterhorn or ArcGIS terrain, with a note otherwise. A route wins over a planum of the site analysis; volumes count from the original terrain. | `route-terrain.js`, `route-earthworks.js`, `site-analysis.js` |
| Saved with Scenes | Routes with points, gradient, section and settings are saved and shared with a scene; terrain heights are loaded again. | `route-scenes.js`, `route-design.js` |
| Export | LandXML 1.2 (alignment, profile, existing terrain and formation level as surfaces), DXF R12 (axis with true arcs, stations, edges, limits of the earthworks), CSV (stations with heights, areas, volumes), IFC 4.3 (`IfcAlignment` with gradient, start station and coordinate system; no road body), in the projected coordinates of the route. | `route-export.js`, `route-ifc.js`, `site-analysis-dxf.js` |
| Optimise | Looks for a cheaper route from editable prices (cut, fill, surplus, missing fill, metre of road): gradient only, with radii, or with tangent points moved by up to an adjustable distance. Ends, largest grade, smallest vertical curve and radius are kept; no-go areas of a route from “Find routes” too. Before / now table, undo. A good solution, not proven to be the best one. | `route-optimize.js`, `route-optimize-ui.js` |
| Find routes between points | Start, end and up to eight points to pass on the map; up to five different routes are looked for within the largest grade, smallest radius and vertical curve, up to 5 km. No-go areas drawn by hand or taken from the polygons of visible GIS files are kept free of road and slopes. Routes in colour on the map and in a table (cost, length, cut, fill, balance, deepest cut, highest fill, grade, radius); “Use” turns one into a normal route. Optionally with bridges and tunnels where they are cheaper than earthworks. Runs in the background, can be cancelled. Land and crossings are not included |
| Bridges and Tunnels | Stretches without earthworks, entered from station to station in the Section tab or chosen by “Optimise” and “Find routes” from prices per metre and per structure, above an adjustable height of fill or depth of cut; optionally they may cross no-go areas, e.g. water. Shown on the map, in the elevation view, cross-section and exports. A bridge is drawn as a plain slab. Only lengths are counted: abutments, piers and portals are not designed. | `route-earthworks.js`, `route-optimize.js`, `route-search.js`, `route-design.js`, `route-terrain.js` |
| Haulage | Balanced stretches of the mass curve with volume, direction and average haul, and where earth is left over or missing. | `route-earthworks.js`, `route-design.js`, `route-profile.js` |
| Volumes per Section | Table with cut, fill and mass curve in even steps along the route. | `route-design.js`, `route-earthworks.js` |
| Checks | `node tools/route-check.js` compares the calculation with cases of known result. | `tools/route-check.js` |

---

## 8. Annotations & Comments

| Feature | Description | Files |
|---|---|---|
| Point Comments | Right-click to place annotation with title, text, category, and priority. SVG billboard marker. | `comments.js` |
| Area Annotations | Right-click 3+ points to draw polygon annotation with fill, outline, and center label. Calculates area. | `comments.js` |
| Categories | General, Architecture, Structure, MEP, Issue, Question. | `comments.js` |
| Priorities | Low, Normal, High (color-coded markers). | `comments.js` |
| Firestore Persistence | CRUD operations on shared Firestore collection. Real-time sync across users. | `comments.js` |
| Comment Fly-To | Click comment in list to fly camera to annotation location. | `comments.js` |
| Edit & Delete | Edit existing comments via dialog. Delete individual or all comments. | `comments.js` |
| Visibility Toggle | Show/hide all comments at once. | `comments.js` |
| Comment Dialog | Modal with title, text, category, and priority selectors. Auto-positioned near click location. | `comments.js`, `index.html`, `ui-comments-section.js` |
| BCF Export | Comments as BCF 2.1 ZIP (schema-compliant) with viewpoint and snapshot. | `bcf-export.js` |
| Inspection | Bridge / infrastructure inspection data on comments (condition rating, damage data) and an inspection report. | `inspection.js`, `inspection-report.js` |

---

## 9. Z-Offset (Vertical Positioning)

| Feature | Description | Files |
|---|---|---|
| Per-Asset Z-Offset | Slider -70m to +70m per asset. Relative to original position, no terrain calculation. | `z-offset.js` |
| Global Z-Offset | Shift+PageUp/Down to raise/lower all visible assets by 1m increments. | `ui-z-offset-extension.js` |

---

## 10. Saved Views

| Feature | Description | Files |
|---|---|---|
| Save View | Capture camera position, orientation, Google Tiles state, and clipping state. | `features.js` |
| Load View | Restore saved view with camera and scene state. Keys 1–9 for quick load. | `features.js` |
| Delete View | Remove saved view by slot number. | `features.js` |
| View List | UI list showing slot number, capture time, and altitude. | `features.js`, `ui.js`, `ui-views-section.js` |
| Keys 1–9 | Load the saved view in that slot (not while walking, measuring, commenting or typing); a new view takes the lowest free slot. | `view-flights.js` |
| Camera Flights | Orbit, fly over or a tour through the saved views, with selectable duration; Esc, Stop or any input in the view ends it. | `view-flights.js` |
| Screenshot | PNG of the 3D view with logo and the data credits drawn in; toolbar button or **F9**. | `screenshot.js` |

---

## 11. Split-Screen View

| Feature | Description | Files |
|---|---|---|
| Split Mode | Divide viewport into left/right halves for before/after comparison. | `core.js`, `ui.js` |
| Google Tiles Split | Left copy of Google 3D Tiles created automatically for side-by-side view. | `ui.js` |
| Slider Control | Draggable horizontal separator to adjust split position. | `ui.js` |
| Side per Asset | L / Both / R per loaded asset and per WMS/WMTS layer (e.g. as-built left, design right); WFS and entities stay on both sides. | `split-compare.js` |
| Left Basemap | A different basemap for the left side (e.g. aerial left, topographic right). | `split-compare.js` |

---

## 11a. Share a Scene with a Link

| Feature | Description | Files |
|---|---|---|
| Share Link | Owner creates an unguessable link (`/s/<token>`, 128 bit) for a saved scene; the server freezes and cleans the scene (only self-hosted models of this site, open terrain and basemaps, no Cesium ion). The dialog lists the scene's server models with checkboxes (visible ones ticked, hidden ones not): only ticked models go into the link. Optional expiry date, revocable. | `scenes-share.js`, `api/share-*.php`, `api/_shares.php` |
| Customer View | No account, no login: the scene loads with its models, the customer can navigate, pick a base map, measure, comment and look at sun & shadows (always the panel UI: rail with Layers (base maps only), Visibility (hide elements by click, H), Measure, Comments and Sun & time; reduced Loaded list per model: fly to, show/hide and the section tool (IfcAlignment axis, line, plan); Home flies back to the shared view; no bottom toolbar; walk, transform and saved-view shortcuts blocked); file drops are blocked. | `share-view.js` |
| Model Access | Opening a link sets the HttpOnly cookie `geobim_share`; `model-file.php` and `models.php` then allow exactly the link's models, until it is revoked or expires. | `api/_shares.php`, `api/model-file.php`, `api/models.php` |
| Customer Comments | Stored per link in Firestore `share_comments/<token>/comments`; the owner reads and deletes them in the share dialog, and sees them live in the viewer when loading the scene (3D markers and "Customer" entries in the comments list; fly to, edit, delete). Rules: see `DEPLOYMENT.md`. | `share-view.js`, `scenes-share.js`, `share-comments-host.js`, `comments.js` |
| Per Site | Links live in `model/.shares/` of each site: a beta link does not work on geobim.app and vice versa. | `api/_shares.php` |

---

## 11b. Demo Scenes

| Feature | Description | Files |
|---|---|---|
| Demo Scenes | The 7 demo scenes of geoBIM Desktop (Unreal `Demo/DemoScenes.json`) in the Scenes panel for everyone, guests included: wind turbine, Merendree as built vs as designed, Deichbrücke swing bridge, hollow box girder, medical-dental clinic (5 disciplines), iTwin station, Siegtalbrücke 4D. Read-only (never saved), open terrain and Esri imagery. | `demo-scenes.js`, `demo-scenes.json` |
| Demo Extras | Merendree opens in Split View (as built left, as designed right), Siegtalbrücke with the construction schedule (4D) bar, the hollow box girder with the alignment section, the wind turbine with the WEA shadow study (see 27). Switching scenes closes them. | `demo-scenes.js`, `wea-scene.js` |
| Demo Credits | Model credits (from the Desktop `CREDITS.txt`) under the list and in "Data attribution"; `[text](https://…)` in a credit line becomes a link (repository, licences, sources). | `demo-scenes.js` |
| Demo Manhattan | "Manhattan in IFC" (louistrue/manhattan-ifc, IFC4X3, 252,414 elements) as a web-only demo scene: the whole island in 103 cells of 2 km, starting on the Midtown skyline. A "Views" list under the demo scenes flies to 13 landmarks (Empire State, Chrysler, One Vanderbilt, Grand Central, NY Public Library, St Patrick's, 30 Rockefeller Plaza, 432 Park Avenue, Guggenheim, Woolworth, One World Trade Center, Brooklyn Bridge, Statue of Liberty). A second group "Interiors" puts the camera inside 21 modelled rooms, taken from the project's own render cameras (Woolworth mosaic lobby, NYPL Rose Main Reading Room, Guggenheim rotunda, Rainbow Room, SUMMIT, Edge, Steinway Hall and more). A second scene, "Grand Central Terminal", loads the terminal at full detail from its own tileset (2,144 elements) with seven views of the Main Concourse, Vanderbilt Hall and the 42nd Street facade; the terrain over the terminal is cut away so the floors below street level show. The scene sets the tile detail of its model to 12 ("Balanced" 3 would load well over 1 GB); the next quality preset sets it back. Credits: Louis True and contributors, CC BY 4.0 / ODbL. | `demo-scene-views.js`, `demo-scenes.json` |
| Demo Models | Folders in `model/` with the Desktop demo names, listed in `guest-models.json` (server data, not in git). | `model/` |

---

## 11c. Scenes

| Feature | Description | Files |
|---|---|---|
| Save & Load | Save the current state as a scene (camera, assets with visibility, base map / Google 3D Tiles, terrain, sun time, site analysis); load, update, rename, delete, new empty scene. Loading replaces the current state; whatever cannot be restored is listed afterwards. | `scenes.js`, `ui-scenes-section.js` |
| Desktop Format | Same JSON as geoBIM Desktop's `SavedScenes.json`; import / export as a file. Fields the web does not restore yet (hidden elements, cuts, measurements, annotations, placements) are kept in the file. | `scenes.js` |
| Storage | Signed in: Firestore collection `scenes` (one document per scene); guests: localStorage; on a Firestore error localStorage per account. | `scenes-store.js` |

---

## 12. Lighting & Rendering

| Feature | Description | Files |
|---|---|---|
| Dynamic Lighting | Sun-based shadows with globe lighting, dynamic atmosphere, and time-of-day control. Cesium World Terrain is reloaded with vertex normals only while it is the active terrain; Mapterhorn, ArcGIS, ion terrain assets and guests keep their terrain. | `lighting.js` |
| Time Presets | Dawn, Morning, Noon, Afternoon, Sunset, Dusk, Night, Midnight. | `lighting.js` |
| Time Animation | Animate sun position with adjustable speed multiplier. | `lighting.js` |
| Shadow Quality | Soft shadows, normal offset; max distance (500–2000 m) and map size (2048/4096) per preset — Dynamic Lighting keeps the preset's values. Bias raised for city-scale tilesets (normal offset 0.3 m, depth bias 0.0003), so lit facades show no stripes (shadow acne). | `lighting.js`, `core.js` |
| Shadow Intensity | Adjustable darkness (0–1). Default 0.4. | `lighting.js` |
| Sun Intensity | 3.0 (`BimViewer.defaultSunIntensity`, also with dynamic lighting; Cesium's own default is 2.0); PBR Neutral tone mapping prevents overexposure on white BIM surfaces. | `core.js`, `lighting.js` |
| IBL (Dynamic) | Reflections and diffuse light from the CesiumJS environmentMapManager (sky and atmosphere around the model), both follow sun position and time of day. Sun at intensity 3.0. | `ibl.js`, `core.js` |
| IBL (Static) | Pre-baked KTX2 cubemap (Kiara 6 Afternoon) for consistent outdoor lighting. | `ibl.js` |
| IBL Diffuse/Specular | Independent sliders for diffuse and specular IBL contribution (0.6 / 0.7 default). IBL off = sun light only. | `ibl.js` |
| SSAO | Screen-space ambient occlusion. Configurable intensity, bias, directions, step size, blur. Optimized for BIM geometry. | `core.js` |
| PBR Neutral Tone Mapping | Prevents overexposure on bright surfaces. Applied at viewer init. | `core.js` |
| FXAA | Fast approximate anti-aliasing (Performance preset), toggle in Settings. | `core.js` |
| MSAA | Multi-sample anti-aliasing (4x, Balanced preset and above). | `core.js` |
| HDR | High dynamic range rendering toggle. | `core.js` |
| Atmosphere Presets | Named sky / globe atmosphere presets combined with post-processing (used by the WEA digital twin). | `atmosphere.js` |
| Lighting Section | Sun, shadows, AO and time controls; date & time in local civil time in the panel UI. | `ui-lighting-section.js` |

---

## 12a. Post-Processing Effects

| Feature | Description | Files |
|---|---|---|
| Bloom | Cesium built-in bloom with configurable contrast, brightness, sigma, stepSize. | `postfx.js` |
| Lens Flare | Cesium built-in lens flare with intensity, distortion, ghostDispersal, haloWidth. | `postfx.js` |
| Vignette | Custom GLSL vignette with adjustable strength and radius. | `postfx.js` |
| Color Grading | Custom GLSL post-process: contrast, saturation, warmth, brightness. | `postfx.js` |
| Cinematic Preset | One-click preset: MSAA 4x + Bloom + Lens Flare + Vignette + SSAO + 1.5× device resolution (up to 3). | `postfx.js`, `core.js` |
| Mobile Compatibility | All effects wrapped in try/catch for WebGL fallback on mobile devices. | `postfx.js` |

---

## 13. Point Cloud Support

| Feature | Description | Files |
|---|---|---|
| Auto-Detection | Detect point clouds by tile URI (.pnts), Ion asset metadata, or IFC property absence. | `pointcloud.js` |
| Eye Dome Lighting | EDL post-processing for depth perception. Adjustable strength and radius. | `pointcloud.js` |
| Color Modes | RGB (original), Height gradient, Intensity, Classification (ASPRS colors). | `pointcloud.js` |
| Point Size | Base pixel size (0.5–10px). Default 2.0. | `pointcloud.js` |
| Distance Attenuation | Scale points by camera distance. Max attenuation factor 1–10. | `pointcloud.js` |
| Geometric Error Scale | LOD quality multiplier (0.5–3.0). | `pointcloud.js` |
| Back Face Culling | Performance toggle for culling back-facing points. | `pointcloud.js` |
| Presets | Quality (EDL 1.5x, size 3), Performance (no EDL, size 1.5), Detailed (EDL 2x, size 4). | `pointcloud.js`, `ui-pointcloud-section.js` |
| Hide Classes | Switch ASPRS classes on/off. | `pointcloud.js` |
| Auto Colour | Point clouds without colours (RGB = 0 from py3dtiles) show classification or intensity instead of black. | `pointcloud-autocolor.js` |

---

## 3D Gaussian Splatting

| Feature | Description | Files |
|---|---|---|
| Splat loading | Load 3D Gaussian Splat reconstructions as native Cesium 3D Tiles (glTF `KHR_gaussian_splatting`, GPU-decoded since CesiumJS 1.135). Source via self-hosted `tileset.json` URL or Cesium Ion asset id. | `splat.js` |
| Isolated registry | Splats live in `BimViewer.splat.instances` (not `loadedAssets`) and are shielded from the lighting monitor, IBL, IFC/Revit filters and PBR shaders, which would otherwise break splat rendering. | `splat.js` |
| Placement | Per-instance height (along ellipsoid normal), terrain clamp, ENU-local orientation (x/y/z), uniform scale, and horizontal position — all non-cumulative via a stored baseline transform. | `splat.js` |
| Interactive gizmo | Select a splat from the sidebar list, then drag handles to move (globe), change height, or rotate; scale via slider. Esc deselects. **Note:** the gizmo (and move/rotate/height) only works for self-hosted splats whose georeferencing is baked into `tileset.json` `root.transform`. Ion-loaded splats typically carry their georeference in the tile content (ECEF-baked geometry, identity root transform), so the gizmo anchor falls at the earth's centre and has no visible effect — reposition Ion splats via the normal asset pipeline (z-offset) instead. | `splat-gizmo.js` |
| Saved view | A splat can carry a saved camera view used for the initial flight and the per-row "fly to" button. | `splat.js` |
| Dataset attribution | A splat `tileset.json` can carry mandatory author/license attribution under `asset.extras.attribution`. It is surfaced as an always-visible, clickable Cesium on-screen credit (bottom-right) while the splat is loaded & visible — for licenses (e.g. Teleportour / Andrii Shramko drone scans) that require explicit attribution with active links. Travels with the data; works for any self-hosted dataset. | `splat.js` |
| Sidebar UI | "Gaussian Splats" section: URL/Ion-id input, terrain-clamp checkbox, demo buttons (Wilhelmina, Reichsburg Cochem), per-instance height / rotation / scale sliders, gizmo toggle. | `ui-splat-section.js`, `splat-ui.js`, `splat-styles.css` |

> **Note:** there is no runtime "Detail/SSE" slider — on CesiumJS 1.141 a large splat tileset's LOD is governed by the internal splat budget (auto-scales SSE to the GPU texture cap), so a manual SSE value has little to no visible effect. `BimViewer.setSplatSSE(id, n)` remains as a console/API hook.

### Dataset attribution template

To attach required author/license attribution to any self-hosted splat, add an
`extras.attribution` block to the `asset` object in its `tileset.json` (Cesium
returns it via `tileset.asset.extras`; `splat.js` turns `html` into an on-screen
credit). Ship the full license text alongside the tiles (e.g. `LICENSE.txt`) and
link it from `html` / `licenseUrl`:

```json
{
  "asset": {
    "version": "1.1",
    "extras": {
      "attribution": {
        "text": "3D scanning data created and provided by Andrii Shramko, Teleportour.",
        "html": "3D scanning data created and provided by <a href=\"https://www.linkedin.com/in/andrii-shramko/\" target=\"_blank\" rel=\"noopener\">Andrii Shramko</a>, <a href=\"https://www.linkedin.com/company/teleportour/\" target=\"_blank\" rel=\"noopener\">Teleportour</a> (<a href=\"https://teleportour.com\" target=\"_blank\" rel=\"noopener\">teleportour.com</a>) — <a href=\"https://geobim.app/data/tiles/gauss/<dataset>/LICENSE.txt\" target=\"_blank\" rel=\"noopener\">License (no releases)</a>",
        "licenseUrl": "https://geobim.app/data/tiles/gauss/<dataset>/LICENSE.txt",
        "required": true
      }
    }
  }
}
```

The credit appears whenever the splat is loaded & visible and is removed on
hide/remove. Keep `html` self-contained (absolute URLs) so it stays valid wherever
the credit is rendered. Links must remain active and clickable per the license.

---

## 14. Performance Management

| Feature | Description | Files |
|---|---|---|
| 4 Performance Presets | Performance, Balanced, Quality, Ultra — control SSAO (Quality and up), shadows (map size 2048/4096), LOD, tile cache, anti-aliasing, render resolution. | `core.js` |
| Start Preset | Starts in Balanced; phones and tablets (touch as primary pointer, no hover) start in Performance. A preset picked in Settings is remembered per browser. The Settings dropdown shows the active preset. | `core.js`, `ui-settings-section.js` |
| Render Resolution | Render pixels per CSS pixel follow `devicePixelRatio` up to a cap per preset: Performance 1.0 (CSS pixels, as before), Balanced 1.5, Quality/Ultra 2. Follows a move to another monitor and browser zoom; fixed point-cloud point sizes keep their on-screen size. | `render-resolution.js`, `pointcloud.js` |
| Adaptive AO | The SSAO bias follows the camera height: the preset's or the slider's value below 20 m, rising to 0.7 at 150 m. From the air, facades show no stripes from recessed windows and depth noise; close up, corners and contact shading stay as before. | `ao-adaptive.js` |
| Tileset-Level Settings | `maximumScreenSpaceError`, `cacheBytes` / `maximumCacheOverflowBytes`, `skipLevelOfDetail`, `cullRequestsWhileMoving`, `preloadWhenHidden`, `dynamicScreenSpaceError` applied per tileset. | `core.js` |
| Google 3D Tiles Protection | `skipLevelOfDetail` forced false for Google tiles to prevent black crack artifacts. | `core.js` |
| New Asset Auto-Config | Newly loaded tilesets — Ion assets and server models — receive the current performance preset, environment map and IBL settings. | `core.js` |
| Settings Section | Performance preset, post-processing, silhouette, ambient occlusion, IBL, underground view; VR settings when a headset is available. | `ui-settings-section.js` |

---

## 15. User Interface

| Feature | Description | Files |
|---|---|---|
| Panel UI (default) | Icon rail on the left with floating panels (one section per panel, shared with the classic UI, never cloned); account panel at the top; search bar instead of the Cesium geocoder; date & time in Sun & time instead of the timeline. Default on every host; share links always use it. | `panels-ui.js`, `panels-ui.css`, `panels-ui-loader.js` |
| Phone Layout | ≤ 720 px: bottom tab bar (Assets, Layers, Measure, Sun & time, More), panels as bottom sheets (swipe down to close); Walk and Transform under More. | `panels-ui.js` |
| Classic Sidebar | Collapsible sidebar with sections and a bottom toolbar (Measure & Clip, Visibility, Lighting, Walk, Transform, Screenshot, Help); "Switch to classic sidebar" or `?ui=classic`, remembered per browser; "New interface" switches back. WEA shadow, Bridge Inspector and StageTwin stay classic. | `ui.js`, `ui-*-section.js`, `panels-ui-loader.js` |
| Toggle with M | Hides / shows the rail and panels (classic: the sidebar). | `panels-ui.js`, `ui.js` |
| Per-Asset Controls | Loaded list per model: fly to, show/hide, remove, sequencing / 4D, section tool, details with opacity and z-offset. | `ui.js`, `ui-helpers-modern.js` |
| Credits | Cesium credits (ion logo, data sources, "Data attribution") compact and half-transparent at the bottom right, fully opaque on hover or focus; the ion logo stays in the main window (Cesium ion terms 2.2.3). | `credits-styles.css` |
| Status Messages | Floating notifications (success/error/warning/loading) with auto-dismiss. | `core.js` |
| Mode Indicators | Overlay text for active modes: Drawing, Hide, Comment, Isolate, Walk. | various |
| Empty States | Placeholder messages when no assets, comments, or hidden features exist. | `ui-helpers-modern.js` |

### Sections

Panel UI rail (Lucide icon) and classic sidebar show the same sections; the panel UI groups them on the rail.

| Section | Icon | Content | Files |
|---|---|---|---|
| Account & layout | `user` | Sign in / out, Cesium ion connection, switch to classic sidebar | `panels-ui.js`, `account-ui.js` |
| Assets | `box` | Ion assets, server models, iTwin, Esri ArcGIS, upload, loaded list | `ui-assets-section.js` |
| Layers | `layers` | Terrain, base maps, OGC services, GIS files, 3D layers | `ui-layer-section.js` |
| Point Cloud Settings | `cloud` | EDL, point size, colour mode, classes, presets | `ui-pointcloud-section.js` |
| Gaussian Splats | | Splat loading and placement (not for guests) | `ui-splat-section.js` |
| Model filter | `building-2` | IFC / Revit filter, storeys, isolate | `ui-ifc-section.js`, `ui-revit-section.js`, `model-scope.js` |
| Visibility | `eye` | Hide mode, hidden elements list | `ui-visibility-section.js` |
| Annotations | `message-square` | Comments, area annotations, BCF export | `ui-comments-section.js` |
| Inspection | | Inspection workflow (not for guests) | `inspection.js` |
| Measure | `ruler` | Measurement tools | `ui-drawing-section.js` |
| Clip | `scissors` | Clipping polygon / rectangle, excavation pit | `ui-clipping-extension.js`, `clipping-pit.js` |
| Site Analysis | `mountain` | Terrain analysis and grading | `ui-site-section.js` |
| Split view | `columns-2` | Split screen, side per asset, left base map | `ui-split-section.js` |
| Sun & time | `sun` | Lighting, shadows, date & time | `ui-lighting-section.js` |
| Saved views | `bookmark` | Views, keys 1–9, camera flights | `ui-views-section.js` |
| Scenes | `clapperboard` | Scenes, demo scenes, share links | `ui-scenes-section.js` |
| Settings | `settings` | Performance, rendering, VR settings | `ui-settings-section.js` |
| About & help | `info` | About, shortcuts, feedback, tour | `ui-about-section.js` |

---

## 16. Keyboard Shortcuts

| Key | Action | File |
|---|---|---|
| **M** | Toggle panels / sidebar | `panels-ui.js`, `ui.js` |
| **G** | Toggle first-person walk mode | `firstperson.js` |
| **V** | In walk mode: switch first / third person | `thirdperson.js` |
| **T** | Set Player Start | `thirdperson.js` |
| **WASD**, **Shift**, **Q/E** | Walk, sprint, fly up / sink and land (walk mode) | `firstperson.js` |
| **X** | Transform mode (move / rotate assets) | `glb-gizmo.js` |
| **I** | Isolate the selected element | `model-scope.js` |
| **Shift+I** | End isolate | `model-scope.js` |
| **F9** | Screenshot as PNG | `screenshot.js` |
| **W** | Toggle WEA shadow panel (not in walk mode) | `wea-shadow.js` |
| **B** | Toggle SIB bridge generator panel | `sib.js` |
| **H** | Toggle hide mode | `hideFeatures.js` |
| **Shift+H** | Show all hidden elements | `hideFeatures.js` |
| **C** | Toggle point comment mode | `comments.js` |
| **A** | Switch to area annotation mode | `comments.js` |
| **P** | Toggle polygon clipping mode | `clipping.js` |
| **R** | Toggle rectangle clipping mode | `clipping.js` |
| **ENTER** | Finish polygon/area annotation | `clipping.js`, `comments.js` |
| **ESC** | Cancel drawing/annotation/clipping | `clipping.js`, `comments.js` |
| **DELETE** | Remove last clipping polygon | `clipping.js` |
| **F** | Flip last polygon orientation | `clipping.js` |
| **V** | Toggle clipping visualization (not in walk mode) | `clipping.js` |
| **1–9** | Load saved view slot | `view-flights.js` |
| **ESC** | Also: stop a camera flight, exit walk / transform / isolate | `view-flights.js`, `firstperson.js`, `glb-gizmo.js`, `model-scope.js` |
| **Backspace** | Remove the last point while drawing a site | `site-analysis.js` |
| **Shift+PageUp** | Raise all visible assets +1m | `ui-z-offset-extension.js` |
| **Shift+PageDown** | Lower all visible assets -1m | `ui-z-offset-extension.js` |

---

## 17. Localization

| Feature | Description | Files |
|---|---|---|
| German/English Category Mapping | Revit categories auto-translated: "Wände" → "Walls", "Türen" → "Doors", etc. (34+ mappings). | `core.js` |

---

## 18. Error Handling & Recovery

| Feature | Description | Files |
|---|---|---|
| Render Error Handler | Catches CesiumJS rendering crashes, logs details, attempts recovery. | `core.js` |
| Tileset Monitor | Background 2s polling for new tilesets to apply lighting and performance settings. | `lighting.js` |
| Graceful Fallbacks | OSM imagery fallback if Ion imagery fails. Try-catch around all Cesium operations. | `core.js` |

---

## 19. OGC SensorThings API (Live Monitoring)

| Feature | Description | Files |
|---|---|---|
| FROST-Server Integration | REST + MQTT connection to OGC SensorThings API v1.1 via FROST-Server. | `sensorthings.js` |
| Live MQTT Updates | Real-time observation streaming via WebSocket (`wss://`). Auto-reconnect with polling fallback. | `sensorthings.js` |
| Floating Billboard | Anchored to Cesium Ion 3D Tileset with draggable panel showing parameter table. | `sensorthings.js` |
| Sparkline Charts | Inline SVG trend charts per datastream with configurable history depth. | `sensorthings.js` |
| Damage Event Detection | Threshold-based anomaly detection (acceleration, inclination, strain) with animated fly-out panel. Bilingual matching (German + English property names). | `sensorthings.js` |
| Damage Trigger Button | In-panel button to trigger server-side damage simulation event. | `sensorthings.js`, `api/damage-trigger.php` |
| Red Alert Sparklines | Sparkline colors switch to red during active damage events, restored on dismiss. | `sensorthings.js` |
| Polling Damage Detection | Damage thresholds checked on polled data (fallback when MQTT unavailable). | `sensorthings.js` |
| STA Live Button | Shown only while the Merendree bridge is loaded (ion asset 4452138 or a model with "Merendree" in its name, e.g. the demo scene); unloading it switches STA Live off. Hidden for guests and in Bridge Inspector, which has its own IOT button on the asset card. | `sensor-buttons.js`, `sensor-buttons-styles.css` |

---

## 20. IoT Live Module — Pegelonline

| Feature | Description | Files |
|---|---|---|
| Water Level Monitoring | Real-time water level data from Pegelonline API (Pegel Deggendorf). | `iot.js` |
| Threshold Indicators | Color-coded water level alerts: green (< 200 cm), yellow (200–349 cm), red (≥ 350 cm). | `iot.js` |
| Multi-Parameter | Water level, water temperature, and air temperature in a single billboard. | `iot.js` |
| Auto-Refresh | 5-minute polling interval with standalone CesiumJS markers. | `iot.js` |
| Button hidden | No scene uses the Deggendorf gauge, so the button is hidden (`sensor-buttons-styles.css`); `GEOBIM_IOT.toggle()` still switches it on from the console. | `sensor-buttons-styles.css` |

---

## 21. Geoid Module (EGM96 / GCG2016)

| Feature | Description | Files |
|---|---|---|
| Geoid Undulation Lookup | Converts WGS84 ellipsoidal heights to orthometric heights: GCG2016 (BKG) inside Germany, so "above sea level" is NHN (DHHN2016); EGM96 grid elsewhere. | `geoid.js`, `data/egm96-1deg.json`, `mapterhorn-terrain.js` |
| Geoid Terrain | 3D visualisation of the EGM2008 geoid as terrain (not for guests). | `geoid_terrain.js` |
| Coordinate Picker Integration | Shows geoid undulation and height above sea level in coordinate picker results. | `measurement.js`, `geoid.js` |

---

## 22. Construction Sequencing (4D BIM)

| Feature | Description | Files |
|---|---|---|
| Stage Animation | Animate construction stages via IFC `stage` property (pset_StageInfo). Elements without a stage remain always visible. | `sequencing.js` |
| Timeline Controls | Play/pause, stage slider, auto-play, adjustable speed. | `sequencing.js` |
| Property Detection | Searches multiple property name variants (stage, psetStageInfostage, pset_StageInfo_stage, Stage). | `sequencing.js` |
| Construction Schedule (4D) | Plays the IFC schedule (`IfcWorkSchedule` / `IfcTask` / `IfcTaskTime`, `schedule.json` from the geobim tiler) along a dated timeline: hidden before construction, orange while built, red while demolished; calendar button on the asset card. | `construction-schedule.js` |
| StageTwin | Shareable view at `/stage-twin` without login: loads Ion asset 4538820 and starts the sequencing timeline, sidebar and toolbar hidden. Planned-state only for now. | `stage-twin.js` |

---

## 23. Measurement Persistence

| Feature | Description | Files |
|---|---|---|
| Firestore Storage | Save measurements (distance, area, height, vertical, coordinates) to Firestore collection. | `measurement-store.js` |
| Reload Measurements | Restore saved measurements across sessions with color-coded visualization. | `measurement-store.js` |

---

## 24. NRW LoD2 3D Tiles

> Removed from the 3D Layers picker in v1.12.0; the code remains in `layerManager.js` but is not reachable.

| Feature | Description | Files |
|---|---|---|
| NRW LoD2 Layer | Toggle NRW LoD2 building models (Open Data, Geobasis NRW) as 3D Tiles layer. | `layerManager.js` |
| Semantic Coloring | Surface-type-based colors: roof (#C0703A), wall (#8899AA), ground (#556677). | `layerManager.js` |
| Height Offset | 100 m correction for DHHN2016 Normalhöhen → WGS84 ellipsoid. | `layerManager.js` |
| Feature Properties | Click handler showing ALKIS-ID, function, roof type, surface type. | `layerManager.js` |
| 3D-Only Guard | Auto-disables when leaving 3D scene mode. | `layerManager.js` |

---

## 25. VR Mode (WebXR)

| Feature | Description | Files |
|---|---|---|
| VR Mode | "VR" button (bottom toolbar / rail) when the browser reports `immersive-vr` (Meta Quest browser): own XR session on Cesium's WebGL context, single-pass stereo, VR render profile; starts on the ground below the camera or above the screen centre from the globe view. Exit: hold Y, system menu or the monitor button. | `webxr.js` |
| Movement | Left stick flies where the controller points, grip / trigger up / down, right stick snap or smooth turn and teleport arc; vignette while moving. | `webxr-locomotion.js` |
| VR Settings | Resolution, smoothing, detail, turn mode, speed and comfort options in Settings and on the monitor while VR runs; remembered per browser. | `webxr-settings.js` |

---

## Module Reference

| File | Purpose |
|---|---|
| `config.js` | Firebase credentials (gitignored) |
| `config.example.js` | Template for config.js |
| `auth.js` | Demo mode authentication, Ion token management, Firestore init |
| `auth-gate.js` | Guest start and the closable email/password sign-in dialog |
| `owner-session.js` | Owner session cookie for `model/` |
| `plugin-tokens.js` | Rhino plugin tokens in the Account panel (create, copy once, revoke; owner and enabled members) |
| `model-link.js` | `?model=<folder>` link: loads a server model after sign-in and flies to it |
| `demo-scene-views.js` | Demo scene extras `views` (grouped camera stops under the demo scenes: target + distance, or an eye point for interiors) and `screenSpaceError` (tile detail of the scene's models) and `clipTerrain` (terrain cut as a Clip tool polygon) |
| `guest-no-ion.js` | Guests without Cesium ion (open terrain, open base maps, Nominatim search) |
| `core.js` | Viewer initialization, asset loading, performance presets, Google/OSM, globe controls |
| `render-resolution.js` | Render resolution per performance preset (`devicePixelRatio`, HiDPI screens) |
| `ao-adaptive.js` | SSAO bias by camera height: preset/slider value near the ground, 0.7 from 150 m up (no stripes on facades from the air) |
| `features.js` | IFC/Revit filtering, element selection, property display, saved views, silhouette |
| `hideFeatures.js` | Click-to-hide individual elements with undo |
| `comments.js` | Point and area annotations with Firestore CRUD |
| `measurement.js` | Distance, area, height, vertical distance, coordinate tools |
| `site-analysis.js` | Site analysis: contours, slope, aspect, cut & fill, elevation profile, exports |
| `site-analysis-dxf.js` | DXF export of a site: outline, contours, heights, terrain surface |
| `site-analysis-plot.js` | Checks gradings against a site marked as plot boundary |
| `site-analysis-planned.js` | Export of a site with its gradings built in (LandXML, DXF) |
| `site-analysis-rd.js` | RD New (EPSG:28992) for the site exports in the Netherlands |
| `site-analysis-ahn.js` | AHN ground model (Netherlands) as height source of the site analysis |
| `route-geometry.js` | Axis (straights, curves) and gradient of a route, pure calculation |
| `route-earthworks.js` | Cross-section, cut and fill along a route, pure calculation |
| `route-design.js` | Panel “Route”: drawing, terrain heights, result in panel and map |
| `route-profile.js` | Elevation view of a route: gradient, mass curve, dragging grade points |
| `route-section-view.js` | Cross-section of a route at one station |
| `route-terrain.js` | Routes in the 3D terrain: changed terrain and road surface |
| `route-optimize.js` | Search for a cheaper gradient, radii and tangent points of a route |
| `route-optimize-ui.js` | Block “Optimise” of the route panel: prices, limits, comparison |
| `route-search.js` | Search for several routes between points: corridor on a grid with direction and height, tangent points, optimisation; runs in a Web Worker |
| `route-search-ui.js` | Block “Find routes between points” of the route panel: points, no-go areas, limits, comparison |
| `route-trace.js` | Fits straights and curves to a traced line |
| `route-ifc.js` | Writes a route as IFC 4.3 alignment |
| `route-export.js` | Exports a route as LandXML, DXF and CSV |
| `route-scenes.js` | Saves routes with scenes and restores them |
| `ui-route-section.js` | Markup of the “Route” section |
| `clipping.js` | Polygon and rectangle clipping masks |
| `pointcloud.js` | Point cloud detection, EDL, color modes, rendering presets |
| `z-offset.js` | Per-asset vertical offset system |
| `layerManager.js` | Basemap switching, terrain provider management |
| `arcgis.js` | Esri base maps, ArcGIS MapServer layers, World Elevation terrain, I3S scene layers |
| `terrain-style.js` | „Terrain (DGM)“ basemap: globe material with height bands, contours, UTM grid and hillshade, legend panel |
| `lighting.js` | Dynamic shadows, atmosphere, time-based sun positioning |
| `ibl.js` | Image-based lighting via spherical harmonics and KTX2 cubemaps |
| `ui.js` | Classic sidebar and bottom toolbar, section registry, asset UI |
| `panels-ui-loader.js` | Chooses panel UI (default) or classic sidebar |
| `panels-ui.js` | Panel UI: icon rail, floating panels, phone layout, search bar, panel tour |
| `ui-about-section.js`, `ui-comments-section.js`, `ui-drawing-section.js`, `ui-ifc-section.js`, `ui-lighting-section.js`, `ui-pointcloud-section.js`, `ui-revit-section.js`, `ui-scenes-section.js`, `ui-settings-section.js`, `ui-split-section.js`, `ui-views-section.js`, `ui-visibility-section.js` | Content of one section each (shared by classic sidebar and panel UI) |
| `about-feedback.js` | About dialog (features, shortcuts, version) and feedback form |
| `onboarding.js` | Onboarding tour |
| `screenshot.js` | PNG screenshot with logo and credits (F9) |
| `view-flights.js` | Keys 1–9 and camera flights for saved views |
| `touch-draw.js` | Touch input for clipping and measuring |
| `glb-gizmo.js` | Transform mode: move / rotate assets (X) |
| `model-scope.js` | Storey filter and isolate (I) |
| `construction-schedule.js` | 4D construction schedule from the IFC |
| `scenes-store.js` | Scenes in Firestore / localStorage |
| `gis-files.js` | Local GIS vector files on the map |
| `gis-track-player.js` | GPX track as a camera flight |
| `ion-layer-assets.js` | Ion terrain / imagery assets in the Layers section |
| `itwin-auth.js`, `itwin-models.js`, `itwin-display.js` | Bentley sign-in, own iModels, display fixes for iModel mesh exports |
| `bcf-export.js` | BCF 2.1 export of comments |
| `inspection.js`, `inspection-report.js` | Inspection data on comments and the inspection report |
| `pointcloud-autocolor.js` | Colour for point clouds without RGB |
| `clipping-planes-guard.js` | Workaround for a CesiumJS crash when clipping plane collections are replaced |
| `atmosphere.js` | Sky and atmosphere presets |
| `webxr.js`, `webxr-locomotion.js`, `webxr-settings.js` | VR mode, VR movement, VR settings |
| `bridge-inspector.js` | Bridge Inspector demo at `/bridge-inspector` |
| `sib.js` | SIB parametric bridge generator (GLB from SIB data, key B) |
| `sensorthings.js` | OGC SensorThings API module — live MQTT monitoring, sparklines, damage detection |
| `iot.js` | Pegelonline IoT live module — water level, temperature markers |
| `sensor-buttons.js` | Live-sensor buttons: STA Live only with the Merendree bridge, IoT Live hidden |
| `geoid.js` | Geoid undulation (GCG2016 in Germany, EGM96 elsewhere) for heights above sea level |
| `geoid_terrain.js` | EGM2008 geoid as 3D terrain visualisation |
| `projected-coords.js` | UTM, Gauß-Krüger and RD New coordinates |
| `measurement-store.js` | Measurement persistence in Firestore |
| `clipping-planes.js` | Per-asset axis-aligned clipping planes (X/Y/Z) |
| `sequencing.js` | Construction sequencing (4D BIM) — stage animation |
| `ui-helpers-modern.js` | List rendering helpers for comments, hidden features, assets, saved views |
| `ui-clipping-extension.js` | Clipping section UI controls |
| `ui-z-offset-extension.js` | Z-offset UI controls, global keyboard offset |
| `ui-lighting-standalone.js` | Lighting UI integration |
| `index.html` | Page skeleton, comment dialog, script loading (order matters), Plausible analytics |

---

## 26. Walk Mode & Third-Person Navigation

| Feature | Description | Files |
|---|---|---|
| First-Person Mode | WASD + mouse or Xbox controller navigation at ground level. Press G to toggle. Walking stays horizontal whatever the view pitch; pace in m/s (default 2, Shift ×3), independent of the frame rate. Q flies up (no gravity while flying), E sinks and lands. | `firstperson.js` |
| Wall Collision | Optional (settings panel): chest-height ray in the walking direction plus a drop check ahead, throttled ~7x/sec. | `firstperson.js` |
| Floor & Gravity | Floor = highest surface at most 0.5 m above the feet: `pickFromRay` down onto 3D tiles/models (~8x/sec) and the terrain where it is not clipped (a clip polygon over a building with floors below the street). Steps up to 0.5 m are walked, larger drops are fallen with gravity; terrain above the head does not lift the walker out of a basement. | `firstperson.js` |
| Third-Person Mode | Animated Cesium_Man character with camera orbit. Press V to toggle. Same pace, floor and gravity as first person. | `thirdperson.js` |
| Unreal-Style Controls | Character always faces movement direction. No backward walking. | `thirdperson.js` |
| Player Start | Click any surface (T key) to set spawn point, including rooftops. | `thirdperson.js` |
| Spring Arm | The camera follows the head by itself (no entity tracking): starts 4 m behind, 20° from above; mouse/gamepad orbit, wheel 1.5–15 m. A ray from the head to the camera (~10x/sec) pulls the camera in front of walls; it moves back out to the zoomed distance when the view is clear. | `thirdperson.js` |
| Xbox Controller | Full gamepad support in both modes. Left stick = move, right stick = look/orbit. | `firstperson.js`, `thirdperson.js` |

---

## 27. WEA Shadow Analysis

| Feature | Description | Files |
|---|---|---|
| Shadow Flicker Simulation | Parametric wind turbine shadow analysis on real terrain. | `wea-shadow.js` |
| GLB Turbine Models | Enercon E-138 EP3 default, custom models via `/model/wind/`. | `wea-shadow.js` |
| Anonymous Demo | Guest session at `/wea-shadow`, no login, no time limit. | `wea-demo.js` |
| In the Wind Turbine Demo Scene | The demo scene "Wind Turbine" loads the WEA turbine (Vestas EnVentus V172 from `/model/wind/`, the same Glowbox model) instead of its static tower and rotor tilesets, at the same position: rotor turning, shadows on, WEA panel open (on phones collapsed to its title bar), camera as the scene sets it. Another demo scene or a scene that unloads the turbine closes it all and switches the shadows off again. If the turbine can't load, the scene loads its tilesets. Guests: "Buildings" needs Cesium ion and says so instead of loading. Configured in `demo-scenes.json` (`web.wea`). | `wea-scene.js`, `demo-scenes.js`, `demo-scenes.json` |
| Live Wind and Power Output | In the Wind Turbine scene, as in geoBIM.app Desktop: wind from the Deutscher Wetterdienst via Bright Sky (`current_weather` at the turbine, every 15 min, asked by the browser), brought to the hub height (shear 0.16). The rotor turns from 4.5 rpm at cut-in (3 m/s) to 10 rpm at rated wind (11 m/s), stops below cut-in and above 25 m/s (storm stop); the nacelle turns into the wind at 2°/s. Card "Wind turbine" (bottom right, draggable; on phones collapsed above the tab bar): power in kW with a bar against 7 200 kW, state (Running, Rated power, Too little wind, Storm stop), wind and gusts at hub, rotor rpm and tip speed, energy of the session, air density at the hub (station temperature and pressure), station and time. Power is estimated from the wind (rated · (v/v_rated)³ · ρ/1.225, capped), not the manufacturer's power curve. Parameters in `demo-scenes.json` (`web.wea.live`). | `wea-live-wind.js`, `wea-live-wind-styles.css` |

---

## 28. Demo Mode

| Feature | Description | Files |
|---|---|---|
| Full-Access Demo | Guest session at `/demo` with all public tools, no login, no time limit (same rules as guest access). | `demo.js` |
| Demo Banner | Banner with a sign-in link that opens the sign-in dialog. | `demo.js` |
| About Auto-Open | About dialog opens automatically for new demo users. | `demo.js` |
| Bridge Inspector | `/bridge-inspector`: bridge inspection workflow without login, trimmed sidebar (Assets, Layers, Annotations, Inspection, Saved Views), own tour. | `bridge-inspector.js` |

---

## 29. Onboarding & QA

| Feature | Description | Files |
|---|---|---|
| Guided Tour | Spotlight tour with Next/Back/Skip, arrow keys and Esc, localStorage persistence (see section 1). | `onboarding.js`, `onboarding-styles.css`, `panels-ui.js` |
| QA Check Script | Automated pre-release checks, including version consistency and this file: every script in `index.html` must appear here and the footer must carry the CHANGELOG version; every local script and stylesheet in `index.html` needs a `?v=` cache-busting parameter (section 12); no module may read, while loading, something that a later `<script>` defines (section 13); the architecture page data must match the repo (section 14, warning only). | `qa-check.sh`, `tools/depcheck.js`, `dev/architecture/build.mjs` |
| Architecture Page | Architecture overview as a Claude artifact, generated from the repo: `dev/architecture/build.mjs` writes `data.json` (scripts in load order with their group from `groups.json`, counts, largest modules, the rules from CLAUDE.md, computed findings), `index.html` renders it. Refreshed and published with the project skill `/architektur-seite`. Not served (`dev/`). | `dev/architecture/`, `.claude/skills/architektur-seite/SKILL.md` |
| QA Checklist | Manual browser test checklist, including the release documentation. | `QA-CHECKLIST.md` |

---

## Design System

| Component | Purpose | Files |
|---|---|---|
| Lucide Icons | SVG icons, no emojis as UI icons. | `index.html`, `ui.js` |
| Design Tokens | CSS variables for colours (`--brand-teal`), spacing, radius, shadows, input surfaces. | `style.css` |
| Contextual Cursors | Crosshair (measure), Cell (clip), Copy (comment), Pointer (hide). | `ui.js`, `style.css` |

---

*Updated 2026-12-15 — v2.1.0*
