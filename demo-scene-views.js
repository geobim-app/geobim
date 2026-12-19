/**
 * geoBIM.app
 * © 2026 Christof Lorenz
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/*
 * Demo scene views — two extras of a demo scene's "web" block
 * (demo-scenes.json), applied when demo-scenes.js reports the scene loaded:
 *
 *   views            [{name, target: [lon, lat, height], heading, pitch, range}]
 *                    → a "Views" list under the demo scenes; a click flies to
 *                    the target (ellipsoidal height, metres) from that heading
 *                    and pitch (degrees) at that distance (metres)
 *   screenSpaceError number → tile detail of the scene's models while they are
 *                    loaded (a city at the "Balanced" 3 loads > 1 GB); the
 *                    next quality preset sets it back
 *
 * Nothing is saved: the views are not saved views, the detail is no setting.
 */
(function() {
  'use strict';

  if (window._shareMode) return;

  var block = null;
  var views = [];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function(c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // Folder of a model path, as demo-scenes.js folderOf()
  function folderOf(path) {
    var parts = String(path || '').split('?')[0].replace(/\\/g, '/').split('/').filter(Boolean);
    var last = parts[parts.length - 1] || '';
    var key = /^tileset\.json$/i.test(last) ? (parts[parts.length - 2] || '') : last;
    try { return decodeURIComponent(key); } catch (e) { return key; }
  }

  // Tilesets of the scene's models that are loaded now
  function sceneTilesets(scene) {
    var folders = (scene.assets || []).map(function(a) { return folderOf(a.localPath).toLowerCase(); });
    var out = [];
    (BimViewer.glbModels || []).forEach(function(m) {
      if (folders.indexOf(folderOf(m.file).toLowerCase()) === -1) return;
      var asset = BimViewer.loadedAssets.get('glb_' + m.id);
      if (asset && asset.tileset) out.push(asset.tileset);
    });
    return out;
  }

  function applyDetail(scene, sse) {
    if (!(typeof sse === 'number' && isFinite(sse) && sse > 0)) return;
    sceneTilesets(scene).forEach(function(t) { t.maximumScreenSpaceError = sse; });
  }

  function reducedMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function flyTo(i) {
    var v = views[i];
    var viewer = BimViewer.viewer;
    if (!v || !viewer || !Array.isArray(v.target) || v.target.length < 3) return;
    var centre = Cesium.Cartesian3.fromDegrees(Number(v.target[0]), Number(v.target[1]), Number(v.target[2]));
    var range = Number(v.range) || 500;
    viewer.camera.flyToBoundingSphere(new Cesium.BoundingSphere(centre, 1), {
      offset: new Cesium.HeadingPitchRange(
        Cesium.Math.toRadians(Number(v.heading) || 0),
        Cesium.Math.toRadians(typeof v.pitch === 'number' ? v.pitch : -20),
        range),
      duration: reducedMotion() ? 0 : 2.5
    });
    if (BimViewer.updateStatus) BimViewer.updateStatus('View: ' + v.name);
  }

  function removeBlock() {
    if (block && block.parentNode) block.parentNode.removeChild(block);
    block = null;
    views = [];
  }

  function renderBlock(box, list) {
    removeBlock();
    if (!box || !list.length) return;
    views = list;
    block = document.createElement('div');
    block.className = 'demo-views';
    block.innerHTML =
      '<div class="demo-views-label">Views</div>' +
      '<div class="demo-views-list" role="group" aria-label="Demo scene views">' +
      list.map(function(v, i) {
        return '<button type="button" class="demo-view" data-demo-view="' + i + '" title="Fly to ' + esc(v.name) + '">' +
          '<i data-lucide="focus"></i><span class="demo-view-name">' + esc(v.name) + '</span></button>';
      }).join('') +
      '</div>';
    block.addEventListener('click', function(e) {
      var btn = e.target.closest('[data-demo-view]');
      if (!btn) return;
      btn.blur();
      flyTo(Number(btn.getAttribute('data-demo-view')));
    });
    var credits = box.querySelector('.demo-scenes-credits');
    box.insertBefore(block, credits || null);
    if (window.lucide) lucide.createIcons({ nameAttr: 'data-lucide', node: block });
  }

  document.addEventListener('geobim:demo-loading', removeBlock);

  document.addEventListener('geobim:demo-loaded', function(e) {
    var d = e.detail || {};
    var web = d.web || {};
    applyDetail(d.scene || {}, web.screenSpaceError);
    renderBlock(d.box, Array.isArray(web.views) ? web.views.filter(function(v) { return v && v.name && v.target; }) : []);
  });

  window.BimDemoSceneViews = { flyTo: flyTo };
})();
