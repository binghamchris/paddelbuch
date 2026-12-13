/**
 * Navbar dropdown items: keyboard focus looks like mouse hover
 *
 * Resolves the compiled stylesheet (all of Bootstrap plus first-party SCSS)
 * against the real _includes/header.html, with its Liquid removed, so every
 * dropdown item of every menu is checked. The resolver models elements at
 * rest only, so the states are simulated: in the stylesheet each :hover,
 * :focus, :focus-visible, :focus-within and :active becomes a class of the
 * same specificity, and the test puts those classes on the elements.
 *
 *   - Focus (:focus + :focus-visible) gives an item the same text colour and
 *     background as hover; they were white text on the light background.
 *   - The current language (.active) keeps white text on focus: hover's navy
 *     is 3.55:1 on its blue, white is 4.50:1.
 *   - Pressing (:active, mouse or keyboard) keeps white text on the blue.
 *   - Keyboard focus draws the square two-tone ring inside the item (white
 *     band at the edge, navy 2px further in); hover
 *     and a mouse focus (:focus without :focus-visible) do not.
 */

const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { parseCss, createResolver } = require('../helpers/css-cascade');
const { compileApplicationCss } = require('../helpers/detail-page-dom');

const STATES = ['hover', 'focus-visible', 'focus-within', 'focus', 'active'];
const stateClass = s => 'pb-state-' + s;

// Each state pseudo-class becomes a class (same specificity: 0,1,0). The
// Bootstrap banner comment is cut off the first selector (`:root`).
const rules = parseCss(compileApplicationCss()).map(r => ({
  ...r,
  selectors: r.selectors.map(sel => sel.replace(/\/\*[\s\S]*?\*\//g, '').trim()).map(sel => STATES.reduce(
    (acc, s) => acc.replace(new RegExp(':' + s + '(?![\\w-])', 'g'), '.' + stateClass(s)), sel))
}));
// The resolver caches each element's matching rules, so every state gets a
// fresh one (see look()).
let resolve = createResolver(rules);

const NAVY = '#1b1e43';
const WHITE = '#fff';
const LIGHT = '#f8f9fa';      // --bs-tertiary-bg, Bootstrap's dropdown hover background
const BLUE = '#0d6efd';       // --bs-primary, Bootstrap's active dropdown background

// _includes/header.html with Liquid removed: each loop renders one item and
// both branches of the language switcher's if (the .active one and the other).
function buildHeader() {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', '_includes', 'header.html'), 'utf-8')
    .replace(/\{%[\s\S]*?%\}/g, '')
    .replace(/\{\{[\s\S]*?\}\}/g, 'x');
  const dom = new JSDOM('<!DOCTYPE html><html><body>' + src + '</body></html>');
  return dom.window.document;
}

const document = buildHeader();
const items = Array.from(document.querySelectorAll('header .dropdown-menu .dropdown-item'));

// Every element a cascade rule could look at while `item` is in `states`.
function withStates(item, states, fn) {
  const touched = [];
  const add = (el, cls) => { el.classList.add(cls); touched.push([el, cls]); };
  for (const s of states) {
    if (s === 'hover' || s === 'active') {
      for (let el = item; el && el.nodeType === 1; el = el.parentElement) add(el, stateClass(s));
    } else {
      add(item, stateClass(s));
      for (let el = item.parentElement; el && el.nodeType === 1; el = el.parentElement) add(el, stateClass('focus-within'));
    }
  }
  try { return fn(); } finally { touched.forEach(([el, cls]) => el.classList.remove(cls)); }
}

// Resolves var(--x[, fallback]) against custom properties declared on the
// element or its ancestors (custom properties inherit).
function customProp(el, name, env) {
  for (let a = el; a && a.nodeType === 1; a = a.parentElement) {
    const v = resolve(a, name, env);
    if (v !== undefined) return v;
  }
  return undefined;
}
function value(el, prop, env) {
  let v = resolve(el, prop, env);
  for (let i = 0; v !== undefined && /var\(/.test(v) && i < 10; i++) {
    let unresolved = false;
    v = v.replace(/var\((--[\w-]+)\s*(?:,\s*([^()]*))?\)/g, (m, name, fallback) => {
      const c = customProp(el, name, env);
      if (c === undefined && fallback === undefined) unresolved = true;
      return (c !== undefined ? c : fallback || '').trim();
    });
    if (unresolved) return undefined;
  }
  return v === undefined ? v : v.trim();
}

function look(item, states, env) {
  return withStates(item, states, () => (resolve = createResolver(rules), {
    color: value(item.querySelector('.nav-link'), 'color', env),
    background: value(item, 'background-color', env),
    outline: value(item, 'outline', env),
    outlineOffset: value(item, 'outline-offset', env),
    boxShadow: value(item, 'box-shadow', env)
  }));
}

const KEYBOARD = ['focus', 'focus-visible'];
const MOUSE_FOCUS = ['hover', 'focus'];
const ENVS = [
  { name: 'desktop', width: 1280, height: 800, reducedMotion: false },
  { name: 'collapsed mobile navbar', width: 390, height: 844, reducedMotion: false }
];

describe('header dropdown items', () => {
  test('the header has the five dropdowns, one current-language item', () => {
    expect(document.querySelectorAll('header .dropdown-menu').length).toBe(5);
    expect(items.filter(i => i.classList.contains('active')).length).toBe(1);
    expect(items.length).toBeGreaterThan(8);
  });

  describe.each(ENVS)('$name', (env) => {
    const plain = items.filter(i => !i.classList.contains('active'));
    const active = items.find(i => i.classList.contains('active'));

    test('mouse hover is navy text on the light background, no ring', () => {
      plain.forEach(item => {
        const h = look(item, ['hover'], env);
        expect(h.color).toBe(NAVY);
        expect(h.background).toBe(LIGHT);
        expect(h.outline).toBeUndefined();
      });
    });

    test('keyboard focus has the hover text colour and background', () => {
      plain.forEach(item => {
        const h = look(item, ['hover'], env);
        const k = look(item, KEYBOARD, env);
        expect(k.color).toBe(h.color);
        expect(k.background).toBe(h.background);
      });
    });

    test('keyboard focus draws the square two-tone ring inside the item', () => {
      items.forEach(item => {
        const k = look(item, KEYBOARD, env);
        expect(k.outline).toBe('2px solid ' + NAVY);
        expect(k.outlineOffset).toBe('-4px');
        expect(k.boxShadow).toBe('inset 0 0 0 2px ' + WHITE);
      });
    });

    test('mouse focus (no :focus-visible) and mouse hover draw no ring', () => {
      items.forEach(item => {
        expect(look(item, MOUSE_FOCUS, env).outline).toBeUndefined();
        expect(look(item, ['hover'], env).outline).toBeUndefined();
      });
    });

    test('the current language keeps white text on its blue background when focused', () => {
      const k = look(active, KEYBOARD, env);
      expect(k.color).toBe(WHITE);
      expect(k.background).toBe(BLUE);
      // Mouse hover on it is unchanged (navy, as before this fix).
      expect(look(active, ['hover'], env).color).toBe(NAVY);
    });

    test('pressing an item (:active) keeps white text on blue, with or without focus', () => {
      plain.forEach(item => {
        [['active', 'focus'], ['active', ...KEYBOARD]].forEach(states => {
          const p = look(item, states, env);
          expect(p.color).toBe(WHITE);
          expect(p.background).toBe(BLUE);
        });
        // While the mouse is over it, the hover colour applies (unchanged).
        expect(look(item, ['hover', 'active', 'focus'], env).color).toBe(NAVY);
      });
    });
  });
});
