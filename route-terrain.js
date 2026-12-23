/**
 * geoBIM.app
 * © 2026 Christof Lorenz
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// ===============================
// ROUTE IN THE TERRAIN
// Shows routes (route-design.js) in 3D: the earthworks change the terrain of
// the map down to the formation level, the road lies on it as a surface.
//
// Terrain: every shown route is an item of SA.terrainItems (site-analysis.js,
// GRADING), applied after the gradings of the site analysis, so a route wins
// over a planum. The volumes are always calculated against the unchanged
// terrain. Terrain that cannot be changed (Cesium World Terrain) and Google 3D
// Tiles get a note in the panel; the road is not shown with Google 3D Tiles.
//
// Bridges and tunnels leave the terrain as it is: a bridge is drawn as a slab
// without piers, a tunnel lies unseen below the terrain.
//
// New terrain is only set once a route is calculated, not while it is dragged.
// ===============================
'use strict';

(function() {

  var RD = window.BimViewer && BimViewer.routeDesign, SA = window.BimViewer && BimViewer.siteAnalysis;
  if (!RD || !RD.afterRender || !SA || !SA.terrainItems || !window.ROUTE_EARTHWORKS) {
    console.warn('route-terrain.js: route-design.js or site-analysis.js missing — no routes in the terrain');
    return;
  }
  var GEO = window.ROUTE_GEOMETRY, EARTH = window.ROUTE_EARTHWORKS, kit = SA.exportKit;

  var CELL = 20;                 // m, cells that tell quickly where a route is
  var MAX_STEPS = 4000;          // sections of the road surface
  var DECK = 1;                  // m, depth of a bridge as it is drawn
  var LINE_UP = 0.08;            // m, lines above the road
  var ROAD = [0.56, 0.56, 0.55];

  var shown = new Map();         // route id → { route, key, item, road, lines }
  var lines = null, support = null, notes = '', started = false;

  function viewer() { return BimViewer.viewer; }

  // Everything the shape depends on
  function shapeKey(r) {
    return JSON.stringify([r.points.map(function(p) { return [p.x, p.y, p.r]; }), r.grade.map(function(g) { return [g.s, g.z, g.h]; }), r.section, r.terrain.key]);
  }

  // Geoid undulation (lon, lat) → m. Heights of the active terrain were turned
  // into heights above the geoid with one value for the whole route
  async function geoid(route) {
    var g = route.terrain.grid, i = Math.floor(g.x.length / 2), mid = route.crs.inverse(g.x[i], g.y[i]);
    var n = (await SA.undulation(mid[0], mid[1])).n, M = window.GEOBIM_MAPTERHORN;
    if (route.source === 'active' || !M || !M.geoidHeight) return function() { return n; };
    return function(lon, lat) { var v = M.geoidHeight(lat, lon); return v === null || !isFinite(v) ? n : v; };
  }

  // ===============================
  // TERRAIN
  // ===============================

  function terrainItem(route, N) {
    var design = EARTH.designAt(route.axis, route.profile, route.section, route.result), crs = route.crs;
    var at = route.points[0], deg = crs.inverse(at.x, at.y);
    var dLat = CELL / 111000, dLon = dLat / Math.max(0.05, Math.cos(deg[1] * Math.PI / 180));
    var cells = new Set(), box = [Infinity, Infinity, -Infinity, -Infinity];
    function key(i, j) { return i * 1e8 + j; }
    route.result.slices.forEach(function(sl, n) {
      if (n % 5 && n !== route.result.slices.length - 1) return;
      var a = sl.qLeft - 3, b = sl.qRight + 3, steps = Math.ceil((b - a) / (CELL / 2));
      for (var k = 0; k <= steps; k++) {
        var q = a + (b - a) * k / steps, d = crs.inverse(sl.x + q * Math.cos(sl.az), sl.y - q * Math.sin(sl.az));
        var i = Math.floor((d[0] + 180) / dLon), j = Math.floor((d[1] + 90) / dLat);
        for (var di = -1; di <= 1; di++) for (var dj = -1; dj <= 1; dj++) cells.add(key(i + di, j + dj));
        box = [Math.min(box[0], d[0]), Math.min(box[1], d[1]), Math.max(box[2], d[0]), Math.max(box[3], d[1])];
      }
    });
    return {
      N: 0,       // ellipsoidal heights in and out, the undulation follows the route
      rect: Cesium.Rectangle.fromDegrees(box[0] - dLon, box[1] - dLat, box[2] + dLon, box[3] + dLat),
      heightAt: function(lon, lat, T) {
        if (!cells.has(key(Math.floor((lon + 180) / dLon), Math.floor((lat + 90) / dLat)))) return T;
        var p = crs.forward(lon, lat), n = N(lon, lat), t = T - n, r = design(p[0], p[1], t);
        return r === t || !isFinite(r) ? T : r + n;
      }
    };
  }

  // Does the route run through an applied planum of the site analysis?
  function meetsPlanum(route) {
    var items = kit.gradingItems(), t = route.terrain, mid = t.grid.mid;
    return !!items.length && route.result.slices.some(function(sl, i) {
      var T = t.T[i * t.grid.nq + mid], d = route.crs.inverse(sl.x, sl.y);
      return isFinite(T) && items.some(function(it) { return Math.abs(it.heightAt(d[0], d[1], T) - T) > 0.01; });
    });
  }

  // ===============================
  // ROAD
  // ===============================

  function roadSections(route, N) {
    var all = route.result.slices, step = Math.ceil(all.length / MAX_STEPS), s = [];
    all.forEach(function(sl, i) { if (i % step === 0 || sl.left !== all[i - 1].left || sl.right !== all[i - 1].right || sl.structure !== all[i - 1].structure) s.push(sl.s0); });
    s.push(all[all.length - 1].s1);
    return s.map(function(v) {
      var sec = EARTH.sectionFor(route.section, v), p = GEO.pointAt(route.axis, v), z = GEO.gradientAt(route.profile, v).z, d = route.crs.inverse(p.x, p.y), n = N(d[0], d[1]);
      function at(q, down) {
        return RD.toCartesian(route, p.x + q * Math.cos(p.az), p.y - q * Math.sin(p.az), z + n + sec.pavement + EARTH.formationOffset(sec, q) - down);
      }
      var deep = EARTH.structureAt(route.section, v) === 'bridge' ? Math.max(DECK, sec.pavement + 0.3) : sec.pavement + 0.3;
      return { left: at(-sec.left, 0), mid: at(0, 0), right: at(sec.right, 0),
               line: [at(-sec.left, -LINE_UP), at(0, -LINE_UP), at(sec.right, -LINE_UP)],
               // down to below the formation level
               skirtLeft: at(-sec.left, deep), skirtRight: at(sec.right, deep) };
    });
  }

  function road(list) {
    var n = list.length, pos = new Float64Array(n * 15), nor = new Float32Array(n * 15), index = [];
    list.forEach(function(p, i) {
      var up = Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(p.mid);
      [p.skirtLeft, p.left, p.mid, p.right, p.skirtRight].forEach(function(c, k) {
        Cesium.Cartesian3.pack(c, pos, (i * 5 + k) * 3);
        Cesium.Cartesian3.pack(up, nor, (i * 5 + k) * 3);
        if (!i || !k) return;
        var a = (i - 1) * 5 + k - 1, b = i * 5 + k - 1;
        index.push(a, a + 1, b, b, a + 1, b + 1);
      });
      // underside, seen below a bridge
      if (i) index.push(i * 5 - 1, i * 5 - 5, i * 5 + 4, i * 5 + 4, i * 5 - 5, i * 5);
    });
    var geometry = new Cesium.Geometry({
      attributes: {
        position: new Cesium.GeometryAttribute({ componentDatatype: Cesium.ComponentDatatype.DOUBLE, componentsPerAttribute: 3, values: pos }),
        normal: new Cesium.GeometryAttribute({ componentDatatype: Cesium.ComponentDatatype.FLOAT, componentsPerAttribute: 3, values: nor })
      },
      indices: new Uint32Array(index),
      primitiveType: Cesium.PrimitiveType.TRIANGLES,
      boundingSphere: Cesium.BoundingSphere.fromVertices(pos)
    });
    return new Cesium.Primitive({
      geometryInstances: new Cesium.GeometryInstance({
        geometry: geometry,
        attributes: { color: Cesium.ColorGeometryInstanceAttribute.fromColor(new Cesium.Color(ROAD[0], ROAD[1], ROAD[2], 1)) }
      }),
      appearance: new Cesium.PerInstanceColorAppearance({ translucent: false, closed: false }),
      asynchronous: false
    });
  }

  function roadLines(list) {
    return [['--text-primary', '#ffffff', 2], ['--brand-teal', '#2ECFB0', 3], ['--text-primary', '#ffffff', 2]].map(function(l, k) {
      return lines.entities.add({ polyline: {
        positions: list.map(function(p) { return p.line[k]; }), width: l[2], arcType: Cesium.ArcType.NONE,
        material: k === 1 ? kit.cesiumColor(l[0], l[1]) : Cesium.Color.WHITE
      } });
    });
  }

  // ===============================
  // KEEPING UP WITH THE ROUTES
  // ===============================

  // Edges drawn on the terrain. The axis there stays: seen from far away, the
  // coarser terrain can cover the road in a cutting
  function flat(route, on) {
    (route.flat || []).forEach(function(e) { if (e.show !== on) e.show = on; });
  }

  function drop(id) {
    var v = shown.get(id);
    shown.delete(id);
    if (v.road) viewer().scene.primitives.remove(v.road);
    flat(v.route, true);
    (v.lines || []).forEach(function(e) { lines.entities.remove(e); });
  }

  // After every change of the panel. A route that is being calculated keeps
  // its terrain until the new one is there
  function sync() {
    if (!viewer()) return;
    start();
    var changed = false;
    Array.from(shown.values()).forEach(function(v) {
      var r = v.route;
      if (RD.routes.indexOf(r) >= 0 && r.show3d && (r.job || r.result)) return;
      changed = changed || !!v.item;
      drop(r.id);
    });
    RD.routes.forEach(function(r) {
      if (!r.show3d || r.job || !r.result) return;
      var v = shown.get(r.id), key = shapeKey(r);
      if (v && v.key === key) return;
      build(r, key, r.result);
    });
    if (changed) apply();
  }

  async function build(route, key, result) {
    var old = shown.get(route.id);
    // stands for the route until the geoid is there, with the old shape
    var v = Object.assign({}, old, { route: route, key: key });
    shown.set(route.id, v);
    try {
      var N = await geoid(route);
      if (shown.get(route.id) !== v || route.result !== result) {
        if (shown.get(route.id) === v) { v.key = null; sync(); }
        return;
      }
      var list = roadSections(route, N), item = terrainItem(route, N);
      drop(route.id);
      shown.set(route.id, { route: route, key: key, item: item, lines: roadLines(list), road: viewer().scene.primitives.add(road(list)) });
      apply();
    } catch (e) {
      console.error('Route in the terrain:', e);
    }
  }

  function apply() {
    SA.updateTerrain();
    viewer().scene.requestRender();
  }

  function start() {
    if (started) return;
    started = true;
    lines = new Cesium.CustomDataSource('routeRoad');
    viewer().dataSources.add(lines);
    support = SA.terrainSupport();
    // a planum was added or removed: the note in the panel may have changed
    viewer().scene.globe.terrainProviderChanged.addEventListener(function() {
      setTimeout(function() { if (notes !== allNotes()) RD.render(); }, 0);
    });
    viewer().scene.preUpdate.addEventListener(function() {
      var now = SA.terrainSupport();
      // Google 3D Tiles are sampled from the drawn scene and cover the terrain
      shown.forEach(function(v) {
        var on = now !== 'google' && !!v.route.result;
        if (v.road) v.road.show = on;
        (v.lines || []).forEach(function(e) { if (e.show !== on) e.show = on; });
        flat(v.route, !(on && v.road));
      });
      if (now === support) return;
      support = now;
      setTimeout(function() { if (shown.size) apply(); RD.render(); }, 0);
    });
  }

  var NOTES = {
    google: 'Google 3D Tiles cover the terrain and the route in it. Switch them off in Layers to see it.',
    quantized: 'This terrain cannot be changed in the browser, so slopes are missing. Choose Mapterhorn or ArcGIS terrain in Layers.',
    none: 'No terrain is loaded. Choose Mapterhorn terrain in Layers to see the earthworks.'
  };

  RD.terrainNote = function(route) {
    if (!route.show3d || !route.result) return [];
    var list = NOTES[SA.terrainSupport()] ? [NOTES[SA.terrainSupport()]] : [];
    if (meetsPlanum(route)) list.push('Runs through a graded site: the map shows the route on top, the volumes count from the original terrain.');
    return list;
  };
  function allNotes() { return JSON.stringify(RD.routes.map(RD.terrainNote)); }
  SA.terrainItems.push(function() {
    return Array.from(shown.values()).filter(function(v) { return v.item; }).map(function(v) { return v.item; });
  });
  RD.afterRender.push(function() { notes = allNotes(); sync(); });

})();
