/**
 * @jest-environment jsdom
 */

/**
 * The map scripts wire keyboard access onto every real map (UX findings
 * C01-C03). Runs the real Leaflet build, the locate control and the real
 * paddelbuch-map.js (home and details pages) and dashboard-map.js
 * (data-quality dashboards), the way the pages load them:
 *
 * - the control container comes before the map panes in the DOM;
 * - popup focus, Escape and keyboard zoom are attached; Leaflet's own
 *   keyCode zoom keys are off while its arrow-key panning still works;
 * - one items-in-view list, visually hidden until focused, sits straight
 *   after the top-left corner (before zoom, locate and attribution) and, on
 *   the dashboard map, is the first tab stop inside the map;
 * - one keyboard hint, referenced by aria-describedby;
 * - without map-a11y.js and markers-in-view.js the map is still created.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const run = (rel) => new Function(fs.readFileSync(path.join(ROOT, rel), 'utf-8'))();

const HOME_CONFIG = {
  center: { lat: 46.801111, lon: 8.226667 }, zoom: 10, maxZoom: 20,
  mapboxUrl: 'https://tiles.invalid/{z}/{x}/{y}.png', locale: 'de',
  maxBounds: [[45.0, 4.5], [49.4, 11.8]], minZoom: 7, zoomControl: false
};

function loadLeaflet() {
  jest.resetModules();
  window.L = require('leaflet');
  run('assets/js/vendor/L.Control.Locate.min.js');
}

function loadA11y() {
  const a11y = require(path.join(ROOT, 'assets/js/map-a11y.js'));
  a11y._resetStrings();
  require(path.join(ROOT, 'assets/js/markers-in-view.js'));
  return a11y;
}

function homeMap({ withA11y = true } = {}) {
  document.documentElement.lang = 'de';
  document.body.innerHTML = '<div id="map" class="map" role="region" aria-label="Karte der Einstiegsorte"></div>' +
    '<script type="application/json" id="map-config">' + JSON.stringify(HOME_CONFIG) + '</script>';
  loadLeaflet();
  delete window.PaddelbuchMapA11y;
  delete window.PaddelbuchMarkersInView;
  if (withA11y) loadA11y();
  run('assets/js/paddelbuch-map.js');
  const map = window.PaddelbuchMap.init('map');
  map.getSize = () => window.L.point(800, 600);
  return map;
}

function focusables(root) {
  return Array.from(root.querySelectorAll('a[href], button, input, select, textarea, [tabindex]'))
    .filter((el) => el.getAttribute('tabindex') !== '-1');
}

// A focused map of an earlier test keeps Leaflet's document-level key
// listener until its container blurs. (map.remove() is not used: the list's
// debounced refresh would then run on a removed map.)
afterEach(() => {
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  delete window.PaddelbuchMap;
  delete window.PaddelbuchDashboardMap;
  delete window.PaddelbuchMapA11y;
  delete window.PaddelbuchMarkersInView;
});

describe('paddelbuch-map.js (home and details pages)', () => {
  test('the control container is the first child of the map container', () => {
    const map = homeMap();
    const c = map.getContainer();
    expect(c.firstElementChild).toBe(map._controlContainer);
    expect(c.querySelector('.leaflet-map-pane').compareDocumentPosition(map._controlContainer) &
      Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  test('keyboard access is attached and Leaflet keyCode zoom keys are off', () => {
    const map = homeMap();
    expect(map._pbA11yKeyboard).toBe(true);
    expect(map.keyboard._zoomKeys).toEqual({});
    expect(Object.keys(map.keyboard._panKeys).sort()).toEqual(['37', '38', '39', '40']);
    const c = map.getContainer();
    c.focus();
    const z = map.getZoom();
    const ev = new KeyboardEvent('keydown', { key: '+', code: 'Digit1', shiftKey: true, bubbles: true, cancelable: true });
    c.dispatchEvent(ev);
    expect(map.getZoom()).toBe(z + 1);
  });

  test('one items-in-view list, hidden until focused, right after the top-left corner', () => {
    const map = homeMap();
    const lists = map.getContainer().querySelectorAll('.markers-in-view');
    expect(lists.length).toBe(1);
    const list = lists[0];
    expect(list.classList.contains('visually-hidden-focusable')).toBe(true);
    expect(list.previousElementSibling).toBe(map._controlCorners.topleft);
    // Before the corners holding zoom, locate and attribution.
    const br = map._controlCorners.bottomright;
    expect(br.querySelector('.leaflet-control-zoom')).not.toBeNull();
    expect(br.querySelector('.leaflet-control-locate')).not.toBeNull();
    expect(list.compareDocumentPosition(br) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(list.querySelector('.markers-in-view-toggle').textContent).toBe('Eintr\u00e4ge im Kartenausschnitt (0)');
  });

  test('one keyboard hint, named by aria-describedby, not focusable', () => {
    const map = homeMap();
    const c = map.getContainer();
    const hints = c.querySelectorAll('.map-keyboard-hint');
    expect(hints.length).toBe(1);
    expect(c.getAttribute('aria-describedby')).toBe(hints[0].id);
    expect(hints[0].hasAttribute('tabindex')).toBe(false);
    expect(hints[0].hasAttribute('aria-live')).toBe(false);
  });

  test('arrow keys still pan the focused map (Leaflet keyboard handler), zoom unchanged', async () => {
    const map = homeMap();
    const c = map.getContainer();
    c.focus();
    const before = map.containerPointToLatLng([400, 300]);
    const z = map.getZoom();
    const moved = new Promise((resolve) => map.once('moveend', resolve));
    const ev = new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true });
    // Leaflet 1.9 reads keyCode, which jsdom does not take from the init dict.
    Object.defineProperty(ev, 'keyCode', { value: 39 });
    c.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    await moved;
    expect(map.containerPointToLatLng([400, 300]).lng).toBeGreaterThan(before.lng);
    expect(map.getZoom()).toBe(z);
  });

  test('without map-a11y.js and markers-in-view.js the map is still created', () => {
    const map = homeMap({ withA11y: false });
    expect(map.getContainer().querySelector('.leaflet-map-pane')).not.toBeNull();
    expect(map._pbA11yKeyboard).toBeUndefined();
    expect(map.getContainer().querySelector('.markers-in-view')).toBeNull();
  });
});

describe('dashboard-map.js (data-quality dashboards)', () => {
  function dashboardMap() {
    document.documentElement.lang = 'de';
    document.body.innerHTML = '<div id="dashboard-map" class="map" role="region" aria-label="Karte zum gew\u00e4hlten Dashboard"></div>';
    loadLeaflet();
    loadA11y();
    run('assets/js/dashboard-map.js');
    return window.PaddelbuchDashboardMap.getMap();
  }

  test('controls first, keyboard attached, zoom keys off', () => {
    const map = dashboardMap();
    expect(map.getContainer().firstElementChild).toBe(map._controlContainer);
    expect(map._pbA11yKeyboard).toBe(true);
    expect(map.keyboard._zoomKeys).toEqual({});
  });

  test('the items-in-view toggle is the first tab stop inside the map', () => {
    const map = dashboardMap();
    const c = map.getContainer();
    const first = focusables(c)[0];
    expect(first).toBe(c.querySelector('.markers-in-view-toggle'));
    expect(c.querySelector('.markers-in-view').classList.contains('visually-hidden-focusable')).toBe(true);
    // The zoom control is still there, after the list.
    expect(focusables(c).some((el) => el.classList.contains('leaflet-control-zoom-in'))).toBe(true);
  });

  test('one keyboard hint in the empty top-left corner', () => {
    const map = dashboardMap();
    const hint = map._controlCorners.topleft.querySelector('.map-keyboard-hint');
    expect(hint).not.toBeNull();
    expect(map.getContainer().getAttribute('aria-describedby')).toBe(hint.id);
  });
});
