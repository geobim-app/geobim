/**
 * geoBIM.app
 * © 2026 Christof Lorenz
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// ===============================
// ROUTES IN SCENES
// Saves the routes (route-design.js) with a scene and restores them. Scene
// field "routeDesign" (web only; the Desktop does not know it, the web keeps
// unknown fields). Terrain heights are sampled again on load, so the volumes
// can differ from the saved summary when the height source has changed.
//
// Same pattern as site-analysis-scenes.js: wraps the functions of scenes.js.
// Load order: AFTER scenes.js and BEFORE scenes-store.js. Loading a scene
// replaces the routes, a scene without the field removes them. The restore
// does not hold up the scene; problems go to the status line.
// ===============================
'use strict';

(function() {

  var FIELD = 'routeDesign';
  var RD = window.BimViewer && BimViewer.routeDesign;

  if (!RD || !RD.exportState || typeof BimViewer.saveNewScene !== 'function') {
    console.warn('route-scenes.js: scenes.js or route-design.js missing — routes are not saved in scenes');
    return;
  }

  function attach(scene) {
    if (!scene) return;
    var state = RD.exportState();
    if (state) scene[FIELD] = state;
    else delete scene[FIELD];
  }

  function wrap(name, make) {
    var orig = BimViewer[name];
    if (typeof orig === 'function') BimViewer[name] = make(orig);
  }

  wrap('saveNewScene', function(orig) {
    return function() {
      var id = orig.apply(this, arguments);
      if (id) attach(this.getScene(id));
      return id;
    };
  });

  wrap('updateScene', function(orig) {
    return function(id) {
      var ok = orig.apply(this, arguments);
      if (ok) attach(this.getScene(id));
      return ok;
    };
  });

  wrap('restoreSceneObject', function(orig) {
    return async function(scene) {
      var result = await orig.apply(this, arguments);
      if (result === null) return result;   // not loaded (busy or no scene)
      RD.importState(scene && scene[FIELD]).then(function(problems) {
        if (!problems.length) return;
        console.warn('Route restore:', problems);
        BimViewer.updateStatus('Scene "' + scene.name + '": ' + problems.join('; '), 'warning');
      }).catch(function(err) {
        console.error('Route restore failed:', err);
      });
      return result;
    };
  });

  wrap('clearCurrentScene', function(orig) {
    return function() {
      RD.clearAll();
      return orig.apply(this, arguments);
    };
  });

  wrap('deactivateAllTools', function(orig) {
    return function() {
      try { RD.stopDraw(); } catch (e) { /* not essential */ }
      return orig.apply(this, arguments);
    };
  });

  // Scene list: "… · 2 routes"
  wrap('summarizeScene', function(orig) {
    return function(scene) {
      var text = orig.apply(this, arguments), list = scene && scene[FIELD] && scene[FIELD].routes;
      var n = Array.isArray(list) ? list.length : 0;
      return n ? (text ? text + ' · ' : '') + n + (n === 1 ? ' route' : ' routes') : text;
    };
  });

})();
