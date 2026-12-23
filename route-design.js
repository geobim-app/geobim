/**
 * geoBIM.app
 * © 2026 Christof Lorenz
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// ===============================
// ROUTE DESIGN (panel "Route")
// Draws the axis of a route on the map and turns it into earthworks: tangent
// points with radii, gradient, cross-section, cut and fill. The calculation is
// in route-geometry.js and route-earthworks.js, this file holds the routes,
// asks for terrain heights, and shows the result in the panel and on the map.
//
// Coordinates: every route is calculated in the projected system of the place
// it was drawn in — RD New in the Netherlands, otherwise UTM.
// Heights: the same sources as the site analysis (SA.exportKit.sampleHeights),
// always the unchanged terrain, never its grading.
//
// Terrain heights are kept while only the gradient, crossfall or slopes
// change; a new axis, width or source samples again. The strip starts 20 m
// wide on each side and doubles until the slopes reach the terrain.
//
// A route can also be traced: points set along a track become straights and
// curves (route-trace.js). The traced points stay with the route, so the
// distance to them is shown and another tolerance can be tried.
//
// Map: tangent points of the open route can be dragged while the panel is
// open. Markup: ui-route-section.js, styles: route-styles.css.
// Needs site-analysis.js, projected-coords.js and the two route modules.
// ===============================
'use strict';

(function() {

  var GEO = window.ROUTE_GEOMETRY || (typeof ROUTE_GEOMETRY !== 'undefined' ? ROUTE_GEOMETRY : null);
  var EARTH = window.ROUTE_EARTHWORKS || (typeof ROUTE_EARTHWORKS !== 'undefined' ? ROUTE_EARTHWORKS : null);
  var SA = window.BimViewer && BimViewer.siteAnalysis;
  if (!GEO || !EARTH || !SA || !SA.exportKit || !SA.exportKit.sampleHeights || !window.GEOBIM_PROJ) {
    console.warn('route-design.js: route or site analysis modules missing — no route design');
    return;
  }
  var kit = SA.exportKit, num = kit.num, esc = kit.esc;

  var START_RADIUS = 20;         // m
  // Starting values for suggested radii, all editable, not from a standard
  var START_DESIGN = { speed: 30, friction: 0.15, vehicle: 15, deviation: 2 };
  var DITCHES = [['none', 'None'], ['both', 'Both sides'], ['left', 'Left'], ['right', 'Right']];
  var START_TOLERANCE = 1;       // m, traced points may be this far from the axis
  var START_GRADE = 0.10;        // largest grade, decimal
  var MAX_LENGTH = 20000;        // m
  var MAX_SAMPLES = 400000;      // terrain points per route; coarser grid beyond
  var BAND = 20, MAX_BAND = 160; // m beyond each edge
  var DOUBLE_CLICK_MS = 500;
  var GRAB_PX = { mouse: 12, touch: 26 };

  var RD = BimViewer.routeDesign = {
    routes: [], drawing: null,
    afterRender: []     // hooks for extension modules (route-profile.js)
  };
  var openRoute = null, openTab = 'axis';
  var seq = 0, source = null, drawBar = null, drag = null, dragEnd = 0, cameraTimer = null, openDetails = {}, stationMark = null, sectionMark = null, sectionTimer = null;
  var lastPointer = 'mouse', held = false, renderLater = false;

  function viewer() { return BimViewer.viewer; }
  function byId(id) { return document.getElementById(id); }
  function requestRender() { if (viewer()) viewer().scene.requestRender(); }
  function isTouch() { return lastPointer === 'touch' || lastPointer === 'pen'; }
  function current() { return RD.routes.find(function(r) { return r.id === openRoute; }) || null; }

  function status(msg, kind) {
    var s = byId('rdStatus');
    if (!s) return;
    s.textContent = msg || '';
    s.className = 'sa-status' + (kind ? ' sa-status-' + kind : '');
  }

  function ds() {
    if (!source) {
      source = new Cesium.CustomDataSource('routeDesign');
      viewer().dataSources.add(source);
    }
    return source;
  }

  // ===============================
  // ROUTES
  // ===============================

  // Projected system and height source for a place [lon, lat]
  async function systemFor(at) {
    var nl = !!(SA.inNetherlands && SA.inNetherlands(at[0], at[1])), crs = await GEOBIM_PROJ.systemAt(at[1], at[0], nl);
    if (!crs) throw new Error('No projected coordinates here');
    return { crs: crs, source: nl && SA.heightSources.ahn ? 'ahn' : SA.settings.source };
  }

  async function addRoute(deg, traced) {
    var run = loads;
    try {
      var sys = await systemFor(deg[Math.floor(deg.length / 2)]), crs = sys.crs;
      if (run !== loads) return null;
      var pts = deg.map(function(d) { var p = crs.forward(d[0], d[1]); return { x: p[0], y: p[1], r: 0, h: d[2] }; });
      var radii = GEO.fitRadii(pts, START_RADIUS);
      pts.forEach(function(p, i) { p.r = radii[i]; });
      var trace = traced ? { points: pts.map(function(p) { return { x: p.x, y: p.y, h: p.h }; }), tolerance: START_TOLERANCE } : null, failed = null;
      if (trace) {
        try { pts = fitTrace(trace); } catch (e) { failed = e.message + '. The points are tangent points now'; }
      }
      var route = {
        id: ++seq, name: 'Route ' + seq, crs: crs, points: pts, axis: null,
        grade: [], auto: true, maxGrade: START_GRADE, profile: null,
        section: Object.assign(EARTH.defaults(), { parts: [], structures: [] }), bulking: 1,
        design: Object.assign({}, START_DESIGN), suggested: null,
        source: sys.source,
        band: BAND, terrain: null, result: null, error: null, job: null, entities: [], markers: [],
        areas: [],        // no-go areas for route-optimize-ui.js, [[ring, hole, …]] in the system of the route
        trace: trace,     // { points: [{ x, y, h }], tolerance } or null
        show3d: true      // in the terrain, see route-terrain.js
      };
      RD.routes.push(route);
      openRoute = route.id;
      openTab = 'axis';
      render();
      await update(route);
      if (failed && !route.job) status(failed, 'error');
      return route;
    } catch (e) {
      console.error('Route:', e);
      status(e.message, 'error');
      return null;
    }
  }

  // Tangent points through a traced line, heights from the nearest traced point
  function fitTrace(trace) {
    return ROUTE_TRACE.fit(trace.points, trace.tolerance).points.map(function(p) {
      var near = trace.points.reduce(function(a, b) { return Math.hypot(b.x - p.x, b.y - p.y) < Math.hypot(a.x - p.x, a.y - p.y) ? b : a; });
      return { x: p.x, y: p.y, r: p.r, h: near.h };
    });
  }

  function traceAgain(route) {
    try {
      route.points = fitTrace(route.trace);
      changedAxis(route);
    } catch (e) {
      status(e.message, 'error');
    }
  }

  function removeRoute(route) {
    if (route.job) route.job.cancelled = true;
    route.entities.concat(route.markers, route.dots || []).forEach(function(e) { ds().entities.remove(e); });
    RD.routes = RD.routes.filter(function(r) { return r !== route; });
    if (openRoute === route.id) openRoute = RD.routes.length ? RD.routes[RD.routes.length - 1].id : null;
    status('');
    render();
    drawMarkers();
    requestRender();
  }

  // ===============================
  // STATE (scenes: route-scenes.js)
  // Routes as plain JSON. Terrain heights are not stored: a restore samples
  // them again. Points are kept in projected coordinates, unrounded, as curves
  // may fill the room between two points exactly.
  // ===============================

  var STATE_VERSION = 1, MAX_POINTS = 1000, MAX_ROUTES = 100, MAX_PARTS = 200, MAX_CORNERS = 2000;     // corners: of all no-go areas of a route
  var loads = 0;                 // a newer load or clear stops an older one

  function exportState() {
    if (!RD.routes.length) return null;
    return { version: STATE_VERSION, routes: RD.routes.map(function(r) {
      var mid = r.points[Math.floor(r.points.length / 2)], at = r.crs.inverse(mid.x, mid.y);
      var out = {
        name: r.name, epsg: r.crs.epsg, lon: at[0], lat: at[1],
        points: r.points.map(function(p) { return { x: p.x, y: p.y, r: p.r, h: p.h }; }),
        grade: r.grade.map(function(g) { return { s: g.s, z: g.z, h: g.h || 0 }; }),
        auto: r.auto, maxGrade: r.maxGrade, section: JSON.parse(JSON.stringify(r.section)), bulking: r.bulking,
        design: Object.assign({}, r.design), source: r.source, show3d: r.show3d
      };
      // larger ones would make a scene too big, they are gone after loading
      if (r.areas.length && corners(r.areas) <= MAX_CORNERS) out.areas = r.areas.map(function(rings) { return { rings: rings.map(function(ring) { return { xy: [].concat.apply([], ring.map(function(p) { return [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]; })) }; }) }; });
      if (r.optimize) out.optimize = Object.assign({}, r.optimize);
      if (r.trace) out.trace = { tolerance: r.trace.tolerance, points: r.trace.points.map(function(p) { return { x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000 }; }) };
      if (r.result) out.summary = { lengthM: Math.round(r.axis.length * 100) / 100, cutM3: Math.round(r.result.cut), fillM3: Math.round(r.result.fill), topsoilM3: Math.round(r.result.topsoil), source: r.terrain.source, datum: r.terrain.datum };
      return out;
    }) };
  }

  function clearAll() {
    loads++;
    stopDraw();
    RD.routes.slice().forEach(removeRoute);
  }

  function corners(areas) { return areas.reduce(function(n, rings) { return n + rings.reduce(function(m, ring) { return m + ring.length; }, 0); }, 0); }

  // Stored without arrays in arrays, which Firestore does not take
  function readAreas(list) {
    var out = (Array.isArray(list) ? list : []).slice(0, MAX_CORNERS).map(function(a) {
      return (a && Array.isArray(a.rings) ? a.rings : []).filter(function(r) { return r && Array.isArray(r.xy) && r.xy.length >= 6 && r.xy.length % 2 === 0 && r.xy.every(isNum); }).map(function(r) {
        var ring = [];
        for (var i = 0; i < r.xy.length; i += 2) ring.push([r.xy[i], r.xy[i + 1]]);
        return ring;
      });
    }).filter(function(rings) { return rings.length; });
    return corners(out) <= MAX_CORNERS ? out : [];
  }

  function isNum(v) { return typeof v === 'number' && isFinite(v); }

  // Takes over the known numbers of from that are allowed (FIELDS)
  function takeNumbers(to, from, names, scale) {
    names.forEach(function(k) {
      var v = from && from[k], f = FIELDS[k], u = scale && scale[k] || 1;
      if (isNum(v) && !(v * u < f.min) && !(v * u > f.max)) to[k] = v;
    });
  }

  // One route of a stored state, throws where it cannot be used
  async function readRoute(st) {
    function list(l, keys) { return Array.isArray(l) && l.length >= 2 && l.length <= MAX_POINTS && l.every(function(p) { return p && keys.every(function(k) { return isNum(p[k]); }); }); }
    if (!st || !list(st.points, ['x', 'y', 'r']) || !isNum(st.lon) || !isNum(st.lat)) throw new Error('incomplete data');
    var crs = await GEOBIM_PROJ.systemAt(st.lat, st.lon, st.epsg === 28992);
    if (!crs || crs.epsg !== st.epsg) throw new Error('unknown coordinate system');
    var section = EARTH.defaults(), design = Object.assign({}, START_DESIGN), nums = {};
    takeNumbers(section, st.section, ['left', 'right', 'crossfall', 'pavement', 'slopeCut', 'slopeFill', 'ditchWidth', 'ditchDepth', 'topsoil'], { crossfall: 100, topsoil: 100 });
    if (st.section && st.section.crossfallType === 'oneway') section.crossfallType = 'oneway';
    if (st.section && DITCHES.some(function(d) { return d[0] === st.section.ditch; })) section.ditch = st.section.ditch;
    section.parts = (st.section && Array.isArray(st.section.parts) ? st.section.parts : []).filter(function(p) {
      return p && isNum(p.from) && isNum(p.to) && isNum(p.taper);
    }).slice(0, MAX_PARTS).map(function(p) {
      var part = { from: p.from, to: p.to, taper: p.taper, left: section.left, right: section.right, slopeCut: section.slopeCut, slopeFill: section.slopeFill };
      takeNumbers(part, p, ['left', 'right', 'slopeCut', 'slopeFill']);
      return part;
    });
    section.structures = (st.section && Array.isArray(st.section.structures) ? st.section.structures : []).filter(function(b) {
      return b && (b.type === 'bridge' || b.type === 'tunnel') && isNum(b.from) && isNum(b.to);
    }).slice(0, MAX_PARTS).map(function(b) { return { type: b.type, from: b.from, to: b.to }; });
    takeNumbers(design, st.design, Object.keys(START_DESIGN));
    takeNumbers(nums, st, ['maxGrade', 'bulking'], { maxGrade: 100 });
    var graded = st.auto === false && list(st.grade, ['s', 'z', 'h']);
    var trace = st.trace && list(st.trace.points, ['x', 'y']) ? { points: st.trace.points.map(function(p) { return { x: p.x, y: p.y, h: 0 }; }), tolerance: START_TOLERANCE } : null;
    if (trace) takeNumbers(trace, st.trace, ['tolerance']);
    return {
      id: ++seq, trace: trace, areas: readAreas(st.areas), optimize: st.optimize && typeof st.optimize === 'object' ? st.optimize : null, name: String(st.name || 'Route ' + seq).slice(0, 80), crs: crs,
      points: st.points.map(function(p) { return { x: p.x, y: p.y, r: p.r, h: isNum(p.h) ? p.h : 0 }; }), axis: null,
      grade: graded ? st.grade.map(function(g) { return { s: g.s, z: g.z, h: g.h }; }) : [], auto: !graded,
      maxGrade: nums.maxGrade || START_GRADE, profile: null, section: section, bulking: nums.bulking || 1,
      design: design, suggested: null,
      source: st.source === 'active' || SA.heightSources[st.source] ? st.source : 'mapterhorn',
      band: BAND, terrain: null, result: null, error: null, job: null, entities: [], markers: [], show3d: st.show3d !== false
    };
  }

  // Adds one route given as in a stored state, opens it
  async function addStored(st) {
    var run = loads, route = await readRoute(st);
    if (run !== loads) return null;
    RD.routes.push(route);
    openRoute = route.id;
    openTab = 'axis';
    await update(route);
    return route;
  }

  // Replaces all routes. Resolves a list of problems
  async function importState(state) {
    clearAll();
    var run = loads, problems = [], list = state && Array.isArray(state.routes) ? state.routes.slice(0, MAX_ROUTES) : [];
    for (var i = 0; i < list.length; i++) {
      var name = '"' + String(list[i] && list[i].name || i + 1) + '"', route;
      try {
        route = await readRoute(list[i]);
      } catch (e) {
        problems.push('Route ' + name + ' could not be restored: ' + e.message);
        continue;
      }
      if (run !== loads) return [];
      RD.routes.push(route);
      await update(route);
      if (run !== loads) return [];
      if (route.error) problems.push('Route ' + name + ': ' + route.error);
    }
    return problems;
  }

  // ===============================
  // CALCULATION
  // ===============================

  function errorText(e, what) {
    var n = e.index + 1, max = [];
    switch (e.code) {
      case 'radius-too-large':
        if (e.maxFirst !== null) max.push('point ' + n + ' at most ' + num(Math.floor(e.maxFirst * 10) / 10, 1) + ' m');
        if (e.maxSecond !== null) max.push('point ' + (n + 1) + ' at most ' + num(Math.floor(e.maxSecond * 10) / 10, 1) + ' m');
        return what + ' at points ' + n + ' and ' + (n + 1) + ' do not fit: ' + max.join(' or ');
      case 'reversal': return 'The route turns back on itself at point ' + n;
      case 'duplicate-point': return 'Points ' + (n - 1) + ' and ' + n + ' are in the same place';
      case 'station-order': return 'Point ' + n + ': the station must be larger than the one before';
      case 'bad-radius': return 'Point ' + n + ': the radius must be 0 or more';
      case 'bad-point': return 'Point ' + n + ': a value is missing';
      default: return 'At least two points are needed';
    }
  }

  // A route is worked on by one job; a newer change cancels the older one
  function newJob(route) {
    if (route.job) route.job.cancelled = true;
    var job = route.job = { cancelled: false, onProgress: function(f, text) { if (!job.cancelled) status(text); } };
    return job;
  }

  function terrainKey(route) {
    var s = route.section;
    return JSON.stringify([route.points.map(function(p) { return [p.x, p.y, p.r]; }), s.left, s.right, EARTH.ditchWidth(s, 'left'), EARTH.ditchWidth(s, 'right'), s.parts.map(function(p) { return [p.from, p.to, p.taper, p.left, p.right]; }), s.structures.map(function(b) { return [b.from, b.to]; }), route.source, route.band]);
  }

  // Terrain heights at projected coordinates, from the source of the route
  async function heightsAt(route, x, y, job) {
    var lons = new Array(x.length), lats = new Array(x.length);
    for (var i = 0; i < lons.length; i++) {
      var d = route.crs.inverse(x[i], y[i]);
      lons[i] = d[0]; lats[i] = d[1];
    }
    // The surface sources measure the drawn scene: keep our own lines out of it
    var hide = kit.isSampleSourceActive(route.source), res;
    if (hide) ds().show = false;
    try {
      res = await kit.sampleHeights(lons, lats, job, route.name, route.source);
    } finally {
      if (hide) ds().show = true;
    }
    if (job.cancelled) throw new Error('cancelled');
    return res;
  }

  async function sampleTerrain(route, job) {
    var key = terrainKey(route), wide = EARTH.widest(route.section), width = wide.left + wide.right + EARTH.ditchWidth(route.section, 'left') + EARTH.ditchWidth(route.section, 'right') + 2 * route.band, dsq = { ds: 1, dq: 0.5 };
    while (route.axis.length / dsq.ds * width / dsq.dq > MAX_SAMPLES) { dsq.ds *= 2; dsq.dq *= 2; }
    var grid = EARTH.layout(route.axis, route.section, { ds: dsq.ds, dq: dsq.dq, band: route.band });
    var res = await heightsAt(route, grid.x, grid.y, job);
    var T = Float64Array.from(res.heights), filled = EARTH.fillGaps(grid, T);
    route.terrain = { key: key, grid: grid, T: T, filled: filled / T.length, source: res.source, datum: res.datum, pixelM: res.pixelM,
                      credit: res.credit || (route.source === 'mapterhorn' ? 'Terrain (c) Mapterhorn and its sources (https://mapterhorn.com/attribution)' : null) };
  }

  // Keeps the ends of the gradient on the ends of the axis; grade points in
  // between keep their share of the length
  function stretchGrade(route) {
    var g = route.grade, a = g[0].s, len = g[g.length - 1].s - a;
    if (Math.abs(a - route.axis.start) < 1e-6 && Math.abs(len - route.axis.length) < 1e-6) return;
    g.forEach(function(p) { p.s = route.axis.start + (p.s - a) / len * route.axis.length; });
    g[g.length - 1].s = route.axis.end;
  }

  function evaluate(route) {
    var t = route.terrain;
    if (route.auto) {
      var fit = GEO.fitProfile(EARTH.axisTerrain(t.grid, t.T), route.axis.start, route.axis.end, { maxGrade: route.maxGrade });
      if (!fit) throw new Error('No terrain heights along this route — choose another height source');
      route.grade = fit;
    } else {
      stretchGrade(route);
    }
    route.profile = GEO.buildProfile(route.grade);
    if (!route.profile.ok) throw new Error(errorText(route.profile.errors[0], 'The vertical curves'));
    route.result = EARTH.compute(t.grid, route.profile, route.section, t.T, { bulking: route.bulking });
  }

  // Calculates at once with the terrain at hand, for a gradient that is being
  // dragged. False when that is not possible; update() has to follow.
  function preview(route) {
    if (route.job || !route.axis || !route.axis.ok || !route.terrain || route.terrain.key !== terrainKey(route)) return false;
    route.error = null;
    try {
      evaluate(route);
    } catch (e) {
      route.result = null;
      route.error = e.message;
    }
    return true;
  }

  // How far the earthworks reach beyond the edges
  function reach(route) {
    return route.result.slices.reduce(function(m, sl) {
      return Math.max(m, -sl.qLeft - sl.left, sl.qRight - sl.right);
    }, 0);
  }

  async function update(route) {
    var job = newJob(route);
    route.result = null;
    route.error = null;
    try {
      route.axis = GEO.buildAxis(route.points);
      if (!route.axis.ok) throw new Error(errorText(route.axis.errors[0], 'The curves'));
      if (route.axis.length > MAX_LENGTH) throw new Error('The route is longer than ' + MAX_LENGTH / 1000 + ' km');
      drawAxis(route);
      for (var grown = false;;) {
        if (!route.terrain || route.terrain.key !== terrainKey(route)) {
          status('Loading terrain…');
          render();
          await sampleTerrain(route, job);
        }
        evaluate(route);
        var narrow = route.result.warnings.some(function(w) { return w.code === 'band-too-small'; });
        if (narrow && route.band < MAX_BAND) { route.band *= 2; grown = true; continue; }
        // back to a narrow strip (and fine grid) when the slopes allow it, so
        // the result does not depend on what was tried before
        if (grown || route.band <= BAND || reach(route) > route.band / 2 - 1) break;
        route.band /= 2;
      }
      status('');
    } catch (e) {
      if (job.cancelled) return;                     // a newer change is at work
      route.result = null;
      route.error = e.message;
      if (!route.axis.ok) route.profile = null;
      status('');
    }
    if (job.cancelled) return;
    route.job = null;
    drawAxis(route);
    render();
  }

  // ===============================
  // MAP
  // ===============================

  function color(name, fallback) { return kit.cesiumColor(name, fallback); }

  function toCartesian(route, x, y, h) {
    var d = route.crs.inverse(x, y);
    return Cesium.Cartesian3.fromDegrees(d[0], d[1], h || 0);
  }

  // The axis itself; curves in steps of about 2 m
  function axisLine(route) {
    var pts = [];
    route.axis.elements.forEach(function(el) {
      var n = el.type === 'line' ? 1 : Math.max(2, Math.ceil(el.length / 2));
      for (var i = pts.length ? 1 : 0; i <= n; i++) { var p = GEO.elementAt(el, el.length * i / n); pts.push(toCartesian(route, p.x, p.y)); }
    });
    return pts;
  }

  // Line along the route at the offset of each slice
  function sliceLine(route, offset) {
    var all = route.result.slices, step = Math.max(1, Math.round(all.length / 2000));
    return all.filter(function(sl, i) { return i % step === 0 || i === all.length - 1; }).map(function(sl) {
      var q = offset(sl);
      return toCartesian(route, sl.x + q * Math.cos(sl.az), sl.y - q * Math.sin(sl.az));
    });
  }

  function addLine(route, positions, width, material) {
    if (positions.length < 2) return;
    route.entities.push(ds().entities.add({
      polyline: { positions: positions, width: width, material: material, clampToGround: true, classificationType: Cesium.ClassificationType.BOTH }
    }));
  }

  // The axis along a bridge or tunnel { s0, s1 }
  function structureLine(axis, b, to) {
    for (var n = Math.max(1, Math.ceil((b.s1 - b.s0) / 4)), i = 0, pts = []; i <= n; i++) { var p = GEO.pointAt(axis, b.s0 + (b.s1 - b.s0) * i / n); pts.push(to(p.x, p.y)); }
    return pts;
  }

  // Axis, edges, the outer limits of the earthworks, bridges and tunnels
  function drawAxis(route) {
    route.entities.forEach(function(e) { ds().entities.remove(e); });
    route.entities = [];
    route.flat = [];             // edges, hidden where route-terrain.js shows the road
    if (route.axis && route.axis.ok) {
      addLine(route, axisLine(route), 4, color('--brand-teal', '#2ECFB0'));
    } else {
      addLine(route, route.points.map(function(p) { return toCartesian(route, p.x, p.y); }), 2,
              new Cesium.PolylineDashMaterialProperty({ color: color('--error', '#f87171'), dashLength: 12 }));
    }
    if (route.result) {
      var limit = new Cesium.PolylineDashMaterialProperty({ color: color('--sa-contour-major', '#ffd54f'), dashLength: 10 });
      addLine(route, sliceLine(route, function(sl) { return -sl.left; }), 2, Cesium.Color.WHITE);
      addLine(route, sliceLine(route, function(sl) { return sl.right; }), 2, Cesium.Color.WHITE);
      route.flat = route.entities.slice(1, 3);
      addLine(route, sliceLine(route, function(sl) { return sl.qLeft; }), 2, limit);
      addLine(route, sliceLine(route, function(sl) { return sl.qRight; }), 2, limit);
      route.result.structures.forEach(function(b) {
        addLine(route, structureLine(route.axis, b, function(x, y) { return toCartesian(route, x, y); }), 7,
                new Cesium.PolylineOutlineMaterialProperty({ color: Cesium.Color.WHITE, outlineColor: color('--brand-teal', '#2ECFB0'), outlineWidth: 2 }));
      });
    }
    drawMarkers();
    requestRender();
  }

  // Traced points as small dots, only on the open route. They never move, so
  // they are not drawn again while a tangent point is dragged
  function drawTrace(route) {
    var on = route.trace && route.id === openRoute;
    if (on && !route.dots) {
      route.dots = route.trace.points.map(function(p) {
        return ds().entities.add({
          position: toCartesian(route, p.x, p.y),
          point: { pixelSize: 5, color: Cesium.Color.WHITE, outlineColor: Cesium.Color.BLACK, outlineWidth: 1,
                   heightReference: Cesium.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY }
        });
      });
    } else if (!on) dropDots(route);
  }

  function dropDots(route) {
    (route.dots || []).forEach(function(e) { ds().entities.remove(e); });
    route.dots = null;
  }

  // Tangent points, only on the open route
  function drawMarkers() {
    RD.routes.forEach(function(route) {
      drawTrace(route);
      route.markers.forEach(function(e) { ds().entities.remove(e); });
      route.markers = [];
      if (route.id !== openRoute) return;
      if (corners(route.areas) <= MAX_CORNERS) route.areas.forEach(function(rings) {
        rings.forEach(function(ring) {
          route.markers.push(ds().entities.add({ polyline: {
            positions: ring.concat([ring[0]]).map(function(p) { return toCartesian(route, p[0], p[1]); }), width: 2, material: color('--error', '#f87171'),
            clampToGround: true, classificationType: Cesium.ClassificationType.BOTH } }));
        });
      });
      route.points.forEach(function(p, i) {
        route.markers.push(ds().entities.add({
          position: toCartesian(route, p.x, p.y),
          point: { pixelSize: 11, color: color('--brand-teal', '#2ECFB0'), outlineColor: Cesium.Color.WHITE, outlineWidth: 2,
                   heightReference: Cesium.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY },
          label: { text: String(i + 1), font: '600 13px sans-serif', fillColor: Cesium.Color.WHITE, outlineColor: Cesium.Color.BLACK, outlineWidth: 3,
                   style: Cesium.LabelStyle.FILL_AND_OUTLINE, pixelOffset: new Cesium.Cartesian2(0, -18),
                   heightReference: Cesium.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY }
        }));
      });
    });
  }

  // Marks a station on the map, null takes the mark away
  function markStation(route, s) {
    var p = s === null || !route.axis || !route.axis.ok ? null : GEO.pointAt(route.axis, s);
    if (!stationMark) {
      if (!p) return;
      stationMark = ds().entities.add({
        point: { pixelSize: 10, color: Cesium.Color.WHITE, outlineColor: color('--brand-teal', '#2ECFB0'), outlineWidth: 3,
                 heightReference: Cesium.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY }
      });
    }
    stationMark.show = !!p;
    if (p) stationMark.position = toCartesian(route, p.x, p.y);
    requestRender();
  }

  // Line on the map across the earthworks of a cross-section (sectionAt of
  // route-earthworks.js), null takes it away. Lines on the terrain are slow to
  // build, so it follows a moving pointer with a delay.
  function markSection(route, cs) {
    clearTimeout(sectionTimer);
    if (!route) {
      if (sectionMark) { sectionMark.show = false; requestRender(); }
      return;
    }
    sectionTimer = setTimeout(function() {
      var ends = [cs.qLeft, cs.qRight].map(function(q) { return toCartesian(route, cs.x + q * Math.cos(cs.az), cs.y - q * Math.sin(cs.az)); });
      if (!sectionMark) {
        sectionMark = ds().entities.add({
          polyline: { positions: ends, width: 8, clampToGround: true,
                      material: new Cesium.PolylineOutlineMaterialProperty({ color: Cesium.Color.WHITE, outlineColor: Cesium.Color.BLACK, outlineWidth: 2 }) }
        });
      }
      sectionMark.polyline.positions = ends;
      sectionMark.show = true;
      requestRender();
    }, 80);
  }

  function flyTo(route) {
    var sphere = Cesium.BoundingSphere.fromPoints(route.points.map(function(p) { return toCartesian(route, p.x, p.y, p.h); }));
    viewer().camera.flyToBoundingSphere(sphere, { duration: 1.2, offset: new Cesium.HeadingPitchRange(viewer().camera.heading, -Math.PI / 4, Math.max(120, sphere.radius * 2.8)) });
  }

  // ===============================
  // DRAGGING TANGENT POINTS
  // ===============================

  function busyElsewhere() {
    return !!(RD.drawing || SA.drawing || (BimViewer.clipping && BimViewer.clipping.isDrawing) || (BimViewer.measurement && BimViewer.measurement.active) ||
      (window.BimFirstPerson && typeof BimFirstPerson.isActive === 'function' && BimFirstPerson.isActive()));
  }

  // Tangent point under the pointer, by its place on the screen. Height: the
  // globe where it is shown, else the height where the point was set
  function markerAt(route, pos) {
    var scene = viewer().scene, best = -1, dist = isTouch() ? GRAB_PX.touch : GRAB_PX.mouse;
    route.points.forEach(function(p, i) {
      var d = route.crs.inverse(p.x, p.y);
      var h = scene.globe.show ? scene.globe.getHeight(Cesium.Cartographic.fromDegrees(d[0], d[1])) : undefined;
      var w = Cesium.SceneTransforms.worldToWindowCoordinates(scene, toCartesian(route, p.x, p.y, h === undefined ? p.h : h));
      if (!w) return;
      var off = Math.hypot(w.x - pos.x, w.y - pos.y);
      if (off <= dist) { dist = off; best = i; }
    });
    return best;
  }

  function onDown(e) {
    var route = current(), list = byId('rdList');
    if (!route || !list || list.offsetParent === null || busyElsewhere()) return;
    var i = markerAt(route, e.position);
    if (i < 0) return;
    clearTimeout(cameraTimer);
    drag = { route: route, index: i, moved: false };
    viewer().scene.screenSpaceCameraController.enableInputs = false;
  }

  function onMove(e) {
    if (!drag) return;
    var c = kit.pickSurface(e.endPosition);
    if (!c) return;
    if (!drag.moved) {
      // from here on the old result no longer fits
      drag.moved = true;
      if (drag.route.job) { drag.route.job.cancelled = true; drag.route.job = null; }
      drag.route.result = null;
    }
    var p = place(drag.route, c), old = drag.route.points[drag.index];
    drag.route.points[drag.index] = { x: p.x, y: p.y, r: old.r, h: p.h };
    drag.route.axis = GEO.buildAxis(drag.route.points);
    drawAxis(drag.route);
  }

  function onUp() {
    if (!drag) return;
    var d = drag;
    drag = null;
    dragEnd = Date.now();
    // Not at once: Cesium would let the map glide on from the drag (inertia)
    cameraTimer = setTimeout(function() { viewer().scene.screenSpaceCameraController.enableInputs = true; }, 500);
    if (d.moved) { d.route.band = BAND; update(d.route); }
  }

  function place(route, cartesian) {
    var d = kit.cartesianToDeg(cartesian), p = route.crs.forward(d[0], d[1]);
    return { x: p[0], y: p[1], h: Cesium.Cartographic.fromCartesian(cartesian).height };
  }

  // ===============================
  // DRAWING
  // ===============================

  // trace: the points lie on the track instead of being tangent points
  // other: points for another module, { name, hint, least, done(points) }
  function startDraw(trace, other) {
    if (!viewer()) return;
    if (BimViewer.clipping && BimViewer.clipping.isDrawing) { status('Finish or cancel the clipping polygon first', 'error'); return; }
    if (SA.drawing) SA.stopDraw();
    stopDraw();
    status('');
    var d = RD.drawing = { trace: trace === true, other: other || null, points: [], mouse: null, lastRight: 0, markers: [] };
    d.handler = new Cesium.ScreenSpaceEventHandler(viewer().scene.canvas);
    d.preview = ds().entities.add({
      polyline: {
        positions: new Cesium.CallbackProperty(function() {
          var pts = d.points.concat(d.mouse ? [d.mouse] : []);
          return pts.length > 1 ? pts.map(function(p) { return Cesium.Cartesian3.fromDegrees(p[0], p[1]); }) : [];
        }, false),
        clampToGround: true, width: 3, classificationType: Cesium.ClassificationType.BOTH,
        material: new Cesium.PolylineDashMaterialProperty({ color: color('--brand-teal', '#2ECFB0'), dashLength: 12 })
      }
    });
    d.handler.setInputAction(function(e) { addPoint(e.position, true); }, Cesium.ScreenSpaceEventType.RIGHT_CLICK);
    d.handler.setInputAction(function(e) { if (isTouch()) addPoint(e.position, false); }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
    d.handler.setInputAction(function(e) {
      var c = kit.pickSurface(e.endPosition);
      d.mouse = c ? kit.cartesianToDeg(c) : null;
      requestRender();
    }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);
    showDrawBar();
    renderDrawState();
  }

  function addPoint(pos, right) {
    var d = RD.drawing;
    if (!d) return;
    var now = Date.now();
    if (right && now - d.lastRight < DOUBLE_CLICK_MS && d.points.length >= least()) { finishDraw(); return; }
    d.lastRight = right ? now : 0;
    var c = kit.pickSurface(pos);
    if (!c) { status('No surface at this point', 'error'); return; }
    var p = kit.cartesianToDeg(c);
    d.points.push([p[0], p[1], Cesium.Cartographic.fromCartesian(c).height]);
    d.markers.push(ds().entities.add({
      position: Cesium.Cartesian3.fromDegrees(p[0], p[1]),
      point: { pixelSize: 8, color: color('--brand-teal', '#2ECFB0'), outlineColor: Cesium.Color.BLACK, outlineWidth: 1.5,
               heightReference: Cesium.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY }
    }));
    updateDrawBar();
    requestRender();
  }

  function undoPoint() {
    var d = RD.drawing;
    if (!d || !d.points.length) return;
    d.points.pop();
    ds().entities.remove(d.markers.pop());
    updateDrawBar();
    requestRender();
  }

  function stopDraw() {
    var d = RD.drawing;
    if (!d) return;
    d.handler.destroy();
    ds().entities.remove(d.preview);
    d.markers.forEach(function(m) { ds().entities.remove(m); });
    RD.drawing = null;
    if (drawBar) drawBar.classList.remove('visible');
    renderDrawState();
    requestRender();
  }

  function least() { return RD.drawing.other ? RD.drawing.other.least : 2; }

  function finishDraw() {
    var d = RD.drawing;
    if (!d || d.points.length < least()) return;
    var pts = d.points, trace = d.trace;
    stopDraw();
    if (d.other) return d.other.done(pts);
    return addRoute(pts, trace);
  }

  function showDrawBar() {
    if (!drawBar) {
      drawBar = document.createElement('div');
      drawBar.className = 'sa-draw-bar';
      drawBar.setAttribute('role', 'toolbar');
      drawBar.setAttribute('aria-label', 'Route drawing');
      drawBar.innerHTML =
        '<span class="sa-draw-text" id="rdDrawText"></span>' +
        '<button type="button" class="modern-btn modern-btn-small" data-route="draw-undo" title="Remove last point (Backspace)"><i data-lucide="undo-2"></i><span>Undo</span></button>' +
        '<button type="button" class="modern-btn modern-btn-small modern-btn-primary" data-route="draw-finish" title="Finish (Enter)"><i data-lucide="check"></i><span>Finish</span></button>' +
        '<button type="button" class="modern-btn modern-btn-small" data-route="draw-cancel" title="Cancel (Esc)"><i data-lucide="x"></i><span>Cancel</span></button>';
      document.body.appendChild(drawBar);
      if (window.lucide) lucide.createIcons();
    }
    drawBar.classList.add('visible');
    updateDrawBar();
  }

  function updateDrawBar() {
    var n = RD.drawing.points.length, other = RD.drawing.other;
    byId('rdDrawText').textContent = other ? other.name + ' · ' + n + ' point' + (n === 1 ? '' : 's') + ' — ' + other.hint + ', double right-click or Enter finishes' : (RD.drawing.trace ? 'Track · ' : 'Route · ') + n + ' point' + (n === 1 ? '' : 's') +
      (RD.drawing.trace ? ' — right-click or tap along the middle of the track, closer together in curves' : ' — right-click or tap adds points') + ', double right-click or Enter finishes';
    drawBar.querySelector('[data-route="draw-finish"]').disabled = n < least();
  }

  function renderDrawState() {
    [['rdDraw', false], ['rdTrace', true]].forEach(function(t) {
      var b = byId(t[0]), on = !!RD.drawing && !RD.drawing.other && RD.drawing.trace === t[1];
      if (!b) return;
      b.classList.toggle('sa-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  // ===============================
  // PANEL
  // ===============================

  function station(s) { return num(s, 1); }
  function pct(g) { return num(g * 100, 1) + ' %'; }

  function iconBtn(action, index, icon, title, disabled) {
    return '<button type="button" class="modern-icon-btn sa-icon-btn" data-route="' + action + '" data-index="' + index + '" title="' + title + '" aria-label="' + title + '"' +
      (disabled ? ' disabled' : '') + '><i data-lucide="' + icon + '"></i></button>';
  }

  function input(field, value, digits, label, index, step) {
    return '<input type="number" class="modern-input" data-route-input="' + field + '"' + (index === undefined ? '' : ' data-index="' + index + '"') +
      ' value="' + (isFinite(value) ? Number(value.toFixed(digits)) : '') + '" step="' + (step || Math.pow(10, -digits)) + '" aria-label="' + label + '">';
  }

  function field(label, name, value, digits, step, index) {
    return '<label class="rd-field"><span>' + label + '</span>' + input(name, value, digits, label, index, step) + '</label>';
  }

  function select(label, name, value, options) {
    return '<label class="rd-field"><span>' + label + '</span><select class="modern-select" data-route-input="' + name + '">' +
      options.map(function(o) { return '<option value="' + o[0] + '"' + (o[0] === value ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select></label>';
  }

  function warn(text) { return '<div class="sa-warn"><i data-lucide="triangle-alert"></i><span>' + text + '</span></div>'; }

  // Grid length against length on the ground, in the middle of the route
  function gridScale(route) {
    var p = route.points[Math.floor(route.points.length / 2)], a = route.crs.inverse(p.x, p.y), b = route.crs.inverse(p.x + 100, p.y);
    var line = new Cesium.EllipsoidGeodesic(Cesium.Cartographic.fromDegrees(a[0], a[1]), Cesium.Cartographic.fromDegrees(b[0], b[1]));
    return 100 / line.surfaceDistance;
  }

  // Everything a suggestion depends on: its reasons only hold as long as
  // nothing of it changes
  function suggestKey(route) {
    return JSON.stringify([route.points.map(function(p) { return [p.x, p.y, p.r]; }), route.design, route.section.crossfall, route.section.crossfallType]);
  }

  function suggestRadii(route) {
    var before = route.points.map(function(p) { return p.r; }), list;
    try {
      list = GEO.suggestRadii(route.points, Object.assign({ crossfall: route.section.crossfall, crossfallType: route.section.crossfallType }, route.design));
    } catch (e) {
      status(e.message, 'error');
      return;
    }
    list.forEach(function(s, i) { if (s) route.points[i].r = s.r; });
    route.suggested = { list: list, before: before, key: suggestKey(route) };
    changedAxis(route);
  }

  function reasonText(s, design) {
    switch (s.reason) {
      case 'speed': return 'smallest radius for ' + num(design.speed) + ' km/h';
      case 'vehicle': return 'smallest radius for the vehicles';
      case 'deviation': return num(design.deviation, 1) + ' m inside the point';
      case 'max': return 'slight bend, largest radius used';
      case 'leg': return 'limited by the distance to point ' + (s.other + 1);
      case 'tight': return 'too tight: ' + num(s.min) + ' m needed, limited by the distance to point ' + (s.other + 1) + '; up to ' + num(Math.floor(s.speed)) + ' km/h';
      case 'reversal': return 'the route turns back on itself';
      default: return 'no bend';
    }
  }

  // Traced line: how far the axis is from it, also after changes by hand
  function traceBlock(route) {
    if (!route.trace) return '';
    var far = null, vehicle = route.design.vehicle, tight = [];
    if (route.axis && route.axis.ok) {
      route.trace.points.forEach(function(p) { var at = GEO.locate(route.axis, p.x, p.y); if (!far || at.dist > far.dist) far = at; });
      route.axis.points.forEach(function(q, i) { if (Math.abs(q.delta) > 0.02 && route.points[i].r < vehicle) tight.push(i + 1); });
    }
    return '<div class="rd-parts-title">Traced track</div>' +
      '<dl class="sa-stats"><dt>Traced points</dt><dd>' + route.trace.points.length + '</dd>' +
      (far ? '<dt>Farthest from the axis</dt><dd>' + num(far.dist, 2) + ' m <small>at station ' + station(far.s) + '</small></dd>' : '') + '</dl>' +
      (far && far.dist > route.trace.tolerance + 0.005 ? warn('The axis is farther from the track than ' + num(route.trace.tolerance, 1) + ' m') : '') +
      (tight.length ? warn('Radius at point ' + tight.join(', ') + ' is below the ' + num(vehicle, 1) + ' m the vehicles need (see assumptions)') : '') +
      field('Axis within m of the track', 'tolerance', route.trace.tolerance, 1, 0.5) +
      '<div class="rd-suggest"><button type="button" class="modern-btn modern-btn-secondary" data-route="trace-fit" title="New tangent points and radii from the traced points, replaces changes made by hand"><i data-lucide="spline"></i><span>Fit again</span></button>' +
      '<button type="button" class="modern-btn modern-btn-secondary" data-route="trace-drop" title="Keeps the axis and removes the traced points"><i data-lucide="x"></i><span>Forget track</span></button></div>' +
      '<div class="modern-hint">A larger distance gives fewer and longer elements. Only the traced points count, shown as white dots.</div>';
  }

  function axisTab(route) {
    var a = route.axis, last = route.points.length - 1, d = route.design;
    var hints = route.suggested && route.suggested.key === suggestKey(route) ? route.suggested : null;
    var rows = route.points.map(function(p, i) {
      var inner = i > 0 && i < last, q = a && a.points[i];
      return '<tr><td>' + (i + 1) + '</td>' +
        '<td>' + (inner ? input('radius', p.r, 1, 'Radius at point ' + (i + 1) + ' in metres', i, 1) : '–') + '</td>' +
        '<td>' + (inner && q ? num(Math.abs(q.delta) * 180 / Math.PI, 1) + '° ' + (q.delta > 0 ? 'right' : q.delta < 0 ? 'left' : '') : '–') + '</td>' +
        '<td class="rd-actions">' + iconBtn('point-add', i, 'plus', 'Insert a point after point ' + (i + 1), i === last) +
        iconBtn('point-remove', i, 'trash-2', 'Remove point ' + (i + 1), last < 2) + '</td></tr>' +
        (hints && hints.list[i] ? '<tr class="rd-reason' + (hints.list[i].reason === 'tight' || hints.list[i].reason === 'reversal' ? ' rd-bad' : '') + '"><td></td><td colspan="3">' + reasonText(hints.list[i], d) + '</td></tr>' : '');
    }).join('');
    var html = '<table class="rd-table"><thead><tr><th>Point</th><th>Radius m</th><th>Bend</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>';
    if (last > 1) {
      html += '<div class="rd-suggest"><button type="button" class="modern-btn modern-btn-secondary" data-route="suggest" title="Sets the radius of every point from speed, crossfall, vehicles and the room between the points"><i data-lucide="wand-sparkles"></i><span>Suggest radii</span></button>' +
        (hints ? '<button type="button" class="modern-btn modern-btn-secondary" data-route="suggest-undo" title="Back to the radii before the suggestion"><i data-lucide="undo-2"></i><span>Undo</span></button>' : '') + '</div>' +
        '<details class="rd-details"><summary>Assumptions: ' + num(d.speed) + ' km/h, friction ' + num(d.friction, 2) + '</summary>' +
        field('Speed km/h', 'speed', d.speed, 0, 5) + field('Side friction used', 'friction', d.friction, 2, 0.01) +
        field('Vehicles need m', 'vehicle', d.vehicle, 1, 1) + field('Inside the point by up to m', 'deviation', d.deviation, 1, 0.5) +
        '<div class="modern-hint">Smallest radius = v² / (127 · (friction + crossfall towards the centre)). On a crown the outer half falls outwards. Starting values, not a check against a standard.</div></details>';
    }
    if (a && a.ok) {
      var kinks = a.warnings.filter(function(w) { return w.code === 'kink'; }).map(function(w) { return w.index + 1; });
      if (kinks.length) html += warn('No curve at point ' + kinks.join(', ') + ': volumes at the bend are not exact');
      html += '<dl class="sa-stats"><dt>Length</dt><dd>' + num(a.length, 2) + ' m</dd>' +
        '<dt>Coordinates</dt><dd>' + esc(route.crs.name) + ' (EPSG:' + route.crs.epsg + ')</dd>' +
        '<dt>Grid scale</dt><dd>' + num(gridScale(route), 5) + ' <small>lengths are grid lengths</small></dd></dl>' +
        '<details class="rd-details"><summary>Elements (' + a.elements.length + ')</summary><table class="rd-table"><thead><tr><th>Element</th><th>Station</th><th>Length m</th><th>Radius m</th></tr></thead><tbody>' +
        a.elements.map(function(el) {
          return '<tr><td>' + (el.k0 ? 'Curve ' + (el.k0 > 0 ? 'right' : 'left') : 'Straight') + '</td><td>' + station(el.s0) + '</td><td>' + num(el.length, 2) + '</td><td>' +
            (el.k0 ? num(1 / Math.abs(el.k0), 1) : '–') + '</td></tr>';
        }).join('') + '</tbody></table></details>';
    }
    return html + traceBlock(route) + '<div class="modern-hint">Drag the points on the map to move the route.</div>';
  }

  function sourceOptions() {
    return [['mapterhorn', 'Mapterhorn DGM']].concat(Object.keys(SA.heightSources).map(function(k) { return [k, SA.heightSources[k].label]; }), [['active', 'Active terrain']]);
  }

  var VIEW_BUTTON = '<button type="button" class="modern-btn modern-btn-secondary rd-view-open" data-route="view" title="Gradient over the terrain and mass curve, with grade points to drag"><i data-lucide="chart-line"></i><span>Elevation view</span></button>';

  // Table of volumes in steps that give about 20 rows
  function stationTable(route) {
    var raw = route.axis.length / 20, step = [5, 10, 20, 25, 50, 100, 200, 500, 1000].find(function(v) { return v >= raw; }) || 1000;
    return '<details class="rd-details"><summary>Volumes per ' + step + ' m</summary><table class="rd-table"><thead><tr><th>To station</th><th>Cut m³</th><th>Fill m³</th>' + (route.section.topsoil > 0 ? '<th>Topsoil m³</th>' : '') + '<th>Mass curve m³</th></tr></thead><tbody>' +
      EARTH.byStation(route.result, step).map(function(r) {
        return '<tr><td>' + station(r.s1) + '</td><td>' + num(r.cut) + '</td><td>' + num(r.fill) + '</td><td>' + (route.section.topsoil > 0 ? num(r.topsoil) + '</td><td>' : '') + num(r.mass) + '</td></tr>';
      }).join('') + '</tbody></table></details>';
  }

  // Where earth goes along the route. Small moves only count in the total.
  function haulTable(route) {
    var h = EARTH.haul(route.result), small = Math.max(1, h.moved * 0.01);
    var list = h.moves.filter(function(m) { return m.volume >= small; });
    var others = h.moves.reduce(function(sum, m) { return sum + (m.volume < small ? m.volume : 0); }, 0);
    var rest = h.rest ? num(Math.abs(h.end)) + ' m³ ' + (h.end > 0 ? 'left over from' : 'missing at') + ' station ' + station(h.rest.s0) + '–' + station(h.rest.s1) + '. ' : '';
    if (!list.length) return '<div class="modern-hint">No earth to move along the route. ' + rest + '</div>';
    return '<details class="rd-details"><summary>Haulage: ' + num(h.moved) + ' m³ over ' + num(h.haul) + ' m on average</summary>' +
      '<table class="rd-table"><thead><tr><th>Stations</th><th>Volume m³</th><th>Direction</th><th>Haul m</th></tr></thead><tbody>' +
      list.map(function(m) {
        return '<tr><td>' + station(m.s0) + '–' + station(m.s1) + '</td><td>' + num(m.volume) + '</td><td>' + (m.ahead ? 'ahead' : 'back') + '</td><td>' + num(m.haul) + '</td></tr>';
      }).join('') + '</tbody></table><div class="modern-hint">' + rest + (others >= 1 ? num(others) + ' m³ in small moves are not listed. ' : '') +
      'Volumes as fill, along the axis. Cut used as fill at the same station is not contained.</div></details>';
  }

  // The gradient does not meet the terrain at an end, e.g. because the terrain
  // rises more between the ends than the largest grade allows
  function endGaps(route) {
    if (!route.result) return '';
    var line = EARTH.axisTerrain(route.terrain.grid, route.terrain.T), last = route.grade.length - 1;
    var text = [['Start', route.grade[0].z - line[0].z], ['End', route.grade[last].z - line[line.length - 1].z]].filter(function(e) {
      return Math.abs(e[1]) > 0.5;
    }).map(function(e) { return e[0] + ' ' + num(Math.abs(e[1]), 1) + ' m ' + (e[1] > 0 ? 'above' : 'below') + ' the terrain'; });
    return text.length ? warn(text.join(', ')) : '';
  }

  function profileTab(route) {
    var html = select('Height source', 'source', route.source, sourceOptions()) +
      field('Largest grade %', 'maxGrade', route.maxGrade * 100, 1) +
      '<button type="button" class="modern-btn modern-btn-secondary" data-route="fit" title="New gradient along the smoothed terrain, within the largest grade"' + (route.axis && route.axis.ok ? '' : ' disabled') + '>' +
      '<i data-lucide="spline"></i><span>Fit to terrain</span></button>';
    if (!route.grade.length) return html;
    var last = route.grade.length - 1, built = route.profile && route.profile.points.length === route.grade.length ? route.profile.points : [];
    html += '<table class="rd-table"><thead><tr><th>Station</th><th>Height m</th><th>Radius m</th><th>Grade</th><th></th></tr></thead><tbody>' +
      route.grade.map(function(p, i) {
        var inner = i > 0 && i < last, g = built[i] && i < last ? built[i].g2 : NaN;
        return '<tr><td>' + (inner ? input('station', p.s, 1, 'Station of grade point ' + (i + 1), i, 1) : station(p.s)) + '</td>' +
          '<td>' + input('height', p.z, 2, 'Height of grade point ' + (i + 1) + ' in metres', i, 0.1) + '</td>' +
          '<td>' + (inner ? input('curve', p.h || 0, 0, 'Vertical curve radius at grade point ' + (i + 1) + ' in metres', i, 50) : '–') + '</td>' +
          '<td' + (Math.abs(g) > route.maxGrade + 0.0005 ? ' class="rd-bad"' : '') + '>' + (isFinite(g) ? pct(g) : '') + '</td>' +
          '<td class="rd-actions">' + iconBtn('grade-add', i, 'plus', 'Insert a grade point after point ' + (i + 1), i === last) +
          iconBtn('grade-remove', i, 'trash-2', 'Remove grade point ' + (i + 1), !inner) + '</td></tr>';
      }).join('') + '</tbody></table>';
    var steep = built.some(function(p, i) { return i < last && Math.abs(p.g2) > route.maxGrade + 0.0005; });
    html += VIEW_BUTTON;
    if (steep) html += warn('Steeper than ' + num(route.maxGrade * 100, 1) + ' % in places');
    html += endGaps(route);
    return html + '<div class="modern-hint">' + (route.auto ? 'Follows the terrain until you change a value.' : 'Changed by hand: grade points keep their share of the length when the axis changes.') +
      ' The grade is the one after each point.</div>';
  }

  // Parts of the route with their own widths and slopes
  var PASSING = { length: 20, taper: 10, wider: 2.5 };      // m, starting values

  function addPart(route, wider) {
    var a = route.axis, s = route.section, len = Math.min(PASSING.length, a.length * 0.4), taper = Math.min(PASSING.taper, a.length * 0.1), half = len / 2 + taper;
    if (s.parts.length >= MAX_PARTS) return;
    // as near to the middle as there is room
    var mid = (a.start + a.end) / 2, spots = [];
    for (var d = 0; d <= a.length / 2 - half + 1e-6; d += 5) spots.push(mid + d, mid - d);
    var at = spots.find(function(m) {
      return s.parts.every(function(p) { return m + half <= p.from - p.taper || m - half >= p.to + p.taper; });
    });
    if (at === undefined) { status('No room for another section', 'error'); return; }
    function r(v) { return Math.round(v * 10) / 10; }
    s.parts.push({ from: r(at - len / 2), to: r(at + len / 2), taper: r(taper), left: s.left, right: s.right + wider, slopeCut: s.slopeCut, slopeFill: s.slopeFill });
    openDetails['section' + (s.parts.length - 1)] = true;
    update(route);
  }

  function removePart(route, i) {
    route.section.parts.splice(i, 1);
    for (var k = i; k <= route.section.parts.length; k++) openDetails['section' + k] = openDetails['section' + (k + 1)];
    update(route);
  }

  function partsList(route) {
    var a = route.axis, can = a && a.ok;
    return '<div class="rd-parts-title">Sections of their own</div>' + route.section.parts.map(function(p, i) {
      var outside = can && (p.from >= a.end || p.to <= a.start);
      return '<details class="rd-details rd-part"><summary>Station ' + station(p.from) + '–' + station(p.to) + ': ' + num(p.left, 2) + ' / ' + num(p.right, 2) + ' m' + (outside ? ' <span class="rd-bad">not on the route</span>' : '') + '</summary>' +
        field('From station', 'partFrom', p.from, 1, 1, i) + field('To station', 'partTo', p.to, 1, 1, i) + field('Transition m, before and after', 'partTaper', p.taper, 1, 1, i) +
        field('Width left m', 'partLeft', p.left, 2, 0.25, i) + field('Width right m', 'partRight', p.right, 2, 0.25, i) +
        field('Cut slope 1:', 'partCut', p.slopeCut, 2, 0.1, i) + field('Fill slope 1:', 'partFill', p.slopeFill, 2, 0.1, i) +
        '<button type="button" class="modern-btn modern-btn-secondary" data-route="part-remove" data-index="' + i + '"><i data-lucide="trash-2"></i><span>Remove section</span></button></details>';
    }).join('') +
      // the message at the top of the card may be out of sight here
      (route.error && route.section.parts.length ? warn(esc(route.error)) : '') +
      '<div class="rd-suggest"><button type="button" class="modern-btn modern-btn-secondary" data-route="part-passing" title="Wider on the right by ' + num(PASSING.wider, 1) + ' m over ' + PASSING.length + ' m"' + (can ? '' : ' disabled') + '><i data-lucide="plus"></i><span>Passing place</span></button>' +
      '<button type="button" class="modern-btn modern-btn-secondary" data-route="part-add" title="Stretch with its own widths and slopes"' + (can ? '' : ' disabled') + '><i data-lucide="plus"></i><span>Section</span></button></div>';
  }

  // A stretch around the highest fill or the deepest cut, as far as at least
  // half of that height
  function addStructure(route, type) {
    var sl = route.result && route.result.slices, sign = type === 'bridge' ? -1 : 1, best = -1, list = route.section.structures;
    if (!sl || list.length >= MAX_PARTS) return;
    sl.forEach(function(x, i) { if (!x.structure && x.depth * sign > 0.5 && (best < 0 || x.depth * sign > sl[best].depth * sign)) best = i; });
    if (best < 0) { status(type === 'bridge' ? 'The route is nowhere on fill, so there is no place for a bridge' : 'The route is nowhere in cut, so there is no place for a tunnel', 'error'); return; }
    function on(i) { return i >= 0 && i < sl.length && !sl[i].structure && sl[i].depth * sign >= sl[best].depth * sign / 2; }
    for (var a = best, b = best; on(a - 1);) a--;
    while (on(b + 1)) b++;
    list.push({ type: type, from: Math.ceil(sl[a].s0 * 10 - 1e-6) / 10, to: Math.floor(sl[b].s1 * 10 + 1e-6) / 10 });
    openDetails['structure' + (list.length - 1)] = true;
    update(route);
  }

  function structureList(route) {
    var can = !!route.result, a = route.axis;
    return '<div class="rd-parts-title">Bridges and tunnels</div>' + route.section.structures.map(function(b, i) {
      var outside = a && a.ok && (b.from >= a.end || b.to <= a.start), name = b.type === 'bridge' ? 'Bridge' : 'Tunnel';
      return '<details class="rd-details rd-part"><summary>' + name + ' ' + station(b.from) + '–' + station(b.to) + ': ' + num(b.to - b.from, 1) + ' m' + (outside ? ' <span class="rd-bad">not on the route</span>' : '') + '</summary>' +
        field('From station', 'structureFrom', b.from, 1, 1, i) + field('To station', 'structureTo', b.to, 1, 1, i) +
        '<button type="button" class="modern-btn modern-btn-secondary" data-route="structure-remove" data-index="' + i + '"><i data-lucide="trash-2"></i><span>Remove ' + name.toLowerCase() + '</span></button></details>';
    }).join('') + (route.error && route.section.structures.length ? warn(esc(route.error)) : '') +
      '<div class="rd-suggest"><button type="button" class="modern-btn modern-btn-secondary" data-route="structure-bridge" title="Adds a bridge at the highest fill"' + (can ? '' : ' disabled') + '><i data-lucide="plus"></i><span>Bridge</span></button>' +
      '<button type="button" class="modern-btn modern-btn-secondary" data-route="structure-tunnel" title="Adds a tunnel at the deepest cut"' + (can ? '' : ' disabled') + '><i data-lucide="plus"></i><span>Tunnel</span></button></div>' +
      '<div class="modern-hint">No earthworks between these stations. Only lengths are counted: abutments, piers and portals are not designed.</div>';
  }

  function sectionTab(route) {
    var s = route.section;
    return field('Width left m', 'left', s.left, 2, 0.25) + field('Width right m', 'right', s.right, 2, 0.25) +
      select('Crossfall', 'crossfallType', s.crossfallType, [['crown', 'Crown (both sides)'], ['oneway', 'One way']]) +
      field('Crossfall %', 'crossfall', s.crossfall * 100, 1, 0.5) +
      field('Pavement m', 'pavement', s.pavement, 2, 0.05) +
      field('Cut slope 1:', 'slopeCut', s.slopeCut, 2, 0.1) + field('Fill slope 1:', 'slopeFill', s.slopeFill, 2, 0.1) +
      select('Ditch in cut', 'ditch', s.ditch, DITCHES) +
      (s.ditch === 'none' ? '' : field('Ditch width m', 'ditchWidth', s.ditchWidth, 2, 0.1) + field('Ditch depth m', 'ditchDepth', s.ditchDepth, 2, 0.05)) +
      field('Strip topsoil cm', 'topsoil', s.topsoil * 100, 0, 5) +
      partsList(route) + structureList(route) +
      '<div class="modern-hint">Sections of their own replace widths and slopes between two stations. Their stations stay when the axis changes. One way: positive falls to the right. The pavement is the depth from the road surface to the formation level. The ditch is V-shaped, its depth counts from the edge of the formation; it is only built on a side in cut. Cut and fill count from the terrain without the topsoil. Starting values, not taken from a standard.</div>';
  }

  var WARN_TEXT = {
    'curve-clipped': 'Tight curve: earthworks beyond its centre are left out',
    'overlap': 'Earthworks overlap and count twice',
    'band-too-small': 'Slopes do not reach the terrain within ' + MAX_BAND + ' m, volumes are too small',
    'structure-height': 'Bridge not above or tunnel not below the terrain',
    'no-terrain': 'No terrain heights, volumes are too small'
  };

  function earthworksTab(route) {
    var r = route.result, t = route.terrain;
    if (!r) return '<div class="sa-empty">' + (route.job ? 'Calculating…' : 'No result') + '</div>';
    var net = r.cut * r.bulking - r.fill;
    var html = '<div class="sa-cf-sum"><span class="sa-cf-cut"><span class="sa-sw sa-sw-cut"></span>Cut <b>' + num(r.cut) + ' m³</b></span>' +
      '<span class="sa-cf-fill"><span class="sa-sw sa-sw-fill"></span>Fill <b>' + num(r.fill) + ' m³</b></span></div>' +
      '<dl class="sa-stats"><dt>' + (net >= 0 ? 'Surplus' : 'Missing') + '</dt><dd>' + num(Math.abs(net)) + ' m³' + (r.bulking !== 1 ? ' <small>as compacted fill</small>' : '') + '</dd>' +
      (r.topsoil > 0 ? '<dt>Topsoil</dt><dd>' + num(r.topsoil) + ' m³ <small>' + num(route.section.topsoil * 100) + ' cm, not in the volumes above</small></dd>' : '') +
      ['bridge', 'tunnel'].map(function(type) {
        var list = r.structures.filter(function(b) { return b.type === type; }), sum = list.reduce(function(m, b) { return m + b.s1 - b.s0; }, 0);
        return list.length ? '<dt>' + (type === 'bridge' ? 'Bridges' : 'Tunnels') + '</dt><dd>' + num(sum, 1) + ' m <small>' + (list.length > 1 ? list.length + ' in total, ' : '') + 'no earthworks there</small></dd>' : '';
      }).join('') +
      '<dt>On the axis</dt><dd>cut up to ' + num(r.maxCut, 2) + ' m, fill up to ' + num(r.maxFill, 2) + ' m</dd>' +
      '<dt>Heights</dt><dd>' + esc(t.source) + (t.pixelM ? ', ' + num(t.pixelM, t.pixelM < 10 ? 1 : 0) + ' m per pixel' : '') + '</dd>' +
      '<dt>Datum</dt><dd>' + esc(t.datum) + '</dd>' +
      '<dt>Grid</dt><dd>' + num(t.grid.ds, 1) + ' × ' + num(t.grid.dq, 1) + ' m</dd></dl>';
    html += r.warnings.map(function(w) {
      var list = w.ranges.slice(0, 4).map(function(x) { return station(x.s0) + '–' + station(x.s1); }).join(', ');
      return warn(WARN_TEXT[w.code] + ' (station ' + list + (w.ranges.length > 4 ? ' and ' + (w.ranges.length - 4) + ' more' : '') + ')');
    }).join('');
    if (t.filled > 0.001) html += warn(num(t.filled * 100, 1) + ' % of the terrain points had no height and were interpolated');
    if (t.pixelM > 5) html += warn('Coarse terrain data: volumes are only a rough guide');
    return html + field('Fill from 1 m³ of cut', 'bulking', r.bulking, 2, 0.05) + VIEW_BUTTON + haulTable(route) + stationTable(route) + (RD.earthworksExtra ? RD.earthworksExtra(route) : '') +
      '<div class="modern-hint">In-place volumes down to the formation level. ' + (r.topsoil > 0 ? 'Cut and fill count from the terrain without the topsoil. The pavement is' : 'Topsoil and pavement are') + ' not listed separately. Concept study, not for construction.</div>';
  }

  var TABS = [['axis', 'Axis', axisTab], ['profile', 'Profile', profileTab], ['section', 'Section', sectionTab], ['earthworks', 'Earthworks', earthworksTab]];

  function card(route) {
    var open = route.id === openRoute, r = route.result;
    var meta = route.axis && route.axis.ok ? num(route.axis.length) + ' m' + (r ? ' · cut ' + num(r.cut) + ' · fill ' + num(r.fill) + ' m³' : route.job ? ' · calculating…' : '') : 'not valid';
    var html = '<div class="sa-site' + (open ? ' sa-open' : '') + '"><div class="sa-site-head">' +
      '<button type="button" class="sa-site-toggle" data-route="open" data-id="' + route.id + '" aria-expanded="' + open + '"><i data-lucide="chevron-' + (open ? 'down' : 'right') + '"></i>' +
      '<span class="sa-site-title"><span class="sa-site-name">' + esc(route.name) + '</span><span class="sa-site-meta">' + meta + '</span></span></button>' +
      '<span class="sa-site-actions"><button type="button" class="modern-icon-btn sa-icon-btn rd-show3d' + (route.show3d ? ' rd-on' : '') + '" data-route="show3d" data-id="' + route.id + '" aria-pressed="' + route.show3d + '" title="Show ' + esc(route.name) + ' in the terrain" aria-label="Show ' + esc(route.name) + ' in the terrain"><i data-lucide="mountain"></i></button>' +
      '<button type="button" class="modern-icon-btn sa-icon-btn" data-route="zoom" data-id="' + route.id + '" title="Zoom to ' + esc(route.name) + '" aria-label="Zoom to ' + esc(route.name) + '"><i data-lucide="locate-fixed"></i></button>' +
      '<button type="button" class="modern-icon-btn sa-icon-btn" data-route="remove" data-id="' + route.id + '" title="Remove ' + esc(route.name) + '" aria-label="Remove ' + esc(route.name) + '"><i data-lucide="trash-2"></i></button></span></div>';
    if (open) {
      html += '<div class="sa-site-body">' + (RD.terrainNote && !route.error ? RD.terrainNote(route).map(warn).join('') : '') + (route.error ? '<div class="sa-warn rd-error" role="alert"><i data-lucide="circle-alert"></i><span>' + esc(route.error) + '</span></div>' : '') +
        '<div class="sa-tabs" role="tablist">' + TABS.map(function(t) {
          return '<button type="button" class="sa-tab' + (t[0] === openTab ? ' sa-on' : '') + '" role="tab" aria-selected="' + (t[0] === openTab) + '" data-route="tab" data-tab="' + t[0] + '">' + t[1] + '</button>';
        }).join('') + '</div>' + TABS.find(function(t) { return t[0] === openTab; })[2](route) + '</div>';
    }
    return html + '</div>';
  }

  // Selector of the focused control, to focus it again after rendering
  function focusKey(list) {
    var a = document.activeElement;
    if (!a || !list.contains(a)) return null;
    var keys = Array.from(a.attributes).filter(function(t) { return t.name.indexOf('data-') === 0; });
    return keys.length ? a.tagName + keys.map(function(t) { return '[' + t.name + '="' + CSS.escape(t.value) + '"]'; }).join('') : null;
  }

  // Replaces the list. Not while one of its buttons is pressed: the click
  // would be lost
  function render() {
    if (held) { renderLater = true; return; }
    renderLater = false;
    var list = byId('rdList');
    if (!list) return;
    var key = focusKey(list), open = openDetails;
    list.innerHTML = RD.routes.length ? RD.routes.map(card).join('') : '<div class="sa-empty">No route yet — draw one on the map.</div>';
    // opened blocks stay open, per tab
    list.querySelectorAll('.rd-details').forEach(function(d, i) {
      var id = openTab + i;
      if (open[id]) d.open = true;
      d.addEventListener('toggle', function() { open[id] = d.open; });
    });
    var again = key && list.querySelector(key);
    if (again) again.focus({ preventScroll: true });
    if (window.lucide) lucide.createIcons();
    RD.afterRender.forEach(function(fn) { fn(); });
  }

  // ===============================
  // EVENTS
  // ===============================

  function between(a, b) { return (a + b) / 2; }

  function onClick(e) {
    if (e.target.closest('[data-sa^="draw-"][data-mode]')) stopDraw();     // one drawing tool at a time
    var b = e.target.closest('[data-route]');
    if (!b || b.disabled) return;
    var route = b.dataset.id ? RD.routes.find(function(r) { return r.id === Number(b.dataset.id); }) : current();
    var i = Number(b.dataset.index), a, c;
    switch (b.dataset.route) {
      case 'draw':
      case 'trace':
        a = b.dataset.route === 'trace';
        if (RD.drawing && !RD.drawing.other && RD.drawing.trace === a) stopDraw(); else startDraw(a);
        b.blur();                                  // Enter and Esc belong to the drawing
        return;
      case 'draw-undo': undoPoint(); return;
      case 'draw-finish': finishDraw(); return;
      case 'draw-cancel': stopDraw(); return;
    }
    if (!route) return;
    switch (b.dataset.route) {
      case 'open': openRoute = openRoute === route.id ? null : route.id; render(); drawMarkers(); requestRender(); break;
      case 'tab': openTab = b.dataset.tab; render(); break;
      case 'zoom': flyTo(route); break;
      case 'remove': removeRoute(route); break;
      case 'show3d': route.show3d = !route.show3d; render(); break;
      case 'suggest': suggestRadii(route); break;
      case 'suggest-undo':
        if (route.suggested) route.points.forEach(function(p, k) { p.r = route.suggested.before[k]; });
        route.suggested = null;
        changedAxis(route);
        break;
      case 'trace-fit': traceAgain(route); break;
      case 'trace-drop': route.trace = null; dropDots(route); render(); requestRender(); break;
      case 'part-passing': addPart(route, PASSING.wider); break;
      case 'part-add': addPart(route, 0); break;
      case 'part-remove': removePart(route, i); break;
      case 'structure-bridge': addStructure(route, 'bridge'); break;
      case 'structure-tunnel': addStructure(route, 'tunnel'); break;
      case 'structure-remove': route.section.structures.splice(i, 1); update(route); break;
      case 'fit': route.auto = true; route.band = BAND; update(route); break;
      case 'point-add':
        a = route.points[i]; c = route.points[i + 1];
        route.points.splice(i + 1, 0, { x: between(a.x, c.x), y: between(a.y, c.y), r: START_RADIUS, h: between(a.h, c.h) });
        changedAxis(route);
        break;
      case 'point-remove':
        route.points.splice(i, 1);
        changedAxis(route);
        break;
      case 'grade-add':
        a = route.grade[i]; c = route.grade[i + 1];
        route.grade.splice(i + 1, 0, { s: between(a.s, c.s), z: between(a.z, c.z), h: 0 });
        route.auto = false;
        update(route);
        break;
      case 'grade-remove':
        route.grade.splice(i, 1);
        route.auto = false;
        update(route);
        break;
    }
  }

  function changedAxis(route) { route.band = BAND; return update(route); }

  // Fields of the open route: how a value is stored and what is allowed.
  // Anything else puts the old value back.
  var FIELDS = {
    radius: { min: 0, set: function(r, v, i) { r.points[i].r = v; } },
    speed: { min: 5, max: 130, design: true, set: function(r, v) { r.design.speed = v; } },
    friction: { min: 0.02, max: 0.6, design: true, set: function(r, v) { r.design.friction = v; } },
    vehicle: { min: 0, max: 200, design: true, set: function(r, v) { r.design.vehicle = v; } },
    deviation: { min: 0.1, max: 100, design: true, set: function(r, v) { r.design.deviation = v; } },
    tolerance: { min: 0.1, max: 50, design: true, set: function(r, v) { r.trace.tolerance = v; } },
    station: { min: 0, set: function(r, v, i) { r.grade[i].s = v; r.auto = false; } },
    height: { set: function(r, v, i) { r.grade[i].z = v; r.auto = false; } },
    curve: { min: 0, set: function(r, v, i) { r.grade[i].h = v; r.auto = false; } },
    maxGrade: { min: 0.1, max: 50, set: function(r, v) { r.maxGrade = v / 100; } },
    left: { min: 0, max: 50, set: function(r, v) { if (v + r.section.right > 0) r.section.left = v; } },
    right: { min: 0, max: 50, set: function(r, v) { if (v + r.section.left > 0) r.section.right = v; } },
    crossfall: { min: -20, max: 20, set: function(r, v) { r.section.crossfall = v / 100; } },
    pavement: { min: 0, max: 5, set: function(r, v) { r.section.pavement = v; } },
    slopeCut: { min: 0.05, max: 20, set: function(r, v) { r.section.slopeCut = v; } },
    slopeFill: { min: 0.05, max: 20, set: function(r, v) { r.section.slopeFill = v; } },
    ditchWidth: { min: 0.2, max: 10, set: function(r, v) { r.section.ditchWidth = v; } },
    ditchDepth: { min: 0.05, max: 3, set: function(r, v) { r.section.ditchDepth = v; } },
    topsoil: { min: 0, max: 100, set: function(r, v) { r.section.topsoil = v / 100; } },
    partFrom: { min: 0, set: function(r, v, i) { r.section.parts[i].from = v; } },
    partTo: { min: 0, set: function(r, v, i) { r.section.parts[i].to = v; } },
    partTaper: { min: 0, max: 500, set: function(r, v, i) { r.section.parts[i].taper = v; } },
    partLeft: { min: 0, max: 50, set: function(r, v, i) { var p = r.section.parts[i]; if (v + p.right > 0) p.left = v; } },
    partRight: { min: 0, max: 50, set: function(r, v, i) { var p = r.section.parts[i]; if (v + p.left > 0) p.right = v; } },
    partCut: { min: 0.05, max: 20, set: function(r, v, i) { r.section.parts[i].slopeCut = v; } },
    partFill: { min: 0.05, max: 20, set: function(r, v, i) { r.section.parts[i].slopeFill = v; } },
    structureFrom: { min: 0, set: function(r, v, i) { r.section.structures[i].from = v; } },
    structureTo: { min: 0, set: function(r, v, i) { r.section.structures[i].to = v; } },
    bulking: { min: 0.1, max: 3, set: function(r, v) { r.bulking = v; } }
  };

  function onChange(e) {
    var el = e.target, name = el.dataset && el.dataset.routeInput, route = current();
    if (!name || !route) return;
    if (name === 'source') route.source = el.value;
    else if (name === 'crossfallType') route.section.crossfallType = el.value;
    else if (name === 'ditch') route.section.ditch = el.value;
    else {
      var f = FIELDS[name], v = parseFloat(el.value);
      if (!isFinite(v) || v < f.min || v > f.max) {
        status('Allowed: ' + (f.min === undefined ? 'a number' : f.max === undefined ? f.min + ' or more' : f.min + ' to ' + f.max), 'error');
        setTimeout(render, 0);
        return;
      }
      f.set(route, v, Number(el.dataset.index));
      // assumptions only count for the next suggestion
      if (f.design) { setTimeout(render, 0); return; }
    }
    // after the focus has moved on, so rendering can keep it
    setTimeout(function() { update(route); }, 0);
  }

  function onKey(e) {
    var tag = e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON' || e.target.isContentEditable) return;
    if (!RD.drawing) return;
    if (window.BimFirstPerson && typeof BimFirstPerson.isActive === 'function' && BimFirstPerson.isActive()) return;
    if (e.key === 'Enter') { e.preventDefault(); finishDraw(); }
    else if (e.key === 'Escape') { e.preventDefault(); stopDraw(); }
    else if (e.key === 'Backspace') { e.preventDefault(); undoPoint(); }
  }

  function init() {
    document.addEventListener('click', onClick);
    document.addEventListener('change', onChange);
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', function(e) {
      lastPointer = e.pointerType || 'mouse';
      held = !!(e.target.closest && e.target.closest('#rdList button'));
    }, true);
    ['pointerup', 'pointercancel', 'blur'].forEach(function(type) {
      window.addEventListener(type, function(e) {
        if (!held || (type === 'blur' && e.target !== window)) return;
        held = false;
        if (renderLater) setTimeout(render, 0);
      }, true);
    });

    // A click that places or drags a point is not an element pick
    var origSelect = BimViewer.handleIFCSelection;
    if (typeof origSelect === 'function') {
      BimViewer.handleIFCSelection = function() {
        if ((RD.drawing && isTouch()) || drag || Date.now() - dragEnd < 300) return;
        return origSelect.apply(this, arguments);
      };
    }
    ['startClippingDraw', 'startClippingRectDraw'].forEach(function(name) {
      var orig = BimViewer[name];
      if (typeof orig === 'function') BimViewer[name] = function() { stopDraw(); return orig.apply(this, arguments); };
    });

    // The section is built by ui.js, the viewer by core.js
    var tries = 0;
    (function wait() {
      if (!byId('rdList') || !viewer()) { if (++tries < 300) setTimeout(wait, 200); return; }
      render();
      var h = new Cesium.ScreenSpaceEventHandler(viewer().scene.canvas), T = Cesium.ScreenSpaceEventType;
      h.setInputAction(onDown, T.LEFT_DOWN);
      h.setInputAction(onMove, T.MOUSE_MOVE);
      h.setInputAction(onUp, T.LEFT_UP);
      window.addEventListener('pointerup', onUp);   // released outside the map
    })();
  }

  // For route-optimize-ui.js
  RD.fields = FIELDS;
  RD.field = field;
  RD.newJob = newJob;
  RD.heightsAt = heightsAt;
  RD.changedAxis = changedAxis;
  // For route-search-ui.js
  RD.systemFor = systemFor;
  RD.addStored = addStored;
  RD.dataSource = ds;
  RD.structureLine = structureLine;
  RD.drawMarkers = drawMarkers;
  RD.busyElsewhere = busyElsewhere;
  // For route-export.js
  RD.tabs = TABS;
  RD.status = status;
  // For route-scenes.js and route-terrain.js
  RD.exportState = exportState;
  RD.importState = importState;
  RD.clearAll = clearAll;
  RD.render = render;
  RD.toCartesian = toCartesian;
  // For route-profile.js
  RD.current = current;
  RD.preview = preview;
  RD.markStation = markStation;
  RD.markSection = markSection;
  // Console and tests
  RD.addRoute = addRoute;
  RD.removeRoute = removeRoute;
  RD.update = update;
  RD.startDraw = startDraw;
  RD.stopDraw = stopDraw;

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

})();
