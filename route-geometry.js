/**
 * geoBIM.app
 * © 2026 Christof Lorenz
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// ===============================
// ROUTE GEOMETRY (axis and gradient of a route)
// Pure calculation: no user interface, no Cesium, no BimViewer. Runs in the
// browser (global ROUTE_GEOMETRY) and in Node (tools/route-check.js).
// Loaded before route-earthworks.js and route-design.js.
//
// Coordinates: x = east, y = north in metres of the projected system the route
// is exported in (UTM, RD New), so radii and stations are exact there. Lengths
// are grid lengths; in UTM they differ from true lengths by up to 0.4 ‰.
//
// Signs: azimuths in radians, clockwise from north. Curvature k > 0 is a right
// curve, offset q > 0 lies right of the axis. The inside of a curve is
// therefore always where k·q > 0, and an area element is (1 − k·q)·ds·dq.
//
// Elements: { type, s0, length, x, y, az, k0, k1 } — start station, length,
// start point, start azimuth, curvature at start and end. 'line' has
// k0 = k1 = 0, 'arc' k0 = k1 ≠ 0. A clothoid will be 'spiral' with k0 ≠ k1
// (A² = L / |k1 − k0|); the list has room for it, elementAt() rejects it.
//
// Results are { ok, errors, warnings, … }; errors carry a code, the index of
// the point concerned and the largest value that would fit.
// ===============================
'use strict';

var ROUTE_GEOMETRY = (function() {

  var EPS_LEN = 1e-6;            // m
  var EPS_ANGLE = 1e-9;          // rad: straighter counts as no bend
  var EPS_REVERSAL = 1e-4;       // rad: this close to a U-turn has no usable curve
  var TWO_PI = 2 * Math.PI;

  function sinc(v) { return Math.abs(v) < 1e-8 ? 1 : Math.sin(v) / v; }

  // Angle in (−π, π]
  function wrap(a) {
    a = a % TWO_PI;
    return a > Math.PI ? a - TWO_PI : (a <= -Math.PI ? a + TWO_PI : a);
  }

  // Two neighbouring tangent lengths t[i] = c[i]·v[i] have to fit into the
  // distance between their points. For each pair that does not: error with the
  // largest v of either point while the other one stays as it is.
  function checkTangents(t, c, dist, code, errors) {
    for (var i = 0; i + 1 < t.length; i++) {
      if (t[i] + t[i + 1] <= dist[i] + EPS_LEN) continue;
      errors.push({
        code: code, index: i, needed: t[i] + t[i + 1], available: dist[i],
        maxFirst: c[i] > 0 ? Math.max(0, (dist[i] - t[i + 1]) / c[i]) : null,
        maxSecond: c[i + 1] > 0 ? Math.max(0, (dist[i] - t[i]) / c[i + 1]) : null
      });
    }
  }

  // ===============================
  // AXIS
  // ===============================

  // points: [{ x, y, r }] tangent points, r = radius (ignored at both ends).
  // Per point the result has delta (deflection, > 0 right), t (tangent length)
  // and, where there is a curve, s1 / s2 (stations of its start and end).
  function buildAxis(points, startStation) {
    var errors = [], warnings = [], n = points.length, i;
    var res = { ok: false, errors: errors, warnings: warnings, elements: [], points: [],
                start: startStation || 0, end: startStation || 0, length: 0 };
    if (n < 2) { errors.push({ code: 'too-few-points' }); return res; }
    for (i = 0; i < n; i++) {
      if (!isFinite(points[i].x) || !isFinite(points[i].y)) errors.push({ code: 'bad-point', index: i });
      if (i > 0 && i < n - 1 && !(isFinite(points[i].r || 0) && (points[i].r || 0) >= 0)) errors.push({ code: 'bad-radius', index: i });
    }
    if (errors.length) return res;

    var az = [], dist = [], t = [], c = [], delta = [];
    for (i = 0; i + 1 < n; i++) {
      var dx = points[i + 1].x - points[i].x, dy = points[i + 1].y - points[i].y;
      dist.push(Math.hypot(dx, dy));
      az.push(Math.atan2(dx, dy));
      if (dist[i] < EPS_LEN) errors.push({ code: 'duplicate-point', index: i + 1 });
    }
    if (errors.length) return res;
    for (i = 0; i < n; i++) {
      var d = i > 0 && i < n - 1 ? wrap(az[i] - az[i - 1]) : 0, r = points[i].r || 0;
      if (Math.abs(d) < EPS_ANGLE) d = 0;
      if (Math.PI - Math.abs(d) < EPS_REVERSAL) { errors.push({ code: 'reversal', index: i }); d = 0; }
      delta.push(d);
      c.push(Math.tan(Math.abs(d) / 2));
      t.push(r * c[i]);
      if (d && !r) warnings.push({ code: 'kink', index: i });
    }
    checkTangents(t, c, dist, 'radius-too-large', errors);
    for (i = 0; i < n; i++) res.points.push({ delta: delta[i], t: t[i] });
    if (errors.length) return res;

    var s = res.start;
    for (i = 0; i + 1 < n; i++) {
      var ux = Math.sin(az[i]), uy = Math.cos(az[i]);
      if (t[i] > 0) {
        // the curve at point i ends on this leg; it starts on the previous one
        var L = points[i].r * Math.abs(delta[i]), k = (delta[i] > 0 ? 1 : -1) / points[i].r;
        res.elements.push({
          type: 'arc', s0: s, length: L,
          x: points[i].x - t[i] * Math.sin(az[i - 1]), y: points[i].y - t[i] * Math.cos(az[i - 1]),
          az: az[i - 1], k0: k, k1: k
        });
        res.points[i].s1 = s;
        res.points[i].s2 = s + L;
        s += L;
      }
      var len = dist[i] - t[i] - t[i + 1];
      if (len > EPS_LEN) {
        res.elements.push({ type: 'line', s0: s, length: len,
                            x: points[i].x + t[i] * ux, y: points[i].y + t[i] * uy, az: az[i], k0: 0, k1: 0 });
        s += len;
      }
    }
    res.end = s;
    res.length = s - res.start;
    res.ok = true;
    return res;
  }

  // Point, azimuth and curvature at u metres from the start of an element
  function elementAt(el, u) {
    if (el.k0 !== el.k1) throw new Error('Route element "' + el.type + '" is not supported yet');
    var half = el.k0 * u / 2, chord = u * sinc(half);
    return { x: el.x + chord * Math.sin(el.az + half), y: el.y + chord * Math.cos(el.az + half),
             az: el.az + 2 * half, k: el.k0 };
  }

  // Point on the axis at station s, moved sideways by q (> 0 right). Null
  // outside the axis. Where two elements meet, the later one counts.
  function pointAt(axis, s, q) {
    if (!axis.elements.length || s < axis.start - EPS_LEN || s > axis.end + EPS_LEN) return null;
    var els = axis.elements, i = els.length - 1;
    while (i > 0 && s < els[i].s0) i--;
    var p = elementAt(els[i], s - els[i].s0);
    if (q) { p.x += q * Math.cos(p.az); p.y -= q * Math.sin(p.az); }
    p.s = s;
    return p;
  }

  // Nearest place on the axis: { s, q, dist, square }. square is false when
  // that is an end of the axis or a kink and (x, y) does not lie at a right
  // angle to it, i.e. in no cross-section there.
  function locate(axis, x, y) {
    var best = null;
    axis.elements.forEach(function(el) {
      if (el.k0 !== el.k1) throw new Error('Route element "' + el.type + '" is not supported yet');
      var dx = x - el.x, dy = y - el.y, sin = Math.sin(el.az), cos = Math.cos(el.az), u, k = el.k0;
      if (!k) {
        u = dx * sin + dy * cos;
      } else {
        // azimuth around the centre, from the start of the arc
        var cx = cos / k, cy = -sin / k;
        var turn = wrap(Math.atan2(dx - cx, dy - cy) - Math.atan2(-cx, -cy)) * (k > 0 ? 1 : -1);
        // behind the start: the nearer end is the one with the smaller gap
        if (turn < 0 && -turn > (TWO_PI - el.length * Math.abs(k)) / 2) turn += TWO_PI;
        u = turn / Math.abs(k);
      }
      u = Math.max(0, Math.min(el.length, u));
      var p = elementAt(el, u), d = Math.hypot(x - p.x, y - p.y);
      if (best && d >= best.dist) return;
      var along = (x - p.x) * Math.sin(p.az) + (y - p.y) * Math.cos(p.az);
      best = { s: el.s0 + u, q: (x - p.x) * Math.cos(p.az) - (y - p.y) * Math.sin(p.az), dist: d,
               square: Math.abs(along) <= 1e-6 * Math.max(1, d) };
    });
    return best;
  }

  // Radii for freshly drawn tangent points: r where it fits, otherwise what
  // fits when neighbouring curves share each leg equally (rounded down to 0.1 m)
  function fitRadii(points, r) {
    return points.map(function(p, i) {
      var a = points[i - 1], b = points[i + 1];
      if (!a || !b) return 0;
      var d = Math.abs(wrap(Math.atan2(b.x - p.x, b.y - p.y) - Math.atan2(p.x - a.x, p.y - a.y)));
      if (d < EPS_ANGLE) return r;
      var leg = Math.min(Math.hypot(p.x - a.x, p.y - a.y), Math.hypot(b.x - p.x, b.y - p.y));
      return Math.min(r, Math.floor(leg / 2 / Math.tan(d / 2) * 10) / 10);
    });
  }

  // ===============================
  // GRADIENT
  // ===============================

  // Suggested radius per tangent point. o:
  //   speed      km/h
  //   friction   share of side friction that may be used
  //   crossfall, crossfallType   as in the cross-section
  //   vehicle    m, smallest radius the vehicles can drive
  //   deviation  m, how far the curve may stay inside its tangent point
  //
  // Smallest radius: the larger one of vehicle and v² / (127·(f + q)), q = fall
  // towards the centre of the curve; on a crown the outer half falls outwards,
  // so q = −|crossfall|. Wanted: the radius that uses the deviation (up to
  // MAX_RADIUS), at least the smallest one. Where neighbours need more than
  // their leg, both keep the smallest radius if possible and share the rest in
  // proportion; otherwise the leg is divided in proportion to what they need.
  //
  // Result per point, null at the ends: { r, min, speed (km/h possible with r),
  // reason, other }. reason: 'straight' no bend, 'deviation', 'max', 'speed' /
  // 'vehicle' the smallest radius decides, 'leg' limited by the distance to
  // point other, 'tight' the same but below the smallest radius, 'reversal'.
  // Radii are rounded down to 5 m from 100 m on, to 1 m below, tight ones to
  // 0.1 m. Throws where the crossfall uses up the friction.
  var MAX_RADIUS = 1000;
  function suggestRadii(points, o) {
    var n = points.length, legs = [], list = points.map(function(p, i) {
      var b = points[i + 1];
      if (b) legs.push(Math.hypot(b.x - p.x, b.y - p.y));
      if (!i || !b) return null;
      var a = points[i - 1], d = wrap(Math.atan2(b.x - p.x, b.y - p.y) - Math.atan2(p.x - a.x, p.y - a.y)), abs = Math.abs(d);
      var q = o.crossfallType === 'crown' ? -Math.abs(o.crossfall) : o.crossfall * (d < 0 ? -1 : 1), grip = o.friction + q;
      if (!(grip > 0)) throw new Error('The crossfall is as large as the side friction');
      var drive = o.speed * o.speed / (127 * grip), min = Math.ceil(Math.max(drive, o.vehicle) - 1e-9);
      var it = { r: min, min: min, grip: grip, reason: 'straight', other: null, c: 0, t: 0, low: 0, want: 0 };
      if (abs < EPS_ANGLE) return it;
      if (Math.PI - abs < EPS_ANGLE) { it.r = 0; it.reason = 'reversal'; return it; }
      var free = o.deviation / (1 / Math.cos(abs / 2) - 1);
      it.c = Math.tan(abs / 2);
      it.reason = Math.min(free, MAX_RADIUS) < min ? (drive >= o.vehicle ? 'speed' : 'vehicle') : free > MAX_RADIUS ? 'max' : 'deviation';
      it.low = min * it.c;
      it.want = Math.max(min, Math.min(free, MAX_RADIUS)) * it.c;
      return it;
    });
    function of(i, key) { return list[i] ? list[i][key] : 0; }
    list.forEach(function(it, i) {
      if (!it) return;
      var share = 1, more = 1;
      [i - 1, i].forEach(function(k) {
        var low = of(k, 'low') + of(k + 1, 'low'), extra = of(k, 'want') + of(k + 1, 'want') - low;
        if (low > legs[k]) { share = Math.min(share, legs[k] / low); more = 0; }
        else if (extra > 0) more = Math.min(more, (legs[k] - low) / extra);
      });
      it.t = it.low * share + (it.want - it.low) * more;
    });
    // what is still free on both legs, the tightest curves first
    list.map(function(it, i) { return i; }).filter(function(i) { return list[i] && list[i].c; })
      .sort(function(a, b) { return list[a].t / list[a].low - list[b].t / list[b].low; })
      .forEach(function(i) { list[i].t = Math.max(list[i].t, Math.min(list[i].want, legs[i - 1] - of(i - 1, 't'), legs[i] - of(i + 1, 't'))); });
    return list.map(function(it, i) {
      if (!it) return null;
      if (it.c) {
        var r = it.t / it.c + 1e-9, tight = r < it.min - 1e-6;
        if (it.t < it.want - 1e-6) {
          it.reason = tight ? 'tight' : 'leg';
          it.other = legs[i - 1] - of(i - 1, 't') < legs[i] - of(i + 1, 't') ? i - 1 : i + 1;
        }
        it.r = tight ? Math.floor(r * 10) / 10 : Math.max(it.min, r >= 100 ? Math.floor(r / 5) * 5 : Math.floor(r));
      }
      return { r: it.r, min: it.min, reason: it.reason, other: it.other, speed: Math.sqrt(127 * it.grip * it.r) };
    });
  }

  // points: [{ s, z, h }] grade points, h = radius of the vertical curve
  // (ignored at both ends, 0 = no curve). Per point the result has g1 / g2
  // (grades, decimal), t, f (middle ordinate, always ≥ 0), type ('crest',
  // 'sag' or null) and s1 / s2 (start and end of the curve).
  function buildProfile(points) {
    var errors = [], warnings = [], n = points.length, i;
    var res = { ok: false, errors: errors, warnings: warnings, points: [] };
    if (n < 2) { errors.push({ code: 'too-few-points' }); return res; }
    for (i = 0; i < n; i++) {
      var p = points[i];
      if (!isFinite(p.s) || !isFinite(p.z)) errors.push({ code: 'bad-point', index: i });
      else if (i > 0 && !(p.s - points[i - 1].s > EPS_LEN)) errors.push({ code: 'station-order', index: i });
      if (i > 0 && i < n - 1 && !(isFinite(p.h || 0) && (p.h || 0) >= 0)) errors.push({ code: 'bad-radius', index: i });
    }
    if (errors.length) return res;

    var dist = [], g = [], t = [], c = [];
    for (i = 0; i + 1 < n; i++) {
      dist.push(points[i + 1].s - points[i].s);
      g.push((points[i + 1].z - points[i].z) / dist[i]);
    }
    for (i = 0; i < n; i++) {
      var g1 = g[Math.max(0, i - 1)], g2 = g[Math.min(n - 2, i)], h = i > 0 && i < n - 1 ? points[i].h || 0 : 0;
      var dg = Math.abs(g2 - g1) < EPS_ANGLE ? 0 : g2 - g1;
      c.push(Math.abs(dg) / 2);
      t.push(h * c[i]);
      if (dg && !h) warnings.push({ code: 'kink', index: i });
      res.points.push({ s: points[i].s, z: points[i].z, h: h, g1: g1, g2: g2, t: t[i], f: h ? t[i] * t[i] / (2 * h) : 0,
                        type: dg ? (dg < 0 ? 'crest' : 'sag') : null, s1: points[i].s - t[i], s2: points[i].s + t[i] });
    }
    checkTangents(t, c, dist, 'radius-too-large', errors);
    res.start = points[0].s;
    res.end = points[n - 1].s;
    res.ok = !errors.length;
    return res;
  }

  // Height and grade of the gradient at station s; before the first and after
  // the last point the grade continues
  function gradientAt(profile, s) {
    var ps = profile.points, i = 0;
    while (i + 1 < ps.length && s > ps[i + 1].s) i++;
    if (i + 1 < ps.length && s > ps[i + 1].s1) i++;      // already in the next curve
    var p = ps[i], x = s - p.s1;
    if (p.t > 0 && x >= 0 && s <= p.s2) {
      var bend = (p.g2 > p.g1 ? 1 : -1) / p.h;
      return { z: p.z - p.g1 * p.t + p.g1 * x + bend * x * x / 2, g: p.g1 + bend * x };
    }
    var grade = s < p.s ? p.g1 : p.g2;
    return { z: p.z + grade * (s - p.s), g: grade };
  }

  // Vertical curves that fit between their neighbours: where two overlap, both
  // radii shrink by the same factor (rounded down). Used while grade points
  // are dragged. Returns a new list, everything else unchanged.
  function fitCurves(points) {
    var out = points.map(function(p) { return { s: p.s, z: p.z, h: p.h || 0 }; }), n = out.length;
    function bend(i) {
      if (i < 1 || i > n - 2) return 0;
      var a = out[i - 1], p = out[i], b = out[i + 1];
      return Math.abs((b.z - p.z) / (b.s - p.s) - (p.z - a.z) / (p.s - a.s)) / 2;
    }
    for (var i = 0; i + 1 < n; i++) {
      var need = out[i].h * bend(i) + out[i + 1].h * bend(i + 1), room = out[i + 1].s - out[i].s;
      if (need <= room) continue;
      out[i].h = Math.floor(out[i].h * room / need);
      out[i + 1].h = Math.floor(out[i + 1].h * room / need);
    }
    return out;
  }

  // First gradient along the terrain. terrain: [{ s, z }] in order, z may be
  // NaN; start / end: stations of the axis; o: { maxGrade (decimal), h (radius
  // of the vertical curves), window, step, tolerance (m) }. The terrain is
  // averaged over the window, limited to the largest grade and reduced to few
  // grade points. Both ends stay on the terrain when the grade allows it.
  // Heights are rounded to 1 cm, stations in between to 0.1 m, so that a table
  // shows what is calculated. Returns points for buildProfile, null without terrain.
  function fitProfile(terrain, start, end, o) {
    o = Object.assign({ maxGrade: 0.1, h: 500, window: 50, step: 25, tolerance: 0.5 }, o);
    var known = terrain.filter(function(p) { return isFinite(p.z); });
    if (!known.length || !(end > start)) return null;
    var n = Math.max(1, Math.round((end - start) / o.step)), step = (end - start) / n, s = [], raw = [], from = 0, i;
    // room for the rounding below
    var grade = Math.max(0, o.maxGrade - (0.01 + 0.1 * o.maxGrade) / step);
    for (i = 0; i <= n; i++) {
      var at = start + (end - start) * i / n, sum = 0, count = 0;
      while (from < known.length && known[from].s < at - o.window / 2) from++;
      for (var k = from; k < known.length && known[k].s <= at + o.window / 2; k++) { sum += known[k].z; count++; }
      var near = known[Math.min(from, known.length - 1)].z;
      s.push(at);
      raw.push(i === 0 ? known[0].z : i === n ? known[known.length - 1].z : count ? sum / count : near);
    }
    // Middle of the lowest curve above and the highest curve below that keep
    // the grade; then pulled to the ends, which keeps the grade as well
    var z = s.map(function(at) {
      var up = Infinity, low = -Infinity;
      s.forEach(function(other, j) {
        var d = grade * Math.abs(at - other);
        up = Math.min(up, raw[j] + d);
        low = Math.max(low, raw[j] - d);
      });
      return (up + low) / 2;
    });
    if (Math.abs(raw[n] - raw[0]) <= grade * (end - start)) {
      z = z.map(function(v, j) {
        var a = grade * (s[j] - start), b = grade * (end - s[j]);
        return Math.max(raw[0] - a, raw[n] - b, Math.min(raw[0] + a, raw[n] + b, v));
      });
    }
    // Douglas-Peucker: a chord is never steeper than the line it replaces
    var keep = [0, n];
    (function split(a, b) {
      var worst = o.tolerance, at = -1;
      for (var j = a + 1; j < b; j++) {
        var off = Math.abs(z[a] + (z[b] - z[a]) * (s[j] - s[a]) / (s[b] - s[a]) - z[j]);
        if (off > worst) { worst = off; at = j; }
      }
      if (at < 0) return;
      keep.push(at);
      split(a, at);
      split(at, b);
    })(0, n);
    keep.sort(function(a, b) { return a - b; });
    keep.forEach(function(j) {
      z[j] = Math.round(z[j] * 100) / 100;
      if (j > 0 && j < n) s[j] = Math.round(s[j] * 10) / 10;
    });
    return keep.map(function(j, k) {
      var a = keep[k - 1], b = keep[k + 1], h = 0;
      if (a !== undefined && b !== undefined) {
        var bend = Math.abs((z[b] - z[j]) / (s[b] - s[j]) - (z[j] - z[a]) / (s[j] - s[a]));
        h = bend < EPS_ANGLE ? o.h : Math.min(o.h, Math.floor(Math.min(s[j] - s[a], s[b] - s[j]) / bend));
      }
      return { s: s[j], z: z[j], h: h };
    });
  }

  return { fitRadii: fitRadii, suggestRadii: suggestRadii, fitProfile: fitProfile, fitCurves: fitCurves, buildAxis: buildAxis, elementAt: elementAt, pointAt: pointAt, locate: locate,
           buildProfile: buildProfile, gradientAt: gradientAt };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = ROUTE_GEOMETRY;
