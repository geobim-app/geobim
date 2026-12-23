/**
 * geoBIM.app
 * © 2026 Christof Lorenz
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */


// ===============================
// ROUTE OPTIMISATION
// Looks for a cheaper gradient, and if wanted other radii and slightly moved
// tangent points. No page and no Cesium needed, also runs in Node
// (tools/route-check.js); the panel part is route-optimize-ui.js.
//
// Every variant is a complete route with curves and vertical curves, and its
// volumes come from route-earthworks.js on a coarser grid. Cost:
//   cut · price + fill · price + surplus · price to take it away
//   + missing fill · price to bring it in + length · price per metre
//
// Bridges and tunnels: with structures set, every variant gets them where they
// cost less than the earthworks they replace (place). Otherwise those of the
// section stay at their stations and count with their price. Both have a price
// per metre and one for each structure, whatever is needed to build them.
//
// Kept: both ends in position and height, the largest grade, the smallest
// vertical curve and horizontal radius (or the present one where it is smaller
// already), and how far a tangent point may move from where it was.
//
// Search: from several gradients, one value after the other and in random
// combinations, with steps that shrink. The bend in the cost where surplus
// turns into missing fill is rounded at first, as single values get stuck
// there. When the axis moves, the gradient follows the terrain below it. This
// finds a good solution, not provably the best one. The random numbers are the
// same in every run, so the same input gives the same result.
// ===============================
'use strict';

