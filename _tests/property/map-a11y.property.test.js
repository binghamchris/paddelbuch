/**
 * @jest-environment jsdom
 */

/**
 * Property tests for assets/js/map-a11y.js.
 *
 * P1 popup focus target: for any popup made of an optional close button, a
 *    title and any mix of text, plain links, buttons and action links
 *    (a.popup-btn, some with .popup-btn-right), the focus target is the first
 *    'Weitere Details' link (.popup-btn-right), else the first action link,
 *    else the close button, else the content element; never the heading.
 * P3 map keyboard focus: for any sequence of key presses (on the page or the
 *    map), pointer presses, focus and blur of the map container, the
 *    .pb-map-keyboard-focus class is on exactly when the model says: set by
 *    focus after a key press or by a key press on the focused map, cleared by
 *    blur or a pointer press.
 * P4 keyboard hint: however many top-left controls are added before or after
 *    the hint, keyboard focus on the map leaves the hint as the corner's last
 *    child (below every control) and exactly one hint exists.
 * P5 zoom step: for any key and any Ctrl/Meta/Alt/Shift combination, only
 *    '+' '=' (in) and '-' '_' (out) without Ctrl, Meta or Alt give a step,
 *    always exactly 1 level; Shift never changes it; '6', '1' and every
 *    other key give none. nextZoom stays within min and max.
 * P6 zoom on a real map: for any sequence of such key presses on the
 *    focused map (any keyCode and code, as different layouts report them),
 *    with any min/max zoom, the zoom follows the P5 model clamped to the
 *    bounds, and only handled keys are preventDefault-ed.
 * P2 opener resolution: for any set of keyed elements, a disconnected opener
 *    resolves to the connected element with the same key, looked up in the
 *    map first and then on the page (the search results pane sits beside
 *    the map), else to the map container; a connected opener always
 *    resolves to itself.
 */

const fc = require('fast-check');
const a11y = require('../../assets/js/map-a11y.js');

const partArb = fc.constantFrom('text', 'link', 'button', 'action', 'details');

function buildPopup(hasClose, parts) {
  const root = document.createElement('div');
  root.className = 'leaflet-popup';
  if (hasClose) {
    const close = document.createElement('a');
    close.className = 'leaflet-popup-close-button';
    close.href = '#close';
    root.appendChild(close);
  }
  const content = document.createElement('div');
  content.className = 'leaflet-popup-content';
  root.appendChild(content);
  const span = document.createElement('span');
  span.className = 'popup-title';
  span.innerHTML = '<h2 class="h1">T</h2>';
  content.appendChild(span);
  parts.forEach(function(kind, i) {
    let el;
    if (kind === 'text') {
      el = document.createElement('p');
      el.textContent = 't' + i;
    } else if (kind === 'button') {
      el = document.createElement('button');
    } else {
      el = document.createElement('a');
      el.href = '/x/' + i;
      if (kind === 'action') el.className = 'popup-btn';
      if (kind === 'details') el.className = 'popup-btn popup-btn-right';
    }
    el.setAttribute('data-i', String(i));
    content.appendChild(el);
  });
  return root;
}

