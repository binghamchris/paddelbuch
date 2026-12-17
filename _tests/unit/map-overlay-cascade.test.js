/**
 * @jest-environment jsdom
 */

/**
 * Map overlay positioning, resolved through the full cascade (Leaflet's and
 * the locate control's stylesheets, then the compiled application.scss, in
 * the page's order) against real markup: the real Leaflet map with zoom,
 * locate and attribution, the real filter panel, the search box, the
 * keyboard hint, the items-in-view list, the loading notice from
 * _includes/map-loading.html, the search notice, an open popup, the
 * search results pane in the home layout, and the welcome card, legend and
 * legend chip from _includes/home-welcome.html.
 *
 * The Jest half of the overlay layout guard (Amplify runs only Jest): every
 * overlay in _tests/fixtures/map-overlay-anchors.json has a CSS contract here
 * (position, offsets, the corner layout that places it, z-index), at a wide
 * desktop, a 1000 px window, 200% zoom (720 px) and a phone. The bounding
 * boxes themselves are checked by _tests/browser/map-overlay-layout.browser.spec.js.
 *
 * PR #187 regression this would have caught: the top-left corner became full
 * height (bottom: 0) and its wrapping flex row lacked align-content:
 * flex-start, so the keyboard hint dropped to the middle of the map.
 */

const fs = require('fs');
const path = require('path');
const util = require('util');
if (typeof global.TextEncoder === 'undefined') global.TextEncoder = util.TextEncoder;
if (typeof global.TextDecoder === 'undefined') global.TextDecoder = util.TextDecoder;
const { parseCss, createResolver } = require('../helpers/css-cascade');
const { compileApplicationCss } = require('../helpers/detail-page-dom');

const ROOT = path.join(__dirname, '..', '..');
const ANCHORS = require('../fixtures/map-overlay-anchors.json');

const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
// The page's stylesheet order (_includes/head.html): Leaflet, locate, application.
const SHEETS = [
  stripComments(fs.readFileSync(path.join(ROOT, 'node_modules/leaflet/dist/leaflet.css'), 'utf-8')),
  stripComments(fs.readFileSync(path.join(ROOT, 'assets/css/vendor/L.Control.Locate.min.css'), 'utf-8')),
  compileApplicationCss()
];
const rules = SHEETS.flatMap((css) => parseCss(css)).map((r, i) => ({ ...r, order: i }));

const ENVS = {
  wide: { width: 1280, height: 800, reducedMotion: false },
  mid: { width: 1000, height: 700, reducedMotion: false },
  zoom200: { width: 720, height: 450, reducedMotion: false },
  phone: { width: 390, height: 844, reducedMotion: false }
};

// The raw declared value of `prop` in the last rule with exactly `selector`
// (for pseudo-elements, which the resolver leaves out).
function declared(selector, prop) {
  let value;
  for (const r of rules) {
    if (!r.selectors.includes(selector)) continue;
    for (const d of r.declarations) if (d.prop === prop) value = d.value;
  }
  return value;
}

