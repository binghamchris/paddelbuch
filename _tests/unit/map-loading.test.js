/**
 * @jest-environment jsdom
 *
 * Map loading notice (map-loading.js, UX C14): the controller adopts the
 * server-rendered notice, hides it once every expected part has loaded,
 * shows the slow and failed notes with a retry button, and the pages and
 * scripts are wired to it.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf-8');
const loadingModule = require(path.join(ROOT, 'assets/js/map-loading.js'));

const PARTIAL = read('_includes/map-loading.html').replace(/\{% comment %\}[\s\S]*?\{% endcomment %\}/, '')
  .replace('{% t map.loading %}', 'Karte wird geladen...')
  .replace('{% t map.loading_retry %}', 'Erneut versuchen');

function fakeMap(withMarkup) {
  const container = document.createElement('div');
  container.className = 'map';
  container.tabIndex = 0;
  if (withMarkup) container.innerHTML = PARTIAL;
  const pane = document.createElement('div');
  pane.className = 'leaflet-map-pane';
  container.appendChild(pane);
  document.body.appendChild(container);
  return { getContainer: () => container };
}

beforeEach(() => {
  document.body.innerHTML = '';
  document.documentElement.lang = 'de';
  delete window.PaddelbuchMapA11y;
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('reduce / statusOf', () => {
  const { initialState, reduce, statusOf } = loadingModule;
  const run = (events) => events.reduce(reduce, initialState());

  test('done only when every expected part has completed', () => {
    let s = run([{ type: 'expect', part: 'tiles' }, { type: 'expect', part: 'data' }]);
    expect(statusOf(s)).toBe('loading');
    s = reduce(s, { type: 'complete', part: 'tiles' });
    expect(statusOf(s)).toBe('loading');
    s = reduce(s, { type: 'complete', part: 'data' });
    expect(statusOf(s)).toBe('done');
  });

  test('timeout makes a pending load slow; a failure wins over slow', () => {
    let s = run([{ type: 'expect', part: 'data' }, { type: 'timeout' }]);
    expect(statusOf(s)).toBe('slow');
    s = reduce(s, { type: 'fail', part: 'data' });
    expect(statusOf(s)).toBe('failed');
  });

  test('retry puts failed parts back to pending and clears slow', () => {
    const s = run([{ type: 'expect', part: 'data' }, { type: 'fail', part: 'data' }, { type: 'timeout' }, { type: 'retry' }]);
    expect(s).toEqual({ pending: ['data'], failed: [], slow: false });
    expect(statusOf(s)).toBe('loading');
  });

  test('a timeout after everything loaded changes nothing', () => {
    const s = run([{ type: 'expect', part: 'tiles' }, { type: 'complete', part: 'tiles' }, { type: 'timeout' }]);
    expect(statusOf(s)).toBe('done');
    expect(s.slow).toBe(false);
  });

  test('never mutates its input', () => {
    const s0 = initialState();
    const frozen = JSON.stringify(s0);
    reduce(s0, { type: 'expect', part: 'x' });
    expect(JSON.stringify(s0)).toBe(frozen);
  });
});

describe('attach', () => {
  test('adopts the server-rendered notice, moves it after the panes, hides it when loaded', () => {
    const map = fakeMap(true);
    const markup = map.getContainer().querySelector('[data-map-loading]');
    const loading = loadingModule.attach(map);
    expect(loading.element).toBe(markup);
    expect(map.getContainer().lastChild).toBe(markup);
    loading.expect('tiles');
    loading.expect('data');
    expect(markup.hidden).toBe(false);
    expect(markup.querySelector('[role="status"]').getAttribute('aria-live')).toBe('polite');
    expect(markup.querySelector('.map-loading-title').textContent).toBe('Karte wird geladen...');
    expect(markup.querySelector('.map-loading-retry').hidden).toBe(true);
    loading.complete('tiles');
    expect(markup.hidden).toBe(false);
    loading.complete('data');
    expect(markup.hidden).toBe(true);
    expect(loadingModule.attach(map)).toBe(loading);
    expect(loadingModule.get(map)).toBe(loading);
  });

  test('builds the notice when the page has no markup', () => {
    const map = fakeMap(false);
    const loading = loadingModule.attach(map);
    loading.expect('basemap');
    const el = map.getContainer().querySelector('.map-loading');
    expect(el).not.toBeNull();
    expect(el.hidden).toBe(false);
    expect(el.querySelector('.map-loading-retry').textContent).toBe('Erneut versuchen');
  });

  test('slow after SLOW_MS: hint and retry button; retry runs the handlers and starts over', () => {
    const map = fakeMap(true);
    const loading = loadingModule.attach(map);
    const handler = jest.fn();
    loading.onRetry(handler);
    loading.expect('data');
    jest.advanceTimersByTime(loadingModule.SLOW_MS - 1);
    expect(loading.status()).toBe('loading');
    jest.advanceTimersByTime(1);
    expect(loading.status()).toBe('slow');
    const el = loading.element;
    expect(el.querySelector('.map-loading-title').textContent).toBe('Die Karte l\u00e4dt langsam');
    expect(el.querySelector('.map-loading-hint').hidden).toBe(false);
    const button = el.querySelector('.map-loading-retry');
    expect(button.hidden).toBe(false);
    button.click();
    expect(handler).toHaveBeenCalledTimes(1);
    expect(loading.status()).toBe('loading');
    expect(button.hidden).toBe(true);
    jest.advanceTimersByTime(loadingModule.SLOW_MS);
    expect(loading.status()).toBe('slow');
  });

  test('a failure shows the failed note; focus on the retry button moves to the map when it goes', () => {
    const map = fakeMap(true);
    const loading = loadingModule.attach(map);
    loading.expect('data');
    loading.fail('data');
    const el = loading.element;
    expect(el.querySelector('.map-loading-title').textContent).toBe('Kartendaten konnten nicht geladen werden');
    const button = el.querySelector('.map-loading-retry');
    button.focus();
    loading.onRetry(() => loading.complete('data'));
    button.click();
    expect(loading.status()).toBe('done');
    expect(el.hidden).toBe(true);
    expect(document.activeElement).toBe(map.getContainer());
  });

  test('uses the localised strings of map-a11y.js when present', () => {
    window.PaddelbuchMapA11y = { getStrings: () => ({ loading: 'Loading map...', loadingSlow: 'Slow',
      loadingSlowHint: 'Wait', loadingFailed: 'Failed', loadingFailedHint: 'Check', loadingRetry: 'Try again' }) };
    const map = fakeMap(false);
    const loading = loadingModule.attach(map);
    loading.expect('tiles');
    expect(loading.element.querySelector('.map-loading-title').textContent).toBe('Loading map...');
    expect(loading.element.querySelector('.map-loading-retry').textContent).toBe('Try again');
  });

  test('trackTileLayer waits for the first load and redraws on retry until loaded', () => {
    const map = fakeMap(true);
    const loading = loadingModule.attach(map);
    const listeners = {};
    const layer = { once: (ev, fn) => { listeners[ev] = fn; }, redraw: jest.fn() };
    loadingModule.trackTileLayer(map, layer);
    expect(loading.status()).toBe('loading');
    loading.retry();
    expect(layer.redraw).toHaveBeenCalledTimes(1);
    listeners.load();
    expect(loading.status()).toBe('done');
    loading.retry();
    expect(layer.redraw).toHaveBeenCalledTimes(1);
  });
});

describe('data-loader failed tiles (the retry path)', () => {
  test('a failed tile is counted, stays cached empty, and is fetched again after forgetFailedTiles', async () => {
    jest.useRealTimers();
    require(path.join(ROOT, 'assets/js/data-loader.js'));
    const loader = window.PaddelbuchDataLoader;
    loader.clearCache();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    let calls = 0;
    window.fetch = jest.fn(() => {
      calls++;
      return calls === 1
        ? Promise.reject(new Error('offline'))
        : Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ data: [{ slug: 'a' }] }) });
    });
    expect(await loader.fetchTile('spots', 1, 2, 'de')).toEqual({ data: [] });
    expect(loader.failedTileCount()).toBe(1);
    await loader.fetchTile('spots', 1, 2, 'de');
    expect(calls).toBe(1);
    loader.forgetFailedTiles();
    expect(loader.failedTileCount()).toBe(0);
    expect(await loader.fetchTile('spots', 1, 2, 'de')).toEqual({ data: [{ slug: 'a' }] });
    expect(calls).toBe(2);
    warn.mockRestore();
    delete window.fetch;
  });
});

describe('wiring', () => {
  const MAP_PAGES = {
    '_includes/map-init.html': 'map',
    '_layouts/spot.html': 'spot-map',
    '_layouts/waterway.html': 'waterway-map',
    '_layouts/obstacle.html': 'obstacle-map',
    '_layouts/notice.html': 'notice-map'
  };

  test.each(Object.keys(MAP_PAGES))('%s renders the notice in the map and loads map-loading.js before paddelbuch-map.js', (file) => {
    const src = read(file);
    const div = new RegExp('<div id="[^"]*" class="map"[^>]*>([^\\n]*)</div>').exec(src);
    expect(div[1]).toContain('{% include map-loading.html %}');
    expect(src.indexOf('/assets/js/map-loading.js')).toBeGreaterThan(-1);
    expect(src.indexOf('/assets/js/map-loading.js')).toBeLessThan(src.indexOf('/assets/js/paddelbuch-map.js'));
  });

  test('the dashboard renders the notice before its scripts run and loads map-loading.js before dashboard-map.js', () => {
    const src = read('offene-daten/datenqualitaet.html');
    expect(src).toMatch(/<div id="dashboard-map"[^>]*>\{% include map-loading\.html %\}<\/div>/);
    expect(src.indexOf('- /assets/js/map-loading.js')).toBeGreaterThan(-1);
    expect(src.indexOf('- /assets/js/map-loading.js')).toBeLessThan(src.indexOf('- /assets/js/dashboard-map.js'));
  });

  test('the partial is a polite status region, with no inline style or script', () => {
    const src = read('_includes/map-loading.html');
    expect(src).toContain('role="status"');
    expect(src).toContain('aria-live="polite"');
    expect(src).toContain('{% t map.loading %}');
    expect(src).toContain('{% t map.loading_retry %}');
    expect(src).not.toMatch(/style=|<script/);
  });

  test('the scripts report their parts', () => {
    expect(read('assets/js/paddelbuch-map.js')).toContain('PaddelbuchMapLoading.trackTileLayer(map, tileLayer)');
    const init = read('assets/js/map-data-init.js');
    expect(init).toContain("loading.expect('data')");
    expect(init).toContain("loading.complete('data')");
    expect(init).toContain("loading.fail('data')");
    const dash = read('assets/js/dashboard-map.js');
    expect(dash).toContain("loading.expect('basemap')");
    expect(dash).toContain("loading.complete('basemap')");
  });
});
