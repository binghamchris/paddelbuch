/**
 * German tab ids in the URL hash (owner request, 19 Dec 2026): URL segments
 * on the site are German, so the dashboard tab hash is too, the same in both
 * languages, ASCII with ae/oe/ue. The module ids stay the analytics values
 * and DOM ids. Run with the five real dashboard modules and the real
 * switcher.
 *
 * @jest-environment jsdom
 */

const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const MODULES = ['statistics', 'spot-freshness', 'freshness', 'coverage', 'obstacle-portage'];
const EXPECTED = {
  statistics: 'statistiken',
  'spot-freshness': 'einstiegsort-aktualitaet',
  freshness: 'gewaesseraktualitaet',
  coverage: 'gewaesserabdeckung',
  'obstacle-portage': 'hindernis-portage'
};
let listeners;

function loadModules() {
  window.Chart = undefined;
  window.PaddelbuchDashboardData = {};
  delete window.PaddelbuchDashboardRegistry;
  jest.isolateModules(() => {
    MODULES.forEach((m) => require(path.join(ROOT, 'assets/js', m + '-dashboard.js')));
  });
  return window.PaddelbuchDashboardRegistry;
}

function setupPage(url) {
  window.history.replaceState(null, '', url);
  document.documentElement.lang = url.startsWith('/en/') ? 'en' : 'de';
  document.body.innerHTML =
    '<a class="dropdown-item" href="/en/offene-daten/datenqualitaet/" hreflang="en" data-tinylytics-event="language.switch" data-tinylytics-event-value="en">EN</a>' +
    '<div id="dashboard-switcher" data-tabs-label="Dashboards"></div>' +
    '<div id="dashboard-panel"><h2 id="dashboard-title"></h2><div id="dashboard-description"></div><div id="dashboard-legend"></div>' +
    '<div id="dashboard-map" hidden></div><div id="dashboard-content"></div></div>';
  loadModules();
  window.PaddelbuchDashboardMap = { getMap: () => null };
  window.PaddelbuchTinylyticsBeacon = { dispatch: jest.fn() };
  const add = window.addEventListener.bind(window);
  const spy = jest.spyOn(window, 'addEventListener').mockImplementation((type, fn, o) => {
    listeners.push([type, fn, o]);
    add(type, fn, o);
  });
  delete window.PaddelbuchDashboardSwitcher;
  jest.isolateModules(() => { require('../../assets/js/dashboard-switcher.js'); });
  spy.mockRestore();
}

const selected = () => Array.from(document.querySelectorAll('[role="tab"][aria-selected="true"]')).map((t) => t.dataset.dashboardId);

beforeEach(() => { listeners = []; });
afterEach(() => {
  listeners.forEach(([type, fn, o]) => window.removeEventListener(type, fn, o));
  document.body.innerHTML = '';
  ['PaddelbuchDashboardRegistry', 'PaddelbuchDashboardMap', 'PaddelbuchTinylyticsBeacon', 'PaddelbuchDashboardSwitcher',
    'PaddelbuchDashboardData', 'PaddelbuchStatisticsDashboard', 'PaddelbuchSpotFreshnessDashboard',
    'PaddelbuchFreshnessDashboard', 'PaddelbuchCoverageDashboard', 'PaddelbuchObstaclePortageDashboard'].forEach((k) => delete window[k]);
});

describe('the hash ids of the real dashboards', () => {
  test('each module has its German hash id; the module ids are unchanged', () => {
    const registry = loadModules();
    expect(registry.map((d) => d.id)).toEqual(MODULES);
    registry.forEach((d) => expect(d.hash).toBe(EXPECTED[d.id]));
  });

  test('every hash id is lower-case ASCII (a-z, 0-9, hyphen) and unique', () => {
    const hashes = loadModules().map((d) => d.hash);
    hashes.forEach((h) => expect(h).toMatch(/^[a-z0-9-]+$/));
    expect(new Set(hashes).size).toBe(hashes.length);
  });
});

describe('hash round trip with the real modules', () => {
  test.each(MODULES)('the German hash of %s on load selects it; the tab and panel DOM ids keep the module id', (id) => {
    setupPage('/offene-daten/datenqualitaet/#' + EXPECTED[id]);
    expect(selected()).toEqual([id]);
    expect(document.getElementById('dashboard-tab-' + id)).not.toBeNull();
    expect(window.location.hash).toBe('#' + EXPECTED[id]);
  });

  test.each(['#coverage', '#statistics', '#obstacle-portage', '#Gewaesserabdeckung', '#gewässerabdeckung'])(
    'the old English or a misspelt id (%s) opens Statistiken', (hash) => {
      setupPage('/offene-daten/datenqualitaet/' + hash);
      expect(selected()).toEqual(['statistics']);
    });

  test('a user switch writes the German hash; analytics still get the module id', () => {
    setupPage('/offene-daten/datenqualitaet/');
    document.getElementById('dashboard-tab-coverage').click();
    expect(window.location.hash).toBe('#gewaesserabdeckung');
    expect(window.PaddelbuchTinylyticsBeacon.dispatch).toHaveBeenCalledTimes(1);
    expect(window.PaddelbuchTinylyticsBeacon.dispatch).toHaveBeenCalledWith('dashboard.switch', 'coverage');
    // and the language link carries the German id to the English page
    expect(document.querySelector('a[hreflang="en"]').getAttribute('href')).toBe('/en/offene-daten/datenqualitaet/#gewaesserabdeckung');
  });

  test('the English page uses the same German ids', () => {
    setupPage('/en/offene-daten/datenqualitaet/#hindernis-portage');
    expect(selected()).toEqual(['obstacle-portage']);
  });

  test('hashchange to a German id selects it; to an English one changes nothing', () => {
    setupPage('/offene-daten/datenqualitaet/#gewaesserabdeckung');
    window.history.replaceState(null, '', window.location.pathname + '#einstiegsort-aktualitaet');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(selected()).toEqual(['spot-freshness']);
    window.history.replaceState(null, '', window.location.pathname + '#freshness');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(selected()).toEqual(['spot-freshness']);
  });
});
