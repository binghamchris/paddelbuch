/**
 * @jest-environment jsdom
 */

/**
 * Map controls in the page language (UX finding C37, PR #190), by behaviour.
 *
 * Leaflet and the locate plugin write English titles unless they are given
 * others. map-a11y.js turns the strings of #map-a11y-config into control
 * options (zoomControlOptions, localizeAttribution, localizePopupClose), and
 * paddelbuch-map.js and dashboard-map.js pass them on. language-consistency
 * .test.js checks that the scripts mention these helpers; this file runs
 * them: against the real Leaflet build for the helpers, against a recording
 * Leaflet stand-in for the two map modules.
 */

const fs = require('fs');
const path = require('path');
const R = require('../helpers/language-rules');

const ROOT = R.ROOT;
const MAP_KEYS = ['zoom_in', 'zoom_out', 'popup_close', 'locate_title', 'locate_outside', 'improve_map', 'leaflet_title', 'osm_contributors'];
const CAMEL = { zoom_in: 'zoomIn', zoom_out: 'zoomOut', popup_close: 'popupClose', locate_title: 'locateTitle', locate_outside: 'locateOutside', improve_map: 'improveMap', leaflet_title: 'leafletTitle', osm_contributors: 'osmContributors' };

// What #map-a11y-config holds on a page of this locale (_includes/map-a11y-config.html).
function configFor(locale) {
  const map = R.loadI18n(locale).map;
  const cfg = {};
  MAP_KEYS.forEach((k) => { cfg[CAMEL[k]] = map[k]; });
  return cfg;
}

function page(locale, overrides) {
  document.documentElement.lang = locale;
  const cfg = Object.assign(configFor(locale), overrides || {});
  document.body.innerHTML = '<div id="map"></div><script type="application/json" id="map-a11y-config">' + JSON.stringify(cfg) + '</script>';
  return cfg;
}

function freshA11y() {
  jest.resetModules();
  return require(path.join(ROOT, 'assets/js/map-a11y.js'));
}

afterEach(() => {
  document.documentElement.lang = '';
  document.body.innerHTML = '';
  delete window.L;
  delete window.PaddelbuchMapA11y;
  delete window.PaddelbuchMap;
  delete window.PaddelbuchDashboardMap;
});

describe.each(['de', 'en'])('helpers of map-a11y.js, %s page, real Leaflet', (locale) => {
  let L;
  let a11y;
  let cfg;
  let map;

  beforeEach(() => {
    cfg = page(locale);
    a11y = freshA11y();
    L = require('leaflet');
    window.L = L;
    map = L.map('map', { zoomControl: false, attributionControl: false }).setView([46.8, 8.2], 10);
  });

  test('zoomControlOptions carries the position and each button its own localised title', () => {
    const opts = a11y.zoomControlOptions('bottomright');
    expect(opts).toEqual({ position: 'bottomright', zoomInTitle: cfg.zoomIn, zoomOutTitle: cfg.zoomOut });
    expect(opts.zoomInTitle).not.toBe(opts.zoomOutTitle);
  });

  test('the zoom control built from them names + and - in the page language', () => {
    L.control.zoom(a11y.zoomControlOptions('bottomright')).addTo(map);
    const zin = map.getContainer().querySelector('.leaflet-control-zoom-in');
    const zout = map.getContainer().querySelector('.leaflet-control-zoom-out');
    expect(zin.getAttribute('title')).toBe(cfg.zoomIn);
    expect(zin.getAttribute('aria-label')).toBe(cfg.zoomIn);
    expect(zout.getAttribute('title')).toBe(cfg.zoomOut);
    expect(zout.getAttribute('aria-label')).toBe(cfg.zoomOut);
  });

  test('localizeAttribution replaces the title of the Leaflet link and keeps the link', () => {
    const control = L.control.attribution({ position: 'bottomright' }).addTo(map);
    expect(a11y.localizeAttribution(control)).toBe(control);
    const link = map.getContainer().querySelector('.leaflet-control-attribution a[href*="leafletjs.com"]');
    expect(link).not.toBeNull();
    expect(link.getAttribute('title')).toBe(cfg.leafletTitle);
  });

  test('localizeAttribution escapes quotes and angle brackets of the string', () => {
    page(locale, { leafletTitle: 'A "quoted" <b>title</b> & more' });
    a11y = freshA11y();
    const control = L.control.attribution({ position: 'bottomright' }).addTo(map);
    a11y.localizeAttribution(control);
    const link = map.getContainer().querySelector('.leaflet-control-attribution a[href*="leafletjs.com"]');
    expect(link.getAttribute('title')).toBe('A "quoted" <b>title</b> & more');
    expect(map.getContainer().querySelector('.leaflet-control-attribution b')).toBeNull();
  });

  test('localizeAttribution leaves a missing control or a control without setPrefix alone', () => {
    expect(a11y.localizeAttribution(null)).toBeNull();
    const plain = {};
    expect(a11y.localizeAttribution(plain)).toBe(plain);
  });

  test('localizePopupClose names the close button of a popup', () => {
    const popup = L.popup().setLatLng([46.8, 8.2]).setContent('<p>x</p>');
    map.openPopup(popup);
    const el = popup.getElement();
    el.querySelector('.leaflet-popup-close-button').setAttribute('aria-label', 'Close popup (English)');
    a11y.localizePopupClose(el);
    expect(el.querySelector('.leaflet-popup-close-button').getAttribute('aria-label')).toBe(cfg.popupClose);
    expect(() => a11y.localizePopupClose(null)).not.toThrow();
    expect(() => a11y.localizePopupClose({})).not.toThrow();
  });

  test('every popup the map opens gets the localised close button, with the mouse as well as the keyboard', () => {
    a11y.attachKeyboard(map);
    const popup = L.popup().setLatLng([46.8, 8.2]).setContent('<p>x</p>');
    map.openPopup(popup);
    expect(popup.getElement().querySelector('.leaflet-popup-close-button').getAttribute('aria-label')).toBe(cfg.popupClose);
  });
});

