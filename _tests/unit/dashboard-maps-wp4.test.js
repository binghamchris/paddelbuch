/**
 * @jest-environment jsdom
 */

/**
 * Dashboard maps say what each item means (WP4: UX findings C34, S-DQ-05,
 * S-DQ-15, NEW-1, C35 labels), run against the real Leaflet build with the
 * real map-a11y.js, markers-in-view.js and dashboard modules:
 *
 * - every waterway is one named entry in the keyboard items list, covered
 *   and uncovered parts together; the 50-entry cap note works;
 * - popups carry the tab's value (covered km and share, median age,
 *   portage status) and link to the waterway page;
 * - no popup HTML has a style attribute (the CSP blocks it);
 * - the first map view fits Switzerland where it did not show all of it,
 *   once; desktop keeps its view;
 * - the German page reads German place names from the basemap.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const run = (rel) => new Function(fs.readFileSync(path.join(ROOT, rel), 'utf-8'))();
const CH = [[45.818, 5.956], [47.808, 10.492]];

function setup(lang) {
  jest.resetModules();
  document.documentElement.lang = lang || 'de';
  document.body.innerHTML = '<div id="dashboard-map"></div><div id="dashboard-content"></div>' +
    '<h2 id="dashboard-title"></h2><p id="dashboard-description"></p><div id="dashboard-legend"></div>';
  window.L = require('leaflet');
  window.Chart = undefined;
  run('assets/js/dashboard-chart-text.js');
  run('assets/js/dashboard-line-styles.js');
  const a11y = require(path.join(ROOT, 'assets/js/map-a11y.js'));
  a11y._resetStrings();
  const miv = require(path.join(ROOT, 'assets/js/markers-in-view.js'));
  const map = window.L.map('dashboard-map');
  map.getSize = () => window.L.point(800, 600);
  map.setView([46.9, 7.5], 9);
  a11y.attachKeyboard(map);
  return { L: window.L, map, miv };
}

function line(a, b) {
  return [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [a, b] } }];
}

function openFromList(ctl, label) {
  ctl.refresh();
  ctl.element.querySelector('.markers-in-view-toggle').click();
  const item = Array.from(ctl.element.querySelectorAll('.markers-in-view-item')).find((b) => b.textContent === label);
  expect(item).toBeDefined();
  item.focus();
  item.click();
  return document.querySelector('.leaflet-popup .leaflet-popup-content');
}

const listLabels = (ctl) => {
  ctl.refresh();
  return Array.from(ctl.element.querySelectorAll('.markers-in-view-item')).map((b) => b.textContent);
};

afterEach(() => {
  ['PaddelbuchDashboardData', 'PaddelbuchDashboardRegistry', 'PaddelbuchCoverageDashboard',
    'PaddelbuchFreshnessDashboard', 'PaddelbuchObstaclePortageDashboard', 'PaddelbuchDashboardMap'].forEach((k) => delete window[k]);
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  document.documentElement.lang = '';
});

describe('coverage tab', () => {
  function activate(metrics) {
    const env = setup('de');
    window.PaddelbuchDashboardData = { coverageMetrics: metrics, coverageSummary: {} };
    run('assets/js/coverage-dashboard.js');
    window.PaddelbuchCoverageDashboard.activate({ map: env.map, legendEl: document.getElementById('dashboard-legend') });
    return env;
  }

  const AARE = {
    slug: 'aare', name: 'Aare', spotCount: 5, coveredLength: 12300, uncoveredLength: 8200,
    coveredSegments: line([7.4, 46.9], [7.45, 46.95]), uncoveredSegments: line([7.5, 46.95], [7.55, 46.97])
  };

  test('each waterway is one named entry, covered and uncovered parts together', () => {
    const { map, miv } = activate([AARE, Object.assign({}, AARE, { slug: 'emme', name: 'Emme', coveredSegments: null, coveredLength: 0 })]);
    expect(listLabels(miv.attach(map)).sort()).toEqual(['Gewässer: Aare, 60% abgedeckt', 'Gewässer: Emme, 0% abgedeckt']);
  });

  test('a waterway with only its uncovered part in view is still listed', () => {
    const { map, miv } = activate([Object.assign({}, AARE, { coveredSegments: line([9.9, 46.0], [9.95, 46.05]) })]);
    expect(listLabels(miv.attach(map))).toEqual(['Gewässer: Aare, 60% abgedeckt']);
  });

  test('the popup shows covered km and share and links to the waterway page; focus goes to the link', () => {
    const { map, miv } = activate([AARE]);
    const content = openFromList(miv.attach(map), 'Gewässer: Aare, 60% abgedeckt');
    expect(content.textContent).toContain('Abgedeckt: 12.3 km von 20.5 km (60%)');
    expect(content.querySelector('.popup-title > h2.h1').textContent).toBe('Aare');
    const link = content.querySelector('a.popup-btn');
    expect(link.getAttribute('href')).toBe('/gewaesser/aare/');
    expect(link.textContent).toBe('Weitere Details');
    expect(document.activeElement).toBe(link);
  });

  test('the list caps at 50 waterways and says so', () => {
    const many = [];
    for (let i = 0; i < 60; i++) {
      many.push(Object.assign({}, AARE, { slug: 'w' + i, name: 'W' + i, coveredSegments: line([7.4 + i * 0.002, 46.9], [7.41 + i * 0.002, 46.91]) }));
    }
    const { map, miv } = activate(many);
    const ctl = miv.attach(map);
    ctl.refresh();
    expect(ctl.element.querySelector('.markers-in-view-toggle').textContent).toBe('Einträge im Kartenausschnitt (60)');
    ctl.element.querySelector('.markers-in-view-toggle').click();
    expect(ctl.element.querySelectorAll('.markers-in-view-item').length).toBe(50);
    expect(ctl.element.querySelector('.markers-in-view-note').textContent).toMatch(/^50 von 60 angezeigt/);
  });
});

describe('waterway freshness tab', () => {
  function activate(lang) {
    const env = setup(lang);
    window.PaddelbuchColors = { green1: '#07753f', warningYellow: '#ffb200', dangerRed: '#c40200', purple1: '#69599b' };
    window.PaddelbuchDashboardData = {
      freshnessSummary: {},
      freshnessMetrics: [
        { slug: 'reuss', name: 'Reuss', spotCount: 3, medianAgeDays: 73, color: '#07753F', geometry: line([7.4, 46.9], [7.45, 46.95])[0].geometry },
        { slug: 'limmat', name: 'Limmat', spotCount: 0, medianAgeDays: null, color: '#69599b', geometry: line([7.5, 46.9], [7.55, 46.95])[0].geometry }
      ]
    };
    if (lang === 'en') {
      const el = document.createElement('script');
      el.type = 'application/json';
      el.id = 'freshness-i18n';
      el.textContent = JSON.stringify({ marker_label: 'Waterway: %{name}, median age %{age}', marker_label_no_spots: 'Waterway: %{name}, no spots', popup_years: 'years', more_details: 'More details' });
      document.body.appendChild(el);
    }
    run('assets/js/freshness-dashboard.js');
    window.PaddelbuchFreshnessDashboard.activate({ map: env.map, legendEl: document.getElementById('dashboard-legend') });
    return env;
  }

  afterEach(() => { delete window.PaddelbuchColors; });

  test('waterways are named with their median age, or no spots', () => {
    const { map, miv } = activate('de');
    expect(listLabels(miv.attach(map)).sort()).toEqual(['Gewässer: Limmat, keine Einstiegsorte', 'Gewässer: Reuss, Median-Alter 0.2 Jahre']);
  });

  test('the popup links to the waterway page; the swatch is a class, with no style attribute (NEW-1)', () => {
    const { map, miv } = activate('de');
    const content = openFromList(miv.attach(map), 'Gewässer: Reuss, Median-Alter 0.2 Jahre');
    const swatch = content.querySelector('.dashboard-popup-icon');
    expect(swatch.classList.contains('dashboard-popup-icon--fresh')).toBe(true);
    expect(content.querySelector('[style]')).toBeNull();
    expect(content.querySelector('a.popup-btn').getAttribute('href')).toBe('/gewaesser/reuss/');
    expect(content.textContent).toContain('Median-Alter: 0.2 Jahre');
  });

  test('the no-data swatch class, and English names and link', () => {
    const { map, miv } = activate('en');
    const content = openFromList(miv.attach(map), 'Waterway: Limmat, no spots');
    expect(content.querySelector('.dashboard-popup-icon--no-data')).not.toBeNull();
    expect(content.querySelector('a.popup-btn').getAttribute('href')).toBe('/en/gewaesser/limmat/');
  });
});

describe('no popup carries a style attribute (the CSP style-src blocks it)', () => {
  test('coverage, waterway freshness, spot freshness and obstacle popups', () => {
    setup('de');
    window.PaddelbuchColors = { green1: '#07753f', purple1: '#69599b' };
    ['coverage-dashboard.js', 'freshness-dashboard.js', 'spot-freshness-dashboard.js', 'obstacle-portage-dashboard.js']
      .forEach((f) => run('assets/js/' + f));
    const html = [
      window.PaddelbuchCoverageDashboard.buildPopupHtml({ slug: 'a', name: 'A', spotCount: 1, coveredLength: 1, uncoveredLength: 1 }, {
        popup_spots: 'E', popup_covered: '%{covered} %{total} %{share}', more_details: 'D' }),
      window.PaddelbuchFreshnessDashboard.buildPopupHtml({ slug: 'a', name: 'A', spotCount: 1, medianAgeDays: 10, color: '#07753f' },
        window.PaddelbuchFreshnessDashboard.getStrings()),
      window.PaddelbuchSpotFreshnessDashboard.buildPopupHtml({ slug: 'a', name: 'A', category: 'fresh', ageDays: 3 },
        window.PaddelbuchSpotFreshnessDashboard.getStrings()),
      window.PaddelbuchObstaclePortageDashboard.buildPopupHtml({ slug: 'a', name: 'A', portageCategory: 'unknown' },
        window.PaddelbuchObstaclePortageDashboard.getStrings())
    ];
    html.forEach((h) => expect(h).not.toMatch(/\sstyle\s*=/i));
    delete window.PaddelbuchColors;
  });
});

describe('obstacle portage tab', () => {
  test('an unrecognised portage category is shown as unknown, in the name and the popup', () => {
    setup('de');
    window.PaddelbuchColors = { green1: '#07753f', purple1: '#69599b', dangerRed: '#c40200', warningYellow: '#ffb200' };
    run('assets/js/obstacle-portage-dashboard.js');
    const mod = window.PaddelbuchObstaclePortageDashboard;
    const strings = mod.getStrings();
    const obstacle = { slug: 'x', name: 'Wehr', portageCategory: 'bogus' };
    expect(mod.buildLabel(obstacle, strings)).toBe('Hindernis: Wehr, Portage unbekannt');
    expect(() => mod.buildPopupHtml(obstacle, strings)).not.toThrow();
    expect(mod.buildPopupHtml(obstacle, strings)).toContain('Portage unbekannt');
    delete window.PaddelbuchColors;
  });

  test('the popup says the portage status next to its shape', () => {
    const { map, miv } = setup('de');
    window.PaddelbuchDashboardData = { obstaclePortageMapData: [
      { name: 'Damm', slug: 'damm', lat: 46.9, lon: 7.5 }
    ] };
    run('assets/js/obstacle-portage-dashboard.js');
    window.PaddelbuchObstaclePortageDashboard.activate({ map });
    const content = openFromList(miv.attach(map), 'Hindernis: Damm, Portage unbekannt');
    const head = content.querySelector('.popup-icon-div');
    expect(head.textContent).toBe('Portage unbekannt');
    expect(head.querySelector('.dashboard-popup-icon svg polygon')).not.toBeNull();
  });
});

describe('first map view (dashboard-map.js)', () => {
  function loadMap(width, height) {
    jest.resetModules();
    document.documentElement.lang = 'de';
    document.body.innerHTML = '<div id="dashboard-map"></div>';
    window.L = require('leaflet');
    window.L.maplibreGL = undefined;
    run('assets/js/dashboard-map.js');
    const map = window.PaddelbuchDashboardMap.getMap();
    map.getSize = () => window.L.point(width, height);
    // The size changed from 0 to the real one, as when the hidden box shows.
    map.setView([46.801111, 8.226667], 8, { animate: false });
    return map;
  }

  test('a phone (358 x 506 px map) gets all of Switzerland, once', () => {
    const map = loadMap(358, 506);
    expect(map.getBounds().contains(CH)).toBe(false);
    window.PaddelbuchDashboardMap.frameOnFirstShow();
    expect(map.getBounds().contains(CH)).toBe(true);
    expect(map.getZoom()).toBeLessThan(7);
    // The fit is not rounded down to a whole zoom level: quarter steps, so Switzerland fills the map.
    expect(map.options.zoomSnap).toBe(0.25);
    expect(map.getMinZoom()).toBeLessThanOrEqual(map.getZoom());
    // Room to pan around Switzerland, so popups can auto-pan into view.
    const mb = map.options.maxBounds;
    expect(mb.contains(CH)).toBe(true);
    expect(mb.getNorth() - mb.getSouth()).toBeGreaterThan((47.808 - 45.818) * 1.9);
    // The visitor zooms in; the next map tab keeps that view.
    map.setView([47.37, 8.54], 10, { animate: false });
    window.PaddelbuchDashboardMap.frameOnFirstShow();
    expect(map.getZoom()).toBe(10);
  });

  test('desktop (1288 x 835 px map) keeps its first view', () => {
    const map = loadMap(1288, 835);
    const before = map.getCenter();
    window.PaddelbuchDashboardMap.frameOnFirstShow();
    expect(map.getZoom()).toBe(8);
    expect(map.getCenter()).toEqual(before);
    expect(map.getMinZoom()).toBe(7);
    expect(map.options.zoomSnap).toBe(1);
    expect(map.options.maxBounds.getNorth()).toBeCloseTo(47.8, 5);
  });

  // Beside the side list of tabs (from 992 px) the map is narrower than the
  // page: 624 px at a 1024 px window, 804 px at 1280, 984 px at 1440.
  // shortcut: jsdom has no 3D transforms, so Leaflet snaps whole zoom levels
  // here (7); the quarter-step zooms (7.5, 7.75) are measured in
  // _tests/browser/dashboard-tabs.browser.spec.js.
  test.each([624, 804])('beside the tab list (%i px wide map) the first view is fitted to Switzerland, once', (w) => {
    const map = loadMap(w, 650);
    expect(map.getBounds().contains(CH)).toBe(false);
    window.PaddelbuchDashboardMap.frameOnFirstShow();
    expect(map.getBounds().contains(CH)).toBe(true);
    expect(map.getZoom()).toBeLessThan(8);
    map.setView([47.37, 8.54], 10, { animate: false });
    window.PaddelbuchDashboardMap.frameOnFirstShow();
    expect(map.getZoom()).toBe(10);
  });

  test('beside the tab list at 1440 (984 px wide map) zoom 8 already shows Switzerland and is kept', () => {
    const map = loadMap(984, 650);
    expect(map.getBounds().contains(CH)).toBe(true);
    const before = map.getCenter();
    window.PaddelbuchDashboardMap.frameOnFirstShow();
    expect(map.getZoom()).toBe(8);
    expect(map.getCenter()).toEqual(before);
  });

  test('a hidden (zero size) map is not framed yet; the first real show is', () => {
    const map = loadMap(0, 0);
    window.PaddelbuchDashboardMap.frameOnFirstShow();
    expect(map.getZoom()).toBe(8);
    map.getSize = () => window.L.point(358, 506);
    window.PaddelbuchDashboardMap.frameOnFirstShow();
    expect(map.getBounds().contains(CH)).toBe(true);
  });
});

describe('basemap place names (dashboard-map.js localizeLabels)', () => {
  const NAME_EN = ['coalesce', ['get', 'name_en'], ['get', 'name']];
  function fakeGl() {
    const layers = [
      { id: 'label_city', type: 'symbol', layout: { 'text-field': ['case', ['has', 'name:nonlatin'], ['concat', ['get', 'name:latin'], '\n', ['get', 'name:nonlatin']], NAME_EN] } },
      { id: 'water_name_point_label', type: 'symbol', layout: { 'text-field': NAME_EN } },
      { id: 'highway-shield-non-us', type: 'symbol', layout: { 'text-field': ['to-string', ['get', 'ref']] } },
      { id: 'water', type: 'fill', paint: {} }
    ];
    return { getStyle: () => ({ layers }), setLayoutProperty: jest.fn() };
  }
  function loadModule(lang) {
    jest.resetModules();
    document.documentElement.lang = lang;
    document.body.innerHTML = '<div id="dashboard-map"></div>';
    window.L = require('leaflet');
    run('assets/js/dashboard-map.js');
    return window.PaddelbuchDashboardMap;
  }

  test('German page: place names read name:de, then name_de, then the local name; road shields unchanged; once', () => {
    const dm = loadModule('de');
    const gl = fakeGl();
    dm.localizeLabels(gl);
    const calls = gl.setLayoutProperty.mock.calls;
    expect(calls.map((c) => c[0])).toEqual(['label_city', 'water_name_point_label']);
    const german = ['coalesce', ['get', 'name:de'], ['get', 'name_de'], ['get', 'name']];
    expect(calls[1][2]).toEqual(german);
    expect(calls[0][2][3]).toEqual(german);
    expect(calls[0][2][2]).toEqual(['concat', ['get', 'name:latin'], '\n', ['get', 'name:nonlatin']]);
    dm.localizeLabels(gl);
    expect(gl.setLayoutProperty).toHaveBeenCalledTimes(2);
  });

  test('English page: the style keeps its English names', () => {
    const dm = loadModule('en');
    const gl = fakeGl();
    dm.localizeLabels(gl);
    expect(gl.setLayoutProperty).not.toHaveBeenCalled();
  });

  test('the basemap is localised when its style loads, and again at load (idempotent)', () => {
    const src = fs.readFileSync(path.join(ROOT, 'assets/js/dashboard-map.js'), 'utf-8');
    expect(src).toMatch(/gl\.once\('style\.load', function\(\) \{ localizeLabels\(gl\); \}\);/);
    expect(src).toMatch(/gl\.once\('load', function\(\) \{ localizeLabels\(gl\); \}\);/);
  });
});

describe('dashboard-switcher.js frames the map when a map tab is shown', () => {
  test('frameOnFirstShow after invalidateSize for map tabs, not for Statistics', () => {
    jest.resetModules();
    window.history.replaceState(null, '', '/offene-daten/datenqualitaet/');
    document.body.innerHTML = '<div id="dashboard-switcher"></div><div id="dashboard-panel"><div id="dashboard-map" hidden></div><div id="dashboard-content"></div></div>';
    const order = [];
    const map = { invalidateSize: jest.fn(() => order.push('invalidate')) };
    window.PaddelbuchDashboardMap = { getMap: () => map, frameOnFirstShow: jest.fn(() => order.push('frame')) };
    window.PaddelbuchDashboardRegistry = [
      { id: 'statistics', getName: () => 'S', usesMap: false, activate: jest.fn(), deactivate: jest.fn() },
      { id: 'coverage', getName: () => 'C', usesMap: true, activate: jest.fn(), deactivate: jest.fn() }
    ];
    jest.isolateModules(() => { require('../../assets/js/dashboard-switcher.js'); });
    expect(window.PaddelbuchDashboardMap.frameOnFirstShow).not.toHaveBeenCalled();
    document.getElementById('dashboard-tab-coverage').click();
    expect(order).toEqual(['invalidate', 'frame']);
    delete window.PaddelbuchDashboardSwitcher;
  });
});
