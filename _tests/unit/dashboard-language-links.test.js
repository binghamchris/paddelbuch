/**
 * The language switch keeps the dashboard tab (owner report on the PR
 * preview, 19 Dec 2026).
 *
 * On the data quality page dashboard-switcher.js keeps the header's
 * language links in step with the URL hash: a valid tab id is appended (on
 * load, after a tab switch, which writes the hash with replaceState and so
 * fires no hashchange, and on hashchange); an absent or invalid hash adds
 * nothing. The analytics attributes stay as they are. Other pages do not
 * load the switcher, so their links never carry a hash.
 * The click-through in both directions runs in
 * _tests/browser/dashboard-data-quality.browser.spec.js.
 *
 * @jest-environment jsdom
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const IDS = ['statistics', 'spot-freshness', 'freshness', 'coverage', 'obstacle-portage'];
const HASH = { statistics: 'statistiken', 'spot-freshness': 'einstiegsort-aktualitaet', freshness: 'gewaesseraktualitaet', coverage: 'gewaesserabdeckung', 'obstacle-portage': 'hindernis-portage' };
let listeners;

function setup(hash, lang) {
  const de = (lang || 'de') === 'de';
  window.history.replaceState(null, '', (de ? '' : '/en') + '/offene-daten/datenqualitaet/' + (hash || ''));
  document.body.innerHTML =
    '<ul class="dropdown-menu">' +
    (de
      ? '<li><a class="dropdown-item active" href="#" hreflang="de" aria-current="true">DE</a></li>' +
        '<li><a class="dropdown-item" href="/en/offene-daten/datenqualitaet/" hreflang="en" data-tinylytics-event="language.switch" data-tinylytics-event-value="en">EN</a></li>'
      : '<li><a class="dropdown-item" href="/offene-daten/datenqualitaet/" hreflang="de" data-tinylytics-event="language.switch" data-tinylytics-event-value="de">DE</a></li>' +
        '<li><a class="dropdown-item active" href="#" hreflang="en" aria-current="true">EN</a></li>') +
    '</ul>' +
    '<div id="dashboard-switcher" data-tabs-label="Dashboards"></div>' +
    '<div id="dashboard-panel"><h2 id="dashboard-title"></h2><div id="dashboard-legend"></div>' +
    '<div id="dashboard-map" hidden></div><div id="dashboard-content"></div></div>';
  window.PaddelbuchDashboardRegistry = IDS.map((id, i) => ({
    id, hash: HASH[id], getName: () => id, usesMap: i > 0, activate: jest.fn(), deactivate: jest.fn()
  }));
  window.PaddelbuchDashboardMap = { getMap: () => ({ invalidateSize: jest.fn() }) };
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

const switchLink = () => document.querySelector('a[data-tinylytics-event="language.switch"]');
const activeLink = () => document.querySelector('a.dropdown-item.active');
const hashTo = (h) => {
  window.history.replaceState(null, '', window.location.pathname + h);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
};

beforeEach(() => { listeners = []; });
afterEach(() => {
  listeners.forEach(([type, fn, o]) => window.removeEventListener(type, fn, o));
  document.body.innerHTML = '';
  ['PaddelbuchDashboardRegistry', 'PaddelbuchDashboardMap', 'PaddelbuchTinylyticsBeacon', 'PaddelbuchDashboardSwitcher']
    .forEach((k) => delete window[k]);
});

describe('language links follow the dashboard tab', () => {
  test('no hash on load: the link is left as it is', () => {
    setup('');
    expect(switchLink().getAttribute('href')).toBe('/en/offene-daten/datenqualitaet/');
  });

  test('a tab hash on load is carried (de -> en)', () => {
    setup('#gewaesserabdeckung');
    expect(switchLink().getAttribute('href')).toBe('/en/offene-daten/datenqualitaet/#gewaesserabdeckung');
  });

  test('a tab hash on load is carried (en -> de)', () => {
    setup('#hindernis-portage', 'en');
    expect(switchLink().getAttribute('href')).toBe('/offene-daten/datenqualitaet/#hindernis-portage');
  });

  test('an invalid hash on load adds nothing (also the old English ids)', () => {
    setup('#coverage');
    expect(switchLink().getAttribute('href')).toBe('/en/offene-daten/datenqualitaet/');
    setup('#Gewaesserabdeckung');
    expect(switchLink().getAttribute('href')).toBe('/en/offene-daten/datenqualitaet/');
    setup('#nope');
    expect(switchLink().getAttribute('href')).toBe('/en/offene-daten/datenqualitaet/');
  });

  test('a tab switch (replaceState, no hashchange) updates the link; switching back to Statistics keeps its id', () => {
    setup('');
    document.getElementById('dashboard-tab-freshness').click();
    expect(switchLink().getAttribute('href')).toBe('/en/offene-daten/datenqualitaet/#gewaesseraktualitaet');
    document.getElementById('dashboard-tab-statistics').click();
    expect(switchLink().getAttribute('href')).toBe('/en/offene-daten/datenqualitaet/#statistiken');
  });

  test('hashchange: a valid id is carried, an empty or unknown hash removes it', () => {
    setup('#gewaesserabdeckung');
    hashTo('#einstiegsort-aktualitaet');
    expect(switchLink().getAttribute('href')).toBe('/en/offene-daten/datenqualitaet/#einstiegsort-aktualitaet');
    hashTo('#somewhere');
    expect(switchLink().getAttribute('href')).toBe('/en/offene-daten/datenqualitaet/');
    hashTo('');
    expect(switchLink().getAttribute('href')).toBe('/en/offene-daten/datenqualitaet/');
  });

  test('the analytics attributes and the current-language link stay as they are', () => {
    setup('#gewaesserabdeckung');
    document.getElementById('dashboard-tab-freshness').click();
    expect(switchLink().getAttribute('data-tinylytics-event')).toBe('language.switch');
    expect(switchLink().getAttribute('data-tinylytics-event-value')).toBe('en');
    expect(activeLink().getAttribute('href')).toBe('#');
  });
});

describe('only the data quality page carries the hash', () => {
  test('dashboard-switcher.js is loaded by datenqualitaet.html only', () => {
    const pages = [];
    const visit = (dir) => {
      fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).forEach((d) => {
        const rel = dir ? dir + '/' + d.name : d.name;
        if (d.isDirectory()) {
          if (!/^(_site|_site_de|_site_en|node_modules|\.git|_tests|spec|assets|vendor|docs|test-results|coverage|_data|api)/.test(d.name) && !d.name.startsWith('.')) visit(rel);
          return;
        }
        if (/\.(html|md)$/.test(d.name) && /dashboard-switcher\.js/.test(fs.readFileSync(path.join(ROOT, rel), 'utf-8'))) pages.push(rel);
      });
    };
    visit('');
    expect(pages).toEqual(['offene-daten/datenqualitaet.html']);
  });

  test('the header template builds the language links without a hash', () => {
    const header = fs.readFileSync(path.join(ROOT, '_includes/header.html'), 'utf-8');
    expect(header).toMatch(/href="\{% if lang == 'de' %\}\{\{ page\.url \}\}\{% else %\}\/\{\{ lang \}\}\{\{ page\.url \}\}\{% endif %\}"/);
    expect(header).not.toMatch(/location\.hash|#\{\{/);
  });
});