function buildHomeMap() {
  jest.resetModules();
  document.documentElement.lang = 'de';
  document.body.className = 'page-home';
  document.body.innerHTML = '<div class="home-map-layout"><div id="map" class="map"></div>' +
    '<aside id="search-results-pane" class="search-results-pane"></aside></div>';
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

  // The search box and its corner class, as semantic-search.js adds them.
  const corner = map._controlCorners.topleft;
  const search = document.createElement('div');
  search.className = 'leaflet-control search-control';
  search.innerHTML = '<div class="search-box"><div class="search-box-field">' +
    '<input type="search" id="spot-search-input" class="search-box-input"></div></div>';
  corner.appendChild(search);
  corner.classList.add('has-search-control');

  // The hint after the controls, as map-a11y.js moves it on keyboard focus.
  const hint = map.getContainer().querySelector('.map-keyboard-hint');
  corner.appendChild(hint);

  // The welcome card and the legend chip (_includes/home-welcome.html),
  // where home-welcome.js puts them: the card's slot after the search box
  // and before the hint, the chip in the bottom-left corner.
  const holder = document.createElement('div');
  holder.innerHTML = fs.readFileSync(path.join(ROOT, '_includes/home-welcome.html'), 'utf-8')
    .replace(/\{%-?\s*comment\s*-?%\}[\s\S]*?\{%-?\s*endcomment\s*-?%\}/g, '')
    .replace(/\{%[\s\S]*?%\}/g, '').replace(/\{\{[\s\S]*?\}\}/g, 'x');
  const slot = holder.querySelector('.home-welcome-slot');
  slot.hidden = false;
  corner.insertBefore(slot, hint);
  const chip = holder.querySelector('.home-welcome-chip');
  chip.hidden = false;
  map._controlCorners.bottomleft.appendChild(chip);

  const notice = document.createElement('div');
  notice.className = 'map-search-notice';
  notice.innerHTML = '<div class="map-search-notice-inner"><p class="map-search-notice-title">x</p>' +
    '<button type="button" class="map-search-notice-clear">x</button></div>';
  map._controlContainer.insertBefore(notice, corner.nextSibling);

  const loading = fs.readFileSync(path.join(ROOT, '_includes/map-loading.html'), 'utf-8')
    .replace(/\{%\s*comment\s*%\}[\s\S]*?\{%\s*endcomment\s*%\}/g, '').replace(/\{%[\s\S]*?%\}/g, 'x');
  map.getContainer().insertAdjacentHTML('beforeend', loading);

  const marker = L.marker([46.8, 8.2], { keyboard: false }).addTo(map);
  marker.bindPopup('<div><a class="popup-btn" href="/einstiegsorte/a/">Weitere Details</a></div>');
  const ctl = miv.attach(map);
  ctl.refresh();
  marker.openPopup();

  const q = (sel) => {
    const el = document.querySelector(sel);
    if (!el) throw new Error('not found: ' + sel);
    return el;
  };
  return {
    map, corner, hint, q,
    container: map.getContainer(),
    bottomRight: map._controlCorners.bottomright,
    bottomLeft: map._controlCorners.bottomleft,
    slot, chip,
    card: q('#home-welcome'),
    panel: q('.filter-panel'),
    panelContent: q('.filter-panel .filter-panel-content')
  };
}

const page = buildHomeMap();
// A fresh resolver per read: the resolver caches which rules match an
// element, and opening the filter panel changes its classes.
const v = (el, prop, env) => {
  const x = createResolver(rules)(el, prop, ENVS[env]);
  return x === undefined ? x : x.trim();
};
const zOf = (el, env = 'wide') => parseInt(v(el, 'z-index', env), 10);

// Runs fn with the filter panel open (classes as filter-panel.js sets them).
function withPanelOpen(fn) {
  window.PaddelbuchFilterPanel.setExpanded(true);
  try { return fn(); } finally { window.PaddelbuchFilterPanel.setExpanded(false); }
}

// Runs fn with the welcome card in legend mode (as home-welcome.js sets it).
function withLegendOpen(fn) {
  page.card.setAttribute('data-mode', 'legend');
  page.corner.classList.add('home-welcome-legend-open');
  try { return fn(); } finally {
    page.card.setAttribute('data-mode', 'intro');
    page.corner.classList.remove('home-welcome-legend-open');
  }
}

// Runs fn with the map in keyboard focus (as map-a11y.js marks it).
function withKeyboardFocus(fn) {
  page.container.classList.add('pb-map-keyboard-focus');
  try { return fn(); } finally { page.container.classList.remove('pb-map-keyboard-focus'); }
}