describe('map-a11y.js defaults (page without #map-a11y-config)', () => {
  test.each(['de', 'en'])('%s: the control strings equal _i18n map.*', (locale) => {
    document.documentElement.lang = locale;
    document.body.innerHTML = '';
    const strings = freshA11y().getStrings();
    expect({ ...configFor(locale) }).toEqual(Object.keys(configFor(locale)).reduce((o, k) => { o[k] = strings[k]; return o; }, {}));
  });
});

// A recording stand-in for Leaflet, enough for the two map modules.
function recordingLeaflet() {
  const calls = { zoom: [], locate: [], tile: [], attribution: [], prefix: [] };
  const control = (store, extra) => (opts) => {
    store.push(opts);
    const c = { addTo: jest.fn().mockReturnThis(), addAttribution: jest.fn(function(t) { calls.attribution.push(t); return c; }), setPrefix: jest.fn(function(p) { calls.prefix.push(p); return c; }) };
    return Object.assign(c, extra);
  };
  const fakeMap = { zoomControl: { setPosition: jest.fn() }, attributionControl: { setPrefix: jest.fn(function(p) { calls.prefix.push(p); }) }, on: jest.fn(), getContainer: () => document.createElement('div'), removeLayer: jest.fn(), addLayer: jest.fn(), getZoom: () => 8, hasLayer: () => false };
  const L = {
    map: jest.fn(() => fakeMap),
    latLngBounds: jest.fn((b) => ({ bounds: b })),
    tileLayer: jest.fn((url, opts) => { calls.tile.push(opts); return { addTo: jest.fn(), on: jest.fn() }; }),
    maplibreGL: jest.fn(() => ({ addTo: jest.fn().mockReturnThis(), getMaplibreMap: () => ({ loaded: () => true, once: jest.fn() }) })),
    control: {
      zoom: control(calls.zoom),
      locate: control(calls.locate),
      attribution: control([])
    },
    Control: { Attribution: { prototype: { options: { prefix: '<a href="https://leafletjs.com" title="A JavaScript library for interactive maps">Leaflet</a>' } } } }
  };
  return { L, calls, fakeMap };
}

