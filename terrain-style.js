/**
 * geoBIM.app
 * © 2026 Christof Lorenz
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// ===============================
// TERRAIN STYLE — "Terrain (DGM)" basemap
// A globe material instead of imagery: hypsometric bands (one per contour
// interval), contour lines (every 5th bold), a metric grid on round UTM
// coordinates and a hillshade from the screen-space slope. Works on every
// terrain (Mapterhorn, ArcGIS, World Terrain); models and Google 3D Tiles
// are not affected.
//
// Heights: the globe works with ellipsoidal heights; the geoid at the view
// centre (GCG2016 in Germany, else EGM2008, mapterhorn-terrain.js) is taken
// off, so bands and contours sit on orthometric values (NHN in Germany).
// Grid: the shader gets eye → local east/north/up of a reference point
// (double precision in JS, every frame) and the linear map from there to
// UTM (finite differences with proj4: meridian convergence and scale), so
// lines sit on round eastings / northings within millimetres over a few km.
// Ranges (band colours, contour interval, grid spacing) follow the view.
// Registered as a basemap in LayerManager (like arcgis.js); the legend is a
// floating panel with toggles for the four parts.
// ===============================
'use strict';

(function() {

  var ID = 'terrain-dgm';
  var NAME = 'Terrain (DGM)';
  var STORE_KEY = 'geoBIM_terrainStyle';
  var CONTOUR_STEPS = [0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];
  var GRID_STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000];
  var UTM_WRAP = 100000;          // eastings / northings sent mod this (float precision)
  var CONTOURS_PER_RANGE = 18;    // target number of contour intervals in view
  var GRID_LINES_PER_VIEW = 10;   // target number of grid lines across the view
  var SAMPLE_COLS = 12, SAMPLE_ROWS = 9;

  var SHADER = [
    'uniform mat4 u_eyeToLocal;',
    'uniform vec2 u_utmOrigin;',
    'uniform vec4 u_utmMap;',
    'uniform float u_heightOffset;',
    'uniform float u_hMin;',
    'uniform float u_hMax;',
    'uniform float u_contour;',
    'uniform float u_grid;',
    'uniform float u_gridMajor;',
    'uniform vec4 u_show;',   // bands, contours, grid, hillshade
    'uniform vec3 u_upEC;',   // local up and light (from NW, 45 deg) in eye coordinates;
    'uniform vec3 u_lightEC;',  // materialInput.tangentToEyeMatrix needs vertex normals
    '',
    'vec3 tsRamp(float t) {',
    '  vec3 c0 = vec3(0.16, 0.42, 0.27);',
    '  vec3 c1 = vec3(0.52, 0.70, 0.40);',
    '  vec3 c2 = vec3(0.93, 0.87, 0.56);',
    '  vec3 c3 = vec3(0.74, 0.55, 0.36);',
    '  vec3 c4 = vec3(0.95, 0.94, 0.92);',
    '  if (t < 0.25) return mix(c0, c1, t / 0.25);',
    '  if (t < 0.5) return mix(c1, c2, (t - 0.25) / 0.25);',
    '  if (t < 0.75) return mix(c2, c3, (t - 0.5) / 0.25);',
    '  return mix(c3, c4, (t - 0.75) / 0.25);',
    '}',
    '',
    // 1 inside a line of width px (in screen pixels) around multiples of step
    'float tsLine(float v, float step, float fw, float px) {',
    '  float d = abs(fract(v / step + 0.5) - 0.5) * step;',
    '  float w = max(fw, 1e-6);',
    '  return 1.0 - smoothstep(0.5 * px * w, (0.5 * px + 1.0) * w, d);',
    '}',
    '',
    'czm_material czm_getMaterial(czm_materialInput materialInput) {',
    '  czm_material material = czm_getDefaultMaterial(materialInput);',
    '  float h = materialInput.height - u_heightOffset;',
    '  float range = max(u_hMax - u_hMin, 1e-3);',
    '',
    '  // Bands: one colour per contour interval (iso surfaces)',
    '  vec3 color = vec3(0.90, 0.90, 0.88);',
    '  if (u_show.x > 0.5) {',
    '    float hb = (floor(h / u_contour) + 0.5) * u_contour;',
    '    color = tsRamp(clamp((hb - u_hMin) / range, 0.0, 1.0));',
    '  }',
    '',
    '  // Hillshade: normal from the screen-space derivatives, light from NW at 45 deg',
    '  vec3 posEC = -materialInput.positionToEyeEC;',
    '  if (u_show.w > 0.5) {',
    '    vec3 n = normalize(cross(dFdx(posEC), dFdy(posEC)));',
    '    if (dot(n, u_upEC) < 0.0) n = -n;',
    '    float shade = clamp(max(dot(n, u_lightEC), 0.0) / 0.7071, 0.0, 1.35);',
    '    color *= mix(1.0, shade, 0.75);',
    '  }',
    '',
    '  // Contours: thin every interval, bold every 5th; fade when too dense',
    '  if (u_show.y > 0.5) {',
    '    float fh = fwidth(h);',
    '    float major = u_contour * 5.0;',
    '    float minorFade = smoothstep(3.0, 6.0, u_contour / max(fh, 1e-6));',
    '    float boldFade = smoothstep(3.0, 6.0, major / max(fh, 1e-6));',
    '    float minor = tsLine(h, u_contour, fh, 1.0) * minorFade;',
    '    float bold = tsLine(h, major, fh, 2.0) * boldFade;',
    '    vec3 lineColor = vec3(0.30, 0.20, 0.12);',
    '    color = mix(color, lineColor, minor * 0.55);',
    '    color = mix(color, lineColor, bold * 0.85);',
    '  }',
    '',
    '  // Grid on round UTM coordinates',
    '  if (u_show.z > 0.5) {',
    '    vec2 local = (u_eyeToLocal * vec4(posEC, 1.0)).xy;',
    '    vec2 utm = u_utmOrigin + vec2(u_utmMap.x * local.x + u_utmMap.y * local.y,',
    '                                  u_utmMap.z * local.x + u_utmMap.w * local.y);',
    '    vec2 fw = fwidth(utm);',
    '    float fade = smoothstep(4.0, 8.0, u_grid / max(max(fw.x, fw.y), 1e-6));',
    '    float g = max(tsLine(utm.x, u_grid, fw.x, 1.0), tsLine(utm.y, u_grid, fw.y, 1.0)) * fade;',
    '    float majorFade = smoothstep(3.0, 6.0, u_gridMajor / max(max(fw.x, fw.y), 1e-6));',
    '    float gm = max(tsLine(utm.x, u_gridMajor, fw.x, 2.0), tsLine(utm.y, u_gridMajor, fw.y, 2.0)) * majorFade;',
    '    vec3 gridColor = vec3(0.10, 0.16, 0.28);',
    '    color = mix(color, gridColor, g * 0.45);',
    '    color = mix(color, gridColor, gm * 0.75);',
    '  }',
    '',
    '  material.diffuse = czm_gammaCorrect(color);',
    '  material.alpha = 1.0;',
    '  return material;',
    '}'
  ].join('\n');

  var state = {
    on: false,
    material: null,
    ref: null,           // { carto, cartesian, enuInverse }
    utm: null,           // { zone, epsg, datum, south }
    heightModel: null,   // 'GCG2016' | 'EGM2008' | null
    hMin: 0, hMax: 100,
    contour: 5,
    grid: 100,
    gridMajor: 1000,
    show: loadShow(),
    listeners: [],
    seq: 0,
    pendingSample: false
  };

  function viewer() { return (window.BimViewer && BimViewer.viewer) || (window.LayerManager && LayerManager.viewer) || null; }
  function byId(id) { return document.getElementById(id); }
  function icons() { if (window.lucide) lucide.createIcons(); }

  function loadShow() {
    var d = { bands: true, contours: true, grid: true, shade: true };
    try {
      var s = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
      if (s && typeof s === 'object') Object.keys(d).forEach(function(k) { if (typeof s[k] === 'boolean') d[k] = s[k]; });
    } catch (e) { /* storage blocked */ }
    return d;
  }

  function saveShow() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state.show)); } catch (e) { /* storage blocked */ }
  }

  function fmt(v, digits) {
    return Number(v).toLocaleString(undefined, { minimumFractionDigits: digits || 0, maximumFractionDigits: digits || 0 });
  }

  function stepAtLeast(steps, v) {
    for (var i = 0; i < steps.length; i++) if (steps[i] >= v) return steps[i];
    return steps[steps.length - 1];
  }

  // ---- Material ----

  function createMaterial() {
    return new Cesium.Material({
      translucent: false,
      fabric: {
        type: 'GeobimTerrainStyle',
        uniforms: {
          // Material infers mat4 from a plain 16-number array (column-major), not a Matrix4
          u_eyeToLocal: Cesium.Matrix4.toArray(Cesium.Matrix4.IDENTITY),
          u_utmOrigin: new Cesium.Cartesian2(0, 0),
          u_utmMap: new Cesium.Cartesian4(1, 0, 0, 1),
          u_heightOffset: 0,
          u_hMin: 0,
          u_hMax: 100,
          u_contour: 5,
          u_grid: 100,
          u_gridMajor: 1000,
          u_show: new Cesium.Cartesian4(1, 1, 1, 1),
          u_upEC: new Cesium.Cartesian3(0, 0, 1),
          u_lightEC: new Cesium.Cartesian3(0, 0, 1)
        },
        source: SHADER
      }
    });
  }

  function pushUniforms() {
    var m = state.material;
    if (!m) return;
    var u = m.uniforms, v = viewer();
    var gridOk = !!(state.ref && state.utm && v && v.scene.mode === Cesium.SceneMode.SCENE3D);
    u.u_hMin = state.hMin;
    u.u_hMax = state.hMax;
    u.u_contour = state.contour;
    u.u_grid = state.grid;
    u.u_gridMajor = state.gridMajor;
    u.u_show = new Cesium.Cartesian4(state.show.bands ? 1 : 0, state.show.contours ? 1 : 0,
      state.show.grid && gridOk ? 1 : 0, state.show.shade ? 1 : 0);
  }

  // Every frame: eye → local ENU of the reference point, and up / light
  // direction (ENU at the reference point) in eye coordinates
  var scratchM = new Cesium.Matrix4();
  var LIGHT_ENU = Cesium.Cartesian3.normalize(new Cesium.Cartesian3(-0.5, 0.5, 0.7071), new Cesium.Cartesian3());
  function onPreRender(scene) {
    if (!state.on || !state.material || !state.ref) return;
    var u = state.material.uniforms;
    Cesium.Matrix4.multiply(state.ref.enuInverse, scene.camera.inverseViewMatrix, scratchM);
    u.u_eyeToLocal = Cesium.Matrix4.toArray(scratchM, u.u_eyeToLocal);
    var view = scene.camera.viewMatrix;
    var upW = Cesium.Matrix4.multiplyByPointAsVector(state.ref.enu, Cesium.Cartesian3.UNIT_Z, new Cesium.Cartesian3());
    var lightW = Cesium.Matrix4.multiplyByPointAsVector(state.ref.enu, LIGHT_ENU, new Cesium.Cartesian3());
    u.u_upEC = Cesium.Cartesian3.normalize(Cesium.Matrix4.multiplyByPointAsVector(view, upW, upW), u.u_upEC);
    u.u_lightEC = Cesium.Cartesian3.normalize(Cesium.Matrix4.multiplyByPointAsVector(view, lightW, lightW), u.u_lightEC);
  }

  // ---- Reference point, geoid, UTM ----

  function viewCentre(v) {
    var scene = v.scene, canvas = scene.canvas;
    var win = new Cesium.Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2);
    var ray = scene.camera.getPickRay(win);
    var p = ray && scene.globe.pick(ray, scene);
    if (!p) p = scene.camera.pickEllipsoid(win, scene.globe.ellipsoid);
    if (!p) {
      var c = Cesium.Cartographic.fromCartesian(scene.camera.positionWC);
      p = Cesium.Cartesian3.fromRadians(c.longitude, c.latitude, 0);
    }
    return p;
  }

  async function geoidAt(lat, lon) {
    if (!window.GEOBIM_MAPTERHORN) return { n: 0, model: null };
    try {
      await GEOBIM_MAPTERHORN.loadGeoid();
      if (GEOBIM_MAPTERHORN.loadGCG) await GEOBIM_MAPTERHORN.loadGCG();
    } catch (e) { return { n: 0, model: null }; }
    var n = GEOBIM_MAPTERHORN.geoidHeight(lat, lon);
    if (n === null) return { n: 0, model: null };
    return { n: n, model: GEOBIM_MAPTERHORN.gcg2016(lat, lon) !== null ? 'GCG2016' : 'EGM2008' };
  }

  // Linear map local east/north (m) → UTM easting/northing around the point
  async function utmFrame(carto, cartesian) {
    if (!window.GEOBIM_PROJ || !window.GEOBIM_PROJ.utmFromWGS84) return null;
    var lat = Cesium.Math.toDegrees(carto.latitude), lon = Cesium.Math.toDegrees(carto.longitude);
    var u = await GEOBIM_PROJ.utmFromWGS84(lat, lon);
    if (!u || !window.proj4) return null;
    var def = '+proj=utm +zone=' + u.zone + (u.south ? ' +south' : '') + ' +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs';
    var enu = Cesium.Transforms.eastNorthUpToFixedFrame(cartesian);
    function en(dx, dy) {
      var w = Cesium.Matrix4.multiplyByPoint(enu, new Cesium.Cartesian3(dx, dy, 0), new Cesium.Cartesian3());
      var c = Cesium.Cartographic.fromCartesian(w);
      return proj4('WGS84', def, [Cesium.Math.toDegrees(c.longitude), Cesium.Math.toDegrees(c.latitude)]);
    }
    var D = 500, o = en(0, 0), e = en(D, 0), n = en(0, D);
    return {
      zone: u.zone, south: u.south, epsg: u.epsg, datum: u.datum,
      origin: o,
      map: new Cesium.Cartesian4((e[0] - o[0]) / D, (n[0] - o[0]) / D, (e[1] - o[1]) / D, (n[1] - o[1]) / D)
    };
  }

  // ---- View-dependent ranges ----

  // Heights (ellipsoidal) of the terrain under a grid of screen points, up to
  // maxDist from the camera (tilted views: not the far distance)
  function sampleViewHeights(v, maxDist) {
    var scene = v.scene, canvas = scene.canvas, out = [];
    var w = canvas.clientWidth, h = canvas.clientHeight;
    for (var r = 0; r < SAMPLE_ROWS; r++) {
      for (var c = 0; c < SAMPLE_COLS; c++) {
        var win = new Cesium.Cartesian2((c + 0.5) / SAMPLE_COLS * w, (r + 0.5) / SAMPLE_ROWS * h);
        var ray = scene.camera.getPickRay(win);
        var p = ray && scene.globe.pick(ray, scene);
        if (!p) continue;
        if (Cesium.Cartesian3.distance(p, scene.camera.positionWC) > maxDist) continue;
        out.push(Cesium.Cartographic.fromCartesian(p).height);
      }
    }
    return out;
  }

  function percentile(sorted, q) {
    if (!sorted.length) return NaN;
    var i = Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))));
    return sorted[i];
  }

  function updateGridSpacing() {
    var v = viewer();
    if (!v || !state.ref) return;
    var cam = v.scene.camera;
    var d = Cesium.Cartesian3.distance(cam.positionWC, state.ref.cartesian);
    var fov = cam.frustum && cam.frustum.fov ? cam.frustum.fov : Math.PI / 3;
    var width = 2 * d * Math.tan(fov / 2);
    var g = stepAtLeast(GRID_STEPS, width / GRID_LINES_PER_VIEW);
    if (g === state.grid) return;
    state.grid = g;
    state.gridMajor = Math.pow(10, Math.ceil(Math.log10(g * 1.0001)));
    pushUniforms();
    renderLegend();
  }

  async function refresh() {
    var v = viewer();
    if (!state.on || !v) return;
    var seq = ++state.seq;
    var cartesian = viewCentre(v);
    var carto = Cesium.Cartographic.fromCartesian(cartesian);
    var ground = Cesium.Cartesian3.fromRadians(carto.longitude, carto.latitude, carto.height);
    var lat = Cesium.Math.toDegrees(carto.latitude), lon = Cesium.Math.toDegrees(carto.longitude);

    var geo = await geoidAt(lat, lon);
    var utm = null;
    try { utm = await utmFrame(carto, ground); } catch (e) { utm = null; }
    if (seq !== state.seq || !state.on) return;

    var enu = Cesium.Transforms.eastNorthUpToFixedFrame(ground);
    state.ref = {
      carto: carto,
      cartesian: ground,
      enu: enu,
      enuInverse: Cesium.Matrix4.inverseTransformation(enu, new Cesium.Matrix4())
    };
    state.heightModel = geo.model;
    state.utm = utm;
    var mu = state.material.uniforms;
    mu.u_heightOffset = geo.n;
    if (utm) {
      mu.u_utmOrigin = new Cesium.Cartesian2(utm.origin[0] % UTM_WRAP, utm.origin[1] % UTM_WRAP);
      mu.u_utmMap = utm.map;
    }

    var maxDist = Math.max(200, 3 * Cesium.Cartesian3.distance(v.scene.camera.positionWC, ground));
    var hs = sampleViewHeights(v, maxDist).map(function(x) { return x - geo.n; }).sort(function(a, b) { return a - b; });
    if (hs.length >= 3) {
      var lo = percentile(hs, 0.02), hi = percentile(hs, 0.98);
      if (hi - lo < 1) { var mid = (hi + lo) / 2; lo = mid - 0.5; hi = mid + 0.5; }
      state.contour = stepAtLeast(CONTOUR_STEPS, (hi - lo) / CONTOURS_PER_RANGE);
      // band colours span whole intervals, so the ramp does not shift with every pan
      state.hMin = Math.floor(lo / state.contour) * state.contour;
      state.hMax = Math.ceil(hi / state.contour) * state.contour;
    }
    state.grid = 0;   // force recomputation
    updateGridSpacing();
    pushUniforms();
    renderLegend();
    v.scene.requestRender();
  }

  // Terrain tiles still loading after a move: sample again once they are in
  function onTileProgress(queued) {
    if (!state.on || !state.pendingSample || queued > 0) return;
    state.pendingSample = false;
    refresh();
  }

  function onMoveEnd() {
    state.pendingSample = true;
    refresh();
  }

  // ---- On / off ----

  function enable() {
    var v = viewer();
    if (!v || state.on) return;
    state.on = true;
    if (!state.material) state.material = createMaterial();
    pushUniforms();
    v.scene.globe.material = state.material;
    state.listeners = [
      v.scene.preRender.addEventListener(onPreRender),
      v.scene.camera.moveEnd.addEventListener(onMoveEnd),
      v.scene.camera.changed.addEventListener(updateGridSpacing),
      v.scene.globe.tileLoadProgressEvent.addEventListener(onTileProgress),
      v.scene.morphComplete.addEventListener(function() { pushUniforms(); })
    ];
    showLegend(true);
    state.pendingSample = true;
    refresh();
  }

  function disable() {
    var v = viewer();
    if (!state.on) return;
    state.on = false;
    state.seq++;
    state.listeners.forEach(function(remove) { remove(); });
    state.listeners = [];
    if (v && v.scene.globe.material === state.material) v.scene.globe.material = undefined;
    showLegend(false);
    if (v) v.scene.requestRender();
  }

  function sync() {
    var lm = window.LayerManager;
    var on = !!(lm && lm.activeBasemap === ID && (lm.basemapLayers || []).some(function(b) { return b.id === ID && b.active; }));
    if (on) enable(); else disable();
  }

  // ---- Legend panel ----

  function heightLabel() {
    if (state.heightModel === 'GCG2016') return 'NHN (GCG2016)';
    if (state.heightModel === 'EGM2008') return 'orthometric (EGM2008)';
    return 'ellipsoidal (no geoid)';
  }

  function ensurePanel() {
    var panel = byId('terrainStylePanel');
    if (panel) return panel;
    panel = document.createElement('div');
    panel.id = 'terrainStylePanel';
    panel.className = 'ts-panel';
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', NAME + ' legend');
    panel.innerHTML =
      '<div class="ts-head floating-panel-header" id="terrainStyleHead">' +
        '<span class="floating-panel-title"><i data-lucide="mountain"></i>' + NAME + '</span>' +
        '<button type="button" class="ts-collapse" data-ts="collapse" aria-expanded="true" title="Collapse" aria-label="Collapse legend"><i data-lucide="chevron-down"></i></button>' +
      '</div>' +
      '<div class="ts-body" id="terrainStyleBody"></div>';
    document.body.appendChild(panel);
    panel.addEventListener('click', onPanelClick);
    initDrag(panel, panel.querySelector('.ts-head'));
    return panel;
  }

  function toggleBtn(key, icon, label) {
    var on = !!state.show[key];
    return '<button type="button" class="ts-toggle' + (on ? ' ts-on' : '') + '" data-ts="toggle" data-key="' + key + '" aria-pressed="' + on + '" title="' + label + '">' +
      '<i data-lucide="' + icon + '"></i><span>' + label + '</span></button>';
  }

  function renderLegend() {
    var body = byId('terrainStyleBody');
    if (!body || !state.on) return;
    var c = state.contour, cDigits = c % 1 === 0 ? 0 : (Math.abs(c * 10 - Math.round(c * 10)) < 1e-9 ? 1 : 2);
    var utm = state.utm;
    var gridText = utm ? fmt(state.grid) + ' m (bold ' + fmt(state.gridMajor) + ' m) · ' + utm.datum + ' / UTM ' + utm.zone + (utm.south ? 'S' : 'N') + ' · EPSG:' + utm.epsg
                       : 'not available here';
    var v = viewer();
    if (v && v.scene.mode !== Cesium.SceneMode.SCENE3D) gridText = '3D view only';
    body.innerHTML =
      '<div class="ts-ramp" aria-hidden="true"></div>' +
      '<div class="ts-ramp-labels"><span>' + fmt(state.hMin, cDigits) + ' m</span><span>' + fmt(state.hMax, cDigits) + ' m</span></div>' +
      '<dl class="ts-facts">' +
        '<dt>Contours</dt><dd>' + fmt(c, cDigits) + ' m, bold ' + fmt(c * 5, cDigits) + ' m · one band each</dd>' +
        '<dt>Grid</dt><dd>' + gridText + '</dd>' +
        '<dt>Heights</dt><dd>' + heightLabel() + '</dd>' +
      '</dl>' +
      '<div class="ts-toggles">' +
        toggleBtn('bands', 'layers', 'Bands') +
        toggleBtn('contours', 'waves', 'Contours') +
        toggleBtn('grid', 'grid-3x3', 'Grid') +
        toggleBtn('shade', 'sun', 'Hillshade') +
      '</div>';
    icons();
  }

  function showLegend(show) {
    var panel = show ? ensurePanel() : byId('terrainStylePanel');
    if (!panel) return;
    panel.classList.toggle('visible', !!show);
    if (show) { renderLegend(); icons(); }
  }

  function onPanelClick(e) {
    var btn = e.target.closest('[data-ts]');
    if (!btn) return;
    if (btn.dataset.ts === 'toggle') {
      var key = btn.dataset.key;
      state.show[key] = !state.show[key];
      saveShow();
      pushUniforms();
      renderLegend();
      var v = viewer();
      if (v) v.scene.requestRender();
    } else if (btn.dataset.ts === 'collapse') {
      var panel = byId('terrainStylePanel');
      var collapsed = panel.classList.toggle('ts-collapsed');
      btn.setAttribute('aria-expanded', String(!collapsed));
      btn.title = collapsed ? 'Expand' : 'Collapse';
      btn.setAttribute('aria-label', collapsed ? 'Expand legend' : 'Collapse legend');
    }
  }

  function initDrag(panel, handle) {
    var sx, sy, ox, oy, dragging = false;
    handle.addEventListener('pointerdown', function(e) {
      if (e.target.closest('button')) return;
      var r = panel.getBoundingClientRect();
      dragging = true; sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top;
      handle.setPointerCapture(e.pointerId);
    });
    handle.addEventListener('pointermove', function(e) {
      if (!dragging) return;
      var x = Math.max(0, Math.min(window.innerWidth - 60, ox + e.clientX - sx));
      var y = Math.max(0, Math.min(window.innerHeight - 40, oy + e.clientY - sy));
      panel.style.left = x + 'px';
      panel.style.top = y + 'px';
      panel.style.bottom = 'auto';
    });
    ['pointerup', 'pointercancel'].forEach(function(t) {
      handle.addEventListener(t, function() { dragging = false; });
    });
  }

  // ---- LayerManager hook (pattern of arcgis.js) ----

  var neutralProvider = null;
  function createNeutralProvider() {
    if (!neutralProvider) {
      var c = document.createElement('canvas');
      c.width = c.height = 1;
      var g = c.getContext('2d');
      g.fillStyle = '#d9d9d4';
      g.fillRect(0, 0, 1, 1);
      neutralProvider = new Cesium.SingleTileImageryProvider({ url: c.toDataURL('image/png'), tileWidth: 1, tileHeight: 1 });
    }
    return Promise.resolve(neutralProvider);
  }

  function register(lm) {
    if (!lm || !lm.allBasemapLayers || lm.allBasemapLayers.some(function(b) { return b.id === ID; })) return;
    var at = lm.allBasemapLayers.findIndex(function(b) { return b.id === 'none'; });
    if (at < 0) at = lm.allBasemapLayers.length;
    lm.allBasemapLayers.splice(at, 0, { id: ID, name: NAME, providerFactory: createNeutralProvider, layer: null, active: false });
    lm.applyImageryAccess();
    lm.updateBasemapUI();
  }

  function hook() {
    if (typeof LayerManager === 'undefined' || typeof Cesium === 'undefined') return;
    var origInit = LayerManager.init;
    LayerManager.init = async function() {
      var result = await origInit.apply(this, arguments);
      register(this);
      return result;
    };
    var origSwitch = LayerManager.switchBasemap;
    LayerManager.switchBasemap = async function() {
      var result = await origSwitch.apply(this, arguments);
      sync();
      return result;
    };
    if (LayerManager.viewer) register(LayerManager);   // init already ran
  }

  hook();

  window.GEOBIM_TERRAIN_STYLE = {
    ID: ID,
    isActive: function() { return state.on; },
    refresh: refresh,
    state: function() {
      return { on: state.on, hMin: state.hMin, hMax: state.hMax, contour: state.contour, grid: state.grid, gridMajor: state.gridMajor,
               heightModel: state.heightModel, utm: state.utm && { zone: state.utm.zone, epsg: state.utm.epsg }, show: Object.assign({}, state.show) };
    }
  };

})();
