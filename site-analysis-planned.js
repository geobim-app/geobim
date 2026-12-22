/**
 * geoBIM.app
 * © 2026 Christof Lorenz
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// ===============================
// SITE ANALYSIS: PLANNED TERRAIN EXPORT
// Terrain of a site with all applied gradings (planum + slopes) built in, as
// DXF (AutoCAD) or LandXML (Civil 3D). The site is the region, the gradings
// belong to other sites inside it.
//
// Surface: the height grid of the region with the graded heights. The planum
// outlines are cut into the triangles (see mesh), so the planum is level up
// to its exact edge. The outer slope edge is as fine as the grid.
// Heights come from the same function as the terrain in the viewer.
//
// Load AFTER site-analysis.js and site-analysis-dxf.js: uses SA.exportKit,
// SA.dxfKit and SA.exportItems.
// ===============================
'use strict';

(function() {

  var SA = window.BimViewer && BimViewer.siteAnalysis;
  if (!SA || !SA.exportKit || !SA.dxfKit) {
    console.warn('site-analysis-planned.js: site-analysis.js or site-analysis-dxf.js missing — no planned terrain export');
    return;
  }
  var kit = SA.exportKit, dxf = SA.dxfKit;

  var EPS = 1e-6;                 // m, a point this close to a line is on it
  var LAYERS = [                  // name, AutoCAD colour index
    ['SITE_BOUNDARY', 4],
    ['EXISTING_CONTOURS_MINOR', 9],
    ['EXISTING_CONTOURS_MAJOR', 8],
    ['EXISTING_CONTOURS_TEXT', 8],
    ['PLANNED_CONTOURS_MINOR', 32],
    ['PLANNED_CONTOURS_MAJOR', 30],
    ['PLANNED_CONTOURS_TEXT', 30],
    ['PLANNED_TIN', 94],
    ['PLANUM_EDGE', 1],
    ['PLANUM_TEXT', 1],
    ['SLOPE_EDGE', 3],
    ['SITE_INFO', 7]
  ];

  // ---- Gradings in the region ----

  function inside(x, y, ring) { return SA._internals.polyDist(x, y, ring) === 0; }

  // Outline of one site in the local metres of another
  function ringIn(region, site) {
    return site.local.map(function(p) { var d = site.frame.toDeg(p[0], p[1]); return region.frame.toLocal(d[0], d[1]); });
  }

  function overlaps(a, b) {
    return a.some(function(p) { return inside(p[0], p[1], b); }) || b.some(function(p) { return inside(p[0], p[1], a); });
  }

  // Sites with an applied grading whose planum lies in or touches the region
  function gradedSites(region) {
    return SA.sites.filter(function(s) {
      return s.grading && s.grading.applied && s.grading.result && overlaps(ringIn(region, s), region.local);
    });
  }

  // One entry per grading (a terrace group once), with a flag when it changes
  // terrain outside the region
  function summary(region, sites) {
    var seen = [], out = [];
    sites.forEach(function(s) {
      var u = kit.gradingUnit(s), gg = u.gg;
      if (seen.indexOf(gg) >= 0) return;
      seen.push(gg);
      var cut = false;
      for (var k = 0; k < gg.T.length && !cut; k++) {
        if (!u.inBand(k) || !(u.planum(k) || Math.abs(gg.T[k] - u.R(k)) > kit.CUT_EPS)) continue;
        var i = k % gg.nx, j = (k - i) / gg.nx;
        var d = u.site.frame.toDeg(gg.x0 + (i + 0.5) * gg.cell, gg.yTop - (j + 0.5) * gg.cell), p = region.frame.toLocal(d[0], d[1]);
        cut = !inside(p[0], p[1], region.local);
      }
      var levels = u.extras && u.extras.terraces ? u.extras.terraces.map(function(t) { return t.planumLevel; }) : [u.t];
      out.push({ name: u.site.name, levels: levels, cut: u.cut, fill: u.fill, leaves: cut });
    });
    return out;
  }

  // ---- Heights ----

  function graded(region, items, x, y, T) {
    var d = region.frame.toDeg(x, y);
    items.forEach(function(it) { T = it.heightAt(d[0], d[1], T); });
    return T;
  }

  // The region's grid with the graded heights
  function plannedGrid(region, items) {
    var g = region.grid, h = new Float32Array(g.h), min = Infinity, max = -Infinity;
    for (var k = 0; k < h.length; k++) {
      if (!g.need[k] || !isFinite(h[k])) continue;
      var i = k % g.nx, j = (k - i) / g.nx;
      h[k] = graded(region, items, g.x0 + (i + 0.5) * g.cell, g.yTop - (j + 0.5) * g.cell, g.h[k]);
      if (g.inside && !g.inside[k]) continue;
      min = Math.min(min, h[k]); max = Math.max(max, h[k]);
    }
    return Object.assign({}, g, { h: h, stats: Object.assign({}, g.stats, { min: min, max: max }) });
  }

  // Bilinear height at a point; corners without a height are left out
  function heightAt(g, x, y) {
    var fx = (x - g.x0) / g.cell - 0.5, fy = (g.yTop - y) / g.cell - 0.5;
    var i = Math.floor(fx), j = Math.floor(fy), sum = 0, w = 0;
    for (var b = 0; b < 2; b++) for (var a = 0; a < 2; a++) {
      var ii = i + a, jj = j + b, k = jj * g.nx + ii;
      if (ii < 0 || jj < 0 || ii >= g.nx || jj >= g.ny || !g.need[k] || !isFinite(g.h[k])) continue;
      var wt = (a ? fx - i : 1 - fx + i) * (b ? fy - j : 1 - fy + j);
      sum += wt * g.h[k]; w += wt;
    }
    return w > 1e-9 ? sum / w : NaN;
  }

  // ---- Surface with exact planum edges ----

  // Twice the signed area, > 0 counter-clockwise seen from above
  function cross(a, b, c) { return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); }

  // Triangles of the grid (every n-th point) with the rings as triangle edges:
  // 1. grid points next to a ring move onto it (avoids slivers), 2. remaining
  // ring corners split the triangle around them, 3. every ring side splits the
  // triangles it crosses. New points belong to both neighbours, so no gaps.
  // → { verts: [[x, y]], tris: [[a, b, c]] }
  function mesh(g, step, rings) {
    var size = step * g.cell, verts = [], tris = [], index = {}, fixed = [];
    function vert(i, j) {
      var k = j * g.nx + i;
      if (i >= g.nx || j >= g.ny || !g.need[k] || !isFinite(g.h[k])) return -1;
      if (index[k] === undefined) { index[k] = verts.length; verts.push([g.x0 + (i + 0.5) * g.cell, g.yTop - (j + 0.5) * g.cell]); }
      return index[k];
    }
    for (var j = 0; j + step < g.ny; j += step) {
      for (var i = 0; i + step < g.nx; i += step) {
        var a = vert(i, j), b = vert(i + step, j), c = vert(i, j + step), d = vert(i + step, j + step);
        if (a >= 0 && b >= 0 && c >= 0 && d >= 0) tris.push([a, c, b], [b, c, d]);
        else if (a >= 0 && b >= 0 && c >= 0) tris.push([a, c, b]);
        else if (b >= 0 && c >= 0 && d >= 0) tris.push([b, c, d]);
        else if (a >= 0 && b >= 0 && d >= 0) tris.push([a, d, b]);
        else if (a >= 0 && c >= 0 && d >= 0) tris.push([a, c, d]);
      }
    }

    var left = [];
    rings.forEach(function(ring) {
      ring.forEach(function(p) {
        var best = -1, dist = 0.3 * size;
        verts.forEach(function(v, n) {
          var l = Math.hypot(v[0] - p[0], v[1] - p[1]);
          if (l < dist && !fixed[n]) { dist = l; best = n; }
        });
        if (best >= 0) { verts[best] = p.slice(); fixed[best] = true; } else left.push(p);
      });
    });
    eachSide(rings, function(p, q) {
      var dx = q[0] - p[0], dy = q[1] - p[1], l2 = dx * dx + dy * dy;
      verts.forEach(function(v, n) {
        if (fixed[n]) return;
        var u = ((v[0] - p[0]) * dx + (v[1] - p[1]) * dy) / l2;
        if (u < 0 || u > 1 || Math.abs(cross(p, q, v)) / Math.sqrt(l2) > 0.15 * size) return;
        verts[n] = [p[0] + u * dx, p[1] + u * dy]; fixed[n] = true;
      });
    });

    left.forEach(function(p) {
      if (verts.some(function(v) { return Math.hypot(v[0] - p[0], v[1] - p[1]) < EPS; })) return;
      var n = -1, out = [];
      tris.forEach(function(t) {
        var v = t.map(function(m) { return verts[m]; });
        var o = [cross(v[0], v[1], p), cross(v[1], v[2], p), cross(v[2], v[0], p)];
        if (Math.min(o[0], o[1], o[2]) < -EPS * size) { out.push(t); return; }
        if (n < 0) { n = verts.length; verts.push(p.slice()); }
        for (var e = 0; e < 3; e++) if (o[e] > EPS * size) out.push([t[e], t[(e + 1) % 3], n]);
      });
      tris = out;
    });

    eachSide(rings, function(p, q) {
      var len = Math.hypot(q[0] - p[0], q[1] - p[1]), cuts = {}, out = [];
      var side = verts.map(function(v) { var s = cross(p, q, v) / len; return Math.abs(s) < EPS ? 0 : s; });
      // Point where the side crosses the edge m–n, −1 if it does not
      function at(m, n) {
        if (side[m] * side[n] >= 0) return -1;
        var key = Math.min(m, n) + '_' + Math.max(m, n);
        if (cuts[key] === undefined) {
          var f = side[m] / (side[m] - side[n]), v = verts[m], w = verts[n];
          var x = v[0] + f * (w[0] - v[0]), y = v[1] + f * (w[1] - v[1]);
          var u = ((x - p[0]) * (q[0] - p[0]) + (y - p[1]) * (q[1] - p[1])) / (len * len);
          if (u < 0 || u > 1) cuts[key] = -1;
          else { cuts[key] = verts.length; verts.push([x, y]); }
        }
        return cuts[key];
      }
      tris.forEach(function(t) {
        var c = [at(t[0], t[1]), at(t[1], t[2]), at(t[2], t[0])];
        var hit = [0, 1, 2].filter(function(e) { return c[e] >= 0; });
        if (!hit.length) { out.push(t); return; }
        if (hit.length === 1) {
          var e = hit[0], A = t[e], B = t[(e + 1) % 3], C = t[(e + 2) % 3];
          out.push([A, c[e], C], [c[e], B, C]);
          return;
        }
        // Corner between the two crossed edges
        var f = c[0] < 0 ? 2 : (c[1] < 0 ? 0 : 1), P = t[f], Q = t[(f + 1) % 3], R = t[(f + 2) % 3];
        var pq = c[f], rp = c[(f + 2) % 3];
        out.push([P, pq, rp], [pq, Q, R], [pq, R, rp]);
      });
      tris = out;
    });
    return { verts: verts, tris: tris };
  }

  function eachSide(rings, fn) {
    rings.forEach(function(ring) {
      for (var i = 0; i < ring.length; i++) {
        var p = ring[i], q = ring[(i + 1) % ring.length];
        if (Math.hypot(q[0] - p[0], q[1] - p[1]) > EPS) fn(p, q);
      }
    });
  }

  // Mesh in UTM, rounded to mm as written. Triangles thinner than that are dropped.
  function surface(region, proj, items, rings, maxFaces) {
    var g = region.grid, count = 0, step = 1;
    for (var k = 0; k < g.need.length; k++) if (g.need[k] && isFinite(g.h[k])) count++;
    while (2 * count / (step * step) > maxFaces) step++;
    var m = mesh(g, step, rings);
    function mm(n) { return Math.round(n * 1000) / 1000; }
    var pts = m.verts.map(function(v) {
      var q = proj.en(v[0], v[1]);
      return [mm(q[0]), mm(q[1]), mm(graded(region, items, v[0], v[1], heightAt(g, v[0], v[1])))];
    });
    return {
      pts: pts, cell: step * g.cell,
      tris: m.tris.filter(function(t) { return cross(pts[t[0]], pts[t[1]], pts[t[2]]) > 1e-6; })
    };
  }

  // Outer edge of the changed terrain as 3D lines in local metres
  function slopeEdges(region, plan, rings) {
    var g = region.grid, mask = new Float32Array(g.h.length);
    for (var k = 0; k < mask.length; k++) {
      if (!g.need[k] || !isFinite(g.h[k])) continue;
      var i = k % g.nx, x = g.x0 + (i + 0.5) * g.cell, y = g.yTop - ((k - i) / g.nx + 0.5) * g.cell;
      mask[k] = Math.abs(plan.h[k] - g.h[k]) > kit.CUT_EPS || rings.some(function(r) { return inside(x, y, r); }) ? 1 : 0;
    }
    return SA._internals.traceLevel({ nx: g.nx, ny: g.ny, h: mask, need: g.need }, 0.5)
      .filter(function(line) { return line.length > 2; })
      .map(function(line) {
        return line.map(function(p) {
          var x = g.x0 + (p[0] + 0.5) * g.cell, y = g.yTop - (p[1] + 0.5) * g.cell;
          return [x, y, heightAt(plan, x, y)];
        });
      });
  }

  // ---- Export ----

  function lines(list) {
    return list.map(function(s) {
      return s.name + ': planum ' + s.levels.map(function(l) { return l.toFixed(2); }).join(' / ') + ' m, cut ' + s.cut.toFixed(0) + ' m3, fill ' + s.fill.toFixed(0) + ' m3' +
        (s.leaves ? ' (whole grading, reaches beyond this area)' : '');
    });
  }

  async function prepare(region) {
    var g = region.grid, sites = gradedSites(region);
    if (kit.isSurfaceModel(g)) throw new Error('Google 3D Tiles are a surface model, not a DGM — analyze with Mapterhorn for this export');
    if (!sites.length) throw new Error('No applied grading in this area');
    return { proj: await kit.utmProjector(region), items: kit.gradingItems(), sites: sites,
             rings: sites.map(function(s) { return ringIn(region, s); }), list: summary(region, sites) };
  }

  // { text, faces, cell, epsg, leaves }
  async function buildDxf(region, withTin) {
    var c = await prepare(region), g = region.grid, proj = c.proj, interval = kit.contourInterval(region);
    var plan = plannedGrid(region, c.items), o = dxf.outline(region, proj), body = [];
    o.ext.minZ = Math.min(o.ext.minZ, plan.stats.min); o.ext.maxZ = Math.max(o.ext.maxZ, plan.stats.max);
    dxf.polyline(body, 'SITE_BOUNDARY', o.ring, true, 0);
    // Same interval for both, "auto" could differ
    var both = Object.assign({}, region, { contourInterval: interval });
    dxf.contourLines(body, region, proj, kit.computeContours(both).lines, 'EXISTING_CONTOURS');
    dxf.contourLines(body, region, proj, kit.computeContours(Object.assign({}, both, { grid: plan })).lines, 'PLANNED_CONTOURS');

    var textH = dxf.textHeight(region);
    c.rings.forEach(function(ring, n) {
      function up(p) { var q = proj.en(p[0], p[1]); return [q[0], q[1], graded(region, c.items, p[0], p[1], heightAt(g, p[0], p[1]) || 0)]; }
      dxf.polyline3d(body, 'PLANUM_EDGE', ring.map(up), true);
      var mid = up(ring.reduce(function(s, p) { return [s[0] + p[0] / ring.length, s[1] + p[1] / ring.length]; }, [0, 0]));
      var gr = c.sites[n].grading;
      dxf.label(body, 'PLANUM_TEXT', mid, mid[2], textH, c.sites[n].name + ' ' + mid[2].toFixed(2) +
        (Number(gr.gradient) ? ', ' + gr.gradient + ' % to ' + (Number(gr.bearing) || 0) + ' deg' : ''), 0, true);
    });
    slopeEdges(region, plan, c.rings).forEach(function(line) {
      dxf.polyline3d(body, 'SLOPE_EDGE', line.map(function(p) { var q = proj.en(p[0], p[1]); return [q[0], q[1], p[2]]; }), false);
    });

    var s = withTin ? surface(region, proj, c.items, c.rings, dxf.MAX_FACES) : null;
    if (s) s.tris.forEach(function(t) { dxf.face(body, 'PLANNED_TIN', [s.pts[t[0]], s.pts[t[1]], s.pts[t[2]]]); });

    dxf.infoBlock(body, region, o.ext, [
      region.name + ' - planned terrain with grading, geoBIM.app, ' + new Date().toISOString().slice(0, 10),
      'Coordinates: EPSG:' + proj.info.epsg + ' (' + proj.name + '), 1 drawing unit = 1 m',
      'Heights: ' + g.datum,
      'Contours every ' + interval + ' m; grid ' + g.cell + ' m' + (s ? '; surface every ' + Number(s.cell.toFixed(2)) + ' m' : '')
    ].concat(lines(c.list), [dxf.credit(g), 'Preliminary design on sampled terrain, not an official survey.']));
    return { text: dxf.assemble(o.ext, LAYERS, body), faces: s ? s.tris.length : 0, cell: s ? s.cell : 0, epsg: proj.info.epsg,
             leaves: c.list.some(function(l) { return l.leaves; }) };
  }

  async function buildLandXml(region) {
    var c = await prepare(region), g = region.grid, proj = c.proj, s = surface(region, proj, c.items, c.rings, Infinity);
    var now = new Date().toISOString(), e = kit.xmlEsc;
    var desc = 'Planned terrain with grading. ' + lines(c.list).join('; ') + '. Grid ' + g.cell + ' m, planum edges are triangle edges. ' +
      dxf.credit(g) + '. Preliminary design on sampled terrain, not an official survey.';
    var out = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<LandXML xmlns="http://www.landxml.org/schema/LandXML-1.2" version="1.2" date="' + now.slice(0, 10) + '" time="' + now.slice(11, 19) + '">',
      '  <Units><Metric areaUnit="squareMeter" linearUnit="meter" volumeUnit="cubicMeter" temperatureUnit="celsius" pressureUnit="milliBars" angularUnit="decimal degrees" directionUnit="decimal degrees"/></Units>',
      '  <CoordinateSystem epsgCode="' + proj.info.epsg + '" name="' + e(proj.name) + '" horizontalDatum="' + e(proj.info.datum) + '" verticalDatum="' + e(g.datum) + '" desc="Heights: ' + e(g.datum) + '"/>',
      '  <Application name="geoBIM.app" manufacturer="geoBIM.app" desc="Site analysis — planned terrain"/>',
      '  <Surfaces>',
      '    <Surface name="' + e(region.name + ' planned terrain') + '" desc="' + e(desc) + '">',
      '      <Definition surfType="TIN">', '        <Pnts>'
    ];
    s.pts.forEach(function(p, i) { out.push('          <P id="' + (i + 1) + '">' + p[1].toFixed(3) + ' ' + p[0].toFixed(3) + ' ' + p[2].toFixed(3) + '</P>'); });
    out.push('        </Pnts>', '        <Faces>');
    s.tris.forEach(function(t) { out.push('          <F>' + (t[0] + 1) + ' ' + (t[1] + 1) + ' ' + (t[2] + 1) + '</F>'); });
    out.push('        </Faces>', '      </Definition>', '    </Surface>', '  </Surfaces>', '</LandXML>');
    return { text: out.join('\n'), faces: s.tris.length, cell: s.cell, epsg: proj.info.epsg, leaves: c.list.some(function(l) { return l.leaves; }) };
  }

  async function exportPlanned(region, format) {
    if (!region.grid) return;
    var isDxf = format === 'dxf', name = isDxf ? 'DXF' : 'LandXML';
    kit.status('Preparing ' + name + '…', '');
    var r = isDxf ? await buildDxf(region, SA.settings.dxfTin) : await buildLandXml(region);
    var blob = new Blob([r.text], { type: isDxf ? 'application/dxf' : 'application/xml' });
    kit.download(kit.fileBase(region) + '-planned.' + (isDxf ? 'dxf' : 'xml'), blob);
    kit.status(name + ' with planum: ' + (r.faces ? kit.num(r.faces) + ' triangles, ' : '') + kit.num(blob.size / 1e6, 1) + ' MB, EPSG:' + r.epsg +
      (r.leaves ? ' — slopes or planum reach beyond this area and are cut off there; a larger site around them holds the whole grading' : ''), r.leaves ? 'warn' : 'ok');
  }

  // ---- UI: Export tab and head of the site card ----

  SA.exportItems.push(function(region) {
    var sites = gradedSites(region);
    if (!sites.length) return null;
    var off = kit.isSurfaceModel(region.grid) || !!SA.job;
    return {
      group: 'planned',
      buttons: kit.exportBtn('planned-landxml', region, 'file-code', 'LandXML', 'Terrain of this area with all applied gradings as one LandXML TIN, e.g. for Civil 3D', off) +
        kit.exportBtn('planned-dxf', region, 'drafting-compass', 'DXF', 'Planned and existing contours, planum edge, slope edge and planned surface on separate layers, e.g. for AutoCAD', off),
      note: '<div class="sa-note">' + (sites.indexOf(region) >= 0
        ? 'Ends at this outline, without the slopes around it. To include them, export from a larger site around the planum.'
        : 'Includes ' + sites.map(function(s) { return kit.esc(s.name); }).join(', ') + '.') + '</div>'
    };
  });

  SA.siteBadges.push(function(region) {
    var n = region.grid ? gradedSites(region).filter(function(s) { return s !== region; }).length : 0;
    return n ? { text: 'with ' + n + (n === 1 ? ' planum' : ' planums') } : null;
  });

  document.addEventListener('click', function(e) {
    var b = e.target.closest && e.target.closest('[data-sa="planned-dxf"],[data-sa="planned-landxml"]');
    if (!b || b.disabled) return;
    var region = SA.sites.find(function(s) { return String(s.id) === b.dataset.site; });
    if (region) exportPlanned(region, b.dataset.sa.slice(8)).catch(function(err) { kit.status(err.message || String(err), 'error'); });
  });

  SA.exportPlanned = exportPlanned;
  SA.buildPlannedDxf = buildDxf;
  SA.buildPlannedLandXml = buildLandXml;

})();
