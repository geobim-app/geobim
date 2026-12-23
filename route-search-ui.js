/**
 * geoBIM.app
 * © 2026 Christof Lorenz
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */


// ===============================
// ROUTE SEARCH: PANEL
// Block "Find routes between points" of the route panel (#rdFinder). Takes
// start, points to pass and end from the map, no-go areas drawn by hand or from
// GIS files, loads the terrain in between and runs route-search.js in a Web
// Worker. The routes found are shown on the map and in a table; "Use" turns one
// into a normal route (route-design.js), whose volumes are calculated again
// with fresh terrain heights.
//
// The cross-section is that of the open route, or the starting values. Points,
// areas and results are not saved with a scene, routes taken over are.
// ===============================
'use strict';

(function() {
  if (!window.BimViewer) return;
  var RD = BimViewer.routeDesign, SA = BimViewer.siteAnalysis;
  if (!RD || !RD.addStored || !RD.optimizeStart || typeof ROUTE_OPTIMIZE === 'undefined') {
    console.warn('route-search-ui.js: route modules missing — no search between points');
    return;
  }
  var kit = SA.exportKit, num = kit.num, GEO = ROUTE_GEOMETRY, EARTH = ROUTE_EARTHWORKS, OPT = ROUTE_OPTIMIZE;

  var MAX_LENGTH = 5000, MAX_POINTS = 10, MAX_CELLS = 200000, CELL = 2, MAX_CORNERS = 500000;   // m, points, terrain heights, m
  var NAMES = 'ABCDE', COLORS = ['#e69f00', '#56b4e9', '#cc79a7', '#f0e442', '#d55e00'];
  // name: [label, start, smallest, largest, step]
  var LIMITS = {
    width: ['Road width m', 4, 1, 40, 0.5], maxGrade: ['Largest grade %', 10, 0.5, 30, 0.5], minRadius: ['Smallest radius m', 20, 5, 500, 5],
    minCurve: ['Smallest vertical curve m', RD.optimizeStart.minCurve, 10, 20000, 50], aside: ['Search up to m beside the line', 200, 20, 2000, 50],
    near: ['Pass points within m', 10, 1, 200, 1], count: ['Routes, at most', 4, 1, 5, 1]
  };
  var LOOK = 4;                  // routes looked for at least: the first one found is often not the cheapest
  var BUILT = {                  // only with bridges and tunnels
    bridgeFrom: ['Bridge from m above terrain', RD.optimizeStart.bridgeFrom, 2, 50, 1], tunnelFrom: ['Tunnel from m below terrain', RD.optimizeStart.tunnelFrom, 3, 100, 1]
  };
  var BUILT_PRICES = {
    bridge: ['Bridge €/m', RD.optimizeStart.bridge, 0, 1000000, 500], tunnel: ['Tunnel €/m', RD.optimizeStart.tunnel, 0, 1000000, 500], each: ['Each bridge or tunnel, extra €', RD.optimizeStart.each, 0, 10000000, 5000]
  };
  var PRICES = {
    cut: ['Cut €/m³', RD.optimizeStart.cut, 0, 10000, 1], fill: ['Fill €/m³', RD.optimizeStart.fill, 0, 10000, 1],
    away: ['Take surplus away €/m³', RD.optimizeStart.away, 0, 10000, 1], bring: ['Bring in missing fill €/m³', RD.optimizeStart.bring, 0, 10000, 1],
    road: ['Road €/m', RD.optimizeStart.road, 0, 100000, 10]
  };
  var ALL = Object.assign({}, LIMITS, PRICES, BUILT, BUILT_PRICES), values = { structures: false, cross: false };
  Object.keys(ALL).forEach(function(k) { values[k] = ALL[k][1]; });

  var F = RD.finder = { points: [], areas: [], gis: false, found: [], running: null, note: '', values: values };
  var asideSet = false, entities = [];

  function byId(id) { return document.getElementById(id); }
  function draw() { BimViewer.viewer.scene.requestRender(); }

  // ---- map ----

  function degrees(ring, closed) {
    return (closed ? ring.concat([ring[0]]) : ring).map(function(p) { return Cesium.Cartesian3.fromDegrees(p[0], p[1]); });
  }

  function show() {
    var ds = RD.dataSource(), open = !byId('rdFinder').hidden, teal = kit.cesiumColor('--brand-teal', '#2ECFB0');
    entities.forEach(function(e) { ds.entities.remove(e); });
    entities = [];
    if (!open) { draw(); return; }
    function line(positions, width, material) {
      entities.push(ds.entities.add({ polyline: { positions: positions, width: width, material: material, clampToGround: true, classificationType: Cesium.ClassificationType.BOTH } }));
    }
    function mark(at, text, color, size) {
      var ground = Cesium.HeightReference.CLAMP_TO_GROUND;
      entities.push(ds.entities.add({
        position: Cesium.Cartesian3.fromDegrees(at[0], at[1]),
        point: { pixelSize: size, color: color, outlineColor: Cesium.Color.WHITE, outlineWidth: 2, heightReference: ground, disableDepthTestDistance: Number.POSITIVE_INFINITY },
        label: { text: text, font: '600 14px sans-serif', fillColor: Cesium.Color.WHITE, outlineColor: Cesium.Color.BLACK, outlineWidth: 3, style: Cesium.LabelStyle.FILL_AND_OUTLINE,
                 pixelOffset: new Cesium.Cartesian2(0, -18), heightReference: ground, disableDepthTestDistance: Number.POSITIVE_INFINITY }
      }));
    }
    var red = kit.cesiumColor('--error', '#f87171');
    F.areas.forEach(function(ring) {
      entities.push(ds.entities.add({ polygon: { hierarchy: degrees(ring), material: red.withAlpha(0.3), classificationType: Cesium.ClassificationType.BOTH } }));
      line(degrees(ring, true), 2, red);
    });
    if (!F.found.length && F.points.length > 1) line(degrees(F.points), 2, new Cesium.PolylineDashMaterialProperty({ color: teal, dashLength: 12 }));
    F.found.forEach(function(r, i) {
      var color = kit.cesiumColor('--rd-variant-' + i, COLORS[i]), axis = GEO.buildAxis(r.points), n = Math.ceil(axis.length / 4), pts = [];
      for (var k = 0; k <= n; k++) { var p = GEO.pointAt(axis, axis.start + axis.length * k / n); pts.push(r.crs.inverse(p.x, p.y)); }
      line(degrees(pts), 5, new Cesium.PolylineOutlineMaterialProperty({ color: color, outlineColor: Cesium.Color.BLACK, outlineWidth: 1 }));
      // bridges and tunnels: white with a border in the colour of the route
      r.structures.forEach(function(b) {
        line(degrees(RD.structureLine(axis, { s0: b.from, s1: b.to }, function(x, y) { return r.crs.inverse(x, y); })), 9, new Cesium.PolylineOutlineMaterialProperty({ color: Cesium.Color.WHITE, outlineColor: color, outlineWidth: 3 }));
      });
      // letters at different places, as routes meet in the middle
      mark(pts[Math.round(n * (0.35 + 0.08 * i))], NAMES[i], color, 9);
    });
    F.points.forEach(function(p, i) { mark(p, i === 0 ? 'Start' : i === F.points.length - 1 ? 'End' : String(i + 1), teal, 11); });
    draw();
  }

  // ---- terrain and areas ----

  function lengthOf(points) {
    return points.reduce(function(sum, p, i) { return i ? sum + Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) : 0; }, 0);
  }

  // Polygons of the visible GIS layers near the raster, [[ring, hole, …]] in lon/lat
  function gisPolygons() {
    var out = [];
    if (!window.GEOBIM_GIS_FILES) return out;
    function take(g) {
      if (!g) return;
      if (g.type === 'Polygon') out.push(g.coordinates);
      else if (g.type === 'MultiPolygon') g.coordinates.forEach(function(c) { out.push(c); });
      else if (g.type === 'GeometryCollection') (g.geometries || []).forEach(take);
    }
    GEOBIM_GIS_FILES.layers().forEach(function(l) { if (l.visible && l.geojson) (l.geojson.features || []).forEach(function(f) { take(f.geometry); }); });
    return out;
  }

  function areasIn(crs, raster) {
    var a = crs.inverse(raster.x0, raster.y0), b = crs.inverse(raster.x0 + raster.nx * raster.cell, raster.y0 + raster.ny * raster.cell);
    var pad = 0.002, corners = 0;
    var list = F.areas.map(function(ring) { return [ring]; }).concat(F.gis ? gisPolygons() : []).filter(function(rings) {
      if (!rings.length || !rings[0].length) return false;
      var w = Infinity, e = -Infinity, s = Infinity, n = -Infinity;
      rings[0].forEach(function(p) { w = Math.min(w, p[0]); e = Math.max(e, p[0]); s = Math.min(s, p[1]); n = Math.max(n, p[1]); });
      return w < Math.max(a[0], b[0]) + pad && e > Math.min(a[0], b[0]) - pad && s < Math.max(a[1], b[1]) + pad && n > Math.min(a[1], b[1]) - pad;
    });
    list.forEach(function(rings) { rings.forEach(function(r) { corners += r.length; }); });
    if (corners > MAX_CORNERS) throw new Error('The no-go areas have too many points (' + num(corners) + ')');
    return list.map(function(rings) { return rings.map(function(ring) { return ring.map(function(p) { return crs.forward(p[0], p[1]); }); }); });
  }

  function section() {
    var open = RD.current();
    return Object.assign(EARTH.defaults(), open ? JSON.parse(JSON.stringify(open.section)) : {}, { left: values.width / 2, right: values.width / 2, parts: [], structures: [] });
  }

  // The worker gets the same files as the page, with their version
  function worker() {
    var urls = ['route-geometry.js', 'route-earthworks.js', 'route-optimize.js', 'route-search.js'].map(function(f) {
      var tag = document.querySelector('script[src^="' + f + '"]');
      return tag ? tag.src : new URL(f, document.baseURI).href;
    });
    var url = URL.createObjectURL(new Blob(['importScripts(' + urls.map(function(u) { return JSON.stringify(u); }).join(',') + ');ROUTE_SEARCH.serve(self);'], { type: 'text/javascript' }));
    var w = new Worker(url);
    setTimeout(function() { URL.revokeObjectURL(url); }, 30000);
    return w;
  }

  function stop() {
    if (!F.running) return;
    F.running.job.cancelled = true;
    if (F.running.worker) F.running.worker.terminate();
    if (F.running.end) F.running.end();
    F.running = null;
  }

  async function search() {
    if (F.running || F.points.length < 2) return;
    var run = F.running = { job: { cancelled: false }, worker: null };
    run.job.onProgress = function(f, text) { if (!run.job.cancelled) RD.status(text); };
    F.found = [];
    F.note = '';
    render();
    show();
    try {
      var sys = await RD.systemFor(F.points[Math.floor(F.points.length / 2)]);
      if (run.job.cancelled) return;
      var pts = F.points.map(function(p) { var q = sys.crs.forward(p[0], p[1]); return { x: q[0], y: q[1] }; });
      if (lengthOf(pts) > MAX_LENGTH) throw new Error('The search works up to ' + MAX_LENGTH / 1000 + ' km');
      var line = GEO.buildAxis(pts.map(function(p) { return { x: p.x, y: p.y, r: 0 }; }));
      if (!line.ok) throw new Error('Two points are in the same place, or the line turns back on itself');
      var sec = section(), used = Object.assign({}, values), beside = values.structures ? OPT.bandFor(sec, values, values) + 10 : 60;
      var raster = OPT.corridor(line, values.aside + beside, CELL, MAX_CELLS), areas = areasIn(sys.crs, raster);
      var x = raster.index.map(function(k) { return raster.x0 + (k % raster.nx) * raster.cell; }), y = raster.index.map(function(k) { return raster.y0 + Math.floor(k / raster.nx) * raster.cell; });
      var res = await RD.heightsAt({ crs: sys.crs, source: sys.source, name: 'Route search' }, x, y, run.job);
      raster.h = new Float64Array(raster.nx * raster.ny).fill(NaN);
      raster.index.forEach(function(k, i) { raster.h[k] = res.heights[i]; });
      delete raster.index;
      var prices = {};
      Object.keys(PRICES).concat(Object.keys(BUILT_PRICES)).forEach(function(k) { prices[k] = values[k]; });
      run.worker = worker();
      await new Promise(function(done, fail) {
        run.end = done;
        run.worker.onerror = function(e) { fail(new Error(e.message || 'The search could not be started')); };
        run.worker.onmessage = function(e) {
          var m = e.data;
          if (run.job.cancelled) return;
          if (m.error) fail(new Error(m.error));
          else if (m.done) done();
          else if (m.route) {
            F.found.push(Object.assign(m.route, { crs: sys.crs, source: sys.source, section: sec, values: used, areas: areas }));
            F.found.sort(function(a, b) { return a.cost - b.cost; });
            F.found.length = Math.min(F.found.length, used.count);
            results();
            show();
          } else RD.status(m.text);
        };
        run.worker.postMessage({ points: pts, raster: raster, areas: areas, aside: values.aside, near: values.near, count: Math.max(LOOK, used.count), section: sec,
                                 maxGrade: values.maxGrade / 100, minRadius: values.minRadius, minCurve: values.minCurve, prices: prices,
                                 structures: values.structures ? { bridgeFrom: values.bridgeFrom, tunnelFrom: values.tunnelFrom } : null, cross: values.cross }, [raster.h.buffer]);
      });
      if (run.job.cancelled) return;
      F.note = 'Terrain: ' + res.source + ', points every ' + num(raster.cell, 1) + ' m' + (areas.length ? '. No-go areas: ' + num(areas.length) : '') + '.';
      RD.status(F.found.length + (F.found.length === 1 ? ' route' : ' routes') + ' found' + (F.found.length < values.count ? ', no other one that is different enough' : ''), 'ok');
    } catch (e) {
      if (run.job.cancelled) return;
      console.error('Route search:', e);
      RD.status(e.message, 'error');
    } finally {
      if (run.worker) run.worker.terminate();
      if (F.running === run) { F.running = null; render(); }
    }
  }

  async function use(i) {
    var r = F.found[i], v = r && r.values;
    if (!r) return;
    var mid = r.points[Math.floor(r.points.length / 2)], at = r.crs.inverse(mid.x, mid.y), taken = RD.routes.map(function(q) { return q.name; }), name = 'Variant ' + NAMES[i];
    for (var n = 2; taken.indexOf(name) >= 0; n++) name = 'Variant ' + NAMES[i] + ' (' + n + ')';
    var optimize = { change: 'grade', minCurve: v.minCurve, minRadius: v.minRadius, structures: v.structures, cross: v.cross, avoid: true };
    Object.keys(PRICES).concat(Object.keys(BUILT), Object.keys(BUILT_PRICES)).forEach(function(k) { optimize[k] = v[k]; });
    try {
      var route = await RD.addStored({ name: name, epsg: r.crs.epsg, lon: at[0], lat: at[1], points: r.points, grade: r.grade, auto: false,
        maxGrade: v.maxGrade / 100, section: Object.assign({}, r.section, { structures: r.structures }), bulking: 1, source: r.source, optimize: optimize });
      // those near the route only: the others play no part in “Optimise”
      if (route && r.areas.length) {
        var x = r.points.map(function(p) { return p.x; }), y = r.points.map(function(p) { return p.y; }), pad = 150;
        route.areas = r.areas.filter(function(rings) {
          var a = rings[0].map(function(p) { return p[0]; }), b = rings[0].map(function(p) { return p[1]; });
          return least(a) < most(x) + pad && most(a) > least(x) - pad && least(b) < most(y) + pad && most(b) > least(y) - pad;
        });
        RD.drawMarkers();
        RD.render();
      }
    } catch (e) {
      RD.status(e.message, 'error');
    }
  }

  function least(l) { return l.reduce(function(m, v) { return Math.min(m, v); }, Infinity); }
  function most(l) { return l.reduce(function(m, v) { return Math.max(m, v); }, -Infinity); }

  // ---- block in the panel ----

  function check(key, label) {
    return '<label class="rd-finder-check"><input type="checkbox" data-route-find-switch="' + key + '"' + (values[key] ? ' checked' : '') + (F.running ? ' disabled' : '') + '><span>' + label + '</span></label>';
  }

  function field(k) {
    var f = ALL[k];
    return '<label class="rd-field"><span>' + f[0] + '</span><input type="number" class="modern-input" data-route-find-value="' + k + '" value="' + values[k] + '" step="' + f[4] + '" aria-label="' + f[0] + '"' + (F.running ? ' disabled' : '') + '></label>';
  }
  function button(action, icon, label, title, off, kind) {
    return '<button type="button" class="modern-btn modern-btn-' + (kind || 'secondary') + '" data-route-find="' + action + '" title="' + title + '"' + (off ? ' disabled' : '') + '><i data-lucide="' + icon + '"></i><span>' + label + '</span></button>';
  }

  function table() {
    if (!F.found.length) return '';
    function balance(r) { var n = r.cut - r.fill; return Math.abs(n) < 0.5 ? '0' : (n > 0 ? '+' : '−') + num(Math.abs(n)); }
    var rows = [['Cost k€', function(r) { return num(r.cost / 1000, 1); }], ['Length m', function(r) { return num(r.length); }], ['Cut m³', function(r) { return num(r.cut); }],
      ['Fill m³', function(r) { return num(r.fill); }], ['Balance m³', balance], ['Deepest cut m', function(r) { return num(r.maxCut, 1); }], ['Highest fill m', function(r) { return num(r.maxFill, 1); }],
      ['Largest grade %', function(r) { return num(r.steep * 100, 1); }], ['Smallest radius m', function(r) { return r.radius ? num(r.radius) : '–'; }]];
    [['bridges', 'Bridges m'], ['tunnels', 'Tunnels m']].forEach(function(t) { if (F.found.some(function(r) { return r[t[0]] > 0; })) rows.push([t[1], function(r) { return r[t[0]] ? num(r[t[0]]) : '–'; }]); });
    if (F.found.some(function(r) { return r.topsoil > 0; })) rows.splice(5, 0, ['Topsoil m³', function(r) { return num(r.topsoil); }]);
    return '<div class="rd-variants-box"><table class="rd-table rd-variants"><thead><tr><th></th>' + F.found.map(function(r, i) { return '<th scope="col"><span class="rd-variant-name rd-variant-' + i + '">' + NAMES[i] + '</span></th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function(row) { return '<tr><td>' + row[0] + '</td>' + F.found.map(function(r) { return '<td>' + row[1](r) + '</td>'; }).join('') + '</tr>'; }).join('') +
      '<tr><td></td>' + F.found.map(function(r, i) { return '<td><button type="button" class="modern-btn modern-btn-secondary" data-route-find="use" data-index="' + i + '" title="Adds route ' + NAMES[i] + ' to the list below"' + (F.running ? ' disabled' : '') + '>Use</button></td>'; }).join('') + '</tr></tbody></table></div>' +
      (F.found.some(function(r) { return r.overlap; }) ? '<div class="sa-warn"><i data-lucide="triangle-alert"></i><span>Earthworks of one route overlap in places, for example in hairpin bends. Volumes there count twice.</span></div>' : '') +
      '<div class="modern-hint">Cheapest first, for these prices. Good solutions, not proven to be the best ones. ' + (F.found[0].values.structures ? 'Bridges and tunnels are white on the map and only counted by length. Land' : 'Bridges, tunnels, land') + ' and crossings are not included. ' + F.note + ' “Use” calculates the volumes again in detail.</div>';
  }

  function results() {
    var box = byId('rdFinderResults');
    if (box) box.innerHTML = table();
    if (window.lucide) lucide.createIcons();
  }

  function render() {
    var box = byId('rdFinder');
    if (!box || box.hidden) return;
    var busy = !!F.running, active = document.activeElement, key = box.contains(active) && (active.dataset.routeFindValue ? '[data-route-find-value="' + active.dataset.routeFindValue + '"]' : active.dataset.routeFindSwitch ? '[data-route-find-switch="' + active.dataset.routeFindSwitch + '"]' : active.dataset.routeFind ? '[data-route-find="' + active.dataset.routeFind + '"]' : null);
    var prices = box.querySelector('.rd-details'), priced = prices && prices.open, vias = Math.max(0, F.points.length - 2);
    box.innerHTML =
      '<div class="rd-finder-line">' + (F.points.length < 2 ? 'Set a start and an end first' : (vias ? 'Start, end and ' + vias + (vias === 1 ? ' point' : ' points') + ' to pass' : 'Start and end are set')) + '</div>' +
      '<div class="rd-suggest">' + button('points', 'map-pin', F.points.length ? 'Set again' : 'Set points', 'First point is the start, last one the end, points in between are passed', busy) +
      button('area', 'octagon-x', 'No-go area', 'Draw an area that neither road nor slopes may touch', busy) + '</div>' +
      (F.areas.length ? '<div class="rd-finder-line"><span>' + F.areas.length + (F.areas.length === 1 ? ' no-go area' : ' no-go areas') + '</span>' + '<button type="button" class="modern-icon-btn sa-icon-btn" data-route-find="areas-remove" title="Remove the no-go areas" aria-label="Remove the no-go areas"' + (busy ? ' disabled' : '') + '><i data-lucide="trash-2"></i></button></div>' : '') +
      '<label class="rd-finder-check"><input type="checkbox" data-route-find-gis' + (F.gis ? ' checked' : '') + (busy ? ' disabled' : '') + '><span>Polygons of visible GIS files are no-go areas</span></label>' +
      Object.keys(LIMITS).filter(function(k) { return k !== 'near' || vias; }).map(field).join('') +
      check('structures', 'Bridges and tunnels where cheaper') +
      (values.structures ? Object.keys(BUILT).map(field).join('') + (F.areas.length || F.gis ? check('cross', 'They may cross no-go areas, e.g. water') : '') : '') +
      '<details class="rd-details"' + (priced ? ' open' : '') + '><summary>Prices: cut ' + num(values.cut, values.cut % 1 ? 2 : 0) + ', fill ' + num(values.fill, values.fill % 1 ? 2 : 0) + ' €/m³</summary>' + Object.keys(PRICES).concat(values.structures ? Object.keys(BUILT_PRICES) : []).map(field).join('') +
      '<div class="modern-hint">Round figures to begin with, not from a price list.' + (values.structures ? ' Bridges and tunnels: for the width of this road.' : '') + '</div></details>' +
      '<div class="modern-hint">Slopes, pavement, ditch and topsoil: ' + (RD.current() ? 'as in ' + kit.esc(RD.current().name) : 'starting values, or those of the open route') + '.</div>' +
      '<div class="rd-suggest">' + (busy ? button('cancel', 'x', 'Cancel', 'Stops the search, routes found so far stay') : button('run', 'search', 'Find routes', 'Looks for several routes between the points', F.points.length < 2, 'primary')) + '</div>' +
      '<div id="rdFinderResults">' + table() + '</div>';
    var again = key && box.querySelector(key);
    if (again) again.focus({ preventScroll: true });
    if (window.lucide) lucide.createIcons();
  }

  function setPoints(deg) {
    if (deg.length > MAX_POINTS) { RD.status('At most ' + MAX_POINTS + ' points', 'error'); return; }
    F.points = deg.map(function(p) { return [p[0], p[1]]; });
    F.found = [];
    F.note = '';
    if (!asideSet) {
      for (var i = 1, sum = 0; i < deg.length; i++) sum += new Cesium.EllipsoidGeodesic(Cesium.Cartographic.fromDegrees(deg[i - 1][0], deg[i - 1][1]), Cesium.Cartographic.fromDegrees(deg[i][0], deg[i][1])).surfaceDistance;
      values.aside = Math.max(50, Math.min(1000, Math.round(sum * 0.25 / 10) * 10));
    }
    render();
    show();
  }

  function outdated() { if (F.found.length) { F.found = []; F.note = ''; } render(); show(); }

  function onClick(e) {
    var b = e.target.closest && e.target.closest('[data-route-find]');
    if (!b || b.disabled) return;
    var box = byId('rdFinder');
    switch (b.dataset.routeFind) {
      case 'toggle':
        box.hidden = !box.hidden;
        b.setAttribute('aria-expanded', String(!box.hidden));
        if (box.hidden && F.running) { stop(); RD.status('Search stopped'); }
        render();
        show();
        break;
      case 'points':
        RD.startDraw(false, { name: 'Find routes', hint: 'right-click or tap: start, points to pass, end', least: 2, done: setPoints });
        b.blur();                                    // Enter and Esc belong to the drawing
        break;
      case 'area':
        RD.startDraw(false, { name: 'No-go area', hint: 'right-click or tap adds corners', least: 3, done: function(deg) { F.areas.push(deg.map(function(p) { return [p[0], p[1]]; })); outdated(); } });
        b.blur();
        break;
      case 'areas-remove': F.areas = []; outdated(); break;
      case 'run': search(); break;
      case 'cancel': stop(); RD.status('Search stopped'); render(); break;
      case 'use': use(Number(b.dataset.index)); break;
    }
  }

  function onChange(e) {
    var k = e.target.dataset && e.target.dataset.routeFindValue;
    if (e.target.matches && e.target.matches('[data-route-find-gis]')) { F.gis = e.target.checked; setTimeout(outdated, 0); return; }
    if (e.target.dataset && e.target.dataset.routeFindSwitch) { values[e.target.dataset.routeFindSwitch] = e.target.checked; setTimeout(render, 0); return; }
    if (!k) return;
    var f = ALL[k], v = parseFloat(e.target.value);
    if (!isFinite(v) || v < f[2] || v > f[3]) RD.status('Allowed: ' + f[2] + ' to ' + f[3], 'error');
    else {
      values[k] = k === 'count' ? Math.round(v) : v;
      if (k === 'aside') asideSet = true;
      RD.status('');
    }
    // after the focus has moved on. Routes found stay, they carry their own values
    setTimeout(render, 0);
  }

  document.addEventListener('click', onClick);
  document.addEventListener('change', onChange);
  // the open route gives the cross-section
  RD.afterRender.push(function() { if (!F.running) render(); });
  // a scene that is loaded or cleared starts without a search
  ['clearAll', 'importState'].forEach(function(name) {
    var orig = RD[name];
    RD[name] = function() {
      stop();
      F.points = []; F.areas = []; F.found = []; F.note = '';
      render();
      if (entities.length) show();
      return orig.apply(this, arguments);
    };
  });

  F.search = search;
  F.use = use;
  F.setPoints = setPoints;
})();
