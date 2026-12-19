/**
 * @jest-environment jsdom
 */

/**
 * Touch targets (C42) in the stylesheet, resolved through the full cascade
 * (Leaflet's and the locate control's stylesheets, then the compiled
 * application.scss, in the page's order).
 *
 * The Jest half of the touch target guard (Amplify runs only Jest). The
 * drawn sizes and the real hit areas are measured in a browser by
 * _tests/browser/touch-targets.browser.spec.js; this file pins the CSS
 * contract behind them:
 *
 * - zoom and locate: a transparent ::after that grows 7px to each side and
 *   only AWAY from a neighbouring control (locate up 14, + up 10, - down 10);
 * - the filter button: a 6px ::after on every side, only while the panel is
 *   collapsed, and the collapsed panel does not clip it (overflow: visible);
 * - phones (up to 767.98px): the popup content's 13px vertical margin becomes
 *   4px margin + 9px padding (same total) and the popup actions get a
 *   9px-up-and-down ::after inside that padding;
 * - phones: the search input text is 16px (no iOS focus zoom);
 * - data quality dashboard tabs (N22, option G): full-width rows of at least
 *   48px (52px beside the panel), no hit-area ::after.
 */

const fs = require('fs');
const path = require('path');
const util = require('util');
if (typeof global.TextEncoder === 'undefined') global.TextEncoder = util.TextEncoder;
if (typeof global.TextDecoder === 'undefined') global.TextDecoder = util.TextDecoder;
const { parseCss, createResolver } = require('../helpers/css-cascade');
const { compileApplicationCss } = require('../helpers/detail-page-dom');

const ROOT = path.join(__dirname, '..', '..');
const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const SHEETS = [
  stripComments(fs.readFileSync(path.join(ROOT, 'node_modules/leaflet/dist/leaflet.css'), 'utf-8')),
  stripComments(fs.readFileSync(path.join(ROOT, 'assets/css/vendor/L.Control.Locate.min.css'), 'utf-8')),
  compileApplicationCss()
];
const rules = SHEETS.flatMap((css) => parseCss(css)).map((r, i) => ({ ...r, order: i }));
const own = createResolver(rules);
const after = createResolver(rules, { pseudo: '::after' });

const WIDE = { width: 1280, height: 800, reducedMotion: false };
const TABLET = { width: 768, height: 1024, reducedMotion: false };
const PHONE = { width: 390, height: 844, reducedMotion: false };
const PHONE_EDGE = { width: 767, height: 844, reducedMotion: false };

// "0", "0px", "-7px" -> number; undefined stays undefined.
const px = (v) => (v === undefined ? undefined : parseFloat(v));
const sides = (el, env) => ({
  top: px(after(el, 'top', env)),
  right: px(after(el, 'right', env)),
  bottom: px(after(el, 'bottom', env)),
  left: px(after(el, 'left', env))
});

function html(markup) {
  document.body.innerHTML = markup;
}

