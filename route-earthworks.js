/**
 * geoBIM.app
 * © 2026 Christof Lorenz
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// ===============================
// ROUTE EARTHWORKS (cross-section, cut and fill along a route)
// Pure calculation on top of route-geometry.js: no user interface, no Cesium,
// no BimViewer. Browser global ROUTE_EARTHWORKS, also runs in Node
// (tools/route-check.js).
//
// Two steps, because sampling the terrain is the slow, asynchronous part:
//   grid = layout(axis, section, opts)     where terrain heights are needed
//   result = compute(grid, profile, section, T)   volumes; repeat this one
//                                          while the gradient is being edited
//
// Cross-section: formation level P(q) = gradient − pavement − crossfall
// between the edges, outside them slopes to the terrain with the formula of
// the site analysis (gradeHeight), d = distance from the edge, P = level of
// that edge at the same station:
//   R = min(max(T, P − d/nF), P + d/nC)
//
// A section may have parts: stretches with other widths and slopes, e.g.
// passing places: { from, to, taper, left, right, slopeCut, slopeFill }. The
// values hold between the stations from and to and change evenly over the
// length taper before and after. Parts must not overlap, tapers included.
//
// Ditch: V-shaped beside the formation, ditchWidth wide and ditchDepth below
// its edge in the middle, on the sides chosen with ditch. It is only built
// where that side lies in cut, i.e. where the terrain at the outer edge of the
// ditch is above the edge of the formation. The slopes start behind it.
//
// Topsoil: stripped with a constant thickness over the width of the
// earthworks and reported on its own (topsoil, m³). Cut and fill count from
// the stripped terrain; the topsoil is in neither of them nor in the mass curve.
//
// Bridges and tunnels: structures [{ type: 'bridge' | 'tunnel', from, to }].
// Between these stations nothing is moved: no cut, no fill, no topsoil. They
// are only stretches to be counted, not designed: no abutments, piers, portals.
//
// Volumes: V = Σ (T − R)·(1 − k·q)·ds·dq, k = curvature, so curves need no
// separate correction. Slices of about 1 m, evaluated at their middle; they
// never run across two elements of the axis. Across the axis the terrain is
// taken as straight between the sampled points and integrated exactly,
// including the points where cut turns into fill and where slopes meet the
// terrain. Beyond the centre of a curve (k·q ≥ 1) sections would overlap; that
// part is left out and reported.
//
// Volumes are in-place volumes, cut and fill > 0. The pavement is not listed
// separately. Concept study, not for construction.
// ===============================
'use strict';

var ROUTE_EARTHWORKS = (function(GEO) {

  var EPS_H = 1e-9;              // m: smaller height differences are on grade
  var EPS_Q = 0.01;              // m: overlaps smaller than this are not reported

  // Starting values for a construction road or farm track, all editable. Not
  // taken from a standard. Slopes 1:n as in the site analysis.
  var DEFAULTS = {
    left: 2, right: 2,           // m from the axis to the edges
    crossfall: 0.03,             // decimal; 'oneway': > 0 falls to the right
    crossfallType: 'crown',      // 'crown' | 'oneway'
    pavement: 0.4,               // m from the gradient down to the formation level
    slopeCut: 1.5, slopeFill: 2,
    ditch: 'none',               // in cut: 'none' | 'both' | 'left' | 'right'
    ditchWidth: 1, ditchDepth: 0.3,      // m
    topsoil: 0                   // m stripped before the earthworks
  };
  var GRID = { ds: 1, dq: 0.5, band: 20 };     // m; band = width sampled beyond each edge

  function defaults() { return Object.assign({}, DEFAULTS); }

  function checkSection(sec) {
    var bad = [];
    ['left', 'right', 'pavement'].forEach(function(k) { if (!(isFinite(sec[k]) && sec[k] >= 0)) bad.push(k); });
    ['slopeCut', 'slopeFill'].forEach(function(k) { if (!(isFinite(sec[k]) && sec[k] > 0)) bad.push(k); });
    if (sec.topsoil !== undefined && !(isFinite(sec.topsoil) && sec.topsoil >= 0)) bad.push('topsoil');
    if (['none', 'both', 'left', 'right', undefined].indexOf(sec.ditch) < 0) bad.push('ditch');
    else if (sec.ditch && sec.ditch !== 'none') {
      ['ditchWidth', 'ditchDepth'].forEach(function(k) { if (!(isFinite(sec[k]) && sec[k] > 0)) bad.push(k); });
    }
    if (!isFinite(sec.crossfall)) bad.push('crossfall');
    if (sec.crossfallType !== 'crown' && sec.crossfallType !== 'oneway') bad.push('crossfallType');
    if (!bad.length && !(sec.left + sec.right > 0)) bad.push('left', 'right');
    if (bad.length) throw new Error('Invalid cross-section: ' + bad.join(', '));
    var parts = (sec.parts || []).slice().sort(function(a, b) { return a.from - b.from; });
    parts.forEach(function(p, i) {
      var name = 'at station ' + p.from + '–' + p.to, before = parts[i - 1];
      if (!(isFinite(p.from) && isFinite(p.to) && p.taper >= 0 && isFinite(p.taper))) throw new Error('The section ' + name + ' is not complete');
      if (!(p.from < p.to)) throw new Error('The section ' + name + ' must end after its start');
      checkSection(Object.assign({}, sec, own(p), { parts: null }));
      if (before && before.to + before.taper > p.from - p.taper + EPS_Q) {
        throw new Error('The sections at station ' + before.from + '–' + before.to + ' and ' + p.from + '–' + p.to + ' overlap, transitions included');
      }
    });
    var built = (sec.structures || []).slice().sort(function(a, b) { return a.from - b.from; });
    built.forEach(function(b, i) {
      var name = (b.type === 'tunnel' ? 'tunnel' : 'bridge') + ' at station ' + b.from + '–' + b.to;
      if (b.type !== 'bridge' && b.type !== 'tunnel') throw new Error('Invalid cross-section: structures');
      if (!(isFinite(b.from) && isFinite(b.to))) throw new Error('The ' + name + ' is not complete');
      if (!(b.from < b.to)) throw new Error('The ' + name + ' must end after its start');
      if (i && built[i - 1].to > b.from + 1e-6) throw new Error('The ' + name + ' overlaps the one before');
    });
  }

  // 'bridge', 'tunnel' or null
  function structureAt(sec, s) {
    for (var i = 0, l = sec.structures; l && i < l.length; i++) if (s > l[i].from && s < l[i].to) return l[i].type;
    return null;
  }

  var PART_KEYS = ['left', 'right', 'slopeCut', 'slopeFill'];
  function own(part) {
    var o = {};
    PART_KEYS.forEach(function(k) { o[k] = part[k]; });
    return o;
  }

  // The cross-section that applies at station s
  function sectionFor(sec, s) {
    var parts = sec.parts;
    for (var i = 0; parts && i < parts.length; i++) {
      var p = parts[i], out = Math.max(p.from - s, s - p.to, 0);
      if (out > 0 && out >= p.taper) continue;
      var w = out > 0 ? 1 - out / p.taper : 1, r = Object.assign({}, sec, { parts: null });
      PART_KEYS.forEach(function(k) { r[k] = sec[k] + (p[k] - sec[k]) * w; });
      return r;
    }
    return sec;
  }

  // Largest widths along the route
  function widest(sec) {
    return (sec.parts || []).reduce(function(m, p) {
      return { left: Math.max(m.left, p.left), right: Math.max(m.right, p.right) };
    }, { left: sec.left, right: sec.right });
  }

  // Width of the ditch on a side ('left' | 'right'), 0 = none planned there
  function ditchWidth(sec, side) { return sec.ditch === 'both' || sec.ditch === side ? sec.ditchWidth : 0; }

  // What the sample points depend on
  function widthKey(sec) {
    return JSON.stringify([sec.left, sec.right, ditchWidth(sec, 'left'), ditchWidth(sec, 'right'), (sec.parts || []).map(function(p) { return [p.from, p.to, p.taper, p.left, p.right]; }), (sec.structures || []).map(function(b) { return [b.from, b.to]; })]);
  }

  // Formation level relative to the gradient, between the edges
  function formationOffset(sec, q) {
    return -sec.pavement - sec.crossfall * (sec.crossfallType === 'crown' ? Math.abs(q) : q);
  }

  // Lowest and highest design level at offset q, z: gradient. Both are the same
  // on the formation and in a ditch. ditch: { left, right }, true where one is
  // built at this station
  function limits(sec, z, q, ditch) {
    if (q >= -sec.left && q <= sec.right) { var p = z + formationOffset(sec, q); return [p, p]; }
    var side = q < 0 ? 'left' : 'right', P = z + formationOffset(sec, q < 0 ? -sec.left : sec.right), d = q < 0 ? -sec.left - q : q - sec.right;
    if (ditch && ditch[side]) {
      var w = ditchWidth(sec, side);
      if (d <= w) { var b = P - sec.ditchDepth * (1 - Math.abs(2 * d / w - 1)); return [b, b]; }
      d -= w;
    }
    return [P - d / sec.slopeFill, P + d / sec.slopeCut];
  }

  // Sides with a ditch in one cross-section. at(q): stripped terrain there
  function ditchesAt(sec, z, at) {
    var out = { left: false, right: false }, l = ditchWidth(sec, 'left'), r = ditchWidth(sec, 'right');
    if (l) out.left = at(-sec.left - l) > z + formationOffset(sec, -sec.left) + EPS_H;
    if (r) out.right = at(sec.right + r) > z + formationOffset(sec, sec.right) + EPS_H;
    return out;
  }

  // ===============================
  // GRID ALONG THE AXIS
  // ===============================

  // Offsets of the sample points: both edges, the axis and the middle and outer
  // edge of a ditch are always among them, the spacing in between is at most
  // dq. wide: largest widths, so every slice has the same number of points
  function offsets(sec, dq, band, wide) {
    var l = ditchWidth(sec, 'left'), r = ditchWidth(sec, 'right');
    var most = [band].concat(l ? [l / 2, l / 2] : [], [wide.left, wide.right], r ? [r / 2, r / 2] : [], [band]);
    var stops = [-sec.left - l - band].concat(l ? [-sec.left - l, -sec.left - l / 2] : [], [-sec.left, 0, sec.right], r ? [sec.right + r / 2, sec.right + r] : [], [sec.right + r + band]), q = [stops[0]];
    for (var i = 1; i < stops.length; i++) {
      var w = stops[i] - stops[i - 1], n = Math.ceil(most[i - 1] / dq - 1e-9);
      for (var j = 1; j <= n; j++) q.push(j === n ? stops[i] : stops[i - 1] + w * j / n);
    }
    return q;
  }

  // Slices and the points where terrain heights are needed: x[i·nq + j],
  // y[i·nq + j] for slice i and offset slices[i].q[j]; mid = j of the axis.
  // q: offsets of the section without its parts
  function layout(axis, section, opts) {
    var o = Object.assign({}, GRID, opts);
    checkSection(section);
    if (!axis.ok) throw new Error('The axis is not valid');
    if (!(o.ds > 0) || !(o.dq > 0) || !(o.band >= 0)) throw new Error('Invalid grid spacing');
    var wide = widest(section), q = offsets(section, o.dq, o.band, wide), nq = q.length, slices = [], stops = [];
    (section.parts || []).forEach(function(p) { stops.push(p.from - p.taper, p.from, p.to, p.to + p.taper); });
    (section.structures || []).forEach(function(b) { stops.push(b.from, b.to); });
    axis.elements.forEach(function(el) {
      // slices also end where a part, its transition or a structure does
      var cuts = [0].concat(stops.map(function(s) { return s - el.s0; }).filter(function(u) { return u > EPS_Q && u < el.length - EPS_Q; })
        .sort(function(a, b) { return a - b; }), [el.length]);
      for (var c = 1; c < cuts.length; c++) {
        var a = cuts[c - 1], len = cuts[c] - a, n = Math.ceil(len / o.ds - 1e-9);
        for (var i = 0; i < n; i++) {
          var u0 = a + len * i / n, u1 = a + len * (i + 1) / n, p = GEO.elementAt(el, (u0 + u1) / 2);
          var s = el.s0 + (u0 + u1) / 2, at = sectionFor(section, s);
          slices.push({ s0: el.s0 + u0, s1: el.s0 + u1, s: s, k: p.k, x: p.x, y: p.y, az: p.az,
                        q: at === section ? q : offsets(at, o.dq, o.band, wide) });
        }
      }
    });
    var x = new Float64Array(slices.length * nq), y = new Float64Array(slices.length * nq);
    slices.forEach(function(sl, i) {
      var cos = Math.cos(sl.az), sin = Math.sin(sl.az);
      for (var j = 0; j < nq; j++) { x[i * nq + j] = sl.x + sl.q[j] * cos; y[i * nq + j] = sl.y - sl.q[j] * sin; }
    });
    return { axis: axis, q: q, nq: nq, slices: slices, x: x, y: y,
             mid: Math.ceil(o.band / o.dq - 1e-9) + 2 * Math.ceil(ditchWidth(section, 'left') / 2 / o.dq - 1e-9) + Math.ceil(wide.left / o.dq - 1e-9), widths: widthKey(section), band: o.band, ds: o.ds, dq: o.dq };
  }

  // ===============================
  // VOLUMES
  // ===============================

  // Adds the part of a cell [qa, qb] where the height difference, linear from
  // fa to fb, is positive: area ∫f dq, first moment ∫f·q dq (Simpson, exact
  // here) and the outermost offsets with a difference
  function addPositive(sum, qa, qb, fa, fb) {
    if (fa <= EPS_H && fb <= EPS_H) return;
    if (fa < 0) { qa += (qb - qa) * fa / (fa - fb); fa = 0; }
    else if (fb < 0) { qb = qa + (qb - qa) * fa / (fa - fb); fb = 0; }
    var w = qb - qa, qm = (qa + qb) / 2, fm = (fa + fb) / 2;
    sum.area += w * fm;
    sum.moment += w * (fa * qa + 4 * fm * qm + fb * qb) / 6;
    if (qa < sum.min) sum.min = qa;
    if (qb > sum.max) sum.max = qb;
  }

  // Height at offset v of a cross-section, straight between its points
  function heightAt(q, T, first, v) {
    var j = 0;
    while (j < q.length - 2 && q[j + 1] < v - 1e-9) j++;
    var a = T[first + j], b = T[first + j + 1];
    return q[j + 1] > q[j] ? a + (b - a) * Math.min(1, (v - q[j]) / (q[j + 1] - q[j])) : b;
  }

  // One cross-section. T: heights at all offsets of the grid, still with the
  // topsoil, z: gradient,
  // k: curvature. Returns areas, moments and what had to be left out.
  function crossSection(grid, q, sec, T, first, z, k) {
    var out = {
      cut: { area: 0, moment: 0, min: Infinity, max: -Infinity },
      fill: { area: 0, moment: 0, min: Infinity, max: -Infinity },
      clipped: false, missing: false, bandLeft: false, bandRight: false
    };
    var centre = k ? 1 / k : Infinity, strip = sec.topsoil || 0;
    out.ditch = ditchesAt(sec, z, function(v) { return heightAt(q, T, first, v) - strip; });

    // T − R at offset v: above > 0 in cut, below > 0 in fill, both linear
    // within a cell. The levels are those of limits(), written out as this runs
    // for every point of every variant
    var PL = z + formationOffset(sec, -sec.left), PR = z + formationOffset(sec, sec.right);
    var wl = out.ditch.left ? ditchWidth(sec, 'left') : 0, wr = out.ditch.right ? ditchWidth(sec, 'right') : 0;
    function diff(t, v) {
      var p;
      if (v >= -sec.left && v <= sec.right) {
        p = z + formationOffset(sec, v);
        return { above: t - p, below: p - t };
      }
      var P = v < 0 ? PL : PR, d = v < 0 ? -sec.left - v : v - sec.right, w = v < 0 ? wl : wr;
      if (w > 0) {
        if (d <= w) {
          p = P - sec.ditchDepth * (1 - Math.abs(2 * d / w - 1));
          return { above: t - p, below: p - t };
        }
        d -= w;
      }
      return { above: t - (P + d / sec.slopeCut), below: P - d / sec.slopeFill - t };
    }

    for (var j = 0; j + 1 < grid.nq; j++) {
      var qa = q[j], qb = q[j + 1], ta = T[first + j] - strip, tb = T[first + j + 1] - strip;
      if (!isFinite(ta) || !isFinite(tb)) { out.missing = true; continue; }
      var a = diff(ta, qa), b = diff(tb, qb);
      // beyond the centre of the curve: leave out, or cut the cell there
      if ((k > 0 && qb > centre) || (k < 0 && qa < centre)) {
        if (qb <= -sec.left || qa >= sec.right) {
          if (Math.max(a.above, a.below, b.above, b.below) > EPS_H) out.clipped = true;
        } else out.clipped = true;
        if ((k > 0 && qa >= centre) || (k < 0 && qb <= centre)) continue;
        var m = (centre - qa) / (qb - qa), c = { above: a.above + m * (b.above - a.above), below: a.below + m * (b.below - a.below) };
        if (k > 0) { qb = centre; b = c; } else { qa = centre; a = c; }
      }
      addPositive(out.cut, qa, qb, a.above, b.above);
      addPositive(out.fill, qa, qb, a.below, b.below);
      if (j === 0 && Math.max(a.above, a.below) > EPS_H) out.bandLeft = true;
      if (j + 2 === grid.nq && Math.max(b.above, b.below) > EPS_H) out.bandRight = true;
    }
    return out;
  }

  // Joins neighbouring slices with a flag to station ranges
  function ranges(slices, flag) {
    var list = [], open = null;
    slices.forEach(function(sl) {
      if (!flag(sl)) { open = null; return; }
      if (open) open.s1 = sl.s1;
      else list.push(open = { s0: sl.s0, s1: sl.s1 });
    });
    return list;
  }

  // Slices whose slopes run into the earthworks of another part of the route
  // (hairpins, tight bends, kinks): the outermost points lie nearer to another
  // station and within the width used there. These areas count twice.
  function markOverlaps(axis, slices) {
    slices.forEach(function(sl) {
      sl.overlap = [sl.qLeft, sl.qRight].some(function(v) {
        var w = GEO.locate(axis, sl.x + v * Math.cos(sl.az), sl.y - v * Math.sin(sl.az));
        if (sl.structure || !w.square || w.dist > Math.abs(v) - EPS_Q) return false;
        var lo = 0, hi = slices.length - 1;
        while (lo < hi) { var mid = (lo + hi) >> 1; if (w.s > slices[mid].s1) lo = mid + 1; else hi = mid; }
        return !slices[lo].structure && w.q > slices[lo].qLeft && w.q < slices[lo].qRight;
      });
    });
  }

  // Closes gaps in T (NaN, e.g. below buildings and on water) across the axis:
  // straight between the known heights on both sides, level beyond the last
  // one. Cross-sections without any height stay empty. Returns the number of
  // points filled; T is changed.
  function fillGaps(grid, T) {
    var filled = 0;
    for (var first = 0; first < T.length; first += grid.nq) {
      var last = -1, q = grid.slices[first / grid.nq].q;
      for (var j = 0; j < grid.nq; j++) {
        if (!isFinite(T[first + j])) continue;
        for (var g = last + 1; g < j; g++) {
          T[first + g] = last < 0 ? T[first + j]
            : T[first + last] + (T[first + j] - T[first + last]) * (q[j] > q[last] ? (q[g] - q[last]) / (q[j] - q[last]) : 0);
          filled++;
        }
        last = j;
      }
      if (last >= 0) for (var r = last + 1; r < grid.nq; r++) { T[first + r] = T[first + last]; filled++; }
    }
    return filled;
  }

  // Terrain along the axis: [{ s, z }], one entry per slice
  function axisTerrain(grid, T) {
    var mid = grid.mid;
    return grid.slices.map(function(sl, i) { return { s: sl.s, z: T[i * grid.nq + mid] }; });
  }

  // T: terrain heights for grid.x / grid.y in the same order, NaN = unknown.
  // opts.bulking: factor on the cut in the mass curve, i.e. how much fill one
  // m³ of cut makes once it is compacted again (default 1).
  // opts.overlaps: false leaves out the search for overlaps (route-optimize.js).
  //
  // Per slice: stations s0 / s1 / s, gradient z, cutArea / fillArea (m²),
  // cut / fill (m³), qLeft / qRight (outer limits of the earthworks, at least
  // the edges left / right), topsoil (m³), ditch ({ left, right }: built here)
  // and mass (mass curve at s1: Σ cut·bulking − fill, > 0 surplus), depth
  // (terrain above the formation level on the axis, > 0 cut) and structure
  // ('bridge', 'tunnel' or null; no earthworks there).
  // structures: [{ type, s0, s1 }], what of them lies on the route.
  // warnings: { code, ranges } with
  //   curve-clipped   earthworks beyond the centre of a curve were left out
  //   overlap         earthworks of two parts of the route overlap, count twice
  //   band-too-small  a slope does not reach the terrain within the band
  //   structure-height a bridge not above or a tunnel not below the terrain
  //   no-terrain      heights are missing within the band, volumes there may be too small
  function compute(grid, profile, section, T, opts) {
    var axis = grid.axis, bulking = opts && opts.bulking !== undefined ? opts.bulking : 1;
    checkSection(section);
    if (!(isFinite(bulking) && bulking > 0)) throw new Error('Invalid bulking factor');
    if (widthKey(section) !== grid.widths) throw new Error('The width has changed: a new layout is needed');
    if (T.length !== grid.x.length) throw new Error('Expected ' + grid.x.length + ' terrain heights, got ' + T.length);
    if (!profile.ok) throw new Error('The gradient is not valid');
    if (profile.start > axis.start + EPS_Q || profile.end < axis.end - EPS_Q) throw new Error('The gradient does not cover the whole axis');

    var res = { cut: 0, fill: 0, net: 0, topsoil: 0, bulking: bulking, maxCut: 0, maxFill: 0, slices: [], structures: [], warnings: [] };
    var mass = 0;
    grid.slices.forEach(function(g, i) {
      var z = GEO.gradientAt(profile, g.s).z, first = i * grid.nq, L = g.s1 - g.s0, sec = sectionFor(section, g.s), type = structureAt(section, g.s);
      var axisT = T[first + grid.mid] - (sec.topsoil || 0), h = axisT - z - formationOffset(sec, 0);     // height of cut / fill at the axis
      if (type) {
        var open = res.structures[res.structures.length - 1];
        if (open && open.type === type && Math.abs(open.s1 - g.s0) < 1e-6) open.s1 = g.s1;
        else res.structures.push({ type: type, s0: g.s0, s1: g.s1 });
        res.slices.push({
          s0: g.s0, s1: g.s1, s: g.s, k: g.k, x: g.x, y: g.y, az: g.az, z: z, cutArea: 0, fillArea: 0, cut: 0, fill: 0, mass: mass,
          left: sec.left, right: sec.right, qLeft: -sec.left, qRight: sec.right, topsoil: 0, ditch: { left: false, right: false },
          clipped: false, missing: !isFinite(h), bandHit: false, depth: h, structure: type, odd: type === 'bridge' ? h > 0 : h < 0
        });
        return;
      }
      var cs = crossSection(grid, g.q, sec, T, first, z, g.k);
      var cut = (cs.cut.area - g.k * cs.cut.moment) * L, fill = (cs.fill.area - g.k * cs.fill.moment) * L;
      mass += cut * bulking - fill;
      res.cut += cut;
      res.fill += fill;
      // topsoil over the width of the earthworks, not beyond the centre of a curve
      var qLeft = Math.min(-sec.left, cs.cut.min, cs.fill.min), qRight = Math.max(sec.right, cs.cut.max, cs.fill.max), strip = sec.topsoil || 0;
      var ql = g.k < 0 ? Math.max(qLeft, 1 / g.k) : qLeft, qr = g.k > 0 ? Math.min(qRight, 1 / g.k) : qRight;
      var topsoil = strip * (qr - ql - g.k * (qr * qr - ql * ql) / 2) * L;
      res.topsoil += topsoil;
      if (h > res.maxCut) res.maxCut = h;
      if (-h > res.maxFill) res.maxFill = -h;
      res.slices.push({
        s0: g.s0, s1: g.s1, s: g.s, k: g.k, x: g.x, y: g.y, az: g.az, z: z,
        cutArea: cs.cut.area, fillArea: cs.fill.area, cut: cut, fill: fill, mass: mass,
        left: sec.left, right: sec.right,
        qLeft: qLeft, qRight: qRight, topsoil: topsoil, ditch: cs.ditch,
        clipped: cs.clipped, missing: cs.missing, bandHit: cs.bandLeft || cs.bandRight,
        depth: h, structure: null
      });
    });
    res.net = res.cut - res.fill;
    if (!opts || opts.overlaps !== false) markOverlaps(axis, res.slices);
    [['curve-clipped', 'clipped'], ['overlap', 'overlap'], ['band-too-small', 'bandHit'], ['structure-height', 'odd'], ['no-terrain', 'missing']].forEach(function(w) {
      var list = ranges(res.slices, function(sl) { return sl[w[1]]; });
      if (list.length) res.warnings.push({ code: w[0], ranges: list });
    });
    return res;
  }

  // One cross-section for drawing, from the slice nearest to station s:
  // pts = [{ q, t, r }] with terrain t and design r (terrain outside the
  // earthworks), both straight between the points. Points are added where a
  // slope meets the terrain and where cut turns into fill, so the areas equal
  // those of the slice. t is the terrain without the topsoil (topsoil: its
  // thickness). t, r = NaN where heights are missing. structure: 'bridge' or
  // 'tunnel', where the terrain stays as it is and keeps its topsoil.
  function sectionAt(grid, result, section, T, s) {
    var lo = 0, hi = grid.slices.length - 1;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (s > grid.slices[mid].s1) lo = mid + 1; else hi = mid; }
    var sl = result.slices[lo], sec = sectionFor(section, sl.s), qs = grid.slices[lo].q, first = lo * grid.nq, z = sl.z, centre = sl.k ? 1 / sl.k : Infinity;
    var strip = sl.structure ? 0 : sec.topsoil || 0;
    function point(v, t) {
      if (sl.structure) return { q: v, t: t, r: t };
      var l = limits(sec, z, v, sl.ditch);
      return { q: v, t: t, r: isFinite(t) ? Math.min(Math.max(t, l[0]), l[1]) : NaN };
    }
    var pts = [], missing = false;
    for (var j = 0; j < grid.nq; j++) {
      var q = qs[j], t = T[first + j] - strip;
      if (!isFinite(t)) missing = true;
      if (j && !sl.structure && isFinite(t) && isFinite(T[first + j - 1])) {
        var qa = qs[j - 1], ta = T[first + j - 1] - strip, la = limits(sec, z, qa, sl.ditch), lb = limits(sec, z, q, sl.ditch), at = [];
        [0, 1].forEach(function(n) {
          var fa = ta - la[n], fb = t - lb[n];
          if (fa * fb < 0) at.push(fa / (fa - fb));
        });
        if (isFinite(centre) && (centre - qa) * (centre - q) < 0) at.push((centre - qa) / (q - qa));
        at.sort(function(a, b) { return a - b; }).forEach(function(m) { pts.push(point(qa + m * (q - qa), ta + m * (t - ta))); });
      }
      pts.push(point(q, t));
    }
    // nothing is built beyond the centre of the curve
    if (isFinite(centre)) pts = pts.filter(function(p) { return sl.k > 0 ? p.q <= centre + 1e-9 : p.q >= centre - 1e-9; });
    var cut = 0, fill = 0;
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1], b = pts[i], area = (a.t - a.r + b.t - b.r) / 2 * (b.q - a.q);
      if (area > 0) cut += area; else if (area < 0) fill -= area;
    }
    return { index: lo, s: sl.s, z: z, x: sl.x, y: sl.y, az: sl.az, pts: pts, cutArea: cut, fillArea: fill, topsoil: strip,
             qLeft: sl.qLeft, qRight: sl.qRight, clipped: sl.clipped, missing: missing, structure: sl.structure };
  }

  // Design level at offset q of a cross-section, z: gradient, T: terrain there,
  // ditch: of the slice at this station (result.slices[i].ditch)
  function levelAt(sec, z, q, T, ditch) {
    var l = limits(sec, z, q, ditch);
    return Math.min(Math.max(T, l[0]), l[1]);
  }

  // The design as a function (x, y, T) → height, for changing a terrain model.
  // T: existing height there, returned where nothing is built. result: from
  // compute. Beyond the limits of the earthworks (plus MARGIN, as a coarser
  // terrain model meets the slopes elsewhere) the terrain stays.
  var MARGIN = 3;                // m
  function designAt(axis, profile, section, result) {
    var all = JSON.parse(JSON.stringify(section)), slices = result.slices;     // a copy: the route goes on changing
    return function(x, y, T) {
      var w = GEO.locate(axis, x, y), q = w.q;
      if (!w.square) {
        if (w.s <= axis.start || w.s >= axis.end) return T;
        q = q < 0 ? -w.dist : w.dist;       // outside of a kink: slope around the point
      }
      var lo = 0, hi = slices.length - 1;
      while (lo < hi) { var mid = (lo + hi) >> 1; if (w.s > slices[mid].s1) lo = mid + 1; else hi = mid; }
      if (slices[lo].structure || q < slices[lo].qLeft - MARGIN || q > slices[lo].qRight + MARGIN) return T;
      return levelAt(sectionFor(all, w.s), GEO.gradientAt(profile, w.s).z, q, T, slices[lo].ditch);
    };
  }

  // Volumes per section of the route: [{ s0, s1, cut, fill, topsoil, mass }], mass at
  // s1. Slices that cross a boundary are divided by length.
  function byStation(result, step) {
    var sl = result.slices, start = sl[0].s0, end = sl[sl.length - 1].s1, list = [], mass = 0;
    var n = Math.max(1, Math.ceil((end - start) / step - 1e-9));
    for (var i = 0; i < n; i++) list.push({ s0: start + i * step, s1: Math.min(end, start + (i + 1) * step), cut: 0, fill: 0, topsoil: 0, mass: 0 });
    sl.forEach(function(x) {
      for (var k = Math.max(0, Math.floor((x.s0 - start) / step)); k < n && list[k].s0 < x.s1; k++) {
        var part = Math.max(0, Math.min(x.s1, list[k].s1) - Math.max(x.s0, list[k].s0)) / (x.s1 - x.s0);
        list[k].cut += x.cut * part;
        list[k].fill += x.fill * part;
        list[k].topsoil += x.topsoil * part;
      }
    });
    list.forEach(function(r) { mass += r.cut * result.bulking - r.fill; r.mass = mass; });
    return list;
  }

  // Haulage along the route from the mass curve [{ s, m }], straight between
  // the points. Earth balances between two points at the same level; the level
  // is zero up to the last zero of the curve. What is left over at the end is
  // taken away (or brought in) as early as possible after that, so the level
  // rises with the curve until it reaches the final value and stays there.
  // Volume of a move = earth that has to come back to the level, its haul =
  // area between curve and level / volume. Cut that becomes fill within the
  // same slice is not hauled along the route and not contained.
  // → { moves: [{ s0, s1, volume, ahead, haul, m0 }], moved, haul, end,
  //     rest: { s0, s1 } | null }      volumes as fill, like the mass curve
  function haulage(pts) {
    var end = pts[pts.length - 1].m, sg = end < 0 ? -1 : 1, size = 0;
    pts.forEach(function(p) { size = Math.max(size, Math.abs(p.m)); });
    var tol = 1e-9 * Math.max(1, size), goal = Math.abs(end) <= tol ? 0 : Math.abs(end);
    var list = [], lastZero = 0;
    pts.forEach(function(p, i) {
      var v = Math.abs(p.m) <= tol ? 0 : p.m * sg, a = list[list.length - 1];
      if (i && a.v * v < 0) list.push({ s: a.s + (p.s - a.s) * a.v / (a.v - v), v: 0 });
      list.push({ s: p.s, v: v });
    });
    list.forEach(function(p, i) { if (p.v === 0) lastZero = i; });

    var level = 0, moves = [], open = null, rest = null;
    function piece(s0, u, s1, v) {
      var d0 = u - level, d1 = v - level;
      if (!open) open = { s0: s0, volume: 0, area: 0, side: d0 + d1 > 0 ? 1 : -1, m0: level * sg };
      open.area += (Math.abs(d0) + Math.abs(d1)) / 2 * (s1 - s0);
      open.volume += Math.max(0, Math.abs(d0) - Math.abs(d1));
      if (Math.abs(d1) <= tol) {
        if (open.volume > tol) {
          moves.push({ s0: open.s0, s1: s1, volume: open.volume, ahead: open.side * sg > 0, haul: open.area / open.volume, m0: open.m0 });
        }
        open = null;
      }
    }
    for (var i = 1; i < list.length; i++) {
      var s = list[i - 1].s, u = list[i - 1].v, S = list[i].s, v = list[i].v, max = i > lastZero ? goal : 0;
      if (Math.abs(u - level) <= tol) u = level;
      // back to the level within this piece
      if ((u - level) * (v - level) < 0) {
        var x = s + (S - s) * (level - u) / (v - u);
        piece(s, u, x, level);
        s = x; u = level;
      }
      // on the level and rising: what is left over
      if (u === level && v > level && level < max) {
        var to = Math.min(v, max), y = s + (S - s) * (to - u) / (v - u);
        if (!rest) rest = { s0: s, s1: y };
        rest.s1 = y;
        level = u = to;
        s = y;
      }
      if (Math.abs(v - level) <= tol) v = level;
      if (u !== level || v !== level) piece(s, u, S, v);
    }
    var moved = 0, work = 0;
    moves.forEach(function(m) { moved += m.volume; work += m.volume * m.haul; });
    return { moves: moves, moved: moved, haul: moved ? work / moved : 0, end: goal * sg, rest: rest };
  }

  function haul(result) {
    return haulage([{ s: result.slices[0].s0, m: 0 }].concat(result.slices.map(function(x) { return { s: x.s1, m: x.mass }; })));
  }

  return { structureAt: structureAt, ditchWidth: ditchWidth, levelAt: levelAt, sectionFor: sectionFor, widest: widest, designAt: designAt, sectionAt: sectionAt, haul: haul, haulage: haulage, byStation: byStation, defaults: defaults, formationOffset: formationOffset, layout: layout, fillGaps: fillGaps, axisTerrain: axisTerrain, compute: compute };
})(typeof require === 'function' ? require('./route-geometry.js') : ROUTE_GEOMETRY);

if (typeof module !== 'undefined' && module.exports) module.exports = ROUTE_EARTHWORKS;
