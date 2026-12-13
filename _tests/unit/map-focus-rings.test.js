/**
 * @jest-environment jsdom
 */

/**
 * Keyboard focus rings on the maps and in the header (UX findings C01, C03,
 * C04), resolved from the full compiled stylesheet (Bootstrap plus
 * first-party SCSS) against real markup: the real Leaflet build with its
 * zoom control, the locate control, the real filter panel, the real
 * items-in-view list, an open popup with its close button and actions, the
 * search box markup semantic-search.js builds, the skip link and the real
 * header.html.
 *
 * The resolver models elements at rest only, so :hover, :focus,
 * :focus-visible, :focus-within and :active become classes of the same
 * specificity, and the test puts those classes on the elements (as in
 * detail-button-focus.test.js). Keyboard focus = :focus + :focus-visible;
 * mouse focus = :focus without :focus-visible.
 *
 * - The map controls, list and popup actions draw the site ring (the
 *   focus-ring-inset mixin): navy 2px outline pulled 2px inside, a 4px
 *   white inset band, square corners. Drawn inside the element, so the
 *   overflow of .filter-panel, .leaflet-popup-content and .markers-in-view
 *   cannot clip it.
 * - The header logo and nav links, and the skip link, draw $header-focus-ring.
 * - The search clear button draws a square navy ring.
 * - None of these rings show on hover or mouse focus; the map container's
 *   own browser ring is off (its ring is the .pb-map-keyboard-focus class).
 * - The skip link and the items-in-view list are visually hidden until they,
 *   or something in them, have focus.
 */

const fs = require('fs');
const path = require('path');
const util = require('util');
// Dart Sass needs these, which the jsdom environment does not provide.
if (typeof global.TextEncoder === 'undefined') global.TextEncoder = util.TextEncoder;
if (typeof global.TextDecoder === 'undefined') global.TextDecoder = util.TextDecoder;
const { JSDOM } = require('jsdom');
const { parseCss, createResolver } = require('../helpers/css-cascade');
const { compileApplicationCss } = require('../helpers/detail-page-dom');

const ROOT = path.join(__dirname, '..', '..');
const STATES = ['hover', 'focus-visible', 'focus-within', 'focus', 'active'];
const stateClass = (s) => 'pb-state-' + s;

const rules = parseCss(compileApplicationCss()).map((r) => ({
  ...r,
  selectors: r.selectors.map((sel) => sel.replace(/\/\*[\s\S]*?\*\//g, '').trim()).map((sel) => STATES.reduce(
    (acc, s) => acc.replace(new RegExp(':' + s + '(?![\\w-])', 'g'), '.' + stateClass(s)), sel))
}));

function withStates(el, states, fn) {
  const touched = [];
  const add = (node, cls) => { node.classList.add(cls); touched.push([node, cls]); };
  for (const s of states) {
    if (s === 'hover' || s === 'active') {
      for (let n = el; n && n.nodeType === 1; n = n.parentElement) add(n, stateClass(s));
    } else {
      add(el, stateClass(s));
      for (let n = el.parentElement; n && n.nodeType === 1; n = n.parentElement) add(n, stateClass('focus-within'));
    }
  }
  try { return fn(); } finally { touched.forEach(([n, cls]) => n.classList.remove(cls)); }
}

const ENV = { width: 1280, height: 800, reducedMotion: false };

function look(el, states, env = ENV) {
  return withStates(el, states, () => {
    const resolve = createResolver(rules);
    const v = (p) => { const x = resolve(el, p, env); return x === undefined ? x : x.trim(); };
    return {
      outline: v('outline'), outlineOffset: v('outline-offset'), boxShadow: v('box-shadow'),
      borderRadius: v('border-radius'), width: v('width'), clip: v('clip')
    };
  });
}

const ring = (l) => ({ outline: l.outline, outlineOffset: l.outlineOffset, boxShadow: l.boxShadow, borderRadius: l.borderRadius });
const KEYBOARD = ['focus', 'focus-visible'];
const NOT_KEYBOARD = [['hover'], ['focus'], ['hover', 'focus'], ['hover', 'active', 'focus']];

const SITE_RING = { outline: '2px solid #1b1e43', outlineOffset: '-2px', boxShadow: 'inset 0 0 0 4px #fff', borderRadius: '0' };
const HEADER_RING_OUTLINE = '2px solid #3cc4f6';

