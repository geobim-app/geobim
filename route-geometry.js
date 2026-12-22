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
// Not loaded by index.html yet.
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

  // ===============================
  // GRADIENT
  // ===============================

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

  return { buildAxis: buildAxis, elementAt: elementAt, pointAt: pointAt, locate: locate,
           buildProfile: buildProfile, gradientAt: gradientAt };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = ROUTE_GEOMETRY;
