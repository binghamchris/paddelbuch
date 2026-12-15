/**
 * @jest-environment jsdom
 */

/**
 * The items-in-view list follows what is on the map (UX finding C01), with
 * the real modules that decide that, not a model of them: layer-control.js,
 * marker-registry.js, filter-engine.js (spot type filter and the semantic
 * search dimension), zoom-layer-manager.js (obstacles from zoom 12) and
 * date-utils.js (expired notices are never added).
 *
 * - a spot type filter and a search result set narrow the spots listed;
 *   clearing them brings the spots back;
 * - obstacles are listed from zoom 12 and leave below it;
 * - an expired notice is not listed, a current one is;
 * - rejected spots ("Ort ohne Zutritt") are listed only while their layer is on;
 * - the cap is 50 entries, with a note giving the count.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const js = (name) => path.join(ROOT, 'assets', 'js', name);

function setupPage({ zoom = 12 } = {}) {
  jest.resetModules();
  document.documentElement.lang = 'de';
  document.body.innerHTML = '<div id="map"></div>' +
    '<script type="application/json" id="layer-control-config">' +
    JSON.stringify({ currentLocale: 'de', localePrefix: '', protectedAreaTypeNames: {}, spotTipTypeNames: {} }) +
    '</script>';
  window.L = require('leaflet');
  require(js('html-utils.js'));
  require(js('date-utils.js'));
  require(js('spot-popup.js'));
  require(js('obstacle-popup.js'));
  require(js('event-notice-popup.js'));
  require(js('marker-styles.js'));
  const a11y = require(js('map-a11y.js'));
  a11y._resetStrings();
  require(js('marker-registry.js'));
  require(js('filter-engine.js'));
  require(js('zoom-layer-manager.js'));
  const miv = require(js('markers-in-view.js'));

  const map = window.L.map('map');
  map.getSize = function() { return window.L.point(800, 600); };
  map.setView([46.8, 8.2], zoom);
  window.paddelbuchMap = map;
  a11y.moveControlsFirst(map);
  a11y.attachKeyboard(map);

  window.PaddelbuchFilterEngine.init([
    { key: 'spotType', options: [{ slug: 'nur-einstieg' }, { slug: 'einstieg-ausstieg' }],
      matchFn: (m, selected) => selected.has(m.spotType_slug) },
    { key: 'search', options: [], matchFn: (m, selected) => selected.has(m.slug) }
  ], map);

  jest.useFakeTimers();
  new Function(fs.readFileSync(js('layer-control.js'), 'utf-8'))();
  jest.advanceTimersByTime(100);
  return { L: window.L, map, miv, engine: window.PaddelbuchFilterEngine };
}

function spot(i, overrides) {
  return Object.assign({
    name: 'Spot ' + i, slug: 'spot-' + i, spotType_slug: i % 2 ? 'einstieg-ausstieg' : 'nur-einstieg',
    location: { lat: 46.8 + (i % 7) * 0.002, lon: 8.2 + (i % 5) * 0.002 }
  }, overrides || {});
}

function obstacle(name, slug, lat, lon) {
  const d = 0.0005;
  return { name, slug, geometry: { type: 'Polygon', coordinates: [[[lon - d, lat - d], [lon + d, lat - d], [lon + d, lat + d], [lon - d, lat + d], [lon - d, lat - d]]] } };
}

function labels(ctl) {
  ctl.refresh();
  const toggle = ctl.element.querySelector('.markers-in-view-toggle');
  if (toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
  return Array.prototype.map.call(ctl.element.querySelectorAll('.markers-in-view-item'), (b) => b.textContent).sort();
}

const isoDay = (offsetDays) => new Date(Date.now() + offsetDays * 86400000).toISOString().slice(0, 10);

afterEach(() => {
  jest.useRealTimers();
  delete window.paddelbuchMap;
  delete window.PaddelbuchMarkerRegistry;
  delete window.PaddelbuchFilterEngine;
  delete window.PaddelbuchZoomLayerManager;
  delete window.PaddelbuchDateUtils;
});

describe('items in view: filters and search', () => {
  test('a spot type filter removes those spots from the list; selecting it again brings them back', () => {
    const { map, miv, engine } = setupPage();
    [0, 1, 2, 3].forEach((i) => window.paddelbuchAddSpotMarker(spot(i)));
    const ctl = miv.attach(map);
    expect(labels(ctl).length).toBe(4);
    engine.setOption('spotType', 'einstieg-ausstieg', false);
    engine.applyFilters();
    expect(labels(ctl)).toEqual(['Einstiegsort: Spot 0, Nur Einstieg', 'Einstiegsort: Spot 2, Nur Einstieg']);
    engine.setOption('spotType', 'einstieg-ausstieg', true);
    engine.applyFilters();
    expect(labels(ctl).length).toBe(4);
  });

  test('a search lists only its matches; obstacles stay; clearing the search restores the spots', () => {
    const { map, miv, engine } = setupPage();
    [0, 1, 2].forEach((i) => window.paddelbuchAddSpotMarker(spot(i)));
    window.paddelbuchAddObstacleLayer(obstacle('Wehr', 'wehr', 46.801, 8.201));
    const ctl = miv.attach(map);
    engine.setDimensionSelection('search', ['spot-1']);
    engine.applyFilters();
    expect(labels(ctl)).toEqual(['Einstiegsort: Spot 1, Ein- und Ausstieg', 'Hindernis: Wehr']);
    expect(ctl.element.querySelector('.markers-in-view-toggle').textContent).toBe('Eintr\u00e4ge im Kartenausschnitt (2)');
    engine.setDimensionSelection('search', null);
    engine.applyFilters();
    expect(labels(ctl).length).toBe(4);
  });
});

describe('items in view: the zoom-12 rule for obstacles', () => {
  test('below zoom 12 obstacles are not listed; from zoom 12 they are', () => {
    const { map, miv } = setupPage({ zoom: 11 });
    window.paddelbuchAddSpotMarker(spot(0));
    window.paddelbuchAddObstacleLayer(obstacle('Wehr', 'wehr', 46.8, 8.2));
    window.PaddelbuchZoomLayerManager.initZoomLayerManager(map, window.paddelbuchLayerGroups);
    const ctl = miv.attach(map);
    expect(labels(ctl)).toEqual(['Einstiegsort: Spot 0, Nur Einstieg']);
    map.setZoom(12, { animate: false });
    expect(labels(ctl)).toEqual(['Einstiegsort: Spot 0, Nur Einstieg', 'Hindernis: Wehr']);
    map.setZoom(11, { animate: false });
    expect(labels(ctl)).toEqual(['Einstiegsort: Spot 0, Nur Einstieg']);
  });
});

describe('items in view: notice dates and rejected spots', () => {
  test('an expired notice is not listed; a current one is', () => {
    const { map, miv } = setupPage();
    window.paddelbuchAddEventNoticeMarker({ name: 'Vorbei', slug: 'vorbei', location: { lat: 46.8, lon: 8.2 },
      startDate: isoDay(-30), endDate: isoDay(-2) });
    window.paddelbuchAddEventNoticeMarker({ name: 'Bauarbeiten', slug: 'bau', location: { lat: 46.801, lon: 8.201 },
      startDate: isoDay(-1), endDate: isoDay(30) });
    expect(labels(miv.attach(map))).toEqual(['Gew\u00e4sserereignis: Bauarbeiten']);
  });

  test('rejected spots are listed as "Ort ohne Zutritt" only while their layer is on the map', () => {
    const { map, miv } = setupPage();
    window.paddelbuchAddSpotMarker(spot(0));
    window.paddelbuchAddSpotMarker(spot(1, { name: 'Privat', slug: 'privat', rejected: true }));
    const ctl = miv.attach(map);
    expect(labels(ctl)).toEqual(['Einstiegsort: Spot 0, Nur Einstieg']);
    window.paddelbuchLayerGroups.noEntry.addTo(map);
    expect(labels(ctl)).toEqual(['Einstiegsort: Spot 0, Nur Einstieg', 'Ort ohne Zutritt: Privat']);
    map.removeLayer(window.paddelbuchLayerGroups.noEntry);
    expect(labels(ctl)).toEqual(['Einstiegsort: Spot 0, Nur Einstieg']);
  });
});

describe('keyboard open of the real popups: initial focus', () => {
  function openEntry(ctl, label) {
    labels(ctl);
    const item = Array.prototype.find.call(ctl.element.querySelectorAll('.markers-in-view-item'), (b) => b.textContent === label);
    item.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    item.click();
    return document.querySelector('.leaflet-popup');
  }

  test('notice popup: Weitere Details, never the heading', () => {
    const { map, miv } = setupPage();
    window.paddelbuchAddEventNoticeMarker({ name: 'Bauarbeiten', slug: 'bau', location: { lat: 46.8, lon: 8.2 },
      startDate: isoDay(-1), endDate: isoDay(30) });
    const popup = openEntry(miv.attach(map), 'Gew\u00e4sserereignis: Bauarbeiten');
    expect(popup.querySelector('h1')).toBeNull();
    expect(document.activeElement).toBe(popup.querySelector('a.popup-btn.popup-btn-right'));
    expect(document.activeElement.getAttribute('href')).toBe('/gewaesserereignisse/bau/');
  });

  test('rejected spot popup: Weitere Details', () => {
    const { map, miv } = setupPage();
    window.paddelbuchAddSpotMarker(spot(1, { name: 'Privat', slug: 'privat', rejected: true }));
    window.paddelbuchLayerGroups.noEntry.addTo(map);
    const popup = openEntry(miv.attach(map), 'Ort ohne Zutritt: Privat');
    expect(document.activeElement).toBe(popup.querySelector('a.popup-btn.popup-btn-right'));
    expect(document.activeElement.getAttribute('href')).toBe('/einstiegsorte/privat/');
  });

  test('protected area popup (no action link): the close button', () => {
    const { map } = setupPage();
    window.paddelbuchAddProtectedAreaLayer({ name: 'Reservat', slug: 'reservat',
      geometry: { type: 'Polygon', coordinates: [[[8.19, 46.79], [8.21, 46.79], [8.21, 46.81], [8.19, 46.79]]] } });
    let layer = null;
    window.paddelbuchLayerGroups.protectedAreas.eachLayer((l) => { layer = l; });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    layer.openPopup([46.8, 8.2]);
    const popup = document.querySelector('.leaflet-popup');
    expect(popup.querySelector('a.popup-btn')).toBeNull();
    expect(document.activeElement).toBe(popup.querySelector('.leaflet-popup-close-button'));
  });
});

describe('items in view: the 50-entry cap', () => {
  test('the cap is 50; with 60 in view it shows 50 and says so', () => {
    const { map, miv } = setupPage();
    expect(miv.CAP).toBe(50);
    for (let i = 0; i < 60; i++) {
      window.paddelbuchAddSpotMarker(spot(i, { location: { lat: 46.8 + (i % 10) * 0.001, lon: 8.2 + Math.floor(i / 10) * 0.001 } }));
    }
    const ctl = miv.attach(map);
    expect(labels(ctl).length).toBe(50);
    expect(ctl.element.querySelector('.markers-in-view-toggle').textContent).toBe('Eintr\u00e4ge im Kartenausschnitt (60)');
    expect(ctl.element.querySelector('.markers-in-view-note').textContent)
      .toBe('50 von 60 angezeigt, die der Kartenmitte n\u00e4chstgelegenen zuerst. Zoomen Sie hinein, um weitere zu sehen.');
  });
});