describe('map-a11y properties', () => {
  test('P1: focus target is Weitere Details, else an action link, else close, else content; never the heading', () => {
    fc.assert(
      fc.property(fc.boolean(), fc.array(partArb, { maxLength: 8 }), (hasClose, parts) => {
        const popup = buildPopup(hasClose, parts);
        const target = a11y.findPopupFocusTarget(popup);
        expect(target).not.toBeNull();
        expect(target.tagName).not.toBe('H2');
        const details = parts.indexOf('details');
        const action = parts.findIndex(k => k === 'action' || k === 'details');
        if (details >= 0) {
          expect(target.getAttribute('data-i')).toBe(String(details));
        } else if (action >= 0) {
          expect(target.getAttribute('data-i')).toBe(String(action));
        } else if (hasClose) {
          expect(target.classList.contains('leaflet-popup-close-button')).toBe(true);
        } else {
          expect(target.classList.contains('leaflet-popup-content')).toBe(true);
        }
      }),
      { numRuns: 200 }
    );
  });

  test('P2: opener resolution by element, then by key in the map, then by key on the page, then the container', () => {
    const keyArb = fc.constantFrom('a', 'b', 'c', 'd');
    fc.assert(
      fc.property(fc.array(keyArb, { maxLength: 6 }), fc.array(keyArb, { maxLength: 4 }), keyArb, fc.boolean(),
        (keys, outsideKeys, openerKey, connected) => {
          document.body.innerHTML = '';
          const container = document.createElement('div');
          document.body.appendChild(container);
          // Beside the map, like the search results pane.
          const beside = document.createElement('aside');
          document.body.appendChild(beside);
          const add = (parent, k) => {
            const b = document.createElement('button');
            b.setAttribute('data-pb-focus-key', k);
            parent.appendChild(b);
          };
          keys.forEach((k) => add(container, k));
          outsideKeys.forEach((k) => add(beside, k));
          const opener = document.createElement('button');
          opener.setAttribute('data-pb-focus-key', openerKey);
          if (connected) container.appendChild(opener);

          const got = a11y.resolveOpener({ el: opener, key: openerKey }, container);
          if (connected) {
            expect(got).toBe(opener);
          } else if (keys.indexOf(openerKey) >= 0) {
            expect(got.getAttribute('data-pb-focus-key')).toBe(openerKey);
            expect(container.contains(got)).toBe(true);
          } else if (outsideKeys.indexOf(openerKey) >= 0) {
            expect(got.getAttribute('data-pb-focus-key')).toBe(openerKey);
            expect(beside.contains(got)).toBe(true);
          } else {
            expect(got).toBe(container);
          }
        }),
      { numRuns: 200 }
    );
  });

  test('P3: the map keyboard-focus class follows keyboard focus only', () => {
    const stepArb = fc.constantFrom('keyPage', 'keyMap', 'mouse', 'touch', 'focus', 'blur');
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 15 }), (steps) => {
        document.body.innerHTML = '<button id="out">out</button><div id="map"></div>';
        jest.resetModules();
        window.L = require('leaflet');
        const mod = require('../../assets/js/map-a11y.js');
        const map = window.L.map('map').setView([46.8, 8.2], 10);
        mod.attachKeyboard(map);
        const c = map.getContainer();
        let last = 'keyboard';
        let on = false;
        for (const step of steps) {
          const focused = document.activeElement === c;
          if (step === 'keyPage') {
            document.getElementById('out').dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
            last = 'keyboard';
          } else if (step === 'keyMap') {
            c.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
            last = 'keyboard';
            if (focused) on = true;
          } else if (step === 'mouse' || step === 'touch') {
            c.dispatchEvent(step === 'mouse' ? new MouseEvent('mousedown', { bubbles: true }) : new Event('touchstart', { bubbles: true }));
            last = 'pointer';
            on = false;
            // Leaflet focuses the container itself on mousedown.
            if (step === 'mouse' && !focused) c.focus();
          } else if (step === 'focus') {
            if (!focused) { c.focus(); on = last === 'keyboard'; }
          } else if (step === 'blur') {
            if (focused) { c.blur(); on = false; }
          }
          expect(c.classList.contains(mod.MAP_KEYBOARD_FOCUS)).toBe(on);
        }
        map.remove();
      }),
      { numRuns: 200 }
    );
  });

  test('P4: on keyboard focus the hint is the last thing in the top-left corner', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 3 }), fc.integer({ min: 0, max: 3 }), (before, after) => {
        document.body.innerHTML = '<div id="map"></div>';
        jest.resetModules();
        const L = window.L = require('leaflet');
        const mod = require('../../assets/js/map-a11y.js');
        const map = L.map('map', { zoomControl: false }).setView([46.8, 8.2], 10);
        const Ctl = L.Control.extend({ options: { position: 'topleft' }, onAdd: () => L.DomUtil.create('div', 'leaflet-control') });
        for (let i = 0; i < before; i++) new Ctl().addTo(map);
        mod.attachKeyboard(map);
        for (let i = 0; i < after; i++) new Ctl().addTo(map);
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
        map.getContainer().focus();
        const corner = map._controlCorners.topleft;
        expect(corner.querySelectorAll('.map-keyboard-hint').length).toBe(1);
        expect(corner.lastChild.classList.contains('map-keyboard-hint')).toBe(true);
        expect(corner.querySelectorAll('.leaflet-control').length).toBe(before + after);
        map.remove();
      }),
      { numRuns: 50 }
    );
  });
});

