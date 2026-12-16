/**
 * geoBIM.app
 * © 2026 Christof Lorenz
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// ===============================
// CESIUM BIM VIEWER - IBL MODULE v1.6
// Image-Based Lighting (diffuse + specular) from the environment
// Independent from dynamic lighting (lighting.js)
// ===============================
'use strict';

(function(BimViewer) {

  const STORAGE_KEY = 'geoBIM_settings_ibl';

  // === DYNAMIC MODE ===
  // Cesium's environmentMapManager renders the sky and atmosphere around the
  // model and derives both the specular reflections and the diffuse light
  // (spherical harmonics) from it, so both follow sun position and time of day.
  // Up to v1.4 a fixed set of dim spherical harmonics replaced that diffuse
  // light; together with factors 0.35 / 0.25 it left almost no image-based
  // light — models looked as flat as with IBL off.

  // Since v1.6 the factors are 0.6 / 0.7 with the sun at 3.0 (core.js
  // defaultSunIntensity): at 1.0 / 1.0 with the sun at 1.0 the bluish sky light
  // outweighed the sun and BIM models looked dark blue-grey.

  // Earlier defaults (v1.4: 0.35 / 0.25, v1.5: 1.0 / 1.0); a saved state with
  // exactly one of these pairs is not a choice
  const OLD_DEFAULTS = [[0.35, 0.25], [1.0, 1.0]];
  const DEFAULT_DIFFUSE = 0.6;
  const DEFAULT_SPECULAR = 0.7;

  // === STATIC KTX2 MODE ===
  // Uses a pre-baked KTX2 cubemap for consistent outdoor lighting.
  // Kiara 6 Afternoon — warm, natural outdoor environment.
  const STATIC_KTX2_URL = 'https://cesium.com/public/SandcastleSampleData/kiara_6_afternoon_2k_ibl.ktx2';
  const STATIC_SPHERICAL_HARMONICS = [
    new Cesium.Cartesian3(1.234, 1.130, 0.994),
    new Cesium.Cartesian3(0.130, 0.212, 0.288),
    new Cesium.Cartesian3(0.260, 0.274, 0.265),
    new Cesium.Cartesian3(0.081, 0.120, 0.156),
    new Cesium.Cartesian3(0.096, 0.085, 0.042),
    new Cesium.Cartesian3(0.054, 0.082, 0.109),
    new Cesium.Cartesian3(-0.008, -0.010, -0.013),
    new Cesium.Cartesian3(0.034, 0.029, 0.017),
    new Cesium.Cartesian3(0.050, 0.044, 0.016),
  ];

  // ===============================
  // STATE
  // ===============================

  BimViewer.ibl = {
    enabled: true,
    mode: 'dynamic',  // 'dynamic' | 'static'
    diffuse: DEFAULT_DIFFUSE,
    specular: DEFAULT_SPECULAR
  };

  // ===============================
  // INIT
  // ===============================

  BimViewer.initIBL = function() {
    // Load persisted state
    try {
      var saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        var parsed = JSON.parse(saved);
        if (typeof parsed.enabled === 'boolean') this.ibl.enabled = parsed.enabled;
        if (parsed.mode === 'dynamic' || parsed.mode === 'static') this.ibl.mode = parsed.mode;
        var oldDefaults = OLD_DEFAULTS.some(function(d) {
          return parsed.diffuse === d[0] && parsed.specular === d[1];
        });
        if (!oldDefaults) {
          if (typeof parsed.diffuse === 'number') this.ibl.diffuse = parsed.diffuse;
          if (typeof parsed.specular === 'number') this.ibl.specular = parsed.specular;
        }
      }
    } catch (e) {
      console.warn('⚠️ IBL: Could not load saved state:', e.message);
    }

    // Apply to all currently loaded tilesets
    this.applyIBLToAll();

    console.log('✅ IBL module initialized (enabled:', this.ibl.enabled,
      ', diffuse:', this.ibl.diffuse, ', specular:', this.ibl.specular, ')');
  };

  // ===============================
  // APPLY TO INDIVIDUAL TILESET
  // ===============================

  // Fix environmentMapManager position from tileset bounding sphere
  function fixEnvMapPosition(tileset) {
    var emm = tileset.environmentMapManager;
    if (!emm) return;

    // Use tileset bounding sphere center if available and valid (not at Earth center)
    var center = tileset.boundingSphere && tileset.boundingSphere.center;
    var isValid = center &&
      (Math.abs(center.x) > 1 || Math.abs(center.y) > 1 || Math.abs(center.z) > 1);

    if (isValid) {
      emm.position = center;
      console.log('✅ EnvMap position set to: tileset boundingSphere center', center);
    } else {
      // Fallback: use camera position (viewer is where the user is looking)
      var viewer = BimViewer.viewer;
      if (viewer) {
        emm.position = viewer.camera.positionWC.clone();
        console.log('✅ EnvMap position set to: camera position (fallback)', emm.position);
      }
    }

    emm.enabled = true;
    if (BimViewer.viewer) BimViewer.viewer.scene.requestRender();
  }

  // Check if a tileset is a Google Photorealistic 3D Tiles instance
  function isGoogle3DTiles(tileset) {
    return BimViewer.googleTiles &&
      (tileset === BimViewer.googleTiles.tileset || tileset === BimViewer.googleTiles.leftTileset);
  }

  BimViewer.applyIBLToTileset = function(tileset) {
    if (!tileset) return;

    try {
      var ibl = tileset.imageBasedLighting;
      if (!ibl) return;

      // Google 3D Tiles don't support custom specularEnvironmentMaps — only adjust SH + factor
      var isGoogle = isGoogle3DTiles(tileset);

      if (!this.ibl.enabled) {
        // IBL off: no image-based light, sun only. Up to v1.4 "off" meant Cesium's
        // defaults (factor 1, 1), which looked brighter than "on".
        if (tileset.environmentMapManager) tileset.environmentMapManager.enabled = true;
        ibl.sphericalHarmonicCoefficients = undefined;
        // NOTE: Do NOT set specularEnvironmentMaps = undefined — causes CesiumJS 1.134
        // crash (maximumMipmapLevel read on undefined texture). Leave it for envMapManager.
        ibl.imageBasedLightingFactor = new Cesium.Cartesian2(0.0, 0.0);
        return;
      }

      if (this.ibl.mode === 'static' && !isGoogle) {
        // Static KTX2 cubemap — only for user-loaded tilesets, not Google 3D Tiles
        if (tileset.environmentMapManager) tileset.environmentMapManager.enabled = false;
        ibl.specularEnvironmentMaps = STATIC_KTX2_URL;
        ibl.sphericalHarmonicCoefficients = STATIC_SPHERICAL_HARMONICS;
      } else {
        // Dynamic — Cesium's real-time environment map for reflections and, with
        // no coefficients of our own, for the diffuse light too
        // Also used for Google 3D Tiles regardless of mode setting
        fixEnvMapPosition(tileset);
        // NOTE: Do NOT clear specularEnvironmentMaps — envMapManager provides its own.
        // Setting to undefined crashes CesiumJS 1.134 (maximumMipmapLevel on undefined).
        ibl.sphericalHarmonicCoefficients = undefined;
      }

      ibl.imageBasedLightingFactor = new Cesium.Cartesian2(
        this.ibl.diffuse, this.ibl.specular
      );
    } catch (e) {
      // Read-only tileset — ignore silently
    }
  };

  // ===============================
  // APPLY TO GLB MODELS (Cesium.Model)
  // ===============================

  // GLBs with their own PBR materials (e.g. polished steel from the Rhino plugin)
  // reflect the static KTX2 HDRI at full strength, so a mirror stays a mirror —
  // Cesium's dynamic environment map only holds sky and ground colour. Their
  // metallic/roughness decides how much they reflect. GLBs with the concrete
  // shader follow the tileset settings.
  BimViewer.applyIBLToModel = function(asset) {
    var model = asset && asset.model;
    if (!model || asset.isPointCloud) return;
    try {
      var ibl = model.imageBasedLighting;
      if (!ibl) return;
      var mirror = !!asset.ownMaterials && !asset.pbrEnabled;

      if (!this.ibl.enabled) {
        // IBL off: sun only, as for tilesets
        if (model.environmentMapManager) model.environmentMapManager.enabled = true;
        ibl.sphericalHarmonicCoefficients = undefined;
        ibl.imageBasedLightingFactor = new Cesium.Cartesian2(0.0, 0.0);
        return;
      }

      if (mirror || this.ibl.mode === 'static') {
        if (model.environmentMapManager) model.environmentMapManager.enabled = false;
        ibl.specularEnvironmentMaps = STATIC_KTX2_URL;
        ibl.sphericalHarmonicCoefficients = STATIC_SPHERICAL_HARMONICS;
      } else {
        if (model.environmentMapManager) model.environmentMapManager.enabled = true;
        ibl.sphericalHarmonicCoefficients = undefined;
      }

      ibl.imageBasedLightingFactor = new Cesium.Cartesian2(
        mirror ? 1.0 : this.ibl.diffuse, mirror ? 1.0 : this.ibl.specular
      );
      if (this.viewer) this.viewer.scene.requestRender();
    } catch (e) {
      console.warn('⚠️ IBL: could not apply to GLB model:', e.message);
    }
  };

  // ===============================
  // APPLY TO ALL TILESETS AND GLB MODELS
  // ===============================

  BimViewer.applyIBLToAll = function() {
    // loadedAssets (Map)
    if (this.loadedAssets) {
      this.loadedAssets.forEach(function(asset) {
        if (asset.tileset) {
          BimViewer.applyIBLToTileset(asset.tileset);
        } else if (asset.isGLB && asset.model) {
          BimViewer.applyIBLToModel(asset);
        }
      });
    }

    // Scene primitives (OSM Buildings, Google 3D Tiles, etc.)
    if (this.viewer && this.viewer.scene) {
      var primitives = this.viewer.scene.primitives;
      for (var i = 0; i < primitives.length; i++) {
        var prim = primitives.get(i);
        if (prim instanceof Cesium.Cesium3DTileset) {
          this.applyIBLToTileset(prim);
        }
      }
    }
  };

  // ===============================
  // SETTERS (with persist + apply)
  // ===============================

  BimViewer.saveIBLState = function() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.ibl));
    } catch (e) {
      // Storage full or unavailable
    }
  };

  BimViewer.setIBLEnabled = function(enabled) {
    this.ibl.enabled = enabled;
    this.saveIBLState();
    this.applyIBLToAll();
  };

  BimViewer.setIBLMode = function(mode) {
    if (mode !== 'dynamic' && mode !== 'static') return;
    this.ibl.mode = mode;
    this.saveIBLState();
    this.applyIBLToAll();

    // Update UI toggle button
    var btn = document.getElementById('toggleIBLMode');
    if (btn) {
      var label = btn.querySelector('span:last-child');
      if (label) label.textContent = mode === 'dynamic' ? 'Dynamic' : 'Static KTX2';
      btn.classList.toggle('active', mode === 'static');
    }
  };

  BimViewer.setIBLDiffuse = function(val) {
    this.ibl.diffuse = val;
    this.saveIBLState();
    this.applyIBLToAll();
  };

  BimViewer.setIBLSpecular = function(val) {
    this.ibl.specular = val;
    this.saveIBLState();
    this.applyIBLToAll();
  };

  console.log('IBL module loaded v1.6 (environment map light)');

})(window.BimViewer = window.BimViewer || {});
