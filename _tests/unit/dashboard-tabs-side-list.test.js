/**
 * @jest-environment jsdom
 */

/**
 * Data quality dashboard tabs as a side list (design option G, A11y finding
 * F2), the stylesheet contract, resolved through the compiled
 * application.scss (_tests/helpers/css-cascade.js, so @media is honoured):
 *
 * - from 992px the tab list is a 272px column left of the panel (32px gap),
 *   below 992px it stacks above the panel; one breakpoint;
 * - the selected tab (aria-selected="true") shows three cues that are not
 *   colour alone: a 6px navy left BAR drawn as a border (so it survives
 *   forced colours), bold text, and a visible chevron; the tint behind it
 *   is a supporting cue. The bar replaces as much left padding as it is
 *   wide, so the text does not move;
 * - unselected rows: normal weight, navy text on no fill (hover adds an
 *   underline only, measured in the browser spec);
 * - forced colours: the bar takes the system Highlight colour;
 * - the chevron points right beside the panel and down above it;
 * - the hidden bold copy of the label shares the label's grid cell and has
 *   an empty alternative text (not part of the tab's name).
 * Real boxes, hover contrast, forced-colors rendering and the keyboard run
 * in _tests/browser/dashboard-tabs.browser.spec.js.
 */

const fs = require('fs');
const path = require('path');
const util = require('util');
if (typeof global.TextEncoder === 'undefined') global.TextEncoder = util.TextEncoder;
if (typeof global.TextDecoder === 'undefined') global.TextDecoder = util.TextDecoder;
const { parseCss, createResolver } = require('../helpers/css-cascade');
const { compileApplicationCss } = require('../helpers/detail-page-dom');

const rules = parseCss(compileApplicationCss()).map((r, i) => ({ ...r, order: i }));
const own = createResolver(rules);
const after = createResolver(rules, { pseudo: '::after' });

const env = (width, extra) => Object.assign({ width, height: 900, reducedMotion: false }, extra || {});
const SIDE = [env(992), env(1024), env(1440)];
const STACKED = [env(320), env(390), env(768), env(991)];
const NAVY = '#1b1e43';
const TINT = /^#60658920$|^rgba\(96, ?101, ?137, ?\.1254901961\)$/;

beforeEach(() => {
  document.body.innerHTML = `
    <div class="dashboard-layout">
      <div id="dashboard-switcher">
        <div class="dashboard-switcher-buttons" role="tablist" aria-orientation="vertical">
          <button class="dashboard-switcher-btn active" role="tab" aria-selected="true" type="button"><span class="dashboard-switcher-label" data-label="A"><span>A</span></span><svg class="dashboard-switcher-chevron"></svg></button>
          <button class="dashboard-switcher-btn" role="tab" aria-selected="false" type="button"><span class="dashboard-switcher-label" data-label="B"><span>B</span></span><svg class="dashboard-switcher-chevron"></svg></button>
        </div>
      </div>
      <div id="dashboard-panel"></div>
    </div>`;
});
const layout = () => document.querySelector('.dashboard-layout');
const list = () => document.querySelector('.dashboard-switcher-buttons');
const [sel, unsel] = [0, 1].map(i => () => document.querySelectorAll('.dashboard-switcher-btn')[i]);
const chevron = b => b.querySelector('.dashboard-switcher-chevron');
const label = b => b.querySelector('.dashboard-switcher-label');

describe('layout: one breakpoint at 992px', () => {
  test('from 992px the list is a 272px column left of the panel, 32px apart', () => {
    SIDE.forEach((e) => {
      expect(own(layout(), 'display', e)).toBe('grid');
      expect(own(layout(), 'grid-template-columns', e)).toBe('272px minmax(0, 1fr)');
      expect(own(layout(), 'column-gap', e)).toBe('32px');
      expect(own(layout(), 'align-items', e)).toBe('start');
      expect(own(list(), 'margin-bottom', e)).toBe('0');
    });
  });

  test('below 992px the list stacks above the panel', () => {
    STACKED.forEach((e) => {
      expect(own(layout(), 'display', e)).toBeUndefined();
      expect(own(list(), 'margin-bottom', e)).toBe('1.5rem');
    });
  });

  test('the list is one vertical column of full-width rows in both layouts', () => {
    [...SIDE, ...STACKED].forEach((e) => {
      expect(own(list(), 'display', e)).toBe('flex');
      expect(own(list(), 'flex-direction', e)).toBe('column');
      expect(own(sel(), 'width', e)).toBe('100%');
    });
  });
});