// One CSS contract per overlay of the fixture:
// [description, element, property, {env: expected}, OPEN (with the filter panel open)
// or LEGEND (with the legend open)?].
const OPEN = true;
const LEGEND = withLegendOpen;
const CONTRACTS = {
  filterButton: () => [
    ['top-left corner: absolute', page.corner, 'position', { wide: 'absolute', phone: 'absolute' }],
    ['top-left corner: top 0', page.corner, 'top', { wide: '0', phone: '0' }],
    ['top-left corner: left 0', page.corner, 'left', { wide: '0', phone: '0' }],
    ['top-left corner: spans the map (filter panel cap)', page.corner, 'bottom', { wide: '0', phone: '0' }],
    ['control 10 px from the top', page.panel, 'margin-top', { wide: '10px', phone: '10px' }],
    ['control 10 px from the left', page.panel, 'margin-left', { wide: '10px', phone: '10px' }]
  ],
  searchBox: () => [
    ['corner is a row', page.corner, 'display', { wide: 'flex', phone: 'flex', zoom200: 'flex' }],
    ['row direction', page.corner, 'flex-direction', { wide: 'row', phone: 'row' }],
    ['row wraps', page.corner, 'flex-wrap', { wide: 'wrap', phone: 'wrap' }],
    ['items at the top of each line', page.corner, 'align-items', { wide: 'flex-start', phone: 'flex-start' }],
    // The PR #187 bug: without it the full-height corner spreads its lines.
    ['lines packed at the top', page.corner, 'align-content', { wide: 'flex-start', mid: 'flex-start', zoom200: 'flex-start', phone: 'flex-start' }]
  ],
  keyboardHint: () => [
    ['hidden at rest', page.hint, 'display', { wide: 'none', phone: 'none' }],
    ['own line in the row', page.hint, 'flex-basis', { wide: '100%', zoom200: '100%', phone: '100%' }],
    ['below the stacked controls', page.hint, 'clear', { wide: 'both', phone: 'both' }],
    ['float like a control', page.hint, 'float', { wide: 'left', phone: 'left' }],
    ['10 px below', page.hint, 'margin-top', { wide: '10px', phone: '10px' }],
    ['10 px from the left', page.hint, 'margin-left', { wide: '10px', phone: '10px' }],
    ['panel open, from 768 px: beside the panel (no clear)', page.hint, 'clear', { wide: 'none', mid: 'none', zoom200: 'both', phone: 'both' }, OPEN],
    ['panel open, from 768 px: shares the first line', page.hint, 'flex-basis', { wide: '0', mid: '0', zoom200: '100%', phone: '100%' }, OPEN]
  ],
  itemsList: () => [
    ['absolute', page.q('.markers-in-view'), 'position', { wide: 'absolute', phone: 'absolute' }],
    ['top 10 px', page.q('.markers-in-view'), 'top', { wide: '10px', phone: '10px' }],
    ['centred: left 50%', page.q('.markers-in-view'), 'left', { wide: '50%', phone: '50%' }],
    ['centred: translateX(-50%)', page.q('.markers-in-view'), 'transform', { wide: 'translateX(-50%)', phone: 'translateX(-50%)' }],
    ['inside the map', page.q('.markers-in-view'), 'max-height', { wide: 'calc(100% - 20px)', phone: 'calc(100% - 20px)' }],
    ['inside the map', page.q('.markers-in-view'), 'max-width', { wide: 'calc(100% - 20px)', phone: 'calc(100% - 20px)' }]
  ],
  locate: () => [
    ['bottom-right corner: bottom 0', page.bottomRight, 'bottom', { wide: '0', phone: '0' }],
    ['bottom-right corner: right 0', page.bottomRight, 'right', { wide: '0', phone: '0' }],
    ['floats right', page.q('.leaflet-control-locate'), 'float', { wide: 'right', phone: 'right' }],
    ['10 px from the right', page.q('.leaflet-control-locate'), 'margin-right', { wide: '10px', phone: '10px' }],
    ['10 px above the next control', page.q('.leaflet-control-locate'), 'margin-bottom', { wide: '10px', phone: '10px' }]
  ],
  zoom: () => [
    ['floats right', page.q('.leaflet-control-zoom'), 'float', { wide: 'right', phone: 'right' }],
    ['10 px from the right', page.q('.leaflet-control-zoom'), 'margin-right', { wide: '10px', phone: '10px' }],
    ['10 px above the attribution', page.q('.leaflet-control-zoom'), 'margin-bottom', { wide: '10px', phone: '10px' }]
  ],
  attribution: () => [
    ['no margin: in the corner', page.q('.leaflet-control-attribution'), 'margin-bottom', { wide: '0', phone: '0' }],
    ['no margin: in the corner', page.q('.leaflet-control-attribution'), 'margin-right', { wide: '0', phone: '0' }]
  ],
  loadingNotice: () => [
    ['absolute', page.q('.map-loading'), 'position', { wide: 'absolute', phone: 'absolute' }],
    ['centred: top 50%', page.q('.map-loading'), 'top', { wide: '50%', phone: '50%' }],
    ['centred: left 50%', page.q('.map-loading'), 'left', { wide: '50%', phone: '50%' }],
    ['centred: translate(-50%, -50%)', page.q('.map-loading'), 'transform', { wide: 'translate(-50%, -50%)', phone: 'translate(-50%, -50%)' }]
  ],
  searchNotice: () => [
    ['absolute', page.q('.map-search-notice'), 'position', { wide: 'absolute', phone: 'absolute' }],
    ['centred: top 50%', page.q('.map-search-notice'), 'top', { wide: '50%', phone: '50%' }],
    ['centred: left 50%', page.q('.map-search-notice'), 'left', { wide: '50%', phone: '50%' }],
    ['centred: translate(-50%, -50%)', page.q('.map-search-notice'), 'transform', { wide: 'translate(-50%, -50%)', phone: 'translate(-50%, -50%)' }]
  ],
  filterPanel: () => [
    ['capped by the full-height corner', page.panel, 'max-height', { wide: 'calc(100% - 20px)', mid: 'calc(100% - 20px)' }, OPEN],
    ['scrolls inside', page.panelContent, 'overflow-y', { wide: 'auto' }, OPEN],
    ['not a sheet from 768 px', page.panelContent, 'position', { wide: undefined, mid: undefined }, OPEN]
  ],
  filterSheet: () => [
    // Below 768 px, which includes 200% zoom of a 1440 px window.
    ['fixed', page.panelContent, 'position', { phone: 'fixed', zoom200: 'fixed' }, OPEN],
    ['bottom 0', page.panelContent, 'bottom', { phone: '0', zoom200: '0' }, OPEN],
    ['left 0', page.panelContent, 'left', { phone: '0', zoom200: '0' }, OPEN],
    ['right 0', page.panelContent, 'right', { phone: '0', zoom200: '0' }, OPEN],
    ['at most 55% of the window', page.panelContent, 'max-height', { phone: '55dvh', zoom200: '55dvh' }, OPEN]
  ],
  resultsPane: () => [
    ['column layout below 992 px', page.q('.home-map-layout'), 'flex-direction', { zoom200: 'column', phone: 'column', mid: 'row', wide: 'row' }],
    ['4 of 12 from 1200 px', page.q('#search-results-pane'), 'flex-basis', { wide: '33.333333%' }],
    ['5 of 12 from 992 px', page.q('#search-results-pane'), 'flex-basis', { mid: '41.666667%' }],
    ['stacked: at most half the height', page.q('#search-results-pane'), 'max-height', { phone: '50%', zoom200: '50%', wide: 'none' }]
  ],
  welcomeCard: () => [
    ['own line in the row, below the controls', page.slot, 'flex-basis', { wide: '100%', zoom200: '100%', phone: '100%' }],
    ['below the stacked controls', page.slot, 'clear', { wide: 'both', phone: 'both' }],
    ['float like a control', page.slot, 'float', { wide: 'left', phone: 'left' }],
    ['10 px below', page.slot, 'margin-top', { wide: '10px', phone: '10px' }],
    ['10 px from the left', page.slot, 'margin-left', { wide: '10px', phone: '10px' }],
    ['ends 10 px above the map bottom', page.slot, 'max-height', { wide: 'calc(100% - 66px)', zoom200: 'calc(100% - 66px)', phone: 'calc(100% - 66px)' }],
    ['map keyboard focus: room for the hint below', page.slot, 'max-height', { wide: 'calc(100% - 66px - 64px)', phone: 'calc(100% - 66px - 64px)' }, withKeyboardFocus],
    ['scrolls inside', page.card, 'overflow-y', { wide: 'auto', phone: 'auto' }],
    ['440 px wide', page.card, 'width', { wide: '440px', mid: '440px', zoom200: '440px', phone: '440px' }],
    ['at most the map less 20 px (phones)', page.card, 'max-width', { wide: 'calc(100vw - 20px)', zoom200: 'calc(100vw - 20px)', phone: 'calc(100vw - 20px)' }],
    ['not a sheet', page.card, 'position', { wide: undefined, phone: undefined }],
    // Header row: the search results pane's (.search-results-header) in rem,
    // 1rem above the label, 0.6rem down to the rule; the X centred on the
    // row above that padding, level with the label.
    ['header: 1rem above it, as the search results header', page.q('.home-welcome-head'), 'margin-top', { wide: '1rem', phone: '1rem' }],
    ['header: 0.6rem down to the rule', page.q('.home-welcome-head'), 'padding-bottom', { wide: '.6rem', phone: '.6rem' }],
    ['header: the X centred above the bottom padding', page.q('.home-welcome-close'), 'top', { wide: 'calc(50% - .3rem)', phone: 'calc(50% - .3rem)' }],
    // Legend rows: 6 px apart, icons in a pin-tall box at the top of the
    // row, the label's first line centred on it; the columns 1.1em apart.
    ['legend grid: rows 6 px apart', page.q('.home-welcome-items'), 'row-gap', { wide: '6px', mid: '6px' }],
    ['legend grid: columns 1.1em apart', page.q('.home-welcome-items'), 'column-gap', { wide: '1.1em', mid: '1.1em' }],
    ['legend: zoom note .7em below the grid', page.q('.home-welcome-note'), 'margin-top', { wide: '.7em', mid: '.7em' }],
    ['legend row: icon at the top', page.q('.home-welcome-list li'), 'align-items', { wide: 'flex-start', phone: 'flex-start' }],
    ['legend icon box: as tall as a pin', page.q('.home-welcome-icon'), 'height', { wide: '30px', phone: '30px' }],
    ['legend label: first line centred on the icon box', page.q('.home-welcome-list li > span + span'), 'padding-top', { wide: 'calc((30px - 1.2em)/2)', phone: 'calc((30px - 1.2em)/2)' }]
  ],
  legend: () => [
    ['from 768 px: the card, in place', page.card, 'position', { wide: undefined, mid: undefined }, LEGEND],
    ['phones: fixed', page.card, 'position', { phone: 'fixed', zoom200: 'fixed' }, LEGEND],
    ['phones: bottom 0', page.card, 'bottom', { phone: '0', zoom200: '0' }, LEGEND],
    ['phones: left 0', page.card, 'left', { phone: '0', zoom200: '0' }, LEGEND],
    ['phones: right 0', page.card, 'right', { phone: '0', zoom200: '0' }, LEGEND],
    // As tall as the stacked search results pane (resultsPane: at most 50%
    // of the home map layout, which is the window less the site header).
    ['phones: as tall as the search results pane (half the space below the header)', page.card, 'height', { phone: 'calc((100dvh - 65px)*0.5)', zoom200: 'calc((100dvh - 65px)*0.5)' }, LEGEND],
    ['phones: no other cap', page.card, 'max-height', { phone: undefined, zoom200: undefined }, LEGEND],
    ['phones: a column, title row then legend', page.card, 'flex-direction', { phone: 'column', zoom200: 'column' }, LEGEND],
    ['phones: the title row keeps its full height', page.q('.home-welcome-head'), 'flex-shrink', { phone: '0', zoom200: '0', wide: undefined }, LEGEND],
    ['phones: the legend below the title scrolls', page.q('.home-welcome-legend'), 'overflow-y', { phone: 'auto', zoom200: 'auto', wide: undefined }, LEGEND],
    ['phones: the legend takes the rest of the sheet', page.q('.home-welcome-legend'), 'flex-grow', { phone: '1', zoom200: '1' }, LEGEND],
    ['phones: rows 6 px apart', page.q('.home-welcome-list-types'), 'gap', { phone: '6px', zoom200: '6px' }, LEGEND],
    ['phones: the lists stack their rows', page.q('.home-welcome-list-types'), 'flex-direction', { phone: 'column', zoom200: 'column' }, LEGEND],
    ['phones: a group set off by more than a row', page.q('.home-welcome-group'), 'margin-top', { phone: '.95em', zoom200: '.95em' }, LEGEND],
    ['phones: a group heading .4em above its rows', page.q('.home-welcome-group'), 'margin-bottom', { phone: '.4em', zoom200: '.4em' }, LEGEND],
    ['phones: zoom note .65em below the notice', page.q('.home-welcome-note'), 'margin-top', { phone: '.65em', zoom200: '.65em' }, LEGEND],
    // No legend-only card on wider screens: the legend mode shows the full card there.
    ['from 768 px: no legend-only title', page.q('#home-welcome-legend-title'), 'display', { wide: 'none', mid: 'none', phone: 'block' }, LEGEND],
    ['from 768 px: the intro and buttons stay', page.q('.home-welcome-actions'), 'display', { wide: 'flex', mid: 'flex', phone: 'none' }, LEGEND],
    ['phones: corner raised over the bottom-right controls', page.corner, 'z-index', { phone: '1001', zoom200: '1001', wide: '1000' }, LEGEND],
    ['phones: the slot gives up its line (hint stays below the controls)', page.slot, 'margin-top', { phone: '0', zoom200: '0', wide: '10px' }, LEGEND],
    // The notice row is not a tip: a rule and space below the Tipps group.
    ['phones: a rule above the notice row', page.q('.home-welcome-list-other'), 'border-top', { phone: '1px solid #606589', zoom200: '1px solid #606589', wide: undefined }, LEGEND],
    ['phones: space above the rule', page.q('.home-welcome-list-other'), 'margin-top', { phone: '.75em', zoom200: '.75em' }, LEGEND],
    ['phones: space below the rule', page.q('.home-welcome-list-other'), 'padding-top', { phone: '.65em', zoom200: '.65em' }, LEGEND]
  ],
  legendChip: () => [
    ['bottom-left corner: bottom 0', page.bottomLeft, 'bottom', { wide: '0', phone: '0' }],
    ['bottom-left corner: left 0', page.bottomLeft, 'left', { wide: '0', phone: '0' }],
    ['10 px from the left', page.chip, 'margin-left', { wide: '10px', phone: '10px' }],
    ['level with the zoom buttons: 10 px above the attribution line', page.chip, 'margin-bottom', { wide: 'calc(10px + 1.05rem)', phone: 'calc(10px + 1.05rem)' }],
    ['36 px tall like the filter button and search box', page.chip, 'height', { wide: '36px', phone: '36px' }]
  ],
  popup: () => [
    ['popup pane z-index (Leaflet)', page.q('.leaflet-popup-pane'), 'z-index', { wide: '700', phone: '700' }]
  ]
};

