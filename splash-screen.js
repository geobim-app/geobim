/**
 * geoBIM.app
 * © 2026 Christof Lorenz
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// ===============================
// CESIUM BIM VIEWER - SPLASH SCREEN v3.0
// Full-screen welcome with About / Features / Shortcuts tabs
// Shows once per session before auth gate
// ===============================
'use strict';

(function() {

  var STORAGE_KEY = 'geoBIM_splashShown';
  var APP_VERSION = '2.1.0';

  // Skip if already shown this session — auth gate will show directly
  // (storage may be blocked: then the splash simply shows on every load)
  var shown = false;
  try { shown = sessionStorage.getItem(STORAGE_KEY) === '1'; } catch (e) {}
  if (shown) {
    console.log('Splash: skipped (already shown this session)');
    window._splashDismissed = true;
    return;
  }

  // Build splash DOM
  var splash = document.createElement('div');
  splash.id = 'splashScreen';
  splash.className = 'splash-screen';
  splash.innerHTML =
    '<div class="splash-content">' +

      // ── Left: logo ──
      '<div class="splash-left">' +
        '<img src="logo/logo_teal_transparent.svg" alt="geoBIM.app" class="splash-logo-img">' +
      '</div>' +

      // ── Right: tabbed content ──
      '<div class="splash-right">' +
        '<div class="splash-divider"></div>' +

        // Tab bar
        '<div class="splash-tabs">' +
          '<button class="splash-tab active" data-tab="about">About</button>' +
          '<button class="splash-tab" data-tab="features">Features</button>' +
          '<button class="splash-tab" data-tab="shortcuts">Shortcuts</button>' +
        '</div>' +

        // ── About tab ──
        '<div class="splash-tab-content active" data-tab="about">' +
          '<div class="splash-about-header">' +
            '<div class="splash-app-name">geoBIM.app Viewer</div>' +
            '<div class="splash-version">Version ' + APP_VERSION + '</div>' +
          '</div>' +
          '<p class="splash-tagline">BIM x GIS = Geospatial Intelligence</p>' +
          '<p class="splash-description">Stream massive 3D BIM and geospatial data directly in the browser. Place your IFC &amp; Revit models in their real geographic context.</p>' +

          '<div class="splash-info-grid">' +
            '<div class="splash-info-item">' +
              '<span class="splash-info-label">License</span>' +
              '<span class="splash-info-value">MPL 2.0 (Open Source)</span>' +
            '</div>' +
            '<div class="splash-info-item">' +
              '<span class="splash-info-label">Contact</span>' +
              '<span class="splash-info-value">info@geobim.app</span>' +
            '</div>' +
            '<div class="splash-info-item">' +
              '<span class="splash-info-label">Powered by</span>' +
              '<span class="splash-info-value">CesiumJS &middot; Firebase &middot; 3D Tiles</span>' +
            '</div>' +
          '</div>' +
        '</div>' +

        // ── Features tab ──
        '<div class="splash-tab-content" data-tab="features">' +
          '<div class="splash-feature-list">' +
            '<div class="splash-feature-item"><span class="splash-feature-icon">&#x1F3D7;&#xFE0F;</span><div><strong>IFC &amp; Revit Models</strong><span>Load BIM models as 3D Tiles, self-hosted or via Cesium ion</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon">&#x2601;&#xFE0F;</span><div><strong>Point Clouds</strong><span>LAS/LAZ point clouds with EDL and color modes</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon">&#x2728;</span><div><strong>3D Gaussian Splatting</strong><span>Photorealistic splat captures as native 3D Tiles, with move/scale/rotate gizmo</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon">&#x1F50D;</span><div><strong>IFC / Revit Filter</strong><span>Filter 40+ IFC classes and Revit categories (EN/DE), unlisted types via &quot;Other&quot;</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon">&#x1F4CF;</span><div><strong>Measurement Tools</strong><span>Distance, area and height measurements</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon">&#x2702;&#xFE0F;</span><div><strong>Clipping Planes</strong><span>Draw polygons to clip buildings and terrain</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon">&#x26F0;&#xFE0F;</span><div><strong>Site Analysis</strong><span>Contours, slope, aspect, cut &amp; fill, elevation profiles and LandXML export</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon">&#x1F4AC;</span><div><strong>3D Annotations</strong><span>Place comments with categories, priorities and inspection data</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon">&#x1F5FA;&#xFE0F;</span><div><strong>Layer Manager</strong><span>Basemaps incl. a Terrain (DGM) map with contours and UTM grid, terrain, imagery overlays, WMS/WMTS/WFS</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon">&#x1F4E1;</span><div><strong>IoT / SensorThings</strong><span>Live sensor data via OGC SensorThings API + MQTT</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon">&#x2600;&#xFE0F;</span><div><strong>Advanced Lighting</strong><span>Sun simulation, shadows, IBL, tone mapping</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon">&#x1F4F7;</span><div><strong>Saved Views</strong><span>Save and restore camera positions, with optional smooth fly-to transition</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon">&#x1F4CD;</span><div><strong>Asset Placement</strong><span>Move &amp; rotate 3D Tiles and GLB models in place (Transform mode, X)</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon">&#x1F6B6;</span><div><strong>Walk Mode</strong><span>First-person navigation with WASD, mouse or Xbox controller</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon">&#x1F3AE;</span><div><strong>Third-Person Mode</strong><span>Animated character with Unreal Engine-style controls</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon">&#x1F32C;&#xFE0F;</span><div><strong>WEA Shadow Analysis</strong><span>Wind turbine shadow flicker simulation</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon">&#x2194;&#xFE0F;</span><div><strong>Split View</strong><span>Side-by-side comparison of two tilesets</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon">&#x1F310;</span><div><strong>Geoid / Coordinate Tools</strong><span>EGM2008 geoid lookup, coordinate display</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon">&#x1F511;</span><div><strong>Cesium Ion Connect</strong><span>Link your own Ion account to load private assets</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon">&#x1F3AC;</span><div><strong>Post-Processing Effects</strong><span>Bloom, lens flare, vignette, color grading, Cinematic preset</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon"><i data-lucide="route"></i></span><div><strong>Alignment Section &amp; Cross-Section</strong><span>Cut along IfcAlignment axes by station, with a live 2D cross-section profile (self-hosted IFC models)</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon"><i data-lucide="file-up"></i></span><div><strong>IFC to 3D Tiles Upload</strong><span>Own IFC tiler with georeferencing (EPSG, &plusmn;0.00 height) and all property sets, no Cesium Ion needed; GLBs keep their own materials (owner and members)</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon"><i data-lucide="box"></i></span><div><strong>Rhino Plugin</strong><span>Upload from Rhino 8 straight into the viewer (geoBIM.app for Rhino)</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon"><i data-lucide="users"></i></span><div><strong>Member Areas</strong><span>Invited users upload, place and share their own models</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon"><i data-lucide="layers"></i></span><div><strong>OGC Service Presets</strong><span>59 verified WMS/WMTS/WFS services (Germany, Netherlands, Norway, international) in one click</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon"><i data-lucide="calendar-range"></i></span><div><strong>StageTwin</strong><span>Shareable 4D construction-stage view without login (/stage-twin)</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon"><i data-lucide="clapperboard"></i></span><div><strong>Scenes</strong><span>Save camera, models, terrain, base map and sun; same scene format as the desktop app</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon"><i data-lucide="share-2"></i></span><div><strong>Share Links</strong><span>Customers open a scene without an account, measure and comment; comments appear live in your viewer</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon"><i data-lucide="monitor-play"></i></span><div><strong>Demo Scenes</strong><span>Seven ready-made scenes for everyone, also without sign-in</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon"><i data-lucide="calendar-clock"></i></span><div><strong>4D Construction Schedule</strong><span>Construction schedule from the IFC (IfcTask) as an animation</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon"><i data-lucide="glasses"></i></span><div><strong>VR Mode</strong><span>WebXR in the Meta Quest browser, with movement</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon"><i data-lucide="mountain-snow"></i></span><div><strong>Open Terrain &amp; Base Maps</strong><span>Mapterhorn terrain, TopPlusOpen, basemap.de, Bavarian maps, Esri &mdash; no Cesium ion needed</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon"><i data-lucide="globe"></i></span><div><strong>ArcGIS &amp; iTwin</strong><span>Esri layers, World Elevation, I3S scene layers and Bentley iTwin iModels</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon"><i data-lucide="map"></i></span><div><strong>GIS Files</strong><span>GeoJSON, Shapefile, KML/KMZ, GPX and FlatGeobuf by drag &amp; drop</span></div></div>' +
            '<div class="splash-feature-item"><span class="splash-feature-icon"><i data-lucide="panels-top-left"></i></span><div><strong>Panel Interface</strong><span>Icon rail with floating panels (default), works on phones; classic sidebar optional</span></div></div>' +
          '</div>' +
        '</div>' +

        // ── Shortcuts tab ──
        '<div class="splash-tab-content" data-tab="shortcuts">' +
          '<div class="splash-shortcut-list">' +
            '<div class="splash-shortcut-group">Navigation</div>' +
            '<div class="splash-shortcut"><kbd>Left-click + drag</kbd><span>Pan</span></div>' +
            '<div class="splash-shortcut"><kbd>Right-click + drag</kbd><span>Zoom</span></div>' +
            '<div class="splash-shortcut"><kbd>Middle-click + drag</kbd><span>Rotate and tilt</span></div>' +
            '<div class="splash-shortcut"><kbd>Ctrl + left-click + drag</kbd><span>Rotate and tilt (trackpad)</span></div>' +
            '<div class="splash-shortcut"><kbd>Scroll</kbd><span>Zoom in/out</span></div>' +

            '<div class="splash-shortcut-group">Walk Mode</div>' +
            '<div class="splash-shortcut"><kbd>G</kbd><span>Toggle first-person mode</span></div>' +
            '<div class="splash-shortcut"><kbd>V</kbd><span>Switch to third-person view</span></div>' +
            '<div class="splash-shortcut"><kbd>T</kbd><span>Set Player Start (spawn point)</span></div>' +
            '<div class="splash-shortcut"><kbd>WASD</kbd><span>Move (walk mode)</span></div>' +
            '<div class="splash-shortcut"><kbd>Shift</kbd><span>Sprint</span></div>' +

            '<div class="splash-shortcut-group">Tools</div>' +
            '<div class="splash-shortcut"><kbd>M</kbd><span>Toggle sidebar</span></div>' +
            '<div class="splash-shortcut"><kbd>H</kbd><span>Toggle hide mode (click to hide elements)</span></div>' +
            '<div class="splash-shortcut"><kbd>Shift + H</kbd><span>Restore all hidden elements</span></div>' +
            '<div class="splash-shortcut"><kbd>I</kbd><span>Isolate selected element (Shift + I or Esc to exit)</span></div>' +
            '<div class="splash-shortcut"><kbd>C</kbd><span>Toggle comment mode</span></div>' +
            '<div class="splash-shortcut"><kbd>X</kbd><span>Transform mode (move/rotate assets, Esc to exit)</span></div>' +
            '<div class="splash-shortcut"><kbd>ESC</kbd><span>Exit current mode / close dialog</span></div>' +

            '<div class="splash-shortcut-group">Views &amp; Capture</div>' +
            '<div class="splash-shortcut"><kbd>1 – 9</kbd><span>Go to the saved view in that slot</span></div>' +
            '<div class="splash-shortcut"><kbd>F9</kbd><span>Screenshot as PNG (with logo and credits)</span></div>' +
            '<div class="splash-shortcut"><kbd>ESC</kbd><span>Stop camera flight (orbit, fly over, tour)</span></div>' +

            '<div class="splash-shortcut-group">Selection</div>' +
            '<div class="splash-shortcut"><kbd>Left-click</kbd><span>Select element (show properties)</span></div>' +
            '<div class="splash-shortcut"><kbd>Right-click</kbd><span>Place comment (in comment mode)</span></div>' +
          '</div>' +
        '</div>' +

        // ── Footer: CTA + Enter button ──
        '<div class="splash-footer">' +
          '<button id="enterDemoBtn" class="splash-button">Enter Viewer</button>' +
          '<div class="splash-cta-section">' +
            '<p class="splash-cta">Want to use your own IFC/Revit models? ' +
              '<a href="mailto:info@geobim.app" class="splash-cta-link" onclick="if(typeof plausible!==\'undefined\')plausible(\'Contact Click\')">Contact me</a></p>' +
            '<p class="splash-privacy">No tracking, no analytics &middot; <a href="/datenschutz" target="_blank" rel="noopener">Privacy policy</a></p>' +
          '</div>' +
          '<p class="splash-license">' +
            '&copy; 2026 Christof Lorenz &mdash; Open source under the <a href="https://mozilla.org/MPL/2.0/" target="_blank" rel="noopener">Mozilla Public License 2.0</a>.<br>' +
            'Project implementations and support: <a href="mailto:info@geobim.app">info@geobim.app</a>' +
          '</p>' +
        '</div>' +

      '</div>' + // splash-right
    '</div>'; // splash-content

  // Insert as first child of body
  document.body.insertBefore(splash, document.body.firstChild);
  if (window.lucide) lucide.createIcons();

  // Set global flag
  window._splashDismissed = false;

  // ── Tab switching ──
  splash.querySelectorAll('.splash-tab').forEach(function(tab) {
    tab.addEventListener('click', function() {
      var tabName = this.dataset.tab;
      splash.querySelectorAll('.splash-tab').forEach(function(t) { t.classList.remove('active'); });
      splash.querySelectorAll('.splash-tab-content').forEach(function(c) { c.classList.remove('active'); });
      this.classList.add('active');
      splash.querySelector('.splash-tab-content[data-tab="' + tabName + '"]').classList.add('active');
    });
  });

  // ── Handle dismiss ──
  var btn = document.getElementById('enterDemoBtn');
  if (btn) {
    btn.addEventListener('click', function() {
      // Track with Plausible
      if (typeof plausible !== 'undefined') {
        plausible('Enter Demo');
      }

      // Fade out
      splash.classList.add('hidden');

      // Mark as shown for this session
      try { sessionStorage.setItem(STORAGE_KEY, '1'); } catch (e) {}

      // Set global flag — auth gate will show next
      window._splashDismissed = true;

      // Remove from DOM after transition
      setTimeout(function() {
        if (splash.parentNode) {
          splash.parentNode.removeChild(splash);
        }
      }, 700);
    });
  }

  console.log('Splash screen loaded v3.0 (tabbed welcome)');

})();
