/**
 * geoBIM.app
 * © 2026 Christof Lorenz
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// ===============================
// SITE ANALYSIS: RD NEW EXPORT (Netherlands)
// Sites in the Netherlands can export LandXML and DXF in Amersfoort / RD New
// (EPSG:28992) instead of UTM. Conversion: projected-coords.js with the
// official RDNAPTRANS2018 grid. The choice is kept in the browser and only
// applies to sites that lie in the Netherlands.
// Heights: Mapterhorn follows NAP there on open ground, but holds treetops,
// roofs and 30 m surface data in places — said in the datum text and the note.
// Needs site-analysis.js (SA.projectors, SA.exportItems) before it.
// ===============================
(function() {
  'use strict';

  var SA = window.BimViewer && BimViewer.siteAnalysis;
  if (!SA || !SA.exportKit || !SA.projectors || !window.GEOBIM_PROJ) {
    console.warn('site-analysis-rd.js: site-analysis.js or projected-coords.js missing — no RD New export');
    return;
  }

  var STORE = 'geobim.siteExportNl';
  var choice = 'utm';
  try { if (localStorage.getItem(STORE) === 'rd') choice = 'rd'; } catch (e) { /* storage blocked */ }

  // Outline of the Netherlands plus about 2 km, simplified
  // (Natural Earth 1:10m, public domain)
  var NL = [
    [[3.50, 51.44], [3.42, 51.51], [3.43, 51.57], [3.56, 51.62], [3.87, 51.64], [3.80, 51.67], [3.69, 51.65], [3.66, 51.74],
     [3.85, 51.77], [3.85, 51.84], [4.00, 51.88], [3.99, 52.01], [4.13, 52.03], [4.48, 52.35], [4.57, 52.52], [4.69, 52.90],
     [4.71, 52.98], [4.68, 53.02], [4.69, 53.07], [4.97, 53.32], [5.11, 53.34], [5.13, 53.30], [4.92, 53.18], [4.94, 53.10],
     [4.83, 52.99], [4.85, 52.94], [5.07, 52.98], [5.36, 53.12], [5.43, 53.24], [5.58, 53.33], [5.65, 53.34], [5.97, 53.44],
     [6.11, 53.44], [6.10, 53.50], [6.21, 53.54], [6.35, 53.54], [6.37, 53.49], [6.17, 53.44], [6.31, 53.43], [6.73, 53.49],
     [6.86, 53.47], [6.92, 53.38], [7.10, 53.34], [7.11, 53.29], [7.22, 53.26], [7.22, 52.99], [7.09, 52.81], [7.06, 52.63],
     [7.02, 52.60], [6.74, 52.60], [6.77, 52.56], [6.72, 52.52], [6.73, 52.49], [6.90, 52.46], [6.98, 52.48], [7.08, 52.37],
     [7.05, 52.21], [6.74, 52.05], [6.83, 52.00], [6.83, 51.94], [6.73, 51.87], [6.35, 51.79], [6.19, 51.84], [6.16, 51.81],
     [5.99, 51.80], [6.05, 51.69], [6.12, 51.67], [6.12, 51.61], [6.22, 51.52], [6.24, 51.39], [6.22, 51.32], [6.09, 51.20],
     [6.18, 51.20], [6.17, 51.13], [5.95, 51.00], [6.02, 51.00], [6.03, 50.95], [6.09, 50.91], [6.09, 50.85], [6.03, 50.81],
     [6.01, 50.72], [5.70, 50.73], [5.60, 50.82], [5.60, 50.87], [5.70, 50.94], [5.70, 50.97], [5.79, 51.12], [5.56, 51.18],
     [5.49, 51.26], [5.20, 51.23], [5.19, 51.28], [5.11, 51.29], [5.04, 51.36], [5.03, 51.44], [4.91, 51.36], [4.74, 51.39],
     [4.73, 51.42], [4.79, 51.45], [4.77, 51.47], [4.63, 51.39], [4.53, 51.39], [4.49, 51.44], [4.42, 51.43], [4.45, 51.38],
     [4.42, 51.33], [4.25, 51.34], [4.13, 51.24], [3.96, 51.18], [3.81, 51.18], [3.75, 51.23], [3.63, 51.26], [3.53, 51.25],
     [3.52, 51.22], [3.46, 51.21], [3.35, 51.24], [3.33, 51.39]],
    [[6.41, 53.57], [6.53, 53.57], [6.53, 53.53], [6.43, 53.53]],
    [[5.17, 53.41], [5.91, 53.50], [5.98, 53.46], [5.96, 53.43], [5.68, 53.40], [5.61, 53.44], [5.21, 53.32], [5.14, 53.36]]
  ];

  function inRing(x, y, r) {
    var inside = false;
    for (var i = 0, j = r.length - 1; i < r.length; j = i++) {
      if ((r[i][1] > y) !== (r[j][1] > y) &&
          x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) inside = !inside;
    }
    return inside;
  }
  function inNl(lon, lat) { return NL.some(function(r) { return inRing(lon, lat, r); }); }
  function siteInNl(site) { return inNl(site.frame.lon0, site.frame.lat0); }

  // Mapterhorn only; the AHN source (site-analysis-ahn.js) is NAP
  SA.heightDatum = function(lon, lat) {
    return inNl(lon, lat) ? 'about NAP (Mapterhorn; may include trees and buildings)' : null;
  };

  SA.projectors.push(async function(site) {
    if (choice !== 'rd' || !siteInNl(site)) return null;
    var conv = await GEOBIM_PROJ.rdConverter();
    return {
      info: { epsg: 28992, datum: 'Amersfoort' },
      name: 'Amersfoort / RD New',
      en: function(x, y) {
        var d = site.frame.toDeg(x, y), p = conv(d[0], d[1]);
        if (!p) throw new Error('RD New is not defined here — choose UTM');
        return p;
      }
    };
  });

  SA.exportItems.push(function(site) {
    if (!siteInNl(site)) return null;
    function opt(v, text) { return '<option value="' + v + '"' + (choice === v ? ' selected' : '') + '>' + text + '</option>'; }
    return { group: 'options', note:
      '<div class="sa-field-row"><label class="modern-label-small" for="saCrs' + site.id + '">Coordinates</label>' +
      '<select id="saCrs' + site.id + '" class="modern-select" data-sa-crs>' + opt('utm', 'ETRS89 / UTM') + opt('rd', 'RD New (EPSG:28992)') + '</select></div>' +
      '<div class="sa-hint">LandXML and DXF. ' + (site.grid.sourceKey === 'mapterhorn'
        ? 'Heights are close to NAP on open ground, but this terrain contains treetops, roofs and coarse data in places: errors of several metres are possible. Not for design — analyze with AHN instead.'
        : site.grid.sourceKey === 'ahn' ? 'Heights are NAP (AHN).' : '') +
      (choice === 'rd' ? ' RD New: RDNAPTRANS2018 grid © NSGI, CC BY 4.0.' : '') + '</div>' };
  });

  document.addEventListener('change', function(e) {
    if (!e.target.matches || !e.target.matches('[data-sa-crs]')) return;
    choice = e.target.value === 'rd' ? 'rd' : 'utm';
    try { localStorage.setItem(STORE, choice); } catch (err) { /* storage blocked */ }
    SA.render();
  });

  SA.inNetherlands = inNl;

})();