describe('zoom and locate controls (hit area grows away from the neighbours)', () => {
  beforeEach(() => html(`
    <div class="leaflet-control-zoom leaflet-bar leaflet-control">
      <a class="leaflet-control-zoom-in" href="#" role="button">+</a>
      <a class="leaflet-control-zoom-out" href="#" role="button">-</a>
    </div>
    <div class="leaflet-control-locate leaflet-bar leaflet-control"><a class="leaflet-bar-part" href="#"></a></div>`));

  const zoomIn = () => document.querySelector('.leaflet-control-zoom-in');
  const zoomOut = () => document.querySelector('.leaflet-control-zoom-out');
  const locate = () => document.querySelector('.leaflet-control-locate a');

  test.each([['zoom +', zoomIn], ['zoom -', zoomOut], ['locate', locate]])(
    '%s is the containing block of a transparent, empty ::after',
    (name, get) => {
      [WIDE, PHONE].forEach((env) => {
        expect(own(get(), 'position', env)).toBe('relative');
        expect(after(get(), 'position', env)).toBe('absolute');
        expect(after(get(), 'content', env)).toMatch(/^(""|'')$/);
        expect(after(get(), 'background', env)).toBeUndefined();
        expect(after(get(), 'background-color', env)).toBeUndefined();
      });
    }
  );

  test('locate grows 14px up and 7px sideways, not down', () => {
    expect(sides(locate(), WIDE)).toEqual({ top: -14, right: -7, bottom: 0, left: -7 });
  });

  test('zoom + grows 10px up (the gap to locate) and 7px sideways, not down onto zoom -', () => {
    expect(sides(zoomIn(), WIDE)).toEqual({ top: -10, right: -7, bottom: 0, left: -7 });
  });

  test('zoom - grows 10px down (its margin) and 7px sideways, not up onto zoom +', () => {
    expect(sides(zoomOut(), WIDE)).toEqual({ top: 0, right: -7, bottom: -10, left: -7 });
  });

  test('the same on phones (no media query narrows it)', () => {
    expect(sides(locate(), PHONE)).toEqual(sides(locate(), WIDE));
    expect(sides(zoomIn(), PHONE)).toEqual(sides(zoomIn(), WIDE));
    expect(sides(zoomOut(), PHONE)).toEqual(sides(zoomOut(), WIDE));
  });
});

describe('filter button (hit area 6px on every side, only while collapsed)', () => {
  const panel = (expanded) => {
    html(`<div class="filter-panel${expanded ? ' expanded' : ''}"><button class="filter-panel-toggle" type="button"></button></div>`);
    return { panel: document.querySelector('.filter-panel'), toggle: document.querySelector('.filter-panel-toggle') };
  };

  test('the collapsed panel does not clip, so the ::after is not cut off', () => {
    const { panel: p } = panel(false);
    expect(own(p, 'overflow-x', WIDE)).toBe('visible');
    expect(own(p, 'overflow-y', WIDE)).toBe('visible');
    expect(own(p, 'overflow-x', PHONE)).toBe('visible');
  });

  test('the open panel still clips', () => {
    const { panel: p } = panel(true);
    expect(own(p, 'overflow-x', WIDE)).toBe('hidden');
    expect(own(p, 'overflow-y', WIDE)).toBe('hidden');
  });

  test('collapsed: the button is the containing block of a 6px ::after on every side', () => {
    const { toggle } = panel(false);
    expect(own(toggle, 'position', WIDE)).toBe('relative');
    expect(after(toggle, 'position', WIDE)).toBe('absolute');
    expect(after(toggle, 'content', WIDE)).toMatch(/^(""|'')$/);
    expect(sides(toggle, WIDE)).toEqual({ top: -6, right: -6, bottom: -6, left: -6 });
    expect(sides(toggle, PHONE)).toEqual({ top: -6, right: -6, bottom: -6, left: -6 });
  });

  test('open: the button is a header bar and gets no extra area', () => {
    const { toggle } = panel(true);
    expect(after(toggle, 'position', WIDE)).toBeUndefined();
    expect(sides(toggle, WIDE)).toEqual({ top: undefined, right: undefined, bottom: undefined, left: undefined });
  });
});