function buildMapPage() {
  jest.resetModules();
  document.documentElement.lang = 'de';
  document.body.innerHTML = '<a class="skip-link visually-hidden-focusable" href="#spot-search-input">Zur Suche springen</a>' +
    '<div id="map" class="map"></div>';
  window.L = require('leaflet');
  new Function(fs.readFileSync(path.join(ROOT, 'assets/js/vendor/L.Control.Locate.min.js'), 'utf-8'))();
  const a11y = require(path.join(ROOT, 'assets/js/map-a11y.js'));
  a11y._resetStrings();
  const miv = require(path.join(ROOT, 'assets/js/markers-in-view.js'));
  const L = window.L;
  const map = L.map('map', { zoomControl: false });
  map.getSize = () => L.point(800, 600);
  map.setView([46.8, 8.2], 12);
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  L.control.locate({ position: 'bottomright' }).addTo(map);
  a11y.moveControlsFirst(map);
  a11y.attachKeyboard(map);

  window.PaddelbuchFilterEngine = { setOption() {}, applyFilters() {} };
  require(path.join(ROOT, 'assets/js/filter-panel.js'));
  window.PaddelbuchFilterPanel.init(map, [{ key: 'spotType', label: 'Typ', options: [{ slug: 'a', label: 'A' }] }], []);

  // The search box as semantic-search.js builds it, in the top-left corner.
  const search = document.createElement('div');
  search.className = 'leaflet-control search-control';
  search.innerHTML = '<div class="search-box"><div class="search-box-field">' +
    '<input type="search" id="spot-search-input" class="search-box-input">' +
    '<button type="button" class="search-box-clear">x</button></div></div>';
  map._controlCorners.topleft.appendChild(search);

  const marker = L.marker([46.8, 8.2], { keyboard: false, alt: 'Einstiegsort: A' }).addTo(map);
  marker.bindPopup('<div><span class="popup-title"><h2 class="h1">A</h2></span>' +
    '<a class="popup-btn popup-btn-right" href="/einstiegsorte/a/">Weitere Details</a>' +
    '<a class="popup-btn" href="https://www.google.com/maps/dir/?api=1&amp;destination=46.8,8.2">Navigieren zu</a></div>');
  const ctl = miv.attach(map);
  ctl.refresh();
  ctl.element.querySelector('.markers-in-view-toggle').click();
  marker.openPopup();

  const q = (sel) => {
    const el = document.querySelector(sel);
    if (!el) throw new Error('not found: ' + sel);
    return el;
  };
  return {
    map,
    controls: {
      'filter button': q('.filter-panel .filter-panel-toggle'),
      'items list toggle': q('.markers-in-view .markers-in-view-toggle'),
      'items list entry': q('.markers-in-view .markers-in-view-item'),
      'zoom in': q('.leaflet-control-zoom a.leaflet-control-zoom-in'),
      'zoom out': q('.leaflet-control-zoom a.leaflet-control-zoom-out'),
      'locate': q('.leaflet-control-locate a'),
      'popup close': q('.leaflet-popup a.leaflet-popup-close-button'),
      'popup Weitere Details': q('.leaflet-popup-content a.popup-btn.popup-btn-right'),
      'popup Navigieren zu': q('.leaflet-popup-content a.popup-btn:not(.popup-btn-right)')
    },
    list: q('.markers-in-view'),
    skipLink: q('a.skip-link'),
    clear: q('.search-box-clear')
  };
}

function buildHeader() {
  const src = fs.readFileSync(path.join(ROOT, '_includes', 'header.html'), 'utf-8')
    .replace(/\{%[\s\S]*?%\}/g, '')
    .replace(/\{\{[\s\S]*?\}\}/g, 'x');
  // Its own document, so the map page cannot replace it.
  const doc = new JSDOM('<!DOCTYPE html><html><body>' + src + '</body></html>').window.document;
  return {
    brand: doc.querySelector('header .navbar-brand'),
    navLinks: Array.from(doc.querySelectorAll('header .navbar-nav > .nav-item > .nav-link'))
  };
}

const CONTROL_NAMES = ['filter button', 'items list toggle', 'items list entry', 'zoom in', 'zoom out', 'locate',
  'popup close', 'popup Weitere Details', 'popup Navigieren zu'];

