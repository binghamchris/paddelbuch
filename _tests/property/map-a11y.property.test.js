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
 * P2 opener resolution: for any set of keyed elements, a disconnected opener
 *    resolves to the connected element with the same key, else to the map
 *    container; a connected opener always resolves to itself.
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

  test('P2: opener resolution by element, then by key, then the container', () => {
    const keyArb = fc.constantFrom('a', 'b', 'c', 'd');
    fc.assert(
      fc.property(fc.array(keyArb, { maxLength: 6 }), keyArb, fc.boolean(), (keys, openerKey, connected) => {
        document.body.innerHTML = '';
        const container = document.createElement('div');
        document.body.appendChild(container);
        keys.forEach(function(k) {
          const b = document.createElement('button');
          b.setAttribute('data-pb-focus-key', k);
          container.appendChild(b);
        });
        const opener = document.createElement('button');
        opener.setAttribute('data-pb-focus-key', openerKey);
        if (connected) container.appendChild(opener);

        const got = a11y.resolveOpener({ el: opener, key: openerKey }, container);
        if (connected) {
          expect(got).toBe(opener);
        } else if (keys.indexOf(openerKey) >= 0) {
          expect(got.getAttribute('data-pb-focus-key')).toBe(openerKey);
          expect(got.isConnected).toBe(true);
        } else {
          expect(got).toBe(container);
        }
      }),
      { numRuns: 200 }
    );
  });
});
