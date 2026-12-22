/**
 * geoBIM.app
 * © 2026 Christof Lorenz
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// ===============================
// SITE ANALYSIS: PLOT BOUNDARY CHECK
// A site can be marked as plot boundary (site.plot, saved with scenes). Every
// grading is then checked against it: where do planum or slopes leave the
// plot, how far and over what area. Several marked sites count together, as
// for a project on neighbouring plots.
//
// Works on the grading grid, so the result is as fine as its cells. A cell
// counts when the grading changes it (same rule as the slope edge line) and
// its centre lies more than TOLERANCE outside.
//
// Load AFTER site-analysis.js: uses SA.exportKit and the hooks
// siteOptions, gradingInfo, siteBadges and beforeRender.
// ===============================
'use strict';

(function() {

  var SA = window.BimViewer && BimViewer.siteAnalysis;
  if (!SA || !SA.exportKit || !SA.siteOptions || !SA.beforeRender) {
    console.warn('site-analysis-plot.js: site-analysis.js missing — no plot boundary check');
    return;
  }
  var kit = SA.exportKit;

  var TOLERANCE = 0.1;            // m
  var MAX_ROWS = 5;
  var DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

  var checks = new Map();         // grading grid → { key, result, entity }

  // ---- Geometry ----

  // Nearest point on the outline: { d, x, y, inside }
  function toOutline(x, y, ring) {
    var best = { d: Infinity, x: x, y: y, inside: false };
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var ax = ring[j][0], ay = ring[j][1], bx = ring[i][0], by = ring[i][1];
      if ((by > y) !== (ay > y) && x < (ax - bx) * (y - by) / (ay - by) + bx) best.inside = !best.inside;
      var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      var u = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
      var d = Math.hypot(x - ax - u * dx, y - ay - u * dy);
      if (d < best.d) { best.d = d; best.x = ax + u * dx; best.y = ay + u * dy; }
    }
    return best;
  }

  // unit: gradingUnit of site-analysis.js; plots: sites marked as plot.
  // { area, planumArea, cut, fill, max, clearance, regions, mask, changed }
  function check(unit, plots) {
    var gg = unit.gg, n = gg.T.length, a = gg.cell * gg.cell;
    var over = new Float32Array(n), dir = new Uint8Array(n);
    var res = { area: 0, planumArea: 0, cut: 0, fill: 0, max: 0, clearance: Infinity, changed: 0, regions: [], mask: over };
    for (var k = 0; k < n; k++) {
      if (!unit.inBand(k)) continue;
      var diff = gg.T[k] - unit.R(k), planum = unit.planum(k);
      if (Math.abs(diff) <= kit.CUT_EPS && !planum) continue;
      res.changed++;
      var i = k % gg.nx, j = (k - i) / gg.nx;
      var deg = unit.site.frame.toDeg(gg.x0 + (i + 0.5) * gg.cell, gg.yTop - (j + 0.5) * gg.cell);
      var out = null, within = -1;
      for (var p = 0; p < plots.length; p++) {
        var loc = plots[p].frame.toLocal(deg[0], deg[1]), o = toOutline(loc[0], loc[1], plots[p].local);
        if (o.inside) within = Math.max(within, o.d);
        else if (!out || o.d < out.d) out = { d: o.d, dx: loc[0] - o.x, dy: loc[1] - o.y };
      }
      if (within >= 0) { res.clearance = Math.min(res.clearance, within); continue; }
      if (out.d <= TOLERANCE) { res.clearance = 0; continue; }
      over[k] = out.d;
      dir[k] = (Math.round(Math.atan2(out.dx, out.dy) / (Math.PI / 4)) + 8) % 8;
      res.area += a;
      if (planum) res.planumArea += a;
      if (diff > 0) res.cut += diff * a; else res.fill -= diff * a;
      if (out.d > res.max) res.max = out.d;
    }
    // Between adjoining plots the shared edge is no boundary: no distance then
    if (plots.length > 1 || !isFinite(res.clearance)) res.clearance = null;
    // Connected places (8 neighbours), widest overrun first
    var seen = new Uint8Array(n);
    for (k = 0; k < n; k++) {
      if (!over[k] || seen[k]) continue;
      var stack = [k], reg = { area: 0, max: 0, at: k };
      seen[k] = 1;
      while (stack.length) {
        var c = stack.pop(), ci = c % gg.nx, cj = (c - ci) / gg.nx;
        reg.area += a;
        if (over[c] > reg.max) { reg.max = over[c]; reg.at = c; }
        for (var dj = -1; dj <= 1; dj++) for (var di = -1; di <= 1; di++) {
          var ii = ci + di, jj = cj + dj, m = jj * gg.nx + ii;
          if (ii < 0 || jj < 0 || ii >= gg.nx || jj >= gg.ny || !over[m] || seen[m]) continue;
          seen[m] = 1;
          stack.push(m);
        }
      }
      var ri = reg.at % gg.nx, rj = (reg.at - ri) / gg.nx;
      reg.deg = unit.site.frame.toDeg(gg.x0 + (ri + 0.5) * gg.cell, gg.yTop - (rj + 0.5) * gg.cell);
      reg.height = gg.T[reg.at];
      reg.side = DIRS[dir[reg.at]];
      res.regions.push(reg);
    }
    res.regions.sort(function(p, q) { return q.max - p.max; });
    return res;
  }

  // ---- State and map ----

  function plots() { return SA.sites.filter(function(s) { return s.plot; }); }

  function graded(site) { return !!(site.grading && site.grading.grid && site.grading.result); }

  function drop(gg) {
    var c = checks.get(gg);
    if (c && c.entity) kit.ds().entities.remove(c.entity);
    checks.delete(gg);
  }

  function draw(unit, res) {
    if (!res.area) return null;
    var gg = unit.gg, hex = kit.cssVar('--sa-overrun', '#ff1f6b');
    var c = kit.rgb(hex);
    var canvas = kit.rasterCanvas({ nx: gg.nx, ny: gg.ny, h: gg.T, inside: res.mask }, function() { return [c[0], c[1], c[2], 190]; });
    return kit.ds().entities.add({
      rectangle: {
        coordinates: Cesium.Rectangle.fromDegrees(gg.west, gg.south, gg.east, gg.north),
        material: new Cesium.ImageMaterialProperty({ image: canvas, transparent: true }),
        classificationType: Cesium.ClassificationType.BOTH
      }
    });
  }

  // Result for a graded site; terraces of one group share the grid and result
  function resultFor(site) {
    var list = plots();
    if (!list.length || !graded(site)) return null;
    var u = kit.gradingUnit(site), c = checks.get(u.gg);
    return c ? c.result : null;
  }

  // Outline of a plot in its own colour, dash-dotted as on a site plan
  function styleOutline(site) {
    var on = !!site.plot;
    if (!!site._plotStyled === on) return;
    site._plotStyled = on;
    site.entities[0].polyline.material = on
      ? new Cesium.PolylineDashMaterialProperty({ color: kit.cesiumColor('--sa-plot', '#e879f9'), dashLength: 24, dashPattern: 0xFF18 })
      : new Cesium.ColorMaterialProperty(kit.cesiumColor('--brand-teal', '#2ECFB0'));
  }

  // Runs before every render of the site list, that is after every change of
  // a grading, a site or a mark; recomputes only what changed
  function refresh() {
    SA.sites.forEach(styleOutline);
    var list = plots(), live = new Set();
    if (list.length) SA.sites.filter(graded).forEach(function(site) {
      var u = kit.gradingUnit(site);
      if (live.has(u.gg)) return;
      live.add(u.gg);
      var key = [u.t, u.cut, u.fill, u.gg.offKey, list.map(function(s) { return s.id; }).join(',')].join('|');
      var old = checks.get(u.gg);
      if (old && old.key === key) return;
      drop(u.gg);
      var res = check(u, list);
      checks.set(u.gg, { key: key, result: res, entity: draw(u, res) });
    });
    Array.from(checks.keys()).forEach(function(gg) { if (!live.has(gg)) drop(gg); });
  }

  // ---- UI ----

  function resultHtml(site, r) {
    var num = kit.num;
    if (!r.area) {
      return '<div class="sa-plot-ok"><i data-lucide="circle-check"></i><span>Grading stays inside the plot' +
        (r.clearance === null ? '' : r.clearance < 0.5 ? ', right up to the boundary' : ', about ' + num(r.clearance, 1) + ' m from the boundary') + '</span></div>';
    }
    var html = '<div class="sa-plot-over"><i data-lucide="triangle-alert"></i><span>Grading crosses the plot boundary by up to <b>' +
      num(r.max, 1) + ' m</b>, <b>' + num(r.area) + ' m²</b> outside (cut ' + num(r.cut) + ' m³, fill ' + num(r.fill) + ' m³)' +
      (r.planumArea ? '. The planum itself is outside on ' + num(r.planumArea) + ' m²' : '') + '</span></div>' +
      '<table class="sa-table"><thead><tr><th>Side</th><th>Up to m</th><th>Area m²</th><th></th></tr></thead><tbody>';
    r.regions.slice(0, MAX_ROWS).forEach(function(reg, i) {
      html += '<tr><td>' + reg.side + '</td><td>' + num(reg.max, 1) + '</td><td>' + num(reg.area) + '</td><td>' +
        kit.iconBtn('plot-region', site, String(i), 'crosshair', 'Fly to the widest point, side ' + reg.side) + '</td></tr>';
    });
    html += '</tbody></table>';
    if (r.regions.length > MAX_ROWS) html += '<div class="sa-note">' + (r.regions.length - MAX_ROWS) + ' smaller places, see the map</div>';
    return html;
  }

  SA.beforeRender.push(refresh);

  SA.siteOptions.push(function(site) {
    return '<label class="sa-check" title="Mark the site as plot: the grading of every site is checked against this outline">' +
      '<input type="checkbox" data-sa-plot data-site="' + site.id + '"' + (site.plot ? ' checked' : '') + '> Plot boundary</label>';
  });

  SA.gradingInfo.push(function(site) {
    var r = resultFor(site);
    return r ? resultHtml(site, r) : '';
  });

  SA.siteBadges.push(function(site) {
    var r = resultFor(site);
    if (r && r.area) return { text: 'Grading crosses the plot boundary by up to ' + kit.num(r.max, 1) + ' m', alert: true };
    return site.plot ? { text: 'plot boundary' } : null;
  });

  function siteOf(el) { return SA.sites.find(function(s) { return String(s.id) === el.dataset.site; }); }

  document.addEventListener('change', function(e) {
    if (!e.target.matches || !e.target.matches('[data-sa-plot]')) return;
    var site = siteOf(e.target);
    if (!site) return;
    site.plot = e.target.checked;
    SA.render();
    BimViewer.viewer.scene.requestRender();
  });

  document.addEventListener('click', function(e) {
    var b = e.target.closest && e.target.closest('[data-sa="plot-region"]');
    var site = b && siteOf(b), r = site && resultFor(site), reg = r && r.regions[Number(b.dataset.layer)];
    if (!reg) return;
    var p = site.frame.toLocal(reg.deg[0], reg.deg[1]);
    kit.flyToLocal(site, p[0], p[1], Math.max(15, reg.max * 2), reg.height);
  });

  // For checks with synthetic grids
  SA.plotCheck = check;

})();