var ROUTE_OPTIMIZE = (function(GEO, EARTH) {

  var MAX_RADIUS = 1000;
  var FOLLOW = 25;               // m to each side, terrain a grade point follows

  function costOf(cut, fill, length, bulking, p) {
    var net = cut * bulking - fill;
    return cut * p.cut + fill * p.fill + (net > 0 ? net / bulking * p.away : -net * p.bring) + length * p.road;
  }

  // structures: [{ type, s0, s1 }]; p: prices with bridge, tunnel (per m), each
  function structureCost(structures, p) {
    return structures.reduce(function(sum, b) { return sum + (b.s1 - b.s0) * (b.type === 'tunnel' ? p.tunnel : p.bridge) + p.each; }, 0);
  }

  // Heights on a square grid: { x0, y0, cell, nx, ny, h }, NaN = unknown
  function rasterAt(r, x, y) {
    var u = (x - r.x0) / r.cell, v = (y - r.y0) / r.cell, i = Math.floor(u), j = Math.floor(v);
    if (!(i >= 0 && j >= 0 && i + 1 < r.nx && j + 1 < r.ny)) return NaN;
    var k = j * r.nx + i, a = u - i, b = v - j;
    return (r.h[k] * (1 - a) + r.h[k + 1] * a) * (1 - b) + (r.h[k + r.nx] * (1 - a) + r.h[k + r.nx + 1] * a) * b;
  }

  // Cells within half of the axis: { x0, y0, cell, nx, ny, index } with the
  // grid index of every cell that needs a height
  function corridor(axis, half, cell, most) {
    var pts = [], n, i;
    for (n = Math.max(1, Math.ceil(axis.length / 4)), i = 0; i <= n; i++) pts.push(GEO.pointAt(axis, axis.start + axis.length * i / n));
    var x = pts.map(function(p) { return p.x; }), y = pts.map(function(p) { return p.y; });
    for (;; cell *= 1.25) {
      var x0 = Math.min.apply(null, x) - half - cell, y0 = Math.min.apply(null, y) - half - cell;
      var nx = Math.ceil((Math.max.apply(null, x) + half - x0) / cell) + 2, ny = Math.ceil((Math.max.apply(null, y) + half - y0) / cell) + 2;
      if (nx * ny > 2e7) continue;
      var on = new Uint8Array(nx * ny), index = [], R = half + 2 + cell * 1.5;
      for (var k = 0; k < pts.length && index.length <= most; k++) {
        var j0 = Math.floor((pts[k].y - R - y0) / cell), j1 = Math.ceil((pts[k].y + R - y0) / cell);
        for (var j = Math.max(0, j0); j <= Math.min(ny - 1, j1); j++) {
          var dy = y0 + j * cell - pts[k].y, w = R * R - dy * dy;
          if (w < 0) continue;
          w = Math.sqrt(w);
          for (var c = Math.max(0, Math.ceil((pts[k].x - w - x0) / cell)); c <= Math.min(nx - 1, Math.floor((pts[k].x + w - x0) / cell)); c++) {
            if (!on[j * nx + c]) { on[j * nx + c] = 1; index.push(j * nx + c); }
          }
        }
      }
      if (index.length <= most) return { x0: x0, y0: y0, cell: cell, nx: nx, ny: ny, index: index };
    }
  }

  // Do road or slopes of a slice (route-earthworks.js) lie on a blocked place?
  function touches(blocked, sl) {
    return [sl.qLeft, (sl.qLeft - sl.left) / 2, -sl.left, 0, sl.right, (sl.qRight + sl.right) / 2, sl.qRight].some(function(q) {
      return blocked(sl.x + q * Math.cos(sl.az), sl.y - q * Math.sin(sl.az));
    });
  }

  // The same for a bridge or tunnel, which has no slopes
  function touchesRoad(blocked, sl) {
    return [-sl.left, 0, sl.right].some(function(q) { return blocked(sl.x + q * Math.cos(sl.az), sl.y - q * Math.sin(sl.az)); });
  }

  // Metres of a slice where a rule is broken
  function fault(o, sl, type) {
    var bad = type ? o.blocked && !o.cross && touchesRoad(o.blocked, sl) : sl.bandHit || sl.clipped || o.blocked && touches(o.blocked, sl);
    return bad ? sl.s1 - sl.s0 : 0;
  }
  var FAULT = 0.02;              // share of the cost scale per metre with a fault

  // Scale of the penalties: with structures a fault has to cost more than the
  // bridge or tunnel that avoids it
  function scaleOf(o, cost) {
    var p = o.prices;
    return Math.max(1000, cost, o.structures ? (10 * Math.max(p.bridge, p.tunnel) + p.each) / FAULT : 0);
  }

  // Chooses where along slices without structures a bridge or tunnel is cheaper
  // than earthworks. With fixed prices per m³ the best choice is the shortest way
  // over the slices with the states earthworks, bridge and tunnel. What a m³
  // costs depends on the balance of the whole route though: where neither the
  // prices of a surplus nor those of missing fill lead to such a balance, the
  // balance so far becomes part of the state, in nets steps (60). What is found is
  // then improved by moving, adding and removing single ends and structures.
  // o: prices, bulking, structures { bridgeFrom, tunnelFrom } (m above / below
  // the terrain), blocked, cross; worth: scale of the penalties
  // → { structures: [{ type, s0, s1 }], cut, fill, faults (m), total }
  var TYPES = [null, 'bridge', 'tunnel'];
  function place(slices, o, worth, nets) {
    var p = o.prices, n = slices.length, i, k, from = new Int8Array(n * 3), any = false;
    // cost of each state in each slice without the earth, Infinity = not possible
    var fixed = new Float64Array(n * 3), faults = new Float64Array(n * 2);
    slices.forEach(function(sl, j) {
      var L = sl.s1 - sl.s0, high = -sl.depth >= o.structures.bridgeFrom, deep = sl.depth >= o.structures.tunnelFrom;
      faults[j * 2] = fault(o, sl, null);
      faults[j * 2 + 1] = high || deep ? fault(o, sl, 'bridge') : 0;
      fixed[j * 3] = faults[j * 2] * FAULT * worth;
      fixed[j * 3 + 1] = high ? L * p.bridge + faults[j * 2 + 1] * FAULT * worth : Infinity;
      fixed[j * 3 + 2] = deep ? L * p.tunnel + faults[j * 2 + 1] * FAULT * worth : Infinity;
      if (high || deep) any = true;
    });
    // true cost of a choice
    function rate(state) {
      var cut = 0, fill = 0, sum = 0;
      for (var j = 0; j < n; j++) {
        var t = state[j];
        sum += fixed[j * 3 + t];
        if (!t) { cut += slices[j].cut; fill += slices[j].fill; } else if (!j || state[j - 1] !== t) sum += p.each;
      }
      return { state: state, cut: cut, fill: fill, total: sum + costOf(cut, fill, 0, o.bulking, p) };
    }
    // best choice where short (0 … 1) of the balance counts as missing fill
    function choose(short) {
      var cutPrice = p.cut + (1 - short) * p.away - short * p.bring * o.bulking, fillPrice = p.fill - (1 - short) * p.away / o.bulking + short * p.bring;
      var a = 0, b = Infinity, c = Infinity;
      for (i = 0; i < n; i++) {
        var j = i * 3, low = Math.min(a, b, c);
        from[j] = low === a ? 0 : low === b ? 1 : 2;
        from[j + 1] = b <= low + p.each ? 1 : from[j];
        from[j + 2] = c <= low + p.each ? 2 : from[j];
        b = Math.min(b, low + p.each) + fixed[j + 1];
        c = Math.min(c, low + p.each) + fixed[j + 2];
        a = low + fixed[j] + slices[i].cut * cutPrice + slices[i].fill * fillPrice;
      }
      k = a <= b && a <= c ? 0 : b <= c ? 1 : 2;
      var state = new Uint8Array(n);
      for (i = n - 1; i >= 0; i--) { state[i] = k; k = from[i * 3 + k]; }
      return rate(state);
    }
    // the same with the balance so far as part of the state; its true value
    // goes along with each state, so the steps only decide what is compared
    function balanced() {
      var all = 0, missing = 0, NETS = nets || 60, S = NETS * 3, j, t, q, b;
      slices.forEach(function(sl) { all += sl.cut * o.bulking + sl.fill; missing += sl.fill; });
      var w = all / (NETS - 1), cost = new Float64Array(S).fill(Infinity), net = new Float64Array(S), back = new Int16Array(n * S), c2, n2;
      function to(t, q) { return t * NETS + q; }
      cost[Math.round(missing / w)] = 0;
      for (j = 0; j < n; j++) {
        var sl = slices[j], step = sl.cut * o.bulking - sl.fill, price = sl.cut * p.cut + sl.fill * p.fill + fixed[j * 3];
        c2 = new Float64Array(S).fill(Infinity); n2 = new Float64Array(S);
        for (q = 0; q < NETS; q++) {
          var low = 0;
          for (b = 1; b < 3; b++) if (cost[to(b, q)] < cost[to(low, q)]) low = b;
          var c = cost[to(low, q)];
          if (c === Infinity) continue;
          var v = net[to(low, q)] + step, at = to(0, Math.max(0, Math.min(NETS - 1, Math.round((v + missing) / w))));
          if (c + price < c2[at]) { c2[at] = c + price; n2[at] = v; back[j * S + at] = to(low, q); }
          for (t = 1; t < 3; t++) {
            if (fixed[j * 3 + t] === Infinity) continue;
            var stay = cost[to(t, q)] <= c + p.each, f = stay ? to(t, q) : to(low, q), x = cost[f] + (stay ? 0 : p.each) + fixed[j * 3 + t];
            at = to(t, q);
            if (x < c2[at]) { c2[at] = x; n2[at] = net[f]; back[j * S + at] = f; }
          }
        }
        cost = c2; net = n2;
      }
      var end = -1, least = Infinity;
      for (q = 0; q < S; q++) {
        c = cost[q] + (net[q] > 0 ? net[q] / o.bulking * p.away : -net[q] * p.bring);
        if (c < least) { least = c; end = q; }
      }
      var state = new Uint8Array(n);
      for (j = n - 1; j >= 0; j--) { state[j] = Math.floor(end / NETS); end = back[j * S + end]; }
      return rate(state);
    }
    var best = rate(new Uint8Array(n));
    function take(v) { if (v.total < best.total - 1e-9 * Math.abs(best.total)) { best = v; return true; } return false; }
    if (any) {
      var v = choose(0);
      take(v);
      if (v.cut * o.bulking < v.fill) {                            // not a surplus after all
        v = choose(1);
        take(v);
        if (v.cut * o.bulking > v.fill) take(balanced());
      }
      // ends one slice, two, four … further in or out, each structure away, new
      // ones over the whole stretch that is high or deep enough, or half of it
      var spots = [];
      [1, 2].forEach(function(t) { for (i = 0; i < n; i++) if (fixed[i * 3 + t] < Infinity) { if (i && fixed[i * 3 - 3 + t] < Infinity) spots[spots.length - 1][1] = i; else spots.push([i, i, t]); } });
      for (var again = 0, more = true; more && again < 20; again++) {
        more = false;
        var runs = [], st = best.state;
        function change(a, b, t) {
          if (a < 0 || b >= n || a > b) return;
          var s = best.state.slice();
          for (var j = a; j <= b; j++) { if (fixed[j * 3 + t] === Infinity) return; s[j] = t; }
          if (take(rate(s))) more = true;
        }
        spots.forEach(function(r) {
          for (var j = r[0], free = true; j <= r[1]; j++) if (st[j]) free = false;
          if (!free) return;
          var quarter = Math.floor((r[1] - r[0] + 1) / 4), mid = (r[0] + r[1]) >> 1;
          change(r[0], r[1], r[2]); change(r[0], mid, r[2]); change(mid, r[1], r[2]); change(r[0] + quarter, r[1] - quarter, r[2]);
        });
        for (i = 0; i < n; i++) if (st[i]) { if (i && st[i - 1] === st[i]) runs[runs.length - 1][1] = i; else runs.push([i, i, st[i]]); }
        runs.forEach(function(r) {
          change(r[0], r[1], 0);
          for (var d = 1; d <= 8; d *= 2) { change(r[0], Math.min(r[1], r[0] + d - 1), 0); change(Math.max(r[0], r[1] - d + 1), r[1], 0); change(r[0] - d, r[0] - 1, r[2]); change(r[1] + 1, r[1] + d, r[2]); }
        });
      }
    }
    var out = { structures: [], cut: best.cut, fill: best.fill, faults: 0, total: best.total };
    best.state.forEach(function(t, j) {
      out.faults += faults[j * 2 + (t ? 1 : 0)];
      if (!t) return;
      if (j && best.state[j - 1] === t) out.structures[out.structures.length - 1].s1 = slices[j].s1;
      else out.structures.push({ type: TYPES[t], s0: slices[j].s0, s1: slices[j].s1 });
    });
    return out;
  }

  // Width beside the road within which earthworks can be cheaper than a
  // structure, or are the only way as it is too low for one
  function bandFor(sec, p, s) {
    var w = sec.left + sec.right, h = Math.max(s.bridgeFrom, s.tunnelFrom), n = Math.max(sec.slopeCut, sec.slopeFill);
    while (h < 40 && ((w + sec.slopeFill * h) * h * p.fill < p.bridge || (w + sec.slopeCut * h) * h * p.cut < p.tunnel)) h += 1;
    return Math.max(20, Math.min(80, Math.ceil(h * n * 1.3)));
  }

  // problem:
  //   points [{ x, y, r }], grade [{ s, z, h }], section, bulking
  //   terrain(x, y) → height or NaN
  //   maxGrade (decimal), minCurve (m), minRadius [m per point]
  //   shift (m, 0 = points stay), radii (true: may change)
  //   prices { cut, fill, away, bring (per m³), road (per m) }
  //   band, budget (variants)
  //   near [{ x, y, dist }] places the axis has to pass within dist (m)
  //   blocked(x, y) → true where neither road nor slopes may lie, cross: true
  //   where bridges and tunnels may
  //   structures { bridgeFrom, tunnelFrom } → places them, see place(); prices
  //   then also bridge, tunnel (per m), each
  // → { step(), done, tried, first, best }: step() tries a few variants; best =
  // { points, grade, cost, cut, fill, length, structures }, costs on the coarser grid
  function create(problem) {
    var o = Object.assign({ band: 20, budget: 20000, shift: 0, radii: false, bulking: 1, minCurve: 500, start: 0 }, problem);
    if (o.structures) o.section = Object.assign({}, o.section, { structures: [] });
    var P0 = o.points, last = P0.length - 1, seed = 1;
    function rnd() { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }
    function gauss() { return Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd()); }
    var lowR = P0.map(function(p, i) { return Math.min(p.r, o.minRadius && o.minRadius[i] || 0); });
    var self = { done: false, tried: 0, first: null, best: null };

    // ---- a variant: { P, A (axis, grid, terrain), g: [{ u (0…1), z, h }] } ----

    var missing0 = null;
    function ground(P) {
      var axis = GEO.buildAxis(P, o.start);
      if (!axis.ok) return null;
      var grid = EARTH.layout(axis, o.section, { ds: Math.max(2, Math.min(10, axis.length / 150)), dq: o.band > 40 ? 2 : 1, band: o.band });
      var T = new Float64Array(grid.x.length), gaps = 0;
      for (var i = 0; i < T.length; i++) { T[i] = o.terrain(grid.x[i], grid.y[i]); if (!isFinite(T[i])) gaps++; }
      gaps /= T.length;
      if (missing0 === null) missing0 = gaps;
      else if (gaps > missing0 + 0.01) return null;                // leaves the known terrain
      if (gaps) EARTH.fillGaps(grid, T);
      var miss = (o.near || []).reduce(function(sum, p) {
        var at = GEO.locate(axis, p.x, p.y);
        return sum + (at ? Math.max(0, Math.abs(at.q) - p.dist) : 100);
      }, 0);
      return { axis: axis, grid: grid, T: T, line: EARTH.axisTerrain(grid, T), miss: miss };
    }

    // Terrain around the share u of the length, averaged
    function level(A, u) {
      var s = A.axis.start + u * A.axis.length, sum = 0, n = 0;
      A.line.forEach(function(p) { if (Math.abs(p.s - s) <= FOLLOW && isFinite(p.z)) { sum += p.z; n++; } });
      return n ? sum / n : NaN;
    }

    function profileOf(v) {
      var a = v.A.axis;
      return GEO.buildProfile(v.g.map(function(p, i) { return { s: i === v.g.length - 1 ? a.end : a.start + p.u * a.length, z: p.z, h: p.h }; }));
    }

    var worth = o.structures ? scaleOf(o, 0) : 1;     // scale of the penalties, set with the first variant
    var soft = 0;                // m³, half width of the rounded bend at balance
    // Adds cost (true cost), rules (penalties) and total (what is searched for)
    function rate(v) {
      self.tried++;
      var a = v.A.axis, profile = profileOf(v);
      if (!profile.ok) return null;
      var r = EARTH.compute(v.A.grid, profile, o.section, v.A.T, { bulking: o.bulking, overlaps: false });
      var made = o.structures ? place(r.slices, o, worth) : r, rules = 0, faults = made.faults || 0;
      v.cut = made.cut; v.fill = made.fill; v.length = a.length; v.structures = made.structures;
      v.cost = costOf(v.cut, v.fill, a.length, o.bulking, o.prices) + (v.structures.length ? structureCost(v.structures, o.prices) : 0);
      if (!o.structures) for (var j = 0; j < r.slices.length; j++) faults += fault(o, r.slices[j], r.slices[j].structure);
      profile.points.forEach(function(p, i) {
        if (i + 1 < profile.points.length) rules += Math.max(0, Math.abs(p.g2) - o.maxGrade + 0.0002) * (profile.points[i + 1].s - p.s) * 20;
        if (p.type && Math.abs(p.g2 - p.g1) > 0.001 && p.h < o.minCurve) rules += Math.abs(p.g2 - p.g1) * (o.minCurve - p.h) / 10;
      });
      rules += faults * FAULT;
      rules += v.A.miss * 0.05;
      v.rules = rules;
      var net = v.cut * o.bulking - v.fill, extra = 0;
      if (soft > 0) {
        // log(1 + e^x) instead of max(0, x), on both sides
        var x = net / soft, up = x > 30 ? 0 : x < -30 ? -net : soft * Math.log(1 + Math.exp(x)) - Math.max(0, net), both = x < -30 ? 0 : up;
        extra = both * (o.prices.away / o.bulking + o.prices.bring);
      }
      v.total = v.cost + extra + rules * worth;
      return v;
    }

    function keep(v) {
      var fine = v.rules < 1e-9, b = self.best;
      if (!b || (fine && !b.fine) || (fine === b.fine && v.cost + v.rules * worth < b.sum)) {
        self.best = pack(v);
        self.best.fine = fine;
        self.best.sum = v.cost + v.rules * worth;
      }
    }
    function pack(v) {
      var a = v.A.axis;
      return { points: v.P.map(function(p) { return { x: p.x, y: p.y, r: p.r }; }),
               grade: v.g.map(function(p, i) { return { s: i === v.g.length - 1 ? a.end : a.start + p.u * a.length, z: p.z, h: p.h }; }),
               cost: v.cost, cut: v.cut, fill: v.fill, length: v.length, structures: v.structures };
    }

    // ---- changes ----

    // Moves: [name, index]; size of the first step and the smallest one
    var SIZE = { z: [1, 0.01], pair: [1, 0.01], all: [1, 0.01], u: [15, 0.3], h: [0.4, 0.05], n: [o.shift / 3, 0.05], t: [o.shift / 3, 0.05], r: [0.3, 0.01] };
    function moves(v) {
      var list = [], m = v.g.length - 1, i;
      if (m > 2) list.push(['all', 0]);
      for (i = 1; i < m; i++) { list.push(['z', i], ['u', i], ['h', i]); if (i + 1 < m) list.push(['pair', i]); }
      for (i = 1; i < last; i++) {
        if (o.shift > 0) list.push(['n', i], ['t', i]);
        if (o.radii) list.push(['r', i]);
      }
      return list;
    }

    // New variant with changes [[move, amount]], null where not allowed
    function change(v, list, follow) {
      var P = null, g = v.g.map(function(p) { return { u: p.u, z: p.z, h: p.h }; }), m = g.length - 1, ok = true;
      list.forEach(function(c) {
        var name = c[0][0], i = c[0][1], d = c[1], p = g[i];
        if (name === 'z') p.z += d;
        else if (name === 'pair') { p.z += d; g[i + 1].z += d; }
        else if (name === 'all') { for (var k = 1; k < m; k++) g[k].z += d; }
        else if (name === 'u') p.u += d / v.A.axis.length;
        else if (name === 'h') p.h = Math.max(10, Math.min(20000, p.h * Math.exp(d)));
        else {
          P = P || v.P.map(function(q) { return { x: q.x, y: q.y, r: q.r }; });
          var q = P[i], a = v.P[i - 1], b = v.P[i + 1];
          if (name === 'r') q.r = Math.max(lowR[i], Math.min(MAX_RADIUS, q.r * Math.exp(d)));
          else {
            // along the line between the neighbours, or across it
            var dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
            if (name === 't') { q.x += dx / l * d; q.y += dy / l * d; } else { q.x += dy / l * d; q.y -= dx / l * d; }
            var ex = q.x - P0[i].x, ey = q.y - P0[i].y, far = Math.hypot(ex, ey);
            if (far > o.shift) { q.x = P0[i].x + ex * o.shift / far; q.y = P0[i].y + ey * o.shift / far; }
          }
        }
      });
      for (var j = 1; j <= m; j++) if ((g[j].u - g[j - 1].u) * v.A.axis.length < 5) ok = false;
      if (!ok) return null;
      var A = P ? ground(P) : v.A;
      if (!A) { self.tried++; return null; }
      if (P && follow) {
        for (j = 1; j < m; j++) { var dz = level(A, g[j].u) - level(v.A, g[j].u); if (isFinite(dz)) g[j].z += dz; }
      }
      return rate({ P: P || v.P, A: A, g: g });
    }

    function better(v, list) {
      var axis = list.some(function(c) { return /^[ntr]$/.test(c[0][0]); });
      var w = change(v, list, axis);
      if (axis && !(w && w.total < v.total)) w = change(v, list, false);
      return w && w.total < v.total - 1e-9 * Math.abs(v.total) ? w : null;
    }

    // Generator: yields after every few variants, returns the improved variant
    function* descend(v, scale, rounds, only) {
      var steps = {};
      function size(mv) { var k = mv.join(); if (!(k in steps)) steps[k] = SIZE[mv[0]][0] * scale; return steps[k]; }
      for (var round = 0; round < rounds && self.tried < o.budget; round++) {
        var from = v.total, open = false, list = moves(v).filter(function(mv) { return !only || only(mv); });
        for (var i = 0; i < list.length && self.tried < o.budget; i++) {
          var mv = list[i], d = size(mv), k = mv.join();
          if (!(Math.abs(d) >= SIZE[mv[0]][1])) continue;
          open = true;
          var w = better(v, [[mv, d]]);
          if (!w) { w = better(v, [[mv, -d]]); if (w) d = -d; }
          if (w) {
            // once more the same way while it helps
            for (var again = 0, x; again < 3 && (x = better(w, [[mv, d]])); again++) w = x;
            v = w;
            if (!soft) keep(v);
            steps[k] = d * 1.3;
          } else steps[k] = Math.abs(d) * 0.45;
          yield;
        }
        // several values at once
        for (var c = 0; c < 8 && list.length > 1; c++) {
          var mix = list.map(function(mv) { return [mv, gauss() * Math.max(Math.abs(size(mv)), SIZE[mv[0]][1]) * 0.6]; });
          var y = better(v, mix) || better(v, mix.map(function(q) { return [q[0], -q[1]]; }));
          if (y) { v = y; if (!soft) keep(v); }
          yield;
        }
        if (!open || (round > 3 && from - v.total < 1e-5 * Math.abs(from))) break;
      }
      return v;
    }

    function withGrade(A, P, grade) {
      var a = A.axis, s0 = grade[0].s, len = grade[grade.length - 1].s - s0;
      return rate({ P: P, A: A, g: grade.map(function(p) { return { u: (p.s - s0) / len, z: p.z, h: p.h || 10 }; }) });
    }

    function* search() {
      var A = ground(P0), v0 = A && withGrade(A, P0, o.grade);
      if (!v0) throw new Error('The route is not valid');
      worth = scaleOf(o, v0.cost);
      v0.total = v0.cost + v0.rules * worth;
      keep(v0);
      self.first = pack(v0);
      var volume = Math.max(10, v0.cut + v0.fill), ends = [o.grade[0].z, o.grade[o.grade.length - 1].z];
      // starting gradients: the present one, a straight line, along the terrain
      var starts = [v0], seen = {};
      [null, 0.2, 0.7, 2].concat(o.structures ? [5, 12] : []).forEach(function(tol) {
        var fit = tol === null ? [{ s: 0, z: ends[0], h: 0 }, { s: 0.5, z: (ends[0] + ends[1]) / 2, h: o.minCurve }, { s: 1, z: ends[1], h: 0 }]
          : GEO.fitProfile(A.line, A.axis.start, A.axis.end, { maxGrade: o.maxGrade, h: o.minCurve, tolerance: tol });
        if (!fit) return;
        fit[0].z = ends[0]; fit[fit.length - 1].z = ends[1];
        var key = JSON.stringify(fit);
        if (seen[key]) return;
        seen[key] = true;
        var v = withGrade(A, P0, fit) || withGrade(A, P0, fit.map(function(p) { return { s: p.s, z: p.z, h: p.h / 4 }; }));
        if (v) starts.push(v);
      });
      yield;
      function upright(mv) { return !/^[ntr]$/.test(mv[0]); }
      function again(v) { return rate({ P: v.P, A: v.A, g: v.g }); }
      soft = volume * 0.05;
      var lines = [];
      for (var i = 0; i < starts.length; i++) lines.push(yield* descend(again(starts[i]), 1, 8, upright));
      soft = 0;
      lines = lines.map(again).sort(function(a, b) { return a.total - b.total; });
      lines.forEach(keep);
      var v = lines[0];

      // everything together, the bend at balance sharper each time
      for (var phase = 0; phase < 3; phase++) {
        soft = [volume * 0.03, volume * 0.005, 0][phase];
        v = yield* descend(again(v), [1, 0.5, 0.25][phase], 30);
        // one more grade point where it pays, one less where it does not matter
        soft = 0;
        v = again(v);
        keep(v);
        for (var j = 0; j + 1 < v.g.length && self.tried < o.budget; j++) {
          var a = v.g[j], b = v.g[j + 1], L = (b.u - a.u) * v.A.axis.length;
          if (L < 40) continue;
          var g = v.g.slice();
          g.splice(j + 1, 0, { u: (a.u + b.u) / 2, z: (a.z + b.z) / 2, h: Math.min(o.minCurve * 1.2, 20000) });
          var more = rate({ P: v.P, A: v.A, g: g });
          if (!more) continue;
          more = yield* descend(more, 0.5, 4, upright);
          if (more.total < v.total - 0.01 * v.cost) { v = more; j++; }
        }
        for (j = 1; j + 1 < v.g.length && v.g.length > 2 && self.tried < o.budget; j++) {
          var less = rate({ P: v.P, A: v.A, g: v.g.filter(function(p, k) { return k !== j; }) });
          if (!less) continue;
          if (less.total > v.total * 1.02) less = yield* descend(less, 0.3, 3, upright);
          if (less.total <= v.total + 0.003 * v.cost) { v = less; j--; }
        }
        yield;
      }
      soft = 0;
      v = yield* descend(again(v), 0.1, 30);
      keep(v);
    }

    var run = search();
    self.step = function() {
      if (!self.done && run.next().done) self.done = true;
      return !self.done;
    };
    return self;
  }

  // Values as they stand in the tables: heights 1 cm, stations 0.1 m, radii
  // 0.1 m below 10, 1 m below 100, 5 m above; positions 1 cm
  function tidy(best, o) {
    var pts = best.points.map(function(p, i) {
      var old = o.points[i], same = Math.hypot(p.x - old.x, p.y - old.y) < 1e-6, r = p.r;
      if (Math.abs(r - old.r) > 1e-6) r = Math.max(Math.min(old.r, o.minRadius && o.minRadius[i] || 0), r >= 100 ? Math.floor(r / 5) * 5 : r >= 10 ? Math.floor(r) : Math.floor(r * 10) / 10);
      return { x: same ? old.x : Math.round(p.x * 100) / 100, y: same ? old.y : Math.round(p.y * 100) / 100, r: r };
    });
    var axis = GEO.buildAxis(pts, o.start || 0);
    if (!axis.ok) { pts = best.points; axis = GEO.buildAxis(pts, o.start || 0); }
    var n = best.grade.length - 1, len = best.grade[n].s - best.grade[0].s;
    function grade(step, share) {
      return best.grade.map(function(p, i) {
        var s = axis.start + (p.s - best.grade[0].s) / len * axis.length;
        return { s: i === 0 ? axis.start : i === n ? axis.end : Math.round(s * 10) / 10, z: Math.round(p.z * 100) / 100, h: i && i < n ? step ? Math.floor(p.h / step) * step : p.h * share : 0 };
      });
    }
    // curves that touch each other may not fit any more after the rounding
    var g = [[10], [1], [0, 1], [0, 0.98], [0, 0.9], [0, 0.5]].map(function(a) { return grade(a[0], a[1]); }).find(function(x) { return GEO.buildProfile(x).ok; });
    return { points: pts, grade: g || best.grade, axis: axis, cost: best.cost };
  }

  var EASE = 0.5;                // m

  // The result of tidy() on a fine grid, with structures placed again there
  // → { section, profile, result }; null where the gradient is not valid
  function measure(best, o, fine) {
    var profile = GEO.buildProfile(best.grade), bulking = o.bulking || 1;
    if (!best.axis.ok || !profile.ok) return null;
    function run(section) {
      var grid = EARTH.layout(best.axis, section, fine), T = new Float64Array(grid.x.length);
      for (var i = 0; i < T.length; i++) T[i] = o.terrain(grid.x[i], grid.y[i]);
      EARTH.fillGaps(grid, T);
      return EARTH.compute(grid, profile, section, T, { bulking: bulking });
    }
    if (!o.structures) return { section: o.section, profile: profile, result: run(o.section) };
    // short slices see the height beside a long one of the search: EASE lower
    // is still accepted
    var section = Object.assign({}, o.section, { structures: [] }), result = run(section), s = o.structures;
    var made = place(result.slices, Object.assign({}, o, { bulking: bulking, structures: { bridgeFrom: Math.max(0, s.bridgeFrom - EASE), tunnelFrom: Math.max(0, s.tunnelFrom - EASE) } }), scaleOf(o, best.cost || 0), 200).structures;
    if (made.length) {
      section.structures = made.map(function(b) {
        return { type: b.type, from: Math.max(best.axis.start, Math.round(b.s0 * 10) / 10), to: Math.min(best.axis.end, Math.round(b.s1 * 10) / 10) };
      });
      result = run(section);
    }
    return { section: section, profile: profile, result: result };
  }

  return { create: create, tidy: tidy, measure: measure, place: place, scaleOf: scaleOf, structureCost: structureCost, bandFor: bandFor, touchesRoad: touchesRoad, costOf: costOf, corridor: corridor, rasterAt: rasterAt, touches: touches };
})(typeof ROUTE_GEOMETRY !== 'undefined' ? ROUTE_GEOMETRY : require('./route-geometry.js'),
   typeof ROUTE_EARTHWORKS !== 'undefined' ? ROUTE_EARTHWORKS : require('./route-earthworks.js'));

if (typeof module !== 'undefined' && module.exports) module.exports = ROUTE_OPTIMIZE;
