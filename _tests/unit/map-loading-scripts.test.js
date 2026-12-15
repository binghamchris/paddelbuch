/**
 * @jest-environment jsdom
 *
 * Map loading notice (UX C14) driven through the real map scripts, not their
 * source text: map-data-init.js (home and details pages) and dashboard-map.js
 * (data quality dashboards) with the real map-loading.js.
 *
 * - The slow note comes after 15 s (docs/frontend.md, "Map loading notice").
 * - map-data-init.js: failed data tiles show the failed note; the retry
 *   forgets the failed tiles and loads the view again; 'pbcontrolsready'
 *   fires before the first data load and 'pbdataloaded' after it, which is
 *   when home-view-memory.js restores the filters and reopens the popup.
 * - dashboard-map.js: the notice waits for the basemap style; a basemap
 *   error also ends the wait; a retry while it waits adds the basemap again.
 *
 * Before this file, only the source text of these scripts was checked
 * (map-loading.test.js "the scripts report their parts").
 */

const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

function loadLoadingModule() {
  delete window.PaddelbuchMapLoading;
  let mod;
  jest.isolateModules(() => {
    mod = require(path.join(ROOT, 'assets/js/map-loading.js'));
  });
  return mod;
}

beforeEach(() => {
  jest.useFakeTimers();
  document.documentElement.lang = 'de';
  delete window.PaddelbuchMapA11y;
});

afterEach(() => {
  jest.useRealTimers();
  document.body.innerHTML = '';
  ['L', 'paddelbuchMap', 'paddelbuchLayerGroups', 'PaddelbuchFilterEngine', 'PaddelbuchFilterPanel',
    'PaddelbuchMarkerRegistry', 'PaddelbuchSpatialUtils', 'PaddelbuchDataLoader', 'PaddelbuchZoomLayerManager',
    'PaddelbuchSemanticSearch', 'PaddelbuchMapLoading', 'PaddelbuchDashboardMap', 'PaddelbuchMaplibreReady'
  ].forEach((k) => { delete window[k]; });
});

test('the slow note comes after 15 seconds, not before', () => {
  const ml = loadLoadingModule();
  expect(ml.SLOW_MS).toBe(15000);
  document.body.innerHTML = '<div id="m" class="map"></div>';
  const container = document.getElementById('m');
  const loading = ml.attach({ getContainer: () => container });
  loading.expect('data');
  jest.advanceTimersByTime(14999);
  expect(loading.status()).toBe('loading');
  jest.advanceTimersByTime(1);
  expect(loading.status()).toBe('slow');
});

