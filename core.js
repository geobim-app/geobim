/**
 * geoBIM.app
 * © 2026 Christof Lorenz
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// ===============================
// CESIUM BIM VIEWER - CORE MODULE (v3.3.2 - Dynamic Ion Token)
// Main viewer initialization and asset management
// Version: 3.3.2 - Ion Token now comes from auth.js (user input)
// ===============================
'use strict';

console.log('🔧 Loading core.js v3.3.2 - Dynamic Ion Token');

// ===============================
// CONFIGURATION
// ===============================
const CONFIG = {
  cesium: {
    // ✅ REMOVED: Hardcoded ION_TOKEN - now comes from auth.js via user input
    // Token is set dynamically in init() via BimAuth.getIonToken()
    IMAGERY_ASSET_ID: 3830182,
    GOOGLE_3D_TILES_ASSET_ID: 2275207,
    OSM_BUILDINGS_ASSET_ID: 96188
  },
  
  camera: {
    DEFAULT_POSITION: {
      longitude: 10.9544,
      latitude: 50.7323,
      height: 10000000,
      heading: 0,
      pitch: -89
    }
  },
  
  // Preset keys read by applyPerformanceSettings / applySettingsToTileset:
  // - cacheBytes / maximumCacheOverflowBytes: tile cache per tileset (Cesium3DTileset).
  //   When a view needs more than both together, Cesium lowers the detail on its own.
  // - shadowSize: shadow map size per cascade (Cesium clamps it to the GPU limit).
  // - maxPixelRatio: render pixels per CSS pixel, never above devicePixelRatio;
  //   supersampling multiplies devicePixelRatio first (render-resolution.js).
  // - ssao*: ambient occlusion uniforms of the CesiumJS 1.124+ algorithm
  //   (intensity, bias, lengthCap, directionCount, stepCount).
  performance: {
    // Preset at start (index.html): Balanced, Performance on phones and tablets
    // (BimViewer.startPresetKey)
    startPreset: 'BALANCED',
    startPresetMobile: 'PERFORMANCE',
    presets: {
      PERFORMANCE: {
        name: 'Performance',
        screenSpaceError: 8,
        cacheBytes: 512 * 1024 * 1024,
        maximumCacheOverflowBytes: 512 * 1024 * 1024,
        shadowSize: 2048,
        maxPixelRatio: 1.0,
        enableSSAO: false,
        enableShadows: false,
        enableFXAA: true,
        enableMSAA: false,
        enableHDR: false,
        enableAtmosphere: true,
        enableLighting: true,
        skipLevelOfDetail: false,
        cullRequestsWhileMoving: true,
        preloadWhenHidden: false,
        preloadFlightDestinations: false,
        dynamicScreenSpaceError: false,
        shadowMaxDistance: 500.0
      },

      BALANCED: {
        name: 'Balanced',
        screenSpaceError: 3,
        cacheBytes: 1024 * 1024 * 1024,
        maximumCacheOverflowBytes: 512 * 1024 * 1024,
        // 2048: 4096 cost about 15 % frame rate while turning fast over a city
        // (1920 × 1080, RTX 2060: median 45 instead of 53 fps); Quality has 4096
        shadowSize: 2048,
        maxPixelRatio: 1.5,
        // No ambient occlusion: HBAO costs about a third of the frame rate at
        // 1920 × 1080 over a city (RTX 2060, MSAA 4×: ~50 → ~32 fps, also with 4
        // directions / 16 steps); it stays in Quality and up. The AO start values
        // below (scene setup) apply when it is switched on by hand.
        enableSSAO: false,
        ssaoIntensity: 8.8,
        ssaoBias: 0.26,
        ssaoLengthCap: 0.07,
        ssaoDirectionCount: 4,
        ssaoStepCount: 16,
        enableShadows: true,
        // MSAA from Balanced on: smooth edges on thin BIM geometry without FXAA's blur
        enableFXAA: false,
        enableMSAA: true,
        enableHDR: true,
        enableAtmosphere: true,
        enableLighting: true,
        skipLevelOfDetail: false,
        cullRequestsWhileMoving: false,
        preloadWhenHidden: true,
        preloadFlightDestinations: false,
        dynamicScreenSpaceError: true,
        shadowMaxDistance: 1000.0
      },

      QUALITY: {
        name: 'Quality',
        screenSpaceError: 1.5,
        cacheBytes: 1536 * 1024 * 1024,
        maximumCacheOverflowBytes: 1024 * 1024 * 1024,
        shadowSize: 4096,
        maxPixelRatio: 2.0,
        enableSSAO: true,
        enableShadows: true,
        enableFXAA: false,
        enableMSAA: true,
        enableHDR: true,
        enableAtmosphere: true,
        enableLighting: true,
        skipLevelOfDetail: false,
        cullRequestsWhileMoving: false,
        preloadWhenHidden: true,
        preloadFlightDestinations: true,
        dynamicScreenSpaceError: true,
        ssaoIntensity: 8.8,
        ssaoBias: 0.26,
        ssaoLengthCap: 0.07,
        ssaoDirectionCount: 8,
        ssaoStepCount: 32,
        shadowMaxDistance: 2000.0
      },

      ULTRA: {
        name: 'Ultra',
        screenSpaceError: 1.0,
        cacheBytes: 2048 * 1024 * 1024,
        maximumCacheOverflowBytes: 1024 * 1024 * 1024,
        shadowSize: 4096,
        maxPixelRatio: 2.0,
        enableSSAO: true,
        enableShadows: true,
        enableFXAA: false,
        enableMSAA: true,
        enableHDR: true,
        enableAtmosphere: true,
        enableLighting: true,
        skipLevelOfDetail: false,
        cullRequestsWhileMoving: false,
        preloadWhenHidden: true,
        preloadFlightDestinations: true,
        dynamicScreenSpaceError: true,
        ssaoIntensity: 8.8,
        ssaoBias: 0.24,
        ssaoLengthCap: 0.07,
        ssaoDirectionCount: 16,
        ssaoStepCount: 32,
        shadowMaxDistance: 2000.0
      },
      CINEMATIC: {
        name: 'Cinematic',
        screenSpaceError: 1.0,
        cacheBytes: 2048 * 1024 * 1024,
        maximumCacheOverflowBytes: 1024 * 1024 * 1024,
        shadowSize: 4096,
        maxPixelRatio: 3.0,
        supersampling: 1.5,
        enableSSAO: true,
        enableShadows: true,
        enableFXAA: false,
        enableMSAA: true,
        enableHDR: true,
        enableAtmosphere: true,
        enableLighting: true,
        skipLevelOfDetail: false,
        cullRequestsWhileMoving: false,
        preloadWhenHidden: true,
        preloadFlightDestinations: true,
        dynamicScreenSpaceError: true,
        ssaoIntensity: 8.8,
        ssaoBias: 0.24,
        ssaoLengthCap: 0.07,
        ssaoDirectionCount: 16,
        ssaoStepCount: 32,
        shadowMaxDistance: 2000.0,
        enableCinematicPostFX: true
      }
    }
  }
};

// ===============================
// IFC ENTITY DEFINITIONS
// ===============================
const IFC_ENTITIES = [
  { entity: 'IfcWall', displayName: 'Wall', color: '#B0B0B0', category: 'structure' },
  { entity: 'IfcWallStandardCase', displayName: 'Standard Wall', color: '#A0A0A0', category: 'structure' },
  { entity: 'IfcColumn', displayName: 'Column', color: '#808080', category: 'structure' },
  { entity: 'IfcBeam', displayName: 'Beam', color: '#696969', category: 'structure' },
  { entity: 'IfcSlab', displayName: 'Slab', color: '#C0C0C0', category: 'structure' },
  { entity: 'IfcRoof', displayName: 'Roof', color: '#8B4513', category: 'structure' },
  { entity: 'IfcFooting', displayName: 'Footing', color: '#654321', category: 'structure' },
  { entity: 'IfcPile', displayName: 'Pile', color: '#5C4033', category: 'structure' },
  { entity: 'IfcBearing', displayName: 'Bearing', color: '#4A4A4A', category: 'structure' },
  { entity: 'IfcReinforcingBar', displayName: 'Reinforcing Bar', color: '#8B0000', category: 'structure' },
  { entity: 'IfcDoor', displayName: 'Door', color: '#DEB887', category: 'interior' },
  { entity: 'IfcWindow', displayName: 'Window', color: '#87CEEB', category: 'interior' },
  { entity: 'IfcStair', displayName: 'Stair', color: '#D2691E', category: 'interior' },
  { entity: 'IfcStairFlight', displayName: 'Stair Flight', color: '#C46210', category: 'interior' },
  { entity: 'IfcRailing', displayName: 'Railing', color: '#A9A9A9', category: 'interior' },
  { entity: 'IfcRamp', displayName: 'Ramp', color: '#CD853F', category: 'interior' },
  { entity: 'IfcCurtainWall', displayName: 'Curtain Wall', color: '#B0E0E6', category: 'interior' },
  { entity: 'IfcPlate', displayName: 'Plate', color: '#D3D3D3', category: 'interior' },
  { entity: 'IfcCovering', displayName: 'Covering', color: '#F5DEB3', category: 'interior' },
  { entity: 'IfcPipeSegment', displayName: 'Pipe Segment', color: '#4169E1', category: 'mep' },
  { entity: 'IfcPipeFitting', displayName: 'Pipe Fitting', color: '#1E90FF', category: 'mep' },
  { entity: 'IfcDuctSegment', displayName: 'Duct Segment', color: '#87CEFA', category: 'mep' },
  { entity: 'IfcDuctFitting', displayName: 'Duct Fitting', color: '#00BFFF', category: 'mep' },
  { entity: 'IfcFlowTerminal', displayName: 'Flow Terminal', color: '#ADD8E6', category: 'mep' },
  { entity: 'IfcAirTerminal', displayName: 'Air Terminal', color: '#B0C4DE', category: 'mep' },
  { entity: 'IfcSanitaryTerminal', displayName: 'Sanitary Terminal', color: '#5F9EA0', category: 'mep' },
  { entity: 'IfcWasteTerminal', displayName: 'Waste Terminal', color: '#708090', category: 'mep' },
  { entity: 'IfcEnergyConversionDevice', displayName: 'Energy Conversion Device', color: '#20B2AA', category: 'mep' },
  { entity: 'IfcAlarm', displayName: 'Alarm', color: '#FF6347', category: 'mep' },
  { entity: 'IfcCableSegment', displayName: 'Cable Segment', color: '#FFD700', category: 'mep' },
  { entity: 'IfcCableCarrierSegment', displayName: 'Cable Carrier', color: '#FFA500', category: 'mep' },
  { entity: 'IfcLightFixture', displayName: 'Light Fixture', color: '#FFFF00', category: 'mep' },
  { entity: 'IfcSpace', displayName: 'Space', color: '#E0E0E0', category: 'building' },
  { entity: 'IfcBuildingStorey', displayName: 'Building Storey', color: '#D3D3D3', category: 'building' },
  { entity: 'IfcBuilding', displayName: 'Building', color: '#C0C0C0', category: 'building' },
  { entity: 'IfcSite', displayName: 'Site', color: '#90EE90', category: 'building' },
  { entity: 'IfcFurnishingElement', displayName: 'Furnishing Element', color: '#8B4513', category: 'other' },
  { entity: 'IfcFurniture', displayName: 'Furniture', color: '#A0522D', category: 'other' },
  { entity: 'IfcBuildingElementProxy', displayName: 'Proxy Element', color: '#A9A9A9', category: 'other' },
  { entity: 'IfcMember', displayName: 'Member', color: '#778899', category: 'other' },
  { entity: 'IfcOpeningElement', displayName: 'Opening', color: '#FFFFFF', category: 'other' },
  { entity: 'IfcDiscreteAccessory', displayName: 'Discrete Accessory', color: '#696969', category: 'other' },
  // Catch-all: every className not listed above (keeps unknown types visible)
  { entity: '__unlisted__', displayName: 'Other (not listed)', color: '#FFFFFF', category: 'other' }
];

// Pseudo-entry in IFC_ENTITIES / REVIT_CATEGORIES that stands for all values
// not listed explicitly. Never compared against tile properties directly.
const FILTER_UNLISTED = '__unlisted__';

console.log('✅ Config and IFC_ENTITIES loaded');

// ===============================
// REVIT CATEGORY DEFINITIONS (English)
// ===============================
const REVIT_CATEGORIES = [
  // Structure
  { category: 'Walls', displayName: 'Walls', color: '#B0B0B0', group: 'structure' },
  { category: 'Structural Walls', displayName: 'Structural Walls', color: '#A0A0A0', group: 'structure' },
  { category: 'Structural Columns', displayName: 'Structural Columns', color: '#808080', group: 'structure' },
  { category: 'Structural Framing', displayName: 'Structural Framing', color: '#696969', group: 'structure' },
  { category: 'Structural Foundations', displayName: 'Foundations', color: '#654321', group: 'structure' },
  { category: 'Structural Rebar', displayName: 'Structural Rebar', color: '#8B0000', group: 'structure' },
  { category: 'Structural Fabric Reinforcement', displayName: 'Fabric Reinforcement', color: '#A52A2A', group: 'structure' },
  { category: 'Floors', displayName: 'Floors', color: '#C0C0C0', group: 'structure' },
  { category: 'Roofs', displayName: 'Roofs', color: '#8B4513', group: 'structure' },
  { category: 'Roof Soffits', displayName: 'Roof Soffits', color: '#A0522D', group: 'structure' },
  { category: 'Gutters', displayName: 'Gutters', color: '#6B8E23', group: 'structure' },
  { category: 'Fascias', displayName: 'Fascias', color: '#8FBC8F', group: 'structure' },
  { category: 'Columns', displayName: 'Columns', color: '#707070', group: 'structure' },
  // Interior
  { category: 'Doors', displayName: 'Doors', color: '#DEB887', group: 'interior' },
  { category: 'Windows', displayName: 'Windows', color: '#87CEEB', group: 'interior' },
  { category: 'Stairs', displayName: 'Stairs', color: '#D2691E', group: 'interior' },
  { category: 'Railings', displayName: 'Railings', color: '#A9A9A9', group: 'interior' },
  { category: 'Ramps', displayName: 'Ramps', color: '#CD853F', group: 'interior' },
  { category: 'Curtain Walls', displayName: 'Curtain Walls', color: '#B0E0E6', group: 'interior' },
  { category: 'Curtain Panels', displayName: 'Curtain Panels', color: '#ADD8E6', group: 'interior' },
  { category: 'Curtain Wall Mullions', displayName: 'Curtain Wall Mullions', color: '#7B9BA6', group: 'interior' },
  { category: 'Ceilings', displayName: 'Ceilings', color: '#F5F5DC', group: 'interior' },
  // MEP
  { category: 'Pipes', displayName: 'Pipes', color: '#4169E1', group: 'mep' },
  { category: 'Pipe Fittings', displayName: 'Pipe Fittings', color: '#1E90FF', group: 'mep' },
  { category: 'Ducts', displayName: 'Ducts', color: '#87CEFA', group: 'mep' },
  { category: 'Duct Fittings', displayName: 'Duct Fittings', color: '#00BFFF', group: 'mep' },
  { category: 'Cable Trays', displayName: 'Cable Trays', color: '#FFD700', group: 'mep' },
  { category: 'Conduits', displayName: 'Conduits', color: '#FFA500', group: 'mep' },
  { category: 'Lighting Fixtures', displayName: 'Lighting Fixtures', color: '#FFFF00', group: 'mep' },
  { category: 'Mechanical Equipment', displayName: 'Mechanical Equipment', color: '#20B2AA', group: 'mep' },
  { category: 'Plumbing Fixtures', displayName: 'Plumbing Fixtures', color: '#5F9EA0', group: 'mep' },
  { category: 'Sprinklers', displayName: 'Sprinklers', color: '#FF6347', group: 'mep' },
  { category: 'Electrical Equipment', displayName: 'Electrical Equipment', color: '#FFD700', group: 'mep' },
  // Other
  { category: 'Furniture', displayName: 'Furniture', color: '#8B4513', group: 'other' },
  { category: 'Casework', displayName: 'Casework', color: '#A0522D', group: 'other' },
  { category: 'Generic Models', displayName: 'Generic Models', color: '#A9A9A9', group: 'other' },
  { category: 'Specialty Equipment', displayName: 'Specialty Equipment', color: '#778899', group: 'other' },
  { category: 'Rooms', displayName: 'Rooms', color: '#E0E0E0', group: 'other' },
  { category: 'Topography', displayName: 'Topography', color: '#90EE90', group: 'other' },
  { category: 'Parking', displayName: 'Parking', color: '#808080', group: 'other' },
  { category: 'Planting', displayName: 'Planting', color: '#228B22', group: 'other' },
  { category: 'Parts', displayName: 'Parts', color: '#B8860B', group: 'other' },
  { category: 'Entourage', displayName: 'Entourage', color: '#9ACD32', group: 'other' },
  // Catch-all: every categoryName not listed above (or in CATEGORY_DE_TO_EN)
  { category: '__unlisted__', displayName: 'Other (not listed)', color: '#FFFFFF', group: 'other' }
];

// German to English category mapping
const CATEGORY_DE_TO_EN = {
  // Structure
  'Wände': 'Walls',
  'Tragende Wände': 'Structural Walls',
  'Tragwerksstützen': 'Structural Columns',
  'Skelettbau': 'Structural Framing',
  'Tragwerksfundamente': 'Structural Foundations',
  'Fundamente': 'Structural Foundations',
  'Bewehrung': 'Structural Rebar',
  'Bewehrung - Matten': 'Structural Fabric Reinforcement',
  'Traufen': 'Fascias',
  'Dachuntersichten': 'Roof Soffits',
  'Rinnen': 'Gutters',
  'Geschossdecken': 'Floors',
  'Dächer': 'Roofs',
  'Stützen': 'Columns',
  // Interior
  'Türen': 'Doors',
  'Fenster': 'Windows',
  'Treppen': 'Stairs',
  'Geländer': 'Railings',
  'Rampen': 'Ramps',
  'Vorhangfassaden': 'Curtain Walls',
  'Vorhangfassadenpaneele': 'Curtain Panels',
  'Fassadenelemente': 'Curtain Panels',
  'Fassadenpfosten': 'Curtain Wall Mullions',
  'Decken': 'Ceilings',
  'Böden': 'Floors',
  // MEP
  'Rohre': 'Pipes',
  'Rohrformteile': 'Pipe Fittings',
  'Luftkanäle': 'Ducts',
  'Luftkanalformteile': 'Duct Fittings',
  'Kabeltrassen': 'Cable Trays',
  'Kabelkanäle': 'Conduits',
  'Beleuchtungskörper': 'Lighting Fixtures',
  'Leuchten': 'Lighting Fixtures',
  'HLS-Bauteile': 'Mechanical Equipment',
  'Sanitärinstallationen': 'Plumbing Fixtures',
  'Sprinkler': 'Sprinklers',
  'Elektroinstallationen': 'Electrical Equipment',
  'Elektrische Ausstattung': 'Electrical Equipment',
  // Other
  'Möbel': 'Furniture',
  'Einbauteile': 'Casework',
  'Schreinerarbeiten': 'Casework',
  'Allgemeine Modelle': 'Generic Models',
  'Allgemeines Modell': 'Generic Models',
  'Spezialausstattung': 'Specialty Equipment',
  'Sonderausstattung': 'Specialty Equipment',
  'Räume': 'Rooms',
  'Topografie': 'Topography',
  'Parkplätze': 'Parking',
  'Parkplatz': 'Parking',
  'Bepflanzung': 'Planting',
  'Teile': 'Parts',
  'Umgebung': 'Entourage'
};

// Helper function to map German category to English
function mapCategoryToEnglish(category) {
  return CATEGORY_DE_TO_EN[category] || category;
}

console.log('✅ REVIT_CATEGORIES (English) loaded with German mapping');

// ===============================
// MAIN BIM VIEWER OBJECT
// ===============================
const BimViewer = {
  viewer: null,
  availableAssets: [],
  loadedAssets: new Map(),
  nextAssetId: 1,
  firstAssetLoaded: false,
  
  terrain: {
    worldTerrain: null,
    ellipsoid: null,
    current: 'worldTerrain'
  },
  
  googleTiles: {
    tileset: null,
    enabled: false,
    isLoading: false,
    savedBasemapId: null,       // stores basemap ID before Google Tiles removes imagery
    savedTerrainProvider: null, // stores terrain provider before swap to ellipsoid
    activePreset: 'performance' // current quality preset: performance | balanced | quality
  },

  // Google 3D Tiles quality presets
  // skipLevelOfDetail MUST be false — causes holes/seams/stretched textures
  // dynamicScreenSpaceErrorFactor 24.0 = new CesiumJS default (was 4.0)
  // backFaceCulling false — Google tiles have inconsistent face winding
  googleTilesPresets: {
    performance: {
      name: 'Performance',
      maximumScreenSpaceError: 16,
      skipLevelOfDetail: false,
      backFaceCulling: false,
      preferLeaves: false,
      cullRequestsWhileMovingMultiplier: 60,
      foveatedConeSize: 0.2,
      dynamicScreenSpaceErrorFactor: 24.0,
      dynamicScreenSpaceErrorDensity: 0.0002,
      cacheBytes: 536870912,
      maximumCacheOverflowBytes: 536870912
    },
    balanced: {
      name: 'Balanced',
      maximumScreenSpaceError: 12,
      skipLevelOfDetail: false,
      backFaceCulling: false,
      preferLeaves: false,
      cullRequestsWhileMovingMultiplier: 30,
      foveatedConeSize: 0.25,
      dynamicScreenSpaceErrorFactor: 24.0,
      dynamicScreenSpaceErrorDensity: 0.0002,
      cacheBytes: 1073741824,
      maximumCacheOverflowBytes: 1073741824
    },
    quality: {
      name: 'Quality',
      maximumScreenSpaceError: 8,
      skipLevelOfDetail: false,
      backFaceCulling: false,
      preferLeaves: false,
      cullRequestsWhileMovingMultiplier: 10,
      foveatedConeSize: 0.3,
      dynamicScreenSpaceErrorFactor: 12.0,
      dynamicScreenSpaceErrorDensity: 0.0002,
      cacheBytes: 1572864000,
      maximumCacheOverflowBytes: 1073741824
    }
  },
  
  osmBuildings: {
    tileset: null,
    enabled: false,   // nothing loaded yet; toggleOSMBuildings() loads on first use
    isLoading: false
  },
  
  drawing: {
    active: false,
    positions: [],
    polygon: null,
    visible: true,
    clipBoth: false
  },
  
  savedViews: new Map(),
  nextViewSlot: 1,
  
  ifcFilter: {
    enabledEntities: new Set(),
    allEntities: new Set()
  },

  revitFilter: {
    enabledCategories: new Set(),
    allCategories: new Set()
  },

  performance: {
    fps: 0,
    lastFrameTime: 0
  },
  
  selectedFeature: undefined,
  selectedOriginalColor: new Cesium.Color(),

  // Silhouette
  silhouette: {
    enabled: false,
    stage: null,
    color: Cesium.Color.YELLOW,
    strength: 0.025
  },
  
  globeTransparency: {
    enabled: false,
    currentAlpha: 1.0
  },
  
  undergroundMode: {
    enabled: false
  },

  splitMode: false,

  async init() {
    console.log('🚀 Initializing BIM Viewer v3.3.2 (Dynamic Ion Token)...');
    
    try {
      // ✅ NEW: Get Ion Token from auth.js (user input)
      const ionToken = BimAuth.getIonToken();
      
      if (!ionToken) {
        console.error('❌ No Cesium Ion Token available!');
        this.updateStatus('No Ion Token - please login and enter token', 'error');
        return;
      }
      
      Cesium.Ion.defaultAccessToken = ionToken;
      console.log('✅ Ion Token applied from user input');
      
      // Guests get no Cesium ion content: Mapterhorn replaces World Terrain
      // once LayerManager is up (guest-no-ion.js)
      const noIon = typeof BimGuest !== 'undefined' && BimGuest.active();
      console.log(noIon ? '🌍 Guest: terrain from Mapterhorn (no Cesium ion)' : '🌍 Loading Cesium World Terrain...');
      
      this.viewer = new Cesium.Viewer('cesiumContainer', {
        // Vertex normals for relief shading under globe lighting, water mask for
        // water reflections — lighting.js reloaded World Terrain with both only
        // when Dynamic Lighting was switched on
        terrain: noIon ? undefined : Cesium.Terrain.fromWorldTerrain({
          requestVertexNormals: true,
          requestWaterMask: true
        }),
        baseLayer: false,   // LayerManager handles basemap
        baseLayerPicker: false,
        geocoder: true,
        homeButton: true,
        sceneModePicker: false,
        navigationHelpButton: false,
        animation: false,
        timeline: true,  // Keep for shadow simulation
        fullscreenButton: true,
        vrButton: false,
        infoBox: false,
        selectionIndicator: false,
        shadows: true,
        shouldAnimate: true,
        sceneMode: Cesium.SceneMode.SCENE3D,
        mapProjection: new Cesium.WebMercatorProjection(),
        // Star textures from the same release as Cesium.js (index.html), so a
        // Cesium update needs no second version number here
        skyBox: new Cesium.SkyBox({
          sources: {
            positiveX: Cesium.buildModuleUrl('Assets/Textures/SkyBox/tycho2t3_80_px.jpg'),
            negativeX: Cesium.buildModuleUrl('Assets/Textures/SkyBox/tycho2t3_80_mx.jpg'),
            positiveY: Cesium.buildModuleUrl('Assets/Textures/SkyBox/tycho2t3_80_py.jpg'),
            negativeY: Cesium.buildModuleUrl('Assets/Textures/SkyBox/tycho2t3_80_my.jpg'),
            positiveZ: Cesium.buildModuleUrl('Assets/Textures/SkyBox/tycho2t3_80_pz.jpg'),
            negativeZ: Cesium.buildModuleUrl('Assets/Textures/SkyBox/tycho2t3_80_mz.jpg')
          }
        }),
        msaaSamples: 4,
        requestRenderMode: false,
        maximumRenderTimeChange: Infinity,
        contextOptions: { webgl: { preserveDrawingBuffer: true } }
      });
      
      console.log('✅ Viewer created with World Terrain');

      // Geocoder must use the default (server) Ion token, NOT the active login token.
      // OAuth app tokens (client_id 1899) are scoped to 'assets:list assets:read' only —
      // they 404 on the /v1/geocode endpoint. The default token has geocode rights, so we
      // bind a dedicated IonGeocoderService to it, independent of who is logged in.
      try {
        const geocodeToken = (typeof BimIonAuth !== 'undefined' && BimIonAuth.getDefaultToken())
          || Cesium.Ion.defaultAccessToken;
        if (this.viewer.geocoder && noIon) {
          // Guests: OpenStreetMap Nominatim instead of the ion geocoder
          this.viewer.geocoder.viewModel._geocoderServices = BimGuest.geocoderServices();
          console.log('✅ Geocoder: OpenStreetMap Nominatim (guest)');
        } else if (this.viewer.geocoder && geocodeToken) {
          this.viewer.geocoder.viewModel._geocoderServices = [
            new Cesium.IonGeocoderService({
              scene: this.viewer.scene,
              accessToken: geocodeToken
            })
          ];
          console.log('✅ Geocoder bound to default Ion token (geocode scope)');
        }
      } catch (geocoderError) {
        console.warn('⚠️ Could not bind geocoder to default token:', geocoderError.message);
      }

      this.viewer.scene.renderError.addEventListener((scene, error) => {
        console.error('🔴 Cesium Rendering Error:', error);

        if (error.message && error.message.includes('propertiesBySemantic')) {
          console.warn('⚠️ Property/Semantic error detected - attempting to continue rendering...');
        }

        // String literal shader error — likely a style applied to a point cloud tileset
        if (error.message && error.message.includes('String literals are not supported')) {
          console.warn('⚠️ String literal shader error — clearing styles from point cloud tilesets...');
          if (this.loadedAssets) {
            for (const [assetId, assetData] of this.loadedAssets) {
              if (assetData.tileset && !assetData.ifcPropertyName && assetData.tileset.style) {
                assetData.tileset.style = undefined;
                console.log(`☁️ Cleared style from asset ${assetId} (likely point cloud)`);
                // Re-check if this is a point cloud
                if (typeof this.isPointCloudTileset === 'function' && this.isPointCloudTileset(assetData.tileset)) {
                  assetData.isPointCloud = true;
                  if (typeof this.applyPointCloudSettings === 'function') {
                    this.applyPointCloudSettings(assetData.tileset);
                  }
                }
              }
            }
          }
        }

        try {
          scene.requestRender();
          this.updateStatus('Rendering error occurred - attempting recovery', 'error');
        } catch (restartError) {
          console.error('❌ Failed to restart rendering:', restartError);
        }
      });
      
      this.terrain.worldTerrain = this.viewer.scene.terrain;
      this.terrain.current = 'worldTerrain';
      this.terrain.ellipsoid = new Cesium.EllipsoidTerrainProvider();
      
      // Initialize Layer Manager (handles basemap, terrain & overlay management)
      if (typeof LayerManager !== 'undefined') {
        await LayerManager.init(this.viewer);
        console.log('✅ Layer Manager initialized (default basemap: Bing Aerial)');
      } else {
        // Fallback if LayerManager not loaded
        console.warn('⚠️ LayerManager not found, loading Bing Aerial directly');
        try {
          // guests on the default token get no ion imagery (imagery-session quota)
          if (typeof BimIonAuth === 'undefined' || !BimIonAuth.isOAuthConnected()) throw new Error('no ion imagery for guests');
          const bingImagery = await Cesium.IonImageryProvider.fromAssetId(2);
          this.viewer.imageryLayers.addImageryProvider(bingImagery);
        } catch (error) {
          console.warn('⚠️ Using OSM imagery as fallback');
          this.viewer.imageryLayers.addImageryProvider(
            new Cesium.OpenStreetMapImageryProvider({
              url: 'https://a.tile.openstreetmap.org/',
              maximumLevel: 19 // OSM serves z0-19; deeper requests get 400 without CORS headers
            })
          );
        }
      }

      const scene = this.viewer.scene;

      scene.postProcessStages.tonemapper = Cesium.Tonemapper.PBR_NEUTRAL;

      // HBAO — Horizon-Based Ambient Occlusion (CesiumJS 1.124+)
      // Its only tuning uniforms are intensity, bias, lengthCap, directionCount
      // and stepCount; the old SSAO names (stepSize, frustumLength, blur*) are gone.
      // Start values = Balanced preset's AO values (AO itself is off there); they
      // apply when AO is switched on by hand in Performance or Balanced
      const ao = scene.postProcessStages.ambientOcclusion;
      if (ao) {
        ao.uniforms.intensity = 8.8;
        ao.uniforms.bias = 0.26;
        ao.uniforms.lengthCap = 0.07;
        ao.uniforms.directionCount = 4;
        ao.uniforms.stepCount = 16;
      }

      // Sun intensity 3.0 (Cesium's own default is 2.0). In Cesium's PBR a matte
      // surface facing the sun gets about intensity / π of its colour, so the 1.0
      // used up to v2.1.0 lit BIM models with a third of their colour and the
      // sky's image-based light (ibl.js) tinted them blue-grey. 3.0 together with
      // IBL 0.6 / 0.7 gives neutral, readable surfaces; PBR Neutral tone mapping
      // keeps white ones from blowing out (with and without HDR), with HDR the
      // Lighting panel's exposure slider is the regulator. Terrain is not affected.
      // Checked on the demo scenes (clinic, Siegtal, Deichbrücke, Merendree) at
      // 15:00 and 19:30, Balanced (HDR) and without HDR.
      this.defaultSunIntensity = 3.0;
      scene.light = new Cesium.SunLight({
        intensity: this.defaultSunIntensity
      });

      // Shadow quality defaults
      scene.shadowMap.normalOffset = true;
      scene.shadowMap.softShadows = true;
      scene.shadowMap.maximumDistance = 1000.0;
      BimViewer.applyShadowBias(scene);
      console.log('✅ Shadow quality configured (normalOffset, softShadows, maxDist: 1000m)');

      // Helper to adjust sun intensity (called by lighting.js)
      this.setSunIntensity = function(intensity) {
        if (scene.light instanceof Cesium.SunLight) {
          scene.light.intensity = intensity;
        } else {
          scene.light = new Cesium.SunLight({ intensity: intensity });
        }
        console.log('☀️ Sun intensity set to', intensity);
      };

      scene.globe.show = true;
      scene.globe.enableLighting = true;
      scene.globe.depthTestAgainstTerrain = true;
      scene.skyBox.show = true;
      scene.skyAtmosphere.show = true;
      scene.sun.show = true;
      scene.moon.show = true;
      
      console.log('✅ Globe, sky, and atmosphere configured');
      
      setTimeout(() => {
        const layerCount = this.viewer.imageryLayers.length;
        if (layerCount === 0) {
          console.error('❌ No imagery layers!');
          this.fixGlobeVisibility();
        } else {
          console.log(`✅ Globe working correctly (${layerCount} layer(s))`);
        }
      }, 1000);
      
      this.initIFCFilter();
      this.initRevitFilter();
      this.initCamera();
      this.initZOffset();
      if (typeof this.initIBL === 'function') {
        this.initIBL();
      }

      // Dynamic Environment Maps — tune for BIM (CesiumJS 1.125+)
      // Improves specular reflections on steel, glass, and polished surfaces.
      this.configureDynamicEnvMaps = function(tileset) {
        if (tileset && tileset.environmentMapManager) {
          var em = tileset.environmentMapManager;
          em.enabled = true;
          em.atmosphereScatteringIntensity = 2.5;  // slightly brighter than default
          em.brightness = 1.0;
          em.saturation = 1.0;
        }
      };

      // Initial performance settings reference until index.html applies the start preset
      this._currentPerformanceSettings = CONFIG.performance.presets[this.startPresetKey()];

      console.log('✅ BIM Viewer initialized successfully');
      this.updateStatus('BIM Viewer ready', 'success');
      
      if (typeof this.initIonMeasurements === 'function') {
        this.initIonMeasurements();
      }
      
    } catch (error) {
      console.error('❌ Failed to initialize viewer:', error);
      this.updateStatus(`Initialization failed: ${error.message}`, 'error');
      throw error;
    }
  },

  // Shadow acne (diagonal stripes on lit facades): Cesium's model bias
  // (normal offset 0.1, depth bias 0.00002) is tuned for single objects and
  // too small for city-scale tilesets, where a shadow texel spans decimetres.
  // There is no public API; ShadowMap reads _primitiveBias every frame. The
  // depth bias grows with distance in Cesium's shader, the normal offset is
  // in metres (times 1 - N·L). Checked on Manhattan from 230 m and 70 m and
  // inside Grand Central: stripes gone, no light leaking indoors.
  // (scene.shadowMap.bias, set here before 2026-12-19, does not exist in Cesium.)
  applyShadowBias(scene) {
    const bias = scene && scene.shadowMap && scene.shadowMap._primitiveBias;
    if (!bias) return;
    bias.normalOffsetScale = 0.3;
    bias.depthBias = 0.0003;
  },

  initCamera() {
    const {longitude, latitude, height, heading, pitch} = CONFIG.camera.DEFAULT_POSITION;
    this.viewer.camera.setView({
      destination: Cesium.Cartesian3.fromDegrees(longitude, latitude, height),
      orientation: {
        heading: Cesium.Math.toRadians(heading),
        pitch: Cesium.Math.toRadians(pitch),
        roll: 0
      }
    });
  },

  async toggleGoogle3DTiles() {
    if (this.googleTiles.isLoading) return;

    if (!this.googleTiles.tileset) {
      try {
        this.googleTiles.isLoading = true;
        this.updateStatus('Loading Google 3D Tiles...', 'loading');
        
        const tileset = await Cesium.Cesium3DTileset.fromIonAssetId(CONFIG.cesium.GOOGLE_3D_TILES_ASSET_ID, {
          maximumScreenSpaceError: 16,
          skipLevelOfDetail: false,
          baseScreenSpaceError: 1024,
          skipScreenSpaceErrorFactor: 16,
          skipLevels: 1,
          immediatelyLoadDesiredLevelOfDetail: false,
          loadSiblings: false,
          cullWithChildrenBounds: true,
          cullRequestsWhileMoving: true,
          cullRequestsWhileMovingMultiplier: 60,
          preloadWhenHidden: true,
          preloadFlightDestinations: true,
          preferLeaves: false,
          backFaceCulling: false,
          dynamicScreenSpaceError: true,
          dynamicScreenSpaceErrorDensity: 0.0002,
          dynamicScreenSpaceErrorFactor: 24.0,
          dynamicScreenSpaceErrorHeightFalloff: 0.25,
          foveatedScreenSpaceError: true,
          foveatedConeSize: 0.2,
          foveatedMinimumScreenSpaceErrorRelaxation: 0,
          foveatedInterpolationCallback: Cesium.Math.lerp,
          foveatedTimeDelay: 0.2,
          cacheBytes: 1572864000,
          maximumCacheOverflowBytes: 1073741824,
          enableCollision: true
        });
        this.viewer.scene.primitives.add(tileset);
        this.enableTilesetLighting(tileset);

        // Google tiles use KHR_materials_unlit — shadows have no visual effect
        // but waste GPU rendering into shadow map. Disable.
        tileset.shadows = Cesium.ShadowMode.DISABLED;

        // Scene-level settings for Google tiles
        const scene = this.viewer.scene;
        scene.globe.tileCacheSize = 1000;
        // Fog helps mask LOD transitions at horizon (seams were from skipLOD, not fog)
        scene.fog.enabled = true;
        scene.fog.density = 0.0002;
        scene.globe.preloadAncestors = true;
        scene.globe.preloadSiblings = true;

        // Fix environmentMapManager position — must be set to a real world coordinate
        const self = this;
        const emm = tileset.environmentMapManager;
        if (emm) {
          // Use camera position as the env map sampling point
          emm.position = this.viewer.camera.positionWC.clone();
          emm.enabled = true;
          console.log('✅ [EnvMap] position set to camera:', emm.position);

          // Keep envMap position synced with camera on each render
          this.viewer.scene.postRender.addEventListener(() => {
            if (self.googleTiles.enabled && self.googleTiles.tileset) {
              const em = self.googleTiles.tileset.environmentMapManager;
              if (em && em.enabled) {
                em.position = self.viewer.camera.positionWC;
              }
            }
          });
          this.viewer.scene.requestRender();
        }

        this.googleTiles.tileset = tileset;
        this.googleTiles.enabled = true;
        this.googleTiles.isLoading = false;

        // Apply IBL settings to Google Tiles
        if (this.ibl && typeof this.applyIBLToTileset === 'function') {
          this.applyIBLToTileset(tileset);
        }

        // Hide globe completely — Google 3D Tiles replace terrain
        this.viewer.scene.globe.show = false;
        // Save current terrain provider, then replace with flat ellipsoid so no terrain bleeds through
        this.googleTiles.savedTerrainProvider = this.viewer.terrainProvider;
        this.viewer.terrainProvider = this.terrain.ellipsoid;
        // Dark background behind clipped areas (instead of terrain bleed-through)
        this.viewer.scene.backgroundColor = Cesium.Color.BLACK;

        // Remove base imagery layers — they compete for bandwidth and are invisible under Google tiles
        if (typeof LayerManager !== 'undefined' && LayerManager.activeBasemap) {
          this.googleTiles.savedBasemapId = LayerManager.activeBasemap;
          LayerManager.switchBasemap('none');
          this.viewer.imageryLayers.removeAll(); // hard remove, LayerManager alone doesn't clear viewer.imageryLayers
        } else {
          // Fallback: remove all imagery directly
          this.googleTiles.savedBasemapId = null;
          this.viewer.imageryLayers.removeAll();
        }

        if (this.osmBuildings.tileset) {
          this.osmBuildings.tileset.show = false;
          this.osmBuildings.enabled = false;
        }
        
        // If split mode is active, set RIGHT and create left copy
        if (this.splitMode) {
          tileset.splitDirection = Cesium.SplitDirection.RIGHT;
          if (window.GEOBIM_SPLIT_UI && typeof GEOBIM_SPLIT_UI.createGoogleTilesLeftCopy === 'function') {
            GEOBIM_SPLIT_UI.createGoogleTilesLeftCopy();
          }
        }

        console.log('✅ Google 3D Tiles loaded');
        this.updateStatus('Google 3D Tiles enabled', 'success');

      } catch (error) {
        console.error('❌ Failed to load Google 3D Tiles:', error);
        this.googleTiles.isLoading = false;
        this.updateStatus('Failed to load Google 3D Tiles', 'error');
      }
    } else {
      this.googleTiles.enabled = !this.googleTiles.enabled;
      this.googleTiles.tileset.show = this.googleTiles.enabled;

      if (this.googleTiles.enabled) {
        this.viewer.scene.globe.show = false;
        // Save current terrain provider, then replace with flat ellipsoid
        this.googleTiles.savedTerrainProvider = this.viewer.terrainProvider;
        this.viewer.terrainProvider = this.terrain.ellipsoid;
        this.viewer.scene.backgroundColor = Cesium.Color.BLACK;
        // Remove base imagery layers — they compete for bandwidth under Google tiles
        if (typeof LayerManager !== 'undefined' && LayerManager.activeBasemap) {
          this.googleTiles.savedBasemapId = LayerManager.activeBasemap;
          LayerManager.switchBasemap('none');
          this.viewer.imageryLayers.removeAll(); // hard remove, LayerManager alone doesn't clear viewer.imageryLayers
        } else if (this.viewer.imageryLayers.length > 0) {
          this.googleTiles.savedBasemapId = null;
          this.viewer.imageryLayers.removeAll();
        }
        if (this.osmBuildings.tileset) {
          this.osmBuildings.tileset.show = false;
          this.osmBuildings.enabled = false;
        }
        // If split mode is active, set RIGHT and create left copy
        if (this.splitMode) {
          this.googleTiles.tileset.splitDirection = Cesium.SplitDirection.RIGHT;
          if (window.GEOBIM_SPLIT_UI && typeof GEOBIM_SPLIT_UI.createGoogleTilesLeftCopy === 'function') {
            GEOBIM_SPLIT_UI.createGoogleTilesLeftCopy();
          }
        }
      } else {
        this.viewer.scene.globe.show = true;
        // Restore saved terrain provider (World Terrain)
        if (this.googleTiles.savedTerrainProvider) {
          this.viewer.terrainProvider = this.googleTiles.savedTerrainProvider;
          this.googleTiles.savedTerrainProvider = null;
        }
        // Restore default sky background when Google tiles disabled
        this.viewer.scene.backgroundColor = Cesium.Color.clone(Cesium.Color.BLACK);
        this.viewer.scene.backgroundColor.alpha = 0;
        // Restore fog to default when Google tiles disabled
        this.viewer.scene.fog.enabled = false;
        // Restore base imagery layers
        if (typeof LayerManager !== 'undefined' && this.googleTiles.savedBasemapId) {
          LayerManager.switchBasemap(this.googleTiles.savedBasemapId);
          this.googleTiles.savedBasemapId = null;
        } else if (this.viewer.imageryLayers.length === 0) {
          // Fallback: re-add OSM imagery
          this.viewer.imageryLayers.addImageryProvider(
            new Cesium.OpenStreetMapImageryProvider({ url: 'https://a.tile.openstreetmap.org/', maximumLevel: 19 })
          );
        }
        if (this.osmBuildings.tileset) {
          this.osmBuildings.tileset.show = true;
          this.osmBuildings.enabled = true;
        }
        // Remove left copy when disabling
        if (window.GEOBIM_SPLIT_UI && typeof GEOBIM_SPLIT_UI.removeGoogleTilesLeftCopy === 'function') {
          GEOBIM_SPLIT_UI.removeGoogleTilesLeftCopy();
        }
      }

      this.updateStatus(`Google 3D Tiles ${this.googleTiles.enabled ? 'enabled' : 'disabled'}`, 'success');
    }
  },

  // Switch Google 3D Tiles quality preset at runtime
  setGoogleTilesQuality(preset) {
    const config = this.googleTilesPresets[preset];
    if (!config) {
      console.error('Unknown Google Tiles preset:', preset);
      return;
    }

    this.googleTiles.activePreset = preset;

    // Apply to main tileset
    const tileset = this.googleTiles.tileset;
    if (tileset) {
      tileset.maximumScreenSpaceError = config.maximumScreenSpaceError;
      tileset.skipLevelOfDetail = config.skipLevelOfDetail;
      tileset.backFaceCulling = config.backFaceCulling;
      tileset.preferLeaves = config.preferLeaves;
      tileset.cullRequestsWhileMovingMultiplier = config.cullRequestsWhileMovingMultiplier;
      tileset.foveatedConeSize = config.foveatedConeSize;
      tileset.dynamicScreenSpaceErrorFactor = config.dynamicScreenSpaceErrorFactor;
      tileset.dynamicScreenSpaceErrorDensity = config.dynamicScreenSpaceErrorDensity;
      tileset.cacheBytes = config.cacheBytes;
      tileset.maximumCacheOverflowBytes = config.maximumCacheOverflowBytes;
    }

    // Apply to left split copy if it exists
    const leftTileset = this.googleTiles.leftTileset;
    if (leftTileset) {
      leftTileset.maximumScreenSpaceError = config.maximumScreenSpaceError;
      leftTileset.skipLevelOfDetail = config.skipLevelOfDetail;
      leftTileset.backFaceCulling = config.backFaceCulling;
      leftTileset.preferLeaves = config.preferLeaves;
      leftTileset.cullRequestsWhileMovingMultiplier = config.cullRequestsWhileMovingMultiplier;
      leftTileset.foveatedConeSize = config.foveatedConeSize;
      leftTileset.dynamicScreenSpaceErrorFactor = config.dynamicScreenSpaceErrorFactor;
      leftTileset.dynamicScreenSpaceErrorDensity = config.dynamicScreenSpaceErrorDensity;
      leftTileset.cacheBytes = config.cacheBytes;
      leftTileset.maximumCacheOverflowBytes = config.maximumCacheOverflowBytes;
    }

    // Scene-level settings
    const scene = this.viewer.scene;
    scene.fog.enabled = true;
    scene.fog.density = 0.0002;
    scene.globe.preloadAncestors = true;
    scene.globe.preloadSiblings = true;

    // Update UI button state
    document.querySelectorAll('.google-tiles-preset-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.preset === preset);
    });

    console.log(`🌍 Google 3D Tiles quality: ${config.name}`);
    this.updateStatus(`Google 3D Tiles: ${config.name}`, 'success');
  },

  async toggleOSMBuildings() {
    if (this.osmBuildings.isLoading) return;

    if (this.googleTiles.enabled && this.googleTiles.tileset && this.googleTiles.tileset.show) {
      this.updateStatus('Disable Google 3D Tiles first', 'warning');
      return;
    }

    if (!this.osmBuildings.tileset) {
      try {
        this.osmBuildings.isLoading = true;
        this.updateStatus('Loading OSM Buildings...', 'loading');
        
        const tileset = await Cesium.createOsmBuildingsAsync();
        this.viewer.scene.primitives.add(tileset);
        this.enableTilesetLighting(tileset);
        
        this.osmBuildings.tileset = tileset;
        this.osmBuildings.enabled = true;
        this.osmBuildings.isLoading = false;
        
        console.log('✅ OSM Buildings loaded');
        this.updateStatus('OSM Buildings enabled', 'success');
        
      } catch (error) {
        console.error('❌ Failed to load OSM Buildings:', error);
        this.osmBuildings.isLoading = false;
        this.updateStatus('Failed to load OSM Buildings', 'error');
      }
    } else {
      this.osmBuildings.enabled = !this.osmBuildings.enabled;
      this.osmBuildings.tileset.show = this.osmBuildings.enabled;
      this.updateStatus(`OSM Buildings ${this.osmBuildings.enabled ? 'enabled' : 'disabled'}`, 'success');
    }
  },

  // Demo token (Referer-restricted, assets:list): Ion lists exactly the assets
  // the token may read. Of those, show our own uploads — archivable; Cesium's
  // base layers (terrain, imagery, OSM Buildings, Google 3D Tiles) are not —
  // that are 3D Tiles or glTF and carry the Ion label "demo", newest first.
  // Without a listing (fallback items carry no `archivable`), use the curated
  // DEMO_ASSETS instead.
  demoIonAssets(allAssets) {
    const isDemo = a => Array.isArray(a.labels) &&
      a.labels.some(l => String(l && l.name).trim().toLowerCase() === 'demo');
    const own = (allAssets || []).filter(a =>
      a.archivable === true && (a.type === '3DTILES' || a.type === 'GLTF') && isDemo(a));
    const listed = (allAssets || []).some(a => typeof a.archivable === 'boolean');
    if (listed) {
      return own.slice().sort((a, b) => String(b.dateAdded || '').localeCompare(String(a.dateAdded || '')));
    }
    return Array.from(typeof DEMO_ASSETS !== 'undefined' ? DEMO_ASSETS : [], entry => ({
      id: entry[0], name: entry[1], type: '3DTILES'
    }));
  },

  async fetchAvailableAssets() {
    try {
      var isOAuth = typeof BimIonAuth !== 'undefined' && BimIonAuth.isOAuthConnected();

      if (!isOAuth) {
        // Use static Ion token to fetch live names directly from Ion API
        const staticToken = Cesium.Ion.defaultAccessToken;
        if (staticToken) {
          try {
            const r = await fetch('https://api.cesium.com/v1/assets?limit=100', {
              headers: { 'Authorization': 'Bearer ' + staticToken }
            });
            if (r.ok) {
              const data = await r.json();
              this.availableAssets = data.items || [];
              return this.availableAssets;
            }
          } catch (e) {
            console.warn('Ion API fetch failed, using DEMO_ASSETS fallback:', e.message);
          }
        }
        // Fallback: use hardcoded DEMO_ASSETS names
        this.availableAssets = Array.from(typeof DEMO_ASSETS !== 'undefined' ? DEMO_ASSETS : []).map(function(entry) {
          return { id: entry[0], name: entry[1], type: '3DTILES' };
        });
        return this.availableAssets;
      }

      // OAuth token — fetch real asset list from Ion API
      const ionToken = BimAuth.getIonToken();
      const response = await fetch('https://api.cesium.com/v1/assets', {
        headers: {
          'Authorization': `Bearer ${ionToken}`
        }
      });
      if (!response.ok) {
        console.warn('Ion API /v1/assets returned ' + response.status + ' — falling back to demo assets');
        // Fallback: return demo stubs so the app still works
        this.availableAssets = Array.from(typeof VALID_ASSET_IDS !== 'undefined' ? VALID_ASSET_IDS : []).map(function(id) {
          return { id: id, name: 'Asset ' + id, type: '3DTILES' };
        });
        return this.availableAssets;
      }
      const data = await response.json();
      this.availableAssets = data.items || [];
      return this.availableAssets;
    } catch (error) {
      console.warn('Failed to fetch Ion assets, using demo fallback:', error.message);
      this.availableAssets = Array.from(typeof VALID_ASSET_IDS !== 'undefined' ? VALID_ASSET_IDS : []).map(function(id) {
        return { id: id, name: 'Asset ' + id, type: '3DTILES' };
      });
      return this.availableAssets;
    }
  },

  async loadSelectedAsset(assetId, assetName = null, opts = {}) {
    if (!assetId || this.loadedAssets.has(assetId.toString())) return;

    try {
      this.updateStatus(`Loading asset ${assetId}...`, 'loading');
      
      const resource = await Cesium.IonResource.fromAssetId(assetId);
      const tileset = await Cesium.Cesium3DTileset.fromUrl(resource, {
        maximumScreenSpaceError: 3,
        skipLevelOfDetail: false,
        baseScreenSpaceError: 1024,
        skipScreenSpaceErrorFactor: 16,
        skipLevels: 1,
        immediatelyLoadDesiredLevelOfDetail: false,
        loadSiblings: false,
        cullWithChildrenBounds: true
      });

      if (tileset && tileset.tileLoadProgressEvent) {
        tileset.tileLoadProgressEvent.addEventListener((length) => {
          if (length === 0) {
            console.log(`✅ All tiles loaded for asset ${assetId}`);
          }
        });
      }

      if (tileset && tileset.tileFailed) {
        tileset.tileFailed.addEventListener((error) => {
          console.warn(`⚠️ Tile loading failed for asset ${assetId}:`, error);
        });
      }

      this.viewer.scene.primitives.add(tileset);
      this.enableTilesetLighting(tileset);
      if (typeof this.configureDynamicEnvMaps === 'function') {
        this.configureDynamicEnvMaps(tileset);
      }

      // Apply current performance preset to newly loaded tileset
      if (this._currentPerformanceSettings) {
        this.applySettingsToTileset(tileset, this._currentPerformanceSettings);
      }

      const assetData = {
        id: assetId,
        name: assetName || `Asset ${assetId}`,
        tileset: tileset,
        visible: true,
        opacity: 1.0,
        type: '3DTILES',
        ifcPropertyName: undefined
      };

      this.loadedAssets.set(assetId.toString(), assetData);

      // If split mode is active, show asset only on right side
      if (this.splitMode) {
        tileset.splitDirection = Cesium.SplitDirection.RIGHT;
      }

      // Apply IBL to newly loaded tileset
      if (this.ibl && typeof this.applyIBLToTileset === 'function') {
        this.applyIBLToTileset(tileset);
      }

      // flyTo FIRST so Cesium starts streaming tiles (tiles won't load until camera sees them)
      if (!opts.noFlyTo && !this.firstAssetLoaded) {
        this.firstAssetLoaded = true;
        await this.viewer.flyTo(tileset, { duration: 1.0 });
      }

      // Re-apply IBL after flyTo — bounding sphere is now populated with correct position
      if (this.ibl && typeof this.applyIBLToTileset === 'function') {
        this.applyIBLToTileset(tileset);
      }

      // Poll for tile content (readyPromise is deprecated in CesiumJS 1.134)
      const hasTileContent = (tile) => {
        if (tile.content && tile.content.featuresLength > 0) return true;
        if (tile.children) {
          for (const child of tile.children) {
            if (hasTileContent(child)) return true;
          }
        }
        return false;
      };

      const pollStart = Date.now();
      const pollMax = 6000;
      const pollInterval = 100;
      while (Date.now() - pollStart < pollMax) {
        if (tileset.root && hasTileContent(tileset.root)) break;
        await new Promise(resolve => setTimeout(resolve, pollInterval));
      }

      const elapsed = Date.now() - pollStart;
      if (tileset.root && hasTileContent(tileset.root)) {
        console.log(`✅ Asset ${assetId}: Tile content loaded (${elapsed}ms) — applying IFC filter`);
      } else {
        console.warn(`⚠️ Asset ${assetId}: Tile content timeout after 6s — proceeding anyway`);
      }

      // Check if this is a point cloud AFTER tile content is available (detection needs content)
      if (typeof this.isPointCloudTileset === 'function') {
        if (this.isPointCloudTileset(tileset)) {
          assetData.isPointCloud = true;
          console.log(`☁️ Asset ${assetId} detected as point cloud`);

          if (typeof this.applyPointCloudSettings === 'function') {
            this.applyPointCloudSettings(tileset);
          }
        }
      }

      if (typeof this.applyIFCFilter === 'function') {
        await this.applyIFCFilter();
      }

      // Revit assets keep their native look until the user filters; once
      // categories are deselected, a newly loaded Revit asset must honour that.
      if (this.revitFilter.enabledCategories.size !== this.revitFilter.allCategories.size &&
          typeof this.applyRevitFilter === 'function') {
        await this.applyRevitFilter();
      }

      // Gizmo Step 1: capture live placement baseline from root.transform origin.
      // Non-destructive — does NOT write modelMatrix, so the native placement is
      // untouched until the gizmo (or z-offset) edits assetData.placement.
      if (typeof this.initAssetPlacement === 'function') {
        this.initAssetPlacement(assetData);
      }

      if (typeof BimViewer.updateZOffsetAssetsList === 'function') {
        setTimeout(() => BimViewer.updateZOffsetAssetsList(), 100);
      }

      if (!opts.silent && window.BimViewerUI && typeof BimViewerUI.createAssetControls === 'function') {
        BimViewerUI.createAssetControls(assetId);
      }

      this.updateStatus(`Asset loaded: ${assetData.name}`, 'success');

      // Track asset load with Plausible
      if (typeof plausible !== 'undefined') {
        plausible('Asset Loaded', { props: { assetName: assetData.name, assetId: assetId.toString() } });
      }

      // Restore globe only if Google 3D Tiles are NOT active (they replace the globe)
      if (!this.googleTiles.enabled) {
        this.viewer.scene.globe.show = true;
      }
      this.viewer.scene.skyBox.show = true;
      this.viewer.scene.skyAtmosphere.show = true;

      // Safety retry: only if initial detection failed (no redundant poll — tiles should be loaded by now)
      if (!assetData.ifcPropertyName) {
        setTimeout(async () => {
          try {
            // Re-check point cloud detection (may have failed due to timeout)
            if (!assetData.isPointCloud && typeof this.isPointCloudTileset === 'function') {
              if (this.isPointCloudTileset(assetData.tileset)) {
                assetData.isPointCloud = true;
                console.log(`☁️ Asset ${assetId} detected as point cloud (delayed check)`);
                if (typeof this.applyPointCloudSettings === 'function') {
                  this.applyPointCloudSettings(assetData.tileset);
                }
                return; // Point cloud — no IFC filter needed
              }
            }

            if (typeof this.detectIFCProperties === 'function') {
              const detectedProp = await this.detectIFCProperties(assetData.tileset);
              if (detectedProp) {
                assetData.ifcPropertyName = detectedProp;
                if (typeof this.applyIFCFilter === 'function') {
                  await this.applyIFCFilter();
                }
              } else {
                this.detectIFCWhenTilesLoad(assetData);
              }
            }
          } catch (detectError) {
            console.error(`❌ Detection failed for asset ${assetId}:`, detectError);
          }
        }, 1500);
      }
      
    } catch (error) {
      console.error('Failed to load asset:', error);
      var isOAuth = typeof BimIonAuth !== 'undefined' && BimIonAuth.isOAuthConnected();
      var msg = error.message || '';
      if (isOAuth && (msg.indexOf('404') !== -1 || msg.indexOf('403') !== -1 || msg.indexOf('unauthorized') !== -1 || msg.indexOf('not found') !== -1)) {
        this.updateStatus('Asset ' + assetId + ' not available — activate it in your Cesium Ion My Assets', 'error');
      } else {
        this.updateStatus('Failed to load asset ' + assetId, 'error');
      }
    }
  },

  // opts.noFlyTo: caller positions the camera itself (e.g. itwin-demo.js).
  // Returns the assetData, or undefined on failure / already loaded.
  // opts: noFlyTo; accessToken (Bentley sign-in, itwin-auth.js) instead of a
  // share key; throwErrors to let the caller handle failures (e.g. a 401)
  async loadITwinModel(shareKey, iModelId, modelName = null, opts = {}) {
    if ((!shareKey && !opts.accessToken) || !iModelId) {
      this.updateStatus('❌ Share Key and iModel ID required', 'error');
      return;
    }

    const assetKey = `itwin_${iModelId}`;
    if (this.loadedAssets.has(assetKey)) {
      this.updateStatus('⚠️ Model already loaded', 'warning');
      return;
    }

    try {
      this.updateStatus(`Loading iTwin Model...`, 'loading');
      
      if (shareKey) {
        Cesium.ITwinPlatform.defaultShareKey = shareKey;
      } else {
        // a share key would win over the token in ITwinPlatform
        Cesium.ITwinPlatform.defaultShareKey = undefined;
        Cesium.ITwinPlatform.defaultAccessToken = opts.accessToken;
      }
      
      const tileset = await Cesium.ITwinData.createTilesetFromIModelId({
        iModelId: iModelId
      });
      
      if (!tileset) {
        throw new Error('Tileset could not be created');
      }
      
      tileset.colorBlendMode = Cesium.Cesium3DTileColorBlendMode.REPLACE;
      this.viewer.scene.primitives.add(tileset);
      this.enableTilesetLighting(tileset);

      // Apply current performance preset to newly loaded tileset
      if (this._currentPerformanceSettings) {
        this.applySettingsToTileset(tileset, this._currentPerformanceSettings);
      }

      // Note: tileset from ITwinData.createTilesetFromIModelId() is already ready - no readyPromise needed

      const assetData = {
        id: assetKey,
        name: modelName || `🏗️ iTwin Model`,
        tileset: tileset,
        visible: true,
        opacity: 1.0,
        type: 'ITWIN',
        iModelId: iModelId,
        shareKey: shareKey,
        ifcPropertyName: undefined
      };

      this.loadedAssets.set(assetKey, assetData);
      
      if (typeof BimViewer.updateZOffsetAssetsList === 'function') {
        setTimeout(() => BimViewer.updateZOffsetAssetsList(), 100);
      }
      
      if (!opts.noFlyTo) {
        this.viewer.flyTo(tileset, {
          duration: 2.0,
          offset: new Cesium.HeadingPitchRange(0, -0.5, 500)
        });
      }
      
      if (typeof this.applyIFCFilter === 'function') {
        setTimeout(() => this.applyIFCFilter(), 1000);
      }

      if (window.BimViewerUI && typeof BimViewerUI.createAssetControls === 'function') {
        BimViewerUI.createAssetControls(assetKey);
      }

      if (!this.firstAssetLoaded) {
        this.firstAssetLoaded = true;
      }
      
      this.updateStatus(`✅ iTwin Model loaded`, 'success');

      // Restore globe only if Google 3D Tiles are NOT active (they replace the globe)
      if (!this.googleTiles.enabled) {
        this.viewer.scene.globe.show = true;
      }
      this.viewer.scene.skyBox.show = true;
      this.viewer.scene.skyAtmosphere.show = true;
      
      setTimeout(async () => {
        try {
          if (typeof this.detectIFCProperties === 'function') {
            const detectedProp = await this.detectIFCProperties(tileset);
            if (detectedProp) {
              assetData.ifcPropertyName = detectedProp;
              if (typeof this.applyIFCFilter === 'function') {
                await this.applyIFCFilter();
              }
            }
          }
        } catch (error) {
          console.error(`❌ iTwin detection failed:`, error);
        }
      }, 3000);

      return assetData;
    } catch (error) {
      console.error('❌ iTwin Model import error:', error);
      this.updateStatus(`iTwin import failed: ${error.message}`, 'error');
      if (opts.throwErrors) throw error;
    }
  },

  // =====================================
  // GLB MODEL LOADING
  // =====================================

  // Concrete PBR CustomShader for GLB models (triplanar noise, no textures needed)
  _glbConcreteShader: null,
  _getConcreteShader() {
    if (this._glbConcreteShader) return this._glbConcreteShader;
    this._glbConcreteShader = new Cesium.CustomShader({
      uniforms: {
        u_noiseScale: { type: Cesium.UniformType.FLOAT, value: 0.1 }
      },
      varyings: {
        v_worldPos: Cesium.VaryingType.VEC3
      },
      vertexShaderText: /* glsl */ `
        void vertexMain(VertexInput vsInput, inout czm_modelVertexOutput vsOutput) {
          v_worldPos = (czm_model * vec4(vsInput.attributes.positionMC, 1.0)).xyz;
        }
      `,
      fragmentShaderText: /* glsl */ `
        float cHash(vec3 p) {
          p = fract(p * vec3(443.897, 441.423, 437.195));
          p += dot(p, p.yzx + 19.19);
          return fract((p.x + p.y) * p.z);
        }
        float cNoise3D(vec3 p) {
          vec3 i = floor(p); vec3 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float n000 = cHash(i); float n100 = cHash(i+vec3(1,0,0));
          float n010 = cHash(i+vec3(0,1,0)); float n110 = cHash(i+vec3(1,1,0));
          float n001 = cHash(i+vec3(0,0,1)); float n101 = cHash(i+vec3(1,0,1));
          float n011 = cHash(i+vec3(0,1,1)); float n111 = cHash(i+vec3(1,1,1));
          return mix(mix(mix(n000,n100,f.x),mix(n010,n110,f.x),f.y),
                     mix(mix(n001,n101,f.x),mix(n011,n111,f.x),f.y),f.z);
        }
        float cTriplanar(vec3 wp, vec3 n, float s) {
          vec3 b = abs(n); b /= (b.x+b.y+b.z+0.001);
          float nx = 0.5*cNoise3D(vec3(wp.yz*s,0.0))+0.25*cNoise3D(vec3(wp.yz*s*2.0,0.0))
                    +0.125*cNoise3D(vec3(wp.yz*s*4.0,0.0));
          float ny = 0.5*cNoise3D(vec3(wp.xz*s,1.0))+0.25*cNoise3D(vec3(wp.xz*s*2.0,1.0))
                    +0.125*cNoise3D(vec3(wp.xz*s*4.0,1.0));
          float nz = 0.5*cNoise3D(vec3(wp.xy*s,2.0))+0.25*cNoise3D(vec3(wp.xy*s*2.0,2.0))
                    +0.125*cNoise3D(vec3(wp.xy*s*4.0,2.0));
          return nx*b.x + ny*b.y + nz*b.z;
        }
        void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
          vec3 wp = v_worldPos;
          vec3 norm = material.normalEC;
          // Concrete base color
          vec3 base = vec3(0.478, 0.463, 0.439);
          // Two-scale noise: fine pores + coarse surface variation
          float fine = cTriplanar(wp, norm, u_noiseScale * 8.0);
          float coarse = cTriplanar(wp, norm, u_noiseScale * 2.0);
          vec3 tint = base + (fine - 0.5) * 0.12 + (coarse - 0.5) * 0.06;
          material.diffuse = clamp(tint, 0.0, 1.0);
          material.specular = vec3(0.04);
          material.roughness = 0.85;
          material.alpha = 1.0;
        }
      `,
      mode: Cesium.CustomShaderMode.MODIFY_MATERIAL,
      lightingModel: Cesium.LightingModel.PBR
    });
    return this._glbConcreteShader;
  },

  // True when the glTF carries a real material (texture, metal, or a colour other than
  // the neutral grey/white exporters write by default) — such GLBs (e.g. from the Rhino
  // plugin) keep their own PBR material instead of the procedural concrete shader.
  _glbHasOwnMaterials(gltf) {
    if (!Array.isArray(gltf.materials)) return false;
    return gltf.materials.some(m => {
      const pbr = m.pbrMetallicRoughness || {};
      if (pbr.baseColorTexture || pbr.metallicRoughnessTexture || m.normalTexture || m.emissiveTexture) return true;
      if (typeof pbr.metallicFactor === 'number' && pbr.metallicFactor > 0.05) return true;
      const c = pbr.baseColorFactor;
      if (Array.isArray(c) && c.length >= 3) {
        const neutral = Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]) < 0.02 && (c[0] > 0.75 || Math.abs(c[0] - 0.5) < 0.02);
        if (!neutral || (c[3] !== undefined && c[3] < 0.999)) return true;
      }
      return false;
    });
  },

  // Detect whether a GLB is a point cloud (mesh primitive mode 0 = POINTS) by
  // partially fetching its binary JSON chunk via HTTP Range — avoids downloading
  // the full (often huge) point cloud twice just to inspect it. When it is one,
  // also returns a bounding sphere (from the POSITION accessors' min/max, in the
  // glTF's own local coordinate space) so callers can wrap it in a synthetic 3D
  // Tiles tileset without a second pass over the file — see loadGLBAsset().
  async _inspectGLBForPointCloud(url) {
    const notFound = { isPointCloud: false, boundingSphere: null };
    try {
      const readRange = async (range) => {
        const resp = await fetch(url, { headers: { Range: range } });
        if (!resp.ok && resp.status !== 206) return null;
        return resp.arrayBuffer();
      };

      let buf = await readRange('bytes=0-131071'); // first 128 KB
      if (!buf || buf.byteLength < 20) return notFound;
      let dv = new DataView(buf);

      if (dv.getUint32(0, true) !== 0x46546c67) return notFound; // magic 'glTF'
      const chunkLength = dv.getUint32(12, true);
      const chunkType = dv.getUint32(16, true);
      if (chunkType !== 0x4e4f534a) return notFound; // chunk type 'JSON'

      let jsonBytes;
      if (20 + chunkLength <= buf.byteLength) {
        jsonBytes = new Uint8Array(buf, 20, chunkLength);
      } else {
        const buf2 = await readRange(`bytes=20-${20 + chunkLength - 1}`);
        if (!buf2) return notFound;
        jsonBytes = new Uint8Array(buf2);
      }

      const gltf = JSON.parse(new TextDecoder('utf-8').decode(jsonBytes));
      if (!Array.isArray(gltf.meshes) || !Array.isArray(gltf.accessors)) return notFound;

      let isPointCloud = false;
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];

      gltf.meshes.forEach(mesh => {
        if (!Array.isArray(mesh.primitives)) return;
        mesh.primitives.forEach(p => {
          if (p.mode !== 0) return; // 0 = POINTS
          isPointCloud = true;
          const acc = gltf.accessors[p.attributes && p.attributes.POSITION];
          if (acc && Array.isArray(acc.min) && Array.isArray(acc.max)) {
            for (let i = 0; i < 3; i++) {
              min[i] = Math.min(min[i], acc.min[i]);
              max[i] = Math.max(max[i], acc.max[i]);
            }
          }
        });
      });

      if (!isPointCloud) return { isPointCloud: false, boundingSphere: null, ownMaterials: this._glbHasOwnMaterials(gltf) };

      if (!isFinite(min[0])) {
        // Point primitives present but no accessor min/max published (spec allows
        // omitting it) — generous placeholder sphere so the tileset still loads,
        // just with looser culling.
        return { isPointCloud: true, boundingSphere: { center: [0, 0, 0], radius: 1000 } };
      }

      const center = [0, 1, 2].map(i => (min[i] + max[i]) / 2);
      const radius = Math.sqrt([0, 1, 2].reduce((sum, i) => sum + (max[i] - center[i]) ** 2, 0));
      return { isPointCloud: true, boundingSphere: { center, radius } };
    } catch (err) {
      console.warn('⚠️ Point-cloud detection failed, defaulting to mesh rendering:', err.message);
      return notFound;
    }
  },

  // Wrap a point-cloud GLB in a minimal, in-memory 3D Tiles 1.1 tileset (glTF used
  // directly as tile content — no re-encoding, no server round-trip: the tileset.json
  // is a `data:` URI built entirely client-side) and load it as a real Cesium3DTileset
  // instead of a standalone Cesium.Model. Verified against the CesiumJS 1.141 source
  // (and manually against this exact file) that Cesium's point cloud rendering features
  // — distance attenuation AND Eye Dome Lighting — only fully activate on
  // Cesium3DTileset; a standalone Model gets working attenuation but EDL never
  // activates at all (no `_pointCloudEyeDomeLighting` equivalent exists on Model).
  // Once wrapped, the asset is a completely ordinary tileset asset (assetData.tileset,
  // isGLB: false) — gizmo, clipping planes, z-offset and applyPointCloudSettings() all
  // already handle that path natively, no special-casing needed anywhere else.
  async _loadGLBPointCloudAsTileset(assetId, modelDef, position, boundingSphereLocal) {
    const initialHeading = modelDef.defaultHeading || 0;
    const initialScale = modelDef.defaultScale || 1.0;
    const url = modelDef.file;

    const enu = Cesium.Transforms.headingPitchRollToFixedFrame(
      Cesium.Cartesian3.fromDegrees(position.lon, position.lat, position.height),
      new Cesium.HeadingPitchRoll(Cesium.Math.toRadians(initialHeading), 0, 0)
    );
    // 3D Tiles has no separate "scale" option like Cesium.Model does — bake it into
    // the root transform instead (local-space scale applied before the ENU rotation).
    const rootTransform = Cesium.Matrix4.multiply(
      enu, Cesium.Matrix4.fromUniformScale(initialScale), new Cesium.Matrix4()
    );

    const [cx, cy, cz] = boundingSphereLocal.center;
    const radius = boundingSphereLocal.radius;
    // tileset.json is a data: URI with no real base path, so content.uri must be
    // absolute — relative resolution against "no base" would otherwise fail.
    const absoluteGlbUrl = new URL(url, window.location.href).href;

    const tilesetJson = {
      asset: { version: '1.1' },
      geometricError: Math.max(radius * 2, 1),
      root: {
        transform: Cesium.Matrix4.toArray(rootTransform),
        boundingVolume: { sphere: [cx, cy, cz, radius] },
        geometricError: 0, // finest (only) available resolution — always select this tile
        refine: 'REPLACE',
        content: { uri: absoluteGlbUrl }
      }
    };
    const dataUri = 'data:application/json;base64,' +
      btoa(unescape(encodeURIComponent(JSON.stringify(tilesetJson))));

    const tileset = await Cesium.Cesium3DTileset.fromUrl(dataUri);
    this.viewer.scene.primitives.add(tileset);

    const assetData = {
      id: assetId,
      name: modelDef.name,
      model: null,
      tileset: tileset,        // real Cesium3DTileset — not a GLB from here on
      visible: true,
      opacity: 1.0,
      type: '3DTILES',
      isGLB: false,
      isPointCloud: true,
      position: { ...position },
      heading: initialHeading,
      scale: initialScale,
      modelDef: modelDef,
      isWEA: false
    };

    this.loadedAssets.set(assetId, assetData);

    if (typeof this.applyPointCloudSettings === 'function') {
      this.applyPointCloudSettings(tileset); // same function real Ion point clouds use
    }
    if (typeof this.initAssetPlacement === 'function') {
      this.initAssetPlacement(assetData); // gizmo placement baseline, same as any tileset
    }

    this.viewer.camera.flyToBoundingSphere(tileset.boundingSphere, { duration: 1.5 });

    if (window.BimViewerUI && typeof BimViewerUI.createAssetControls === 'function') {
      BimViewerUI.createAssetControls(assetId);
    }

    this.updateStatus(`Loaded: ${modelDef.name}`, 'success');
    console.log(`✅ GLB point cloud wrapped as 3D Tiles: ${modelDef.name} at ` +
      `${position.lon.toFixed(5)}, ${position.lat.toFixed(5)} (native EDL/attenuation)`);

    return assetData;
  },

  toggleGLBPbr(assetId) {
    const assetData = this.loadedAssets.get(assetId);
    if (!assetData || !assetData.isGLB || !assetData.model) return;
    // Point clouds have no surface to apply a PBR material to — the concrete shader
    // would just overwrite their per-vertex COLOR_0 with flat grey again.
    if (assetData.isPointCloud) return;

    if (assetData.pbrEnabled) {
      assetData.model.customShader = undefined;
      assetData.pbrEnabled = false;
    } else {
      assetData.model.customShader = this._getConcreteShader();
      assetData.pbrEnabled = true;
    }
    if (typeof this.applyIBLToModel === 'function') this.applyIBLToModel(assetData);

    const btn = document.getElementById(`glb_pbr_${assetId}`);
    if (btn) {
      btn.textContent = assetData.pbrEnabled ? '🪨 PBR On' : '🪨 PBR Off';
      btn.classList.toggle('active', assetData.pbrEnabled);
    }
  },

  // Lab feature access — only these users see GLB models section
  labUsers: new Set([
    'christof2304@gmail.com'
  ]),

  isLabUser() {
    if (!window.BimAuth || !BimAuth.currentUser) return false;
    return this.labUsers.has(BimAuth.currentUser.email);
  },

  // Role the server gave this sign-in (owner-session.js): 'owner', 'member'
  // (own model area model/users/<area>/, see api/_members.php) or null
  serverRole: null,

  // Server models of one's own: upload, list, position, delete, share.
  // Members are listed on the server only, so they show up once the session
  // is settled (event 'geobim-session').
  hasModelArea() {
    return this.isLabUser() || this.serverRole === 'member';
  },

  // Metadata overrides for known models (defaultPosition, custom names, etc.)
  // Models are auto-discovered from the server via api/models.php
  glbModelOverrides: {
    'infrafem_sofistik_csm': { name: 'infraFEM Sofistik CSM',
      defaultPosition: { lon: -79.8864, lat: 40.023979, height: 204.0863013479 }, defaultHeading: 130, defaultScale: 1.0 },
    'skyscraper': { name: 'Skyscraper',
      defaultPosition: { lon: 11.5222925, lat: 48.1461854, height: 568.25 }, defaultHeading: 0, defaultScale: 0.2576 },
    'hotel': { name: 'Hotel',
      defaultPosition: { lon: 18.73748115603791, lat: 47.79377114600743, height: 146.6570135151963 }, defaultHeading: 0, defaultScale: 1.0 },
    'brooklyn_blender': { name: 'Brooklyn Bridge (Blender)' },
    'cube_10meter': { name: 'Cube 10m' },
    'freecad': { name: 'FreeCAD' },
    'gordie_howe_bridge_geopogo': { name: 'Gordie Howe Bridge' },
    'manhattan_blender': { name: 'Manhattan (Blender)' },
    'noise_barrier_full_1': { name: 'Noise Barrier 1' },
    'noise_barrier_full_2': { name: 'Noise Barrier 2' },
    'sbp_benin': { name: 'SBP Benin' },
    'sbp_heidelberg_blender_gltf': { name: 'SBP Heidelberg' },
    'ep_sparkassemzweisenau_highpoly_filtered_tiled': { name: 'Baugrube Sparkasse Mainz-Weisenau' },
  },

  // Auto-discovered model list (populated by fetchGLBModels)
  glbModels: [],

  // Fetch GLB models from server and merge with overrides
  async fetchGLBModels() {
    try {
      const resp = await fetch('api/models.php');
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const serverModels = await resp.json();
      this.glbModels = serverModels.map(m => {
        const overrides = this.glbModelOverrides[m.id] || {};
        return { ...m, ...overrides };
      });
      console.log(`📦 Auto-discovered ${this.glbModels.length} GLB/glTF models`);
    } catch (err) {
      console.warn('⚠️ Could not fetch model list, using empty list:', err.message);
      this.glbModels = [];
    }
    return this.glbModels;
  },

  // IFC detection reads the first loaded tiles. When none with features is ready at
  // the timed check (camera elsewhere, slow network, a geobim tiler 1.9 tileset
  // whose root has no content), detect again as tiles load instead of giving up.
  detectIFCWhenTilesLoad(assetData) {
    const tileset = assetData && assetData.tileset;
    if (!tileset || assetData.ifcPropertyName || assetData.isPointCloud || assetData._ifcDetectRetry ||
        typeof this.detectIFCProperties !== 'function') return;
    let busy = false;
    const stop = () => { if (assetData._ifcDetectRetry) { assetData._ifcDetectRetry(); assetData._ifcDetectRetry = null; } };
    assetData._ifcDetectRetry = tileset.tileLoad.addEventListener(async (tile) => {
      if (busy || !tile.content || !tile.content.featuresLength) return;
      if (assetData.ifcPropertyName || assetData.isPointCloud || tileset.isDestroyed()) return stop();
      busy = true;
      try {
        const detected = await this.detectIFCProperties(tileset);
        if (detected && !assetData.ifcPropertyName) {
          stop();
          assetData.ifcPropertyName = detected;
          if (typeof this.applyIFCFilter === 'function') await this.applyIFCFilter();
        } else if (detected) stop();
      } catch (e) {
        console.warn('IFC detection retry failed:', e.message);
      } finally {
        busy = false;
      }
    });
  },

  // Load a self-hosted 3D Tiles tileset (e.g. py3dtiles output, discovered by
  // api/models.php alongside GLBs — see fetchGLBModels/loadGLBAsset). Unlike the
  // GLB point-cloud wrapper (_loadGLBPointCloudAsTileset), there's no synthetic
  // tileset.json to build: it already exists on disk with its own root.transform,
  // so position/heading come from that file, not from `position` — reposition
  // afterwards the same way as any other tileset asset (gizmo or the heading
  // slider on the asset card, both drive updateAssetPlacement()).
  async loadTilesetAsset(modelDef, position) {
    const assetId = 'glb_' + modelDef.id;
    if (this.loadedAssets.has(assetId)) {
      this.updateStatus('Model already loaded', 'warning');
      return;
    }

    this.updateStatus(`Loading ${modelDef.name}...`, 'loading');

    try {
      const tileset = await Cesium.Cesium3DTileset.fromUrl(modelDef.file);
      this.viewer.scene.primitives.add(tileset);

      // Same render setup as Ion models (loadSelectedAsset): lighting, environment
      // map, active performance preset, image-based lighting. Without it, server
      // models ran with Cesium's defaults (maximumScreenSpaceError 16, no preset).
      this.enableTilesetLighting(tileset);
      if (typeof this.configureDynamicEnvMaps === 'function') {
        this.configureDynamicEnvMaps(tileset);
      }
      if (this._currentPerformanceSettings) {
        this.applySettingsToTileset(tileset, this._currentPerformanceSettings);
      }
      if (typeof this.applyIBLToTileset === 'function') {
        this.applyIBLToTileset(tileset);
      }

      const assetData = {
        id: assetId,
        name: modelDef.name,
        model: null,
        tileset: tileset,
        visible: true,
        opacity: 1.0,
        type: '3DTILES',
        isGLB: false,
        isPointCloud: false,
        modelDef: modelDef,
        isWEA: false
      };

      this.loadedAssets.set(assetId, assetData);

      if (typeof this.initAssetPlacement === 'function') {
        this.initAssetPlacement(assetData);
      }

      this.viewer.camera.flyToBoundingSphere(tileset.boundingSphere, { duration: 1.5 });

      if (window.BimViewerUI && typeof BimViewerUI.createAssetControls === 'function') {
        BimViewerUI.createAssetControls(assetId);
      }

      this.updateStatus(`Loaded: ${modelDef.name}`, 'success');
      console.log(`✅ Self-hosted tileset loaded: ${modelDef.name}`);

      // Point-cloud detection needs tile content, which (unlike the tileset.json
      // structure itself) loads lazily as tiles come into view — retry a couple
      // times shortly after, same reasoning as the Ion-asset loading path.
      const detectPointCloud = () => {
        if (assetData.isPointCloud) return true;
        if (typeof this.isPointCloudTileset === 'function' && this.isPointCloudTileset(tileset)) {
          assetData.isPointCloud = true;
          console.log(`☁️ Asset ${assetId} detected as point cloud`);
          if (typeof this.applyPointCloudSettings === 'function') {
            this.applyPointCloudSettings(tileset);
          }
          return true;
        }
        return false;
      };
      if (!detectPointCloud()) {
        setTimeout(detectPointCloud, 1500);
        setTimeout(detectPointCloud, 4000);
        // IFC tilesets from the geobim tiler carry ion-style metadata
        // (className, globalId, Pset_*): detect them like the Ion loading path
        // does (see ~1190), so IFC filters, sequencing and StageTwin apply.
        setTimeout(async () => {
          // the asset may be gone already (scene switched within 4.5 s)
          if (tileset.isDestroyed() || assetData.isPointCloud || assetData.ifcPropertyName ||
              typeof this.detectIFCProperties !== 'function') return;
          const detected = await this.detectIFCProperties(tileset);
          if (detected) {
            assetData.ifcPropertyName = detected;
            if (typeof this.applyIFCFilter === 'function') await this.applyIFCFilter();
          } else {
            this.detectIFCWhenTilesLoad(assetData);
          }
        }, 4500);
      }

    } catch (error) {
      console.error('❌ Tileset load failed:', error);
      this.updateStatus(`Tileset load failed: ${error.message}`, 'error');
    }
  },

  async loadGLBAsset(modelDef, position) {
    // Self-hosted 3D Tiles tilesets (api/models.php marks them type: 'TILESET',
    // discovered alongside GLBs so both share one dropdown/one entry point) go
    // through a completely different loader — no glTF to inspect or wrap, it's
    // already a tileset.
    if (modelDef.type === 'TILESET') {
      return this.loadTilesetAsset(modelDef, position);
    }

    const assetId = 'glb_' + modelDef.id;
    if (this.loadedAssets.has(assetId)) {
      this.updateStatus('Model already loaded', 'warning');
      return;
    }

    this.updateStatus(`Loading ${modelDef.name}...`, 'loading');

    try {
      // Use model default position, then override, then camera fallback
      if (!position && modelDef.defaultPosition) {
        position = { ...modelDef.defaultPosition };
      }
      if (!position) {
        const cam = this.viewer.camera;
        const ray = cam.getPickRay(new Cesium.Cartesian2(
          this.viewer.canvas.clientWidth / 2,
          this.viewer.canvas.clientHeight / 2
        ));
        const hit = this.viewer.scene.globe.pick(ray, this.viewer.scene);
        if (hit) {
          const carto = Cesium.Cartographic.fromCartesian(hit);
          position = {
            lon: Cesium.Math.toDegrees(carto.longitude),
            lat: Cesium.Math.toDegrees(carto.latitude),
            height: carto.height || 0
          };
        } else {
          position = { lon: 10.0, lat: 50.0, height: 0 };
        }
      }

      const url = modelDef.file;

      // Detect point clouds up front — BEFORE loading anything — so a large point
      // cloud never gets downloaded twice (once as a Model that gets discarded, once
      // as tileset content). If it is one, wrap it as a 3D Tiles tileset instead of a
      // plain Model (see _loadGLBPointCloudAsTileset for why); only fall through to
      // the Model path below if that wrapping itself fails, keeping isPointCloudGLB
      // true so the Model-side point-cloud handling further down still applies as a
      // safety net (skip the concrete PBR shader, keep original vertex RGB).
      let isPointCloudGLB = false;
      let ownMaterials = false;
      if (!modelDef.isWEA) {
        const inspection = await this._inspectGLBForPointCloud(url);
        isPointCloudGLB = inspection.isPointCloud;
        ownMaterials = !!inspection.ownMaterials;
        if (isPointCloudGLB) {
          try {
            return await this._loadGLBPointCloudAsTileset(assetId, modelDef, position, inspection.boundingSphere);
          } catch (tilesetError) {
            console.warn(`⚠️ Point-cloud tileset wrapping failed for ${modelDef.name}, falling back to GLB Model rendering:`, tilesetError.message);
          }
        }
      }

      const initialHeading = modelDef.defaultHeading || 0;
      const initialScale = modelDef.defaultScale || 1.0;
      const modelMatrix = Cesium.Transforms.headingPitchRollToFixedFrame(
        Cesium.Cartesian3.fromDegrees(position.lon, position.lat, position.height),
        new Cesium.HeadingPitchRoll(Cesium.Math.toRadians(initialHeading), 0, 0)
      );

      const model = await Cesium.Model.fromGltfAsync({
        url: url,
        modelMatrix: modelMatrix,
        scale: initialScale,
        minimumPixelSize: 0,
        maximumScale: 20000,
        shadows: Cesium.ShadowMode.ENABLED,
        silhouetteColor: Cesium.Color.LIME,
        silhouetteSize: 0.0
      });

      this.viewer.scene.primitives.add(model);

      const defaultAnimSpeed = 0.3;
      let hasAnimations = !!modelDef.animated;

      // Auto-detect animations: try to add all, check if any were found
      // Uses wall-clock time so animations play even when scene clock is paused (shadow timeline)
      model.readyEvent.addEventListener(() => {
        try {
          const assetData = this.loadedAssets.get(assetId);

          // WEA models: skip addAll/removeAll — multiple turbines from the same GLB URL share
          // Cesium's ResourceCache, so removeAll() on one instance clears all others too.
          // Mark as animated directly; _restartGLBAnimations handles playback when user starts.
          if (assetData && assetData.isWEA) {
            assetData.animated = true;
            assetData.animPlaying = false;
            hasAnimations = true;
            console.log(`🎬 WEA animation capability confirmed for ${modelDef.name}`);
            const cardEl = document.getElementById(`asset_${assetId}`);
            if (cardEl && window.BimViewerUI) {
              cardEl.remove();
              BimViewerUI.createAssetControls(assetId);
            }
            return;
          }

          const startRealTime = performance.now() / 1000.0;
          const wallClockAnimTime = function(duration, seconds) {
            if (!duration || duration <= 0) return 0;
            const elapsed = performance.now() / 1000.0 - startRealTime;
            return (elapsed * defaultAnimSpeed) % duration;
          };
          const anims = model.activeAnimations.addAll({
            loop: Cesium.ModelAnimationLoop.REPEAT,
            multiplier: 1.0,
            animationTime: wallClockAnimTime
          });
          if (anims.length > 0) {
            hasAnimations = true;
            model._glbAnimCount = anims.length;
            if (assetData) {
              assetData.animated = true;
              assetData.animPlaying = true;
            }
            console.log(`🎬 GLB ${anims.length} animations auto-detected for ${modelDef.name} (speed: ${defaultAnimSpeed}x)`);
            // Re-render asset card to show animation controls
            const cardEl = document.getElementById(`asset_${assetId}`);
            if (cardEl && window.BimViewerUI) {
              cardEl.remove();
              BimViewerUI.createAssetControls(assetId);
            }
          } else {
            // No animations found — clean up
            model.activeAnimations.removeAll();
            console.log(`ℹ️ GLB ${modelDef.name}: no embedded animations`);
          }
        } catch (err) {
          console.warn(`⚠️ GLB animation init failed:`, err.message);
        }
      });

      const assetData = {
        id: assetId,
        name: modelDef.name,
        model: model,       // Cesium.Model (not tileset)
        tileset: null,       // null — this is a GLB, not 3D Tiles
        visible: true,
        opacity: 1.0,
        type: 'GLB',
        isGLB: true,
        animated: hasAnimations,
        animSpeed: 0.3,
        animPlaying: hasAnimations,
        position: { ...position },
        heading: initialHeading,
        scale: initialScale,
        pbrEnabled: !isPointCloudGLB && !ownMaterials,
        ownMaterials: ownMaterials,
        modelDef: modelDef,
        isWEA: !!modelDef.isWEA,
        isPointCloud: isPointCloudGLB
      };

      // Apply PBR concrete shader for non-WEA, non-point-cloud models (turbines have own
      // PBR textures; point clouds carry per-vertex RGB via COLOR_0 that the procedural
      // concrete material would otherwise overwrite, rendering them monochrome).
      if (ownMaterials) {
        console.log(`🎨 GLB ${modelDef.name} has its own materials — keeping them (no concrete shader)`);
      } else if (!modelDef.isWEA && !isPointCloudGLB) {
        model.customShader = this._getConcreteShader();
      } else if (isPointCloudGLB) {
        console.log(`🎨 GLB point cloud detected for ${modelDef.name} — keeping original vertex colors`);
        if (typeof this.applyPointCloudSettingsToModel === 'function') {
          this.applyPointCloudSettingsToModel(model);
        }
      }

      this.loadedAssets.set(assetId, assetData);
      if (typeof this.applyIBLToModel === 'function') this.applyIBLToModel(assetData);

      // Fly to model (WEA models fly after terrain clamping)
      if (!modelDef.isWEA) {
        const boundingSphere = new Cesium.BoundingSphere(
          Cesium.Cartesian3.fromDegrees(position.lon, position.lat, position.height),
          200
        );
        this.viewer.camera.flyToBoundingSphere(boundingSphere, { duration: 1.5 });
      }

      if (window.BimViewerUI && typeof BimViewerUI.createAssetControls === 'function') {
        BimViewerUI.createAssetControls(assetId);
      }

      this.updateStatus(`Loaded: ${modelDef.name}`, 'success');
      console.log(`✅ GLB loaded: ${modelDef.name} at ${position.lon.toFixed(5)}, ${position.lat.toFixed(5)}`);

    } catch (error) {
      console.error('❌ GLB load failed:', error);
      this.updateStatus(`GLB load failed: ${error.message}`, 'error');
    }
  },

  updateGLBPosition(assetId) {
    const assetData = this.loadedAssets.get(assetId);
    if (!assetData || !assetData.isGLB || !assetData.model) return;

    const pos = assetData.position;
    const heading = Cesium.Math.toRadians(assetData.heading || 0);
    const hpr = new Cesium.HeadingPitchRoll(heading, 0, 0);
    const origin = Cesium.Cartesian3.fromDegrees(pos.lon, pos.lat, pos.height);

    const modelMatrix = Cesium.Transforms.headingPitchRollToFixedFrame(origin, hpr);
    Cesium.Matrix4.multiplyByUniformScale(modelMatrix, assetData.scale || 1.0, modelMatrix);
    assetData.model.modelMatrix = modelMatrix;
    // Scale is baked into modelMatrix above; force model.scale = 1 so it isn't
    // applied a second time (load sets model.scale = defaultScale). Without this,
    // models with defaultScale != 1 shrink by scale² on every reposition.
    assetData.model.scale = 1.0;
  },

  // ---- Generic asset placement (regular 3D Tiles) — Gizmo Step 1 ----
  // Mirror of updateGLBPosition for non-GLB tilesets. Ion assets bake their
  // georef into root.transform (kept read-only); we compose an ENU frame at the
  // target placement with inverse(root.transform) so the tileset origin lands
  // exactly where requested. Pattern proven in animationManager.js:232.
  // LIVE ONLY (no Firestore persistence yet). Non-cumulative: always rebuilt
  // from assetData.placement, so gizmo Z-axis and z-offset can share the field.
  initAssetPlacement(assetData) {
    const tileset = assetData && assetData.tileset;
    if (!tileset || !tileset.root || !tileset.root.transform) return null;

    // Prefer the root.transform ECEF origin (Ion georef frame). Fall back to the
    // bounding-sphere center for tilesets whose geometry carries ECEF coords with
    // an identity root.transform.
    let originECEF = Cesium.Matrix4.getTranslation(tileset.root.transform, new Cesium.Cartesian3());
    // `trusted` = origin came from a real root.transform translation (Ion georef
    // frame), so ENU(origin, heading) × inverse(root.transform) ≈ identity and the
    // placement can safely become the single writer of modelMatrix (z-offset
    // reconciliation). The bounding-sphere fallback re-orients to ENU on first
    // edit, so those assets stay on the legacy z-offset translation path.
    let trusted = !!(originECEF && Cesium.Cartesian3.magnitude(originECEF) >= 1.0);
    if (!trusted) {
      originECEF = tileset.boundingSphere && tileset.boundingSphere.center
        ? Cesium.Cartesian3.clone(tileset.boundingSphere.center) : null;
    }
    if (!originECEF || Cesium.Cartesian3.magnitude(originECEF) < 1.0) return null;

    const carto = Cesium.Cartographic.fromCartesian(originECEF);
    if (!carto) return null;

    // The heading already baked into root.transform (IfcMapConversion rotation,
    // grid convergence, a placement saved in geobim.app). Starting from 0 made
    // the first gizmo move / heading change snap the model back to north.
    // Range 0–360 like the heading slider; pitch/roll are not kept (tilesets
    // from our tiler and Ion have none).
    let heading = 0;
    // Frame the placement is measured against. undefined = root.transform
    // itself (an ENU frame: Ion, geoBIM Tiler, a saved placement of those).
    // A root.transform that is not an ENU frame — py3dtiles writes the points
    // in ECEF axes with a pure translation, so read as ENU it has a heading of
    // ~105° and ~40° pitch in Munich — gets ENU(origin, base heading) instead,
    // and every edit is applied relative to it. Using inverse(root.transform)
    // there rotated the whole cloud by that frame (tilted, floating).
    let baseFrame;
    if (trusted) {
      const hpr = Cesium.Transforms.fixedFrameToHeadingPitchRoll(tileset.root.transform);
      const tilted = !hpr || Math.abs(hpr.pitch) > 0.01 || Math.abs(hpr.roll) > 0.01;
      if (!tilted && isFinite(hpr.heading)) {
        heading = Cesium.Math.toDegrees(Cesium.Math.zeroToTwoPi(hpr.heading));
        if (heading > 359.9995) heading = 0;
        if (Math.abs(hpr.pitch) > 1e-4 || Math.abs(hpr.roll) > 1e-4) {
          console.warn(`📐 ${assetData.name}: root.transform has pitch/roll, only the heading is kept`);
        }
      } else if (tilted) {
        // Heading of a placement saved in geobim.app (placement-save.php keeps
        // it in asset.extras.placement), else north
        const ex = tileset.asset && tileset.asset.extras && tileset.asset.extras.placement;
        const saved = ex && ex.source === 'saved in geobim.app' && isFinite(ex.heading) ? Number(ex.heading) : 0;
        heading = ((saved % 360) + 360) % 360;
        baseFrame = Cesium.Transforms.headingPitchRollToFixedFrame(
          originECEF, new Cesium.HeadingPitchRoll(Cesium.Math.toRadians(heading), 0, 0));
        console.log(`📐 ${assetData.name}: root.transform is not an ENU frame (ECEF tileset) — placement relative to its origin`);
      }
    }

    assetData.placement = {
      position: {
        lon: Cesium.Math.toDegrees(carto.longitude),
        lat: Cesium.Math.toDegrees(carto.latitude),
        height: carto.height
      },
      heading: heading,
      // Original georef height — the zero-offset reference so the z-offset slider
      // ("relative to original") and the gizmo Z-handle share placement.height.
      baseHeight: carto.height,
      trusted: trusted,
      baseFrame: baseFrame
    };
    console.log(`📐 Placement baseline for ${assetData.name}: ` +
      `${assetData.placement.position.lon.toFixed(5)}, ${assetData.placement.position.lat.toFixed(5)}, ` +
      `h=${assetData.placement.position.height.toFixed(2)}, heading=${heading.toFixed(2)}°`);
    return assetData.placement;
  },

  updateAssetPlacement(assetId) {
    const assetData = this.loadedAssets.get(assetId);
    if (!assetData || assetData.isGLB || !assetData.tileset) return;

    const tileset = assetData.tileset;
    if (!tileset.root || !tileset.root.transform) return;

    const p = assetData.placement;
    if (!p) return;

    const heading = Cesium.Math.toRadians(p.heading || 0);
    const hpr = new Cesium.HeadingPitchRoll(heading, 0, 0);
    const origin = Cesium.Cartesian3.fromDegrees(p.position.lon, p.position.lat, p.position.height);
    const enu = Cesium.Transforms.headingPitchRollToFixedFrame(origin, hpr);

    // Relative to the starting frame: root.transform (ENU tilesets) or the
    // frame initAssetPlacement built for ECEF tilesets — identity until edited
    const base = p.baseFrame || tileset.root.transform;
    const baseInverse = Cesium.Matrix4.inverse(base, new Cesium.Matrix4());
    tileset.modelMatrix = Cesium.Matrix4.multiply(enu, baseInverse, new Cesium.Matrix4());
  },

  // Restart all GLB animations with a new multiplier (multiplier is read-only,
  // so we must removeAll + re-add). Optional animationTime callback for freeze.
  // Safely restart GLB animations — defers addAll to next frame to avoid
  // CesiumJS crash when evaluating new animations mid-render at t=0.
  // Uses animationTime callback so animations run on wall-clock time,
  // independent of the Cesium scene clock (shadow timeline).
  _restartGLBAnimations(assetData, multiplier, opts) {
    const model = assetData.model;
    if (!model) return;
    model.activeAnimations.removeAll();

    // Wall-clock based animation time — immune to scene clock changes
    const startRealTime = performance.now() / 1000.0;
    const wallClockAnimTime = function(duration, seconds) {
      if (!duration || duration <= 0) return 0;
      const elapsed = performance.now() / 1000.0 - startRealTime;
      return (elapsed * multiplier) % duration;
    };

    requestAnimationFrame(() => {
      try {
        const loop = (opts && opts.loop !== undefined) ? opts.loop : Cesium.ModelAnimationLoop.REPEAT;
        const animTime = (opts && opts.animationTime) ? opts.animationTime : wallClockAnimTime;

        // addAll returns the added ModelAnimation objects; 0 means model has no animations
        const added = model.activeAnimations.addAll({ loop, multiplier: 1.0, animationTime: animTime });

        if (added.length === 0 && !opts) {
          // Fallback: try by index (some Cesium builds need explicit index)
          try {
            model.activeAnimations.add({ index: 0, loop, multiplier: 1.0, animationTime: animTime });
          } catch (e2) {
            // Last resort: plain multiplier (depends on scene clock, but better than nothing)
            model.activeAnimations.addAll({ loop, multiplier });
          }
        }
      } catch (e) {
        // Plain multiplier fallback — scene-clock-dependent but functional
        try {
          model.activeAnimations.addAll({ loop: Cesium.ModelAnimationLoop.REPEAT, multiplier });
        } catch (e2) {
          console.warn('⚠️ _restartGLBAnimations failed:', e.message);
        }
      }
    });
  },

  setGLBAnimationSpeed(assetId, speed) {
    const assetData = this.loadedAssets.get(assetId);
    if (!assetData || !assetData.isGLB) return;
    assetData.animSpeed = speed;
    if (assetData.animPlaying) {
      this._restartGLBAnimations(assetData, speed);
    }
  },

  toggleGLBAnimation(assetId) {
    const assetData = this.loadedAssets.get(assetId);
    if (!assetData || !assetData.isGLB || !assetData.model) return;

    if (assetData.animPlaying) {
      // Pause — just remove all animations, model keeps rest pose (all visible)
      assetData.model.activeAnimations.removeAll();
      assetData.animPlaying = false;
    } else {
      // Play — restart with current speed
      this._restartGLBAnimations(assetData, assetData.animSpeed || 0.3);
      assetData.animPlaying = true;
    }

    const btn = document.getElementById(`glb_playpause_${assetId}`);
    if (btn) btn.textContent = assetData.animPlaying ? '⏸ Pause' : '▶ Play';
  },

  // Step through GLB animation stages manually (prev/next)
  glbStageStep(assetId, direction) {
    const assetData = this.loadedAssets.get(assetId);
    if (!assetData || !assetData.isGLB || !assetData.model) return;

    const model = assetData.model;

    // Read longest duration from a ModelAnimation. Tries public `.duration`
    // first, falls back to private `_duration`. Returns 0 if unavailable.
    const readDur = (anim) => {
      const d = (anim && (anim.duration || anim._duration)) || 0;
      return Number.isFinite(d) ? d : 0;
    };

    // Detect total animation duration (cached after first successful read)
    if (!assetData._stageDuration) {
      let maxDur = 0;
      // Prefer reading from currently active animations (set up at load time)
      for (let i = 0; i < model.activeAnimations.length; i++) {
        const d = readDur(model.activeAnimations.get(i));
        if (d > maxDur) maxDur = d;
      }
      // Fallback: probe by adding once with multiplier 0
      if (maxDur === 0) {
        try {
          model.activeAnimations.removeAll();
          const probe = model.activeAnimations.addAll({
            loop: Cesium.ModelAnimationLoop.NONE,
            multiplier: 0.0
          });
          for (const a of probe) {
            const d = readDur(a);
            if (d > maxDur) maxDur = d;
          }
        } catch (e) {
          console.warn('⚠️ glbStageStep duration probe failed:', e.message);
        }
      }
      if (maxDur > 0) {
        assetData._stageDuration = maxDur;
        console.log(`🎬 Animation duration: ${maxDur.toFixed(3)}s`);
      } else {
        assetData._stageDuration = 10; // safe fallback
      }
    }

    const totalDuration = assetData._stageDuration;
    const totalStages = Math.max(1, Math.round(totalDuration));

    // First click: if currently playing, jump to current pose's stage instead
    // of jumping to 0. Otherwise start at end (fully built).
    if (assetData._currentStage === undefined) {
      assetData._currentStage = totalStages;
    }
    assetData._currentStage = Math.max(0, Math.min(totalStages, assetData._currentStage + direction));

    // Clamp slightly below duration so loop:NONE doesn't auto-remove the
    // animation when targetTime equals duration exactly.
    const rawTime = (assetData._currentStage / Math.max(1, totalStages)) * totalDuration;
    const targetTime = Math.min(rawTime, totalDuration - 0.001);

    // Freeze the pose by re-adding all animations with a constant animationTime
    // callback. Reuses _restartGLBAnimations which defers addAll to next frame
    // (prevents Cesium crash mid-render).
    this._restartGLBAnimations(assetData, 0, {
      loop: Cesium.ModelAnimationLoop.NONE,
      animationTime: () => targetTime
    });
    assetData.animPlaying = false;

    const btn = document.getElementById(`glb_playpause_${assetId}`);
    if (btn) btn.textContent = '▶ Play';
    const label = document.getElementById(`glb_stage_${assetId}`);
    if (label) label.textContent = `Stage ${assetData._currentStage} / ${totalStages}`;

    console.log(`🎬 Stage ${assetData._currentStage}/${totalStages}  t=${targetTime.toFixed(3)}s`);
  },

  unloadAsset(assetId) {
    const assetData = this.loadedAssets.get(assetId.toString());
    if (!assetData) return;

    if (assetData.isGLB && assetData.model) {
      this.viewer.scene.primitives.remove(assetData.model);
    } else if (assetData.tileset) {
      this._cancelPendingZoom(assetData.tileset);
      this.viewer.scene.primitives.remove(assetData.tileset);
    }

    this.loadedAssets.delete(assetId.toString());

    if (typeof BimViewer.updateZOffsetAssetsList === 'function') {
      setTimeout(() => BimViewer.updateZOffsetAssetsList(), 100);
    }

    const assetDiv = document.getElementById(`asset_${assetId}`);
    if (assetDiv) assetDiv.remove();

    this.updateStatus(`Asset unloaded`, 'success');
  },

  // viewer.flyTo(tileset) stores the tileset as zoom target (one microtask
  // later) and reads its boundingSphere in the next postRender. If the tileset
  // is destroyed in between, Cesium 1.145 throws and stops rendering, and the
  // flyTo promise never settles. There is no public cancel, so mirror
  // CesiumWidget's private cancelZoom() for a zoom that is still pending.
  _cancelPendingZoom(tileset) {
    const widget = this.viewer && this.viewer.cesiumWidget;
    if (!widget || !widget._zoomPromise) return;
    if (widget._zoomTarget !== undefined && widget._zoomTarget !== tileset) return;
    widget._zoomPromise = undefined;
    widget._zoomTarget = undefined;
    widget._zoomOptions = undefined;
    if (typeof widget._completeZoom === 'function') widget._completeZoom(false);
  },

  zoomToAsset(assetId) {
    const assetData = this.loadedAssets.get(assetId.toString());
    if (!assetData) return;

    if (assetData.isGLB && assetData.position) {
      const pos = assetData.position;
      const target = Cesium.Cartesian3.fromDegrees(pos.lon, pos.lat, pos.height);
      this.viewer.camera.flyToBoundingSphere(new Cesium.BoundingSphere(target, 200), { duration: 1.5 });
    } else if (assetData.tileset) {
      this.viewer.flyTo(assetData.tileset);
    }
  },

  toggleAssetVisibility(assetId) {
    const assetData = this.loadedAssets.get(assetId.toString());
    if (!assetData) return;

    assetData.visible = !assetData.visible;

    if (assetData.isGLB && assetData.model) {
      assetData.model.show = assetData.visible;
    } else if (assetData.tileset) {
      assetData.tileset.show = assetData.visible;
    }

    const btn = document.querySelector(`#asset_${assetId} .asset-btn-visibility`);
    if (btn) btn.textContent = assetData.visible ? '👁️' : '🚫';
  },

  updateAssetOpacity(assetId, opacity) {
    const assetData = this.loadedAssets.get(assetId.toString());
    if (!assetData) return;

    assetData.opacity = parseFloat(opacity);

    const valueEl = document.getElementById(`opacityValue_${assetId}`);
    if (valueEl) valueEl.textContent = Math.round(opacity * 100) + '%';

    // GLB models — adjust color alpha
    if (assetData.isGLB && assetData.model) {
      assetData.model.color = Cesium.Color.WHITE.withAlpha(assetData.opacity);
      if (assetData.opacity < 1.0) {
        assetData.model.colorBlendMode = Cesium.ColorBlendMode.MIX;
        assetData.model.colorBlendAmount = 1.0 - assetData.opacity;
      } else {
        assetData.model.colorBlendMode = Cesium.ColorBlendMode.HIGHLIGHT;
        assetData.model.colorBlendAmount = 0.0;
      }
      return;
    }

    // For point clouds, preserve RGB colors - opacity handled differently
    if (assetData.isPointCloud && assetData.tileset) {
      // Keep original RGB colors for point clouds
      // Opacity changes are not fully supported for point clouds to preserve colors
      assetData.tileset.style = undefined;
      console.log(`☁️ Point cloud ${assetId}: RGB colors preserved (opacity slider limited for point clouds)`);
      return;
    }

    // Re-apply the active filter/style so the new opacity takes effect
    if (assetData.ifcPropertyName && typeof this.applyIFCFilter === 'function') {
      this.applyIFCFilter();
    } else if (assetData.categoryPropertyName && typeof this.applyRevitFilter === 'function') {
      this.applyRevitFilter();
    } else if (assetData.tileset) {
      // No IFC/Revit filter — apply opacity directly
      assetData.tileset.style = new Cesium.Cesium3DTileStyle({
        color: `color('white', ${assetData.opacity})`,
        show: true
      });
    }
  },

  initIFCFilter() {
    IFC_ENTITIES.forEach(entity => {
      this.ifcFilter.allEntities.add(entity.entity);
      this.ifcFilter.enabledEntities.add(entity.entity);
    });
  },

  initRevitFilter() {
    REVIT_CATEGORIES.forEach(cat => {
      this.revitFilter.allCategories.add(cat.category);
      this.revitFilter.enabledCategories.add(cat.category);
    });
  },

  applySettingsToTileset(tileset, settings) {
    if (!tileset || tileset.isDestroyed()) return;

    // Detect Google 3D Tiles — skipLevelOfDetail must stay false to avoid
    // visual artifacts (black cracks/lines between tile boundaries)
    const isGoogle = this.googleTiles &&
      (tileset === this.googleTiles.tileset || tileset === this.googleTiles.leftTileset);

    try {
      if (settings.screenSpaceError !== undefined)
        tileset.maximumScreenSpaceError = settings.screenSpaceError;
      // Google 3D Tiles keep the cache of their own presets (googleTilesPresets)
      if (settings.cacheBytes !== undefined && !isGoogle) {
        tileset.cacheBytes = settings.cacheBytes;
        tileset.maximumCacheOverflowBytes = settings.maximumCacheOverflowBytes;
      }
      if (settings.cullRequestsWhileMoving !== undefined)
        tileset.cullRequestsWhileMoving = settings.cullRequestsWhileMoving;
      if (settings.preloadWhenHidden !== undefined)
        tileset.preloadWhenHidden = settings.preloadWhenHidden;
      if (settings.preloadFlightDestinations !== undefined)
        tileset.preloadFlightDestinations = settings.preloadFlightDestinations;
      if (settings.dynamicScreenSpaceError !== undefined)
        tileset.dynamicScreenSpaceError = settings.dynamicScreenSpaceError;

      // skipLevelOfDetail: NEVER set to true for Google 3D Tiles
      // (causes black cracks/lines between tile boundaries — known CesiumJS artifact)
      if (settings.skipLevelOfDetail !== undefined && !isGoogle) {
        tileset.skipLevelOfDetail = settings.skipLevelOfDetail;
      }

      if (isGoogle) {
        console.log('ℹ️ Google 3D Tiles: skipLevelOfDetail protected (stays false)');
      }
    } catch (e) {
      // Read-only tileset — skip silently
    }
  },

  // Key of the preset the viewer starts with: the one last picked in Settings
  // (ui-settings-section.js stores it), otherwise Balanced, Performance on phones
  // and tablets — touch as primary pointer without hover (also iPadOS, which
  // reports itself as a Mac; touch laptops have a mouse or touchpad as primary pointer)
  startPresetKey() {
    try {
      const saved = localStorage.getItem('geoBIM_settings_performance');
      if (saved && CONFIG.performance.presets[saved]) return saved;
    } catch (e) {
      // storage unavailable — fall back to the device default
    }
    const touchFirst = !!(window.matchMedia &&
      window.matchMedia('(pointer: coarse) and (hover: none)').matches);
    return touchFirst
      ? CONFIG.performance.startPresetMobile
      : CONFIG.performance.startPreset;
  },

  applyPerformanceSettings(settings) {
    const scene = this.viewer.scene;
    scene.postProcessStages.fxaa.enabled = settings.enableFXAA;
    scene.msaaSamples = settings.enableMSAA ? 4 : 1;
    const fxaaBtn = document.getElementById('toggleFXAA');
    if (fxaaBtn) {
      fxaaBtn.classList.toggle('active', !!settings.enableFXAA);
      const fxaaLabel = fxaaBtn.querySelector('span:last-child');
      if (fxaaLabel) fxaaLabel.textContent = settings.enableFXAA ? 'FXAA ON' : 'FXAA';
    }
    scene.highDynamicRange = settings.enableHDR;
    scene.globe.enableLighting = settings.enableLighting;
    scene.skyAtmosphere.show = settings.enableAtmosphere;
    scene.shadowMap.enabled = settings.enableShadows;
    if (settings.shadowMaxDistance) {
      scene.shadowMap.maximumDistance = settings.shadowMaxDistance;
    }
    // Also set while shadows are off: Dynamic Lighting (lighting.js) switches
    // them on later with this size
    if (settings.shadowSize) {
      scene.shadowMap.size = settings.shadowSize;
    }
    if (settings.enableShadows) {
      scene.shadowMap.normalOffset = true;
      scene.shadowMap.softShadows = true;
      BimViewer.applyShadowBias(scene);
    }

    // Re-apply IBL after performance settings change
    if (typeof BimViewer.applyIBLToAll === 'function') {
      setTimeout(() => BimViewer.applyIBLToAll(), 100);
    }

    // Ambient Occlusion
    const ao = scene.postProcessStages.ambientOcclusion;
    if (ao) {
      ao.enabled = !!settings.enableSSAO;
      if (ao.enabled && settings.ssaoIntensity !== undefined) {
        ao.uniforms.intensity = settings.ssaoIntensity;
        ao.uniforms.bias = settings.ssaoBias;
        ao.uniforms.lengthCap = settings.ssaoLengthCap;
        ao.uniforms.directionCount = settings.ssaoDirectionCount;
        ao.uniforms.stepCount = settings.ssaoStepCount;
        this.syncAOSliders(ao.uniforms);
      }
      // Update UI toggle state
      const aoBtn = document.getElementById('toggleAO');
      const aoControls = document.getElementById('aoControls');
      if (aoBtn) {
        aoBtn.classList.toggle('active', ao.enabled);
        aoBtn.innerHTML = ao.enabled
          ? '<span class="modern-btn-icon">🌑</span><span>SSAO ON</span>'
          : '<span class="modern-btn-icon">🌑</span><span>Enable SSAO</span>';
      }
      if (aoControls) {
        aoControls.style.display = ao.enabled ? 'block' : 'none';
      }
    }

    // Apply tileset-level settings to all currently loaded tilesets
    if (this.loadedAssets) {
      this.loadedAssets.forEach((asset) => {
        if (asset.tileset) this.applySettingsToTileset(asset.tileset, settings);
      });
    }

    // Apply to all scene primitives (Google 3D Tiles, OSM Buildings, etc.)
    const primitives = scene.primitives;
    for (let i = 0; i < primitives.length; i++) {
      const prim = primitives.get(i);
      if (prim instanceof Cesium.Cesium3DTileset) {
        this.applySettingsToTileset(prim, settings);
      }
    }

    // Store current settings so newly loaded tilesets can be configured on load
    this._currentPerformanceSettings = settings;

    // --- PostFX: Cinematic mode integration ---
    if (settings.enableCinematicPostFX && window.GEOBIM_POSTFX) {
      GEOBIM_POSTFX.activateCinematic();
    } else if (window.GEOBIM_POSTFX) {
      GEOBIM_POSTFX.deactivateCinematic();
    }

    // Render resolution per preset (maxPixelRatio, supersampling) — render-resolution.js;
    // without it, CSS pixel resolution as before
    if (typeof this.applyRenderResolution === 'function') {
      this.applyRenderResolution(settings);
    } else {
      this.viewer.resolutionScale = 1.0;
    }

    console.log('✅ Performance settings applied:', {
      screenSpaceError: settings.screenSpaceError,
      skipLevelOfDetail: settings.skipLevelOfDetail,
      dynamicScreenSpaceError: settings.dynamicScreenSpaceError,
      cacheMB: settings.cacheBytes / (1024 * 1024),
      shadowSize: settings.shadowSize,
      cinematic: !!settings.enableCinematicPostFX,
      resolutionScale: this.viewer.resolutionScale
    });
  },

  // Show preset AO values on the Settings sliders (ui-settings-section.js)
  syncAOSliders(uniforms) {
    const fields = [
      ['aoIntensity', uniforms.intensity, 1],
      ['aoBias', uniforms.bias, 2],
      ['aoLengthCap', uniforms.lengthCap, 2],
      ['aoDirection', uniforms.directionCount, 0],
      ['aoStep', uniforms.stepCount, 0]
    ];
    fields.forEach(([id, value, digits]) => {
      if (typeof value !== 'number') return;
      const slider = document.getElementById(id + 'Slider');
      const label = document.getElementById(id + 'Value');
      if (slider) slider.value = value;
      if (label) label.textContent = value.toFixed(digits);
    });
  },

  toggleGlobeTransparency() {
    this.globeTransparency.enabled = !this.globeTransparency.enabled;
    this.viewer.scene.globe.translucency.enabled = this.globeTransparency.enabled;
    
    if (this.globeTransparency.enabled) {
      this.setGlobeTransparency(this.globeTransparency.currentAlpha);
    }
  },

  setGlobeTransparency(alpha) {
    this.globeTransparency.currentAlpha = alpha;
    const globe = this.viewer.scene.globe;
    globe.translucency.enabled = true;
    globe.translucency.frontFaceAlpha = alpha;
    globe.translucency.backFaceAlpha = alpha;
  },

  setGlobeFadeByDistance(nearDistance, nearAlpha, farDistance, farAlpha) {
    const globe = this.viewer.scene.globe;
    
    if (nearDistance === null) {
      globe.translucency.frontFaceAlphaByDistance = undefined;
      globe.translucency.backFaceAlphaByDistance = undefined;
      return;
    }
    
    globe.translucency.frontFaceAlphaByDistance = new Cesium.NearFarScalar(nearDistance, nearAlpha, farDistance, farAlpha);
    globe.translucency.backFaceAlphaByDistance = new Cesium.NearFarScalar(nearDistance, nearAlpha, farDistance, farAlpha);
  },

  toggleUndergroundView() {
    this.undergroundMode.enabled = !this.undergroundMode.enabled;
    const scene = this.viewer.scene;
    
    scene.screenSpaceCameraController.enableCollisionDetection = !this.undergroundMode.enabled;
    scene.globe.depthTestAgainstTerrain = !this.undergroundMode.enabled;
    this.viewer.scene.screenSpaceCameraController.minimumZoomDistance = this.undergroundMode.enabled ? 0.1 : 1.0;
  },

  flyToUnderground(longitude, latitude, height, heading = 0, pitch = -45) {
    this.viewer.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(longitude, latitude, height),
      orientation: {
        heading: Cesium.Math.toRadians(heading),
        pitch: Cesium.Math.toRadians(pitch),
        roll: 0.0
      },
      duration: 3.0
    });
  },

  updateStatus(message, type = 'success') {
    const statusIndicator = document.querySelector('.status-indicator');
    if (!statusIndicator) return;
    
    statusIndicator.textContent = message;
    statusIndicator.className = `status-indicator ${type}`;
    statusIndicator.style.display = 'block';
    
    setTimeout(() => {
      statusIndicator.style.display = 'none';
    }, 3000);
  },

  enableTilesetLighting(tileset) {
    if (!tileset) return;

    try {
      // IBL is now handled by ibl.js via imageBasedLightingFactor
      // (.enabled and .luminanceAtZenith were removed in CesiumJS 1.123)
      // Point clouds stay without shadows (pointcloud.js applyPointCloudSettings)
      const isPointCloud = typeof this.isPointCloudTileset === 'function' && this.isPointCloudTileset(tileset);
      if (this.lighting?.enabled && !isPointCloud) {
        tileset.shadows = Cesium.ShadowMode.ENABLED;
      }
    } catch (error) {
      console.warn('Could not enable lighting for tileset:', error.message);
    }
  },

  updateModeIndicator() {
    const indicator = document.getElementById('modeIndicator');
    if (indicator && this.drawing.active) {
      indicator.classList.add('active');
      indicator.innerHTML = `✏️ DRAWING MODE - Points: ${this.drawing.positions.length}`;
    } else if (indicator) {
      indicator.classList.remove('active');
    }
  },

  updateClippingModeUI() {
    const btn = document.getElementById('toggleClipMode');
    if (btn) {
      btn.textContent = this.drawing.clipBoth ? '🌍 Buildings + Terrain' : '🏙️ Buildings Only';
      btn.classList.toggle('active', this.drawing.clipBoth);
    }
  },

  fixGlobeVisibility() {
    console.log('🔧 Fixing globe visibility...');
    const scene = this.viewer.scene;

    // Don't restore globe if Google 3D Tiles are active (they replace the globe)
    if (this.googleTiles.enabled) return;

    scene.globe.show = true;
    scene.skyBox.show = true;
    scene.skyAtmosphere.show = true;
    scene.sun.show = true;
    scene.moon.show = true;
    
    if (this.viewer.imageryLayers.length === 0) {
      try {
        const osmProvider = new Cesium.OpenStreetMapImageryProvider({
          url: 'https://a.tile.openstreetmap.org/',
          maximumLevel: 19
        });
        this.viewer.imageryLayers.addImageryProvider(osmProvider);
      } catch (error) {
        console.error('❌ Failed to add OSM imagery:', error.message);
      }
    }
    
    scene.requestRender();
    this.updateStatus('Globe visibility restored', 'success');
  }
};

