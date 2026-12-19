/**
 * @jest-environment jsdom
 */

/**
 * Data-quality dashboard markers and popups (UX findings C01, C03), run
 * against the real Leaflet build with the real map-a11y.js, markers-in-view.js
 * and the two marker dashboards (spot freshness, obstacle portage):
 *
 * - every marker is created with keyboard:false (no tab stop) and gets a
 *   localised accessible name from its data;
 * - the items-in-view list on the dashboard map lists them;
 * - the popup has one action, a single a.popup-btn link to the details
 *   page (no <button><a> nesting), and an h2 styled as h1;
 * - opening a marker from the list focuses that link, never the heading.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const run = (rel) => new Function(fs.readFileSync(path.join(ROOT, rel), 'utf-8'))();

function setup() {
  jest.resetModules();
  document.documentElement.lang = 'de';
  document.body.innerHTML = '<div id="dashboard-map"></div><div id="dashboard-content"></div>' +
    '<h2 id="dashboard-title"></h2><p id="dashboard-description"></p><div id="dashboard-legend"></div>';
  window.L = require('leaflet');
  window.Chart = undefined;
  // The page loads the chart text helper before the dashboards.
  run('assets/js/dashboard-chart-text.js');
  const a11y = require(path.join(ROOT, 'assets/js/map-a11y.js'));
  a11y._resetStrings();
  const miv = require(path.join(ROOT, 'assets/js/markers-in-view.js'));
  const map = window.L.map('dashboard-map');
  // jsdom has no layout; give the map a size so getBounds() is a real area.
  map.getSize = () => window.L.point(800, 600);
  map.setView([46.8, 8.2], 12);
  a11y.moveControlsFirst(map);
  a11y.attachKeyboard(map);
  return { L: window.L, map, miv };
}

function markers(map, L) {
  const out = [];
  map.eachLayer((l) => { if (l instanceof L.Marker) out.push(l); });
  return out;
}

function openFromList(ctl) {
  ctl.refresh();
  ctl.element.querySelector('.markers-in-view-toggle').click();
  const item = ctl.element.querySelector('.markers-in-view-item');
  item.focus();
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  item.click();
  return document.querySelector('.leaflet-popup');
}

function checkPopup(popupEl, href) {
  const content = popupEl.querySelector('.leaflet-popup-content');
  expect(content.querySelector('button')).toBeNull();
  expect(content.querySelector('h1')).toBeNull();
  expect(content.querySelector('.popup-title > h2.h1')).not.toBeNull();
  const links = content.querySelectorAll('a.popup-btn');
  expect(links.length).toBe(1);
  expect(links[0].classList.contains('popup-btn-right')).toBe(true);
  expect(links[0].querySelector('a')).toBeNull();
  expect(links[0].getAttribute('href')).toBe(href);
  expect(links[0].textContent).toBe('Weitere Details');
  expect(document.activeElement).toBe(links[0]);
}

afterEach(() => {
  delete window.PaddelbuchDashboardData;
  delete window.PaddelbuchDashboardRegistry;
  delete window.PaddelbuchSpotFreshnessDashboard;
  delete window.PaddelbuchObstaclePortageDashboard;
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
});

describe('spot freshness dashboard', () => {
  function activate() {
    const env = setup();
    window.PaddelbuchDashboardData = {
      statisticsMetrics: { spots: { freshness: { fresh: 1, aging: 1, stale: 0 } } },
      spotFreshnessMapData: [
        { name: 'Bootsrampe Speck', slug: 'speck', lat: 46.8, lon: 8.2, category: 'fresh', ageDays: 365.25 },
        { name: 'Steg', slug: 'steg', lat: 46.81, lon: 8.21, category: 'aging', ageDays: 1461 }
      ]
    };
    run('assets/js/spot-freshness-dashboard.js');
    const mod = window.PaddelbuchDashboardRegistry.find((d) => d.id === 'spot-freshness');
    mod.activate({ map: env.map, contentEl: document.getElementById('dashboard-content') });
    return env;
  }

  test('markers are no tab stops and are named with name and age', () => {
    const { map, L } = activate();
    const ms = markers(map, L);
    expect(ms.length).toBe(2);
    ms.forEach((m) => {
      expect(m.options.keyboard).toBe(false);
      expect(m.getElement().hasAttribute('tabindex')).toBe(false);
    });
    const names = ms.map((m) => m.getElement().getAttribute('aria-label')).sort();
    expect(names).toEqual(['Einstiegsort: Bootsrampe Speck, Alter: 1.0 Jahre', 'Einstiegsort: Steg, Alter: 4.0 Jahre']);
    ms.forEach((m) => expect(m.getElement().getAttribute('role')).toBe('img'));
  });

  test('the items-in-view list names them; the popup has one details link, focused', () => {
    const { map, miv } = activate();
    const ctl = miv.attach(map);
    ctl.refresh();
    expect(ctl.element.querySelector('.markers-in-view-toggle').textContent).toBe('Eintr\u00e4ge im Kartenausschnitt (2)');
    const popup = openFromList(ctl);
    checkPopup(popup, '/einstiegsorte/speck/');
  });
});

describe('obstacle portage dashboard', () => {
  function activate() {
    const env = setup();
    window.PaddelbuchDashboardData = {
      obstaclePortageMapData: [
        { name: 'Wehr Aarberg', slug: 'aarberg-stauwehr', lat: 46.8, lon: 8.2, portageCategory: 'withPortage' },
        { name: 'Schwelle', slug: 'schwelle', lat: 46.805, lon: 8.205, portageCategory: 'withoutPortage' },
        { name: 'Damm', slug: 'damm', lat: 46.81, lon: 8.21 }
      ]
    };
    run('assets/js/obstacle-portage-dashboard.js');
    const mod = window.PaddelbuchDashboardRegistry.find((d) => d.id === 'obstacle-portage');
    mod.activate({ map: env.map, contentEl: document.getElementById('dashboard-content') });
    return env;
  }

  test('markers are no tab stops and are named type first, with their portage status (S-DQ-05)', () => {
    const { map, L } = activate();
    const ms = markers(map, L);
    expect(ms.length).toBe(3);
    ms.forEach((m) => {
      expect(m.options.keyboard).toBe(false);
      expect(m.getElement().hasAttribute('tabindex')).toBe(false);
    });
    expect(ms.map((m) => m.options.alt).sort()).toEqual([
      'Hindernis: Damm, Portage unbekannt',
      'Hindernis: Schwelle, Keine Portage-Route verfügbar',
      'Hindernis: Wehr Aarberg, Portage-Route verfügbar'
    ]);
  });

  test('the popup has one details link, focused on keyboard open', () => {
    const { map, miv } = activate();
    const popup = openFromList(miv.attach(map));
    checkPopup(popup, '/hindernisse/aarberg-stauwehr/');
    expect(popup.querySelector('a.popup-btn').classList.contains('obstacle-details-btn')).toBe(true);
  });
});