describe('map-data-init.js reports the first view to the loading notice', () => {
  function setup({ failedCounts }) {
    const ml = loadLoadingModule();
    document.body.innerHTML = '<div id="map" class="map"></div>' +
      '<script type="application/json" id="map-data-config">' +
      JSON.stringify({ locale: 'de', dimensionConfigs: [], layerLabels: {} }) + '</script>';
    const events = [];
    const container = document.getElementById('map');
    const map = {
      getBounds: () => ({}),
      getZoom: () => 10,
      hasLayer: () => false,
      on: jest.fn(),
      fire: jest.fn((name) => events.push(name)),
      getContainer: () => container,
      getPanes: () => ({}),
      addLayer: jest.fn(),
      removeLayer: jest.fn()
    };
    const loading = ml.attach(map);
    window.L = {
      layerGroup: () => ({ addTo: jest.fn(), addLayer: jest.fn(), clearLayers: jest.fn() }),
      marker: () => ({ addTo: jest.fn(), on: jest.fn(), bindPopup: jest.fn() }),
      divIcon: () => ({}),
      latLngBounds: () => ({ isValid: () => true })
    };
    window.paddelbuchMap = map;
    const group = () => ({ addTo: jest.fn(), addLayer: jest.fn() });
    window.paddelbuchLayerGroups = { spots: group(), noEntry: group(), eventNotices: group(), obstacles: group(), protectedAreas: group() };
    window.PaddelbuchFilterEngine = { init: jest.fn(), applyFilters: jest.fn(), setDimensionSelection: jest.fn(), evaluateMarker: () => true };
    window.PaddelbuchFilterPanel = { init: jest.fn() };
    window.PaddelbuchMarkerRegistry = { register: jest.fn(), get: jest.fn(), all: () => [] };
    window.PaddelbuchSpatialUtils = { leafletBoundsToObject: () => ({ south: 45.8, west: 5.9, north: 47.8, east: 10.5 }) };
    const counts = failedCounts.slice();
    let failed = counts.shift();
    const loadDataForBounds = jest.fn(() => {
      events.push('load');
      return Promise.resolve({ spots: [] });
    });
    const forgetFailedTiles = jest.fn(() => { failed = counts.length ? counts.shift() : 0; });
    window.PaddelbuchDataLoader = { loadDataForBounds, failedTileCount: () => failed, forgetFailedTiles };
    window.PaddelbuchZoomLayerManager = { initZoomLayerManager: jest.fn() };
    delete window.PaddelbuchSemanticSearch;
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.isolateModules(() => { require(path.join(ROOT, 'assets/js/map-data-init.js')); });
    jest.advanceTimersByTime(250);
    return { loading, events, loadDataForBounds, forgetFailedTiles };
  }

  const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

  test('controls ready before the first load; data loaded after it; the notice then goes', async () => {
    const { loading, events, loadDataForBounds } = setup({ failedCounts: [0] });
    await settle();
    expect(loadDataForBounds).toHaveBeenCalledTimes(1);
    expect(events).toEqual(['pbcontrolsready', 'load', 'pbdataloaded']);
    expect(loading.status()).toBe('done');
    expect(loading.element.hidden).toBe(true);
  });

  test('failed data tiles show the failed note; retry forgets them, loads again and the notice goes', async () => {
    const { loading, loadDataForBounds, forgetFailedTiles } = setup({ failedCounts: [2, 0] });
    await settle();
    expect(loading.status()).toBe('failed');
    const retry = loading.element.querySelector('.map-loading-retry');
    expect(retry.hidden).toBe(false);
    retry.click();
    expect(forgetFailedTiles).toHaveBeenCalledTimes(1);
    expect(loadDataForBounds).toHaveBeenCalledTimes(2);
    await settle();
    expect(loading.status()).toBe('done');
  });
});

describe('dashboard-map.js waits for the basemap', () => {
  function setup({ loaded = false } = {}) {
    const ml = loadLoadingModule();
    document.body.innerHTML = '<div id="dashboard-map" class="map"></div>';
    const container = document.getElementById('dashboard-map');
    const map = { getContainer: () => container, removeLayer: jest.fn() };
    const gls = [];
    const control = () => ({ addAttribution() { return this; }, addTo() { return this; } });
    window.L = {
      map: () => map,
      maplibreGL: jest.fn(() => {
        const handlers = {};
        const gl = { once: (ev, fn) => { handlers[ev] = fn; }, loaded: () => loaded, handlers };
        gls.push(gl);
        return { addTo() { return this; }, getMaplibreMap: () => gl };
      }),
      control: { attribution: control, zoom: control }
    };
    window.PaddelbuchMaplibreReady = true;
    jest.isolateModules(() => { require(path.join(ROOT, 'assets/js/dashboard-map.js')); });
    return { loading: ml.get(map), gls, map };
  }

  test('the notice stays until the basemap style has loaded', () => {
    const { loading, gls } = setup();
    expect(loading.status()).toBe('loading');
    gls[0].handlers.load();
    expect(loading.status()).toBe('done');
  });

  test('a basemap error also ends the wait (the dashboard layers are what matters)', () => {
    const { loading, gls } = setup();
    expect(typeof gls[0].handlers.error).toBe('function');
    gls[0].handlers.error();
    expect(loading.status()).toBe('done');
  });

  test('an already loaded basemap ends the wait at once', () => {
    const { loading } = setup({ loaded: true });
    expect(loading.status()).toBe('done');
  });

  test('a retry while waiting removes the basemap and adds it again', () => {
    const { loading, gls, map } = setup();
    jest.advanceTimersByTime(15000);
    expect(loading.status()).toBe('slow');
    loading.element.querySelector('.map-loading-retry').click();
    expect(map.removeLayer).toHaveBeenCalledTimes(1);
    expect(window.L.maplibreGL).toHaveBeenCalledTimes(2);
    gls[1].handlers.load();
    expect(loading.status()).toBe('done');
  });
});
