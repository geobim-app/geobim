/**
 * geoBIM.app
 * © 2026 Christof Lorenz
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// ===============================
// ROUTE ELEVATION VIEW
// Floating panel for the open route: gradient over the terrain, below it the
// mass curve, both along the same stations. Grade points are dragged here;
// volumes follow while dragging, route-design.js calculates once more when the
// point is released (it may need a wider strip of terrain). Overlapping
// vertical curves shrink while dragging and grow back if there is room again.
// The pointer shows the station on the map.
//
// Phones: view only. The panel shares the look of the elevation profile of the
// site analysis (sa-profile-…, sa-chart-… in site-analysis-styles.css).
// Needs route-design.js before it.
// ===============================
'use strict';

(function() {

  var RD = window.BimViewer && BimViewer.routeDesign;
  if (!RD || !RD.afterRender || !BimViewer.siteAnalysis) {
    console.warn('route-profile.js: route-design.js missing — no elevation view');
    return;
  }
  var GEO = ROUTE_GEOMETRY, EARTH = ROUTE_EARTHWORKS, num = BimViewer.siteAnalysis.exportKit.num, esc = BimViewer.siteAnalysis.exportKit.esc;

  var PAD = { left: 56, right: 14, top: 14 };
  var H_VIEW = 190, H_GAP = 26, H_MASS = 84, H_AXIS = 22;   // px, H_VIEW and H_MASS smaller on phones
  var MAX_POINTS = 1200;         // per drawn line
  var MIN_GAP = 5;               // m between grade points while dragging
  var LIVE_MS = 60;              // slower than this: volumes only on release

  var phone = window.matchMedia('(max-width: 720px)');
  var panel = null, shown = false, drag = null, frame = 0, lastMs = 0, chart = null;

  function byId(id) { return document.getElementById(id); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  // ===============================
  // PANEL
  // ===============================

  function createPanel() {
    panel = document.createElement('div');
    panel.className = 'sa-profile-panel rd-view';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Elevation view of the route');
    panel.innerHTML =
      '<div class="sa-profile-header"><i data-lucide="chart-line"></i><span class="sa-profile-title" id="rdViewTitle"></span>' +
      '<button type="button" class="modern-icon-btn" id="rdViewSection" title="Cross-section" aria-label="Cross-section"><i data-lucide="mountain"></i></button>' +
      '<button type="button" class="modern-icon-btn" id="rdViewClose" title="Close" aria-label="Close"><i data-lucide="x"></i></button></div>' +
      '<div class="sa-profile-stats" id="rdViewStats"></div>' +
      '<div class="sa-profile-chart" id="rdViewChart"></div>' +
      '<div class="sa-profile-readout" id="rdViewReadout"></div>';
    document.body.appendChild(panel);
    byId('rdViewClose').addEventListener('click', close);
    makeMovable(panel, panel.querySelector('.sa-profile-header'));
    byId('rdViewSection').addEventListener('click', function() { if (RD.toggleSection) RD.toggleSection(); });
    var holder = byId('rdViewChart');
    holder.addEventListener('pointerdown', onDown);
    holder.addEventListener('pointermove', function(e) { if (!drag) hover(e); });
    holder.addEventListener('pointerleave', function() { if (!drag) hideCursor(); });
    if (window.lucide) lucide.createIcons();
  }

  function makeMovable(box, head) {
    head.addEventListener('pointerdown', function(e) {
      if (e.target.closest('button, input')) return;
      var r = box.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
      head.setPointerCapture(e.pointerId);
      function move(ev) {
        box.style.left = clamp(ev.clientX - dx, 0, Math.max(0, window.innerWidth - r.width)) + 'px';
        box.style.top = clamp(ev.clientY - dy, 0, window.innerHeight - 40) + 'px';
        box.style.right = box.style.bottom = 'auto';
      }
      function up() {
        head.removeEventListener('pointermove', move);
        head.removeEventListener('pointerup', up);
        head.removeEventListener('pointercancel', up);
      }
      head.addEventListener('pointermove', move);
      head.addEventListener('pointerup', up);
      head.addEventListener('pointercancel', up);
    });
  }

  function open() {
    if (!panel) createPanel();
    shown = true;
    // the bottom sheet of the panel UI would cover it
    if (phone.matches && window.BimPanelsUI && BimPanelsUI.close) BimPanelsUI.close('route');
    render();
    RD.afterOpenView.forEach(function(fn) { fn(); });
  }

  function close() {
    shown = false;
    endDrag();
    hideCursor();
    if (panel) panel.classList.remove('visible');
  }

  // ===============================
  // CHART
  // ===============================

  var NS = 'http://www.w3.org/2000/svg';
  function el(name, attrs, parent, text) {
    var e = document.createElementNS(NS, name);
    Object.keys(attrs).forEach(function(k) { e.setAttribute(k, attrs[k]); });
    if (text !== undefined) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }

  function niceStep(span, target) {
    var raw = span / target, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
  }

  function path(pts) {
    return pts.map(function(p, i) { return (i ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join('');
  }

  // Points of the drawing: terrain, gradient and formation level on the axis,
  // mass curve. Without a valid gradient only the terrain.
  function series(route) {
    var line = EARTH.axisTerrain(route.terrain.grid, route.terrain.T), step = Math.max(1, Math.ceil(line.length / MAX_POINTS));
    var valid = route.profile && route.profile.ok, depth = EARTH.formationOffset(route.section, 0);
    var rows = [];
    line.forEach(function(p, i) {
      if (i % step && i !== line.length - 1) return;
      var z = valid ? GEO.gradientAt(route.profile, p.s).z : NaN;
      rows.push({ s: p.s, T: p.z, z: z, P: z + depth, mass: route.result ? route.result.slices[i].mass : NaN, at: route.result ? route.result.slices[i].s1 : p.s, built: route.result ? route.result.slices[i].structure : null });
    });
    return rows;
  }

  function range(values, least) {
    var lo = Infinity, hi = -Infinity;
    values.forEach(function(v) { if (isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); } });
    if (lo > hi) { lo = 0; hi = 0; }
    var pad = Math.max((hi - lo) * 0.08, (least - (hi - lo)) / 2, 0);
    return [lo - pad, hi + pad];
  }

  // Area between terrain and formation level: polygons where the difference
  // has one sign, with the crossing points in between
  function between(rows, sign, X, Y) {
    var d = '', top = [], base = [];
    function flush() {
      if (top.length > 1) d += path(top.concat(base.reverse())) + 'Z';
      top = []; base = [];
    }
    rows.forEach(function(r, i) {
      var f = r.built ? NaN : (r.T - r.P) * sign, prev = rows[i - 1];
      if (!isFinite(f)) { flush(); return; }
      var g = prev && !prev.built ? (prev.T - prev.P) * sign : NaN;
      if (isFinite(g) && f * g < 0) {
        var m = g / (g - f), x = X(prev.s + m * (r.s - prev.s)), y = Y(prev.T + m * (r.T - prev.T));
        top.push([x, y]); base.push([x, y]);
        if (f < 0) { flush(); return; }
      }
      if (f >= 0) { top.push([X(r.s), Y(r.T)]); base.push([X(r.s), Y(r.P)]); } else flush();
    });
    flush();
    return d;
  }

  function draw(route) {
    H_VIEW = phone.matches ? 140 : 190;
    H_MASS = phone.matches ? 64 : 84;
    var holder = byId('rdViewChart'), W = Math.max(300, holder.clientWidth - 16);
    var rows = series(route), a = route.axis, right = W - PAD.right;
    var yr = drag ? drag.range : range(rows.map(function(r) { return r.T; }).concat(rows.map(function(r) { return r.P; }), route.grade.map(function(p) { return p.z; })), 2);
    var mr = range(rows.map(function(r) { return r.mass; }).concat([0]), 1);
    var mTop = PAD.top + H_VIEW + H_GAP, H = mTop + H_MASS + H_AXIS;
    var sx = (right - PAD.left) / a.length, sy = H_VIEW / (yr[1] - yr[0]), sm = H_MASS / (mr[1] - mr[0]);
    function X(s) { return PAD.left + (s - a.start) * sx; }
    function Y(z) { return PAD.top + H_VIEW - (z - yr[0]) * sy; }
    function M(v) { return mTop + H_MASS - (v - mr[0]) * sm; }

    var svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, class: 'sa-profile-svg', role: 'img',
                          'aria-label': 'Gradient and terrain along the route, mass curve below. The values are in the tables of the Route panel.' });
    var clip = el('clipPath', { id: 'rdViewClip' }, el('defs', {}, svg));
    el('rect', { x: PAD.left, y: PAD.top, width: right - PAD.left, height: H_VIEW }, clip);
    var grid = el('g', { class: 'sa-chart-grid' }, svg), v, step;
    step = niceStep(yr[1] - yr[0], 4);
    for (v = Math.ceil(yr[0] / step) * step; v <= yr[1]; v += step) {
      el('line', { x1: PAD.left, x2: right, y1: Y(v), y2: Y(v) }, grid);
      el('text', { x: PAD.left - 6, y: Y(v) + 4, class: 'sa-chart-label sa-chart-label-y' }, svg, num(v, step < 1 ? 1 : 0));
    }
    step = niceStep(mr[1] - mr[0], 2);
    for (v = Math.ceil(mr[0] / step) * step; v <= mr[1]; v += step) {
      el('line', { x1: PAD.left, x2: right, y1: M(v), y2: M(v), class: Math.abs(v) < step / 2 ? 'rd-view-zero' : '' }, grid);
      el('text', { x: PAD.left - 6, y: M(v) + 4, class: 'sa-chart-label sa-chart-label-y' }, svg, num(Math.abs(v) < step / 2 ? 0 : v));
    }
    step = niceStep(a.length, 6);
    for (v = 0; v <= a.length + 1e-6; v += step) {
      el('line', { x1: X(a.start + v), x2: X(a.start + v), y1: PAD.top, y2: mTop + H_MASS }, grid);
      el('text', { x: X(a.start + v), y: H - 6, class: 'sa-chart-label sa-chart-label-x' }, svg, num(a.start + v) + (v ? '' : ' m'));
    }
    el('text', { x: PAD.left, y: mTop - 8, class: 'sa-chart-label' }, svg, 'Mass curve m³ (rising: cut, falling: fill; dashed: balanced stretch)');
    el('text', { x: right, y: PAD.top - 4, class: 'sa-chart-label sa-chart-note' }, svg, 'vertical ' + num(sy / sx, sy / sx < 10 ? 1 : 0) + '×');

    var plot = el('g', { 'clip-path': 'url(#rdViewClip)' }, svg);
    (route.result ? route.result.structures : []).forEach(function(b) {
      el('rect', { x: X(b.s0), y: PAD.top, width: X(b.s1) - X(b.s0), height: H_VIEW, class: 'rd-view-structure' }, plot);
      if (X(b.s1) - X(b.s0) > 34) el('text', { x: (X(b.s0) + X(b.s1)) / 2, y: PAD.top + H_VIEW - 6, class: 'sa-chart-label rd-view-structure-name' }, plot, b.type);
    });
    el('path', { d: between(rows, 1, X, Y), class: 'rd-view-cut' }, plot);
    el('path', { d: between(rows, -1, X, Y), class: 'rd-view-fill' }, plot);
    el('path', { d: path(rows.filter(function(r) { return isFinite(r.T); }).map(function(r) { return [X(r.s), Y(r.T)]; })), class: 'sa-chart-line sa-chart-line-existing' }, plot);
    el('path', { d: path(route.grade.map(function(p) { return [X(p.s), Y(p.z)]; })), class: 'rd-view-tangent' }, plot);
    if (route.profile && route.profile.ok) {
      el('path', { d: path([a.start].concat(rows.map(function(r) { return r.s; }), [a.end]).map(function(s) { return [X(s), Y(GEO.gradientAt(route.profile, s).z)]; })), class: 'sa-chart-line-graded' }, plot);
    }
    if (route.result) el('path', { d: path([[X(a.start), M(0)]].concat(rows.map(function(r) { return [X(r.at), M(r.mass)]; }))), class: 'rd-view-mass' }, svg);

    if (route.result) {
      // level at which earth balances, with the stations between which it moves
      var haul = EARTH.haul(route.result);
      haul.moves.forEach(function(m) {
        if (m.volume < Math.max(1, haul.moved * 0.01)) return;
        el('line', { x1: X(m.s0), x2: X(m.s1), y1: M(m.m0), y2: M(m.m0), class: 'rd-view-balance' }, svg);
        [m.s0, m.s1].forEach(function(s) { el('circle', { cx: X(s), cy: M(m.m0), r: 4, class: 'rd-view-balance-point' }, svg); });
      });
    }

    var cursor = el('line', { y1: PAD.top, y2: mTop + H_MASS, class: 'sa-chart-cursor hidden' }, svg);
    route.grade.forEach(function(p, i) {
      var inner = i > 0 && i < route.grade.length - 1;
      el('circle', { cx: X(p.s), cy: Y(p.z), r: 5, class: 'rd-view-point' + (drag && drag.index === i ? ' rd-on' : '') }, svg);
      if (!phone.matches) {
        el('circle', { cx: X(p.s), cy: Y(p.z), r: 14, class: 'rd-view-grab' + (inner ? '' : ' rd-ends'), 'data-grade': i }, svg);
      }
    });
    holder.replaceChildren(svg);
    chart = { route: route, rows: rows, svg: svg, cursor: cursor, W: W, range: yr, X: X,
              station: function(x) { return a.start + (x - PAD.left) / sx; }, height: function(y) { return yr[0] + (PAD.top + H_VIEW - y) / sy; } };
  }

  function stats(route) {
    var r = route.result;
    byId('rdViewTitle').textContent = route.name + ' — elevation view';
    byId('rdViewStats').innerHTML =
      (r ? '<span><b>' + num(r.cut) + ' m³</b> cut</span><span><b>' + num(r.fill) + ' m³</b> fill</span><span><b>' +
           num(Math.abs(r.cut * r.bulking - r.fill)) + ' m³</b> ' + (r.cut * r.bulking >= r.fill ? 'surplus' : 'missing') + '</span>' : '') +
      '<span class="sa-profile-legend"><span class="sa-key"></span>gradient <span class="sa-key sa-key-existing"></span>terrain ' +
      '<span class="sa-sw sa-sw-cut"></span>cut <span class="sa-sw sa-sw-fill"></span>fill</span>' +
      (route.error ? '<span class="sa-profile-source rd-error" role="alert">' + esc(route.error) + '</span>' : '');
  }

  // Runs after every change of the Route panel
  function render() {
    if (!shown || drag) return;
    var route = RD.current(), t = route && route.terrain;
    // a route that is being moved or sampled keeps its last picture
    if (route && route.job && chart && chart.route === route) return;
    var ready = !!(t && route.axis && route.axis.ok && route.grade.length > 1 && Math.abs(t.grid.axis.length - route.axis.length) < 1e-6);
    panel.classList.toggle('visible', !!route);
    if (!route) { hideCursor(); chart = null; return; }
    stats(route);
    if (!ready) { byId('rdViewChart').replaceChildren(); chart = null; readout(route.job ? 'Calculating…' : ''); return; }
    draw(route);
    hint();
  }

  function readout(text) { byId('rdViewReadout').textContent = text; }
  function hint() { readout(phone.matches ? 'Touch the chart to see the station on the map' : 'Drag the grade points; move over the chart to see the station on the map'); }

  // ===============================
  // POINTER
  // ===============================

  function local(e) {
    var r = chart.svg.getBoundingClientRect(), f = chart.W / r.width;
    return [(e.clientX - r.left) * f, (e.clientY - r.top) * f];
  }

  function hover(e) {
    if (!chart) return;
    var route = chart.route, s = chart.station(local(e)[0]);
    if (s < route.axis.start || s > route.axis.end) { hideCursor(); return; }
    var rows = chart.rows, lo = 0, hi = rows.length - 1;
    while (hi - lo > 1) { var m = (lo + hi) >> 1; if (rows[m].s < s) lo = m; else hi = m; }
    show(s - rows[lo].s < rows[hi].s - s ? rows[lo] : rows[hi]);
  }

  function show(row) {
    var route = chart.route, x = chart.X(row.s), dh = row.T - row.P;
    chart.cursor.setAttribute('x1', x);
    chart.cursor.setAttribute('x2', x);
    chart.cursor.classList.remove('hidden');
    readout('Station ' + num(row.s, 1) + ' m · terrain ' + num(row.T, 2) + ' m' +
      (isFinite(row.z) ? ' · gradient ' + num(row.z, 2) + ' m (' + num(GEO.gradientAt(route.profile, row.s).g * 100, 1) + ' %) · ' + (row.built ? row.built + ', ' + num(Math.abs(dh), 2) + ' m ' + (dh >= 0 ? 'below' : 'above') + ' the terrain' : (dh >= 0 ? 'cut ' : 'fill ') + num(Math.abs(dh), 2) + ' m to formation') : '') +
      (isFinite(row.mass) ? ' · mass curve ' + num(row.mass) + ' m³' : ''));
    station(route, row.s);
  }

  function station(route, s) {
    RD.markStation(route, s);
    RD.afterStation.forEach(function(fn) { fn(route, s); });
  }

  function hideCursor() {
    if (chart) { chart.cursor.classList.add('hidden'); RD.markStation(chart.route, null); }
    if (panel && shown) hint();
  }

  function onDown(e) {
    var grab = e.target.closest('[data-grade]');
    if (!grab || !chart || drag || e.button > 0 || chart.route.job) return;
    e.preventDefault();
    var route = chart.route, at = local(e), i = Number(grab.dataset.grade), p = route.grade[i];
    drag = {
      route: route, index: i, pointer: e.pointerId, moved: false, at: at, range: chart.range,
      from: route.grade.map(function(g) { return { s: g.s, z: g.z, h: g.h }; }),
      ds: p.s - chart.station(at[0]), dz: p.z - chart.height(at[1])
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  function onMove(e) {
    if (!drag || e.pointerId !== drag.pointer) return;
    drag.at = local(e);
    if (!frame) frame = requestAnimationFrame(follow);
  }

  // One step of dragging: ends move only up and down
  function follow() {
    frame = 0;
    if (!drag || !chart) return;
    var route = drag.route, i = drag.index, last = drag.from.length - 1, s = drag.from[i].s;
    if (i > 0 && i < last) s = Math.round(clamp(chart.station(drag.at[0]) + drag.ds, drag.from[i - 1].s + MIN_GAP, drag.from[i + 1].s - MIN_GAP) * 10) / 10;
    var z = Math.round(clamp(chart.height(drag.at[1]) + drag.dz, drag.range[0], drag.range[1]) * 100) / 100;
    if (!drag.moved && s === drag.from[i].s && z === drag.from[i].z) return;
    drag.moved = true;
    route.auto = false;
    route.grade = GEO.fitCurves(drag.from.map(function(p, j) { return j === i ? { s: s, z: z, h: p.h } : p; }));
    if (lastMs < LIVE_MS) {
      var t0 = performance.now();
      RD.preview(route);
      lastMs = performance.now() - t0;
    } else {
      route.profile = GEO.buildProfile(route.grade);
      route.result = null;
    }
    stats(route);
    draw(route);
    var g = route.profile.points[i], p = route.grade[i];
    readout('Station ' + num(p.s, 1) + ' m · height ' + num(p.z, 2) + ' m · grade ' +
      (i > 0 ? num(g.g1 * 100, 1) + ' %' : '') + (i > 0 && i < last ? ' / ' : '') + (i < last ? num(g.g2 * 100, 1) + ' %' : '') +
      (i > 0 && i < last ? ' · radius ' + num(p.h) + ' m' + (p.h < drag.from[i].h ? ' (reduced to fit)' : '') : ''));
    station(route, p.s);
  }

  function onUp(e) {
    if (!drag || e.pointerId !== drag.pointer) return;
    if (frame) { cancelAnimationFrame(frame); follow(); }
    endDrag();
  }

  function endDrag() {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    if (frame) { cancelAnimationFrame(frame); frame = 0; }
    var d = drag;
    drag = null;
    lastMs = 0;
    if (!d) return;
    RD.markStation(d.route, null);
    if (d.moved && RD.routes.indexOf(d.route) >= 0) RD.update(d.route);
  }

  // ===============================

  // For route-section-view.js
  RD.viewKit = { el: el, niceStep: niceStep, path: path, makeMovable: makeMovable };
  RD.afterStation = [];
  RD.afterOpenView = [];

  RD.afterRender.push(render);
  RD.openView = open;
  RD.closeView = close;
  document.addEventListener('click', function(e) {
    if (e.target.closest('[data-route="view"]')) open();
  });
  window.addEventListener('resize', function() { if (shown && !drag) render(); });

})();
