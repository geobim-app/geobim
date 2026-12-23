/**
 * geoBIM.app
 * © 2026 Christof Lorenz
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */


// ===============================
// ROUTE SEARCH
// Looks for several routes between points: start, points to pass, end. No page
// and no Cesium needed: runs in a Web Worker (route-search-ui.js) and in Node
// (tools/route-check.js).
//
//   1. Corridor: cheapest way on a grid whose first and last node are the start
//      and the end. A state is node + direction (16) + height, so the largest
//      grade and the smallest radius already count here, and a way may lie in
//      cut or on fill. Earthworks per metre come from the depth and the slope
//      of the terrain across the way.
//   2. Tangent points: corners of that way, fewer where it is not dearer
//   3. Positions, radii and gradient with real volumes: route-optimize.js
//   4. Volumes of the result on the fine grid of the panel
//   5. Next one: ways near the routes found so far are made dearer
//
// Each result is a good solution for the prices given, not proven to be the
// best one. The same input gives the same result.
//
// Heights stay within `depth` of the terrain in step 1. With structures set,
// ways may also run high above or deep below it on a bridge or in a tunnel, at
// a price per metre, and over no-go areas if that is allowed (cross). The price
// of each structure is spread over SPREAD there, as the way does not know where
// one began; steps 3 and 4 count it once per structure.
// ===============================
'use strict';