describe('popup actions on phones (up to 767.98px)', () => {
  beforeEach(() => html(`
    <div class="leaflet-popup"><div class="leaflet-popup-content-wrapper">
      <div class="leaflet-popup-content"><a class="popup-btn" href="#">x</a></div>
    </div></div>`));

  const content = () => document.querySelector('.leaflet-popup-content');
  const btn = () => document.querySelector('.popup-btn');

  test('the content keeps its 13px of vertical space: 4px margin + 9px padding', () => {
    expect(px(own(content(), 'margin-top', WIDE))).toBe(13);
    expect(px(own(content(), 'margin-bottom', WIDE))).toBe(13);
    [PHONE, PHONE_EDGE].forEach((env) => {
      const margin = px(own(content(), 'margin-top', env));
      const padding = px(own(content(), 'padding-top', env));
      expect([margin, padding]).toEqual([4, 9]);
      expect(px(own(content(), 'margin-bottom', env))).toBe(4);
      expect(px(own(content(), 'padding-bottom', env))).toBe(9);
      expect(margin + padding).toBe(13);
    });
  });

  test('the horizontal margin is unchanged on phones', () => {
    ['margin-left', 'margin-right'].forEach((p) => {
      expect(own(content(), p, PHONE)).toBe(own(content(), p, WIDE));
    });
  });

  test('each action is the containing block of a ::after that reaches 9px past its edge, up and down', () => {
    expect(own(btn(), 'position', PHONE)).toBe('relative');
    expect(after(btn(), 'position', PHONE)).toBe('absolute');
    expect(after(btn(), 'content', PHONE)).toMatch(/^(""|'')$/);
    // -10px from the padding edge = 9px past the drawn edge (1px border).
    expect(sides(btn(), PHONE)).toEqual({ top: -10, right: 0, bottom: -10, left: 0 });
  });

  test('from 768px the popup has its old spacing and no hit area', () => {
    expect(px(own(content(), 'padding-top', TABLET))).toBeUndefined();
    expect(px(own(content(), 'margin-top', TABLET))).toBe(13);
    expect(after(btn(), 'position', TABLET)).toBeUndefined();
    expect(own(btn(), 'position', TABLET)).not.toBe('relative');
  });
});

describe('search input text size', () => {
  beforeEach(() => html('<input class="search-box-input" type="search">'));
  const input = () => document.querySelector('.search-box-input');

  test('16px up to 767.98px, so iOS Safari does not zoom on focus', () => {
    expect(own(input(), 'font-size', PHONE)).toBe('16px');
    expect(own(input(), 'font-size', PHONE_EDGE)).toBe('16px');
  });

  test('not 16px from 768px (it keeps the inherited 14.4px size)', () => {
    expect(own(input(), 'font-size', TABLET)).not.toBe('16px');
    expect(own(input(), 'font-size', WIDE)).not.toBe('16px');
  });

  test('the drawn height stays 36px on phones, so the filter button stays aligned', () => {
    expect(own(input(), 'height', PHONE)).toBe(own(input(), 'height', WIDE));
    expect(own(input(), 'height', PHONE)).toBe('36px');
  });
});

// N22, now design option G (A11y F2): the data quality dashboard tabs are
// rows of a vertical list, at least 48px high (52px beside the panel) and
// full width, with no gap between them. Every row is its own hit area, so the
// ::after that once grew the hit areas into the gaps is gone. The browser spec
// (touch-targets.browser.spec.js) measures the real boxes.
describe('dashboard tabs (rows of at least 48px, no hit-area ::after)', () => {
  beforeEach(() => html(`
    <div class="dashboard-switcher-buttons" role="tablist" aria-orientation="vertical">
      <button class="dashboard-switcher-btn active" role="tab" aria-selected="true" type="button">a</button>
      <button class="dashboard-switcher-btn" role="tab" aria-selected="false" type="button">b</button>
    </div>`));
  const btns = () => Array.from(document.querySelectorAll('.dashboard-switcher-btn'));

  test('rows are 48px high when stacked and 52px beside the panel', () => {
    const NARROW = { width: 991, height: 800, reducedMotion: false };
    const SIDE = { width: 992, height: 800, reducedMotion: false };
    btns().forEach((b) => {
      [PHONE, TABLET, NARROW].forEach(env => expect(own(b, 'min-height', env)).toBe('48px'));
      [SIDE, WIDE].forEach(env => expect(own(b, 'min-height', env)).toBe('52px'));
    });
  });

  test('no ::after grows the hit area any more', () => {
    [WIDE, PHONE].forEach(env => btns().forEach((b) => {
      expect(after(b, 'content', env)).toBeUndefined();
      expect(after(b, 'position', env)).toBeUndefined();
    }));
  });
});