describe('map overlay CSS contracts (cascade)', () => {
  test('every overlay in the anchors fixture has a CSS contract', () => {
    expect(Object.keys(CONTRACTS).sort()).toEqual(Object.keys(ANCHORS.overlays).sort());
  });

  for (const id of Object.keys(ANCHORS.overlays)) {
    test(`${id}: positioning rules`, () => {
      expect(CONTRACTS[id]).toBeDefined();
      const failures = [];
      for (const [what, el, prop, byEnv, open] of CONTRACTS[id]()) {
        const read = () => Object.entries(byEnv).map(([env, expected]) => [env, expected, v(el, prop, env)]);
        const state = typeof open === 'function' ? open : open ? withPanelOpen : (f) => f();
        for (const [env, expected, actual] of state(read)) {
          if (actual !== expected) failures.push(`${what} (${prop} @ ${env}): ${actual} != ${expected}`);
        }
      }
      expect(failures).toEqual([]);
    });
  }

  test('keyboard hint beside the open panel only from 768 px', () => {
    withPanelOpen(() => {
      expect(v(page.hint, 'clear', 'wide')).toBe('none');
      expect(v(page.hint, 'flex-basis', 'wide')).toBe('0');
      expect(v(page.hint, 'clear', 'phone')).toBe('both');
      expect(v(page.hint, 'flex-basis', 'phone')).toBe('100%');
    });
  });

  test('z-index order: popups <= notices < map focus ring < control corners < raised corner and items list', () => {
    const popupPane = zOf(page.q('.leaflet-popup-pane'));
    const loading = zOf(page.q('.map-loading'));
    const notice = zOf(page.q('.map-search-notice'));
    const ring = parseInt(declared('.leaflet-container.pb-map-keyboard-focus::after', 'z-index'), 10);
    const corner = zOf(page.corner);
    const bottomRight = zOf(page.bottomRight);
    const list = zOf(page.q('.markers-in-view'));
    expect({ popupPane, loading, notice, ring, corner, bottomRight, list }).toEqual({
      popupPane: 700, loading: 700, notice: 700, ring: 750, corner: 1000, bottomRight: 1000, list: 1001
    });
    // Open, the filter corner is raised over the other corners (phone sheet
    // over zoom and locate), and the sheet over the map.
    withPanelOpen(() => {
      expect(zOf(page.corner, 'phone')).toBeGreaterThan(bottomRight);
      expect(zOf(page.panelContent, 'phone')).toBeGreaterThan(bottomRight);
    });
    // The map's focus ring takes no pointer events.
    expect(declared('.leaflet-container.pb-map-keyboard-focus::after', 'pointer-events')).toBe('none');
  });
});
