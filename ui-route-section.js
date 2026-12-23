/**
 * geoBIM.app
 * © 2026 Christof Lorenz
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// ===============================
// ROUTE UI SECTION
// Markup of the "Route" section (ui.js → createSection('route', …)). Buttons
// carry data-route actions; route-design.js handles them by event delegation
// and renders #rdList; route-search-ui.js fills #rdFinder. Cards, tabs and fields share the sa- classes of
// site-analysis-styles.css, additions are in route-styles.css.
// ===============================
'use strict';

(function() {

  function getContent() {
    return `
      <div class="modern-group rd-draw">
        <button type="button" class="modern-btn modern-btn-primary" id="rdDraw" data-route="draw" aria-pressed="false"
                title="Draw the axis of a route: right-click or tap adds tangent points, double right-click or Enter finishes, Esc cancels">
          <i data-lucide="route"></i><span>Draw route</span>
        </button>
        <button type="button" class="modern-btn modern-btn-secondary" id="rdTrace" data-route="trace" aria-pressed="false"
                title="Trace a track or a rough line: points along it become straights and curves">
          <i data-lucide="spline"></i><span>Trace track</span>
        </button>
        <button type="button" class="modern-btn modern-btn-secondary rd-find-open" id="rdFind" data-route-find="toggle" aria-expanded="false" aria-controls="rdFinder"
                title="Set a start, an end and points to pass: several routes are looked for and compared">
          <i data-lucide="waypoints"></i><span>Find routes between points</span>
        </button>
      </div>
      <div id="rdStatus" class="sa-status" role="status" aria-live="polite"></div>
      <div id="rdFinder" class="rd-finder" hidden></div>
      <div id="rdList" class="sa-site-list"></div>
      <div class="modern-hint">Concept study, not for construction. Routes are saved with a scene.</div>
    `;
  }

  window.GEOBIM_ROUTE_UI = {
    getContent: getContent
  };

})();
