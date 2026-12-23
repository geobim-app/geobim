/**
 * geoBIM.app
 * © 2026 Christof Lorenz
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// ===============================
// ROUTE CROSS-SECTION VIEW
// Floating panel with the cross-section of the open route at one station:
// terrain, formation level with slopes, pavement, areas of cut and fill, drawn
// at the same scale in both directions. Follows the pointer in the elevation
// view and stays at the last station; a station can also be typed in. The
// section is shown as a line on the map.
//
// Sections exist at the middle of the slices the volumes are calculated with
// (about every metre), so the areas are those of the volumes.
// Needs route-profile.js before it.
// ===============================
'use strict';

(function() {

  var RD = window.BimViewer && BimViewer.routeDesign, KIT = RD && RD.viewKit;
  if (!KIT) {
    console.warn('route-section-view.js: route-profile.js missing — no cross-section view');
    return;
  }
  var EARTH = ROUTE_EARTHWORKS, num = BimViewer.siteAnalysis.exportKit.num, el = KIT.el, path = KIT.path;

  var PAD = { left: 48, right: 12, top: 16, bottom: 22 };   // px
  var phone = window.matchMedia('(max-width: 720px)');
  var MARGIN = 3;                // m of terrain beyond the earthworks
  var STEP = 10;                 // m, buttons for the next station
  var MIN_HEIGHT = 860;          // px of window: below, the panel would cover the elevation view and starts closed

  var panel = null, shown = false, routeId = null, at = null, chart = null;

  function byId(id) { return document.getElementById(id); }

  function createPanel() {
    panel = document.createElement('div');
    panel.className = 'sa-profile-panel rd-section-view';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Cross-section of the route');
    panel.innerHTML =
      '<div class="sa-profile-header"><i data-lucide="mountain"></i><span class="sa-profile-title">Cross-section</span>' +
      '<button type="button" class="modern-icon-btn" id="rdSectionBack" title="Previous ' + STEP + ' m" aria-label="Previous ' + STEP + ' m"><i data-lucide="chevron-left"></i></button>' +
      '<input type="number" class="modern-input rd-station-input" id="rdSectionStation" step="' + STEP + '" aria-label="Station in m" title="Station in m">' +
      '<button type="button" class="modern-icon-btn" id="rdSectionNext" title="Next ' + STEP + ' m" aria-label="Next ' + STEP + ' m"><i data-lucide="chevron-right"></i></button>' +
      '<button type="button" class="modern-icon-btn" id="rdSectionClose" title="Close" aria-label="Close"><i data-lucide="x"></i></button></div>' +
      '<div class="sa-profile-stats" id="rdSectionStats"></div>' +
      '<div class="sa-profile-chart" id="rdSectionChart"></div>' +
      '<div class="sa-profile-readout" id="rdSectionReadout"></div>';
    document.body.appendChild(panel);
    KIT.makeMovable(panel, panel.querySelector('.sa-profile-header'));
    byId('rdSectionClose').addEventListener('click', close);
    byId('rdSectionBack').addEventListener('click', function() { step(-1); });
    byId('rdSectionNext').addEventListener('click', function() { step(1); });
    byId('rdSectionStation').addEventListener('change', function() {
      var v = parseFloat(this.value);
      if (isFinite(v)) at = v;
      render();
    });
    var holder = byId('rdSectionChart');
    holder.addEventListener('pointerdown', hover);
    holder.addEventListener('pointermove', hover);
    holder.addEventListener('pointerleave', function() { if (chart) { chart.cursor.classList.add('hidden'); summary(); } });
    if (window.lucide) lucide.createIcons();
  }

  // Next multiple of STEP
  function step(dir) {
    at = dir > 0 ? (Math.floor(at / STEP + 1e-6) + 1) * STEP : (Math.ceil(at / STEP - 1e-6) - 1) * STEP;
    render();
  }

  function open() {
    if (!panel) createPanel();
    shown = true;
    render();
  }

  function close() {
    shown = false;
    if (panel) panel.classList.remove('visible');
    RD.markSection(null);
  }

  function render() {
    if (!shown) return;
    var route = RD.current();
    // keep the last picture while terrain is sampled
    if (route && route.job && chart && routeId === route.id) return;
    panel.classList.toggle('visible', !!route);
    if (!route || !route.result) {
      byId('rdSectionChart').replaceChildren();
      byId('rdSectionStats').textContent = '';
      byId('rdSectionReadout').textContent = !route ? '' : route.job ? 'Calculating…' : 'No result';
      chart = null;
      RD.markSection(null);
      return;
    }
    if (routeId !== route.id || at === null) { routeId = route.id; at = route.axis.start + route.axis.length / 2; }
    at = Math.round(Math.max(route.axis.start, Math.min(route.axis.end, at)) * 10) / 10;
    var input = byId('rdSectionStation');
    if (document.activeElement !== input || parseFloat(input.value) !== at) input.value = at;
    draw(route, EARTH.sectionAt(route.terrain.grid, route.result, route.section, route.terrain.T, at));
  }

  // Closed outlines where terrain and design differ with the given sign
  function areas(pts, sign, X, Y) {
    var d = '', run = [];
    function flush() {
      if (run.length > 1) d += path(run.map(function(p) { return [X(p.q), Y(p.t)]; }).concat(run.slice().reverse().map(function(p) { return [X(p.q), Y(p.r)]; }))) + 'Z';
      run = [];
    }
    pts.forEach(function(p, i) {
      var a = pts[i - 1];
      if (!a || !((a.t - a.r + p.t - p.r) * sign > 1e-9)) { flush(); return; }
      if (!run.length) run.push(a);
      run.push(p);
    });
    flush();
    return d;
  }

  function draw(route, cs) {
    var holder = byId('rdSectionChart'), W = Math.max(280, holder.clientWidth - 16), wide = W - PAD.left - PAD.right, sec = EARTH.sectionFor(route.section, cs.s), H_PLOT = phone.matches ? 90 : 170;
    var pts = cs.pts.filter(function(p) { return isFinite(p.t); });
    var q0 = cs.qLeft - MARGIN, q1 = cs.qRight + MARGIN;
    var near = pts.filter(function(p) { return p.q >= q0 - 1 && p.q <= q1 + 1; });
    function surface(q) { return cs.z + EARTH.formationOffset(sec, q) + sec.pavement; }
    var zs = [cs.z];
    near.forEach(function(p) { zs.push(p.t + cs.topsoil, p.r); });
    var z0 = Math.min.apply(null, zs) - 0.5, z1 = Math.max.apply(null, zs) + 0.5;
    // one scale for both directions; the free direction shows more
    var f = Math.min(wide / (q1 - q0), H_PLOT / (z1 - z0)), midQ = (q0 + q1) / 2, midZ = (z0 + z1) / 2;
    q0 = midQ - wide / f / 2; q1 = midQ + wide / f / 2;
    z0 = midZ - H_PLOT / f / 2; z1 = midZ + H_PLOT / f / 2;
    function X(q) { return PAD.left + (q - q0) * f; }
    function Y(z) { return PAD.top + (z1 - z) * f; }

    var H = PAD.top + H_PLOT + PAD.bottom, bottom = PAD.top + H_PLOT;
    var svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, class: 'sa-profile-svg', role: 'img',
                          'aria-label': 'Cross-section at station ' + num(cs.s, 1) + ' m: cut ' + num(cs.cutArea, 1) + ' m², fill ' + num(cs.fillArea, 1) + ' m²' });
    var clip = el('clipPath', { id: 'rdSectionClip' }, el('defs', {}, svg));
    el('rect', { x: PAD.left, y: PAD.top, width: wide, height: H_PLOT }, clip);
    var grid = el('g', { class: 'sa-chart-grid' }, svg), v, stepZ = KIT.niceStep(z1 - z0, 4), stepQ = KIT.niceStep(q1 - q0, 6);
    for (v = Math.ceil(z0 / stepZ) * stepZ; v <= z1; v += stepZ) {
      el('line', { x1: PAD.left, x2: W - PAD.right, y1: Y(v), y2: Y(v) }, grid);
      el('text', { x: PAD.left - 6, y: Y(v) + 4, class: 'sa-chart-label sa-chart-label-y' }, svg, num(v, stepZ < 1 ? 1 : 0));
    }
    for (v = Math.ceil(q0 / stepQ) * stepQ; v <= q1; v += stepQ) {
      el('line', { x1: X(v), x2: X(v), y1: PAD.top, y2: bottom, class: Math.abs(v) < stepQ / 2 ? 'rd-view-zero' : '' }, grid);
      el('text', { x: X(v), y: H - 6, class: 'sa-chart-label sa-chart-label-x' }, svg, Math.abs(v) < stepQ / 2 ? 'axis' : num(Math.abs(v), stepQ < 1 ? 1 : 0));
    }
    el('text', { x: PAD.left, y: PAD.top - 5, class: 'sa-chart-label' }, svg, 'left');
    el('text', { x: W - PAD.right, y: PAD.top - 5, class: 'sa-chart-label sa-chart-note' }, svg, 'right');

    var plot = el('g', { 'clip-path': 'url(#rdSectionClip)' }, svg);
    el('path', { d: areas(cs.pts, 1, X, Y), class: 'rd-view-cut' }, plot);
    el('path', { d: areas(cs.pts, -1, X, Y), class: 'rd-view-fill' }, plot);
    // topsoil that is stripped
    if (cs.topsoil > 0) {
      var strip = pts.filter(function(p) { return p.q >= cs.qLeft - 1e-9 && p.q <= cs.qRight + 1e-9; });
      el('path', { d: path(strip.map(function(p) { return [X(p.q), Y(p.t + cs.topsoil)]; }).concat(strip.slice().reverse().map(function(p) { return [X(p.q), Y(p.t)]; }))) + 'Z', class: 'rd-section-topsoil' }, plot);
    }
    var stops = [-sec.left, 0, sec.right];
    var thick = cs.structure ? Math.max(sec.pavement, 0.3) : sec.pavement;
    if (thick > 0) {
      el('path', { d: path(stops.map(function(q) { return [X(q), Y(surface(q))]; }).concat(stops.slice().reverse().map(function(q) { return [X(q), Y(surface(q) - thick)]; }))) + 'Z', class: 'rd-section-pavement' }, plot);
    }
    // terrain, with gaps where there are no heights
    var d = '', gap = true;
    cs.pts.forEach(function(p) {
      if (!isFinite(p.t)) { gap = true; return; }
      d += (gap ? 'M' : 'L') + X(p.q).toFixed(1) + ',' + Y(p.t + cs.topsoil).toFixed(1);
      gap = false;
    });
    el('path', { d: d, class: 'sa-chart-line sa-chart-line-existing' }, plot);
    if (!cs.structure) el('path', { d: path(pts.filter(function(p) { return p.q >= cs.qLeft - 1e-9 && p.q <= cs.qRight + 1e-9; }).map(function(p) { return [X(p.q), Y(p.r)]; })), class: 'sa-chart-line-graded' }, plot);
    var cursor = el('line', { y1: PAD.top, y2: bottom, class: 'sa-chart-cursor hidden' }, svg);
    holder.replaceChildren(svg);

    chart = { cs: cs, svg: svg, cursor: cursor, W: W, X: X, q: function(x) { return q0 + (x - PAD.left) / f; }, q0: q0, q1: q1, pts: pts };
    byId('rdSectionStats').innerHTML =
      (cs.structure ? '<span><b>' + (cs.structure === 'bridge' ? 'Bridge' : 'Tunnel') + '</b>, no earthworks</span>' : '<span><b>' + num(cs.cutArea, 1) + ' m²</b> cut</span><span><b>' + num(cs.fillArea, 1) + ' m²</b> fill</span>') +
      '<span class="sa-profile-legend"><span class="sa-key"></span>formation <span class="sa-key sa-key-existing"></span>terrain' +
      (sec.pavement > 0 ? ' <span class="sa-sw rd-sw-pavement"></span>pavement' : '') + (cs.topsoil > 0 ? ' <span class="sa-sw rd-sw-topsoil"></span>topsoil' : '') + '</span>';
    summary();
    RD.markSection(route, cs);
  }

  function summary() {
    var cs = chart.cs;
    byId('rdSectionReadout').textContent = 'Station ' + num(cs.s, 1) + ' m · gradient ' + num(cs.z, 2) + ' m' + (cs.structure ? '' : ' · earthworks ' + num(-cs.qLeft, 1) + ' m left, ' + num(cs.qRight, 1) + ' m right') +
      (cs.clipped ? ' · cut off at the centre of the curve' : '') + (cs.missing ? ' · terrain heights missing' : '');
  }

  function hover(e) {
    if (!chart) return;
    var r = chart.svg.getBoundingClientRect(), q = chart.q((e.clientX - r.left) * chart.W / r.width), pts = chart.pts;
    if (q < chart.q0 || q > chart.q1 || !pts.length || q < pts[0].q || q > pts[pts.length - 1].q) { chart.cursor.classList.add('hidden'); summary(); return; }
    var i = 1;
    while (i < pts.length - 1 && pts[i].q < q) i++;
    var a = pts[i - 1], b = pts[i], m = b.q > a.q ? (q - a.q) / (b.q - a.q) : 0, t = a.t + m * (b.t - a.t), z = a.r + m * (b.r - a.r), dh = t - z;
    chart.cursor.setAttribute('x1', chart.X(q));
    chart.cursor.setAttribute('x2', chart.X(q));
    chart.cursor.classList.remove('hidden');
    byId('rdSectionReadout').textContent = num(Math.abs(q), 1) + ' m ' + (q < 0 ? 'left' : 'right') + ' · terrain ' + num(t + cs.topsoil, 2) + ' m' +
      (Math.abs(dh) > 0.005 ? ' · design ' + num(z, 2) + ' m · ' + (dh > 0 ? 'cut ' : 'fill ') + num(Math.abs(dh), 2) + ' m' : ' · unchanged');
  }

  // ===============================

  RD.afterRender.push(render);
  RD.afterStation.push(function(route, s) {
    if (!shown) return;
    routeId = route.id;
    at = s;
    render();
  });
  RD.openSection = open;
  RD.closeSection = close;
  RD.toggleSection = function() { if (shown) close(); else open(); };
  // opens together with the elevation view where there is room for both
  RD.afterOpenView.push(function() { if (!panel && window.innerWidth > 720 && window.innerHeight >= MIN_HEIGHT) open(); });
  window.addEventListener('resize', render);

})();