const ZOOM_KEYS = { '+': 1, '=': 1, '-': -1, '_': -1 };
const keyArb = fc.oneof(
  fc.constantFrom('+', '=', '-', '_', '6', '1', '0', 'Add', 'Subtract', 'ArrowUp', 'Escape', 'Tab', 'Shift', '*', '#'),
  fc.string({ minLength: 1, maxLength: 2 })
);
const eventArb = fc.record({
  key: keyArb,
  keyCode: fc.constantFrom(49, 54, 61, 107, 109, 171, 173, 187, 189, 191, 48),
  code: fc.constantFrom('Digit1', 'Digit6', 'Equal', 'Minus', 'Slash', 'NumpadAdd', 'NumpadSubtract', 'BracketRight'),
  shiftKey: fc.boolean(),
  ctrlKey: fc.boolean(),
  metaKey: fc.boolean(),
  altKey: fc.boolean()
});
const modelStep = e => (e.ctrlKey || e.metaKey || e.altKey) ? 0 : (ZOOM_KEYS[e.key] || 0);

describe('map-a11y zoom key properties', () => {
  test('P5: only + = - _ without Ctrl/Meta/Alt give a step of exactly 1; Shift never changes it', () => {
    fc.assert(fc.property(eventArb, (e) => {
      const step = a11y.zoomStepForKey(e);
      expect(step).toBe(modelStep(e));
      expect([-1, 0, 1]).toContain(step);
      expect(a11y.zoomStepForKey(Object.assign({}, e, { shiftKey: !e.shiftKey }))).toBe(step);
      if (e.key === '6' || e.key === '1') expect(step).toBe(0);
    }), { numRuns: 1000 });
    fc.assert(fc.property(fc.integer({ min: 0, max: 20 }), fc.integer({ min: 0, max: 20 }),
      fc.integer({ min: 0, max: 20 }), fc.constantFrom(1, -1), (a, b, cur, step) => {
        const min = Math.min(a, b), max = Math.max(a, b);
        const current = Math.min(Math.max(cur, min), max);
        const z = a11y.nextZoom(current, step, min, max);
        expect(z).toBeGreaterThanOrEqual(min);
        expect(z).toBeLessThanOrEqual(max);
        expect(Math.abs(z - current)).toBeLessThanOrEqual(1);
      }), { numRuns: 500 });
  });

  test('P6: on a focused map the zoom follows the model, one level per handled key', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 10 }), fc.integer({ min: 0, max: 6 }),
        fc.array(eventArb, { minLength: 1, maxLength: 25 }), (minZoom, span, events) => {
          const maxZoom = minZoom + span;
          document.body.innerHTML = '<div id="map"></div>';
          jest.resetModules();
          const L = window.L = require('leaflet');
          const mod = require('../../assets/js/map-a11y.js');
          const map = L.map('map', { minZoom, maxZoom, zoomAnimation: false })
            .setView([46.8, 8.2], minZoom + Math.floor(span / 2));
          mod.attachKeyboard(map);
          const c = map.getContainer();
          c.focus();
          let expected = map.getZoom();
          events.forEach((init) => {
            const ev = new KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true }, init));
            c.dispatchEvent(ev);
            const step = modelStep(init);
            if (step) expected = Math.min(Math.max(expected + step, minZoom), maxZoom);
            expect(map.getZoom()).toBe(expected);
            expect(ev.defaultPrevented).toBe(step !== 0);
          });
          map.remove();
        }),
      { numRuns: 150 }
    );
  });
});