// Expose globally
window.BimViewer = BimViewer;
window.CONFIG = CONFIG;
window.IFC_ENTITIES = IFC_ENTITIES;
window.REVIT_CATEGORIES = REVIT_CATEGORIES;
window.CATEGORY_DE_TO_EN = CATEGORY_DE_TO_EN;
window.FILTER_UNLISTED = FILTER_UNLISTED;
window.mapCategoryToEnglish = mapCategoryToEnglish;

console.log('✅ BimViewer object created (v3.3.2 - Dynamic Ion Token)');

// Global Error Handler
window.addEventListener('error', function(event) {
  if (event.error && event.error.message && event.error.message.includes('propertiesBySemantic')) {
    console.warn('⚠️ Property/Semantic error caught globally');
    event.preventDefault();
    event.stopPropagation();
    
    if (window.BimViewer && window.BimViewer.viewer) {
      try {
        window.BimViewer.viewer.scene.requestRender();
      } catch (restartError) {
        console.error('Failed to restart rendering:', restartError);
      }
    }
    return false;
  }
}, true);

// ✅ CHANGED: Don't auto-init - wait for auth and token
// BimViewer.init() will be called from index.html after login + token entry
console.log('✅ Core module v3.3.2 loaded - Waiting for auth and Ion Token...');