describe('the selected tab: bar (a border), bold, chevron; not colour alone', () => {
  test('a 6px navy left border, the tint behind, bold text', () => {
    [...SIDE, ...STACKED].forEach((e) => {
      expect(own(sel(), 'border-left', e)).toBe('6px solid ' + NAVY);
      expect(own(sel(), 'background-color', e)).toMatch(TINT);
      expect(own(sel(), 'font-weight', e)).toBe('700');
    });
  });

  test('the bar is a border, never a background image or shadow (forced colours drop those)', () => {
    [sel(), unsel()].forEach((b) => {
      expect(own(b, 'background-image', env(1440))).toBeUndefined();
      expect(own(b, 'box-shadow', env(1440))).toBeUndefined();
    });
  });

  test('the bar takes as much left padding as it is wide, so the text does not move', () => {
    const e = env(1440);
    expect(parseFloat(own(sel(), 'padding-left', e)) + 6).toBe(parseFloat(own(unsel(), 'padding-left', e)));
    expect(own(unsel(), 'padding-left', e)).toBe('20px');
  });

  test('unselected rows: normal weight, no fill, no bar, navy text', () => {
    [...SIDE, ...STACKED].forEach((e) => {
      expect(own(unsel(), 'font-weight', e)).toBe('400');
      expect(own(unsel(), 'background-color', e)).toBe('rgba(0,0,0,0)');
      expect(own(unsel(), 'border-left', e)).toBeUndefined();
      expect(own(unsel(), 'color', e)).toBe(NAVY);
    });
  });

  test('the chevron is reserved on every row and shown on the selected one only', () => {
    const e = env(1440);
    expect(own(chevron(unsel()), 'visibility', e)).toBe('hidden');
    expect(own(chevron(sel()), 'visibility', e)).toBe('visible');
    expect(own(chevron(sel()), 'width', e)).toBe('16px');
  });

  test('the chevron points at the panel: right beside it, down above it', () => {
    SIDE.forEach(e => expect(own(chevron(sel()), 'transform', e)).toBeUndefined());
    STACKED.forEach(e => expect(own(chevron(sel()), 'transform', e)).toBe('rotate(90deg)'));
  });

  test('forced colours: the bar takes the system Highlight colour; other rows keep no bar', () => {
    const fc = env(1440, { forcedColors: true });
    expect(own(sel(), 'border-left-color', fc)).toBe('Highlight');
    expect(own(sel(), 'border-left-color', env(1440))).toBeUndefined();
    expect(own(unsel(), 'border-left-color', fc)).toBeUndefined();
  });

  test('square corners', () => {
    expect(own(sel(), 'border-radius', env(1440))).toBe('0');
  });
});

describe('the label reserves its bold size (no re-wrap or shift on selection)', () => {
  test('text and its hidden bold copy share one grid cell', () => {
    const e = env(1440);
    expect(own(label(sel()), 'display', e)).toBe('grid');
    expect(own(label(sel()).firstElementChild, 'grid-area', e)).toBe('1/1');
    expect(after(label(sel()), 'grid-area', e)).toBe('1/1');
    expect(after(label(sel()), 'font-weight', e)).toBe('700');
    expect(after(label(sel()), 'visibility', e)).toBe('hidden');
  });

  test('the copy comes from data-label and has an empty alternative text', () => {
    expect(after(label(sel()), 'content', env(390))).toBe('attr(data-label)/""');
  });
});

describe('colours come from the colour settings', () => {
  const colours = fs.readFileSync(path.join(__dirname, '..', '..', '_sass', 'settings', '_paddelbuch_colours.scss'), 'utf-8');
  const scss = fs.readFileSync(path.join(__dirname, '..', '..', '_sass', 'components', '_dashboard-switcher.scss'), 'utf-8');

  test('the tint and the bar are named variables for existing colours', () => {
    expect(colours).toMatch(/^\$dashboard-tab-tint: \$secondary-blue-20;/m);
    expect(colours).toMatch(/^\$dashboard-tab-bar: \$swisscanoe-blue;/m);
  });

  test('the switcher stylesheet has no colour literal (system colours aside)', () => {
    const code = scss.replace(/\/\/.*$/gm, '');
    expect(code).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|lighten\(|darken\(/i);
  });
});

describe('rows, separators, hover and the placeholder (gaps found in the delta audit)', () => {
  const SEP = /^1px solid (#60658920|rgba\(96, ?101, ?137, ?\.1254901961\))$/;

  test('every row has a 1px tint separator below it and the list one above the first row', () => {
    [...SIDE, ...STACKED].forEach((e) => {
      expect(own(unsel(), 'border-bottom', e)).toMatch(SEP);
      expect(own(sel(), 'border-bottom', e)).toMatch(SEP);
      expect(own(list(), 'border-top', e)).toMatch(SEP);
    });
  });

  test('the placeholder list is invisible', () => {
    list().classList.add('dashboard-switcher-placeholder');
    expect(own(list(), 'visibility', env(1440))).toBe('hidden');
  });

  test('the hidden bold copy takes no pointer events', () => {
    expect(after(label(sel()), 'pointer-events', env(1440))).toBe('none');
  });
});
