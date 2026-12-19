/**
 * Unit Tests for Freshness Dashboard Module
 *
 * Tests legend DOM structure, popup HTML classes, layer creation,
 * activation/deactivation lifecycle, and registry integration.
 *
 * Validates: Requirements 3.9, 6.5
 *
 * @jest-environment jsdom
 */

var RealL = require('leaflet');
var mockLayers;
var mockGroups;
var mockFills;
var mockMap;

var COLORS = {
  green1: '#07753f', warningYellow: '#ffb200', warningYellowDark: '#b07a00',
  dangerRed: '#c40200', purple1: '#69599b', dashboardLineHalo: '#ffffff'
};

// A line as dashboard-line-styles.js creates it: L.polyline(latlngs, options),
// restyled with setStyle when its pattern is fitted.
function createMockLine(latlngs, opts) {
  var layer = {
    latlngs: latlngs,
    options: Object.assign({}, opts),
    bindPopup: jest.fn().mockReturnThis(),
    addTo: jest.fn().mockReturnThis(),
    remove: jest.fn(),
    setStyle: jest.fn(function(st) { Object.assign(layer.options, st); return layer; })
  };
  mockLayers.push(layer);
  return layer;
}

// A lake's fill: L.geoJSON with stroke: false.
function createMockFill(geojson, opts) {
  var layer = { geojson: geojson, options: opts, bindPopup: jest.fn().mockReturnThis(), addTo: jest.fn().mockReturnThis(), remove: jest.fn() };
  mockFills.push(layer);
  return layer;
}

// One group per waterway: one popup, one name, one list entry.
function createMockGroup() {
  var group = {
    options: {},
    children: [],
    addLayer: jest.fn(function(l) { group.children.push(l); return group; }),
    bindPopup: jest.fn().mockReturnThis(),
    addTo: jest.fn().mockReturnThis(),
    remove: jest.fn()
  };
  mockGroups.push(group);
  return group;
}

// The lines drawn in the waterway colours (halos left out).
function linesOf(group) {
  return group.children.filter(function(l) { return l.setStyle && !l.options.pane; });
}

function setupGlobals() {
  mockLayers = [];
  mockGroups = [];
  mockFills = [];
  var panes = {};
  mockMap = {
    invalidateSize: jest.fn(),
    getZoom: function() { return 10; },
    project: function(ll, z) { return RealL.CRS.EPSG3857.latLngToPoint(RealL.latLng(ll), z); },
    on: jest.fn(),
    off: jest.fn(),
    getPane: function(name) { return panes[name]; },
    createPane: function(name) { panes[name] = document.createElement('div'); return panes[name]; }
  };
  window.PaddelbuchColors = COLORS;

  global.L = {
    latLng: RealL.latLng,
    LineUtil: RealL.LineUtil,
    geoJSON: jest.fn(createMockFill),
    polyline: jest.fn(createMockLine),
    featureGroup: jest.fn(createMockGroup)
  };

  // Provide sample freshness metrics
  window.PaddelbuchDashboardData = {
    freshnessMetrics: [
      {
        slug: 'zurichsee',
        name: 'Zürichsee',
        spotCount: 12,
        medianAgeDays: 450,
        color: '#07753f',
        geometry: { type: 'Polygon', coordinates: [[[8.5, 47.3], [8.6, 47.3], [8.6, 47.4], [8.5, 47.3]]] }
      },
      {
        slug: 'aare',
        name: 'Aare',
        spotCount: 0,
        medianAgeDays: null,
        color: '#69599b',
        geometry: { type: 'LineString', coordinates: [[7.4, 46.9], [7.5, 47.0]] }
      }
    ],
    coverageMetrics: []
  };
}

function setupDOM() {
  document.body.innerHTML =
    '<div id="dashboard-legend"></div>' +
    '<script type="application/json" id="freshness-i18n">' +
    JSON.stringify({
      name: 'Waterway Freshness',
      legend_title: 'Median Age of Entries',
      fresh: 'Fresh (<= 2 years)',
      aging: 'Aging (2-5 years)',
      stale: 'Stale (> 5 years)',
      no_data: 'No Spots',
      popup_spots: 'Spots',
      popup_median_age: 'Median Age',
      popup_days: 'days',
      popup_no_data: 'No data available'
    }) +
    '</script>';
}

function loadModule() {
  delete window.PaddelbuchFreshnessDashboard;
  delete window.PaddelbuchDashboardRegistry;
  jest.isolateModules(function() {
    require('../../assets/js/freshness-dashboard.js');
  });
  return window.PaddelbuchFreshnessDashboard;
}

