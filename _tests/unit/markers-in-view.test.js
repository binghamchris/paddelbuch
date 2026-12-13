/**
 * @jest-environment jsdom
 */

/**
 * Unit tests for the keyboard path to map markers (UX finding C01), run
 * against the real Leaflet build and the real layer-control, marker-registry,
 * filter-engine, marker-styles and popup modules:
 *
 * - every spot renders as its own marker (no clustering or grouping), even
 *   when several share one location;
 * - markers are not tab stops and carry a localised accessible name;
 * - the markers-in-view list names the markers in view, caps the list with a
 *   count, opens a marker's popup and moves focus into it, and Escape in the
 *   popup brings focus back to the entry.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const js = (name) => path.join(ROOT, 'assets', 'js', name);

function runScript(file) {
  // Non-exporting IIFEs (layer-control.js) are run the way the browser does.
  new Function(fs.readFileSync(file, 'utf-8'))();
}

function setupPage(locale) {
  jest.resetModules();
  document.documentElement.lang = locale || 'de';
  document.body.innerHTML =
    '<div id="map"></div>' +
    '<script type="application/json" id="layer-control-config">' +
    JSON.stringify({ currentLocale: locale || 'de', localePrefix: '', protectedAreaTypeNames: {},
      spotTipTypeNames: { 'swiss-canoe-tip': 'Swiss Canoe Tipp' },
      spotWithTipsLabel: '%{spot}, Tipps: %{tips}', spotWithTipsGeneric: 'Einstiegsort mit Tipps' }) +
    '</script>';
  window.L = require('leaflet');
  require(js('html-utils.js'));
  require(js('spot-popup.js'));
  require(js('marker-styles.js'));
  const a11y = require(js('map-a11y.js'));
  a11y._resetStrings();
  require(js('marker-registry.js'));
  require(js('filter-engine.js'));
  const miv = require(js('markers-in-view.js'));

  const map = window.L.map('map');
  // jsdom has no layout; give the map a size so getBounds() is a real area.
  map.getSize = function() { return window.L.point(800, 600); };
  map.setView([46.8, 8.2], 9);
  window.paddelbuchMap = map;
  a11y.moveControlsFirst(map);
  a11y.attachKeyboard(map);

  jest.useFakeTimers();
  runScript(js('layer-control.js'));
  jest.advanceTimersByTime(100);
  return { L: window.L, map, a11y, miv };
}

function spot(i, overrides) {
  return Object.assign({
    name: 'Spot ' + i,
    slug: 'spot-' + i,
    spotType_slug: 'nur-einstieg',
    location: { lat: 46.8 + (i % 7) * 0.01, lon: 8.2 + (i % 5) * 0.01 }
  }, overrides || {});
}

function markersOnMap(map, L) {
  const out = [];
  map.eachLayer((l) => { if (l instanceof L.Marker) out.push(l); });
  return out;
}

afterEach(() => {
  jest.useRealTimers();
  delete window.paddelbuchMap;
  delete window.PaddelbuchMarkerRegistry;
  delete window.PaddelbuchFilterEngine;
});

describe('markers: one per spot, named, not tab stops', () => {
  test('every spot renders as its own marker, including spots sharing a location', () => {
    const { L, map } = setupPage('de');
    const spots = [];
    for (let i = 0; i < 30; i++) spots.push(spot(i));
    // Five spots on exactly the same point: still five markers.
    for (let i = 30; i < 35; i++) spots.push(spot(i, { location: { lat: 46.8, lon: 8.2 } }));
    spots.forEach((s) => window.paddelbuchAddSpotMarker(s));

    const markers = markersOnMap(map, L);
    expect(markers.length).toBe(spots.length);
    expect(document.querySelectorAll('.leaflet-marker-pane > *').length).toBe(spots.length);
  });

  test('markers are not focusable and have a name from their data (de)', () => {
    const { L, map } = setupPage('de');
    window.paddelbuchAddSpotMarker(spot(1, { name: 'Bootsrampe Speck' }));
    const el = markersOnMap(map, L)[0].getElement();
    expect(el.hasAttribute('tabindex')).toBe(false);
    expect(el.getAttribute('role')).toBeNull();
    expect(el.alt).toBe('Einstiegsort: Bootsrampe Speck, Nur Einstieg');
  });

  test('English names use the English type', () => {
    const { L, map } = setupPage('en');
    window.paddelbuchAddSpotMarker(spot(1, { name: 'Speck' }));
    expect(markersOnMap(map, L)[0].getElement().alt).toBe('Spot: Speck, Entry Only');
  });

  test('a composite (tipped) marker is named by its SVG, with the type and tips', () => {
    const { L, map } = setupPage('de');
    window.paddelbuchAddSpotMarker(spot(1, { name: 'Gottlieben', spotTipType_slugs: ['swiss-canoe-tip'] }));
    const marker = markersOnMap(map, L)[0];
    const el = marker.getElement();
    expect(el.hasAttribute('tabindex')).toBe(false);
    expect(el.querySelector('svg').getAttribute('aria-label'))
      .toBe('Einstiegsort: Gottlieben, Nur Einstieg, Tipps: Swiss Canoe Tipp');
    expect(marker.options.alt).toBe('Einstiegsort: Gottlieben, Nur Einstieg, Tipps: Swiss Canoe Tipp');
  });

  test('an event notice marker is named and not focusable', () => {
    const { L, map } = setupPage('de');
    window.PaddelbuchDateUtils = { isDateInFuture: () => true, formatDate: (d) => d };
    window.paddelbuchAddEventNoticeMarker({ name: 'Bauarbeiten', slug: 'b', location: { lat: 46.8, lon: 8.2 } });
    const el = markersOnMap(map, L)[0].getElement();
    expect(el.hasAttribute('tabindex')).toBe(false);
    expect(el.alt).toBe('Gew\u00e4sserereignis: Bauarbeiten');
    delete window.PaddelbuchDateUtils;
  });
});

describe('markers-in-view list', () => {
  function setupWithSpots(n) {
    const env = setupPage('de');
    for (let i = 0; i < n; i++) window.paddelbuchAddSpotMarker(spot(i));
    const ctl = env.miv.attach(env.map);
    ctl.refresh();
    return Object.assign(env, { ctl });
  }

  test('sits right after the top-left corner, before the other corners and the map pane', () => {
    const { map, ctl } = setupWithSpots(3);
    const kids = Array.prototype.slice.call(map.getContainer().children);
    expect(kids.indexOf(map._controlContainer)).toBe(0);
    expect(kids.indexOf(map.getPane('mapPane'))).toBeGreaterThan(0);
    expect(ctl.element.parentNode).toBe(map._controlContainer);
    expect(ctl.element.previousSibling).toBe(map._controlCorners.topleft);
    expect(map._controlContainer.lastChild).toBe(map._controlCorners.bottomright);
  });

  test('is visually hidden until focused and has a single tab stop while collapsed', () => {
    const { ctl } = setupWithSpots(3);
    expect(ctl.element.classList.contains('visually-hidden-focusable')).toBe(true);
    const toggle = ctl.element.querySelector('.markers-in-view-toggle');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(ctl.element.querySelector('.markers-in-view-panel').hidden).toBe(true);
    expect(toggle.textContent).toBe('Orte im Kartenausschnitt (3)');
  });

  test('lists every marker in view when under the cap', () => {
    const { ctl } = setupWithSpots(12);
    ctl.element.querySelector('.markers-in-view-toggle').click();
    expect(ctl.element.querySelectorAll('.markers-in-view-item').length).toBe(12);
    expect(ctl.element.querySelector('.markers-in-view-note').hidden).toBe(true);
  });

  test('caps the list and says how many are in view', () => {
    const { ctl, miv } = setupWithSpots(miv_cap() + 7);
    ctl.element.querySelector('.markers-in-view-toggle').click();
    expect(ctl.element.querySelectorAll('.markers-in-view-item').length).toBe(miv.CAP);
    const note = ctl.element.querySelector('.markers-in-view-note');
    expect(note.hidden).toBe(false);
    expect(note.textContent).toContain(miv.CAP + ' von ' + (miv.CAP + 7));
  });

  test('activating an entry opens that popup and focuses Weitere Details; Escape returns', () => {
    const { ctl, map } = setupWithSpots(4);
    ctl.element.querySelector('.markers-in-view-toggle').click();
    const item = ctl.element.querySelector('.markers-in-view-item');
    const label = item.textContent;
    item.focus();
    item.click();
    const title = document.querySelector('.leaflet-popup .popup-title .h1');
    expect(title).not.toBeNull();
    expect(document.activeElement).toBe(document.querySelector('.leaflet-popup a.popup-btn-right'));
    expect(label).toContain(title.textContent);

    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(map._popup && map.hasLayer(map._popup)).toBeFalsy();
    expect(document.activeElement.getAttribute('data-pb-focus-key'))
      .toBe(item.getAttribute('data-pb-focus-key'));
  });

  test('Escape in the expanded list collapses it onto the toggle', () => {
    const { ctl } = setupWithSpots(2);
    const toggle = ctl.element.querySelector('.markers-in-view-toggle');
    toggle.click();
    const item = ctl.element.querySelector('.markers-in-view-item');
    item.focus();
    item.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle);
  });

  test('refreshes after the map moves, keeping focus on the same entry', () => {
    const { ctl, map } = setupWithSpots(5);
    ctl.element.querySelector('.markers-in-view-toggle').click();
    const first = ctl.element.querySelector('.markers-in-view-item');
    const key = first.getAttribute('data-pb-focus-key');
    first.focus();
    map.fire('moveend');
    jest.advanceTimersByTime(300);
    expect(document.activeElement.getAttribute('data-pb-focus-key')).toBe(key);
    expect(document.activeElement).not.toBe(first); // re-rendered element
  });

  test('markers outside the view are not listed', () => {
    const env = setupPage('de');
    window.paddelbuchAddSpotMarker(spot(1));
    window.paddelbuchAddSpotMarker(spot(2, { location: { lat: 47.6, lon: 9.9 } }));
    const ctl = env.miv.attach(env.map);
    env.map.setView([46.8, 8.2], 13);
    ctl.refresh();
    expect(ctl.element.querySelector('.markers-in-view-toggle').textContent).toBe('Orte im Kartenausschnitt (1)');
  });
});

function miv_cap() {
  return require(js('markers-in-view.js')).CAP;
}

// Tab order of the map's focusable elements, in document order (jsdom has no
// layout, so this is the order a browser tabs through them).
function tabOrder(map) {
  const sel = 'a[href], button, input, select, textarea, [tabindex]';
  return Array.prototype.filter.call(map.getContainer().querySelectorAll(sel), (el) =>
    el.getAttribute('tabindex') !== '-1' && !el.closest('[hidden]') && !el.disabled);
}

// Stand-ins for the real controls: same positions and the same focusable
// element as the filter panel (filter-panel.js) and search box
// (semantic-search.js).
function addControl(L, map, position, html) {
  const Ctl = L.Control.extend({
    options: { position: position },
    onAdd: function() {
      const div = L.DomUtil.create('div', 'leaflet-control');
      div.innerHTML = html;
      return div;
    }
  });
  new Ctl().addTo(map);
}
const FILTER = '<button type="button" class="filter-panel-toggle">Filter</button>';
const SEARCH = '<input type="search" id="spot-search-input">';

describe('markers-in-view tab order', () => {
  // Mirrors paddelbuch-map.js + map-data-init.js: zoom, locate and attribution
  // bottom-right, then the list is attached, then filter and search are added.
  function homeLike(withFilter, withSearch) {
    const env = setupPage('de');
    const { L, map } = env;
    map.attributionControl.addAttribution('<a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>');
    map.zoomControl.setPosition('bottomright');
    addControl(L, map, 'bottomright', '<a href="#" class="leaflet-bar-part">Locate</a>');
    const ctl = env.miv.attach(map);
    if (withFilter) addControl(L, map, 'topleft', FILTER);
    if (withSearch) addControl(L, map, 'topleft', SEARCH);
    const order = tabOrder(map);
    const toggle = ctl.element.querySelector('.markers-in-view-toggle');
    return { order, at: order.indexOf(toggle), map };
  }

  test('case 1, search box: filter button, search box, then the list', () => {
    const { order, at } = homeLike(true, true);
    expect(order[0].className).toBe('filter-panel-toggle');
    expect(order[1].id).toBe('spot-search-input');
    expect(at).toBe(2);
    // zoom, locate and attribution all come after the list
    expect(order.length).toBeGreaterThan(at + 3);
    expect(order.slice(at + 1).some(el => /openstreetmap/.test(el.getAttribute('href') || ''))).toBe(true);
  });

  test('case 2, no search box: the list straight after the filter button', () => {
    const { order, at } = homeLike(true, false);
    expect(order[0].className).toBe('filter-panel-toggle');
    expect(at).toBe(1);
  });

  test('case 3, no filter or search: the list is the first stop in the map', () => {
    const { order, at } = homeLike(false, false);
    expect(at).toBe(0);
    expect(order.length).toBeGreaterThan(1);
  });

  test('attaching twice does not move or duplicate the list', () => {
    const env = setupPage('de');
    const first = env.miv.attach(env.map);
    const again = env.miv.attach(env.map);
    expect(again).toBe(first);
    expect(env.map.getContainer().querySelectorAll('.markers-in-view').length).toBe(1);
  });
});

