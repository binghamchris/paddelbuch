/**
 * Home View Memory: end-to-end privacy property
 *
 * @jest-environment jsdom
 *
 * **Feature: detail-close-button, map-usability (C11, C12)**
 *
 * For any home map state (view, filter options switched off, layer toggles,
 * search term, open popup), the whole round trip -- leave the home map for a
 * details page, come back with the close button or with Back -- must:
 *   - restore the view (through the real home-map.js handler), the filters
 *     and layers (through the filter panel's own checkboxes), the search term
 *     (through the search module, without analytics) and the popup;
 *   - never put any of it in a URL or history state;
 *   - never write a cookie or localStorage, or any sessionStorage key beyond
 *     the two known ones (state and the one-time restore marker);
 *   - leave every data-tinylytics-* attribute byte-identical;
 *   - never call the Tinylytics beacon, sendBeacon, fetch or XMLHttpRequest;
 *   - never write to the console.
 */

var fc = require('fast-check');
var fs = require('fs');
var path = require('path');

var memory = require(path.resolve(__dirname, '../../assets/js/home-view-memory.js'));
var HOME_MAP_SOURCE = fs.readFileSync(path.join(__dirname, '..', '..', 'assets', 'js', 'home-map.js'), 'utf-8');

// Mirrors the home map config in _includes/map-init.html.
var HOME_CONFIG = {
  center: { lat: 46.801111, lon: 8.226667 },
  zoom: 8,
  maxZoom: 20,
  mapboxUrl: 'https://tiles.example/{z}/{x}/{y}.png',
  locale: 'de',
  maxBounds: [[45.0, 4.5], [49.4, 11.8]],
  maxBoundsViscosity: 1.0,
  minZoom: 7,
  zoomControl: false
};

var DIMENSIONS = {
  spotType: ['einstieg-ausstieg', 'nur-einstieg', 'nur-ausstieg', 'rasthalte', 'notauswasserungsstelle'],
  paddleCraftType: ['klappbar-und-aufblasbar', 'hardshell'],
  spotTipType: ['swiss-canoe-tip', 'swiss-canoe-eco-tip', '__no_tips__']
};
var LAYERS = ['noEntry', 'eventNotices', 'obstacles', 'protectedAreas'];
var LAYER_DEFAULTS = { noEntry: false, eventNotices: true, obstacles: true, protectedAreas: true };

var COLLECTIONS = ['einstiegsorte', 'gewaesser', 'hindernisse', 'gewaesserereignisse'];
var PAGE_TYPES = ['spot', 'waterway', 'obstacle', 'notice'];
var CONSOLE_METHODS = ['log', 'info', 'warn', 'error', 'debug'];

var viewArb = fc.record({
  lat: fc.double({ min: 45.0, max: 49.4, noNaN: true }),
  lng: fc.double({ min: 4.5, max: 11.8, noNaN: true }),
  zoom: fc.integer({ min: 7, max: 20 })
});
var offArb = fc.record({
  spotType: fc.subarray(DIMENSIONS.spotType),
  paddleCraftType: fc.subarray(DIMENSIONS.paddleCraftType),
  spotTipType: fc.subarray(DIMENSIONS.spotTipType)
});
var layersArb = fc.record({ noEntry: fc.boolean(), eventNotices: fc.boolean(), obstacles: fc.boolean(), protectedAreas: fc.boolean() });
var scenarioArb = fc.record({
  view: viewArb,
  off: offArb,
  layers: layersArb,
  search: fc.oneof(fc.constant(''), fc.string({ minLength: 2, maxLength: 40 }).filter(function(s) { return s.trim().length >= 2 && s === s.trim(); })),
  popup: fc.boolean(),
  via: fc.constantFrom('close', 'back'),
  collection: fc.constantFrom.apply(fc, COLLECTIONS),
  pageType: fc.constantFrom.apply(fc, PAGE_TYPES),
  english: fc.boolean(),
  slug: fc.stringMatching(/^[a-z0-9]+(-[a-z0-9]+){0,3}$/)
});

var homeHandler;
var spies;
var originalFetch;

