/**
 * geoBIM.app
 * © 2026 Christof Lorenz
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// ===============================
// SITE ANALYSIS: DXF EXPORT
// Existing terrain of a site as one DXF for plain AutoCAD (no Civil 3D):
//   SITE_BOUNDARY   outline, closed polyline at elevation 0
//   CONTOURS_MINOR  contours as 2D polylines at their elevation
//   CONTOURS_MAJOR  every 5th contour
//   CONTOURS_TEXT   heights on the major contours
//   TERRAIN_TIN     surface as 3DFACE (optional)
//   SITE_INFO       CRS, height datum, units, source
// Coordinates: UTM / ETRS89 in metres, as in the LandXML export.
//
// Format is DXF R12 (AC1009): every AutoCAD version reads it, and it needs no
// handles, classes or object dictionaries. R12 has no $INSUNITS and no field
// for a CRS, so both are written as text in the drawing.
//
// Load AFTER site-analysis.js: uses its SA.exportKit and SA.cardExtras.
// ===============================
'use strict';

(function() {

  var SA = window.BimViewer && BimViewer.siteAnalysis;
  if (!SA || !SA.exportKit || !SA.cardExtras) {
    console.warn('site-analysis-dxf.js: site-analysis.js missing — no DXF export');
    return;
  }
  var kit = SA.exportKit;

  var MAX_FACES = 50000;          // ≈ 10 MB; AutoCAD gets slow with many 3DFACEs
  var MAX_LABELS = 80;
  var LAYERS = [                  // name, AutoCAD colour index
    ['SITE_BOUNDARY', 4],
    ['CONTOURS_MINOR', 8],
    ['CONTOURS_MAJOR', 30],
    ['CONTOURS_TEXT', 30],
    ['TERRAIN_TIN', 94],
    ['SITE_INFO', 7]
  ];

  SA.settings.dxfTin = true;

  // ---- DXF writer ----

  function f3(n) { return n.toFixed(3); }

  // One line, ASCII only: other characters as \U+XXXX, which AutoCAD resolves
  function text(s) {
    return String(s).replace(/[\r\n]+/g, ' ').replace(/[^\x20-\x7e]/g, function(c) {
      return '\\U+' + ('000' + c.charCodeAt(0).toString(16).toUpperCase()).slice(-4);
    });
  }

  function polyline(out, layer, pts, closed, z) {
    out.push('0', 'POLYLINE', '8', layer, '66', '1', '10', '0.0', '20', '0.0', '30', f3(z), '70', closed ? '1' : '0');
    pts.forEach(function(p) { out.push('0', 'VERTEX', '8', layer, '10', f3(p[0]), '20', f3(p[1]), '30', f3(z)); });
    out.push('0', 'SEQEND', '8', layer);
  }

  // Every point at its own height
  function polyline3d(out, layer, pts, closed) {
    out.push('0', 'POLYLINE', '8', layer, '66', '1', '10', '0.0', '20', '0.0', '30', '0.0', '70', closed ? '9' : '8');
    pts.forEach(function(p) { out.push('0', 'VERTEX', '8', layer, '10', f3(p[0]), '20', f3(p[1]), '30', f3(p[2]), '70', '32'); });
    out.push('0', 'SEQEND', '8', layer);
  }

  // A triangle repeats its third corner as the fourth
  function face(out, layer, p) {
    out.push('0', '3DFACE', '8', layer);
    [p[0], p[1], p[2], p[2]].forEach(function(q, i) { out.push('1' + i, f3(q[0]), '2' + i, f3(q[1]), '3' + i, f3(q[2])); });
  }

  // CRLF as AutoCAD writes it
  function assemble(ext, layers, body) {
    return head(ext, layers).concat(['0', 'SECTION', '2', 'ENTITIES'], body, ['0', 'ENDSEC', '0', 'EOF', '']).join('\r\n');
  }

  // centred: middle of the text on p, else p is the left end of the baseline
  function label(out, layer, p, z, height, str, angle, centred) {
    out.push('0', 'TEXT', '8', layer, '10', f3(p[0]), '20', f3(p[1]), '30', f3(z), '40', f3(height), '1', text(str), '50', (angle || 0).toFixed(2));
    if (centred) out.push('72', '1', '11', f3(p[0]), '21', f3(p[1]), '31', f3(z), '73', '2');
  }

  function head(ext, layers) {
    var cx = (ext.minX + ext.maxX) / 2, cy = (ext.minY + ext.maxY) / 2;
    var w = ext.maxX - ext.minX, h = ext.maxY - ext.minY;
    var out = [
      '0', 'SECTION', '2', 'HEADER',
      '9', '$ACADVER', '1', 'AC1009',
      '9', '$EXTMIN', '10', f3(ext.minX), '20', f3(ext.minY), '30', f3(ext.minZ),
      '9', '$EXTMAX', '10', f3(ext.maxX), '20', f3(ext.maxY), '30', f3(ext.maxZ),
      '9', '$LIMMIN', '10', f3(ext.minX), '20', f3(ext.minY),
      '9', '$LIMMAX', '10', f3(ext.maxX), '20', f3(ext.maxY),
      '0', 'ENDSEC',
      '0', 'SECTION', '2', 'TABLES',
      // Opens zoomed to the site instead of at 0,0, millions of metres away
      '0', 'TABLE', '2', 'VPORT', '70', '1',
      '0', 'VPORT', '2', '*ACTIVE', '70', '0',
      '10', '0.0', '20', '0.0', '11', '1.0', '21', '1.0',
      '12', f3(cx), '22', f3(cy), '13', '0.0', '23', '0.0',
      '14', '10.0', '24', '10.0', '15', '10.0', '25', '10.0',
      '16', '0.0', '26', '0.0', '36', '1.0', '17', '0.0', '27', '0.0', '37', '0.0',
      '40', f3(Math.max(h, w / 1.6) * 1.1), '41', '1.6', '42', '50.0', '43', '0.0', '44', '0.0',
      '50', '0.0', '51', '0.0', '71', '0', '72', '100', '73', '1', '74', '1', '75', '0', '76', '0', '77', '0', '78', '0',
      '0', 'ENDTAB',
      '0', 'TABLE', '2', 'LTYPE', '70', '1',
      '0', 'LTYPE', '2', 'CONTINUOUS', '70', '0', '3', 'Solid line', '72', '65', '73', '0', '40', '0.0',
      '0', 'ENDTAB',
      '0', 'TABLE', '2', 'LAYER', '70', String(layers.length + 1),
      '0', 'LAYER', '2', '0', '70', '0', '62', '7', '6', 'CONTINUOUS'
    ];
    layers.forEach(function(l) { out.push('0', 'LAYER', '2', l[0], '70', '0', '62', String(l[1]), '6', 'CONTINUOUS'); });
    out.push('0', 'ENDTAB',
      '0', 'TABLE', '2', 'STYLE', '70', '1',
      '0', 'STYLE', '2', 'STANDARD', '70', '0', '40', '0.0', '41', '1.0', '50', '0.0', '71', '0', '42', '2.5', '3', 'txt', '4', '',
      '0', 'ENDTAB', '0', 'ENDSEC');
    return out;
  }

  // ---- Geometry ----

  // Every n-th grid row and column. Never finer than the source data (that
  // would only repeat interpolated heights), and at most MAX_FACES triangles.
  function tinStep(g) {
    var count = 0;
    for (var k = 0; k < g.need.length; k++) if (g.need[k] && isFinite(g.h[k])) count++;
    var step = Math.max(1, Math.round((g.pixelM || 0) / g.cell));
    while (2 * count / (step * step) > MAX_FACES) step++;
    return step;
  }

  // Triangles as [x, y, h] triples in local metres. A square with one corner
  // outside still gives one triangle, so the edge follows the site closer.
  function tin(g, step) {
    var tris = [];
    function at(i, j) {
      var k = j * g.nx + i;
      return i < g.nx && j < g.ny && g.need[k] && isFinite(g.h[k])
        ? [g.x0 + (i + 0.5) * g.cell, g.yTop - (j + 0.5) * g.cell, g.h[k]] : null;
    }
    for (var j = 0; j + step < g.ny; j += step) {
      for (var i = 0; i + step < g.nx; i += step) {
        var a = at(i, j), b = at(i + step, j), c = at(i, j + step), d = at(i + step, j + step);
        // counter-clockwise seen from above (row j + 1 is south)
        if (a && b && c && d) tris.push([a, c, b], [b, c, d]);
        else if (a && b && c) tris.push([a, c, b]);
        else if (b && c && d) tris.push([b, c, d]);
        else if (a && b && d) tris.push([a, d, b]);
        else if (a && c && d) tris.push([a, c, d]);
      }
    }
    return tris;
  }

  function length(pts) {
    var len = 0;
    for (var i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    return len;
  }

  // Point at a distance along a polyline, with the direction there
  function along(pts, rest) {
    var i;
    for (i = 1; i < pts.length; i++) {
      var dx = pts[i][0] - pts[i - 1][0], dy = pts[i][1] - pts[i - 1][1], l = Math.hypot(dx, dy);
      if (l > 0 && rest <= l) {
        var angle = Math.atan2(dy, dx) * 180 / Math.PI;
        if (angle > 90) angle -= 180; else if (angle <= -90) angle += 180;   // readable from below
        return { p: [pts[i - 1][0] + dx * rest / l, pts[i - 1][1] + dy * rest / l], angle: angle };
      }
      rest -= l;
    }
    return null;
  }

  // Site outline in UTM, extent of the drawing around it
  function outline(site, proj) {
    var st = site.grid.stats;
    var ext = { minX: Infinity, minY: Infinity, minZ: st.min, maxX: -Infinity, maxY: -Infinity, maxZ: st.max };
    var ring = site.local.map(function(p) { return proj.en(p[0], p[1]); });
    ring.forEach(function(p) {
      ext.minX = Math.min(ext.minX, p[0]); ext.maxX = Math.max(ext.maxX, p[0]);
      ext.minY = Math.min(ext.minY, p[1]); ext.maxY = Math.max(ext.maxY, p[1]);
    });
    return { ring: ring, ext: ext };
  }

  // 2.5 mm on paper at the scale where the site is about 30 cm wide
  function textHeight(site) { return Math.max(0.5, Math.min(25, Math.sqrt(site.area) / 120)); }

  // Contours on <prefix>_MINOR / _MAJOR, heights on <prefix>_TEXT
  function contourLines(body, site, proj, lines, prefix) {
    var majors = [], size = Math.sqrt(site.area), textH = textHeight(site), placed = [];
    lines.forEach(function(l) {
      var pts = l.pts.map(function(p) { var q = site.frame.toLocal(p[0], p[1]); return proj.en(q[0], q[1]); });
      var first = l.pts[0], last = l.pts[l.pts.length - 1];
      var closed = pts.length > 3 && first[0] === last[0] && first[1] === last[1];
      if (l.major) majors.push({ level: l.level, pts: pts, len: length(pts) });
      polyline(body, prefix + (l.major ? '_MAJOR' : '_MINOR'), closed ? pts.slice(0, -1) : pts, closed, l.level);
    });
    // Several places per line, so neighbouring lines on a slope get one too
    majors.sort(function(a, b) { return b.len - a.len; }).forEach(function(m) {
      if (placed.length >= MAX_LABELS || m.len < textH * 6) return;
      [0.5, 0.25, 0.75, 0.375, 0.625, 0.125, 0.875].some(function(part) {
        var at = along(m.pts, m.len * part);
        if (!at || placed.some(function(q) { return Math.hypot(q[0] - at.p[0], q[1] - at.p[1]) < size / 12; })) return false;
        placed.push(at.p);
        label(body, prefix + '_TEXT', at.p, m.level, textH, String(m.level), at.angle, true);
        return true;
      });
    });
  }

  // Text block below the site; extends the drawing's extent
  function infoBlock(body, site, ext, lines) {
    var textH = textHeight(site);
    lines.forEach(function(line, i) {
      label(body, 'SITE_INFO', [ext.minX, ext.minY - textH * (3 + i * 1.8)], 0, textH, line, 0, false);
    });
    ext.minY -= textH * (3 + lines.length * 1.8);
  }

  function credit(g) {
    return g.sourceKey === 'mapterhorn' ? 'Terrain (c) Mapterhorn and its sources (https://mapterhorn.com/attribution)' : g.source;
  }

  // ---- Export ----

  // { text, contours, faces, tinCell, epsg }
  async function build(site, withTin) {
    var g = site.grid, proj = await kit.utmProjector(site);
    var contours = kit.computeContours(site);
    var o = outline(site, proj), body = [];
    polyline(body, 'SITE_BOUNDARY', o.ring, true, 0);
    contourLines(body, site, proj, contours.lines, 'CONTOURS');

    var faces = 0, step = withTin ? tinStep(g) : 0;
    if (withTin) {
      tin(g, step).forEach(function(t) {
        face(body, 'TERRAIN_TIN', t.map(function(v) { var q = proj.en(v[0], v[1]); return [q[0], q[1], v[2]]; }));
        faces++;
      });
    }

    infoBlock(body, site, o.ext, [
      site.name + ' - existing terrain, geoBIM.app, ' + new Date().toISOString().slice(0, 10),
      'Coordinates: EPSG:' + proj.info.epsg + ' (' + proj.name + '), 1 drawing unit = 1 m',
      'Heights: ' + g.datum,
      'Contours every ' + contours.interval + ' m; grid ' + g.cell + ' m' + (g.pixelM ? ', source data about ' + g.pixelM.toFixed(1) + ' m' : '') +
        (withTin ? '; surface every ' + Number((step * g.cell).toFixed(2)) + ' m' : ''),
      credit(g),
      'Sampled terrain without breaklines, not an official survey.'
    ]);
    return { text: assemble(o.ext, LAYERS, body), contours: contours.lines.length, faces: faces, tinCell: step * g.cell, epsg: proj.info.epsg };
  }

  async function exportDxf(site) {
    var g = site.grid;
    if (!g) return;
    if (kit.isSurfaceModel(g)) { kit.status('Google 3D Tiles are a surface model, not a DGM — analyze with Mapterhorn for the DXF export', 'error'); return; }
    kit.status('Preparing DXF…', '');
    var r = await build(site, SA.settings.dxfTin);
    var blob = new Blob([r.text], { type: 'application/dxf' });
    kit.download(kit.fileBase(site) + '-terrain.dxf', blob);
    kit.status('DXF: ' + kit.num(r.contours) + ' contours' +
      (r.faces ? ', ' + kit.num(r.faces) + ' faces every ' + kit.num(r.tinCell, r.tinCell % 1 ? 1 : 0) + ' m' : '') +
      ', ' + kit.num(blob.size / 1e6, 1) + ' MB, EPSG:' + r.epsg, 'ok');
  }

  // ---- UI: row in the site card ----

  SA.cardExtras.push(function(site) {
    var surface = kit.isSurfaceModel(site.grid), off = surface || !!SA.job;
    return '<button type="button" class="modern-btn modern-btn-small sa-full" data-sa="terrain-dxf" data-site="' + site.id + '"' +
      (off ? ' disabled' : '') + ' title="' +
      (surface ? 'Google 3D Tiles are a surface model with buildings and trees — analyze with Mapterhorn to export a DGM'
               : 'Contours with heights, site outline and terrain surface on separate layers, UTM in metres, e.g. for AutoCAD') +
      '"><i data-lucide="drafting-compass"></i><span>Export terrain (DXF)</span></button>' +
      '<label class="sa-check"><input type="checkbox" data-sa-dxf-tin' + (SA.settings.dxfTin ? ' checked' : '') + (off ? ' disabled' : '') +
      '> DXF with terrain surface (3D faces)</label>';
  });

  document.addEventListener('click', function(e) {
    var b = e.target.closest && e.target.closest('[data-sa="terrain-dxf"]');
    if (!b || b.disabled) return;
    var site = SA.sites.find(function(s) { return String(s.id) === b.dataset.site; });
    if (site) exportDxf(site).catch(function(err) { kit.status(err.message || String(err), 'error'); });
  });

  document.addEventListener('change', function(e) {
    if (!e.target.matches || !e.target.matches('[data-sa-dxf-tin]')) return;
    SA.settings.dxfTin = e.target.checked;
    SA.render();   // the other site cards show the same setting
  });

  SA.exportDxf = exportDxf;
  SA.buildDxf = build;

  // For the other DXF export (site-analysis-planned.js)
  SA.dxfKit = { MAX_FACES: MAX_FACES, polyline: polyline, polyline3d: polyline3d, face: face, label: label, outline: outline,
                textHeight: textHeight, contourLines: contourLines, infoBlock: infoBlock, credit: credit, assemble: assemble };

})();
