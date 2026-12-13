/**
 * Details page buttons: the same keyboard focus ring as the popup actions
 *
 * Resolves the compiled stylesheet (all of Bootstrap plus first-party SCSS)
 * against the real details page layouts (_tests/helpers/detail-page-dom.js).
 * The resolver models elements at rest only, so the states are simulated: in
 * the stylesheet each :hover, :focus, :focus-visible, :focus-within and
 * :active becomes a class of the same specificity, and the test puts those
 * classes on the elements (as in header-dropdown-focus.test.js).
 *
 * Every button and button-styled link in each details pane (the close X; on
 * spot pages also Navigate and the Copy buttons) and the dashboard switcher
 * buttons, when focused from the keyboard, resolve to exactly the ring of a
 * popup action link (a.popup-btn): outline, outline-offset, box-shadow and
 * border-radius. Before this fix the spot buttons got Bootstrap's
 * .btn:focus-visible (outline 0 and a box-shadow from a variable plain .btn
 * never sets, so no ring) and the X a 1px-outside outline.
 * Hover and mouse focus (:focus without :focus-visible) draw no ring, and
 * keyboard focus keeps each button's own fill and text colour.
 */

const { JSDOM } = require('jsdom');
const { parseCss, createResolver } = require('../helpers/css-cascade');
const { buildDetailPage, compileApplicationCss, DETAIL_PAGES } = require('../helpers/detail-page-dom');

const STATES = ['hover', 'focus-visible', 'focus-within', 'focus', 'active'];
const stateClass = s => 'pb-state-' + s;

const rules = parseCss(compileApplicationCss()).map(r => ({
  ...r,
  selectors: r.selectors.map(sel => sel.replace(/\/\*[\s\S]*?\*\//g, '').trim()).map(sel => STATES.reduce(
    (acc, s) => acc.replace(new RegExp(':' + s + '(?![\\w-])', 'g'), '.' + stateClass(s)), sel))
}));
let resolve = createResolver(rules);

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

// Resolves var(--x[, fallback]) against custom properties on the element or
// its ancestors. An unresolvable var() (no declaration, no fallback) makes
// the whole value invalid, which is what the browser does: 'invalid'.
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
    if (unresolved) return 'invalid';
  }
  return v === undefined ? v : v.trim();
}

function look(el, states, env) {
  return withStates(el, states, () => (resolve = createResolver(rules), {
    outline: value(el, 'outline', env),
    outlineOffset: value(el, 'outline-offset', env),
    boxShadow: value(el, 'box-shadow', env),
    borderRadius: value(el, 'border-radius', env),
    background: value(el, 'background-color', env),
    color: value(el, 'color', env)
  }));
}

const ring = l => ({ outline: l.outline, outlineOffset: l.outlineOffset, boxShadow: l.boxShadow, borderRadius: l.borderRadius });

const KEYBOARD = ['focus', 'focus-visible'];
const ENV = { width: 1280, height: 800, reducedMotion: false };
const ENVS = [ENV, { width: 390, height: 844, reducedMotion: false }];

function fragment(html) {
  return new JSDOM('<!DOCTYPE html><html><body>' + html + '</body></html>').window.document;
}

// The reference: a popup action link, as the popup scripts render it.
const popupDoc = fragment('<div class="leaflet-popup"><div class="leaflet-popup-content">' +
  '<a class="popup-btn popup-btn-right" href="#">x</a></div></div>');
const popupLink = popupDoc.querySelector('a.popup-btn');
const REFERENCE = ring(look(popupLink, KEYBOARD, ENV));

// Dashboard switcher, as dashboard-switcher.js renders it, on its page.
const switcherDoc = fragment('<div class="page-data-quality"><main><div class="container"><div id="dashboard-switcher">' +
  '<div class="dashboard-switcher-buttons"><button class="dashboard-switcher-btn active">a</button>' +
  '<button class="dashboard-switcher-btn">b</button></div></div></div></main></div>');

// Each details pane's buttons and button-styled links.
const PANES = DETAIL_PAGES.map(({ type, paneClass }) => {
  const { document } = buildDetailPage(type);
  const pane = document.querySelector('.' + paneClass);
  const buttons = Array.from(pane.querySelectorAll('button, a.btn, a.detail-close-btn'));
  return { type, buttons };
});

const label = el => el.className.replace(/\s+/g, ' ').trim();

describe('details page buttons: keyboard focus ring', () => {
  test('the reference popup link ring is the site ring', () => {
    expect(REFERENCE).toEqual({
      outline: '2px solid #1b1e43',
      outlineOffset: '-2px',
      boxShadow: 'inset 0 0 0 4px #fff',
      borderRadius: '0'
    });
  });

  test('each details pane has the expected buttons', () => {
    const byType = Object.fromEntries(PANES.map(p => [p.type, p.buttons.map(label)]));
    expect(byType.spot).toEqual(expect.arrayContaining([
      'detail-close-btn', expect.stringContaining('navigate-btn'), 'btn btn-sm clipboard-btn copy-btn'
    ]));
    expect(byType.spot.filter(c => c.includes('copy-btn')).length).toBe(2);
    ['waterway', 'obstacle', 'notice'].forEach(t => expect(byType[t]).toEqual(['detail-close-btn']));
  });

  describe.each(ENVS)('window $width px', (env) => {
    const all = [
      ...PANES.flatMap(p => p.buttons.map(el => [p.type + ' ' + label(el), el])),
      ...Array.from(switcherDoc.querySelectorAll('.dashboard-switcher-btn')).map(el => ['dashboard ' + label(el), el])
    ];

    test.each(all)('%s: keyboard focus draws the popup link ring', (name, el) => {
      expect(ring(look(el, KEYBOARD, env))).toEqual(REFERENCE);
    });

    test.each(all)('%s: the ring stays while the key is held (:active)', (name, el) => {
      expect(ring(look(el, ['active', ...KEYBOARD], env))).toEqual(REFERENCE);
    });

    test.each(all)('%s: no ring on hover or mouse focus', (name, el) => {
      [['hover'], ['hover', 'focus'], ['focus'], ['hover', 'active', 'focus']].forEach(states => {
        const l = look(el, states, env);
        expect(l.boxShadow).not.toBe(REFERENCE.boxShadow);
        expect(l.outline).not.toBe(REFERENCE.outline);
      });
    });

    test.each(all)('%s: keyboard focus keeps the button fill and text colour', (name, el) => {
      const rest = look(el, [], env);
      const k = look(el, KEYBOARD, env);
      expect(k.background).toBe(rest.background);
      expect(k.color).toBe(rest.color);
    });
  });
});
