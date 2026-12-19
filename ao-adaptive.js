/**
 * geoBIM.app
 * © 2026 Christof Lorenz
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// ===============================
// AO ADAPTIVE — SSAO bias by camera height
// ===============================
// Cesium's ambient occlusion (HBAO, 1.124+) reconstructs surfaces from the depth
// buffer. Seen from above a city, every recessed window band and the depth
// noise on facades seen at a grazing angle count as occlusion: lit facades get
// fine horizontal and diagonal stripes (Manhattan from 150 m and up). The bias
// uniform is the angle a sample must rise above the surface to occlude
// (cosine): 0.7 removes the stripes but also most of the contact shading in
// corners and under objects that AO is there for when close.
//
// So the bias follows the camera's height above ground: the value of the
// preset or the slider below NEAR_HEIGHT, rising smoothly to FAR_BIAS at
// FAR_HEIGHT. Whatever else sets the bias (performance preset, AO slider in
// Settings) stays the near value: a bias this module did not write itself is
// taken as the new base. Checked on Manhattan from 230 m (stripes gone) and
// inside Grand Central (contact shading as before).
'use strict';

(function(BimViewer) {

  var NEAR_HEIGHT = 20;     // m above ground: base bias below this
  var FAR_HEIGHT = 150;     // m above ground: FAR_BIAS above this
  var FAR_BIAS = 0.7;
  var INTERVAL_MS = 250;    // height check, not every frame

  var base = null;          // bias of the preset / slider
  var written = null;       // last bias written here
  var lastCheck = 0;

  function heightAboveGround(scene) {
    var carto = scene.camera.positionCartographic;
    if (!carto) return 0;
    var ground = scene.globe && scene.globe.show ? scene.globe.getHeight(carto) : undefined;
    return carto.height - (typeof ground === 'number' ? ground : 0);
  }

  function smoothstep(t) {
    t = Math.min(Math.max(t, 0), 1);
    return t * t * (3 - 2 * t);
  }

  // Effective bias for a camera height and a base bias
  BimViewer.adaptiveAOBias = function(height, baseBias) {
    if (!(baseBias < FAR_BIAS)) return baseBias;
    var t = smoothstep((height - NEAR_HEIGHT) / (FAR_HEIGHT - NEAR_HEIGHT));
    return baseBias + (FAR_BIAS - baseBias) * t;
  };

  function update(scene) {
    var ao = scene.postProcessStages && scene.postProcessStages.ambientOcclusion;
    if (!ao || !ao.enabled) return;
    var now = Date.now();
    var bias = ao.uniforms.bias;
    var external = written === null || Math.abs(bias - written) > 1e-6;
    if (!external && now - lastCheck < INTERVAL_MS) return;
    lastCheck = now;
    if (external) base = bias;
    var next = BimViewer.adaptiveAOBias(heightAboveGround(scene), base);
    next = Math.round(next * 1000) / 1000;
    if (Math.abs(next - bias) > 1e-6) {
      ao.uniforms.bias = next;
      scene.requestRender();
    }
    written = next;
  }

  function attach() {
    var viewer = BimViewer.viewer;
    if (!viewer || !viewer.scene) return false;
    var scene = viewer.scene;
    scene.preRender.addEventListener(function() { update(scene); });
    // requestRenderMode: a camera move alone renders, so preRender sees it
    return true;
  }

  if (!attach()) {
    var timer = setInterval(function() {
      if (attach()) clearInterval(timer);
    }, 500);
  }

})(window.BimViewer);
