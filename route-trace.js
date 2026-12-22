/**
 * geoBIM.app
 * © 2026 Christof Lorenz
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */


// ===============================
// ROUTE TRACE
// Turns a traced line — points set along a track, or a rough line — into
// tangent points with radii, as route-geometry.js uses them. No page and no
// Cesium needed, also runs in Node (tools/route-check.js).
//
//   1. corners of the line (Douglas-Peucker) as first tangent points
//   2. positions and radii by least squares of the distances from the traced
//      points to the axis (Levenberg-Marquardt)
//   3. another tangent point where a traced point is too far off, fewer where
//      the line still fits without: as few elements as the tolerance allows
//   4. radii below TIGHT raised where the tolerance allows, all radii rounded,
//      positions fitted once more
//
// The first and the last traced point are kept. Only the traced points count,
// not the straight lines between them. A turn of 180° needs two tangent points,
// so one never bends by more than MAX_BEND.
// ===============================
'use strict';

var ROUTE_TRACE = (function() {

  var MAX_BEND = 2.5;            // radians, about 143°
  var MIN_RADIUS = 1, MAX_RADIUS = 10000;
  var NEAR = 3;                  // tangent points to each side that give way in a trial
  var TIGHT = 10;                // m, smaller radii only where the line asks for them
  var MIN_LEG = 0.5;             // m between tangent points

  function wrap(a) { return a - 2 * Math.PI * Math.round(a / (2 * Math.PI)); }

  // Straights and curves of tangent points [{ x, y, r }]; radii that do not fit
  // are reduced on the way. null where the points make no axis
  function shape(P) {
    var n = P.length, legs = [], bends = [], i;
    for (i = 0; i + 1 < n; i++) {
      var dx = P[i + 1].x - P[i].x, dy = P[i + 1].y - P[i].y, len = Math.hypot(dx, dy);
      if (!(len >= MIN_LEG)) return null;
      legs.push({ ux: dx / len, uy: dy / len, len: len });
    }
    for (i = 0; i < n; i++) {
      var b = { t: 0, side: 1, c: 0 };
      if (i > 0 && i < n - 1) {
        var u = legs[i - 1], v = legs[i], d = Math.atan2(u.uy * v.ux - u.ux * v.uy, u.ux * v.ux + u.uy * v.uy);   // > 0 to the right
        if (Math.abs(d) > MAX_BEND) return null;
        b.c = Math.tan(Math.abs(d) / 2);
        b.side = d < 0 ? -1 : 1;
        b.t = P[i].r * b.c;
      }
      bends.push(b);
    }
    var fit = legs.map(function(l, k) { return Math.min(1, l.len * 0.999999 / Math.max(1e-9, bends[k].t + bends[k + 1].t)); });
    for (i = 1; i < n - 1; i++) {
      var s = Math.min(fit[i - 1], fit[i]);
      bends[i].t *= s;
      bends[i].r = P[i].r * s;
    }
    return { P: P, legs: legs, bends: bends };
  }

  // Signed distance (> 0 right) of a point from leg j and its two curves
  function offset(S, j, x, y) {
    var best = Infinity, l = S.legs[j], a = S.P[j], dx = x - a.x, dy = y - a.y;
    var along = dx * l.ux + dy * l.uy, q = dx * l.uy - dy * l.ux, from = S.bends[j].t, to = l.len - S.bends[j + 1].t;
    var out = along < from ? from - along : along > to ? along - to : 0;
    best = out ? (q < 0 ? -1 : 1) * Math.hypot(q, out) : q;
    for (var i = j; i <= j + 1; i++) {
      var b = S.bends[i];
      if (!(b.t > 0)) continue;
      var u = S.legs[i - 1], v = S.legs[i], p = S.P[i], ex = x - p.x, ey = y - p.y;
      if (ex * u.ux + ey * u.uy < -b.t || ex * v.ux + ey * v.uy > b.t) continue;       // beside the curve
      // centre: from the start of the curve to its inner side
      var cx = p.x - b.t * u.ux + b.side * b.r * u.uy, cy = p.y - b.t * u.uy - b.side * b.r * u.ux;
      var d = b.side * (b.r - Math.hypot(x - cx, y - cy));
      if (Math.abs(d) < Math.abs(best)) best = d;
    }
    return best;
  }

  // Distances of all traced points. leg: leg of each, searched one leg to both
  // sides, never backwards along the line; next: gets the new legs
  function distances(S, T, leg, next) {
    var m = S.legs.length, f = new Float64Array(T.length), low = 0;
    for (var k = 0; k < T.length; k++) {
      var best = Infinity, at = leg[k];
      for (var j = Math.max(low, leg[k] - 1); j <= Math.min(m - 1, Math.max(low, leg[k] + 1)); j++) {
        var d = offset(S, j, T[k].x, T[k].y);
        if (Math.abs(d) < Math.abs(best) - 1e-12) { best = d; at = j; }
      }
      f[k] = best;
      low = at;
      if (next) next[k] = at;
    }
    return f;
  }

  function sum2(f) { var s = 0; for (var i = 0; i < f.length; i++) s += f[i] * f[i]; return s; }
  function worst(f) { var k = 0; for (var i = 1; i < f.length; i++) if (Math.abs(f[i]) > Math.abs(f[k])) k = i; return k; }

  // Solves A·x = b in place (A symmetric, positive definite); false if not
  function solve(A, b, n) {
    var i, j, k, s;
    for (j = 0; j < n; j++) {
      for (s = A[j * n + j], k = 0; k < j; k++) s -= A[j * n + k] * A[j * n + k];
      if (!(s > 0)) return false;
      var d = A[j * n + j] = Math.sqrt(s);
      for (i = j + 1; i < n; i++) {
        for (s = A[i * n + j], k = 0; k < j; k++) s -= A[i * n + k] * A[j * n + k];
        A[i * n + j] = s / d;
      }
    }
    for (i = 0; i < n; i++) { for (s = b[i], k = 0; k < i; k++) s -= A[i * n + k] * b[k]; b[i] = s / A[i * n + i]; }
    for (i = n - 1; i >= 0; i--) { for (s = b[i], k = i + 1; k < n; k++) s -= A[k * n + i] * b[k]; b[i] = s / A[i * n + i]; }
    return true;
  }

  // Least squares over the inner tangent points: position and, unless fixed,
  // the logarithm of the radius. o.at: only the tangent points around this one,
  // the others stay (much faster on long lines). Result { P, leg, f, cost, max } or null
  function adjust(P, T, leg, o) {
    var S = shape(P), per = o.fixed ? 2 : 3, first = 1, last = P.length - 2;
    if (o.at) { first = Math.max(first, o.at - NEAR); last = Math.min(last, o.at + NEAR); }
    var n = Math.max(0, last - first + 1) * per;
    if (!S) return null;
    var now = leg.slice(), f = distances(S, T, leg, now), cost = sum2(f), lambda = 1e-3;
    function moved(step) {
      return P.map(function(p, i) {
        if (i < first || i > last) return p;
        var k = (i - first) * per;
        return { x: p.x + step[k], y: p.y + step[k + 1], r: o.fixed ? p.r : Math.max(MIN_RADIUS, Math.min(MAX_RADIUS, S.bends[i].r > 0 ? S.bends[i].r * Math.exp(Math.max(-1, Math.min(1, step[k + 2]))) : p.r)) };
      });
    }
    for (var round = 0; round < o.rounds && n > 0; round++) {
      // derivatives; a tangent point only moves the traced points near it
      var J = [], H = new Float64Array(n * n), g = new Float64Array(n), step = new Float64Array(n), k, a, b;
      for (a = 0; a < n; a++) {
        var i = Math.floor(a / per) + first, h = a % per === 2 ? 1e-5 : 1e-4;
        step[a] = h;
        var S1 = shape(moved(step)), col = { from: -1, d: [] };
        step[a] = 0;
        for (k = 0; k < T.length && S1; k++) {
          if (now[k] < i - 2 || now[k] > i + 1) { if (col.from >= 0) break; continue; }
          if (col.from < 0) col.from = k;
          var d = Infinity;
          for (var j = Math.max(0, now[k] - 1); j <= Math.min(S1.legs.length - 1, now[k] + 1); j++) {
            var v = offset(S1, j, T[k].x, T[k].y);
            if (Math.abs(v) < Math.abs(d)) d = v;
          }
          col.d.push((d - f[k]) / h);
        }
        J.push(col);
      }
      for (a = 0; a < n; a++) {
        if (J[a].from < 0) continue;
        for (k = 0; k < J[a].d.length; k++) g[a] -= J[a].d[k] * f[J[a].from + k];
        for (b = Math.max(0, a - 6 * per); b <= a; b++) {
          if (J[b].from < 0) continue;
          var lo = Math.max(J[a].from, J[b].from), hi = Math.min(J[a].from + J[a].d.length, J[b].from + J[b].d.length), s = 0;
          for (k = lo; k < hi; k++) s += J[a].d[k - J[a].from] * J[b].d[k - J[b].from];
          H[a * n + b] = H[b * n + a] = s;
        }
      }
      var better = false, gain = 0;
      for (var trial = 0; trial < 8 && !better; trial++) {
        var A = H.slice(), x = g.slice();
        for (a = 0; a < n; a++) A[a * n + a] += lambda * (H[a * n + a] + 1e-3);
        var P1 = solve(A, x, n) ? moved(x) : null, S2 = P1 && shape(P1), legs2 = now.slice(), f2 = S2 && distances(S2, T, now, legs2), c2 = f2 ? sum2(f2) : Infinity;
        if (c2 < cost) {
          gain = (cost - c2) / cost;
          P = P1; S = S2; f = f2; cost = c2; now = legs2;
          lambda = Math.max(1e-9, lambda / 5);
          better = true;
        } else lambda *= 6;
      }
      if (!better || gain < 1e-5 || cost < 1e-16 * T.length) break;
      if (o.goal && round >= 6 && Math.abs(f[worst(f)]) > 4 * o.goal) break;             // will not get there
    }
    var out = P.map(function(p, i) { return { x: p.x, y: p.y, r: i && i < P.length - 1 ? (S.bends[i].r > 0 ? S.bends[i].r : p.r) : 0 }; });
    return { P: out, leg: now, f: f, cost: cost, max: Math.abs(f[worst(f)]) };
  }

  // Indices of the corners of a line
  function corners(T, eps) {
    var keep = [0, T.length - 1], stack = [[0, T.length - 1]];
    while (stack.length) {
      var a = stack[stack.length - 1][0], b = stack.pop()[1], far = 0, at = -1, L = Math.hypot(T[b].x - T[a].x, T[b].y - T[a].y);
      for (var k = a + 1; k < b; k++) {
        var dx = T[k].x - T[a].x, dy = T[k].y - T[a].y, u = L ? Math.max(0, Math.min(1, (dx * (T[b].x - T[a].x) + dy * (T[b].y - T[a].y)) / (L * L))) : 0;
        var d = Math.hypot(dx - u * (T[b].x - T[a].x), dy - u * (T[b].y - T[a].y));
        if (d > far) { far = d; at = k; }
      }
      if (far > eps) { keep.push(at); stack.push([a, at], [at, b]); }
    }
    return keep.sort(function(p, q) { return p - q; });
  }

  // Radius that uses a share of the shorter leg
  function startRadius(P, i, share) {
    var a = P[i - 1], p = P[i], b = P[i + 1];
    var d = Math.abs(wrap(Math.atan2(b.x - p.x, b.y - p.y) - Math.atan2(p.x - a.x, p.y - a.y)));
    var leg = Math.min(Math.hypot(p.x - a.x, p.y - a.y), Math.hypot(b.x - p.x, b.y - p.y));
    return Math.max(MIN_RADIUS, Math.min(MAX_RADIUS, share * leg / Math.max(1e-3, Math.tan(Math.min(MAX_BEND, d) / 2))));
  }

  // One more tangent point near traced point k
  function insert(fit, T, k, o) {
    var best = null, m = fit.P.length - 1;
    [fit.leg[k] - 1, fit.leg[k], fit.leg[k] + 1].forEach(function(j) {
      if (j < 0 || j >= m) return;
      var P = fit.P.slice(), at = { x: T[k].x, y: T[k].y, r: 0 };
      P.splice(j + 1, 0, at);
      at.r = startRadius(P, j + 1, 0.45);
      var leg = fit.leg.map(function(l, i) { return l > j ? l + 1 : l === j && i >= k ? j + 1 : l; });
      var r = adjust(P, T, leg, { rounds: o.rounds, at: j + 1 });
      if (r && (!best || r.cost < best.cost)) best = r;
    });
    return best;
  }

  // Without tangent point i, or with i and i + 1 as one where their outer legs meet
  function without(fit, T, i, join, o) {
    var P = fit.P.slice(), leg;
    if (!join) {
      P.splice(i, 1);
      leg = fit.leg.map(function(l) { return l >= i ? l - 1 : l; });
    } else {
      var a = P[i - 1], b = P[i], c = P[i + 1], d = P[i + 2], ux = b.x - a.x, uy = b.y - a.y, vx = d.x - c.x, vy = d.y - c.y, det = ux * vy - uy * vx;
      var w = det ? ((c.x - a.x) * vy - (c.y - a.y) * vx) / det : -1;
      if (!(w > 1)) return null;
      var at = { x: a.x + w * ux, y: a.y + w * uy, r: (b.r + c.r) / 2 };
      if (!((d.x - at.x) * vx + (d.y - at.y) * vy > 0)) return null;
      P.splice(i, 2, at);
      var mid = fit.leg.map(function(l, k) { return l === i ? k : -1; }).filter(function(k) { return k >= 0; }), half = mid[Math.floor(mid.length / 2)];
      leg = fit.leg.map(function(l, k) { return l > i ? l - 1 : l === i ? (k < half ? i - 1 : i) : l; });
    }
    return adjust(P, T, leg, { rounds: o.rounds, goal: o.goal, at: i });
  }

  function roundRadius(r, how) { return r >= 100 ? how(r / 5) * 5 : r >= 10 ? how(r) : how(r * 10) / 10; }

  // points: [{ x, y }] in metres, tolerance in metres.
  // Result { points: [{ x, y, r }], max, ok }: max is the largest distance of a
  // traced point from the axis, ok whether it is within the tolerance
  function fit(points, tolerance) {
    var T = points.filter(function(p, i) { return !i || Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) > 0.05; });
    if (T.length < 2) throw new Error('The traced line is too short');
    // small numbers keep the digits
    var ox = T[0].x, oy = T[0].y;
    T = T.map(function(p) { return { x: p.x - ox, y: p.y - oy }; });
    var opts = { rounds: 25 }, quick = { rounds: 25, goal: tolerance }, best = null;
    // finer corners where the first ones lead nowhere, or bend too sharply for
    // one tangent point
    for (var eps = 2 * tolerance; !(best && best.max <= tolerance) && eps > tolerance / 64; eps /= 2) {
      var tried = refine(start(corners(T, eps)));
      if (tried && (!best || tried.max < best.max)) best = tried;
    }
    if (!best) throw new Error('No axis fits this line: it turns back on itself');

    function start(ids) {
      var P = ids.map(function(k) { return { x: T[k].x, y: T[k].y, r: 0 }; });
      for (var i = 1; i < P.length - 1; i++) P[i].r = startRadius(P, i, 0.45);
      var at = 0, leg = T.map(function(p, k) { while (at < ids.length - 2 && k >= ids[at + 1]) at++; return at; });
      return adjust(P, T, leg, opts);
    }
    // more points until everything is within the tolerance
    function refine(now) {
      for (var tries = 0; now && now.max > tolerance && tries < T.length; tries++) {
        var order = Array.from(now.f, function(v, k) { return k; }).sort(function(a, b) { return Math.abs(now.f[b]) - Math.abs(now.f[a]); }), next = null;
        for (var c = 0; c < 3 && c < order.length && !next; c++) {
          next = insert(now, T, order[c], opts);
          if (next && next.cost >= now.cost * 0.999) next = null;
        }
        if (!next) break;
        now = next;
        if (now.max <= tolerance || tries % 4 === 3) now = adjust(now.P, T, now.leg, opts) || now;
      }
      return now;
    }

    // fewer points as long as it still fits
    var limit = Math.max(tolerance, best.max), i;
    for (var again = true; again;) {
      again = false;
      for (i = 1; i < best.P.length - 1; i++) {
        var less = without(best, T, i, false, quick);
        if (!(less && less.max <= limit) && i + 2 < best.P.length) less = without(best, T, i, true, quick);
        if (less && less.max <= limit) { best = less; again = true; i = Math.max(0, i - 2); }
      }
    }

    // very small radii larger, as far as the line allows
    function withRadius(i, r) {
      var out = adjust(best.P.map(function(p, k) { return k === i ? { x: p.x, y: p.y, r: r } : p; }), T, best.leg, { rounds: 25, fixed: true, at: i });
      return out && out.max <= limit && out.P[i].r > best.P[i].r * 1.05 ? out : null;
    }
    for (i = 1; i < best.P.length - 1; i++) {
      if (best.P[i].r >= TIGHT) continue;
      for (var want = TIGHT, more = null; want > best.P[i].r * 1.1 && !more; want *= 0.7) more = withRadius(i, want);
      if (more) best = more;
    }

    // even radii, all or none
    var kept = [Math.round, Math.floor].some(function(how) {
      var want = best.P.map(function(p) { return { x: p.x, y: p.y, r: roundRadius(p.r, how) }; });
      var even = adjust(want, T, best.leg, { rounds: 25, fixed: true });
      if (!even || even.max > limit || !even.P.every(function(p, k) { return Math.abs(p.r - want[k].r) < 1e-6; })) return false;
      best = even;
      return true;
    });
    return {
      points: best.P.map(function(p) { return { x: p.x + ox, y: p.y + oy, r: kept ? Math.round(p.r * 10) / 10 : Math.floor(p.r * 1000) / 1000 }; }),
      max: best.max, ok: best.max <= tolerance
    };
  }

  return { fit: fit };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = ROUTE_TRACE;