function captureHomeHandler() {
  var spy = jest.spyOn(document, 'addEventListener');
  new Function(HOME_MAP_SOURCE)();
  var call = spy.mock.calls.find(function(c) { return c[0] === 'DOMContentLoaded'; });
  spy.mockRestore();
  return call[1];
}

function runHomeLoad(added) {
  var original = document.addEventListener;
  document.addEventListener = function(type, listener, options) {
    added.push([type, listener, options]);
    return original.call(document, type, listener, options);
  };
  try {
    homeHandler();
  } finally {
    document.addEventListener = original;
  }
}

/** A map stand-in with Leaflet's event methods, a popup layer and a view. */
function makeMap(view, popupLabel, at) {
  var handlers = {};
  var where = at || view;
  var layer = {
    options: { alt: popupLabel },
    getLatLng: function() { return { lat: memoryRound(where.lat), lng: memoryRound(where.lng) }; },
    getPopup: function() { return popup; },
    openPopup: jest.fn(function() { map._popup = popup; open = true; })
  };
  var popup = { options: { autoPan: true }, _source: layer, getLatLng: function() { return layer.getLatLng(); } };
  var open = false;
  var map = {
    _popup: null,
    getCenter: function() { return { lat: view.lat, lng: view.lng }; },
    getZoom: function() { return view.zoom; },
    hasLayer: function(l) { return l === popup && open; },
    eachLayer: function(fn) { fn(layer); },
    on: function(names, fn) { names.split(' ').forEach(function(n) { (handlers[n] = handlers[n] || []).push(fn); }); },
    once: function(name, fn) {
      var wrapped = function() { handlers[name] = handlers[name].filter(function(f) { return f !== wrapped; }); fn(); };
      (handlers[name] = handlers[name] || []).push(wrapped);
    },
    fire: function(name) { (handlers[name] || []).slice().forEach(function(fn) { fn(); }); },
    layer: layer,
    openNow: function() { map._popup = popup; open = true; }
  };
  return map;
}

function memoryRound(v) { return memory.round5(v); }

// How the next page load was reached, as the Navigation Timing API reports it.
// A plain property, because Jest's fake timers replace window.performance.
function setNavigationType(type) {
  Object.defineProperty(window.performance, 'getEntriesByType', {
    configurable: true,
    writable: true,
    value: function(kind) { return kind === 'navigation' ? [{ type: type }] : []; }
  });
}

function filterPanelHtml() {
  var html = '<div class="filter-panel">';
  Object.keys(DIMENSIONS).forEach(function(dim) {
    DIMENSIONS[dim].forEach(function(slug) {
      html += '<input type="checkbox" checked data-dimension="' + dim + '" data-slug="' + slug + '" ' +
        'data-tinylytics-event="filter.change" data-tinylytics-event-value="' + dim + ':' + slug + '">';
    });
  });
  LAYERS.forEach(function(key) {
    html += '<input type="checkbox"' + (LAYER_DEFAULTS[key] ? ' checked' : '') + ' data-layer="' + key + '" ' +
      'data-tinylytics-event="layer.toggle" data-tinylytics-event-value="' + key + '">';
  });
  return html + '</div>';
}

function renderHome(scenario) {
  var prefix = scenario.english ? '/en' : '';
  var href = prefix + '/' + scenario.collection + '/' + scenario.slug + '/';
  document.body.innerHTML =
    '<header><a class="navbar-brand" href="' + prefix + '/">Paddel Buch</a></header>' +
    '<div id="map"></div>' + filterPanelHtml() +
    '<input id="spot-search-input" type="search" data-tinylytics-event="search.focus">' +
    '<script type="application/json" id="map-config">' + JSON.stringify(HOME_CONFIG) + '</script>' +
    '<div class="leaflet-popup"><a class="popup-btn popup-btn-right" id="details-link" href="' + href + '" ' +
    'data-tinylytics-event="popup.details" data-tinylytics-event-value="' + scenario.slug + '">Weitere Details</a></div>';
}