describe.each(['de', 'en'])('paddelbuch-map.js, %s page', (locale) => {
  const SOURCE = fs.readFileSync(path.join(ROOT, 'assets/js/paddelbuch-map.js'), 'utf-8');
  const MAP_CONFIG = { center: { lat: 46.8, lon: 8.2 }, zoom: 8, maxZoom: 18, mapboxUrl: 'https://tiles.example/{z}/{x}/{y}.png' };

  function load(withBlock) {
    const cfg = withBlock ? page(locale) : null;
    if (!withBlock) { document.documentElement.lang = locale; document.body.innerHTML = '<div id="map"></div>'; }
    const script = document.createElement('script');
    script.type = 'application/json';
    script.id = 'map-config';
    script.textContent = JSON.stringify(Object.assign({ locale }, MAP_CONFIG));
    document.body.appendChild(script);
    const rec = recordingLeaflet();
    window.L = rec.L;
    window.PaddelbuchMapA11y = freshA11y();
    new Function(SOURCE)();
    window.PaddelbuchMap.init('map');
    return { rec, cfg: cfg || configFor(locale) };
  }

  test.each([true, false])('adds its own zoom control with localised titles (page has the config block: %s)', (withBlock) => {
    const { rec, cfg } = load(withBlock);
    expect(rec.L.map.mock.calls[0][1].zoomControl).toBe(false);
    expect(rec.calls.zoom).toHaveLength(1);
    expect(rec.calls.zoom[0]).toEqual({ position: 'bottomright', zoomInTitle: cfg.zoomIn, zoomOutTitle: cfg.zoomOut });
  });

  test.each([true, false])('the locate control has the localised title and out-of-bounds message (block: %s)', (withBlock) => {
    const { rec, cfg } = load(withBlock);
    expect(rec.calls.locate[0].strings).toEqual({ title: cfg.locateTitle, outsideMapBoundsMsg: cfg.locateOutside });
  });

  test.each([true, false])('the tile attribution says "Improve this map" in the page language (block: %s)', (withBlock) => {
    const { rec, cfg } = load(withBlock);
    expect(rec.calls.tile[0].attribution).toContain('>' + cfg.improveMap + '</a>');
  });

  test('takes the strings of the page block, not its own fallback text', () => {
    const custom = { locateTitle: 'LT', locateOutside: 'LO', improveMap: 'IM', zoomIn: 'ZI', zoomOut: 'ZO' };
    page(locale, custom);
    const script = document.createElement('script');
    script.type = 'application/json';
    script.id = 'map-config';
    script.textContent = JSON.stringify(Object.assign({ locale }, MAP_CONFIG));
    document.body.appendChild(script);
    const rec = recordingLeaflet();
    window.L = rec.L;
    window.PaddelbuchMapA11y = freshA11y();
    new Function(SOURCE)();
    window.PaddelbuchMap.init('map');
    expect(rec.calls.locate[0].strings).toEqual({ title: 'LT', outsideMapBoundsMsg: 'LO' });
    expect(rec.calls.tile[0].attribution).toContain('>IM</a>');
    expect(rec.calls.zoom[0]).toEqual({ position: 'bottomright', zoomInTitle: 'ZI', zoomOutTitle: 'ZO' });
  });

  test('the attribution prefix title is localised', () => {
    const { rec, cfg } = load(true);
    expect(rec.calls.prefix.some((p) => p.indexOf('title="' + cfg.leafletTitle + '"') !== -1)).toBe(true);
  });

  test('without map-a11y.js it still uses the page language for the locate strings and the attribution', () => {
    const cfg = configFor(locale);
    document.documentElement.lang = locale;
    document.body.innerHTML = '<div id="map"></div><script type="application/json" id="map-config">' +
      JSON.stringify(Object.assign({ locale }, MAP_CONFIG)) + '</script>';
    const rec = recordingLeaflet();
    window.L = rec.L;
    delete window.PaddelbuchMapA11y;
    new Function(SOURCE)();
    window.PaddelbuchMap.init('map');
    expect(rec.calls.locate[0].strings).toEqual({ title: cfg.locateTitle, outsideMapBoundsMsg: cfg.locateOutside });
    expect(rec.calls.tile[0].attribution).toContain('>' + cfg.improveMap + '</a>');
    expect(rec.calls.zoom[0]).toEqual({ position: 'bottomright' });
  });
});

describe.each(['de', 'en'])('dashboard-map.js, %s page', (locale) => {
  test('the OpenStreetMap credit, the attribution prefix and the zoom buttons are in the page language', () => {
    const cfg = page(locale);
    document.body.insertAdjacentHTML('beforeend', '<div id="dashboard-map"></div>');
    const rec = recordingLeaflet();
    window.L = rec.L;
    window.PaddelbuchMapA11y = freshA11y();
    jest.isolateModules(() => { require(path.join(ROOT, 'assets/js/dashboard-map.js')); });
    expect(rec.calls.attribution).toHaveLength(1);
    expect(rec.calls.attribution[0]).toContain('>' + cfg.osmContributors + '</a>');
    expect(rec.calls.attribution[0]).not.toMatch(/<\/a> contributors/);
    expect(rec.calls.prefix.some((p) => p.indexOf('title="' + cfg.leafletTitle + '"') !== -1)).toBe(true);
    expect(rec.calls.zoom[0]).toEqual({ position: 'bottomright', zoomInTitle: cfg.zoomIn, zoomOutTitle: cfg.zoomOut });
  });
});
