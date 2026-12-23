/**
 * geoBIM.app
 * © 2026 Christof Lorenz
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// ===============================
// Checks for route-geometry.js, route-earthworks.js, route-export.js, route-ifc.js and
// route-trace.js, route-optimize.js and route-search.js against cases whose
// result is known without them: closed formulas, plane geometry, a count over
// a square grid, and the grading of the site analysis.
//
// The expected values are worked out here on purpose, not with functions of
// the two modules.
//
// Usage:  node tools/route-check.js
//         node tools/route-check.js 9k   only this one of the slow cases 9k, 12
//         node tools/route-check.js 12   and 13, with all quick ones: run the
//         node tools/route-check.js 13   three at once
// Output: one table per case with expected value, actual value, deviation and
//         limit. Exit code 0 all within their limits, 1 otherwise.
// ===============================
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const G = require('../route-geometry.js');
const E = require('../route-earthworks.js');
const X = require('../route-export.js');
const I = require('../route-ifc.js');
const T = require('../route-trace.js');
const O = require('../route-optimize.js');
const S = require('../route-search.js');

// UTM-sized coordinates, so rounding is as in real use
const X0 = 512345.678, Y0 = 5403210.987;

let failed = 0, count = 0;
const part = name => !process.argv[2] || process.argv[2] === name;
function title(t) {
  console.log('\n' + t);
  console.log('  ' + 'Größe'.padEnd(50) + 'Soll'.padStart(24) + 'Ist'.padStart(24) + 'Abweichung'.padStart(14) + 'Grenze'.padStart(12));
}
function row(name, soll, ist, dev, limit, unit) {
  const ok = Math.abs(dev) <= limit;             // NaN fails
  count++;
  if (!ok) failed++;
  const f = v => typeof v === 'number' ? v.toFixed(4) : String(v);
  const e = v => (v === 0 ? '0' : Math.abs(v) < 0.001 ? v.toExponential(1) : v.toFixed(4)) + (unit ? ' ' + unit : '');
  console.log('  ' + name.padEnd(50) + f(soll).padStart(24) + f(ist).padStart(24) + e(dev).padStart(14) + e(limit).padStart(12) + (ok ? '  ok' : '  FEHLER'));
}
const abs = (name, soll, ist, limit, unit) => row(name, soll, ist, ist - soll, limit, unit);
const rel = (name, soll, ist, limitPct) => row(name, soll, ist, (ist - soll) / soll * 100, limitPct, '%');
const same = (name, soll, ist) => row(name, soll, ist, String(soll) === String(ist) ? 0 : NaN, 0);
const codes = list => list.map(e => e.code).join(',') || 'keine';

const section = o => Object.assign(E.defaults(), { crossfall: 0, pavement: 0 }, o);
// Straight axis of length L in an odd direction
const AZ = 0.7123;
const straight = L => G.buildAxis([{ x: X0, y: Y0 }, { x: X0 + L * Math.sin(AZ), y: Y0 + L * Math.cos(AZ) }]);
// Bend with the given radius and deflection, legs of length leg
function bend(r, delta, leg) {
  const x1 = X0 + leg * Math.sin(AZ), y1 = Y0 + leg * Math.cos(AZ);
  return G.buildAxis([{ x: X0, y: Y0 }, { x: x1, y: y1, r }, { x: x1 + leg * Math.sin(AZ + delta), y: y1 + leg * Math.cos(AZ + delta) }]);
}
const level = (axis, z0, grade) => G.buildProfile([{ s: axis.start, z: z0 }, { s: axis.end, z: z0 + (grade || 0) * axis.length }]);
function run(axis, profile, sec, terrain, opts) {
  const grid = E.layout(axis, sec, opts);
  return E.compute(grid, profile, sec, Float64Array.from(grid.x, (x, i) => terrain(x, grid.y[i])), opts);
}

// ---------------------------------------------------------------- 1
title('1  Gerade, ebenes Gelände, konstanter Damm / Einschnitt: Trapezfläche × Länge');
{
  const L = 137.3, h = 1.73, B = 4.5, axis = straight(L), sec = section({ left: 2.5, right: 2, pavement: 0.4 });
  let r = run(axis, level(axis, 300 + h + 0.4), sec, () => 300);
  rel('Auftrag, h = 1,73 m, 1:2 [m³]', (B * h + 2 * h * h) * L, r.fill, 1e-6);
  abs('Abtrag dabei [m³]', 0, r.cut, 1e-6, 'm³');
  abs('Böschungsfuß rechts, 2 + 2·h [m]', 2 + 2 * h, r.slices[50].qRight, 1e-6, 'm');
  r = run(axis, level(axis, 300 - h + 0.4), sec, () => 300);
  rel('Abtrag, h = 1,73 m, 1:1,5 [m³]', (B * h + 1.5 * h * h) * L, r.cut, 1e-6);
  abs('Massenlinie am Ende, Faktor 1,1 [m³]', (B * h + 1.5 * h * h) * L * 1.1,
      run(axis, level(axis, 300 - h + 0.4), sec, () => 300, { bulking: 1.1 }).slices.at(-1).mass, 1e-4, 'm³');
}

// ---------------------------------------------------------------- 2
title('2  Gerade, Gelände längs +3 %, Gradiente −2 %: von Damm in Einschnitt');
{
  // h(s) = 2.1 − 0.05·s: fill up to s = 42, then cut. ∫(B·h + n·h²) ds
  const L = 100, B = 5, axis = straight(L), sec = section({ left: 2.5, right: 2.5 });
  const along = (x, y) => (x - X0) * Math.sin(AZ) + (y - Y0) * Math.cos(AZ);
  const r = run(axis, level(axis, 302.1, -0.02), sec, (x, y) => 300 + 0.03 * along(x, y));
  const V = (l, n) => B * 0.05 * l * l / 2 + n * 0.05 * 0.05 * l ** 3 / 3;
  rel('Auftrag [m³]', V(42, 2), r.fill, 0.01);
  rel('Abtrag [m³]', V(58, 1.5), r.cut, 0.01);
}

// ---------------------------------------------------------------- 3
title('3  Kreisbogen R = 30 m, ebenes Gelände, einseitige Querneigung 8 %: Guldin');
{
  // Fill section as a polygon, area and centroid by the shoelace formula
  const h = 1.6, i = 0.08, b = 3, n = 2, hl = h + i * b, hr = h - i * b;
  const poly = [[-b - n * hl, 0], [b + n * hr, 0], [b, hr], [-b, hl]];
  let A = 0, S = 0;
  poly.forEach(([x1, y1], j) => {
    const [x2, y2] = poly[(j + 1) % 4], c = x1 * y2 - x2 * y1;
    A += c / 2; S += (x1 + x2) * c / 6;
  });
  const q = S / A, R = 30, D = 100 * Math.PI / 180;
  for (const [name, sign] of [['Rechtsbogen', 1], ['Linksbogen', -1]]) {
    const axis = bend(R, sign * D, 60);
    const r = run(axis, level(axis, 300 + h), section({ left: b, right: b, crossfall: i, crossfallType: 'oneway' }), () => 300);
    const fill = r.slices.filter(s => s.k).reduce((sum, s) => sum + s.fill, 0);
    rel(name + ', A · Weg des Schwerpunkts [m³]', A * (R - sign * q) * D, fill, 1e-6);
  }
  console.log(`  (ohne Krümmung wären es ${(A * R * D).toFixed(4)} m³, Schwerpunkt bei q = ${q.toFixed(3)} m)`);
}

// ---------------------------------------------------------------- 4
title('4  Bogen und Tangenten: Anschluss in Lage und Richtung');
{
  // By hand: north 100, then east 100, R = 40, start at station 1000
  const a = G.buildAxis([{ x: X0, y: Y0 }, { x: X0, y: Y0 + 100, r: 40 }, { x: X0 + 100, y: Y0 + 100 }], 1000);
  abs('90°-Bogen R = 40: Tangentenlänge [m]', 40, a.points[1].t, 1e-9, 'm');
  abs('Station Bogenende [m]', 1060 + 20 * Math.PI, a.points[1].s2, 1e-9, 'm');
  const m = G.pointAt(a, 1060 + 10 * Math.PI);
  abs('Bogenmitte, Ost − X0 [m]', 40 * (1 - Math.SQRT1_2), m.x - X0, 1e-6, 'm');
  abs('Bogenmitte, Nord − Y0 [m]', 60 + 40 * Math.SQRT1_2, m.y - Y0, 1e-6, 'm');

  // 500 random axes: gaps at the joints, and at the last tangent point
  let seed = 7, gap = 0, turn = 0, end = 0, joints = 0, axes = 0;
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  while (axes < 500) {
    const pts = [{ x: X0, y: Y0 }];
    let az = rnd() * 6;
    for (let j = 0; j < 7; j++) {
      const d = 60 + 300 * rnd(), p = pts.at(-1);
      pts.push({ x: p.x + d * Math.sin(az), y: p.y + d * Math.cos(az), r: 10 + 90 * rnd() });
      az += (rnd() - 0.5) * 4;
    }
    const ax = G.buildAxis(pts);
    if (!ax.ok) continue;
    axes++;
    ax.elements.forEach((el, j) => {
      const e = G.elementAt(el, el.length), nx = ax.elements[j + 1];
      if (!nx) { end = Math.max(end, Math.hypot(e.x - pts.at(-1).x, e.y - pts.at(-1).y)); return; }
      joints++;
      gap = Math.max(gap, Math.hypot(e.x - nx.x, e.y - nx.y));
      turn = Math.max(turn, Math.hypot(Math.sin(e.az) - Math.sin(nx.az), Math.cos(e.az) - Math.cos(nx.az)));
    });
  }
  abs(`${joints} Übergänge, größter Versatz [mm]`, 0, gap * 1000, 0.1, 'mm');
  abs('größter Knick, als Versatz auf 100 m [mm]', 0, turn * 1e5, 0.1, 'mm');
  abs('Achsende gegen letzten Tangentenpunkt [mm]', 0, end * 1000, 0.1, 'mm');

  // Tangents that do not fit: 90° at both points, 100 m apart, 70 + 50 > 100
  const z = r => G.buildAxis([{ x: 0, y: 0 }, { x: 0, y: 200, r }, { x: 100, y: 200, r: 50 }, { x: 100, y: 0 }]);
  same('Radius 70 neben Radius 50 auf 100 m', 'radius-too-large', codes(z(70).errors));
  abs('größter möglicher Radius [m]', 50, z(70).errors[0].maxFirst, 1e-6, 'm');
  same('mit diesem Radius', 'keine', codes(z(z(70).errors[0].maxFirst).errors));
}

// ---------------------------------------------------------------- 5
title('5  Kuppe und Wanne: +4 % / −2 % und −4 % / +2 %, H = 2000 m');
for (const [name, v] of [['Kuppe', 1], ['Wanne', -1]]) {
  // T = 2000/2·0.06 = 60, f = 60²/4000 = 0.9; top 80 m after the start of the
  // curve (0.04·2000), 1.6 m above it
  const p = G.buildProfile([{ s: 0, z: 100 }, { s: 200, z: 100 + v * 8, h: 2000 }, { s: 400, z: 100 + v * 4 }]), c = p.points[1];
  const z = s => G.gradientAt(p, s).z;
  same(name + ': Art', v > 0 ? 'crest' : 'sag', c.type);
  abs(name + ': Tangentenlänge T [m]', 60, c.t, 1e-9, 'm');
  abs(name + ': Stich f [m]', 0.9, c.f, 1e-9, 'm');
  abs(name + ': Höhe am Neigungspunkt [m]', 100 + v * 7.1, z(200), 1e-9, 'm');
  abs(name + ': Höhe Ausrundungsanfang, s = 140 [m]', 100 + v * 5.6, z(140), 1e-9, 'm');
  abs(name + ': Höhe Ausrundungsende, s = 260 [m]', 100 + v * 6.8, z(260), 1e-9, 'm');
  abs(name + ': Hoch-/Tiefpunkt, s = 220 [m]', 100 + v * 7.2, z(220), 1e-9, 'm');
  abs(name + ': Neigung dort', 0, G.gradientAt(p, 220).g, 1e-12);
}
{
  const p = h => G.buildProfile([{ s: 0, z: 0 }, { s: 100, z: 4, h }, { s: 200, z: 2, h: 2000 }, { s: 300, z: 6 }]);
  // second point: −2 % / +4 %, T = 60, leaves 40 m for the first: H = 40·2/0.06
  same('Ausrundungen überlappen sich', 'radius-too-large', codes(p(2000).errors));
  abs('größter möglicher Halbmesser [m]', 4000 / 3, p(2000).errors[0].maxFirst, 1e-6, 'm');
}

// ---------------------------------------------------------------- 6
// Rolling terrain, right and left curves, vertical curve, crown
const hilly = (x, y) => 300 + 2.2 * Math.sin((x - X0) / 31) + 1.7 * Math.cos((y - Y0) / 23) + 0.02 * (x - X0);
const wavy = G.buildAxis([{ x: X0, y: Y0 }, { x: X0 + 90, y: Y0 + 60, r: 45 }, { x: X0 + 190, y: Y0 + 10, r: 60 }, { x: X0 + 280, y: Y0 + 80 }]);
const wavyZ = G.buildProfile([{ s: 0, z: 302 }, { s: 150, z: 304.5, h: 1500 }, { s: wavy.end, z: 302 }]);
const wavySec = E.defaults();
const base = run(wavy, wavyZ, wavySec, hilly, { band: 25 });
title('6  Raster halbiert: bewegtes Gelände, zwei Bögen, Kuppe (Soll = 0,5 × 0,25 m)');
{
  const fine = run(wavy, wavyZ, wavySec, hilly, { band: 25, ds: 0.5, dq: 0.25 });
  rel('Abtrag [m³]', fine.cut, base.cut, 0.5);
  rel('Auftrag [m³]', fine.fill, base.fill, 0.5);
  same('Warnungen', 'keine', codes(base.warnings));
}

// ---------------------------------------------------------------- 7
title('7  Zusatz: dieselbe Trasse, ausgezählt auf einem Quadratraster 0,2 m');
{
  // Every cell once, assigned to its nearest station: independent of slices
  // and of the (1 − k·q) term
  const a = 0.2, s = wavySec;
  let cut = 0, fill = 0;
  for (let x = X0 - 30; x < X0 + 310; x += a) for (let y = Y0 - 40; y < Y0 + 120; y += a) {
    const w = G.locate(wavy, x, y);
    if (!w.square || w.dist > 27) continue;
    const z = G.gradientAt(wavyZ, w.s).z, P = z - 0.4 - 0.03 * Math.min(2, Math.abs(w.q)), d = Math.max(0, Math.abs(w.q) - 2);
    const T = hilly(x, y), dh = T - Math.min(Math.max(T, P - d / s.slopeFill), P + d / s.slopeCut);
    if (dh > 0) cut += dh * a * a; else fill -= dh * a * a;
  }
  rel('Abtrag [m³]', cut, base.cut, 0.2);
  rel('Auftrag [m³]', fill, base.fill, 0.2);
}

// ---------------------------------------------------------------- 8
title('8  Zusatz: enge Kurve, Böschung reicht über den Mittelpunkt hinaus');
{
  // Right curve R = 6, embankment h = 3, half width 2, 1:2 — foot at 8 m.
  // Closed formula ∫ h(q)·(1 − q/R) dq over the part inside q < 6
  const R = 6, h = 3, D = Math.PI / 2, axis = bend(R, D, 40), sec = section({ left: 2, right: 2 });
  const r = run(axis, level(axis, 300 + h), sec, () => 300);
  const F = (q0, q1, f) => { let s = 0; const n = 2000; for (let i = 0; i < n; i++) { const q = q0 + (q1 - q0) * (i + 0.5) / n; s += f(q) * (1 - q / R); } return s * (q1 - q0) / n; };
  const want = (F(-8, -2, q => 3 + (q + 2) / 2) + F(-2, 2, () => 3) + F(2, 6, q => 3 - (q - 2) / 2)) * R * D;
  rel('Auftrag im Bogen [m³]', want, r.slices.filter(s => s.k).reduce((sum, s) => sum + s.fill, 0), 1e-4);
  same('Meldungen', 'curve-clipped,overlap', codes(r.warnings));
  const c = r.warnings[0].ranges[0], e = axis.points[1];
  abs('gemeldeter Bereich beginnt am Bogenanfang [m]', e.s1, c.s0, 1e-6, 'm');
  abs('und endet am Bogenende [m]', e.s2, c.s1, 1e-6, 'm');
  same('gleiche Kurve mit R = 20', 'keine', codes(run(bend(20, D, 40), level(bend(20, D, 40), 300 + h), sec, () => 300).warnings));
  // Hairpin: legs 14 m apart, embankment feet at 8 m, so 2 m overlap
  const hp = w => { const ax = G.buildAxis([{ x: 0, y: 0 }, { x: 0, y: 80, r: w / 2 }, { x: w, y: 80, r: w / 2 }, { x: w, y: 0 }]); return codes(run(ax, level(ax, 300 + h), sec, () => 300).warnings); };
  same('Kehre, Schenkel 14 m auseinander', 'curve-clipped,overlap', hp(14));
  same('Kehre, Schenkel 17 m auseinander', 'keine', hp(17));
  same('Böschung breiter als der Streifen (3 m)', 'band-too-small', codes(run(straight(50), level(straight(50), 300 + h), sec, () => 300, { band: 3 }).warnings));
  same('Gelände ohne Höhen', 'no-terrain', codes(run(straight(50), level(straight(50), 300 + h), sec, x => x > X0 + 20 ? NaN : 300).warnings));
}

// ---------------------------------------------------------------- 9
title('9  Startwerte: Radien, Gradiente aus dem Gelände, Lücken');
{
  // 90° between legs of 30 and 100 m: at most 15 m tangent, so R = 15
  const pts = [{ x: 0, y: 0 }, { x: 0, y: 30 }, { x: 100, y: 30 }, { x: 200, y: 30 }];
  same('Radien, Vorgabe 20 m', '0,15,20,0', G.fitRadii(pts, 20).join());
  same('Achse damit', 'keine', codes(G.buildAxis(pts.map((p, i) => ({ ...p, r: G.fitRadii(pts, 20)[i] }))).errors));

  const terrain = f => Array.from({ length: 400 }, (_, i) => ({ s: i + 0.5, z: f(i + 0.5) }));
  const grade = p => Math.max(...p.points.map(q => Math.abs(q.g2)));
  let fit = G.fitProfile(terrain(s => 300 + 0.04 * s), 0, 400);
  same('gleichmäßig 4 %: Zahl der Neigungspunkte', 2, fit.length);
  rel('Neigung [%]', 4, G.buildProfile(fit).points[0].g2 * 100, 0.3);
  // Hill of 25 m on 400 m, flanks up to 20 %
  const hill = terrain(s => 300 + 12.5 * (1 - Math.cos(s * Math.PI / 200)));
  fit = G.fitProfile(hill, 0, 400);
  const p = G.buildProfile(fit);
  same('Hügel: Gradiente gültig', 'keine', codes(p.errors));
  row('größte Neigung, höchstens 10 [%]', 10, grade(p) * 100, Math.max(0, grade(p) * 100 - 10), 1e-9, '%');
  abs('Anfang auf dem Gelände [m]', hill[0].z, fit[0].z, 0.005, 'm');
  abs('Ende auf dem Gelände [m]', hill[399].z, fit.at(-1).z, 0.005, 'm');
  // 15 % throughout cannot be followed with 10 %
  const steep = G.buildProfile(G.fitProfile(terrain(s => 300 + 0.15 * s), 0, 400));
  row('Hang 15 %: Neigung höchstens 10 [%]', 10, grade(steep) * 100, Math.max(0, grade(steep) * 100 - 10), 1e-9, '%');
  same('Gelände ohne Höhen', null, G.fitProfile(terrain(() => NaN), 0, 400));

  const axis = straight(3), grid = E.layout(axis, section({ left: 1, right: 1 }), { dq: 1, band: 1 });
  const T = [NaN, 1, NaN, NaN, 4, 5, NaN, 7, NaN, NaN, NaN, NaN, NaN, NaN, NaN];
  same('Lücken quer zur Achse: gefüllt', 6, E.fillGaps(grid, T));
  same('Höhen danach', '1,1,2,3,4,5,6,7,7,7,NaN,NaN,NaN,NaN,NaN', T.join());
}

// ---------------------------------------------------------------- 9b
title('9b Höhenplan: Ausrundungen beim Ziehen, Massen je Abschnitt');
{
  // ±10 % over 50 m: change of grade 0.2 at both inner points, T = H·0.1
  const pts = [{ s: 0, z: 0, h: 0 }, { s: 50, z: 5, h: 500 }, { s: 100, z: 0, h: 500 }, { s: 150, z: 5, h: 0 }];
  const fit = G.fitCurves(pts);
  same('H = 500 m, T = 50 m überlappt', true, G.buildProfile(pts).errors.length > 0);
  same('Halbmesser danach (T = 25 m)', '0,250,250,0', fit.map(p => p.h).join());
  same('Gradiente danach', 'keine', codes(G.buildProfile(fit).errors));
  same('passende Halbmesser bleiben', '0,200,200,0', G.fitCurves(pts.map(p => ({ ...p, h: p.h && 200 }))).map(p => p.h).join());

  const rows = E.byStation(base, 20), sum = k => rows.reduce((a, r) => a + r[k], 0);
  rel('Abtrag, Summe der Abschnitte [m³]', base.cut, sum('cut'), 1e-9);
  rel('Auftrag, Summe der Abschnitte [m³]', base.fill, sum('fill'), 1e-9);
  rel('Massenlinie am Ende [m³]', base.slices.at(-1).mass, rows.at(-1).mass, 1e-9);
  abs('letzter Abschnitt endet am Achsende [m]', wavy.end, rows.at(-1).s1, 1e-9, 'm');
}

// ---------------------------------------------------------------- 9c
title('9c Transport: Ausgleich und Förderweite aus der Massenlinie');
{
  const line = (...v) => { const p = []; for (let i = 0; i < v.length; i += 2) p.push({ s: v[i], m: v[i + 1] }); return p; };
  const text = h => h.moves.map(m => `${m.s0}-${m.s1}:${+m.volume.toFixed(6)}${m.ahead ? '>' : '<'}${+m.haul.toFixed(6)}`).join(' ') + (h.rest ? ` Rest ${h.rest.s0}-${h.rest.s1}:${h.end}` : '');
  // cut 10 m³/m over 100 m, fill over the next 100 m: centres 50 and 150
  same('Abtrag vor Auftrag', '0-200:1000>100', text(E.haulage(line(0, 0, 100, 1000, 200, 0))));
  same('Auftrag vor Abtrag', '0-200:1000<100', text(E.haulage(line(0, 0, 100, -1000, 200, 0))));
  // fill only up to 150: the first 50 m of cut are left over, the rest moves from 75 to 125
  same('Überschuss 500 m³', '50-150:500>50 Rest 0-50:500', text(E.haulage(line(0, 0, 100, 1000, 150, 500))));
  same('Fehlmenge 500 m³', '50-150:500<50 Rest 0-50:-500', text(E.haulage(line(0, 0, 100, -1000, 150, -500))));
  same('zwei Buckel: 5 + 10 m³', '0-40:15>16.666667', text(E.haulage(line(0, 0, 10, 10, 20, 5, 30, 10, 40, 0))));
  same('Nulldurchgang im Abschnitt', '0-20:10>10 20-40:10<10', text(E.haulage(line(0, 0, 10, 10, 30, -10, 40, 0))));
  same('nur Abtrag', ' Rest 0-100:1000', text(E.haulage(line(0, 0, 100, 1000))));
  same('ebene Linie', '', text(E.haulage(line(0, 0, 100, 0))));

  // Independent of the balancing: all earth is moved or left over, and the
  // work is the first moment of the volumes, outside the stretches left over
  let seed = 7, worstV = 0, worstM = 0;
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let k = 0; k < 500; k++) {
    const p = [{ s: 0, m: 0 }];
    for (let i = 1; i < 40; i++) p.push({ s: i * 5, m: p[i - 1].m + (rnd() - 0.5) * 100 });
    if (k % 3 === 0) p.push({ s: 200, m: 0 });
    const h = E.haulage(p), sg = h.end < 0 ? -1 : 1;
    let up = 0, moment = 0;
    p.forEach((q, i) => { if (i) { const d = q.m - p[i - 1].m; up += Math.max(0, d * sg); moment -= d * (q.s + p[i - 1].s) / 2; } });
    worstV = Math.max(worstV, Math.abs(h.moved + Math.abs(h.end) - up));
    // moment of the whole curve = signed work − moment of the rest; only closed curves have none
    if (h.end === 0) worstM = Math.max(worstM, Math.abs(moment - h.moves.reduce((a, m) => a + (m.ahead ? 1 : -1) * m.volume * m.haul, 0)));
  }
  abs('500 Zufallslinien: bewegt + Rest = Abtrag [m³]', 0, worstV, 1e-8, 'm³');
  abs('geschlossene Linien: Förderarbeit = Moment [m⁴]', 0, worstM, 1e-7, 'm⁴');
  const h = E.haul(base);
  rel('Trasse aus Fall 6: Rest = Ende der Massenlinie [m³]', base.slices.at(-1).mass, h.end, 1e-9);
}

// ---------------------------------------------------------------- 9d
title('9d Querschnitt: gezeichnete Flächen gegen Handrechnung und Massenrechnung');
{
  const make = (axis, prof, sec, terrain, opts) => {
    const grid = E.layout(axis, sec, opts), T = Float64Array.from(grid.x, (x, i) => terrain(x, grid.y[i], i, grid));
    const res = E.compute(grid, prof, sec, T);
    return { grid, res, at: s => E.sectionAt(grid, res, sec, T, s), T };
  };
  const kinks = cs => cs.pts.filter((p, i) => i && i < cs.pts.length - 1 && Math.abs((p.r - cs.pts[i - 1].r) / (p.q - cs.pts[i - 1].q) - (cs.pts[i + 1].r - p.r) / (cs.pts[i + 1].q - p.q)) > 1e-6).map(p => `${p.q.toFixed(3)}/${p.r.toFixed(3)}`).join(' ');
  const axis = straight(60);
  // dam 1.7 m high, 2 m to both sides, 1:2
  let m = make(axis, level(axis, 301.7), section({}), () => 300);
  same('Damm: Knickpunkte q/z', '-5.400/300.000 -2.000/301.700 2.000/301.700 5.400/300.000', kinks(m.at(30)));
  rel('Damm: Fläche [m²]', 4 * 1.7 + 2 * 1.7 * 1.7, m.at(30).fillArea, 1e-9);
  abs('Station 30: nächste Scheibe [m]', 30, m.at(30).s, 0.5 + 1e-9, 'm');
  // terrain falls 1:5 to the right through the axis: cut left (1:1.5), fill
  // right (1:2). Feet: 2 + 0.4/(1/1.5 − 1/5) and 2 + 0.4/(1/2 − 1/5)
  m = make(axis, level(axis, 300), section({}), (x, y, i, g) => 300 - g.q[i % g.nq] / 5);
  same('Hanganschnitt: Knickpunkte q/z', `${(-2 - 0.4 / (2 / 3 - 0.2)).toFixed(3)}/300.571 -2.000/300.000 2.000/300.000 ${(2 + 0.4 / 0.3).toFixed(3)}/299.333`, kinks(m.at(30)));
  rel('Hanganschnitt: Abtrag [m²]', 0.4 * (2 + 0.4 / (2 / 3 - 0.2)) / 2, m.at(30).cutArea, 1e-6);
  rel('Hanganschnitt: Auftrag [m²]', 0.4 * (2 + 0.4 / 0.3) / 2, m.at(30).fillArea, 1e-6);
  // every slice of the winding route, and a bend whose slopes pass its centre
  const worst = q => q.res.slices.reduce((w, sl) => { const c = q.at(sl.s); return Math.max(w, Math.abs(c.cutArea - sl.cutArea), Math.abs(c.fillArea - sl.fillArea)); }, 0);
  abs('Trasse aus Fall 6, alle Scheiben [m²]', 0, worst(make(wavy, wavyZ, wavySec, hilly, { band: 25 })), 1e-9, 'm²');
  const tight = bend(8, 1.2, 40), cl = make(tight, level(tight, 306), section({}), () => 300);
  same('enge Kurve: Mittelpunkt überschritten', true, cl.res.slices.some(s => s.clipped));
  abs('enge Kurve, alle Scheiben [m²]', 0, worst(cl), 1e-9, 'm²');
}

// ---------------------------------------------------------------- 9e
title('9e Radien vorschlagen');
{
  const o = { speed: 30, friction: 0.15, crossfall: 0.03, crossfallType: 'oneway', vehicle: 15, deviation: 2 };
  const text = l => l.filter(Boolean).map(s => `${s.r} ${s.reason}${s.other === null ? '' : s.other + 1}`).join(', ');
  const corner = (deg, a, b, sign = 1) => { const d = deg * Math.PI / 180 * sign; return [{ x: 0, y: 0 }, { x: 0, y: a }, { x: b * Math.sin(d), y: a + b * Math.cos(d) }]; };
  // 900 / (127 · 0.18) = 39.4 with the fall to the inside, 900 / (127 · 0.12) = 59.1 to the outside
  same('90° rechts, Gefälle nach innen', '40 speed', text(G.suggestRadii(corner(90, 100, 100), o)));
  same('90° links, Gefälle nach außen', '60 speed', text(G.suggestRadii(corner(90, 100, 100, -1), o)));
  same('Dachprofil: immer außen', '60 speed', text(G.suggestRadii(corner(90, 100, 100), { ...o, crossfallType: 'crown' })));
  same('10 km/h: Fahrzeug maßgebend', '15 vehicle', text(G.suggestRadii(corner(90, 100, 100), { ...o, speed: 10 })));
  // 2 / (1/cos 10° − 1) = 129.6
  same('20°: 2 m Abstand zum Knickpunkt', '125 deviation', text(G.suggestRadii(corner(20, 100, 100), o)));
  same('1°: Obergrenze', '1000 max', text(G.suggestRadii(corner(1, 100, 100), o)));
  same('gerade', '40 straight', text(G.suggestRadii(corner(0, 100, 100), o)));
  // 20° with a leg of 20 m: 20 / tan 10° = 113.4
  same('20°, Schenkel 20 m', '110 leg1', text(G.suggestRadii(corner(20, 20, 100), o)));
  const tight = G.suggestRadii(corner(90, 100, 25), o);
  same('90°, Schenkel 25 m: zu eng', '25 tight3', text(tight));
  abs('  mögliche Geschwindigkeit, √(127·0,18·25) [km/h]', Math.sqrt(127 * 0.18 * 25), tight[1].speed, 1e-9, 'km/h');
  // two right angles 60 m apart: 30 m each; 100 m apart: both 40, enough room
  const zed = m => [{ x: 0, y: 0 }, { x: 0, y: 100 }, { x: m, y: 100 }, { x: m, y: 0 }];
  same('zwei Kurven, 60 m dazwischen', '30 tight3, 30 tight2', text(G.suggestRadii(zed(60), o)));
  same('zwei Kurven, 100 m dazwischen', '40 speed, 40 speed', text(G.suggestRadii(zed(100), o)));
  let err = '';
  try { G.suggestRadii(corner(90, 100, 100), { ...o, crossfallType: 'crown', crossfall: 0.15 }); } catch (e) { err = 'Fehler'; }
  same('Querneigung = Reibung', 'Fehler', err);

  // 2000 random lines: always a valid axis; below the smallest radius only
  // when marked and then without room left on one leg
  let seed = 11, bad = 0, small = 0, room = 0, tights = 0;
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let k = 0; k < 2000; k++) {
    const p = [{ x: X0, y: Y0 }];
    let az = rnd() * 6;
    for (let i = 0; i < 7; i++) { const l = 10 + rnd() * 150, q = p.at(-1); az += (rnd() - 0.5) * 4; p.push({ x: q.x + l * Math.sin(az), y: q.y + l * Math.cos(az) }); }
    const s = G.suggestRadii(p, o), pts = p.map((q, i) => ({ ...q, r: s[i] ? s[i].r : 0 }));
    const errors = q => G.buildAxis(q).errors.length;
    if (errors(pts)) bad++;
    s.forEach((v, i) => {
      if (!v) return;
      if ((v.r < v.min) !== (v.reason === 'tight')) small++;
      if (v.reason === 'tight') { tights++; if (!errors(pts.map((q, j) => j === i ? { ...q, r: v.r + 0.25 } : q)) && s[i - 1]?.reason !== 'tight' && s[i + 1]?.reason !== 'tight') room++; }
    });
  }
  same('2000 Zufallslinien: ungültige Achsen', 0, bad);
  same('  unter Mindestradius ohne Kennzeichen', 0, small);
  same('  gekennzeichnet, obwohl noch Platz ist', 0, room);
  same('  enge Kurven kommen vor', true, tights > 100);
}

// ---------------------------------------------------------------- 9f
title('9f Gelände in der Karte: Sollhöhe als Funktion');
{
  // Bend on uneven terrain: volumes of the changed terrain, summed in a plain
  // grid of 0.25 m, against the volumes along the axis
  const axis = bend(40, 1.1, 70), prof = level(axis, 300.6, 0.02), sec = section({ pavement: 0.4, crossfall: 0.03, crossfallType: 'crown' });
  const terrain = (x, y) => 301 + 1.6 * Math.sin((x - X0) / 17) + 1.1 * Math.cos((y - Y0) / 23);
  const r = run(axis, prof, sec, terrain, { ds: 0.5, dq: 0.25 }), at = E.designAt(axis, prof, sec, r);
  let cut = 0, fill = 0, far = 0;
  const xs = [], ys = [], c = 0.25;
  for (const sl of r.slices) { xs.push(sl.x); ys.push(sl.y); }
  const x0 = Math.min(...xs) - 20, x1 = Math.max(...xs) + 20, y0 = Math.min(...ys) - 20, y1 = Math.max(...ys) + 20;
  for (let x = x0 + c / 2; x < x1; x += c) for (let y = y0 + c / 2; y < y1; y += c) {
    const T = terrain(x, y), d = T - at(x, y, T);
    if (d > 0) cut += d * c * c; else fill -= d * c * c;
  }
  rel('Abtrag im Gelände gegen Achse [m³]', r.cut, cut, 0.5);
  rel('Auftrag im Gelände gegen Achse [m³]', r.fill, fill, 0.5);
  const p = G.pointAt(axis, 60), up = G.pointAt(axis, 60, 1.5), z = G.gradientAt(prof, 60).z;
  abs('Planum auf der Achse [m]', z - 0.4, at(p.x, p.y, 299), 1e-9, 'm');
  abs('Planum 1,5 m rechts, 3 % [m]', z - 0.4 - 0.045, at(up.x, up.y, 299), 1e-9, 'm');
  const off = G.pointAt(axis, 60, 60), before = G.pointAt(axis, 0);
  abs('60 m daneben unverändert [m]', 299, at(off.x, off.y, 299), 0, 'm');
  abs('vor dem Anfang unverändert [m]', 299, at(before.x - 2 * Math.sin(AZ), before.y - 2 * Math.cos(AZ), 299), 0, 'm');
}

// ---------------------------------------------------------------- 9g
title('9g Abschnitte mit eigenem Querschnitt');
{
  // Embankment of height h on level ground: area = b·h + (nL + nR)/2·h², linear
  // in width and slope, so a transition counts with the mean of both areas
  const L = 200, h = 1.5, axis = straight(L), prof = level(axis, 301.5), flat = () => 300, area = (b, n) => b * h + n * h * h;
  const part = o => ({ from: 80, to: 110, taper: 0, left: 2, right: 2, slopeCut: 1.5, slopeFill: 2, ...o });
  const vol = parts => run(axis, prof, section({ parts }), flat);
  const A = area(4, 2), B = area(6.5, 2), C = area(4, 3);
  abs('30 m lang 2,5 m breiter, ohne Übergang [m³]', A * 170 + B * 30, vol([part({ right: 4.5 })]).fill, 1e-6, 'm³');
  abs('mit 12,3 m Übergang [m³]', A * (170 - 24.6) + B * 30 + (A + B) / 2 * 24.6, vol([part({ right: 4.5, taper: 12.3 })]).fill, 1e-6, 'm³');
  abs('andere Böschung mit Übergang [m³]', A * (170 - 20) + C * 30 + (A + C) / 2 * 20, vol([part({ slopeFill: 3, taper: 10 })]).fill, 1e-6, 'm³');
  abs('zwei Abschnitte, direkt aneinander [m³]', A * 140 + B * 30 + C * 30, vol([part({ slopeFill: 3, from: 110, to: 140 }), part({ right: 4.5 })]).fill, 1e-6, 'm³');
  abs('über das Ende hinaus [m³]', A * 180 + B * 20, vol([part({ right: 4.5, from: 180, to: 230 })]).fill, 1e-6, 'm³');
  abs('schmaler als der Rest, links 0 [m³]', A * 170 + area(2, 2) * 30, vol([part({ left: 0 })]).fill, 1e-6, 'm³');
  const code = parts => { try { vol(parts); return 'keiner'; } catch (e) { return /overlap/.test(e.message) ? 'overlap' : /end after/.test(e.message) ? 'order' : e.message; } };
  same('Übergänge überlappen', 'overlap', code([part({ taper: 6 }), part({ from: 120, to: 130, taper: 6 })]));
  same('Ende vor Anfang', 'order', code([part({ to: 70 })]));

  // uneven terrain, bend: same values as the rest change nothing, the drawn
  // section has the area of the slice, the changed terrain has the same volume
  const ax = bend(40, 1.1, 70), pr = level(ax, 300.6, 0.02), hill = (x, y) => 301 + 1.6 * Math.sin((x - X0) / 17) + 1.1 * Math.cos((y - Y0) / 23);
  const base = section({ pavement: 0.4, crossfall: 0.03, crossfallType: 'crown' }), opts = { ds: 0.5, dq: 0.25 };
  const none = run(ax, pr, base, hill, opts), copy = run(ax, pr, { ...base, parts: [part({ from: 50, to: 70, taper: 8 })] }, hill, opts);
  rel('gleiche Werte: Abtrag [m³]', none.cut, copy.cut, 0.01);
  rel('gleiche Werte: Auftrag [m³]', none.fill, copy.fill, 0.01);
  const sec = { ...base, parts: [part({ from: 50, to: 70, taper: 8, right: 4.5, slopeFill: 2.5 })] };
  const grid = E.layout(ax, sec, opts), T = Float64Array.from(grid.x, (x, i) => hill(x, grid.y[i])), r = E.compute(grid, pr, sec, T);
  let worst = 0;
  r.slices.forEach(sl => { const c = E.sectionAt(grid, r, sec, T, sl.s); worst = Math.max(worst, Math.abs(c.cutArea - sl.cutArea), Math.abs(c.fillArea - sl.fillArea)); });
  abs('gezeichnete Flächen, größte Abweichung [m²]', 0, worst, 1e-9, 'm²');
  const at = E.designAt(ax, pr, sec, r), c = 0.25, xs = r.slices.map(s => s.x), ys = r.slices.map(s => s.y);
  let cut = 0, fill = 0;
  for (let x = Math.min(...xs) - 20 + c / 2; x < Math.max(...xs) + 20; x += c) for (let y = Math.min(...ys) - 20 + c / 2; y < Math.max(...ys) + 20; y += c) {
    const t = hill(x, y), d = t - at(x, y, t);
    if (d > 0) cut += d * c * c; else fill -= d * c * c;
  }
  rel('Abtrag im Gelände gegen Achse [m³]', r.cut, cut, 0.5);
  rel('Auftrag im Gelände gegen Achse [m³]', r.fill, fill, 0.5);
}

// ---------------------------------------------------------------- 9h
title('9h Export: LandXML und CSV');
{
  const pts = [[0, 0, 0], [90, 40, 45], [170, -30, 60], [300, 10, 0]].map(p => ({ x: X0 + p[0], y: Y0 + p[1], r: p[2] }));
  const axis = G.buildAxis(pts), profile = G.buildProfile([{ s: 0, z: 301, h: 0 }, { s: 120, z: 304, h: 900 }, { s: axis.end, z: 302, h: 0 }]);
  const sec = { ...section({ pavement: 0.4, crossfall: 0.03, crossfallType: 'crown' }), parts: [{ from: 140, to: 170, taper: 8, left: 2, right: 4.5, slopeCut: 1.5, slopeFill: 2 }] };
  const hill = (x, y) => 302 + 1.6 * Math.sin((x - X0) / 17) + 1.1 * Math.cos((y - Y0) / 23), grid = E.layout(axis, sec), T = Float64Array.from(grid.x, (x, i) => hill(x, grid.y[i]));
  const route = { name: 'Weg <1> & "Süd"', crs: { epsg: 25832, name: 'ETRS89 / UTM zone 32N' }, axis, profile, section: sec, terrain: { grid, T, datum: 'NHN', source: 'Test' }, result: E.compute(grid, profile, sec, T, { bulking: 0.9 }) };

  // read the file again: elements must follow each other, arcs lie on their radius
  const xml = X.landXml(route), geom = [...xml.matchAll(/<(Line|Curve)([^>]*)>(.*?)<\/\1>/g)].map(m => {
    const p = n => { const c = m[3].match(new RegExp('<' + n + '>([^<]+)<')); return c && c[1].split(' ').map(Number); }, a = n => Number((m[2].match(new RegExp(n + '="([^"]+)"')) || [])[1]);
    return { type: m[1], start: p('Start'), end: p('End'), center: p('Center'), radius: a('radius'), length: a('length'), rot: (m[2].match(/rot="(\w+)"/) || [])[1] };
  });
  const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  same('Elemente', 'Line,Curve,Line,Curve,Line', geom.map(g => g.type).join());
  same('Drehsinn (erst rechts, dann links)', 'cw,ccw', geom.filter(g => g.rot).map(g => g.rot).join());
  abs('Lücken zwischen Elementen [m]', 0, Math.max(...geom.slice(1).map((g, i) => gap(geom[i].end, g.start))), 2e-4, 'm');
  abs('Bogenenden auf dem Radius [m]', 0, Math.max(...geom.filter(g => g.center).flatMap(g => [gap(g.start, g.center) - g.radius, gap(g.end, g.center) - g.radius].map(Math.abs))), 2e-4, 'm');
  abs('Anfang: Hochwert zuerst [m]', Y0, geom[0].start[0], 1e-4, 'm');
  abs('Ausrundung: H·|g2 − g1| [m]', 900 * Math.abs(3 / 120 + 2 / (axis.end - 120)), Number(xml.match(/ParaCurve length="([^"]+)"/)[1]), 1e-5, 'm');
  same('Name maskiert', true, xml.includes('name="Weg &lt;1&gt; &amp; &quot;Süd&quot;"'));

  // volume between the two surfaces, triangle by triangle
  const surf = [...xml.matchAll(/<Pnts>([\s\S]*?)<\/Pnts>\s*<Faces>([\s\S]*?)<\/Faces>/g)].map(m => ({ p: [...m[1].matchAll(/>([^<\n]+)<\/P>/g)].map(q => q[1].split(' ').map(Number)), f: [...m[2].matchAll(/<F>([^<]+)</g)].map(q => q[1].split(' ').map(v => v - 1)) }));
  let cut = 0, fill = 0, wrong = 0;
  surf[0].f.forEach(([a, b, c]) => {
    const [P, Q] = [surf[0].p, surf[1].p], A = ((P[b][1] - P[a][1]) * (P[c][0] - P[a][0]) - (P[b][0] - P[a][0]) * (P[c][1] - P[a][1])) / 2;
    if (!(A > 0)) wrong++;
    // cut and fill of a triangle whose corners differ in sign: split at zero
    const d = [a, b, c].map(i => Q[i][2] - P[i][2]).sort((u, v) => u - v), all = A * (d[0] + d[1] + d[2]) / 3;
    let up = d[0] >= 0 ? all : d[2] <= 0 ? 0 : d[1] <= 0 ? A * d[2] ** 3 / (3 * (d[2] - d[0]) * (d[2] - d[1])) : all + A * -(d[0] ** 3) / (3 * (d[1] - d[0]) * (d[2] - d[0]));
    cut += up; fill += up - all;
  });
  same('Dreiecke falsch herum', 0, wrong);
  rel('Abtrag zwischen den Flächen [m³]', route.result.cut, cut, 0.5);
  rel('Auftrag zwischen den Flächen [m³]', route.result.fill, fill, 0.5);

  const lines = X.csv(route, 20).replace('\ufeff', '').split('\r\n').map(l => l.split(';')), n = v => Number(v.replace(',', '.'));
  const body = lines.slice(1, lines.findIndex(l => l.length === 1)), last = body[body.length - 1];
  same('CSV: Stationen (alle 20 m, Ende, 4 Hauptpunkte)', Math.ceil(axis.length / 20) + 1 + 4, body.length);
  abs('CSV: Abtrag am Ende [m³]', route.result.cut, n(last[14]), 0.05, 'm³');
  abs('CSV: Massenlinie am Ende [m³]', route.result.cut * 0.9 - route.result.fill, n(last[16]), 0.05, 'm³');
  const at = body.find(l => n(l[0]) === 160), where = G.pointAt(axis, 160);
  abs('CSV: Gelände bei 160 m [m]', hill(where.x, where.y), n(at[4]), 0.005, 'm');
  same('CSV: Breite rechts bei 160 m', '4,50', at[9]);
  same('Stationsangaben', '0+000 0+120 1+005.50 12+000', [0, 120, 1005.5, 11999.999].map(X.stationText).join(' '));
}

// ---------------------------------------------------------------- 9i
title('9i Export: IFC 4.3 (IfcAlignment)');
{
  const axis = G.buildAxis([[0, 0, 0], [90, 40, 45], [170, -30, 60], [300, 10, 0]].map(p => ({ x: X0 + p[0], y: Y0 + p[1], r: p[2] })), 1005.5);
  const profile = G.buildProfile([{ s: axis.start, z: 301, h: 0 }, { s: axis.start + 150, z: 307, h: 900 }, { s: axis.end, z: 304, h: 0 }]);
  const ifc = I.write({ name: "Süd's \\ Weg", crs: { epsg: 25832, name: 'ETRS89 / UTM zone 32N' }, axis, profile, terrain: { datum: 'NHN', source: 'Test' }, result: { cut: 1, fill: 2 } }, { stationText: X.stationText });
  const ent = {}, all = [...ifc.matchAll(/^#(\d+)=([A-Z0-9]+)\((.*)\);$/gm)];
  all.forEach(m => { ent[m[1]] = { type: m[2], args: m[3] }; });
  const used = all.flatMap(m => [...m[3].matchAll(/#(\d+)/g)].map(r => [Number(m[1]), Number(r[1])]));
  same('Verweise ins Leere', 0, used.filter(u => !ent[u[1]] || u[1] >= u[0]).length);
  const ids = [...ifc.matchAll(/\('([0-3][0-9A-Za-z_$]{21})',/g)].map(m => m[1]);
  same('Kennungen eindeutig', ids.length, new Set(ids).size);
  same('Umlaut, Apostroph, Schrägstrich', true, ifc.includes("'S\\X2\\00FC\\X0\\d''s \\\\ Weg'"));

  // from the design parameters alone: every segment ends where the next begins
  const origin = all.find(m => m[2] === 'IFCMAPCONVERSION')[3].split(',').slice(2, 4).map(Number);
  const hor = all.filter(m => m[2] === 'IFCALIGNMENTHORIZONTALSEGMENT').map(m => { const a = m[3].split(','), p = ent[a[2].slice(1)].args.replace(/[()]/g, '').split(',').map(Number); return { x: p[0], y: p[1], a: Number(a[3]), r: Number(a[4]), L: Number(a[6]) }; });
  const end = h => h.r ? { x: h.x + h.r * (Math.sin(h.a + h.L / h.r) - Math.sin(h.a)), y: h.y - h.r * (Math.cos(h.a + h.L / h.r) - Math.cos(h.a)), a: h.a + h.L / h.r } : { x: h.x + h.L * Math.cos(h.a), y: h.y + h.L * Math.sin(h.a), a: h.a };
  same('Radien (rechts negativ)', '0,-45,0,60,0,0', hor.map(h => Math.round(h.r)).join());
  abs('Lage: Lücken zwischen Segmenten [m]', 0, Math.max(...hor.slice(1).map((h, i) => Math.hypot(end(hor[i]).x - h.x, end(hor[i]).y - h.y))), 1e-7, 'm');
  abs('Endpunkt Rechtswert [m]', X0 + 300, origin[0] + hor[5].x, 1e-6, 'm');
  abs('Endpunkt Hochwert [m]', Y0 + 10, origin[1] + hor[5].y, 1e-6, 'm');
  const ver = all.filter(m => m[2] === 'IFCALIGNMENTVERTICALSEGMENT').map(m => m[3].split(',').slice(2, 7).map(Number));
  abs('Höhe: Lücken zwischen Segmenten [m]', 0, Math.max(...ver.slice(1).map((v, i) => Math.abs(ver[i][2] + ver[i][1] * (ver[i][3] + ver[i][4]) / 2 - v[2]))), 1e-9, 'm');
  abs('Gradiente so lang wie die Achse [m]', axis.length, ver[ver.length - 1][0], 1e-9, 'm');
  abs('Station am Anfang [m]', 1005.5, Number(ifc.match(/'Station',\$,IFCLENGTHMEASURE\(([^)]+)\)/)[1]), 0, 'm');
  // parabola z = x²/200, grade from 0 to 40 %: closed formula of its length over 40 m
  abs('Länge entlang der Parabel [m]', 100 * (0.4 * Math.hypot(1, 0.4) + Math.asinh(0.4)) / 2, I.slopeLength(0, 0.4, 40), 1e-6, 'm');
}

// ---------------------------------------------------------------- 9j
title('9j Weg nachfahren: Geraden und Bögen aus Punkten auf dem Weg');
{
  // fixed sequence, so every run checks the same tracks
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const walk = (P, step, noise) => {
    const a = G.buildAxis(P.map(p => ({ x: X0 + p[0], y: Y0 + p[1], r: p[2] }))), n = a.ok && Math.ceil(a.length / step);
    return a.ok && { axis: a, pts: Array.from({ length: n + 1 }, (_, k) => { const p = G.pointAt(a, a.length * k / n, (rnd() - 0.5) * 2 * noise); return { x: p.x, y: p.y }; }) };
  };
  const far = (axis, pts) => Math.max(...pts.map(p => G.locate(axis, p.x, p.y).dist));
  const known = [[0, 0, 0], [90, 40, 45], [170, -30, 60], [300, 10, 0]];

  let w = walk(known, 8, 0), f = T.fit(w.pts, 1), a = G.buildAxis(f.points);
  same('Genaue Punkte: Tangentenpunkte', 4, f.points.length);
  same('Genaue Punkte: Radien [m]', '45,60', f.points.slice(1, -1).map(p => p.r).join());
  abs('Genaue Punkte: Lage der Tangentenpunkte [m]', 0, Math.max(...f.points.map((p, i) => Math.hypot(p.x - X0 - known[i][0], p.y - Y0 - known[i][1]))), 0.005, 'm');
  abs('Genaue Punkte: Achslänge [m]', w.axis.length, a.length, 0.005, 'm');

  w = walk(known, 10, 0.4); f = T.fit(w.pts, 1); a = G.buildAxis(f.points);
  same('Punkte ±0,4 m daneben: Tangentenpunkte', 4, f.points.length);
  abs('Punkte ±0,4 m daneben: erster Radius [m]', 45, f.points[1].r, 4, 'm');
  abs('Gemeldeter Abstand gleich nachgemessen [m]', far(a, w.pts), f.max, 1e-6, 'm');
  same('Gerade ±0,5 m daneben: Tangentenpunkte', 2, T.fit(walk([[0, 0, 0], [200, 30, 0]], 12, 0.5).pts, 1).points.length);

  // hairpin: a half circle needs two tangent points
  w = walk([[0, 0, 0], [100, 0, 12], [100, 24, 12], [0, 24, 0]], 5, 0); f = T.fit(w.pts, 0.3); a = G.buildAxis(f.points);
  same('Kehre 180°: Tangentenpunkte', 4, f.points.length);
  abs('Kehre 180°: Abstand höchstens 0,3 m', 0, far(a, w.pts), 0.3, 'm');
  let msg = '';
  try { T.fit([[0, 0], [50, 0], [0, 0.5]].map(p => ({ x: p[0], y: p[1] })), 1); } catch (e) { msg = e.message; }
  same('Hin und zurück auf demselben Weg', true, /turns back/.test(msg));

  // random tracks: within the tolerance, no detours, no needless points
  let n = 0, outside = 0, detour = 0, more = 0, slow = 0;
  while (n < 100) {
    const m = 3 + Math.floor(rnd() * 6), P = [[0, 0, 0]];
    for (let i = 1, az = rnd() * 6.28, x = 0, y = 0; i < m; i++, az += (rnd() - 0.5) * 3) {
      const L = 50 + rnd() * 120;
      x += L * Math.sin(az); y += L * Math.cos(az);
      P.push([x, y, i < m - 1 ? 15 + rnd() * 60 : 0]);
    }
    w = walk(P, 6 + rnd() * 10, rnd() * 0.4);
    if (!w) continue;
    n++;
    const t = Date.now();
    f = T.fit(w.pts, 1); a = G.buildAxis(f.points);
    slow = Math.max(slow, Date.now() - t);
    if (!a.ok || far(a, w.pts) > 1 + 1e-6) outside++;
    if (!a.ok || Math.abs(a.length / w.axis.length - 1) > 0.03) detour++;
    if (f.points.length > m) more++;
  }
  same('100 Zufallswege: außerhalb der Toleranz 1 m', 0, outside);
  same('100 Zufallswege: Länge mehr als 3 % anders', 0, detour);
  abs('100 Zufallswege: mehr Tangentenpunkte als nötig', 0, more, 5);
  abs('Längste Rechnung [ms]', 0, slow, 2000, 'ms');
}

// ---------------------------------------------------------------- 9k
if (part('9k')) {
  title('9k Optimieren: Gradiente, Radien und Punkte');
  const prices = { cut: 8, fill: 6, away: 15, bring: 20, road: 100 };
  const cost = r => O.costOf(r.cut, r.fill, r.length, 1, prices);
  // volumes on the fine grid, as the panel calculates them in the end
  const fine = (q, points, grade) => {
    const axis = G.buildAxis(points), grid = E.layout(axis, q.section), T = Float64Array.from(grid.x, (x, i) => q.terrain(x, grid.y[i])), p = G.buildProfile(grade), r = E.compute(grid, p, q.section, T);
    return { cut: r.cut, fill: r.fill, length: axis.length, steep: Math.max(...p.points.slice(0, -1).map(x => Math.abs(x.g2))), curve: Math.min(...p.points.map(x => x.type && Math.abs(x.g2 - x.g1) > 0.001 ? x.h : Infinity)) };
  };
  const run = q => { const o = O.create(q); while (o.step()); const t = O.tidy(o.best, q); return Object.assign(t, { r: fine(q, t.points, t.grade), tried: o.tried }); };
  const base = { prices, section: { ...section({ pavement: 0.4, crossfall: 0.03, crossfallType: 'crown' }), parts: [] }, maxGrade: 0.12, minCurve: 300 };

  abs('Kosten: Überschuss 100 m³, Auflockerung 1,25 [€]', 500 * 8 + 525 * 6 + 80 * 15 + 200 * 100, O.costOf(500, 525, 200, 1.25, prices), 1e-9, '€');
  abs('Kosten: es fehlen 50 m³ [€]', 100 * 8 + 150 * 6 + 50 * 20, O.costOf(100, 150, 0, 1, prices), 1e-9, '€');

  const straight = [{ x: 0, y: 0, r: 0 }, { x: 160, y: 0, r: 0 }];
  const even = { ...base, section: { ...section({}), parts: [] }, points: straight, terrain: x => 300 + 0.04 * x, grade: [{ s: 0, z: 300, h: 0 }, { s: 70, z: 306, h: 300 }, { s: 160, z: 306.4, h: 0 }] };
  let a = run(even);
  abs('Ebener Hang: kein Erdbau übrig [m³]', 0, a.r.cut + a.r.fill, 0.5, 'm³');

  // every height, station and radius of one grade point tried out
  const hill = { ...base, points: straight, terrain: x => 300 + 5 * Math.exp(-(((x - 60) / 35) ** 2)) + 0.05 * x };
  const z0 = hill.terrain(0), z1 = hill.terrain(160);
  hill.grade = [{ s: 0, z: z0, h: 0 }, { s: 80, z: (z0 + z1) / 2, h: 300 }, { s: 160, z: z1, h: 0 }];
  let best = Infinity;
  {
    const axis = G.buildAxis(straight), grid = E.layout(axis, hill.section, { ds: 4, dq: 1 }), T = Float64Array.from(grid.x, x => hill.terrain(x));
    for (let s = 20; s <= 140; s += 5) for (let z = z0 - 3; z <= z0 + 9; z += 0.2) for (const h of [300, 600]) {
      const p = G.buildProfile([hill.grade[0], { s, z, h }, hill.grade[2]]);
      if (!p.ok || p.points.slice(0, -1).some(x => Math.abs(x.g2) > 0.12)) continue;
      best = Math.min(best, cost({ ...E.compute(grid, p, hill.section, T, { overlaps: false }), length: 160 }));
    }
  }
  a = run(hill);
  same('Kuppe: nicht teurer als alles durchprobiert', true, cost(a.r) <= best * 1.002);
  same('Zweiter Lauf gibt dasselbe', JSON.stringify(a.grade), JSON.stringify(run(hill).grade));

  // a hill beside the route: positions and radii of the tangent point tried out,
  // each with the gradient optimised
  const bend = { ...base, terrain: (x, y) => 300 + 6 * Math.exp(-((x - 100) ** 2 + (y - 25) ** 2) / 900), points: [{ x: 0, y: 0, r: 0 }, { x: 100, y: 20, r: 60 }, { x: 200, y: 0, r: 0 }], minRadius: [0, 40, 0] };
  const start = G.buildAxis(bend.points);
  bend.grade = [{ s: 0, z: bend.terrain(0, 0), h: 0 }, { s: start.length / 2, z: 303, h: 300 }, { s: start.length, z: bend.terrain(200, 0), h: 0 }];
  best = Infinity;
  for (const dx of [-7, 0, 7]) for (const dy of [-9.9, -7, 0, 7]) for (const r of [40, 100, 200]) {
    if (Math.hypot(dx, dy) > 10) continue;
    const pts = [bend.points[0], { x: 100 + dx, y: 20 + dy, r }, bend.points[2]], ax = G.buildAxis(pts);
    if (!ax.ok) continue;
    const g = bend.grade.map((p, i) => ({ ...p, s: ax.length * i / 2 }));
    best = Math.min(best, cost(run({ ...bend, points: pts, grade: g, budget: 1500 }).r));
  }
  a = run({ ...bend, radii: true, shift: 10 });
  same('Hügel neben der Trasse: nicht teurer als durchprobiert', true, cost(a.r) <= best * 1.005);
  abs('Punkt höchstens 10 m verschoben [m]', 10, Math.hypot(a.points[1].x - 100, a.points[1].y - 20), 0.02, 'm');

  // random terrain
  let seed = 3, worse = 0, dearer = 0, broken = 0;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = 0; i < 5; i++) {
    const c = Array.from({ length: 6 }, () => [rnd() * 300, rnd() * 160 - 80, 25 + rnd() * 50, (rnd() - 0.5) * 10]), slope = (rnd() - 0.5) * 0.1;
    const q = { ...base, maxGrade: 0.1, minCurve: 500, minRadius: [0, 35, 35, 0], terrain: (x, y) => 300 + slope * x + c.reduce((s, k) => s + k[3] * Math.exp(-((x - k[0]) ** 2 + (y - k[1]) ** 2) / k[2] ** 2), 0),
      points: [[0, 0, 0], [100, (rnd() - 0.5) * 80, 40], [200, (rnd() - 0.5) * 80, 40], [300, 0, 0]].map(p => ({ x: p[0], y: p[1], r: p[2] })) };
    const axis = G.buildAxis(q.points), grid = E.layout(axis, q.section), T = Float64Array.from(grid.x, (x, k) => q.terrain(x, grid.y[k]));
    q.grade = G.fitProfile(E.axisTerrain(grid, T), axis.start, axis.end, { maxGrade: 0.1 });
    const before = cost(fine(q, q.points, q.grade)), one = run(q), all = run({ ...q, radii: true, shift: 15 });
    if (cost(one.r) > before * 1.001 || cost(all.r) > before * 1.001) worse++;
    if (cost(all.r) > cost(one.r) * 1.005) dearer++;
    [one, all].forEach(x => {
      const ends = x.grade[0].z === q.grade[0].z && x.grade[x.grade.length - 1].z === q.grade[q.grade.length - 1].z;
      if (!ends || x.r.steep > 0.1005 || x.r.curve < 490 || x.points.some((p, k) => Math.hypot(p.x - q.points[k].x, p.y - q.points[k].y) > 15.02 || p.r < q.minRadius[k])) broken++;
    });
  }
  same('5 Zufallsgelände: teurer als vorher', 0, worse);
  same('5 Zufallsgelände: mehr Freiheit, aber teurer', 0, dearer);
  same('5 Zufallsgelände: Regel oder Ende verletzt', 0, broken);

  // strip of terrain heights around the axis
  const axis = G.buildAxis([[0, 0, 0], [90, 40, 45], [170, -30, 60], [300, 10, 0]].map(p => ({ x: X0 + p[0], y: Y0 + p[1], r: p[2] }))), strip = O.corridor(axis, 22, 2, 250000), plane = (x, y) => 300 + 0.05 * (x - X0) - 0.03 * (y - Y0);
  strip.h = new Float64Array(strip.nx * strip.ny).fill(NaN);
  strip.index.forEach(k => { strip.h[k] = plane(strip.x0 + (k % strip.nx) * strip.cell, strip.y0 + Math.floor(k / strip.nx) * strip.cell); });
  const pts = E.layout(axis, base.section, { band: 20 });
  abs('Geländestreifen: größter Fehler auf einer Ebene [m]', 0, Math.max(...Array.from(pts.x, (x, i) => Math.abs(O.rasterAt(strip, x, pts.y[i]) - plane(x, pts.y[i])))), 1e-6, 'm');
}

// ---------------------------------------------------------------- 10
title('10 Gegenprobe: ebenes Planum gegen das Grading der Site Analysis');
{
  // The grading also has slopes at both ends, a route does not. Terrain that
  // only varies across the axis has the same ends for any length, so the
  // difference between a 200 m and a 100 m planum is the route of 100 m.
  // Site analysis without a page: it only waits for one, its grid functions work
  const page = { readyState: 'loading', addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] };
  const ctx = { BimViewer: {}, document: page, window: { addEventListener() {} }, console, setTimeout() {}, setInterval() {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'site-analysis.js'), 'utf8'), ctx, { filename: 'site-analysis.js' });
  const SA = ctx.BimViewer.siteAnalysis._internals;

  const across = q => 300 + 0.12 * q + 0.9 * Math.sin(q / 4), z = 300.4, W = 20, cell = 0.25;
  const grading = L => {
    const ring = [[-3, 0], [3, 0], [3, L], [-3, L]], nx = (6 + 2 * W) / cell, ny = (L + 2 * W) / cell;
    const T = new Float64Array(nx * ny), D = new Float64Array(nx * ny);
    for (let j = 0, k = 0; j < ny; j++) for (let i = 0; i < nx; i++, k++) {
      const x = -3 - W + (i + 0.5) * cell, y = -W + (j + 0.5) * cell;
      T[k] = across(x); D[k] = SA.polyDist(x, y, ring);
    }
    return SA.gradingVolumes({ T, D, cell, W }, z, 1.5, 2);
  };
  const g1 = grading(100), g2 = grading(200), axis = straight(100);
  const r = run(axis, level(axis, z), section({ left: 3, right: 3 }), (x, y) => across((x - X0) * Math.cos(AZ) - (y - Y0) * Math.sin(AZ)));
  rel('Abtrag je 100 m [m³]', g2.cut - g1.cut, r.cut, 0.5);
  rel('Auftrag je 100 m [m³]', g2.fill - g1.fill, r.fill, 0.5);
}

// ---------------------------------------------------------------- 11
title('11 Oberbodenabtrag und Mulde: Handrechnung, Bogen nach Guldin, gezeichnete Flächen');
{
  const L = 100, l = 2.5, r0 = 2, B = l + r0, t = 0.2, axis = straight(L), at = z => level(axis, z);
  const sec = o => section({ left: l, right: r0, ...o });
  // topsoil only
  let h = 1.4, H = h + t, r = run(axis, at(300 + h), sec({ topsoil: t }), () => 300);
  rel('Oberboden 20 cm: Auftrag ab abgezogenem Gelände [m³]', (B * H + 2 * H * H) * L, r.fill, 1e-6);
  rel('Oberbodenmenge unter dem Damm [m³]', t * (B + 4 * H) * L, r.topsoil, 1e-6);
  abs('Massenbilanz ohne Oberboden [m³]', -r.fill, r.slices[r.slices.length - 1].mass, 1e-6, 'm³');
  abs('Summe der Tabelle je 30 m [m³]', r.topsoil, E.byStation(r, 30).reduce((s, x) => s + x.topsoil, 0), 1e-6, 'm³');
  H = h - t;
  r = run(axis, at(300 - h), sec({ topsoil: t }), () => 300);
  rel('Abtrag ab abgezogenem Gelände [m³]', (B * H + 1.5 * H * H) * L, r.cut, 1e-6);
  rel('Oberbodenmenge über dem Einschnitt [m³]', t * (B + 3 * H) * L, r.topsoil, 1e-6);
  // ditch: triangle below the edge, slopes start behind it
  const w = 1.5, d = 0.4, ditch = { ditch: 'both', ditchWidth: w, ditchDepth: d };
  r = run(axis, at(300 - h), sec(ditch), () => 300);
  rel('Mulde beidseitig: Abtrag [m³]', ((B + 2 * w) * h + 1.5 * h * h + 2 * w * d / 2) * L, r.cut, 1e-6);
  abs('Böschungsoberkante rechts [m]', r0 + w + 1.5 * h, r.slices[50].qRight, 1e-6, 'm');
  r = run(axis, at(300 - h), sec({ ...ditch, ditch: 'left' }), () => 300);
  rel('Mulde nur links: Abtrag [m³]', ((B + w) * h + 1.5 * h * h + w * d / 2) * L, r.cut, 1e-6);
  abs('Böschungsoberkante rechts, ohne Mulde [m]', r0 + 1.5 * h, r.slices[50].qRight, 1e-6, 'm');
  r = run(axis, at(300 + h), sec(ditch), () => 300);
  rel('keine Mulde im Damm: Auftrag [m³]', (B * h + 2 * h * h) * L, r.fill, 1e-6);
  H = h - t;
  r = run(axis, at(300 - h), sec({ ...ditch, topsoil: t }), () => 300);
  rel('beides: Abtrag [m³]', ((B + 2 * w) * H + 1.5 * H * H + w * d) * L, r.cut, 1e-6);
  rel('beides: Oberboden [m³]', t * (B + 2 * w + 3 * H) * L, r.topsoil, 1e-6);
  // side slope: right in cut, left in fill
  const across = (x, y) => 300 + 0.3 * ((x - X0) * Math.cos(AZ) - (y - Y0) * Math.sin(AZ));
  r = run(axis, at(300), sec(ditch), across);
  same('Hang: Mulde links / rechts', 'false/true', r.slices[50].ditch.left + '/' + r.slices[50].ditch.right);
  // bend, one-sided: topsoil = area of the strip
  const R = 30, D = 1.7, ax = bend(R, D, 60);
  H = h + t;
  r = run(ax, level(ax, 300 + h), sec({ topsoil: t }), () => 300);
  const a = l + 2 * H, b = r0 + 2 * H;
  rel('Rechtsbogen R = 30 m: Oberboden [m³]', t * D * ((R + a) ** 2 - (R - b) ** 2) / 2, r.slices.filter(s => s.k).reduce((s, x) => s + x.topsoil, 0), 1e-6);
  // uneven terrain with everything: section drawn, levels
  const ax2 = bend(40, 1.1, 70), pr = level(ax2, 300.6, 0.02), hill = (x, y) => 301 + 1.6 * Math.sin((x - X0) / 17) + 1.1 * Math.cos((y - Y0) / 23);
  const all = section({ pavement: 0.4, crossfall: 0.03, crossfallType: 'crown', topsoil: t, ...ditch }), grid = E.layout(ax2, all), T = Float64Array.from(grid.x, (x, i) => hill(x, grid.y[i]));
  r = E.compute(grid, pr, all, T);
  let worst = 0, low = 0;
  const design = E.designAt(ax2, pr, all, r);
  r.slices.forEach((sl, i) => {
    const c = E.sectionAt(grid, r, all, T, sl.s);
    worst = Math.max(worst, Math.abs(c.cutArea - sl.cutArea), Math.abs(c.fillArea - sl.fillArea));
    if (!sl.ditch.right) return;
    const q = all.right + w / 2, x = sl.x + q * Math.cos(sl.az), y = sl.y - q * Math.sin(sl.az);
    low = Math.max(low, Math.abs(design(x, y, hill(x, y)) - (sl.z - 0.4 - 0.03 * all.right - d)));
  });
  same('Hügel: Stationen mit und ohne Mulde rechts', true, r.slices.some(s => s.ditch.right) && r.slices.some(s => !s.ditch.right));
  abs('gezeichnete Flächen, größte Abweichung [m²]', 0, worst, 1e-9, 'm²');
  abs('Muldensohle im 3D-Gelände, größte Abweichung [m]', 0, low, 1e-6, 'm');
  // exported surfaces: existing terrain minus design = cut − fill + topsoil. The
  // slopes of the surface end on the existing terrain, those of the volumes on
  // the stripped one: a triangle of n·t²/2 per side
  const gs = E.layout(axis, sec({ topsoil: t }), { dq: 0.05 }), Ts = new Float64Array(gs.x.length).fill(300), ps = at(300 + h);
  r = E.compute(gs, ps, sec({ topsoil: t }), Ts);
  const f = X.surfaces({ axis, profile: ps, section: sec({ topsoil: t }), terrain: { grid: gs, T: Ts }, result: r });
  let net = 0;
  for (let i = 0; i < f.faces.length; i += 3) {
    const [p, q, s] = [0, 1, 2].map(k => f.points[f.faces[i + k]]);
    net += ((q.x - p.x) * (s.y - p.y) - (q.y - p.y) * (s.x - p.x)) / 2 * (p.t - p.r + q.t - q.r + s.t - s.r) / 3;
  }
  rel('Export: Volumen zwischen den Flächen, Damm [m³]', r.cut - r.fill + r.topsoil - 2 * 2 * t * t / 2 * L, net, 0.01);
}

// ---------------------------------------------------------------- 12
if (part('12')) {
  title('12 Trassen zwischen Punkten suchen');
  const prices = { cut: 8, fill: 6, away: 15, bring: 20, road: 100 }, sec = { ...section({ pavement: 0.4, crossfall: 0.03, crossfallType: 'crown' }), parts: [] };
  const find = (points, terrain, o) => {
    const aside = o && o.aside || 150, raster = O.corridor(G.buildAxis(points.map(p => ({ ...p, r: 0 }))), aside + 40, 2, 200000);
    raster.h = new Float64Array(raster.nx * raster.ny).fill(NaN);
    raster.index.forEach(k => { raster.h[k] = terrain(raster.x0 + k % raster.nx * raster.cell, raster.y0 + Math.floor(k / raster.nx) * raster.cell); });
    const list = [];
    for (const v of S.search({ points, raster, aside, section: sec, maxGrade: 0.1, minRadius: 20, prices, count: 2, ...o })) if (v && v.route) list.push(v.route);
    return list;
  };
  const at = (x, y) => ({ x: X0 + x, y: Y0 + y }), line = [at(0, 0), at(400, 0)], fault = f => { try { f(); return 'nichts'; } catch (e) { return e.message; } };
  // everything a route has to keep, worked out from its points alone
  const broken = (r, points, terrain, o) => {
    const axis = G.buildAxis(r.points), n = r.points.length - 1, p = G.buildProfile(r.grade), out = [], ends = [points[0], points[points.length - 1]];
    if (!axis.ok || !p.ok) return ['ungültig'];
    ends.forEach((q, i) => { const e = r.points[i ? n : 0]; if (Math.hypot(q.x - e.x, q.y - e.y) > 1e-6) out.push('Ende'); if (Math.abs(r.grade[i ? r.grade.length - 1 : 0].z - terrain(q.x, q.y)) > 0.1) out.push('Endhöhe'); });
    if (r.points.some((q, i) => i && i < n && q.r < 19.99)) out.push('Radius');
    if (p.points.some((q, i) => i + 1 < p.points.length && Math.abs(q.g2) > 0.1005)) out.push('Neigung');
    points.slice(1, -1).forEach(q => { let d = Infinity; for (let s = 0; s <= axis.length; s += 0.5) { const a = G.pointAt(axis, axis.start + s); d = Math.min(d, Math.hypot(a.x - q.x, a.y - q.y)); } if (d > 10.3) out.push('Punkt ' + d.toFixed(1)); });
    if (o && o.box) {
      const c = run(axis, p, sec, terrain, { ds: 1, dq: 0.5, band: 40 });
      if (c.slices.some(s => { for (let q = s.qLeft; q <= s.qRight; q += 0.5) { const x = s.x + q * Math.cos(s.az) - X0, y = s.y - q * Math.sin(s.az) - Y0; if (x > o.box[0] && x < o.box[2] && y > o.box[1] && y < o.box[3]) return true; } return false; })) out.push('Sperrfläche');
    }
    return out;
  };

  let list = find(line, () => 300);
  abs('Ebene: kürzeste Trasse [m]', 400, list[0].length, 0.5, 'm');
  same('Ebene: zweite Trasse gefunden, länger', true, list.length === 2 && list[1].length > 400);

  // 80 m of rise at 10 % need 800 m, more than the 400 m in between
  const slope = x => 300 + 0.2 * (x - X0);
  list = find(line, slope, { aside: 200 });
  same('Hang 20 %, höchstens 10 %: Länge 800 bis 900 m', true, Math.min(...list.map(r => r.length)) > 795 && Math.min(...list.map(r => r.length)) < 900);
  same('Hang 20 %: Regeln verletzt', '', list.flatMap(r => broken(r, line, slope)).join());
  same('Schmaler Streifen: Meldung statt Trasse', true, /No way found/.test(fault(() => find(line, slope, { aside: 20 }))));

  // hill in the way: not dearer than every route with one bend, gradient optimised
  const hill = (x, y) => 300 + 25 * Math.exp(-((x - X0 - 200) ** 2 + (y - Y0 - 15) ** 2) / 5000);
  list = find(line, hill, { count: 3 });
  let best = Infinity;
  for (const dy of [-140, -110, -80, -50, -25, 0, 40, 70, 100, 130]) for (const r of [30, 100]) {
    const pts = [{ ...line[0], r: 0 }, { ...at(200, dy), r }, { ...line[1], r: 0 }], ax = G.buildAxis(pts);
    if (!ax.ok) continue;
    const g = G.fitProfile(E.axisTerrain(...(q => [q, Float64Array.from(q.x, (x, i) => hill(x, q.y[i]))])(E.layout(ax, sec))), ax.start, ax.end, { maxGrade: 0.1 });
    const q = O.create({ points: pts, grade: g, section: sec, prices, terrain: hill, maxGrade: 0.1, budget: 1200 });
    while (q.step());
    if (q.best.fine) best = Math.min(best, q.best.cost);
  }
  same('Hügel: nicht teurer als 20 Trassen mit einem Knick', true, Math.min(...list.map(r => r.cost)) <= best * 1.005);
  same('Hügel: Regeln verletzt', '', list.flatMap(r => broken(r, line, hill)).join());
  same('Zweiter Lauf gibt dasselbe', true, JSON.stringify(list) === JSON.stringify(find(line, hill, { count: 3 })));

  // no-go area across the straight line and a point to pass
  const box = [120, -200, 170, 60], ring = [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]].map(p => [p[0] + X0, p[1] + Y0]);
  const wavy = (x, y) => 300 + 3 * Math.sin((x - X0) / 50) + 3 * Math.cos((y - Y0) / 40), three = [at(0, 0), at(260, 70), at(400, 0)];
  list = find(three, wavy, { areas: [[ring]], count: 3 });
  same('Sperrfläche und Zwischenpunkt: Regeln verletzt', '0/', list.filter(r => !r).length + '/' + list.flatMap(r => broken(r, three, wavy, { box })).join());
  same('Sperrfläche: mehrere Trassen', true, list.length > 1);
  same('Start in der Sperrfläche: Meldung', true, /start lies in a no-go/.test(fault(() => find([at(140, 0), at(400, 0)], wavy, { areas: [[ring]] }))));

  // mask: everything inside is marked, nothing farther than one cell outside, hole stays free
  const r = { x0: X0, y0: Y0, cell: 2, nx: 100, ny: 100 }, sq = (a, b) => [[a, a], [b, a], [b, b], [a, b]].map(p => [X0 + p[0], Y0 + p[1]]);
  const on = S.mask(r, [[sq(31, 149), sq(71, 109)]]);
  let wrong = 0;
  for (let x = 1; x < 197; x++) for (let y = 1; y < 197; y++) {
    const d = Math.max(Math.abs(x - 90), Math.abs(y - 90));              // from the common centre
    const inside = d < 59 && d > 19, clear = d > 59 + 3 || d < 19 - 3;
    if (inside && !on(X0 + x, Y0 + y) && d < 57 && d > 21) wrong++;
    if (clear && on(X0 + x, Y0 + y)) wrong++;
  }
  same('Fläche mit Loch: falsch markierte Stellen', 0, wrong);
}

// ---------------------------------------------------------------- 13
title('13 Brücken und Tunnel: Massen, Wahl der Bauwerke, Suche');
{
  const L = 100, B = 4, axis = straight(L), flat = () => 300, t = 0.2;
  const sec = structures => ({ ...section({ left: 2, right: 2, topsoil: t }), parts: [], structures });
  const br = [{ type: 'bridge', from: 30.3, to: 71.7 }], H = 3 + t, prof = level(axis, 303);
  const full = run(axis, prof, sec([]), flat), r = run(axis, prof, sec(br), flat);
  rel('Brücke 41,4 m im 3-m-Damm: Auftrag [m³]', (B * H + 2 * H * H) * (L - 41.4), r.fill, 1e-6);
  rel('Oberboden nur unter dem Damm [m³]', full.topsoil * (L - 41.4) / L, r.topsoil, 1e-6);
  abs('Länge der Brücke im Ergebnis [m]', 41.4, r.structures[0].s1 - r.structures[0].s0, 1e-6, 'm');
  same('Bauwerke, Warnungen', '1/keine', r.structures.length + '/' + codes(r.warnings));
  const design = E.designAt(axis, prof, sec(br), r), pt = s => G.pointAt(axis, s);
  abs('Gelände unter der Brücke bleibt [m]', 300, design(pt(50).x, pt(50).y, 300), 1e-9, 'm');
  abs('daneben liegt das Planum [m]', 303, design(pt(20).x, pt(20).y, 300), 1e-9, 'm');
  same('Tunnel über dem Gelände: Warnung', 'structure-height', codes(run(axis, prof, sec([{ ...br[0], type: 'tunnel' }]), flat).warnings));
  const cutting = run(axis, level(axis, 288), { ...sec([{ type: 'tunnel', from: 0, to: 100 }]) }, flat);
  same('Ganze Trasse im Tunnel: Abtrag, Auftrag, Oberboden', '0/0/0', [cutting.cut, cutting.fill, cutting.topsoil].join('/'));
  const fault = list => { try { run(axis, prof, sec(list), flat); return 'nichts'; } catch (e) { return e.message; } };
  same('Überlappende Bauwerke: Meldung', true, /overlaps/.test(fault([br[0], { type: 'tunnel', from: 60, to: 80 }])));
  same('Ende vor Anfang: Meldung', true, /end after/.test(fault([{ type: 'bridge', from: 60, to: 50 }])));

  // choice of the structures against all 3^9 possibilities
  let seed = 11, dearer = 0, worst = 0, chosen = 0;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let k = 0; k < 40; k++) {
    const balance = k >= 20, prices = { cut: 8, fill: 6, away: balance ? 15 : 0, bring: balance ? 20 : 0, road: 0, bridge: 3000, tunnel: 5000, each: 20000 };
    const o = { prices, bulking: 1, structures: { bridgeFrom: 5, tunnelFrom: 8 } }, phase = rnd() * 6, up = 10 + rnd() * 14;
    const slices = Array.from({ length: 9 }, (x, i) => { const d = up * Math.sin(phase + i * 0.7) + rnd() * 3, a = Math.abs(d) * 4 + 2 * d * d; return { s0: i * 10, s1: i * 10 + 10, depth: d, cut: d > 0 ? a * 10 : 0, fill: d < 0 ? a * 10 : 0 }; });
    let best = Infinity;
    for (let c = 0; c < 3 ** 9; c++) {
      let cut = 0, fill = 0, cost = 0, before = 0, ok = true;
      for (let i = 0, m = c; i < 9; i++, m = Math.floor(m / 3)) {
        const type = m % 3, s = slices[i];
        if (type === 1 && -s.depth < 5 || type === 2 && s.depth < 8) { ok = false; break; }
        if (!type) { cut += s.cut; fill += s.fill; } else cost += (type === 1 ? 30000 : 50000) + (type !== before ? 20000 : 0);
        before = type;
      }
      if (!ok) continue;
      const net = cut - fill;
      best = Math.min(best, cost + cut * 8 + fill * 6 + (net > 0 ? net * prices.away : -net * prices.bring));
    }
    const got = O.place(slices, o, 1000);
    if (got.structures.length) chosen++;
    if (balance) worst = Math.max(worst, got.total / best - 1); else if (Math.abs(got.total / best - 1) > 1e-9) dearer++;
  }
  same('20 Zufallstrassen ohne Bilanzpreis: nicht die günstigste Wahl', 0, dearer);
  row('20 mit Bilanzpreis: größter Mehrpreis zur besten Wahl', 0, worst * 100, worst * 100, 3, '%');
  same('dabei Bauwerke gewählt', true, chosen > 10);
}
if (part('13')) {
  const prices = { cut: 8, fill: 6, away: 15, bring: 20, road: 100, bridge: 300, tunnel: 900, each: 20000 }, structures = { bridgeFrom: 5, tunnelFrom: 10 };
  const sec = { ...section({ pavement: 0.4, crossfall: 0.03, crossfallType: 'crown' }), parts: [], structures: [] }, at = (x, y) => ({ x: X0 + x, y: Y0 + y });
  const find = (points, terrain, o) => {
    const aside = 120, raster = O.corridor(G.buildAxis(points.map(p => ({ ...p, r: 0 }))), aside + 90, 2, 200000);
    raster.h = new Float64Array(raster.nx * raster.ny).fill(NaN);
    raster.index.forEach(k => { raster.h[k] = terrain(raster.x0 + k % raster.nx * raster.cell, raster.y0 + Math.floor(k / raster.nx) * raster.cell); });
    const list = [];
    for (const v of S.search({ points, raster, aside, section: sec, maxGrade: 0.08, minRadius: 20, prices, count: 2, structures, ...o })) if (v && v.route) list.push(v.route);
    return list;
  };
  // own calculation of cost and rules from points, gradient and stations
  const again = (r, terrain, p) => {
    const axis = G.buildAxis(r.points), prof = G.buildProfile(r.grade), c = run(axis, prof, { ...sec, structures: r.structures }, terrain, { ds: 1, dq: 0.5, band: 60 });
    const net = c.cut - c.fill, len = type => r.structures.filter(b => b.type === type).reduce((s, b) => s + b.to - b.from, 0);
    const cost = c.cut * p.cut + c.fill * p.fill + (net > 0 ? net * p.away : -net * p.bring) + axis.length * p.road + len('bridge') * p.bridge + len('tunnel') * p.tunnel + r.structures.length * p.each;
    const low = c.slices.filter(s => s.structure === 'bridge' && -s.depth < 4.4 || s.structure === 'tunnel' && s.depth < 9.4).length;
    return { c, cost, broken: [codes(c.warnings) === 'keine' ? '' : codes(c.warnings), low ? 'zu niedrig' : '', prof.points.slice(0, -1).some(q => Math.abs(q.g2) > 0.0805) ? 'Neigung' : ''].join('') };
  };
  const line = [at(0, 0), at(600, 0)];

  const valley = x => 300 - 35 * Math.exp(-((x - X0 - 300) ** 2) / 6000);
  let list = find(line, valley), r = list.find(x => x.bridges);
  same('Tal, Brücke billig: eine Brücke', 1, r ? r.structures.length : 0);
  let a = again(r, valley, prices);
  rel('Tal: Kosten nachgerechnet [€]', a.cost, r.cost, 0.5);
  same('Tal: Regeln verletzt', '', a.broken);
  // straight across at one level: every length of the bridge
  let best = Infinity;
  const ax = G.buildAxis(line.map(p => ({ ...p, r: 0 })));
  for (const z of [296, 297, 298, 299, 300]) for (let half = 60; half <= 140; half += 5) {
    const g = [{ s: 0, z: valley(X0), h: 0 }, { s: 150, z, h: 500 }, { s: 450, z, h: 500 }, { s: 600, z: valley(X0 + 600), h: 0 }], q = { points: line.map(p => ({ ...p, r: 0 })), grade: g, structures: [{ type: 'bridge', from: 300 - half, to: 300 + half }] };
    const v = again(q, valley, prices);
    if (!v.broken) best = Math.min(best, v.cost);
  }
  same('Tal: nicht teurer als 85 gerade Trassen mit Brücke', true, r.cost <= best * 1.005);
  same('Tal: auch ein Umweg ohne Bauwerk dabei', true, list.some(x => !x.structures.length));
  const dear = { ...prices, bridge: 12000, each: 50000 };
  same('Tal, Brücke teuer: kein Bauwerk', 0, find(line, valley, { prices: dear }).reduce((s, x) => s + x.structures.length, 0));

  const ridge = x => 300 + 70 * Math.exp(-((x - X0 - 300) ** 2) / 8000);
  r = find(line, ridge).find(x => x.tunnels);
  same('Rücken 70 m: Tunnel', 'tunnel', r ? r.structures.map(b => b.type).join() : 'keiner');
  a = again(r, ridge, prices);
  same('Rücken: Regeln verletzt', '', a.broken);

  // river 30 m wide and 7 m below its banks, as a no-go area across everything
  const river = x => { const d = Math.abs(x - X0 - 250); return 300 - (d < 15 ? 7 : d < 60 ? 7 * (60 - d) / 45 : 0); }, over = [at(0, 0), at(500, 0)];
  const water = [[[[235, -900], [265, -900], [265, 900], [235, 900]].map(p => [X0 + p[0], Y0 + p[1]])]];
  list = find(over, river, { areas: water, cross: true, prices: dear });
  same('Fluss als Sperrfläche: Trassen mit Brücke', true, list.length > 0 && list.every(x => x.structures.length === 1));
  const wet = Math.max(...list.map(x => again(x, river, dear).c.slices.filter(s => !s.structure && [s.qLeft, 0, s.qRight].some(q => { const e = s.x + q * Math.cos(s.az) - X0; return e > 235 && e < 265; })).length));
  abs('Fluss: Meter Erdbau im Wasser', 0, wet, 1, 'm');
  let text = '';
  try { find(over, river, { areas: water, cross: false, prices: dear }); } catch (e) { text = e.message; }
  same('Queren nicht erlaubt: Meldung', true, /^No /.test(text));

  // optimiser: structures of the section stay where they are, their price counts
  const fixed = { ...sec, structures: [{ type: 'bridge', from: 200, to: 400 }] }, q = O.create({ points: line.map(p => ({ ...p, r: 0 })), grade: [{ s: 0, z: valley(X0), h: 0 }, { s: 600, z: valley(X0 + 600), h: 0 }], section: fixed, prices, terrain: valley, maxGrade: 0.08, budget: 1500, band: 60 });
  while (q.step());
  a = again({ points: q.best.points, grade: q.best.grade, structures: fixed.structures }, valley, prices);
  rel('Feste Brücke beim Optimieren: Kosten [€]', a.cost, q.best.cost, 1);
  same('Feste Brücke: nicht teurer als vorher', true, q.best.cost <= q.first.cost);
}

console.log(`\n${count - failed} von ${count} Werten innerhalb der Grenze` + (failed ? `, ${failed} FEHLER` : ''));
process.exit(failed ? 1 : 0);