function renderDetails(scenario) {
  var prefix = scenario.english ? '/en' : '';
  document.body.innerHTML =
    '<div class="spot-description"><div class="spot-icon-div align-items-center">' +
    '<a href="' + prefix + '/" class="detail-close-btn" title="Back to map" aria-label="Back to map" ' +
    'data-tinylytics-event="detail.close" data-tinylytics-event-value="' + scenario.pageType + '">' +
    '<svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 16 16"><path d="M2 2L14 14"/></svg></a></div>' +
    '<div class="spot-title"><h1>' + scenario.slug + '</h1></div></div>';
}

function tinylyticsAttributes() {
  var found = [];
  document.querySelectorAll('*').forEach(function(el) {
    Array.prototype.forEach.call(el.attributes, function(attr) {
      if (attr.name.indexOf('data-tinylytics') === 0) found.push(el.tagName + '|' + attr.name + '=' + attr.value);
    });
  });
  return found;
}

function guardNavigation(anchor) {
  anchor.addEventListener('click', function(event) { event.preventDefault(); });
}

function plainClick(element) {
  element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
}

function sessionKeys() {
  var keys = [];
  for (var i = 0; i < window.sessionStorage.length; i++) keys.push(window.sessionStorage.key(i));
  return keys.sort();
}

function checkboxState() {
  var off = { spotType: [], paddleCraftType: [], spotTipType: [] };
  document.querySelectorAll('input[data-dimension]').forEach(function(i) {
    if (!i.checked) off[i.getAttribute('data-dimension')].push(i.getAttribute('data-slug'));
  });
  var layers = {};
  document.querySelectorAll('input[data-layer]').forEach(function(i) { layers[i.getAttribute('data-layer')] = i.checked; });
  return { off: off, layers: layers };
}

function applyScenarioToPanel(scenario) {
  document.querySelectorAll('input[data-dimension]').forEach(function(i) {
    i.checked = scenario.off[i.getAttribute('data-dimension')].indexOf(i.getAttribute('data-slug')) === -1;
  });
  document.querySelectorAll('input[data-layer]').forEach(function(i) {
    i.checked = scenario.layers[i.getAttribute('data-layer')];
  });
}

beforeAll(function() {
  window.PaddelbuchHomeViewMemory = memory;
  homeHandler = captureHomeHandler();
});

beforeEach(function() {
  jest.useFakeTimers();
  spies = {
    pushState: jest.spyOn(window.history, 'pushState'),
    replaceState: jest.spyOn(window.history, 'replaceState'),
    xhrOpen: jest.spyOn(XMLHttpRequest.prototype, 'open'),
    beacon: jest.fn(),
    sendBeacon: jest.fn(function() { return true; }),
    fetch: jest.fn(),
    console: {}
  };
  CONSOLE_METHODS.forEach(function(method) {
    spies.console[method] = jest.spyOn(console, method).mockImplementation(function() {});
  });
  window.PaddelbuchTinylyticsBeacon = { dispatch: spies.beacon };
  Object.defineProperty(window.navigator, 'sendBeacon', { configurable: true, writable: true, value: spies.sendBeacon });
  originalFetch = window.fetch;
  window.fetch = spies.fetch;
});

afterEach(function() {
  jest.useRealTimers();
  jest.restoreAllMocks();
  delete window.PaddelbuchTinylyticsBeacon;
  delete window.PaddelbuchSemanticSearch;
  delete window.navigator.sendBeacon;
  if (originalFetch === undefined) delete window.fetch;
  else window.fetch = originalFetch;
  delete window.PaddelbuchMap;
  delete window.paddelbuchMap;
  delete window.paddelbuchHomeTargetZoom;
});

afterAll(function() {
  delete window.PaddelbuchHomeViewMemory;
});

