/**
 * @jest-environment jsdom
 */

/**
 * Property tests for assets/js/map-a11y.js.
 *
 * P1 popup focus target: for any popup made of a close button, an optional
 *    title and any mix of text and actions, the focus target is the title when
 *    there is one, else the first action that is not the close button, else the
 *    content element; it is never the close button.
 * P2 opener resolution: for any set of keyed elements, a disconnected opener
 *    resolves to the connected element with the same key, else to the map
 *    container; a connected opener always resolves to itself.
 */

const fc = require('fast-check');
const a11y = require('../../assets/js/map-a11y.js');

const partArb = fc.oneof(
  fc.constant({ kind: 'text' }),
  fc.constant({ kind: 'link' }),
  fc.constant({ kind: 'button' })
);

function buildPopup(hasTitle, parts) {
  const root = document.createElement('div');
  root.className = 'leaflet-popup';
  const close = document.createElement('a');
  close.className = 'leaflet-popup-close-button';
  close.href = '#close';
  root.appendChild(close);
  const content = document.createElement('div');
  content.className = 'leaflet-popup-content';
  root.appendChild(content);
  if (hasTitle) {
    const span = document.createElement('span');
    span.className = 'popup-title';
    span.innerHTML = '<h2 class="h1" tabindex="-1">T</h2>';
    content.appendChild(span);
  }
  parts.forEach(function(p, i) {
    let el;
    if (p.kind === 'text') {
      el = document.createElement('p');
      el.textContent = 't' + i;
    } else if (p.kind === 'link') {
      el = document.createElement('a');
      el.href = '/x/' + i;
    } else {
      el = document.createElement('button');
    }
    el.setAttribute('data-i', String(i));
    content.appendChild(el);
  });
  return root;
}

describe('map-a11y properties', () => {
  test('P1: focus target is title, else first action, else content; never the close button', () => {
    fc.assert(
      fc.property(fc.boolean(), fc.array(partArb, { maxLength: 8 }), (hasTitle, parts) => {
        const popup = buildPopup(hasTitle, parts);
        const target = a11y.findPopupFocusTarget(popup);
        expect(target).not.toBeNull();
        expect(target.classList.contains('leaflet-popup-close-button')).toBe(false);
        const firstAction = parts.findIndex(p => p.kind !== 'text');
        if (hasTitle) {
          expect(target.matches('.popup-title [tabindex="-1"]')).toBe(true);
        } else if (firstAction >= 0) {
          expect(target.getAttribute('data-i')).toBe(String(firstAction));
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
