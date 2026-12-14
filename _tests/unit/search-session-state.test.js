/**
 * @jest-environment jsdom
 *
 * Search and the tab's session state (UX C11; semantic-search.js):
 * - the result cache lives in sessionStorage, never localStorage, and entries
 *   it once wrote to localStorage are removed;
 * - getQuery reports the term in the box (empty below the minimum length);
 * - restoreQuery re-applies a term from the cache without a request, without
 *   moving the map and without an analytics event, then calls done; when not
 *   cached it asks the API, still without a fit or an event.
 */

const MODULE_PATH = '../../assets/js/semantic-search.js';
const CONFIG = {
  endpoint: 'https://search.example/search',
  apiKey: 'k',
  locale: 'de',
  debounceMs: 350,
  timeoutMs: 5000,
  minQueryLength: 2,
  limit: 500,
  fields: 'slim',
  contentVersion: 'cv1',
  dimensionKey: 'search',
  fitPadding: 40,
  fitMaxZoom: 12
};

const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

let mod;
let mapStub;
let dispatched;

function respondWith(slugs) {
  global.fetch = jest.fn(() => Promise.resolve({
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: () => Promise.resolve(slugs.map((sl) => ({ slug: sl, name: 'N ' + sl, location: { lat: 46, lon: 8 }, score: 0.5 })))
  }));
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  window.sessionStorage.clear();
  window.localStorage.clear();
  document.body.innerHTML = '<div id="map"></div><div id="host"></div>';
  dispatched = [];
  window.PaddelbuchTinylyticsBeacon = { dispatch: (n, v) => dispatched.push([n, v]) };
  global.PaddelbuchTinylyticsBeacon = window.PaddelbuchTinylyticsBeacon;
  window.PaddelbuchFilterEngine = { setDimensionSelection: jest.fn(), applyFilters: jest.fn() };
  mapStub = { getContainer: () => document.getElementById('map'), on: jest.fn(), fitBounds: jest.fn() };
  global.L = { latLngBounds: () => ({ isValid: () => true }) };
  window.L = global.L;
  respondWith(['a', 'b']);
  jest.isolateModules(() => { mod = require(MODULE_PATH); });
  mod._resetCachesForTest();
  mod._setConfigForTest(Object.assign({}, CONFIG));
  mod._setStringsForTest(mod.I18N_DEFAULTS);
  mod.init(mapStub, document.getElementById('host'));
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  delete window.PaddelbuchTinylyticsBeacon;
  delete global.PaddelbuchTinylyticsBeacon;
  delete window.PaddelbuchFilterEngine;
});

async function type(text) {
  const input = document.querySelector('.search-box-input');
  input.value = text;
  input.dispatchEvent(new Event('input'));
  jest.advanceTimersByTime(CONFIG.debounceMs + 10);
  await flush();
  await flush();
}

describe('cache storage', () => {
  test('a result is cached in sessionStorage, not localStorage, with its names', async () => {
    await type('parkplatz');
    const keys = Object.keys(window.sessionStorage).filter((k) => k.indexOf('pbsearch:v2:cv1:') === 0);
    expect(keys).toHaveLength(1);
    expect(JSON.parse(window.sessionStorage.getItem(keys[0])).n).toEqual(['N a', 'N b']);
    expect(window.localStorage.length).toBe(0);
  });

  test('legacy entries in localStorage are removed; other keys are left alone', () => {
    window.localStorage.setItem('pbsearch:v1:cv0:https://x', '{}');
    window.localStorage.setItem('pbsearch:v2:cv1:https://y', '{}');
    window.localStorage.setItem('someone-else', 'keep');
    mod._removeLegacyEntriesForTest();
    expect(Object.keys(window.localStorage)).toEqual(['someone-else']);
  });
});

describe('getQuery and restoreQuery', () => {
  test('getQuery is the trimmed term, or empty below the minimum length', () => {
    const input = document.querySelector('.search-box-input');
    input.value = '  see  ';
    expect(mod.getQuery()).toBe('see');
    input.value = 's';
    expect(mod.getQuery()).toBe('');
  });

  test('a cached term is restored with no request, no fit and no analytics', async () => {
    await type('parkplatz');
    jest.advanceTimersByTime(mod._ANALYTICS_SETTLE_MS + 50);
    expect(dispatched).toHaveLength(1);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    mapStub.fitBounds.mockClear();
    window.PaddelbuchFilterEngine.setDimensionSelection.mockClear();
    document.querySelector('.search-box-input').value = '';

    const done = jest.fn();
    expect(mod.restoreQuery('parkplatz', done)).toBe(true);
    expect(document.querySelector('.search-box-input').value).toBe('parkplatz');
    expect(window.PaddelbuchFilterEngine.setDimensionSelection).toHaveBeenCalledWith('search', ['a', 'b']);
    expect(done).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(mod._ANALYTICS_SETTLE_MS + 50);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(mapStub.fitBounds).not.toHaveBeenCalled();
    expect(dispatched).toHaveLength(1);
  });

  test('a term that is not cached asks the API, still without a fit or an event', async () => {
    const done = jest.fn();
    mod.restoreQuery('bootsrampe', done);
    await flush();
    await flush();
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(mod._ANALYTICS_SETTLE_MS + 50);
    expect(mapStub.fitBounds).not.toHaveBeenCalled();
    expect(dispatched).toHaveLength(0);
  });

  test('a short term restores nothing and still calls done', () => {
    const done = jest.fn();
    expect(mod.restoreQuery('s', done)).toBe(false);
    expect(done).toHaveBeenCalledTimes(1);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('typing before a restored search settles ends the restore; the typed search is reported', async () => {
    let resolveFetch;
    global.fetch = jest.fn(() => new Promise((r) => { resolveFetch = r; }));
    const done = jest.fn();
    mod.restoreQuery('bootsrampe', done);
    respondWith(['c']);
    await type('see');
    expect(done).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(mod._ANALYTICS_SETTLE_MS + 50);
    expect(dispatched).toEqual([['search.query', 'see|1']]);
    void resolveFetch;
  });
});