describe('Privacy property: the home map state never leaves the browser', function() {
  test('a full leave-and-return round trip (close button or Back)', function() {
    fc.assert(
      fc.property(scenarioArb, function(scenario) {
        var added = [];
        window.sessionStorage.clear();
        window.localStorage.clear();
        memory._resetForTest();
        setNavigationType('navigate');
        var label = 'Einstiegsort: ' + scenario.slug;

        try {
          // 1. Home page with the scenario's state, then open a details page.
          var term = scenario.search;
          window.PaddelbuchSemanticSearch = { getQuery: function() { return term; }, restoreQuery: jest.fn() };
          var liveMap = makeMap(scenario.view, label);
          window.PaddelbuchMap = { init: jest.fn(function() { return liveMap; }) };
          renderHome(scenario);
          runHomeLoad(added);
          expect(window.PaddelbuchMap.init).toHaveBeenLastCalledWith('map', undefined);
          applyScenarioToPanel(scenario);
          if (scenario.popup) liveMap.openNow();

          var homeAttrsBefore = tinylyticsAttributes();
          var link = document.getElementById('details-link');
          guardNavigation(link);
          plainClick(link);
          jest.runOnlyPendingTimers();
          expect(tinylyticsAttributes()).toEqual(homeAttrsBefore);
          expect(sessionKeys()).toEqual([memory.STATE_KEY]);

          // 2. Details page: the close button, or the browser's Back.
          renderDetails(scenario);
          memory.wireDetailsPage(document);
          if (scenario.via === 'close') {
            var detailAttrsBefore = tinylyticsAttributes();
            var closeButton = document.querySelector('.detail-close-btn');
            guardNavigation(closeButton);
            plainClick(closeButton);
            expect(tinylyticsAttributes()).toEqual(detailAttrsBefore);
            expect(closeButton.getAttribute('href')).toBe(scenario.english ? '/en/' : '/');
            expect(sessionKeys()).toEqual([memory.RESTORE_KEY, memory.STATE_KEY].sort());
          } else {
            setNavigationType('back_forward');
            expect(sessionKeys()).toEqual([memory.STATE_KEY]);
          }

          // 3. Home page again: everything comes back.
          var restoredMap = makeMap({ lat: 46.8, lng: 8.2, zoom: 8 }, label, scenario.view);
          window.PaddelbuchMap = { init: jest.fn(function() { return restoredMap; }) };
          var restoreQuery = jest.fn(function(q, done) { done(); });
          window.PaddelbuchSemanticSearch = { getQuery: function() { return term; }, restoreQuery: restoreQuery };
          renderHome(scenario);
          runHomeLoad(added);
          expect(window.PaddelbuchMap.init).toHaveBeenCalledWith('map', {
            initialView: {
              center: [memory.round5(scenario.view.lat), memory.round5(scenario.view.lng)],
              zoom: scenario.view.zoom
            }
          });
          restoredMap.fire('pbcontrolsready');
          var expectedOff = { spotType: scenario.off.spotType.slice(), paddleCraftType: scenario.off.paddleCraftType.slice(), spotTipType: scenario.off.spotTipType.slice() };
          var panel = checkboxState();
          Object.keys(expectedOff).forEach(function(d) { expect(panel.off[d].sort()).toEqual(expectedOff[d].sort()); });
          expect(panel.layers).toEqual(scenario.layers);
          if (term) {
            expect(restoreQuery).toHaveBeenCalledTimes(1);
            expect(restoreQuery.mock.calls[0][0]).toBe(term);
          } else {
            expect(restoreQuery).not.toHaveBeenCalled();
          }
          restoredMap.fire('pbdataloaded');
          if (scenario.popup) expect(restoredMap.layer.openPopup).toHaveBeenCalledTimes(1);
          else expect(restoredMap.layer.openPopup).not.toHaveBeenCalled();
          jest.runOnlyPendingTimers();
          expect(sessionKeys()).toEqual([memory.STATE_KEY]);

          // Nothing about the state went anywhere else.
          expect(spies.pushState).not.toHaveBeenCalled();
          expect(spies.replaceState).not.toHaveBeenCalled();
          expect(window.location.search).toBe('');
          expect(window.location.hash).toBe('');
          expect(window.history.state).toBeNull();
          expect(window.localStorage.length).toBe(0);
          expect(document.cookie).toBe('');
          expect(spies.beacon).not.toHaveBeenCalled();
          expect(spies.sendBeacon).not.toHaveBeenCalled();
          expect(spies.fetch).not.toHaveBeenCalled();
          expect(spies.xhrOpen).not.toHaveBeenCalled();
          CONSOLE_METHODS.forEach(function(method) {
            expect(spies.console[method]).not.toHaveBeenCalled();
          });
        } finally {
          added.forEach(function(entry) {
            document.removeEventListener(entry[0], entry[1], entry[2]);
          });
          jest.clearAllTimers();
        }
      }),
      { numRuns: 100 }
    );
  });

  test('a plain navigation home (logo, typed address) starts fresh', function() {
    var added = [];
    window.sessionStorage.clear();
    memory._resetForTest();
    window.sessionStorage.setItem(memory.STATE_KEY, JSON.stringify({ view: { lat: 46.9, lng: 7.4, zoom: 12 }, search: 'see' }));
    setNavigationType('navigate');
    var map = makeMap({ lat: 46.8, lng: 8.2, zoom: 8 }, 'x');
    window.PaddelbuchMap = { init: jest.fn(function() { return map; }) };
    var restoreQuery = jest.fn();
    window.PaddelbuchSemanticSearch = { getQuery: function() { return ''; }, restoreQuery: restoreQuery };
    renderHome({ english: false, collection: 'einstiegsorte', slug: 'x' });
    try {
      runHomeLoad(added);
      map.fire('pbcontrolsready');
      expect(window.PaddelbuchMap.init).toHaveBeenCalledWith('map', undefined);
      expect(restoreQuery).not.toHaveBeenCalled();
    } finally {
      added.forEach(function(entry) { document.removeEventListener(entry[0], entry[1], entry[2]); });
    }
  });

  test('old v1 keys are removed on the next home load', function() {
    var added = [];
    window.sessionStorage.clear();
    memory._resetForTest();
    window.sessionStorage.setItem('pbhomeview:v1:view', '{"lat":46.9,"lng":7.4,"zoom":12}');
    window.sessionStorage.setItem('pbhomeview:v1:restore', '1');
    var map = makeMap({ lat: 46.8, lng: 8.2, zoom: 8 }, 'x');
    window.PaddelbuchMap = { init: jest.fn(function() { return map; }) };
    renderHome({ english: false, collection: 'einstiegsorte', slug: 'x' });
    try {
      runHomeLoad(added);
      expect(window.PaddelbuchMap.init).toHaveBeenCalledWith('map', undefined);
      expect(window.sessionStorage.getItem('pbhomeview:v1:view')).toBeNull();
      expect(window.sessionStorage.getItem('pbhomeview:v1:restore')).toBeNull();
    } finally {
      added.forEach(function(entry) { document.removeEventListener(entry[0], entry[1], entry[2]); });
    }
  });

  test('blocked storage: the close button still navigates and nothing leaks', function() {
    var ownDescriptor = Object.getOwnPropertyDescriptor(window, 'sessionStorage');
    Object.defineProperty(window, 'sessionStorage', {
      configurable: true,
      get: function() { throw new Error('SecurityError: site data blocked'); }
    });

    try {
      renderDetails({ english: false, pageType: 'obstacle', slug: 'wehr' });
      memory.wireDetailsPage(document);
      var closeButton = document.querySelector('.detail-close-btn');
      var followed = { count: 0, defaultPrevented: null };
      closeButton.addEventListener('click', function(event) {
        followed.count++;
        followed.defaultPrevented = event.defaultPrevented;
        event.preventDefault();
      });

      expect(function() { plainClick(closeButton); }).not.toThrow();
      expect(followed).toEqual({ count: 1, defaultPrevented: false });
      expect(closeButton.getAttribute('data-tinylytics-event-value')).toBe('obstacle');
      expect(window.localStorage.length).toBe(0);
      expect(document.cookie).toBe('');
      CONSOLE_METHODS.forEach(function(method) {
        expect(spies.console[method]).not.toHaveBeenCalled();
      });
    } finally {
      if (ownDescriptor) Object.defineProperty(window, 'sessionStorage', ownDescriptor);
      else delete window.sessionStorage;
    }
  });
});
