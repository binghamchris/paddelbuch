/**
 * First paint of the data quality page (WP5, UX finding N10).
 *
 * The page renders the map box hidden and an invisible placeholder copy of
 * the tab row. dashboard-switcher.js replaces the placeholder with the real
 * tab list, keeps the map hidden for Statistics (the default) and shows it,
 * attribute included, for a map tab, whether chosen by click or by the hash.
 * The layout timing runs in _tests/browser/dashboard-data-quality.browser.spec.js.
 *
 * @jest-environment jsdom
 */

const IDS = ['statistics', 'spot-freshness', 'freshness', 'coverage', 'obstacle-portage'];
const HASH = { statistics: 'statistiken', 'spot-freshness': 'einstiegsort-aktualitaet', freshness: 'gewaesseraktualitaet', coverage: 'gewaesserabdeckung', 'obstacle-portage': 'hindernis-portage' };
let listeners;

function setup(hash) {
  window.history.replaceState(null, '', '/offene-daten/datenqualitaet/' + (hash || ''));
  document.body.innerHTML =
    '<div id="dashboard-switcher" data-tabs-label="Dashboards">' +
    '<div class="dashboard-switcher-buttons dashboard-switcher-placeholder" aria-hidden="true">' +
    IDS.map(id => '<span class="dashboard-switcher-btn">' + id + '</span>').join('') +
    '</div></div>' +
    '<div id="dashboard-panel"><h2 id="dashboard-title"></h2><div id="dashboard-legend"></div>' +
    '<div id="dashboard-map" hidden><div data-map-loading></div></div><div id="dashboard-content"></div></div>';
  window.PaddelbuchDashboardRegistry = IDS.map((id, i) => ({
    id, hash: HASH[id], getName: () => 'Name ' + id, usesMap: i > 0, usesBoth: i === 1, activate: jest.fn(), deactivate: jest.fn()
  }));
  window.PaddelbuchDashboardMap = { getMap: () => ({ invalidateSize: jest.fn() }) };
  const add = window.addEventListener.bind(window);
  const spy = jest.spyOn(window, 'addEventListener').mockImplementation((type, fn, o) => {
    listeners.push([type, fn, o]);
    add(type, fn, o);
  });
  delete window.PaddelbuchDashboardSwitcher;
  jest.isolateModules(() => { require('../../assets/js/dashboard-switcher.js'); });
  spy.mockRestore();
}

const mapEl = () => document.getElementById('dashboard-map');
const click = id => document.getElementById('dashboard-tab-' + id).click();

beforeEach(() => { listeners = []; });
afterEach(() => {
  listeners.forEach(([type, fn, o]) => window.removeEventListener(type, fn, o));
  document.body.innerHTML = '';
  delete window.PaddelbuchDashboardRegistry;
  delete window.PaddelbuchDashboardMap;
  delete window.PaddelbuchDashboardSwitcher;
});

describe('placeholder tab row', () => {
  test('is replaced by the one real tab list', () => {
    setup('');
    expect(document.querySelector('.dashboard-switcher-placeholder')).toBeNull();
    expect(document.querySelectorAll('#dashboard-switcher > *').length).toBe(1);
    expect(document.querySelectorAll('[role="tablist"]').length).toBe(1);
    expect(document.querySelectorAll('[role="tab"]').length).toBe(5);
  });
});

describe('map box', () => {
  test('stays hidden on Statistics, the default', () => {
    setup('');
    expect(mapEl().hidden).toBe(true);
    expect(mapEl().style.display).toBe('none');
  });

  test('is shown (attribute removed) when a map tab is selected, and hidden again on Statistics', () => {
    setup('');
    click('coverage');
    expect(mapEl().hidden).toBe(false);
    expect(mapEl().hasAttribute('hidden')).toBe(false);
    expect(mapEl().style.display).toBe('');
    click('statistics');
    expect(mapEl().hidden).toBe(true);
  });

  test('is shown on load when the hash names a map tab, so its loading notice shows', () => {
    setup('#' + HASH[IDS[3]]);
    expect(mapEl().hidden).toBe(false);
  });

  test('is shown for a tab with both map and content', () => {
    setup('');
    click('spot-freshness');
    expect(mapEl().hidden).toBe(false);
    expect(document.getElementById('dashboard-content').style.display).toBe('');
  });
});
