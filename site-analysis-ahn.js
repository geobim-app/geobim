/**
 * geoBIM.app
 * © 2026 Christof Lorenz
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// ===============================
// SITE ANALYSIS: AHN HEIGHTS (Netherlands)
// Height source "AHN": the ground model (DTM, 0.5 m) of the Actueel
// Hoogtebestand Nederland, read from PDOK's coverage service (WCS) as GeoTIFF
// with real heights in NAP. CC0, no key, CORS open.
// The raster is in RD New; points are converted with the RDNAPTRANS2018 grid
// (projected-coords.js) and interpolated bilinearly. Larger areas use averaged
// coarser cells, so that one computation needs about a dozen tiles at most.
// The ground model has no heights below buildings and on water: those points
// stay NaN and site-analysis.js spans them smoothly (smooth: true).
// Needs site-analysis.js (SA.heightSources) before it.
// ===============================
(function() {
  'use strict';

  var SA = window.BimViewer && BimViewer.siteAnalysis;
  if (!SA || !SA.exportKit || !SA.heightSources || !window.GEOBIM_PROJ || !GEOBIM_PROJ.rdConverter) {
    console.warn('site-analysis-ahn.js: site-analysis.js or projected-coords.js missing — no AHN heights');
    return;
  }
  var kit = SA.exportKit;

  var URL_WCS = 'https://service.pdok.nl/rws/ahn/wcs/v1_0?service=WCS&version=2.0.1&request=GetCoverage&coverageId=dtm_05m&format=image/tiff';
  var BOUNDS = { x0: 10000, y0: 306250, x1: 280000, y1: 618750 };   // of the coverage, RD metres
  var LEVELS = [0.5, 1, 2.5, 5];   // m per pixel; BOUNDS are multiples of each
  var TILE = 1000;                 // pixels
  var GOOD_TILES = 12, MAX_TILES = 60, PARALLEL = 4, CACHE = 16;

  var cache = new Map();           // 'res/tx/ty' → Float32Array (row 0 = south) or null

  // Tiles needed at one resolution; pts: RD pairs or null
  function tilesFor(pts, res) {
    var keys = new Map(), size = TILE * res;
    pts.forEach(function(p) {
      if (!p) return;
      var a = Math.floor((p[0] - res) / size), b = Math.floor((p[0] + res) / size);
      var c = Math.floor((p[1] - res) / size), d = Math.floor((p[1] + res) / size);
      for (var ty = c; ty <= d; ty++) for (var tx = a; tx <= b; tx++) {
        if (tx * size >= BOUNDS.x1 || (tx + 1) * size <= BOUNDS.x0 || ty * size >= BOUNDS.y1 || (ty + 1) * size <= BOUNDS.y0) continue;
        keys.set(res + '/' + tx + '/' + ty, [tx, ty]);
      }
    });
    return keys;
  }

  async function loadTile(res, tx, ty, signal) {
    var size = TILE * res;
    var x0 = Math.max(tx * size, BOUNDS.x0), x1 = Math.min((tx + 1) * size, BOUNDS.x1);
    var y0 = Math.max(ty * size, BOUNDS.y0), y1 = Math.min((ty + 1) * size, BOUNDS.y1);
    var w = Math.round((x1 - x0) / res), h = Math.round((y1 - y0) / res);
    var r = await fetch(URL_WCS + '&subset=x(' + x0 + ',' + x1 + ')&subset=y(' + y0 + ',' + y1 + ')' +
      (res > LEVELS[0] ? '&scalesize=x(' + w + '),y(' + h + ')&interpolation=AVERAGE' : ''), { signal: signal });
    if (!r.ok || !/tiff/.test(r.headers.get('content-type') || '')) throw new Error('AHN service (PDOK) does not answer (HTTP ' + r.status + ') — try again later');
    var img = await (await GeoTIFF.fromArrayBuffer(await r.arrayBuffer())).getImage();
    if (img.getWidth() !== w || img.getHeight() !== h) throw new Error('Unexpected answer of the AHN service (PDOK)');
    var src = await img.readRasters({ interleave: true });
    var out = new Float32Array(TILE * TILE).fill(NaN);
    var ox = Math.round((x0 - tx * size) / res), oy = Math.round((y0 - ty * size) / res);
    for (var j = 0; j < h; j++) for (var i = 0; i < w; i++) {
      var v = src[(h - 1 - j) * w + i];
      if (v > -1000 && v < 1000) out[(j + oy) * TILE + i + ox] = v;   // no data = 3.4e38
    }
    return out;
  }

  async function sample(lons, lats, job, onProgress) {
    var conv = await GEOBIM_PROJ.rdConverter();   // loads geotiff.js as well
    var pts = new Array(lons.length);
    for (var i = 0; i < lons.length; i++) pts[i] = conv(lons[i], lats[i]);

    var res, keys;
    for (var l = 0; l < LEVELS.length; l++) {
      res = LEVELS[l];
      keys = tilesFor(pts, res);
      if (keys.size <= GOOD_TILES) break;
    }
    if (!keys.size) throw new Error('AHN covers the Netherlands only — choose Mapterhorn under Terrain data');
    if (keys.size > MAX_TILES) throw new Error('The area is too large for AHN — choose Mapterhorn under Terrain data');

    var tiles = new Map(), todo = [], done = 0, abort = new AbortController(), failed = null;
    keys.forEach(function(t, key) {
      if (cache.has(key)) { tiles.set(key, cache.get(key)); done++; } else todo.push([key, t]);
    });
    var watch = setInterval(function() { if (job.cancelled) abort.abort(); }, 200);
    async function worker() {
      while (todo.length && !failed && !job.cancelled) {
        var next = todo.shift();
        try {
          tiles.set(next[0], await loadTile(res, next[1][0], next[1][1], abort.signal));
          cache.set(next[0], tiles.get(next[0]));
          onProgress(++done / keys.size, 'AHN tile ' + done + ' / ' + keys.size);
        } catch (err) {
          failed = failed || err;
          abort.abort();
        }
      }
    }
    try {
      await Promise.all(Array.from({ length: PARALLEL }, worker));
    } finally {
      clearInterval(watch);
    }
    while (cache.size > CACHE) cache.delete(cache.keys().next().value);
    if (job.cancelled) throw new Error('cancelled');
    if (failed) throw failed instanceof TypeError ? new Error('AHN service (PDOK) cannot be reached') : failed;

    var lastKey = null, lastTile = null;
    function pixel(ix, iy) {
      var tx = Math.floor(ix / TILE), ty = Math.floor(iy / TILE), key = res + '/' + tx + '/' + ty;
      if (key !== lastKey) { lastKey = key; lastTile = tiles.get(key); }
      return lastTile ? lastTile[(iy - ty * TILE) * TILE + ix - tx * TILE] : NaN;
    }
    // Bilinear between pixel centres; needs at least half of the weight
    var out = new Float64Array(lons.length).fill(NaN), any = false;
    for (i = 0; i < pts.length; i++) {
      if (!pts[i]) continue;
      var fx = pts[i][0] / res - 0.5, fy = pts[i][1] / res - 0.5, x = Math.floor(fx), y = Math.floor(fy), sum = 0, weight = 0;
      for (var q = 0; q < 4; q++) {
        var dx = q & 1, dy = q >> 1, v = pixel(x + dx, y + dy);
        if (!isFinite(v)) continue;
        var w = (dx ? fx - x : 1 - fx + x) * (dy ? fy - y : 1 - fy + y);
        sum += v * w; weight += w;
      }
      if (weight >= 0.5) { out[i] = sum / weight; any = true; }
    }
    if (!any) throw new Error('No AHN ground heights here (outside the Netherlands, or water) — choose Mapterhorn under Terrain data');
    return {
      heights: out, source: 'AHN ground model (DTM)', datum: 'NAP (AHN)', zoom: null, pixelM: res, smooth: true,
      credit: 'Terrain: Actueel Hoogtebestand Nederland (AHN) DTM via PDOK, CC0'
    };
  }

  SA.heightSources.ahn = { label: 'AHN', sample: sample };

  // Dutch site analyzed with Mapterhorn: offer the better data
  SA.analysisInfo.push(function(site) {
    if (site.grid.sourceKey !== 'mapterhorn' || !SA.inNetherlands || !SA.inNetherlands(site.frame.lon0, site.frame.lat0)) return '';
    return '<div class="sa-warn"><i data-lucide="info"></i>This terrain contains trees, roofs and coarse data in places. The official AHN ground model is more accurate here.</div>' +
      '<button type="button" class="modern-btn modern-btn-secondary sa-full" data-sa="use-ahn" data-site="' + site.id + '"' + (SA.job ? ' disabled' : '') +
      '><i data-lucide="mountain"></i><span>Analyze with AHN</span></button>';
  });

  document.addEventListener('click', function(e) {
    var b = e.target.closest && e.target.closest('[data-sa="use-ahn"]');
    if (!b || b.disabled) return;
    var site = SA.sites.find(function(s) { return String(s.id) === b.dataset.site; });
    if (!site) return;
    SA.settings.source = 'ahn';
    var select = document.getElementById('saSource');
    if (select) select.value = 'ahn';
    kit.renderSettingsSummary();
    kit.reanalyze(site);
  });

})();
