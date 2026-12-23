/**
 * geoBIM.app
 * © 2026 Christof Lorenz
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */


// ===============================
// ROUTE OPTIMISATION: PANEL
// Block "Optimise" in the tab Earthworks (route-design.js). Loads the terrain
// of a strip around the route once, runs the search of route-optimize.js in
// short pieces so that the map stays usable, and puts the result into the
// route. What counts in the end is the normal calculation with fresh terrain
// heights: if that is not cheaper, the route stays as it was.
// ===============================
'use strict';

(function() {
  if (!window.BimViewer) return;
  var RD = BimViewer.routeDesign, SA = BimViewer.siteAnalysis;
  if (!RD || !RD.fields || !SA || !SA.exportKit || typeof ROUTE_OPTIMIZE === 'undefined') {
    console.warn('route-optimize-ui.js: route modules missing — no optimisation');
    return;
  }
  var kit = SA.exportKit, num = kit.num, GEO = ROUTE_GEOMETRY;

  // Starting values, all editable. The prices are round figures to begin with,
  // not taken from a price list
  var START = { change: 'grade', shift: 10, minCurve: 500, minRadius: 0, cut: 8, fill: 6, away: 15, bring: 20, road: 100,
                bridge: 12000, tunnel: 30000, each: 50000, bridgeFrom: 5, tunnelFrom: 10, structures: false, cross: false, avoid: true };
  var LIMITS = { shift: [0.5, 100], minCurve: [10, 20000], minRadius: [0, 500], cut: [0, 10000], fill: [0, 10000], away: [0, 10000], bring: [0, 10000], road: [0, 100000],
                 bridge: [0, 1000000], tunnel: [0, 1000000], each: [0, 10000000], bridgeFrom: [2, 50], tunnelFrom: [3, 100] };
  var SWITCHES = ['structures', 'cross', 'avoid'];
  var CHANGES = [['grade', 'Gradient only'], ['radii', '+ radii'], ['points', '+ radii, points']];
  var MAX_LENGTH = 5000, MAX_CELLS = 250000, CELL = 2;     // m, points, m
  var PIECE_MS = 25;

  var checked = new WeakSet(), running = null;     // running: { route, job }

  // Settings of a route; what a stored scene brings along is checked first
  function settings(route) {
    var o = route.optimize;
    if (o && checked.has(o)) return o;
    var s = Object.assign({}, START);
    Object.keys(LIMITS).forEach(function(k) { var v = o && o[k]; if (typeof v === 'number' && v >= LIMITS[k][0] && v <= LIMITS[k][1]) s[k] = v; });
    SWITCHES.forEach(function(k) { if (o && typeof o[k] === 'boolean') s[k] = o[k]; });
    if (o && CHANGES.some(function(c) { return c[0] === o.change; })) s.change = o.change;
    checked.add(s);
    return (route.optimize = s);
  }

  Object.keys(LIMITS).forEach(function(k) {
    RD.fields['opt-' + k] = { min: LIMITS[k][0], max: LIMITS[k][1], design: true, set: function(route, v) { settings(route)[k] = v; } };
  });

  function stateKey(route) {
    return JSON.stringify([route.points.map(function(p) { return [p.x, p.y, p.r]; }), route.grade.map(function(g) { return [g.s, g.z, g.h]; }), route.section, route.source, route.areas.length]);
  }

  // What the comparison shows
  function figures(route) {
    var a = route.axis, radii = a.elements.filter(function(e) { return e.k0; }).map(function(e) { return 1 / Math.abs(e.k0); }), ps = route.profile.points;
    var out = { cut: route.result.cut, fill: route.result.fill, length: a.length, radius: radii.length ? Math.min.apply(null, radii) : null, steep: 0, curve: Infinity, structures: route.result.structures, inside: inside(route) };
    ps.forEach(function(p, i) {
      if (i + 1 < ps.length) out.steep = Math.max(out.steep, Math.abs(p.g2));
      if (p.type && Math.abs(p.g2 - p.g1) > 0.001) out.curve = Math.min(out.curve, p.h);
    });
    return out;
  }
  function cost(f, route) { return ROUTE_OPTIMIZE.costOf(f.cut, f.fill, f.length, route.bulking, settings(route)) + ROUTE_OPTIMIZE.structureCost(f.structures, settings(route)); }
  function metres(f, type) { return f.structures.reduce(function(sum, b) { return b.type === type ? sum + b.s1 - b.s0 : sum; }, 0); }
  // Metres of the route in its no-go areas
  function inside(route) {
    var s = settings(route);
    if (!route.areas.length || !s.avoid || typeof ROUTE_SEARCH === 'undefined') return 0;
    var r = ROUTE_OPTIMIZE.corridor(route.axis, 20, CELL, MAX_CELLS), far = route.result.slices.reduce(function(m, sl) { return Math.max(m, -sl.qLeft, sl.qRight); }, 0);
    if (far > 20) r = ROUTE_OPTIMIZE.corridor(route.axis, far, CELL, MAX_CELLS);
    var blocked = ROUTE_SEARCH.mask(r, route.areas);
    return !blocked ? 0 : route.result.slices.reduce(function(sum, sl) {
      var hit = sl.structure ? !s.cross && ROUTE_OPTIMIZE.touchesRoad(blocked, sl) : ROUTE_OPTIMIZE.touches(blocked, sl);
      return hit ? sum + sl.s1 - sl.s0 : sum;
    }, 0);
  }
  var INSIDE = 5;                // m, less comes from the raster of the areas
  function keepsRules(f, route) { return f.inside <= INSIDE && f.steep <= route.maxGrade + 0.0005 && f.curve >= settings(route).minCurve * 0.98; }

  function snapshot(route) {
    return { points: route.points.map(function(p) { return Object.assign({}, p); }), grade: route.grade.map(function(g) { return Object.assign({}, g); }), auto: route.auto, structures: JSON.parse(JSON.stringify(route.section.structures)), figures: figures(route) };
  }
  function restore(route, snap) {
    route.points = snap.points.map(function(p) { return Object.assign({}, p); });
    route.grade = snap.grade.map(function(g) { return Object.assign({}, g); });
    route.auto = snap.auto;
    route.section.structures = JSON.parse(JSON.stringify(snap.structures));
    return RD.changedAxis(route);
  }

  // Terrain of the strip in which variants may lie, and what is blocked there,
  // as functions (x, y)
  async function terrainAround(route, s, band, job) {
    var sec = route.section, edge = sec.parts.reduce(function(m, p) { return Math.max(m, p.left, p.right); }, Math.max(sec.left, sec.right)) + Math.max(ROUTE_EARTHWORKS.ditchWidth(sec, 'left'), ROUTE_EARTHWORKS.ditchWidth(sec, 'right'));
    var half = edge + band + (s.change === 'grade' ? 0 : 15) + (s.change === 'points' ? s.shift : 0);
    var r = ROUTE_OPTIMIZE.corridor(route.axis, half, CELL, MAX_CELLS);
    var x = r.index.map(function(k) { return r.x0 + (k % r.nx) * r.cell; }), y = r.index.map(function(k) { return r.y0 + Math.floor(k / r.nx) * r.cell; });
    var res = await RD.heightsAt(route, x, y, job);
    r.h = new Float64Array(r.nx * r.ny).fill(NaN);
    r.index.forEach(function(k, i) { r.h[k] = res.heights[i]; });
    return { terrain: function(px, py) { return ROUTE_OPTIMIZE.rasterAt(r, px, py); }, blocked: s.avoid && route.areas.length ? ROUTE_SEARCH.mask(r, route.areas) : null };
  }

  async function optimise(route) {
    if (running || route.job || !route.result) return;
    var s = settings(route), minRadius = null, snap = snapshot(route);
    if (route.axis.length > MAX_LENGTH) { RD.status('Optimising works up to ' + MAX_LENGTH / 1000 + ' km', 'error'); return; }
    var job = RD.newJob(route), mine = running = { route: route, job: job };
    RD.render();
    try {
      if (s.change !== 'grade') {
        minRadius = GEO.suggestRadii(route.points, Object.assign({ crossfall: route.section.crossfall, crossfallType: route.section.crossfallType }, route.design)).map(function(p) { return Math.max(p ? p.min : 0, s.minRadius); });
      }
      var band = s.structures ? Math.max(route.band, ROUTE_OPTIMIZE.bandFor(route.section, s, s)) : route.band, around = await terrainAround(route, s, band, job);
      if (job.cancelled) return;
      var problem = {
        points: snap.points, grade: snap.grade, start: route.axis.start, section: route.section, bulking: route.bulking, band: band,
        terrain: around.terrain, blocked: around.blocked, cross: s.cross, structures: s.structures ? { bridgeFrom: s.bridgeFrom, tunnelFrom: s.tunnelFrom } : null, maxGrade: route.maxGrade, minCurve: s.minCurve, minRadius: minRadius,
        radii: s.change !== 'grade', shift: s.change === 'points' ? s.shift : 0, prices: Object.assign({}, s)
      };
      var search = ROUTE_OPTIMIZE.create(problem), told = 0;
      for (var more = true; more;) {
        for (var t = performance.now(); more && performance.now() - t < PIECE_MS;) more = search.step();
        if (performance.now() - told > 250 && search.best) {
          told = performance.now();
          var part = 1 - search.best.cost / search.first.cost;
          RD.status('Optimising: ' + num(search.tried) + ' variants' + (part > 0.0005 ? ', ' + num(part * 100, 1) + ' % cheaper' : ''));
        }
        await new Promise(function(done) { setTimeout(done, 0); });
        if (job.cancelled) return;
      }
      var best = ROUTE_OPTIMIZE.tidy(search.best, problem), fine = s.structures && ROUTE_OPTIMIZE.measure(best, problem, { ds: Math.max(1, route.axis.length / 2000), dq: 1, band: band });
      running = null;
      route.points = best.points.map(function(p, i) { return Object.assign({}, snap.points[i], p); });
      route.grade = best.grade.map(function(g) { return Object.assign({}, g); });
      route.auto = false;
      if (fine) route.section.structures = fine.section.structures;
      var key = stateKey(route);
      await RD.changedAxis(route);
      if (route.job || key !== stateKey(route) || RD.routes.indexOf(route) < 0) return;      // changed meanwhile
      var after = route.result && figures(route), was = cost(snap.figures, route), is = after ? cost(after, route) : Infinity;
      var worse = after && after.inside > Math.max(INSIDE, snap.figures.inside);
      var solved = after && !keepsRules(snap.figures, route) && keepsRules(after, route);
      if (!worse && (is < was * 0.999 || solved)) {
        route.optimized = { before: snap, after: after, key: stateKey(route) };
        RD.render();
        RD.status(is < was ? 'Cost ' + num((1 - is / was) * 100, 1) + ' % lower with these prices' : 'Keeps the limits now, but costs ' + num((is / was - 1) * 100, 1) + ' % more', is < was ? 'ok' : '');
      } else {
        await restore(route, snap);
        RD.status('Nothing cheaper found with these prices and limits', '');
      }
    } catch (e) {
      if (job.cancelled) return;
      console.error('Route optimisation:', e);
      route.job = null;
      RD.status(e.message, 'error');
    } finally {
      if (running === mine) {
        running = null;
        RD.render();
      }
    }
  }

  function cancel() {
    if (!running) return;
    var route = running.route;
    running.job.cancelled = true;
    if (route.job === running.job) route.job = null;
    running = null;
    RD.status('Cancelled, nothing changed');
    RD.render();
  }

  // ---- block in the panel ----

  function button(action, icon, label, title, off) {
    return '<button type="button" class="modern-btn modern-btn-secondary" data-route-optimize="' + action + '" title="' + title + '"' + (off ? ' disabled' : '') + '><i data-lucide="' + icon + '"></i><span>' + label + '</span></button>';
  }

  function comparison(route) {
    var o = route.optimized;
    if (!o || o.key !== stateKey(route)) return '';
    var a = o.before.figures, b = o.after;
    function net(f) { var n = f.cut * route.bulking - f.fill; return Math.abs(n) < 0.5 ? '0' : num(Math.abs(n)) + (n > 0 ? ' over' : ' missing'); }
    var rows = [['Cost €', num(cost(a, route)), num(cost(b, route))], ['Cut m³', num(a.cut), num(b.cut)], ['Fill m³', num(a.fill), num(b.fill)], ['Balance m³', net(a), net(b)],
      ['Length m', num(a.length, 1), num(b.length, 1)], ['Largest grade %', num(a.steep * 100, 1), num(b.steep * 100, 1)]];
    [['bridge', 'Bridges m'], ['tunnel', 'Tunnels m']].forEach(function(t) { if (metres(a, t[0]) || metres(b, t[0])) rows.push([t[1], num(metres(a, t[0])), num(metres(b, t[0]))]); });
    if (a.inside > INSIDE || b.inside > INSIDE) rows.push(['In no-go areas m', num(a.inside), num(b.inside)]);
    if (a.radius && b.radius) rows.push(['Smallest radius m', num(a.radius, 1), num(b.radius, 1)]);
    return '<table class="rd-table rd-compare"><thead><tr><th></th><th>Before</th><th>Now</th></tr></thead><tbody>' +
      rows.map(function(r) { return '<tr><td>' + r[0] + '</td><td>' + r[1] + '</td><td>' + r[2] + '</td></tr>'; }).join('') + '</tbody></table>';
  }

  RD.earthworksExtra = function(route) {
    var s = settings(route), busy = running && running.route === route, table = comparison(route), built = s.structures || route.section.structures.length > 0, n = route.areas.length;
    function check(key, label) { return '<label class="rd-finder-check"><input type="checkbox" data-route-optimize-switch="' + key + '"' + (s[key] ? ' checked' : '') + (busy ? ' disabled' : '') + '><span>' + label + '</span></label>'; }
    return '<div class="rd-parts-title">Optimise</div>' +
      '<label class="rd-field"><span>May change</span><select class="modern-select" data-route-optimize-change' + (busy ? ' disabled' : '') + '>' +
      CHANGES.map(function(c) { return '<option value="' + c[0] + '"' + (c[0] === s.change ? ' selected' : '') + '>' + c[1] + '</option>'; }).join('') + '</select></label>' +
      (s.change === 'points' ? RD.field('Points move by up to m', 'opt-shift', s.shift, 1, 1) : '') +
      (s.change === 'grade' ? '' : RD.field('Smallest radius m', 'opt-minRadius', s.minRadius, 0, 5)) +
      RD.field('Smallest vertical curve m', 'opt-minCurve', s.minCurve, 0, 50) +
      (n ? check('avoid', 'Keep out of the ' + (n === 1 ? 'no-go area' : n + ' no-go areas')) : '') +
      check('structures', 'Bridges and tunnels where cheaper') +
      (s.structures ? RD.field('Bridge from m above terrain', 'opt-bridgeFrom', s.bridgeFrom, 1, 1) + RD.field('Tunnel from m below terrain', 'opt-tunnelFrom', s.tunnelFrom, 1, 1) : '') +
      (built && n && s.avoid ? check('cross', 'They may cross no-go areas') : '') +
      '<details class="rd-details"><summary>Prices: cut ' + num(s.cut, s.cut % 1 ? 2 : 0) + ', fill ' + num(s.fill, s.fill % 1 ? 2 : 0) + ' €/m³</summary>' +
      RD.field('Cut €/m³', 'opt-cut', s.cut, 2, 1) + RD.field('Fill €/m³', 'opt-fill', s.fill, 2, 1) + RD.field('Take surplus away €/m³', 'opt-away', s.away, 2, 1) +
      RD.field('Bring in missing fill €/m³', 'opt-bring', s.bring, 2, 1) + RD.field('Road €/m', 'opt-road', s.road, 2, 10) +
      (built ? RD.field('Bridge €/m', 'opt-bridge', s.bridge, 0, 500) + RD.field('Tunnel €/m', 'opt-tunnel', s.tunnel, 0, 500) + RD.field('Each bridge or tunnel, extra €', 'opt-each', s.each, 0, 5000) : '') +
      '<div class="modern-hint">Round figures to begin with, not from a price list. Haulage along the route, topsoil and land are not included.' + (built ? ' Bridges and tunnels: for the width of this road.' : '') + '</div></details>' +
      '<div class="rd-suggest">' + (busy ? button('cancel', 'x', 'Cancel', 'Stops the search, nothing changes')
        : button('run', 'wand-sparkles', 'Optimise', 'Looks for a cheaper route with the same ends', !!route.job || !route.result || !!running)) +
      (table && !busy ? button('undo', 'undo-2', 'Undo', 'Back to the route before the optimisation') : '') + '</div>' + table +
      '<div class="modern-hint">Both ends keep position and height. Within the largest grade (tab Profile)' + (s.change === 'grade' ? '' : ', the smallest radius here and the one from the assumptions in tab Axis') +
      '. A good solution for these prices, not proven to be the best one. Crossings and other fixed heights in between are not known here.</div>';
  };

  document.addEventListener('click', function(e) {
    var b = e.target.closest && e.target.closest('[data-route-optimize]'), route = RD.current();
    if (!b || b.disabled || !route) return;
    if (b.dataset.routeOptimize === 'run') optimise(route);
    else if (b.dataset.routeOptimize === 'cancel') cancel();
    else if (b.dataset.routeOptimize === 'undo' && route.optimized) {
      var snap = route.optimized.before;
      route.optimized = null;
      restore(route, snap);
    }
  });
  document.addEventListener('change', function(e) {
    var route = RD.current();
    if (!route || !e.target.matches || !e.target.matches('[data-route-optimize-change], [data-route-optimize-switch]')) return;
    if (e.target.dataset.routeOptimizeSwitch) settings(route)[e.target.dataset.routeOptimizeSwitch] = e.target.checked;
    else settings(route).change = e.target.value;
    setTimeout(RD.render, 0);
  });

  RD.optimise = optimise;
  RD.optimizeStart = START;      // for route-search-ui.js
})();
