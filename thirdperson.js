// ============================================================
// Third-Person Navigation Module for geobim.app
//
// Copyright (c) 2026 geobim.app
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Shortcut: V to toggle between 1st and 3rd person
// Requires firstperson.js (provides velocity + input).
//
// Animation approach from Cesium Sandcastle "3D Models — Animation":
//   Model as Primitive, activeAnimations with animationTime callback,
//   modelMatrix updated via rotationMatrixFromPositionVelocity.
//   Clock multiplier is NEVER touched — animation is distance-driven.
//
// Tuned to match Unreal Engine third-person defaults:
//   Spring Arm: 300cm, Camera Lag off
//   Max Walk Speed: 600 cm/s, Braking Deceleration: 2048 cm/s²
//   Rotation Rate: 540°/s, Orient Rotation to Movement: true
// ============================================================

(function() {
  'use strict';

  // ========================================================
  // CONFIG — Unreal Engine defaults converted to meters
  // ========================================================

  var MODEL_URL = 'model/Cesium_Man.glb';

  // Camera offset (Unreal: TargetArmLength=300, CapsuleHalfHeight=96cm)
  var CAM_BEHIND = 4.0;           // metres from the pivot when third person starts
  var CAM_ABOVE = 1.6;            // pivot at head height
  var CAM_PITCH = Cesium.Math.toRadians(-20);
  var MIN_DISTANCE = 1.5;
  var MAX_DISTANCE = 15.0;

  // Character Movement
  // Walking pace and sprint come from first person (BimFirstPerson.config, m/s)
  var ANIM_STRIDE_LENGTH = 4.0;   // meters per walk cycle — higher = slower step frequency

  // Rotation (Unreal: RotationRate=(0,540,0), OrientRotationToMovement=true)
  var ROTATION_RATE = 0.50;       // share of the turn per 1/60 s — snappy turn toward movement

  // ========================================================
  // STATE
  // ========================================================

  var active = false;
  var modelPrimitive = null;       // Cesium.Model (Primitive API)
  var charLon = 0;
  var charLat = 0;
  var charHeight = 0;
  var characterHeading = 0;
  // The camera follows the character by itself (no trackedEntity: Cesium's entity
  // tracking reset the distance to 26–100 m): heading/pitch from mouse and gamepad,
  // distance from the wheel, shortened by the spring arm in front of walls
  var orbitHeading = 0;
  var orbitPitch = CAM_PITCH;
  var orbitDistance = CAM_BEHIND;
  var preRenderListener = null;
  var totalDistance = 0;            // cumulative distance traveled (drives animation)

  // Player Start (spawn point)
  var spawnSet = false;
  var spawnLon = 0;
  var spawnLat = 0;
  var spawnHeight = 0;
  var spawnHeading = 0;
  var spawnPickerActive = false;
  var spawnMarker = null;

  // ========================================================
  // HELPERS
  // ========================================================

  function getViewer() { return window.BimViewer && BimViewer.viewer; }
  function getFP() { return window.BimFirstPerson; }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  // ========================================================
  // MODEL — Primitive API with distance-driven animation
  // ========================================================

  var _rotation = new Cesium.Matrix3();

  function createModel(viewer) {
    removeModel(viewer);
    totalDistance = 0;

    console.log('🏃 Loading character at', Cesium.Math.toDegrees(charLon).toFixed(5), Cesium.Math.toDegrees(charLat).toFixed(5), 'h=' + charHeight.toFixed(1));

    // Load as Primitive (not Entity) — gives us activeAnimations + animationTime
    Cesium.Model.fromGltfAsync({
      url: MODEL_URL,
      scale: 1.3,
      minimumPixelSize: 64
    }).then(function(model) {
      if (!active) { return; } // deactivated while loading
      modelPrimitive = model;
      viewer.scene.primitives.add(model);

      model.readyEvent.addEventListener(function() {
        // Start all animations with distance-driven timing
        model.activeAnimations.addAll({
          loop: Cesium.ModelAnimationLoop.REPEAT,
          animationTime: function(duration) {
            // Map cumulative distance to animation time
            // duration = total animation length in seconds
            // ANIM_STRIDE_LENGTH = meters per full cycle
            return (totalDistance / ANIM_STRIDE_LENGTH) * duration;
          },
          multiplier: 1.0
        });
        console.log('🏃 Character model ready, distance-driven animation active');
      });

      // Set initial modelMatrix
      updateModelMatrix();

      // Camera follow and update loop
      if (!preRenderListener) preRenderListener = viewer.scene.preRender.addEventListener(update);
      console.log('🏃 Camera follows the character, update loop started');
    }).catch(function(err) {
      console.error('Failed to load character model:', err);
    });

    updateBanner(true);
    console.log('🏃 Third-Person activated (V = 1st person, G/ESC = exit)');
  }

  function removeModel(viewer) {
    if (modelPrimitive) {
      viewer.scene.primitives.remove(modelPrimitive);
      modelPrimitive = null;
    }
  }

  function updateModelMatrix() {
    if (!modelPrimitive) return;
    var pos = Cesium.Cartesian3.fromRadians(charLon, charLat, charHeight);

    // Build rotation from heading (like Sandcastle: rotationMatrixFromPositionVelocity)
    // We have heading, not velocity vector, so build ENU rotation manually
    var hpr = new Cesium.HeadingPitchRoll(characterHeading - Math.PI / 2, 0, 0);
    var modelMatrix = Cesium.Transforms.headingPitchRollToFixedFrame(
      pos, hpr, Cesium.Ellipsoid.WGS84,
      Cesium.Transforms.localFrameToFixedFrameGenerator('east', 'north')
    );
    // Apply scale
    var scale = Cesium.Matrix4.fromUniformScale(1.3);
    Cesium.Matrix4.multiply(modelMatrix, scale, modelMatrix);
    modelPrimitive.modelMatrix = modelMatrix;

  }

  // ========================================================
  // PLAYER START (spawn point picker)
  // ========================================================

  function startSpawnPicker() {
    var viewer = getViewer();
    if (!viewer) return;

    spawnPickerActive = true;
    document.body.style.cursor = 'crosshair';
    console.log('🎯 Click any surface to set Player Start (ESC to cancel)');

    // Show banner
    var banner = document.getElementById('fpBanner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'fpBanner';
      banner.style.cssText = 'position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:500;' +
        'display:flex;align-items:center;gap:10px;padding:6px 16px;border-radius:8px;' +
        'background:rgba(14,17,23,0.85);border:1px solid rgba(46,207,176,0.4);' +
        'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;' +
        'font-size:12px;color:#2ECFB0;backdrop-filter:blur(8px);';
      document.body.appendChild(banner);
    }
    banner.style.display = 'flex';
    banner.innerHTML = '🎯 Player Start — Click any surface to place spawn point. <span class="fp-key">ESC</span> cancel';

    var handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);

    handler.setInputAction(function(click) {
      var ray = viewer.camera.getPickRay(click.position);
      var hit = viewer.scene.pickFromRay(ray);

      if (hit && hit.position) {
        var carto = Cesium.Cartographic.fromCartesian(hit.position);
        spawnLon = carto.longitude;
        spawnLat = carto.latitude;
        spawnHeight = carto.height;
        spawnHeading = viewer.camera.heading;
        spawnSet = true;

        // Place marker
        placeSpawnMarker(viewer);

        console.log('🎯 Player Start set at',
          Cesium.Math.toDegrees(spawnLon).toFixed(5),
          Cesium.Math.toDegrees(spawnLat).toFixed(5),
          'h=' + spawnHeight.toFixed(1));
      }

      // Clean up
      handler.destroy();
      spawnPickerActive = false;
      document.body.style.cursor = '';
      banner.style.display = 'none';
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

    handler.setInputAction(function() {
      handler.destroy();
      spawnPickerActive = false;
      document.body.style.cursor = '';
      banner.style.display = 'none';
      console.log('🎯 Player Start cancelled');
    }, Cesium.ScreenSpaceEventType.RIGHT_CLICK);
  }

  function placeSpawnMarker(viewer) {
    if (spawnMarker) {
      viewer.entities.remove(spawnMarker);
    }
    var pos = Cesium.Cartesian3.fromRadians(spawnLon, spawnLat, spawnHeight);
    spawnMarker = viewer.entities.add({
      position: pos,
      point: { pixelSize: 12, color: Cesium.Color.LIME, outlineColor: Cesium.Color.BLACK, outlineWidth: 2,
               disableDepthTestDistance: Number.POSITIVE_INFINITY },
      label: { text: 'Player Start', font: '11px sans-serif', fillColor: Cesium.Color.LIME,
               style: Cesium.LabelStyle.FILL_AND_OUTLINE, outlineWidth: 2, outlineColor: Cesium.Color.BLACK,
               verticalOrigin: Cesium.VerticalOrigin.BOTTOM, pixelOffset: new Cesium.Cartesian2(0, -12),
               disableDepthTestDistance: Number.POSITIVE_INFINITY }
    });
  }

  // ========================================================
  // ACTIVATE / DEACTIVATE
  // ========================================================

  function activate() {
    var viewer = getViewer();
    var fp = getFP();
    if (!viewer || !fp || active) return;

    if (!fp.isActive()) fp.activate();
    active = true;

    // Spawn at Player Start if set, otherwise at camera position
    if (spawnSet) {
      charLon = spawnLon;
      charLat = spawnLat;
      charHeight = spawnHeight;
      characterHeading = spawnHeading;
      console.log('🎯 Spawning at Player Start:', Cesium.Math.toDegrees(spawnLon).toFixed(5), Cesium.Math.toDegrees(spawnLat).toFixed(5), 'h=' + spawnHeight.toFixed(1));
    } else {
      var carto = Cesium.Cartographic.fromCartesian(viewer.camera.position);
      charLon = carto.longitude;
      charLat = carto.latitude;
      charHeight = carto.height - fp.config.eyeHeight;
      characterHeading = viewer.camera.heading;
    }
    orbitHeading = characterHeading;
    orbitPitch = CAM_PITCH;
    orbitDistance = CAM_BEHIND;
    totalDistance = 0;
    _lastFrame = 0;
    _tpProbe.last = 0;
    _tpFall.fall = 0;
    _armLen = null;
    _armHit = Infinity;

    var ch = document.getElementById('fpCrosshair');
    if (ch) ch.style.display = 'none';

    // Exit pointer lock; mouse orbit works with the right button or a click (pointer lock)
    if (document.pointerLockElement) {
      try { document.exitPointerLock(); } catch (_) {}
    }

    createModel(viewer);
  }

  function deactivate() {
    var viewer = getViewer();
    if (!viewer || !active) return;

    active = false;

    // No clock multiplier manipulation needed — we never touch it

    // Release the follow camera and restore FP camera controls
    viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);
    var ctrl = viewer.scene.screenSpaceCameraController;
    ctrl.enableRotate = false;
    ctrl.enableZoom = false;
    ctrl.enableTilt = false;
    var fp = getFP();
    var eyeH = fp ? fp.config.eyeHeight : 1.7;
    viewer.camera.setView({
      destination: Cesium.Cartesian3.fromRadians(charLon, charLat, charHeight + eyeH),
      orientation: { heading: characterHeading, pitch: 0, roll: 0 }
    });

    removeModel(viewer);

    if (preRenderListener) {
      preRenderListener();
      preRenderListener = null;
    }

    var ch = document.getElementById('fpCrosshair');
    if (ch) ch.style.display = 'block';

    if (fp && fp.isActive()) {
      try { viewer.scene.canvas.requestPointerLock(); } catch (_) {}
    }

    updateBanner(false);
    console.log('🏃 Third-Person deactivated');
  }

  function toggle() { if (active) deactivate(); else activate(); }

  // ========================================================
  // PER-FRAME UPDATE
  // ========================================================

  var _lastFrame = 0;
  var _tpProbe = { last: 0, height: null };
  var _tpFall = { fall: 0 };

  function update() {
    var viewer = getViewer();
    var fp = getFP();
    if (!viewer || !fp || !active || !modelPrimitive) return;

    var now = performance.now();
    var dt = _lastFrame ? Math.min(Math.max((now - _lastFrame) / 1000, 0), 0.1) : 1 / 60;
    _lastFrame = now;
    var exclude = [modelPrimitive];

    var vel = fp.velocity;
    var isSprint = fp.isSprinting && fp.isSprinting();
    // Same pace as first person (m/s), independent of the frame rate
    var speed = fp.config.moveSpeed * (isSprint ? fp.config.sprintMultiplier : 1.0) * dt;

    // --- 1. Camera forward heading ---
    var camHeading = orbitHeading;

    // --- 2. Move character based on input ---
    var fwd = vel.forward;
    var right = vel.right;
    var moving = Math.abs(fwd) > 0.01 || Math.abs(right) > 0.01;

    if (moving) {
      // Movement direction relative to camera view
      var moveAngle = Math.atan2(right, fwd);
      var worldHeading = camHeading + moveAngle;

      // Character ALWAYS faces movement direction (Unreal: OrientRotationToMovement)
      var diff = worldHeading - characterHeading;
      while (diff > Math.PI) diff -= 2 * Math.PI;
      while (diff < -Math.PI) diff += 2 * Math.PI;
      characterHeading += diff * (1 - Math.pow(1 - ROTATION_RATE, dt * 60));

      // Move in character's facing direction
      var moveMag = Math.min(Math.sqrt(fwd * fwd + right * right), 1.0);
      var dist = moveMag * speed;

      // Collision check: single chest-height ray + edge detection
      var blocked = false;
      if (fp.config.collision) {
        var charCartesian = Cesium.Cartesian3.fromRadians(charLon, charLat, charHeight + 1.0);
        var enuMatrix = Cesium.Transforms.eastNorthUpToFixedFrame(charCartesian);
        var localMoveDir = new Cesium.Cartesian3(
          Math.sin(characterHeading),
          Math.cos(characterHeading),
          0
        );
        var moveDir3D = Cesium.Matrix4.multiplyByPointAsVector(enuMatrix, localMoveDir, new Cesium.Cartesian3());
        Cesium.Cartesian3.normalize(moveDir3D, moveDir3D);

        var ray = new Cesium.Ray(charCartesian, moveDir3D);
        var hit = viewer.scene.pickFromRay(ray, exclude);
        if (hit && hit.position) {
          var hitDist = Cesium.Cartesian3.distance(charCartesian, hit.position);
          if (hitDist > 0.15 && hitDist < 0.35 + dist) {
            blocked = true;
          }
        }

        // Edge detection: downward ray 0.8m ahead
        if (!blocked) {
          var localUp = Cesium.Cartesian3.normalize(charCartesian, new Cesium.Cartesian3());
          var aheadOffset = Cesium.Cartesian3.multiplyByScalar(moveDir3D, 0.8, new Cesium.Cartesian3());
          var aheadPos = Cesium.Cartesian3.add(charCartesian, aheadOffset, new Cesium.Cartesian3());
          var downDir = Cesium.Cartesian3.negate(localUp, new Cesium.Cartesian3());
          var edgeRay = new Cesium.Ray(aheadPos, downDir);
          var edgeHit = viewer.scene.pickFromRay(edgeRay, exclude);
          if (edgeHit && edgeHit.position) {
            var floorDist = Cesium.Cartesian3.distance(aheadPos, edgeHit.position);
            if (floorDist > 3.0) blocked = true;
          }
        }
      }

      if (!blocked) {
        var R = 6378137.0;
        charLat += (dist * Math.cos(characterHeading)) / R;
        charLon += (dist * Math.sin(characterHeading)) / (R * Math.cos(charLat));
        // Accumulate distance for animation
        totalDistance += dist;
      }
    }

    // --- 3. Floor: model surfaces, terrain only where not clipped; steps and falls ---
    var floor = fp.floorBelow(viewer, charLon, charLat, charHeight, _tpProbe, exclude);
    charHeight = fp.settle(charHeight, floor, dt, _tpFall);

    // --- 4. Update model + tracking entity ---
    updateModelMatrix();

    // --- 6. Gamepad right stick → orbit camera around character ---
    var gpIn = fp.gpInput;
    if (gpIn) {
      if (gpIn.lookX !== 0) orbitHeading += gpIn.lookX * 1.2 * dt;
      if (gpIn.lookY !== 0) orbitPitch = clamp(orbitPitch - gpIn.lookY * 1.2 * dt, PITCH_MIN, PITCH_MAX);
    }

    // --- 7. Camera behind the head; spring arm pulls it in front of walls ---
    springArm(viewer, exclude);

    // Animation is driven by totalDistance via animationTime callback — no clock manipulation needed
  }

  // ========================================================
  // SPRING ARM (camera follow + collision)
  // ========================================================
  //
  // Each frame the camera looks at the head from orbitHeading/orbitPitch at
  // the arm length. A ray from the head toward the camera (~10x/sec) finds
  // walls in between; the arm is shortened to just before the hit at once and
  // grows back to orbitDistance gently once the view is clear.

  var PITCH_MIN = Cesium.Math.toRadians(-80);
  var PITCH_MAX = Cesium.Math.toRadians(30);
  var ARM_PROBE_MS = 100;
  var ARM_MARGIN = 0.3;      // m in front of the hit
  var ARM_MIN = 0.6;         // m — never closer to the head
  var _armRay = new Cesium.Ray();
  var _armLast = 0;
  var _armHit = Infinity;    // distance head → obstacle along the arm
  var _armLen = null;        // current arm length
  var _enu = new Cesium.Matrix4();

  function springArm(viewer, exclude) {
    var head = Cesium.Cartesian3.fromRadians(charLon, charLat, charHeight + CAM_ABOVE);
    Cesium.Transforms.eastNorthUpToFixedFrame(head, undefined, _enu);
    var now = Date.now();
    if (now - _armLast > ARM_PROBE_MS) {
      _armLast = now;
      // Camera side of the head: opposite of the view direction
      var cp = Math.cos(orbitPitch);
      var back = new Cesium.Cartesian3(-Math.sin(orbitHeading) * cp, -Math.cos(orbitHeading) * cp, -Math.sin(orbitPitch));
      Cesium.Matrix4.multiplyByPointAsVector(_enu, back, _armRay.direction);
      Cesium.Cartesian3.normalize(_armRay.direction, _armRay.direction);
      Cesium.Cartesian3.clone(head, _armRay.origin);
      var hit = viewer.scene.pickFromRay(_armRay, exclude);
      _armHit = (hit && hit.position) ? Cesium.Cartesian3.distance(head, hit.position) : Infinity;
    }
    var target = Math.min(orbitDistance, Math.max(ARM_MIN, _armHit - ARM_MARGIN));
    if (_armLen === null) _armLen = target;
    // In at once, out gently
    _armLen = target < _armLen ? target : _armLen + (target - _armLen) * 0.15;
    viewer.camera.lookAtTransform(_enu, new Cesium.HeadingPitchRange(orbitHeading, orbitPitch, _armLen));
  }

  // ========================================================
  // MOUSE ORBIT
  // ========================================================

  document.addEventListener('mousemove', function(e) {
    if (!active) return;
    var viewer = getViewer();
    if (!viewer) return;

    var doOrbit = false;
    if (document.pointerLockElement === viewer.scene.canvas) doOrbit = true;
    else if (e.buttons & 2) doOrbit = true;

    if (doOrbit) {
      var sens = 0.005;
      orbitHeading += e.movementX * sens;
      orbitPitch = clamp(orbitPitch + e.movementY * sens, PITCH_MIN, PITCH_MAX);
    }
  });

  // Scroll = zoom spring arm
  document.addEventListener('wheel', function(e) {
    if (!active) return;
    orbitDistance = clamp(orbitDistance + e.deltaY * 0.01, MIN_DISTANCE, MAX_DISTANCE);
  }, { passive: true });

  // Click = pointer lock for smooth orbit
  document.addEventListener('click', function() {
    if (!active) return;
    var viewer = getViewer();
    if (viewer && document.pointerLockElement !== viewer.scene.canvas) {
      try { viewer.scene.canvas.requestPointerLock(); } catch (_) {}
    }
  });

  document.addEventListener('contextmenu', function(e) {
    if (active) e.preventDefault();
  });

  // ========================================================
  // KEYBOARD
  // ========================================================

  document.addEventListener('keydown', function(e) {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT' || e.target.tagName === 'BUTTON') return;
    var k = e.key.toLowerCase();

    // V = toggle 3rd person (while in first-person)
    if (k === 'v' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      var fp = getFP();
      if (fp && fp.isActive()) {
        e.preventDefault();
        e.stopImmediatePropagation();
        toggle();
      }
    }

    // T = set Player Start (spawn point picker) — works in FP, 3P, and normal orbit
    if (k === 't' && !e.ctrlKey && !e.altKey && !e.metaKey && !spawnPickerActive) {
      e.preventDefault();
      e.stopImmediatePropagation();
      // If in third-person, deactivate first so user can click surfaces
      if (active) deactivate();
      // Exit pointer lock if in first-person so user can click
      if (document.pointerLockElement) {
        try { document.exitPointerLock(); } catch (_) {}
      }
      startSpawnPicker();
    }

    // ESC = cancel spawn picker
    if (k === 'escape' && spawnPickerActive) {
      // ESC is handled by the right-click handler in startSpawnPicker
    }
  }, true);

  // ========================================================
  // BANNER
  // ========================================================

  function updateBanner(show3P) {
    var b = document.getElementById('fpBanner');
    if (!b) return;
    b.innerHTML = show3P
      ? '🏃 Third-Person Mode — ' +
        '<span class="fp-key">WASD</span> move ' +
        '<span class="fp-key">Shift</span> sprint ' +
        '<span class="fp-key">Mouse</span> orbit ' +
        '<span class="fp-key">Scroll</span> zoom ' +
        '<span class="fp-key">V</span> 1st person ' +
        '<span class="fp-key">G</span>/<span class="fp-key">ESC</span> exit'
      : '🚶 First-Person Mode — ' +
        '<span class="fp-key">WASD</span> move ' +
        '<span class="fp-key">Q</span><span class="fp-key">E</span> up/down ' +
        '<span class="fp-key">Shift</span> sprint ' +
        '<span class="fp-key">G</span> or <span class="fp-key">ESC</span> exit';
  }

  // ========================================================
  // INIT
  // ========================================================

  function init() {
    if (!getViewer() || !getFP()) { setTimeout(init, 500); return; }
    console.log('✅ Third-Person module ready (press V while in first-person)');
  }

  if (document.readyState === 'complete') init();
  else window.addEventListener('load', function() { setTimeout(init, 1500); });

  // ========================================================
  // PUBLIC API
  // ========================================================

  window.BimThirdPerson = {
    toggle: toggle,
    activate: activate,
    deactivate: deactivate,
    isActive: function() { return active; },
    setSpawn: startSpawnPicker,
    hasSpawn: function() { return spawnSet; },
    clearSpawn: function() {
      spawnSet = false;
      if (spawnMarker) {
        var viewer = getViewer();
        if (viewer) viewer.entities.remove(spawnMarker);
        spawnMarker = null;
      }
    }
  };

})();
