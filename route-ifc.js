/**
 * geoBIM.app
 * © 2026 Christof Lorenz
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */


// ===============================
// ROUTE AS IFC 4.3
// IfcAlignment with horizontal and vertical layout, once as design parameters
// (segments) and once as geometry (IfcCompositeCurve, IfcGradientCurve), a
// referent with the start station, and IfcProjectedCRS / IfcMapConversion.
// No page and no Cesium needed, also runs in Node (tools/route-check.js); the
// button is in route-export.js.
//
// Local coordinates start at a whole metre near the start of the axis, so they
// stay small; heights are not shifted. Radii are positive to the left, distances
// count from the start of the axis, not from station 0. Each layout ends with a
// segment of length zero, as IFC 4.3 asks for.
// ===============================
'use strict';

var ROUTE_IFC = (function(GEO) {

  var CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';

  // 128 random bits as 22 characters; the first one carries two bits only
  function guid() {
    var b = crypto.getRandomValues(new Uint8Array(22)), s = CHARS[b[0] & 3];
    for (var i = 1; i < 22; i++) s += CHARS[b[i] & 63];
    return s;
  }

  // STEP real: always with a point, exponent as E
  function real(n) {
    if (!isFinite(n)) throw new Error('IFC export: value missing');
    var p = String(n).split('e');
    return (p[0].indexOf('.') < 0 ? p[0] + '.' : p[0]) + (p[1] ? 'E' + p[1].replace('+', '') : '');
  }

  // STEP string: quotes doubled, everything outside ASCII as \X2\ or \X4\
  function text(s) {
    return "'" + Array.from(String(s).replace(/[\r\n\t]+/g, ' ')).map(function(c) {
      var n = c.codePointAt(0);
      if (c === "'") return "''";
      if (c === '\\') return '\\\\';
      if (n >= 32 && n < 127) return c;
      return n > 0xffff ? '\\X4\\' + ('0000000' + n.toString(16).toUpperCase()).slice(-8) + '\\X0\\'
                        : '\\X2\\' + ('000' + n.toString(16).toUpperCase()).slice(-4) + '\\X0\\';
    }).join('') + "'";
  }

  // Length of a gradient whose grade runs evenly from g1 to g2 over the plan
  // length L (Simpson)
  function slopeLength(g1, g2, L) {
    var n = 32, sum = 0;
    for (var i = 0; i <= n; i++) sum += (i === 0 || i === n ? 1 : i % 2 ? 4 : 2) * Math.hypot(1, g1 + (g2 - g1) * i / n);
    return L * sum / (3 * n);
  }

  // Straight grades and parabolas between the points of the gradient
  function gradeSegments(profile) {
    var ps = profile.points, out = [];
    ps.forEach(function(p, i) {
      if (p.t > 0) out.push({ s: p.s1, length: 2 * p.t, z: p.z - p.g1 * p.t, g1: p.g1, g2: p.g2 });
      var next = ps[i + 1];
      if (next && next.s1 - p.s2 > 1e-6) out.push({ s: p.s2, length: next.s1 - p.s2, z: p.z + p.g2 * p.t, g1: p.g2, g2: p.g2 });
    });
    return out;
  }

  // How a segment meets the next one
  function transition(turn, sameCurvature) {
    return Math.abs(turn) > 1e-6 ? '.CONTINUOUS.' : sameCurvature ? '.CONTSAMEGRADIENTSAMECURVATURE.' : '.CONTSAMEGRADIENT.';
  }

  function write(route, opts) {
    var o = opts || {}, axis = route.axis, now = o.now || new Date(), lines = [], shared = {};
    function add(s) { lines.push('#' + (lines.length + 1) + '=' + s + ';'); return '#' + lines.length; }
    function once(s) { return shared[s] || (shared[s] = add(s)); }
    function refs(list) { return '(' + list.join(',') + ')'; }
    function reals(list) { return '(' + list.map(real).join(',') + ')'; }
    function point(list) { return add('IFCCARTESIANPOINT(' + reals(list) + ')'); }
    function direction(list) { return once('IFCDIRECTION(' + reals(list) + ')'); }
    function place2(x, y, angle) { return add('IFCAXIS2PLACEMENT2D(' + point([x, y]) + ',' + direction([Math.cos(angle), Math.sin(angle)]) + ')'); }
    function nest(parent, children) { add("IFCRELNESTS('" + guid() + "',$,$,$," + parent + ',' + refs(children) + ')'); }

    var from = GEO.elementAt(axis.elements[0], 0), E0 = Math.floor(from.x), N0 = Math.floor(from.y);
    // direction from east, counter-clockwise, within ±180°
    function angleOf(az) { var a = Math.PI / 2 - az; return a - 2 * Math.PI * Math.round(a / (2 * Math.PI)); }

    // ---- project, units, coordinate system ----
    var metre = add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)');
    var units = add('IFCUNITASSIGNMENT(' + refs([metre, add('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)'), add('IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)'), add('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)')]) + ')');
    var up = direction([0, 0, 1]), east = direction([1, 0, 0]);
    var world = add('IFCAXIS2PLACEMENT3D(' + point([0, 0, 0]) + ',' + up + ',' + east + ')');
    var context = add("IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5," + world + ',$)');
    function sub(name) { return add("IFCGEOMETRICREPRESENTATIONSUBCONTEXT('" + name + "','Model',*,*,*,*," + context + ',$,.MODEL_VIEW.,$)'); }
    var foot = sub('FootPrint'), axisContext = sub('Axis');
    var crs = add('IFCPROJECTEDCRS(' + text('EPSG:' + route.crs.epsg) + ',' + text(route.crs.name + '; heights: ' + route.terrain.datum) + ',$,$,$,$,' + metre + ')');
    add('IFCMAPCONVERSION(' + context + ',' + crs + ',' + real(E0) + ',' + real(N0) + ',0.,1.,0.,1.)');
    var project = add("IFCPROJECT('" + guid() + "',$," + text(route.name) + ',' + text('Route design, concept study, not for construction') + ',$,$,$,' + refs([context]) + ',' + units + ')');
    var origin = add('IFCLOCALPLACEMENT($,' + world + ')');
    var site = add("IFCSITE('" + guid() + "',$,'Site',$,$," + origin + ',$,$,.ELEMENT.,$,$,$,$,$)');

    // ---- horizontal ----
    var line2 = add('IFCLINE(' + point([0, 0]) + ',' + add('IFCVECTOR(' + direction([1, 0]) + ',1.)') + ')');
    var circleAt = place2(0, 0, 0), els = axis.elements, horizontal = [], plan = [];
    function segment(list, type) { list.push(add("IFCALIGNMENTSEGMENT('" + guid() + "',$,$,$,$,$,$," + type + ')')); }
    function curve(list, code, place, length, parent) {
      list.push(add('IFCCURVESEGMENT(' + code + ',' + place + ',IFCLENGTHMEASURE(0.),IFCLENGTHMEASURE(' + real(length) + '),' + parent + ')'));
    }
    els.forEach(function(el, i) {
      if (el.k0 !== el.k1) throw new Error('Route element "' + el.type + '" is not supported yet');
      var p = GEO.elementAt(el, 0), q = GEO.elementAt(el, el.length), next = els[i + 1], a = angleOf(p.az), x = p.x - E0, y = p.y - N0;
      var r = el.k0 ? -1 / el.k0 : 0;
      segment(horizontal, add('IFCALIGNMENTHORIZONTALSEGMENT($,$,' + point([x, y]) + ',' + real(a) + ',' + real(r) + ',' + real(r) + ',' + real(el.length) + ',$,' + (r ? '.CIRCULARARC.' : '.LINE.') + ')'));
      var turn = next ? angleOf(GEO.elementAt(next, 0).az - q.az + Math.PI / 2) : 0;
      curve(plan, transition(turn, (next ? next.k0 : 0) === el.k0), place2(x, y, a), r < 0 ? -el.length : el.length,
            r ? once('IFCCIRCLE(' + circleAt + ',' + real(Math.abs(r)) + ')') : line2);
    });
    var end = GEO.pointAt(axis, axis.end), endAngle = angleOf(end.az);
    segment(horizontal, add('IFCALIGNMENTHORIZONTALSEGMENT($,$,' + point([end.x - E0, end.y - N0]) + ',' + real(endAngle) + ',0.,0.,0.,$,.LINE.)'));
    curve(plan, '.DISCONTINUOUS.', place2(end.x - E0, end.y - N0, endAngle), 0, line2);
    var planCurve = add('IFCCOMPOSITECURVE(' + refs(plan) + ',.F.)');

    // ---- vertical: x is the distance from the start of the axis ----
    var vertical = [], gradient = [], grades = gradeSegments(route.profile);
    grades.forEach(function(g, i) {
      var x = g.s - axis.start, next = grades[i + 1], arc = g.g1 !== g.g2;
      segment(vertical, add('IFCALIGNMENTVERTICALSEGMENT($,$,' + real(x) + ',' + real(g.length) + ',' + real(g.z) + ',' + real(g.g1) + ',' + real(g.g2) + ',' +
        (arc ? real(g.length / (g.g2 - g.g1)) + ',.PARABOLICARC.' : '$,.CONSTANTGRADIENT.') + ')'));
      curve(gradient, transition(next ? next.g1 - g.g2 : 0, !arc && (!next || next.g1 === next.g2)), place2(x, g.z, Math.atan(g.g1)), slopeLength(g.g1, g.g2, g.length),
            arc ? add('IFCPOLYNOMIALCURVE(' + circleAt + ',(0.,1.),' + reals([0, g.g1, (g.g2 - g.g1) / (2 * g.length)]) + ',$)') : line2);
    });
    var last = grades[grades.length - 1], top = GEO.gradientAt(route.profile, route.profile.end).z, far = last.s + last.length - axis.start;
    segment(vertical, add('IFCALIGNMENTVERTICALSEGMENT($,$,' + real(far) + ',0.,' + real(top) + ',' + real(last.g2) + ',' + real(last.g2) + ',$,.CONSTANTGRADIENT.)'));
    curve(gradient, '.DISCONTINUOUS.', place2(far, top, Math.atan(last.g2)), 0, line2);
    var spaceCurve = add('IFCGRADIENTCURVE(' + refs(gradient) + ',.F.,' + planCurve + ',$)');

    // ---- alignment ----
    var shape = add('IFCPRODUCTDEFINITIONSHAPE($,$,' + refs([
      add('IFCSHAPEREPRESENTATION(' + foot + ",'FootPrint','Curve2D'," + refs([planCurve]) + ')'),
      add('IFCSHAPEREPRESENTATION(' + axisContext + ",'Axis','Curve3D'," + refs([spaceCurve]) + ')')]) + ')');
    var alignment = add("IFCALIGNMENT('" + guid() + "',$," + text(route.name) + ',$,$,' + origin + ',' + shape + ',$)');
    var h = add("IFCALIGNMENTHORIZONTAL('" + guid() + "',$," + text(route.name + ' horizontal') + ',$,$,$,$)');
    var v = add("IFCALIGNMENTVERTICAL('" + guid() + "',$," + text(route.name + ' vertical') + ',$,$,$,$)');
    nest(alignment, [h, v]);
    nest(h, horizontal);
    nest(v, vertical);
    add("IFCRELAGGREGATES('" + guid() + "',$,$,$," + project + ',' + refs([site, alignment]) + ')');
    add("IFCRELREFERENCEDINSPATIALSTRUCTURE('" + guid() + "',$,$,$," + refs([alignment]) + ',' + site + ')');

    // ---- properties ----
    function props(name, object, list) {
      var set = add("IFCPROPERTYSET('" + guid() + "',$," + text(name) + ',$,' + refs(list.map(function(p) { return add('IFCPROPERTYSINGLEVALUE(' + text(p[0]) + ',$,' + p[1] + ',$)'); })) + ')');
      add("IFCRELDEFINESBYPROPERTIES('" + guid() + "',$,$,$," + refs([object]) + ',' + set + ')');
    }
    // the station of the start: every other one follows from it
    var a0 = angleOf(from.az), start = point([from.x - E0, from.y - N0, GEO.gradientAt(route.profile, axis.start).z]);
    var linear = add('IFCAXIS2PLACEMENTLINEAR(' + add('IFCPOINTBYDISTANCEEXPRESSION(IFCLENGTHMEASURE(0.),$,$,$,' + spaceCurve + ')') + ',$,$)');
    var referent = add("IFCREFERENT('" + guid() + "',$," + text(o.stationText ? o.stationText(axis.start) : String(axis.start)) + ',$,$,' +
      add('IFCLINEARPLACEMENT($,' + linear + ',' + add('IFCAXIS2PLACEMENT3D(' + start + ',' + up + ',' + direction([Math.cos(a0), Math.sin(a0), 0]) + ')') + ')') + ',$,.STATION.)');
    nest(alignment, [referent]);
    props('Pset_Stationing', referent, [['Station', 'IFCLENGTHMEASURE(' + real(axis.start) + ')']]);
    props('geoBIM_Route', alignment, [
      ['HeightDatum', 'IFCTEXT(' + text(route.terrain.datum) + ')'],
      ['TerrainSource', 'IFCTEXT(' + text(route.terrain.credit || route.terrain.source) + ')'],
      ['CutVolume', 'IFCVOLUMEMEASURE(' + real(Math.round(route.result.cut * 10) / 10) + ')'],
      ['FillVolume', 'IFCVOLUMEMEASURE(' + real(Math.round(route.result.fill * 10) / 10) + ')'],
      ['VolumeBasis', "IFCTEXT('In place, down to the formation level')"],
      ['Status', "IFCTEXT('Concept study, not for construction')"]].concat(route.result.structures && route.result.structures.length ? [['Structures', 'IFCTEXT(' + text(route.result.structures.map(function(b) {
        return b.type + ' ' + b.s0.toFixed(1) + '-' + b.s1.toFixed(1);
      }).join('; ')) + ')']] : []));

    return ['ISO-10303-21;', 'HEADER;', "FILE_DESCRIPTION(('ViewDefinition [Alignment-basedView]'),'2;1');",
      'FILE_NAME(' + text((o.file || 'route') + '.ifc') + ",'" + now.toISOString().slice(0, 19) + "',(''),(''),'geoBIM.app','geoBIM.app','');",
      "FILE_SCHEMA(('IFC4X3_ADD2'));", 'ENDSEC;', 'DATA;'].concat(lines, 'ENDSEC;', 'END-ISO-10303-21;', '').join('\n');
  }

  return { write: write, text: text, real: real, guid: guid, slopeLength: slopeLength };
})(typeof ROUTE_GEOMETRY !== 'undefined' ? ROUTE_GEOMETRY : require('./route-geometry.js'));

if (typeof module !== 'undefined' && module.exports) module.exports = ROUTE_IFC;