describe('map controls, items list and popup actions: the site ring', () => {
  let page;
  beforeAll(() => { page = buildMapPage(); });
  const all = CONTROL_NAMES.map((name) => [name]);

  test('every control is in the page', () => {
    expect(Object.keys(page.controls)).toEqual(CONTROL_NAMES);
  });

  test.each(all)('%s: keyboard focus draws the square inset two-tone ring', (name) => {
    const el = page.controls[name];
    expect(ring(look(el, KEYBOARD))).toEqual(SITE_RING);
  });

  test.each(all)('%s: the ring is drawn inside the element, so no container clips it', (name) => {
    const el = page.controls[name];
    const l = look(el, KEYBOARD);
    const width = parseFloat(l.outline);
    expect(parseFloat(l.outlineOffset)).toBeLessThanOrEqual(-width);
    expect(l.boxShadow.startsWith('inset ')).toBe(true);
  });

  test.each(all)('%s: no ring on hover or mouse focus', (name) => {
    const el = page.controls[name];
    NOT_KEYBOARD.forEach((states) => {
      const l = look(el, states);
      expect(l.outline).not.toBe(SITE_RING.outline);
      expect(l.boxShadow).not.toBe(SITE_RING.boxShadow);
    });
  });

  test('the map container draws no browser ring on focus (its ring is .pb-map-keyboard-focus)', () => {
    const c = page.map.getContainer();
    expect(look(c, ['focus']).outline).toBe('none');
    expect(look(c, KEYBOARD).outline).toBe('none');
  });

  test('the search clear button: square navy ring on keyboard focus only', () => {
    const k = look(page.clear, KEYBOARD);
    expect(k.outline).toBe('2px solid #1b1e43');
    expect(k.outlineOffset).toBe('1px');
    expect(k.borderRadius).toBe('0');
    NOT_KEYBOARD.forEach((states) => expect(look(page.clear, states).outline).not.toBe('2px solid #1b1e43'));
  });

  test('the skip link: header ring on keyboard focus only', () => {
    expect(look(page.skipLink, KEYBOARD).outline).toBe(HEADER_RING_OUTLINE);
    NOT_KEYBOARD.forEach((states) => expect(look(page.skipLink, states).outline).not.toBe(HEADER_RING_OUTLINE));
  });

  test.each([['skip link', 'skipLink'], ['items list', 'list']])('the %s is visually hidden until it or its content has focus', (name, key) => {
    const el = page[key];
    const rest = look(el, []);
    expect(rest.width).toBe('1px');
    expect(rest.clip).toBe('rect(0, 0, 0, 0)');
    // The skip link itself takes focus; the list shows while its toggle has
    // focus (:focus-within on the list).
    const focused = key === 'list'
      ? withStates(page.controls['items list toggle'], KEYBOARD, () => look(el, []))
      : look(el, KEYBOARD);
    expect(focused.width).not.toBe('1px');
    expect(focused.clip).toBeUndefined();
  });
});

describe('popup titles (C03): h2 class="h1" looks like the old h1', () => {
  const doc = new JSDOM('<!DOCTYPE html><html><body><div class="leaflet-container"><div class="leaflet-popup">' +
    '<div class="leaflet-popup-content"><span class="popup-title"><h1>Alt</h1></span>' +
    '<span class="popup-title"><h2 class="h1">Neu</h2></span></div></div></div></body></html>').window.document;
  const PROPS = ['font-size', 'font-weight', 'font-family', 'line-height', 'margin-top', 'margin-bottom', 'color'];

  test.each(PROPS)('%s', (prop) => {
    const resolve = createResolver(rules);
    const h1 = doc.querySelector('.popup-title h1');
    const h2 = doc.querySelector('.popup-title h2.h1');
    expect(resolve(h2, prop, ENV)).toBe(resolve(h1, prop, ENV));
  });

  test('the popup title rule styles both', () => {
    const resolve = createResolver(rules);
    const h2 = doc.querySelector('.popup-title h2.h1');
    // A size set for popup titles, not only Bootstrap's global .h1.
    const own = rules.filter((r) => r.selectors.some((s) => /\.popup-title \.h1\b/.test(s)));
    expect(own.length).toBeGreaterThan(0);
    expect(resolve(h2, 'font-size', ENV)).toBe(own[own.length - 1].declarations.find((d) => d.prop === 'font-size').value);
  });
});

describe('header (C04): logo and nav links', () => {
  const { brand, navLinks } = buildHeader();
  const all = [['logo', brand], ...navLinks.map((el, i) => ['nav link ' + (i + 1), el])];

  test('the header has the logo and its top-level nav links', () => {
    expect(brand).not.toBeNull();
    expect(navLinks.length).toBeGreaterThanOrEqual(4);
  });

  test.each(all)('%s: keyboard focus draws the header ring outside the element', (name, el) => {
    const l = look(el, KEYBOARD);
    expect(l.outline).toBe(HEADER_RING_OUTLINE);
    expect(l.outlineOffset).toBe('2px');
    expect(l.boxShadow).toBe('none');
  });

  test.each(all)('%s: no header ring on hover or mouse focus', (name, el) => {
    NOT_KEYBOARD.forEach((states) => expect(look(el, states).outline).not.toBe(HEADER_RING_OUTLINE));
  });
});
