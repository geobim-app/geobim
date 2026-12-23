/**
 * geoBIM.app
 * © 2026 Christof Lorenz
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */


// ===============================
// ROUTE EXPORT (LandXML, DXF, CSV; IFC in route-ifc.js)
// ROUTE_EXPORT holds the writers: no page and no Cesium needed, they also run
// in Node (tools/route-check.js). The part below adds the tab "Export" to the
// panel (route-design.js).
//
//   LandXML 1.2  alignment (lines, curves), profile (PVI, parabolas), terrain
//                along the axis, and two surfaces over the same points: the
//                existing terrain and the formation level with its slopes. Their
//                difference is the earthworks, so another program can check the
//                volumes. Points are "northing easting height".
//   DXF R12      axis with true arcs, axis at road height, stations, edges and
//                limits of the earthworks; writer of site-analysis-dxf.js
//   CSV          stations with heights, widths, areas and running volumes; ;
//                and decimal comma like the other CSV files
//
// Coordinates are those the route is calculated in, in metres. Heights keep the
// datum of their source, which every file names.
// ===============================
'use strict';

var ROUTE_EXPORT = (function(GEO, EARTH) {

  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;'); }
  function fix(n, d) { var s = n.toFixed(d); return Number(s) === 0 ? (0).toFixed(d) : s; }     // no "-0.00"

  // ===============================
  // SURFACES
  // ===============================

  // Both surfaces over the points of the calculation: { points: [{ x, y, t, r }],
  // faces: [a, b, c, …] } counter-clockwise from above. One cross-section per
  // slice plus one at each end, where the terrain of the nearest slice is used.
  // t is the existing terrain with its topsoil and the slopes of r end on it, so
  // the volume between both surfaces contains the topsoil.
  // Under a bridge and above a tunnel both are the terrain.
  // Where earthworks overlap or fold behind the centre of a curve, points that
  // belong to another station are left out, as a surface has one height only.
  function surfaces(route) {
    var grid = route.terrain.grid, T = route.terrain.T, sl = route.result.slices, axis = route.axis, nq = grid.nq, n = sl.length;
    var rows = [{ i: 0, s: axis.start }].concat(sl.map(function(x, i) { return { i: i, s: x.s }; }), [{ i: n - 1, s: axis.end }]);
    // range of the earthworks in each row, one point beyond
    var from = new Int32Array(n), to = new Int32Array(n);
    sl.forEach(function(x, i) {
      var q = grid.slices[i].q, a = 0, b = nq - 1;
      while (a < nq - 1 && q[a + 1] < x.qLeft - 1e-6) a++;
      while (b > 0 && q[b - 1] > x.qRight + 1e-6) b--;
      from[i] = a; to[i] = b;
    });
    var points = [], faces = [], before = null;
    rows.forEach(function(row) {
      var i = row.i, x = sl[i], q = grid.slices[i].q, p = GEO.pointAt(axis, row.s), cos = Math.cos(p.az), sin = Math.sin(p.az);
      var z = GEO.gradientAt(route.profile, row.s).z, sec = EARTH.sectionFor(route.section, row.s === x.s ? x.s : row.s);
      var lo = Math.max(0, i - 1), hi = Math.min(n - 1, i + 1);
      var a = Math.min(from[lo], from[i], from[hi]), b = Math.max(to[lo], to[i], to[hi]), ids = new Int32Array(nq).fill(-1), last = null;
      for (var j = a; j <= b; j++) {
        var t = T[i * nq + j], v = q[j];
        if (!isFinite(t) || x.k * v >= 0.999) continue;
        if (last && v - last.q < 1e-6) { ids[j] = last.id; continue; }     // a side without width
        var px = p.x + v * cos, py = p.y - v * sin;
        if (x.overlap || x.clipped) {
          var w = GEO.locate(axis, px, py);
          if (w.dist < Math.abs(v) - 0.01) continue;
        }
        ids[j] = points.length;
        last = { q: v, id: points.length };
        points.push({ x: px, y: py, t: t, r: x.structure ? t : EARTH.levelAt(sec, z, v, t, x.ditch) });
      }
      if (before) {
        for (j = 0; j + 1 < nq; j++) {
          // before: this station's predecessor, 0 = left, 1 = right
          var b0 = before[j], b1 = before[j + 1], c0 = ids[j], c1 = ids[j + 1];
          if (c0 >= 0 && b0 >= 0 && b1 >= 0) add(b0, b1, c0); else if (c0 >= 0 && c1 >= 0 && b1 >= 0) { add(c0, b1, c1); continue; } else if (b0 >= 0 && b1 >= 0 && c1 >= 0) { add(b0, b1, c1); continue; } else if (b0 >= 0 && c0 >= 0 && c1 >= 0) { add(b0, c1, c0); continue; }
          if (c0 >= 0 && c1 >= 0 && b1 >= 0) add(c0, b1, c1);
        }
      }
      before = ids;
    });
    function add(a, b, c) {
      var A = points[a], B = points[b], C = points[c];
      var area = (B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x);
      if (area > 1e-6) faces.push(a, b, c);        // folded and empty ones are dropped
    }
    return { points: points, faces: faces };
  }

  // ===============================
  // LANDXML
  // ===============================

  function landXml(route, opts) {
    var o = opts || {}, axis = route.axis, now = o.now || new Date(), t = route.terrain, out = [];
    function ne(p) { return fix(p.y, 4) + ' ' + fix(p.x, 4); }
    var iso = now.toISOString();
    out.push('<?xml version="1.0" encoding="UTF-8"?>',
      '<LandXML xmlns="http://www.landxml.org/schema/LandXML-1.2" version="1.2" date="' + iso.slice(0, 10) + '" time="' + iso.slice(11, 19) + '">',
      '  <Units><Metric areaUnit="squareMeter" linearUnit="meter" volumeUnit="cubicMeter" temperatureUnit="celsius" pressureUnit="milliBars" angularUnit="decimal degrees" directionUnit="decimal degrees"/></Units>',
      '  <CoordinateSystem epsgCode="' + route.crs.epsg + '" name="' + esc(route.crs.name) + '" desc="Heights: ' + esc(t.datum) + '"/>',
      '  <Application name="geoBIM.app" manufacturer="geoBIM.app" desc="Route design, concept study, not for construction"/>',
      '  <Alignments name="' + esc(route.name) + '">',
      '    <Alignment name="' + esc(route.name) + '" length="' + fix(axis.length, 6) + '" staStart="' + fix(axis.start, 6) + '">',
      '      <CoordGeom>');
    axis.elements.forEach(function(el) {
      var a = GEO.elementAt(el, 0), b = GEO.elementAt(el, el.length);
      if (!el.k0 && !el.k1) {
        out.push('        <Line length="' + fix(el.length, 6) + '"><Start>' + ne(a) + '</Start><End>' + ne(b) + '</End></Line>');
        return;
      }
      if (el.k0 !== el.k1) throw new Error('Route element "' + el.type + '" is not supported yet');
      var c = { x: a.x + Math.cos(a.az) / el.k0, y: a.y - Math.sin(a.az) / el.k0 };
      out.push('        <Curve rot="' + (el.k0 > 0 ? 'cw' : 'ccw') + '" crvType="arc" radius="' + fix(1 / Math.abs(el.k0), 6) + '" length="' + fix(el.length, 6) + '">' +
        '<Start>' + ne(a) + '</Start><Center>' + ne(c) + '</Center><End>' + ne(b) + '</End></Curve>');
    });
    out.push('      </CoordGeom>', '      <Profile name="' + esc(route.name) + '">', '        <ProfAlign name="' + esc(route.name) + ' gradient">');
    route.profile.points.forEach(function(p) {
      var at = fix(p.s, 6) + ' ' + fix(p.z, 4);
      out.push(p.t > 0 ? '          <ParaCurve length="' + fix(2 * p.t, 6) + '">' + at + '</ParaCurve>' : '          <PVI>' + at + '</PVI>');
    });
    out.push('        </ProfAlign>');
    // terrain along the axis, a new list after every gap
    var lists = [[]];
    EARTH.axisTerrain(t.grid, t.T).forEach(function(p) {
      if (isFinite(p.z)) lists[lists.length - 1].push(fix(p.s, 3) + ' ' + fix(p.z, 3));
      else if (lists[lists.length - 1].length) lists.push([]);
    });
    lists = lists.filter(function(l) { return l.length > 1; });
    if (lists.length) {
      out.push('        <ProfSurf name="' + esc(route.name) + ' existing">');
      lists.forEach(function(l) { out.push('          <PntList2D>' + l.join(' ') + '</PntList2D>'); });
      out.push('        </ProfSurf>');
    }
    out.push('      </Profile>', '    </Alignment>', '  </Alignments>');
    if (o.surfaces !== false) {
      var tin = surfaces(route);
      out.push('  <Surfaces>');
      [['formation', 'Formation level and slopes, without pavement', 'r'], ['existing', 'Existing terrain over the same points; ' + (t.credit || t.source), 't']].forEach(function(s) {
        out.push('    <Surface name="' + esc(route.name + ' ' + s[0]) + '" desc="' + esc(s[1]) + '">', '      <Definition surfType="TIN">', '        <Pnts>');
        tin.points.forEach(function(p, i) { out.push('          <P id="' + (i + 1) + '">' + fix(p.y, 3) + ' ' + fix(p.x, 3) + ' ' + fix(p[s[2]], 3) + '</P>'); });
        out.push('        </Pnts>', '        <Faces>');
        for (var f = 0; f < tin.faces.length; f += 3) out.push('          <F>' + (tin.faces[f] + 1) + ' ' + (tin.faces[f + 1] + 1) + ' ' + (tin.faces[f + 2] + 1) + '</F>');
        out.push('        </Faces>', '      </Definition>', '    </Surface>');
      });
      out.push('  </Surfaces>');
    }
    out.push('</LandXML>', '');
    return out.join('\n');
  }

  // ===============================
  // STATIONS
  // ===============================

  // Even stations with both ends; main: also where elements of the axis meet
  function stations(axis, step, main) {
    var list = [{ s: axis.start }];
    for (var k = Math.floor(axis.start / step) + 1; k * step < axis.end - 1e-6; k++) if (k * step > axis.start + 1e-6) list.push({ s: k * step });
    list.push({ s: axis.end });
    if (!main) return list;
    axis.elements.forEach(function(el, i) {
      var type = el.k0 ? 'curve R ' + fix(1 / Math.abs(el.k0), 1).replace('.', ',') + (el.k0 > 0 ? ' right' : ' left') : 'straight', at = null;
      list.forEach(function(p) { if (Math.abs(p.s - el.s0) < 0.005) at = p; });
      if (!at) list.push(at = { s: el.s0 });
      at.note = type;
    });
    return list.sort(function(a, b) { return a.s - b.s; });
  }

  // Station as 1+234.50; even metres without decimals
  function stationText(s) {
    var r = Math.round(s * 100) / 100, km = Math.floor(r / 1000), m = r - km * 1000, whole = Math.abs(m - Math.round(m)) < 0.005;
    return km + '+' + ('000' + (whole ? Math.round(m) : m.toFixed(2))).slice(whole ? -3 : -6);
  }

  function sliceAt(slices, s) {
    var lo = 0, hi = slices.length - 1;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (s > slices[mid].s1) lo = mid + 1; else hi = mid; }
    return lo;
  }

  // ===============================
  // CSV
  // ===============================

  function csv(route, step) {
    var sl = route.result.slices, line = EARTH.axisTerrain(route.terrain.grid, route.terrain.T), cut = [0], fill = [0];
    sl.forEach(function(x, i) { cut.push(cut[i] + x.cut); fill.push(fill[i] + x.fill); });
    function n(v, d) { return isFinite(v) ? fix(v, d).replace('.', ',') : ''; }
    function cell(s) { s = String(s); return /[;"\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
    // terrain on the axis, straight between the middles of the slices
    function terrain(s, i) {
      var k = s < sl[i].s ? i - 1 : i, a = line[Math.max(0, k)], b = line[Math.min(line.length - 1, k + 1)];
      return b.s > a.s ? a.z + (b.z - a.z) * (s - a.s) / (b.s - a.s) : a.z;
    }
    var rows = [['Station (m)', 'Easting (m)', 'Northing (m)', 'Element from here', 'Terrain (m)', 'Gradient (m)', 'Formation on axis (m)', 'Grade (%)', 'Width left (m)', 'Width right (m)',
                 'Cut area (m²)', 'Fill area (m²)', 'Earthworks left (m)', 'Earthworks right (m)', 'Cut from start (m³)', 'Fill from start (m³)', 'Mass curve (m³)', 'Structure']];
    stations(route.axis, step, true).forEach(function(p) {
      var i = sliceAt(sl, p.s), x = sl[i], part = Math.max(0, Math.min(1, (p.s - x.s0) / (x.s1 - x.s0))), at = GEO.pointAt(route.axis, p.s), g = GEO.gradientAt(route.profile, p.s);
      var sec = EARTH.sectionFor(route.section, p.s), c = cut[i] + x.cut * part, f = fill[i] + x.fill * part;
      rows.push([n(p.s, 2), n(at.x, 3), n(at.y, 3), p.note || '', n(terrain(p.s, i), 3), n(g.z, 3), n(g.z + EARTH.formationOffset(sec, 0), 3), n(g.g * 100, 2), n(sec.left, 2), n(sec.right, 2),
                 n(x.cutArea, 2), n(x.fillArea, 2), n(-x.qLeft, 2), n(x.qRight, 2), n(c, 1), n(f, 1), n(c * route.result.bulking - f, 1), x.structure || '']);
    });
    rows.push([], ['Route', route.name], ['Coordinates', 'EPSG:' + route.crs.epsg + ' ' + route.crs.name], ['Heights', route.terrain.datum], ['Source', route.terrain.credit || route.terrain.source],
      ['Fill from 1 m³ of cut', n(route.result.bulking, 2)], ['Topsoil stripped (m)', n(route.section.topsoil || 0, 2)], ['Topsoil (m³)', n(route.result.topsoil, 1)]);
    route.result.structures.forEach(function(b) { rows.push([b.type === 'bridge' ? 'Bridge' : 'Tunnel', 'Station ' + n(b.s0, 1) + ' to ' + n(b.s1, 1), n(b.s1 - b.s0, 1) + ' m']); });
    rows.push(
      ['Note', 'In-place volumes from the terrain without the topsoil down to the formation level, pavement not listed. Concept study, not for construction.']);
    return '\ufeff' + rows.map(function(r) { return r.map(cell).join(';'); }).join('\r\n') + '\r\n';
  }

  // ===============================
  // DXF
  // ===============================

  var LAYERS = [['ROUTE_AXIS', 3], ['ROUTE_AXIS_3D', 4], ['ROUTE_STATIONS', 7], ['ROUTE_EDGES', 1], ['ROUTE_LIMITS', 30], ['SITE_INFO', 7]];

  // D: SA.dxfKit
  function dxf(route, step, D, opts) {
    var body = [], axis = route.axis, sl = route.result.slices, t = route.terrain, grid = t.grid;
    var ext = { minX: Infinity, minY: Infinity, minZ: Infinity, maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity };
    function seen(p) {
      ext.minX = Math.min(ext.minX, p[0]); ext.maxX = Math.max(ext.maxX, p[0]);
      ext.minY = Math.min(ext.minY, p[1]); ext.maxY = Math.max(ext.maxY, p[1]);
      ext.minZ = Math.min(ext.minZ, p[2]); ext.maxZ = Math.max(ext.maxZ, p[2]);
      return p;
    }
    // axis in plan: one polyline with true arcs (bulge > 0 to the left)
    body.push('0', 'POLYLINE', '8', 'ROUTE_AXIS', '66', '1', '10', '0.0', '20', '0.0', '30', '0.0', '70', '0');
    function vertex(p, bulge) { body.push('0', 'VERTEX', '8', 'ROUTE_AXIS', '10', fix(p.x, 4), '20', fix(p.y, 4), '30', '0.0', '42', fix(bulge, 10)); }
    axis.elements.forEach(function(el) { vertex(GEO.elementAt(el, 0), -Math.tan(el.k0 * el.length / 4)); });
    vertex(GEO.pointAt(axis, axis.end), 0);
    body.push('0', 'SEQEND', '8', 'ROUTE_AXIS');

    // the same points for all lines in space: both ends and every slice border
    var rows = sl.map(function(x) { return x.s0; }).concat([axis.end]).map(function(s, i) {
      var k = Math.min(i, sl.length - 1), sec = EARTH.sectionFor(route.section, s);
      return { s: s, i: k, p: GEO.pointAt(axis, s), z: GEO.gradientAt(route.profile, s).z, sec: sec };
    });
    function at(r, q, z) { return seen([r.p.x + q * Math.cos(r.p.az), r.p.y - q * Math.sin(r.p.az), z]); }
    function road(r, q) { return r.z + r.sec.pavement + EARTH.formationOffset(r.sec, q); }
    D.polyline3d(body, 'ROUTE_AXIS_3D', rows.map(function(r) { return at(r, 0, r.z); }), false);
    D.polyline3d(body, 'ROUTE_EDGES', rows.map(function(r) { return at(r, -r.sec.left, road(r, -r.sec.left)); }), false);
    D.polyline3d(body, 'ROUTE_EDGES', rows.map(function(r) { return at(r, r.sec.right, road(r, r.sec.right)); }), false);

    // where the slopes meet the terrain, in the middle of each slice
    ['qLeft', 'qRight'].forEach(function(side) {
      var pts = [];
      function line() { if (pts.length > 1) D.polyline3d(body, 'ROUTE_LIMITS', pts, false); pts = []; }
      sl.forEach(function(x, i) {
        if (x.structure) { line(); return; }
        var q = grid.slices[i].q, j = 0, v = x[side], first = i * grid.nq;
        while (j < grid.nq - 2 && q[j + 1] < v) j++;
        var a = t.T[first + j], b = t.T[first + j + 1], h = q[j + 1] > q[j] ? a + (b - a) * (v - q[j]) / (q[j + 1] - q[j]) : a;
        if (isFinite(h)) pts.push(seen([x.x + v * Math.cos(x.az), x.y - v * Math.sin(x.az), EARTH.levelAt(EARTH.sectionFor(route.section, x.s), x.z, v, h, x.ditch)]));
      });
      line();
    });

    // ticks across the axis, text on the right-hand side
    var tick = 1.5, textH = 1.2;
    stations(axis, step, false).forEach(function(st) {
      var p = GEO.pointAt(axis, st.s), cos = Math.cos(p.az), sin = Math.sin(p.az), w = EARTH.sectionFor(route.section, st.s).right + tick;
      function off(q) { return [p.x + q * cos, p.y - q * sin]; }
      D.polyline(body, 'ROUTE_STATIONS', [off(-tick), off(tick)], false, 0);
      var angle = -p.az * 180 / Math.PI, a = off(w), str = stationText(st.s);
      angle = ((angle % 360) + 540) % 360 - 180;                     // direction to the right of the axis
      if (angle > 90 || angle <= -90) {                              // readable from below: starts at the far end
        a = off(w + str.length * textH * 0.9);
        angle += angle > 90 ? -180 : 180;
      }
      D.label(body, 'ROUTE_STATIONS', a, 0, textH, str, angle, false);
    });

    var size = Math.max(ext.maxX - ext.minX, ext.maxY - ext.minY) / 2, o = opts || {};
    D.infoBlock(body, { area: size * size }, ext, [
      route.name + ' - route design, geoBIM.app, ' + (o.now || new Date()).toISOString().slice(0, 10),
      'Coordinates: EPSG:' + route.crs.epsg + ' (' + route.crs.name + '), 1 drawing unit = 1 m',
      'Heights: ' + t.datum,
      'Cut ' + fix(route.result.cut, 0) + ' m3, fill ' + fix(route.result.fill, 0) + ' m3, in place, down to the formation level',
      t.credit || t.source].concat(route.result.structures.map(function(b) { return (b.type === 'bridge' ? 'Bridge' : 'Tunnel') + ' ' + stationText(b.s0) + ' to ' + stationText(b.s1) + ', no earthworks'; }), [
      'Concept study, not for construction.'
    ]));
    return D.assemble(ext, LAYERS, body);
  }

  return { surfaces: surfaces, landXml: landXml, csv: csv, dxf: dxf, stations: stations, stationText: stationText };
})(typeof ROUTE_GEOMETRY !== 'undefined' ? ROUTE_GEOMETRY : require('./route-geometry.js'),
   typeof ROUTE_EARTHWORKS !== 'undefined' ? ROUTE_EARTHWORKS : require('./route-earthworks.js'));

if (typeof module !== 'undefined' && module.exports) module.exports = ROUTE_EXPORT;

// ===============================
// TAB "EXPORT"
// ===============================

(function() {
  if (typeof window === 'undefined' || !window.BimViewer) return;
  var RD = BimViewer.routeDesign, SA = BimViewer.siteAnalysis;
  if (!RD || !RD.tabs || !SA || !SA.dxfKit) {
    console.warn('route-export.js: route-design.js or site-analysis-dxf.js missing — no route export');
    return;
  }
  var kit = SA.exportKit, STEPS = [5, 10, 20, 25, 50, 100], step = 10, withSurfaces = true;

  function button(action, icon, label, title, off) {
    return '<button type="button" class="modern-btn modern-btn-secondary" data-route-export="' + action + '" title="' + title + '"' + (off ? ' disabled' : '') + '><i data-lucide="' + icon + '"></i><span>' + label + '</span></button>';
  }

  RD.tabs.push(['export', 'Export', function(route) {
    var off = !route.result;
    return (off ? '<div class="sa-empty">' + (route.job ? 'Calculating…' : 'No result to export') + '</div>' : '') +
      '<label class="rd-field"><span>Stations every</span><select class="modern-select" data-route-export-step>' +
      STEPS.map(function(s) { return '<option value="' + s + '"' + (s === step ? ' selected' : '') + '>' + s + ' m</option>'; }).join('') + '</select></label>' +
      '<label class="sa-check"><input type="checkbox" data-route-export-surfaces' + (withSurfaces ? ' checked' : '') + '> LandXML with surfaces</label>' +
      '<div class="rd-export">' +
      button('landxml', 'file-code', 'LandXML', 'Alignment, profile and surfaces, e.g. for Civil 3D', off) +
      button('dxf', 'drafting-compass', 'DXF', 'Axis, stations, edges and limits of the earthworks, in metres', off) +
      button('csv', 'table', 'CSV', 'Stations with heights, areas and volumes, for Excel', off) +
      button('ifc', 'route', 'IFC 4.3', 'Axis and gradient as IfcAlignment, with coordinate system', off || !window.ROUTE_IFC) + '</div>' +
      '<div class="modern-hint">Coordinates: ' + kit.esc(route.crs.name) + ' (EPSG:' + route.crs.epsg + '). The two surfaces of the LandXML, existing terrain and formation level, give the earthworks volume in other programs. The IFC holds the alignment, not the road body. Concept study, not for construction.</div>';
  }]);

  function save(route, type) {
    var base = kit.fileBase(route) || 'route', text, name, mime;
    if (type === 'landxml') { text = ROUTE_EXPORT.landXml(route, { surfaces: withSurfaces }); name = base + '.xml'; mime = 'application/xml'; }
    else if (type === 'dxf') { text = ROUTE_EXPORT.dxf(route, step, SA.dxfKit); name = base + '.dxf'; mime = 'application/dxf'; }
    else if (type === 'ifc') { text = ROUTE_IFC.write(route, { file: base, stationText: ROUTE_EXPORT.stationText }); name = base + '.ifc'; mime = 'application/x-step'; }
    else { text = ROUTE_EXPORT.csv(route, step); name = base + '-stations.csv'; mime = 'text/csv;charset=utf-8'; }
    var blob = new Blob([text], { type: mime });
    kit.download(name, blob);
    var twice = type === 'landxml' && withSurfaces && route.result.warnings.some(function(w) { return w.code === 'overlap' || w.code === 'curve-clipped'; });
    RD.status(name + ' · ' + kit.num(Math.max(0.01, blob.size / 1e6), 2) + ' MB, EPSG:' + route.crs.epsg +
      (twice ? '. Earthworks overlap in places: the surfaces give other volumes there' : ''), twice ? '' : 'ok');
  }

  document.addEventListener('click', function(e) {
    var b = e.target.closest && e.target.closest('[data-route-export]'), route = RD.current();
    if (!b || b.disabled || !route || !route.result) return;
    try {
      save(route, b.dataset.routeExport);
    } catch (err) {
      console.error('Route export:', err);
      RD.status(err.message, 'error');
    }
  });
  document.addEventListener('change', function(e) {
    if (!e.target.matches) return;
    if (e.target.matches('[data-route-export-step]')) step = Number(e.target.value);
    else if (e.target.matches('[data-route-export-surfaces]')) withSurfaces = e.target.checked;
  });
})();