afterEach(() => {
  document.body.innerHTML = '';
  delete window.PaddelbuchFreshnessDashboard;
  delete window.PaddelbuchDashboardRegistry;
  delete window.PaddelbuchDashboardData;
  delete window.PaddelbuchColors;
  delete global.L;
});

describe('PaddelbuchFreshnessDashboard', () => {
  test('has id "freshness"', () => {
    setupDOM();
    setupGlobals();
    var mod = loadModule();
    expect(mod.id).toBe('freshness');
  });

  test('getName() returns localised name', () => {
    setupDOM();
    setupGlobals();
    var mod = loadModule();
    expect(mod.getName()).toBe('Waterway Freshness');
  });

  test('usesMap is true', () => {
    setupDOM();
    setupGlobals();
    var mod = loadModule();
    expect(mod.usesMap).toBe(true);
  });

  test('registers on PaddelbuchDashboardRegistry', () => {
    setupDOM();
    setupGlobals();
    loadModule();
    var registry = window.PaddelbuchDashboardRegistry;
    expect(Array.isArray(registry)).toBe(true);
    expect(registry.length).toBe(1);
    expect(registry[0].id).toBe('freshness');
  });

  describe('activate()', () => {
    test('creates one group per metric with geometry, a fill only for the lake', () => {
      setupDOM();
      setupGlobals();
      var mod = loadModule();
      var legendEl = document.getElementById('dashboard-legend');

      mod.activate({ map: mockMap, legendEl: legendEl });

      // Two metrics, both have geometry; only the lake has an area
      expect(mockGroups.length).toBe(2);
      expect(global.L.geoJSON).toHaveBeenCalledTimes(1);
      expect(mockFills[0].options.style.stroke).toBe(false);
      expect(linesOf(mockGroups[0]).length).toBe(1);
      expect(linesOf(mockGroups[1]).length).toBe(1);
    });

    test('applies correct colour styling from pre-computed metric', () => {
      setupDOM();
      setupGlobals();
      var mod = loadModule();

      mod.activate({ map: mockMap, legendEl: document.getElementById('dashboard-legend') });

      // Zürichsee (fresh): green fill and a solid green outline, no halo
      expect(mockFills[0].options.style.fillColor).toBe('#07753f');
      expect(mockFills[0].options.style.fillOpacity).toBe(0.25);
      var lake = linesOf(mockGroups[0])[0];
      expect(lake.options.color).toBe('#07753f');
      expect(lake.options.dashArray).toBeUndefined();
      expect(mockGroups[0].children.length).toBe(2);

      // Aare (no spots): purple at full opacity, dashed, on a white halo
      var aare = linesOf(mockGroups[1])[0];
      expect(aare.options.color).toBe('#69599b');
      expect(aare.options.opacity).toBe(1);
      expect(aare.options.dashArray).toMatch(/^[\d.]+ [\d.]+$/);
      expect(mockGroups[1].children[0].options.pane).toBe('dashboardLineHalo');
    });

    test('binds one popup to each waterway group, none to its parts', () => {
      setupDOM();
      setupGlobals();
      var mod = loadModule();

      mod.activate({ map: mockMap, legendEl: document.getElementById('dashboard-legend') });

      for (var i = 0; i < mockGroups.length; i++) {
        expect(mockGroups[i].bindPopup).toHaveBeenCalledTimes(1);
      }
      mockLayers.concat(mockFills).forEach(function(l) { expect(l.bindPopup).not.toHaveBeenCalled(); });
    });

    test('popup HTML contains popup-icon-div class', () => {
      setupDOM();
      setupGlobals();
      var mod = loadModule();

      mod.activate({ map: mockMap, legendEl: document.getElementById('dashboard-legend') });

      var popupHtml = mockGroups[0].bindPopup.mock.calls[0][0];
      expect(popupHtml).toContain('popup-icon-div');
    });

    test('popup HTML contains popup-title class', () => {
      setupDOM();
      setupGlobals();
      var mod = loadModule();

      mod.activate({ map: mockMap, legendEl: document.getElementById('dashboard-legend') });

      var popupHtml = mockGroups[0].bindPopup.mock.calls[0][0];
      expect(popupHtml).toContain('popup-title');
    });

    test('popup title is an h2 styled as h1, never an h1 (UX finding C03)', () => {
      setupDOM();
      setupGlobals();
      var mod = loadModule();

      mod.activate({ map: mockMap, legendEl: document.getElementById('dashboard-legend') });

      var popupHtml = mockGroups[0].bindPopup.mock.calls[0][0];
      expect(popupHtml).toMatch(/<span class="popup-title"><h2 class="h1">[^<]+<\/h2><\/span>/);
      expect(popupHtml).not.toMatch(/<h1[\s>]/);
    });

    test('popup HTML includes waterway name', () => {
      setupDOM();
      setupGlobals();
      var mod = loadModule();

      mod.activate({ map: mockMap, legendEl: document.getElementById('dashboard-legend') });

      var popupHtml = mockGroups[0].bindPopup.mock.calls[0][0];
      expect(popupHtml).toContain('Zürichsee');
    });

    test('adds layers to the map', () => {
      setupDOM();
      setupGlobals();
      var mod = loadModule();

      mod.activate({ map: mockMap, legendEl: document.getElementById('dashboard-legend') });

      for (var i = 0; i < mockGroups.length; i++) {
        expect(mockGroups[i].addTo).toHaveBeenCalledWith(mockMap);
      }
    });

    test('swatchCategory: the colour names the category; a waterway without spots is no-data even without a colour', () => {
      setupDOM();
      setupGlobals();
      var mod = loadModule();
      expect(mod.swatchCategory({ spotCount: 3, color: '#07753F' })).toBe('fresh');
      expect(mod.swatchCategory({ spotCount: 3, color: '#69599b' })).toBe('no-data');
      expect(mod.swatchCategory({ spotCount: 0, color: '' })).toBe('no-data');
      expect(mod.swatchCategory({ spotCount: 3, color: '' })).toBeNull();
    });

    test('skips metrics without geometry', () => {
      setupDOM();
      setupGlobals();
      // Add a metric with no geometry
      window.PaddelbuchDashboardData.freshnessMetrics.push({
        slug: 'no-geom',
        name: 'No Geom',
        spotCount: 0,
        medianAgeDays: null,
        color: '#69599b',
        geometry: null
      });
      var mod = loadModule();

      mod.activate({ map: mockMap, legendEl: document.getElementById('dashboard-legend') });

      // Only 2 groups created (the third metric has no geometry)
      expect(mockGroups.length).toBe(2);
    });
  });

  describe('legend rendering', () => {
    test('renders legend with discrete colour swatches', () => {
      setupDOM();
      setupGlobals();
      var mod = loadModule();
      var legendEl = document.getElementById('dashboard-legend');

      mod.activate({ map: mockMap, legendEl: legendEl });

      expect(legendEl.innerHTML).toContain('dashboard-legend-swatch--fresh');
      expect(legendEl.innerHTML).toContain('dashboard-legend-swatch--aging');
      expect(legendEl.innerHTML).toContain('dashboard-legend-swatch--stale');
    });

    test('renders legend with "no data" indicator', () => {
      setupDOM();
      setupGlobals();
      var mod = loadModule();
      var legendEl = document.getElementById('dashboard-legend');

      mod.activate({ map: mockMap, legendEl: legendEl });

      expect(legendEl.innerHTML).toContain('No Spots');
      expect(legendEl.innerHTML).toContain('dashboard-legend-swatch--no-data');
    });

    test('renders fresh/aging/stale labels', () => {
      setupDOM();
      setupGlobals();
      var mod = loadModule();
      var legendEl = document.getElementById('dashboard-legend');

      mod.activate({ map: mockMap, legendEl: legendEl });

      var html = legendEl.innerHTML;
      expect(html).toContain('Fresh (&lt;= 2 years)');
      expect(html).toContain('Aging (2-5 years)');
      expect(html).toContain('Stale (&gt; 5 years)');
    });
  });

  describe('deactivate()', () => {
    test('removes all layers from the map', () => {
      setupDOM();
      setupGlobals();
      var mod = loadModule();

      mod.activate({ map: mockMap, legendEl: document.getElementById('dashboard-legend') });
      var layersBefore = mockGroups.slice();

      mod.deactivate();

      for (var i = 0; i < layersBefore.length; i++) {
        expect(layersBefore[i].remove).toHaveBeenCalledTimes(1);
      }
    });

    test('clears legend content', () => {
      setupDOM();
      setupGlobals();
      var mod = loadModule();
      var legendEl = document.getElementById('dashboard-legend');

      mod.activate({ map: mockMap, legendEl: legendEl });
      expect(legendEl.innerHTML).not.toBe('');

      mod.deactivate();
      expect(legendEl.innerHTML).toBe('');
    });
  });

  describe('i18n fallback', () => {
    test('uses German defaults when #freshness-i18n is missing', () => {
      // Set up DOM without i18n block
      document.body.innerHTML = '<div id="dashboard-legend"></div>';
      setupGlobals();
      var mod = loadModule();

      expect(mod.getName()).toBe('Gewässeraktualität');
    });
  });
});
