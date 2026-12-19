/**
 * Unit Tests for Coverage Dashboard Module
 *
 * Tests legend DOM structure, popup HTML classes, layer creation with
 * correct colours, activation/deactivation lifecycle, and registry integration.
 *
 * Validates: Requirements 4.6, 6.5
 *
 * @jest-environment jsdom
 */

var mockLayers;
var mockGroups;
var mockMap;

var RealL = require('leaflet');

// A line as dashboard-line-styles.js creates it: L.polyline(latlngs, options),
// restyled with setStyle when its pattern is fitted.
function createMockLayer(latlngs, opts) {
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

// One layer group per waterway (both parts, one popup, one name: C34).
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

// The lines drawn in the waterway colours, in order (halos left out).
function drawnLines() {
  return mockLayers.filter(function(l) { return !l.options.pane; });
}

function setupGlobals() {
  mockLayers = [];
  mockGroups = [];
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

  global.L = {
    latLng: RealL.latLng,
    LineUtil: RealL.LineUtil,
    polyline: jest.fn(createMockLayer),
    featureGroup: jest.fn(createMockGroup)
  };

  window.PaddelbuchDashboardData = {
    freshnessMetrics: [],
    coverageMetrics: [
      {
        slug: 'aare',
        name: 'Aare',
        spotCount: 5,
        coveredSegments: { type: 'MultiLineString', coordinates: [[[7.4, 46.9], [7.45, 46.95]]] },
        uncoveredSegments: { type: 'MultiLineString', coordinates: [[[7.5, 47.0], [7.55, 47.05]]] }
      }
    ]
  };
}

function setupDOM() {
  document.body.innerHTML =
    '<div id="dashboard-legend"></div>' +
    '<script type="application/json" id="coverage-i18n">' +
    JSON.stringify({
      name: 'Waterway Coverage',
      description: 'How much of the length of each river or shore of each lake has spots.',
      legend_title: 'Waterway Coverage',
      covered: 'Covered (within 5 km)',
      not_covered: 'Not covered',
      popup_spots: 'Spots'
    }) +
    '</script>';
}

function loadModule() {
  delete window.PaddelbuchCoverageDashboard;
  delete window.PaddelbuchDashboardRegistry;
  jest.isolateModules(function() {
    require('../../assets/js/coverage-dashboard.js');
  });
  return window.PaddelbuchCoverageDashboard;
}

afterEach(() => {
  document.body.innerHTML = '';
  delete window.PaddelbuchCoverageDashboard;
  delete window.PaddelbuchDashboardRegistry;
  delete window.PaddelbuchDashboardData;
  delete global.L;
});

describe('PaddelbuchCoverageDashboard', () => {
  test('has id "coverage"', () => {
    setupDOM();
    setupGlobals();
    var mod = loadModule();
    expect(mod.id).toBe('coverage');
  });

  test('getName() returns localised name', () => {
    setupDOM();
    setupGlobals();
    var mod = loadModule();
    expect(mod.getName()).toBe('Waterway Coverage');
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
    expect(registry[0].id).toBe('coverage');
  });

  describe('activate()', () => {
    test('draws one line per covered and uncovered run, and a halo under the uncovered one', () => {
      setupDOM();
      setupGlobals();
      var mod = loadModule();

      mod.activate({ map: mockMap, legendEl: document.getElementById('dashboard-legend') });

      // One metric with one covered and one uncovered run = 2 lines + 1 halo
      expect(drawnLines().length).toBe(2);
      expect(mockLayers.length).toBe(3);
      expect(mockLayers[0].options.pane).toBe('dashboardLineHalo');
      expect(mockLayers[0].options.color).toBe('#ffffff');
    });

    test('uses green (#07753f) for covered segments', () => {
      setupDOM();
      setupGlobals();
      var mod = loadModule();

      mod.activate({ map: mockMap, legendEl: document.getElementById('dashboard-legend') });

      // The second line is the covered run (added on top for z-ordering), solid
      var covered = drawnLines()[1];
      expect(covered.options.color).toBe('#07753f');
      expect(covered.options.opacity).toBe(1);
      expect(covered.options.dashArray).toBeUndefined();
    });

    test('uses red (#c40200) for uncovered segments', () => {
      setupDOM();
      setupGlobals();
      var mod = loadModule();

      mod.activate({ map: mockMap, legendEl: document.getElementById('dashboard-legend') });

      // The first line is the uncovered run (added below for z-ordering), dashed
      var uncovered = drawnLines()[0];
      expect(uncovered.options.color).toBe('#c40200');
      expect(uncovered.options.opacity).toBe(1);
      expect(uncovered.options.dashArray).toMatch(/^[\d.]+ [\d.]+$/);
    });

    test('puts both parts of a waterway in one group with one popup (C34)', () => {
      setupDOM();
      setupGlobals();
      var mod = loadModule();

      mod.activate({ map: mockMap, legendEl: document.getElementById('dashboard-legend') });

      expect(mockGroups.length).toBe(1);
      expect(mockGroups[0].children).toEqual(mockLayers);
      expect(mockGroups[0].bindPopup).toHaveBeenCalledTimes(1);
      for (var i = 0; i < mockLayers.length; i++) {
        expect(mockLayers[i].bindPopup).not.toHaveBeenCalled();
      }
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
      expect(popupHtml).toContain('<span class="popup-title"><h2 class="h1">Aare</h2></span>');
      expect(popupHtml).not.toMatch(/<h1[\s>]/);
    });

    test('popup links to the waterway page, in the page language (S-DQ-05)', () => {
      setupDOM();
      setupGlobals();
      var mod = loadModule();

      document.documentElement.lang = 'de';
      mod.activate({ map: mockMap, legendEl: document.getElementById('dashboard-legend') });
      var popupHtml = mockGroups[0].bindPopup.mock.calls[0][0];
      expect(popupHtml).toContain('<a class="popup-btn popup-btn-right" hreflang="de" href="/gewaesser/aare/">');
      expect((popupHtml.match(/<a /g) || []).length).toBe(1);

      mod.deactivate();
      document.documentElement.lang = 'en';
      mod.activate({ map: mockMap, legendEl: document.getElementById('dashboard-legend') });
      expect(mockGroups[1].bindPopup.mock.calls[0][0]).toContain('href="/en/gewaesser/aare/"');
      document.documentElement.lang = '';
    });

    test('popup HTML includes waterway name', () => {
      setupDOM();
      setupGlobals();
      var mod = loadModule();

      mod.activate({ map: mockMap, legendEl: document.getElementById('dashboard-legend') });

      var popupHtml = mockGroups[0].bindPopup.mock.calls[0][0];
      expect(popupHtml).toContain('Aare');
    });

    test('adds layers to the map', () => {
      setupDOM();
      setupGlobals();
      var mod = loadModule();

      mod.activate({ map: mockMap, legendEl: document.getElementById('dashboard-legend') });

      expect(mockGroups[0].addTo).toHaveBeenCalledWith(mockMap);
      for (var i = 0; i < mockLayers.length; i++) {
        expect(mockLayers[i].addTo).not.toHaveBeenCalled();
      }
    });

    test('skips empty covered segments', () => {
      setupDOM();
      setupGlobals();
      // Override with metric that has no covered segments
      window.PaddelbuchDashboardData.coverageMetrics = [{
        slug: 'rhein',
        name: 'Rhein',
        spotCount: 0,
        coveredSegments: null,
        uncoveredSegments: { type: 'MultiLineString', coordinates: [[[8.0, 47.5], [8.1, 47.6]]] }
      }];
      var mod = loadModule();

      mod.activate({ map: mockMap, legendEl: document.getElementById('dashboard-legend') });

      // Only 1 line (uncovered only), on its halo
      expect(drawnLines().length).toBe(1);
      expect(drawnLines()[0].options.color).toBe('#c40200');
    });
  });

  describe('legend rendering', () => {
    test('renders legend with two items (covered and not covered)', () => {
      setupDOM();
      setupGlobals();
      var mod = loadModule();
      var legendEl = document.getElementById('dashboard-legend');

      mod.activate({ map: mockMap, legendEl: legendEl });

      var items = legendEl.querySelectorAll('.dashboard-legend-item');
      expect(items.length).toBe(2);
    });

    test('legend contains covered colour class', () => {
      setupDOM();
      setupGlobals();
      var mod = loadModule();
      var legendEl = document.getElementById('dashboard-legend');

      mod.activate({ map: mockMap, legendEl: legendEl });

      expect(legendEl.innerHTML).toContain('dashboard-legend-swatch--covered');
    });

    test('legend contains uncovered colour class', () => {
      setupDOM();
      setupGlobals();
      var mod = loadModule();
      var legendEl = document.getElementById('dashboard-legend');

      mod.activate({ map: mockMap, legendEl: legendEl });

      expect(legendEl.innerHTML).toContain('dashboard-legend-swatch--uncovered');
    });

    test('legend contains covered and not covered labels', () => {
      setupDOM();
      setupGlobals();
      var mod = loadModule();
      var legendEl = document.getElementById('dashboard-legend');

      mod.activate({ map: mockMap, legendEl: legendEl });

      var html = legendEl.innerHTML;
      expect(html).toContain('Covered (within 5 km)');
      expect(html).toContain('Not covered');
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
    test('uses German defaults when #coverage-i18n is missing', () => {
      document.body.innerHTML = '<div id="dashboard-legend"></div>';
      setupGlobals();
      var mod = loadModule();

      expect(mod.getName()).toBe('Gewässerabdeckung');
    });
  });
});