var ROUTE_SEARCH = (function(GEO, EARTH, OPT) {

  // Directions in order of their angle, steps on the grid
  var DIRS = [[1, 0], [2, 1], [1, 1], [1, 2], [0, 1], [-1, 2], [-1, 1], [-2, 1], [-1, 0], [-2, -1], [-1, -1], [-1, -2], [0, -1], [1, -2], [1, -1], [2, -1]];
  var LEN = DIRS.map(function(d) { return Math.hypot(d[0], d[1]); });
  var MAX_STATES = 1200000;
  var MAX_BUILT = 2500000;       // the same with bridges and tunnels
  var DEEPER = 20;               // m
  var SPREAD = 100;              // m
  var MAX_HIGH = 60;             // m above and below the terrain
  var TIGHT = 1e9;               // added per radius below the smallest one

  // ---- no-go areas ----

  // Marks every cell of the raster that a polygon touches. polygons:
  // [[ring, hole, …]] with rings [[x, y], …]. Result function (x, y) → boolean
  function mask(r, polygons) {
    var on = new Uint8Array(r.nx * r.ny), any = false;
    function set(i, j) { if (i >= 0 && j >= 0 && i < r.nx && j < r.ny) { on[j * r.nx + i] = 1; any = true; } }
    polygons.forEach(function(rings) {
      var low = Infinity, high = -Infinity;
      rings.forEach(function(ring) {
        ring.forEach(function(p, k) {
          var q = ring[(k + 1) % ring.length], n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / r.cell * 3) || 1;
          low = Math.min(low, p[1]); high = Math.max(high, p[1]);
          if (n > 1e6) return;
          for (var m = 0; m < n; m++) set(Math.round((p[0] + (q[0] - p[0]) * m / n - r.x0) / r.cell), Math.round((p[1] + (q[1] - p[1]) * m / n - r.y0) / r.cell));
        });
      });
      for (var j = Math.max(0, Math.ceil((low - r.y0) / r.cell)); j <= Math.min(r.ny - 1, Math.floor((high - r.y0) / r.cell)); j++) {
        var y = r.y0 + j * r.cell, xs = [];
        rings.forEach(function(ring) {
          ring.forEach(function(p, k) {
            var q = ring[(k + 1) % ring.length];
            if ((p[1] > y) !== (q[1] > y)) xs.push(p[0] + (y - p[1]) / (q[1] - p[1]) * (q[0] - p[0]));
          });
        });
        xs.sort(function(a, b) { return a - b; });
        for (var c = 0; c + 1 < xs.length; c += 2) for (var i = Math.max(0, Math.ceil((xs[c] - r.x0) / r.cell)); i <= Math.min(r.nx - 1, Math.floor((xs[c + 1] - r.x0) / r.cell)); i++) set(i, j);
      }
    });
    if (!any) return null;
    return function(x, y) {
      var i = Math.round((x - r.x0) / r.cell), j = Math.round((y - r.y0) / r.cell);
      return i >= 0 && j >= 0 && i < r.nx && j < r.ny && on[j * r.nx + i] === 1;
    };
  }

  // ---- earthworks per metre: table over depth (> 0 fill) and cross slope ----

  function costTable(sec, p, deepest) {
    var step = 0.1, half = Math.ceil(deepest / step), nd = 2 * half + 1, SLOPES = 13, out = new Float32Array(nd * SLOPES);
    var a = sec.left, b = sec.right, n = 8, w = (a + b) / n, drop = sec.pavement;
    // half of what is moved counts as surplus or missing
    var cut = p.cut + p.away / 2, fill = p.fill + p.bring / 2;
    for (var d = 0; d < nd; d++) for (var c = 0; c < SLOPES; c++) {
      var h = (d - half) * step - drop, m = c * 0.05, sum = 0;
      for (var k = 0; k < n; k++) { var g = h + m * (-a + (k + 0.5) * w); sum += w * (g > 0 ? g * fill : -g * cut); }
      [h - m * a, h + m * b].forEach(function(e, side) {
        var s = e > 0 ? sec.slopeFill : sec.slopeCut, away = side ? m : -m;
        // terrain falls away from the edge on a fill, rises on a cut: longer slope
        var x = Math.max(0.2, 1 - s * (e > 0 ? away : -away));
        sum += e * e * s / 2 / x * (e > 0 ? fill : cut);
      });
      out[d * SLOPES + c] = sum;
    }
    return function(depth, slope) {
      var i = Math.round(depth / step) + half;
      return out[(i < 0 ? 0 : i >= nd ? nd - 1 : i) * SLOPES + Math.min(SLOPES - 1, Math.round(Math.abs(slope) / 0.05))];
    };
  }

  // ---- 1. corridor ----

  // The grid: nodes, terrain and slope along every step, allowed turns
  function lattice(o) {
    var A = o.points[0], B = o.points[o.points.length - 1], D = Math.hypot(B.x - A.x, B.y - A.y);
    var length = 0, i, k, d;
    for (i = 1; i < o.points.length; i++) length += Math.hypot(o.points[i].x - o.points[i - 1].x, o.points[i].y - o.points[i - 1].y);
    var grade = o.maxGrade * 0.9;                                  // room for curves, in plan and vertical
    var least = Math.max(5, 0.48 * o.minRadius), want = Math.max(least, length / 90);
    for (;; want *= 1.12) {
      // the end is a node; where it is at the start (a loop), any cell will do
      var n = D > 2 * want ? Math.max(1, Math.floor(D / want)) : 0, cell = n ? D / n : want;
      var ux = n ? (B.x - A.x) / D : 1, uy = n ? (B.y - A.y) / D : 0, reach = Math.ceil((length + 2 * o.aside) / cell) + 1;
      var dz = Math.min(grade * cell, Math.max(0.4, grade * cell / 2)), down = Math.ceil((o.down || o.depth) / dz), levels = down + Math.ceil((o.up || o.depth) / dz) + 1;
      var id = new Map(), X = [], Y = [], I = [], J = [], T = [];
      for (var j = -reach; j <= reach; j++) for (i = -reach; i <= reach; i++) {
        var x = A.x + (i * ux - j * uy) * cell, y = A.y + (i * uy + j * ux) * cell, t = o.terrain(x, y);
        if (!isFinite(t) || !o.inside(x, y) || o.blocked && !o.cross && o.blocked(x, y)) continue;
        id.set((j + reach) * 100000 + i + reach, X.length);
        X.push(x); Y.push(y); I.push(i); J.push(j); T.push(t);
      }
      if (X.length * 16 * levels <= (o.structures ? MAX_BUILT : MAX_STATES)) break;
    }
    var N = X.length, samples = Math.max(2, Math.min(8, Math.ceil(2.24 * cell / 12)));
    var g = { cell: cell, dz: dz, levels: levels, N: N, X: X, Y: Y, T: T, samples: samples, grade: grade,
              to: new Int32Array(N * 16).fill(-1), t: new Float32Array(N * 16 * samples), c: new Float32Array(N * 16 * samples), base: new Int32Array(N),
              shut: o.blocked && o.cross ? new Uint8Array(N * 16 * samples) : null };       // samples in a no-go area
    var z0 = o.terrain(A.x, A.y), edges = [-o.section.left - 1, 0, o.section.right + 1], fine = o.blocked ? Math.max(1, o.raster / 2) : 0;
    g.z0 = z0;
    for (k = 0; k < N; k++) g.base[k] = Math.round((T[k] - z0) / dz) - down;
    for (k = 0; k < N; k++) for (d = 0; d < 16; d++) {
      var next = id.get((J[k] + DIRS[d][1] + reach) * 100000 + I[k] + DIRS[d][0] + reach);
      if (next === undefined) continue;
      var dx = (X[next] - X[k]) / (LEN[d] * cell), dy = (Y[next] - Y[k]) / (LEN[d] * cell), good = true, L = LEN[d] * cell;
      for (var m = 0; m < samples && good; m++) {
        var u = (m + 0.5) / samples * L, px = X[k] + u * dx, py = Y[k] + u * dy, s = (k * 16 + d) * samples + m;
        var tl = o.terrain(px - 4 * dy, py + 4 * dx), tr = o.terrain(px + 4 * dy, py - 4 * dx);
        g.t[s] = o.terrain(px, py);
        g.c[s] = (tr - tl) / 8;
        good = isFinite(g.t[s]) && isFinite(g.c[s]);
      }
      for (var v = 0; fine && v <= L && good; v += fine) {
        var hit = edges.some(function(q) { return o.blocked(X[k] + v * dx + q * dy, Y[k] + v * dy - q * dx); });
        if (hit && g.shut) g.shut[(k * 16 + d) * samples + Math.min(samples - 1, Math.floor(v / L * samples))] = 1;
        else good = !hit;
      }
      if (good) g.to[k * 16 + d] = next;
    }
    // a turn is allowed when the smallest radius fits on half of both steps
    g.turns = DIRS.map(function(a, from) {
      var list = [];
      for (var q = -4; q <= 4; q++) {
        var b = (from + q + 16) % 16, angle = Math.abs(Math.atan2(a[0] * DIRS[b][1] - a[1] * DIRS[b][0], a[0] * DIRS[b][0] + a[1] * DIRS[b][1]));
        if (o.minRadius * Math.tan(angle / 2) <= Math.min(LEN[from], LEN[b]) * cell / 2 + 1e-9) list.push(b);
      }
      return list;
    });
    g.rise = LEN.map(function(l) { return Math.floor(l * cell * grade / dz + 1e-9); });
    // nodes of the points: the nearest one
    g.stops = o.points.map(function(p) {
      var best = -1, dist = Infinity;
      for (var q = 0; q < N; q++) { var e = Math.hypot(X[q] - p.x, Y[q] - p.y); if (e < dist) { dist = e; best = q; } }
      return dist <= cell ? best : -1;
    });
    return g;
  }

  // Binary heap of states with their cost
  function Heap() {
    var key = [], val = [];
    return {
      size: function() { return key.length; },
      push: function(k, v) {
        var i = key.length;
        key.push(k); val.push(v);
        while (i) {
          var p = (i - 1) >> 1;
          if (key[p] <= k) break;
          key[i] = key[p]; val[i] = val[p]; i = p;
        }
        key[i] = k; val[i] = v;
      },
      top: function() { return key[0]; },
      pop: function() {
        var out = val[0], k = key.pop(), v = val.pop(), n = key.length, i = 0;
        if (n) {
          for (;;) {
            var c = 2 * i + 1;
            if (c >= n) break;
            if (c + 1 < n && key[c + 1] < key[c]) c++;
            if (key[c] >= k) break;
            key[i] = key[c]; val[i] = val[c]; i = c;
          }
          key[i] = k; val[i] = v;
        }
        return out;
      }
    };
  }

  // Cheapest way through all stops, as [{ node, z }]; null where there is none. dear:
  // factor per node. Yields now and then
  function* way(g, o, dear) {
    var bend = 0.3 * o.prices.road * g.cell;                       // against needless turns, per step of direction
    var K = g.levels, size = g.N * 16 * K, table = o.table, shut = g.shut, stages = [], seeds = null, S = g.samples, i, d, k;
    for (var leg = 0; leg + 1 < g.stops.length; leg++) {
      var cost = new Float32Array(size).fill(Infinity), from = new Int32Array(size).fill(-1), done = new Uint8Array(size), heap = Heap(), end = g.stops[leg + 1], last = leg + 2 === g.stops.length;
      if (!seeds) {
        for (d = 0, seeds = []; d < 16; d++) seeds.push([(g.stops[0] * 16 + d) * K - g.base[g.stops[0]], 0]);
      }
      // A*: what the straight line to the stop costs at least
      var rest = new Float32Array(g.N);
      for (i = 0; i < g.N; i++) rest[i] = 0.9999 * (o.prices.road + 1) * Math.hypot(g.X[i] - g.X[end], g.Y[i] - g.Y[end]);
      seeds.forEach(function(s) { cost[s[0]] = s[1]; heap.push(s[1] + rest[Math.floor(s[0] / K) >> 4], s[0]); });
      // the end lies on the terrain; a point to pass may have any height, all
      // its states up to a margin go into the next leg
      var goal = Math.round((o.terrain(o.points[leg + 1].x, o.points[leg + 1].y) - g.z0) / g.dz), hits = [], limit = Infinity, count = 0;
      while (heap.size() && heap.top() <= limit) {
        var at = heap.pop();
        if (done[at]) continue;
        done[at] = 1;
        if (++count % 20000 === 0) yield;
        var nd = Math.floor(at / K), node = nd >> 4, dir = nd & 15, lev = at - nd * K + g.base[node], c0 = cost[at];
        if (node === end && (!last || lev === goal)) {
          hits.push([at, c0]);
          if (last) break;
          if (limit === Infinity) limit = c0 + 25 * g.cell * (o.prices.road + table(0, 0) + 1);
        }
        var turns = g.turns[dir];
        for (i = 0; i < turns.length; i++) {
          d = turns[i];
          var e = node * 16 + d, next = g.to[e];
          if (next < 0) continue;
          var turn = Math.abs(d - dir), extra = c0 + bend * Math.min(turn, 16 - turn);
          var L = LEN[d] * g.cell, up = g.rise[d], b = g.base[next];
          for (var dl = -up; dl <= up; dl++) {
            k = lev + dl - b;
            if (k < 0 || k >= K) continue;
            var to = (next * 16 + d) * K + k;
            if (done[to]) continue;
            for (var m = 0, sum = 0; m < S; m++) sum += table(g.z0 + (lev + dl * (m + 0.5) / S) * g.dz - g.t[e * S + m], g.c[e * S + m], shut !== null && shut[e * S + m] === 1);
            var c = extra + L * (o.prices.road + 1 + sum / S) * dear[next];
            if (c < cost[to]) { cost[to] = c; from[to] = at; heap.push(c + rest[next], to); }
          }
        }
      }
      if (!hits.length) return null;
      stages.push({ from: from, hits: hits });
      seeds = hits;
    }
    function at3(q) { var nd = Math.floor(q / K), node = nd >> 4; return { node: node, z: g.z0 + (q - nd * K + g.base[node]) * g.dz }; }
    // back along the parents; stages share the state at their stop
    var out = [], state = stages[stages.length - 1].hits[0][0];
    for (leg = stages.length - 1; leg >= 0; leg--) {
      for (var f = stages[leg].from; f[state] >= 0; state = f[state]) out.push(at3(state));
    }
    out.push(at3(state));
    return out.reverse();
  }

  // With bridges and tunnels: cost per metre is the cheapest of what is possible
  // at this depth (> 0 above the terrain); shut: no earthworks there
  function withStructures(table, o) {
    var p = o.prices, s = o.structures, drop = o.section.pavement, bridge = p.bridge + p.each / SPREAD, tunnel = p.tunnel + p.each / SPREAD;
    return function(depth, slope, shut) {
      var c = shut ? Infinity : table(depth, slope), h = depth - drop;
      if (h >= s.bridgeFrom && bridge < c) c = bridge;
      if (-h >= s.tunnelFrom && tunnel < c) c = tunnel;
      return c;
    };
  }

  // ---- 2. tangent points ----

  function lineDistance(p, a, b) {
    var dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy, u = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
    return Math.hypot(p.x - a.x - u * dx, p.y - a.y - u * dy);
  }

  function thin(P, eps) {
    var keep = [0, P.length - 1], stack = [[0, P.length - 1]];
    while (stack.length) {
      var s = stack.pop(), far = eps, at = -1;
      for (var k = s[0] + 1; k < s[1]; k++) { var d = lineDistance(P[k], P[s[0]], P[s[1]]); if (d > far) { far = d; at = k; } }
      if (at >= 0) { keep.push(at); stack.push([s[0], at], [at, s[1]]); }
    }
    return keep.sort(function(a, b) { return a - b; }).map(function(k) { return P[k]; });
  }

  // Radii of at least the smallest one where they fit, more where there is room
  function withRadii(P, o, cell) {
    var list = GEO.suggestRadii(P, { speed: 1, friction: 1, crossfall: 0, crossfallType: 'crown', vehicle: o.minRadius, deviation: cell / 3 });
    return P.map(function(p, i) { return { x: p.x, y: p.y, r: list[i] ? list[i].r : 0 }; });
  }

  // like: share of an axis that runs along routes found before
  function* tangents(nodes, o, cell, like) {
    // rough cost of tangent points, with a gradient along the terrain
    function rough(P) {
      var pts = withRadii(P, o, cell), axis = GEO.buildAxis(pts);
      if (!axis.ok) return { total: Infinity };
      var sum = 0;
      pts.forEach(function(p, i) { if (i && i < pts.length - 1 && p.r < o.minRadius * 0.999) sum += TIGHT; });
      o.points.forEach(function(p) { var l = GEO.locate(axis, p.x, p.y), q = l ? Math.abs(l.q) : 1e3; sum += Math.max(0, q - o.near) * 1e6; });
      var grid = EARTH.layout(axis, o.section, { ds: Math.max(3, axis.length / 120), dq: 2, band: o.band }), T = new Float64Array(grid.x.length);
      for (var i = 0; i < T.length; i++) T[i] = o.terrain(grid.x[i], grid.y[i]);
      EARTH.fillGaps(grid, T);
      var line = EARTH.axisTerrain(grid, T), v = withGrade(line);
      if (!o.structures) return v;
      // along the heights of the way, which knows where a bridge or tunnel is
      var w = withGrade(line.map(function(q, i) {
        var at = grid.slices[i], z = q.z, near = Infinity;
        for (var k = 1; k < nodes.length; k++) {
          var a = nodes[k - 1], b = nodes[k], dx = b.x - a.x, dy = b.y - a.y, u = Math.max(0, Math.min(1, ((at.x - a.x) * dx + (at.y - a.y) * dy) / (dx * dx + dy * dy))), d = Math.hypot(at.x - a.x - u * dx, at.y - a.y - u * dy);
          if (d < near) { near = d; z = a.z + u * (b.z - a.z); }
        }
        return { s: q.s, z: z };
      }));
      return w.total < v.total ? w : v;

      function withGrade(line) {
      var fit = GEO.fitProfile(line, axis.start, axis.end, { maxGrade: o.maxGrade, h: o.minCurve });
      // exactly on the terrain at both ends, not on the average of the first metres
      if (fit) [0, fit.length - 1].forEach(function(k) { var p = pts[k && pts.length - 1]; fit[k].z = Math.round(o.terrain(p.x, p.y) * 100) / 100; });
      var profile = fit && GEO.buildProfile(fit);
      if (!profile || !profile.ok) return { total: Infinity };
      var r = EARTH.compute(grid, profile, o.section, T, { bulking: o.bulking, overlaps: false });
      var more = sum, built = 0, made = r;
      if (o.structures) {
        made = OPT.place(r.slices, o, OPT.scaleOf(o, 0));
        more += made.faults * 1e6;
        built = OPT.structureCost(made.structures, o.prices);
      } else if (o.blocked) r.slices.forEach(function(sl) { if (OPT.touches(o.blocked, sl)) more += (sl.s1 - sl.s0) * 1e5; });
      profile.points.slice(0, -1).forEach(function(p, k) { more += Math.max(0, Math.abs(p.g2) - o.maxGrade - 0.001) * (profile.points[k + 1].s - p.s) * 1e5; });
      return { total: (OPT.costOf(made.cut, made.fill, axis.length, o.bulking, o.prices) + built) * (1 + 0.35 * like(axis)) + more, points: pts, grade: fit };
      }
    }
    var best = { total: Infinity }, P = null;
    for (var eps = 2; eps > 0.1; eps /= 1.6) {
      var Q = thin(nodes, eps * cell), v = rough(Q);
      if (v.total < best.total * 0.995) { best = v; P = Q; }
      yield;
    }
    if (!P) return null;
    for (var again = true; again;) {
      again = false;
      for (var i = 1; i + 1 < P.length; i++) {
        var less = P.filter(function(p, k) { return k !== i; }), w = rough(less);
        if (w.total <= best.total * 1.02) { best = w.total < best.total ? w : Object.assign(w, { total: best.total }); P = less; again = true; i--; }
        yield;
      }
    }
    return best;
  }

  // ---- 5. how different routes are ----

  function points(axis, step) {
    for (var n = Math.max(2, Math.ceil(axis.length / step)), i = 0, out = []; i <= n; i++) out.push(GEO.pointAt(axis, axis.start + axis.length * i / n));
    return out;
  }
  // Share of the points of a that are farther than dist from b
  function apart(a, b, dist) {
    return a.filter(function(p) { return !b.some(function(q) { return Math.hypot(p.x - q.x, p.y - q.y) <= dist; }); }).length / a.length;
  }

  // problem:
  //   points [{ x, y }] start, points to pass, end; near (m) for those in between
  //   raster { x0, y0, cell, nx, ny, h } terrain, aside (m) how far from the
  //   line through the points routes may lie
  //   section, bulking, maxGrade (decimal), minRadius, minCurve (m), prices as
  //   in route-optimize.js
  //   areas [[ring, hole, …]] not to be touched, count (routes), depth (m)
  //   structures { bridgeFrom, tunnelFrom } or nothing, cross: as in
  //   route-optimize.js; prices then also bridge, tunnel, each
  //   With structures, routes without any come first, as a comparison and since
  //   the grid is finer then; count holds for both together.
  // Generator; yields { share, text } or { route }. route: { points, grade,
  // cost, cut, fill, length, steep, radius, topsoil, structures (as in the
  // section), bridges, tunnels (m) }
  function* search(problem) {
    if (!problem.structures) { yield* deeper(problem, [], problem.count || 4); return; }
    var found = [], count = problem.count || 4, reason = null;
    try {
      yield* deeper(Object.assign({}, problem, { structures: null, cross: false }), found, Math.max(1, Math.floor(count / 2)));
    } catch (e) { reason = e; }
    var before = found.length;
    try {
      yield* looking(problem, found, count);
    } catch (e) { if (!before) throw reason && !/^No /.test(reason.message) ? reason : e; }
  }

  // Without a way near the terrain once more with higher fills and deeper cuts
  function* deeper(problem, found, count) {
    try {
      yield* looking(problem, found, count);
    } catch (e) {
      if (problem.depth || !/^No (way|route)/.test(e.message)) throw e;
      yield* looking(Object.assign({}, problem, { depth: DEEPER }), found, count);
    }
  }

  // found: routes so far, [{ pts, built }]; stops at count
  function* looking(problem, found, count) {
    var o = Object.assign({ near: 10, bulking: 1, minCurve: 500, areas: [], depth: 8, budget: 5000 }, problem, { count: count });
    o.section = Object.assign({}, o.section, { parts: [], structures: [] });
    if (!o.structures) { o.structures = null; o.cross = false; }
    o.raster = problem.raster.cell;
    o.terrain = function(x, y) { return OPT.rasterAt(problem.raster, x, y); };
    o.blocked = o.areas.length ? mask(problem.raster, o.areas) : null;
    o.band = Math.max(20, Math.min(60, Math.ceil(o.depth * Math.max(o.section.slopeCut, o.section.slopeFill) * 1.3)));
    o.inside = function(x, y) { return o.points.some(function(p, i) { return i && lineDistance({ x: x, y: y }, o.points[i - 1], p) <= o.aside; }); };
    o.table = costTable(o.section, o.prices, o.depth * 2 + 2);
    if (o.structures) {
      // nothing is gained above the highest or below the lowest terrain
      for (var low = Infinity, high = -Infinity, h = problem.raster.h, c = 0; c < h.length; c++) { if (h[c] < low) low = h[c]; if (h[c] > high) high = h[c]; }
      var most = Math.max(o.depth, Math.min(MAX_HIGH, high - low));
      o.band = OPT.bandFor(o.section, o.prices, o.structures);
      o.up = o.prices.bridge ? Math.max(most, o.structures.bridgeFrom + 2) : most;
      o.down = most;
      o.table = withStructures(costTable(o.section, o.prices, most * 2 + 2), o);
    }
    o.points.forEach(function(p, i) {
      var name = i === 0 ? 'The start' : i === o.points.length - 1 ? 'The end' : 'Point ' + (i + 1);
      if (!isFinite(o.terrain(p.x, p.y))) throw new Error('No terrain height at point ' + (i + 1));
      if (o.blocked && (!o.cross || i === 0 || i === o.points.length - 1) && o.blocked(p.x, p.y)) throw new Error(name + ' lies in a no-go area');
    });
    yield { share: 0, text: 'Preparing the grid' };
    var g = lattice(o);
    var lost = g.stops.findIndex(function(s) { return s < 0; });
    if (lost >= 0) throw new Error('Point ' + (lost + 1) + ' cannot be reached: too close to a no-go area or to missing terrain');
    var dear = new Float32Array(g.N).fill(1), had = found.length, wide = Math.max(2.5 * g.cell, 0.06 * g.cell * Math.sqrt(g.N)), tries = o.count - had + 3;

    for (var t = 0; t < tries && found.length < o.count; t++) {
      var share = Math.max(found.length / o.count, t / tries), text = 'Route ' + (found.length + 1) + ' of up to ' + (problem.count || 4) + (o.structures ? ', with bridges and tunnels' : '');
      yield { share: share, text: text + ': corridor' };
      var run = way(g, o, dear), r;
      while (!(r = run.next()).done) yield { share: share, text: text + ': corridor' };
      if (!r.value) {
        if (t && found.length > had) break;
        throw new Error('No way found within these limits: allow a larger grade, a smaller radius or a wider search');
      }
      var line = r.value.map(function(k) { return { x: g.X[k.node], y: g.Y[k.node], z: k.z }; });
      Object.assign(line[0], { x: o.points[0].x, y: o.points[0].y });
      Object.assign(line[line.length - 1], { x: o.points[o.points.length - 1].x, y: o.points[o.points.length - 1].y });
      // dearer from now on, whether this one is taken or not
      for (var k = 0; k < g.N; k++) {
        for (var m = 1, near = Infinity; m < line.length && near > wide; m++) near = Math.min(near, lineDistance({ x: g.X[k], y: g.Y[k] }, line[m - 1], line[m]));
        // all routes meet at the points, so not there
        var stop = Math.min.apply(null, o.points.map(function(p) { return Math.hypot(p.x - g.X[k], p.y - g.Y[k]); }));
        if (near <= wide && stop > wide) dear[k] *= 1.35;
      }
      run = tangents(line, o, g.cell, function(axis) {
        return found.length ? 1 - Math.min.apply(null, found.map(function(f) { return apart(points(axis, 25), f.pts, wide / 2); })) : 0;
      });
      while (!(r = run.next()).done) yield { share: share, text: text + ': tangent points' };
      if (!r.value) continue;
      var out = yield* refine(r.value, o, g.cell, share, text);
      if (!out) continue;
      var pts = points(out.axis, 10), built = out.bridges + out.tunnels;
      if (found.some(function(f) { return Math.abs(f.built - built) < 20 && apart(pts, f.pts, wide / 2) < 0.2; })) continue;
      found.push({ pts: pts, built: built });
      delete out.axis;
      yield { share: found.length / o.count, text: text, route: out };
    }
    if (found.length === had) throw new Error('No route keeps these limits: allow a larger grade, a smaller radius or a wider search');
  }

  // ---- 3. and 4. ----

  function* refine(start, o, cell, share, text) {
    var last = start.points.length - 1, problem = {
      points: start.points, grade: start.grade, section: o.section, bulking: o.bulking, band: o.band, terrain: o.terrain,
      maxGrade: o.maxGrade, minCurve: o.minCurve, minRadius: start.points.map(function(p, i) { return i && i < last ? o.minRadius : 0; }),
      radii: true, shift: 1.5 * cell, prices: o.prices, budget: o.budget, blocked: o.blocked, cross: o.cross, structures: o.structures,
      near: o.points.slice(1, -1).map(function(p) { return { x: p.x, y: p.y, dist: o.near }; })
    };
    var run = OPT.create(problem);
    while (run.step()) yield { share: share, text: text + ': ' + run.tried + ' variants' };
    // a limit is broken by what was found, or by a radius from the start
    if (!run.best.fine || run.best.points.some(function(p, i) { return i && i < last && p.r < o.minRadius * 0.99; })) return null;
    var best = OPT.tidy(run.best, problem), fine = { ds: 1, dq: 0.5, band: o.band };
    if (!best.axis.ok) return null;
    while (best.axis.length / fine.ds * 2 * o.band / fine.dq > 400000) { fine.ds *= 2; fine.dq *= 2; }
    var m = OPT.measure(best, problem, fine);
    if (!m) return null;
    var r = m.result, profile = m.profile;
    function built(type) { return r.structures.reduce(function(sum, b) { return b.type === type ? sum + b.s1 - b.s0 : sum; }, 0); }
    var bends = best.axis.elements.filter(function(e) { return e.k0; }).map(function(e) { return 1 / Math.abs(e.k0); });
    return {
      points: best.points, grade: best.grade, axis: best.axis, cut: r.cut, fill: r.fill, topsoil: r.topsoil, length: best.axis.length,
      structures: m.section.structures, bridges: built('bridge'), tunnels: built('tunnel'),
      cost: OPT.costOf(r.cut, r.fill, best.axis.length, o.bulking, o.prices) + (r.structures.length ? OPT.structureCost(r.structures, o.prices) : 0), maxCut: r.maxCut, maxFill: r.maxFill,
      radius: bends.length ? Math.min.apply(null, bends) : null,
      steep: profile.points.slice(0, -1).reduce(function(m, p) { return Math.max(m, Math.abs(p.g2)); }, 0),
      overlap: r.warnings.some(function(w) { return w.code === 'overlap'; })
    };
  }

  // In a worker: the problem comes as a message, answers are { share, text },
  // { route }, { done } or { error }
  function serve(self) {
    self.onmessage = function(e) {
      try {
        for (var run = search(e.data), told = 0, r; !(r = run.next()).done;) {
          if (r.value && r.value.route) self.postMessage({ route: r.value.route });
          else if (r.value && Date.now() - told > 200) { told = Date.now(); self.postMessage(r.value); }
        }
        self.postMessage({ done: true });
      } catch (err) {
        self.postMessage({ error: err.message });
      }
    };
  }

  return { search: search, mask: mask, serve: serve };
})(typeof ROUTE_GEOMETRY !== 'undefined' ? ROUTE_GEOMETRY : require('./route-geometry.js'),
   typeof ROUTE_EARTHWORKS !== 'undefined' ? ROUTE_EARTHWORKS : require('./route-earthworks.js'),
   typeof ROUTE_OPTIMIZE !== 'undefined' ? ROUTE_OPTIMIZE : require('./route-optimize.js'));

if (typeof module !== 'undefined' && module.exports) module.exports = ROUTE_SEARCH;
