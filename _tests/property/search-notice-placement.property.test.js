/**
 * @jest-environment jsdom
 */

/**
 * Property test for where the central search notice sits in the tab order.
 *
 * For any home-like map (filter button or not, the markers-in-view list
 * attached before or after the search control, controls in other corners, a
 * query typed or not, the notice shown or hidden):
 * - shown: the notice's button is the stop straight after the search box's
 *   clear button (or the input when the clear button is hidden) and straight
 *   before the markers-in-view toggle;
 * - hidden: the notice has no tab stop at all.
 */

const path = require('path');
const fc = require('fast-check');

const js = (name) => path.join(__dirname, '..', '..', 'assets', 'js', name);

function focusables(map) {
  const sel = 'a[href], button, input, select, textarea, [tabindex]';
  return Array.prototype.filter.call(map.getContainer().querySelectorAll(sel), (el) => {
    if (el.getAttribute('tabindex') === '-1' || el.disabled) return false;
    for (let n = el; n && n !== document; n = n.parentNode) if (n.hidden) return false;
    return true;
  });
}

const CONFIG = {
  endpoint: 'https://api.example.com/prod/search', apiKey: 'k', locale: 'de', limit: 500,
  minScore: null, fields: 'slim', minQueryLength: 2, debounceMs: 350, dimensionKey: 'search',
  fitPadding: 40, fitMaxZoom: 12
};

describe('search notice placement', () => {
  test('P1: shown, it follows the clear button (or input) and precedes the spots list; hidden, it is absent', () => {
    fc.assert(
      fc.property(fc.boolean(), fc.boolean(), fc.boolean(), fc.boolean(),
        fc.array(fc.constantFrom('topright', 'bottomleft', 'bottomright'), { maxLength: 3 }),
        (withFilter, listFirst, typed, shown, others) => {
          jest.resetModules();
          document.body.innerHTML = '<div id="map"></div>';
          const L = window.L = require('leaflet');
          require(js('map-a11y.js'));
          const miv = require(js('markers-in-view.js'));
          const search = require(js('semantic-search.js'));
          const map = L.map('map', { zoomControl: false, attributionControl: false }).setView([46.8, 8.2], 9);
          const add = (pos, html) => {
            const Ctl = L.Control.extend({
              options: { position: pos },
              onAdd: () => { const d = L.DomUtil.create('div', 'leaflet-control'); d.innerHTML = html; return d; }
            });
            new Ctl().addTo(map);
          };
          others.forEach((pos, i) => add(pos, '<a href="#o' + i + '" class="other">o</a>'));
          window.PaddelbuchMapA11y.moveControlsFirst(map);
          if (listFirst) miv.attach(map);
          if (withFilter) add('topleft', '<button type="button" class="filter-panel-toggle">F</button>');
          search._setConfigForTest(CONFIG);
          search._setStringsForTest(search.I18N_DEFAULTS);
          search.createControl(map);
          if (!listFirst) miv.attach(map);

          const input = document.getElementById('spot-search-input');
          if (typed) { input.value = 'zzzz'; input.dispatchEvent(new Event('input')); }
          if (shown) search._showNoticeForTest('t', 'h'); else search._hideNoticeForTest();

          const order = focusables(map);
          const noticeBtn = map.getContainer().querySelector('.map-search-notice-clear');
          const toggle = map.getContainer().querySelector('.markers-in-view-toggle');
          const clear = map.getContainer().querySelector('.search-box-clear');
          const at = order.indexOf(noticeBtn);
          if (shown) {
            expect(order[at - 1]).toBe(typed ? clear : input);
            expect(order[at + 1]).toBe(toggle);
          } else {
            expect(at).toBe(-1);
            expect(order[order.indexOf(toggle) - 1]).toBe(typed ? clear : input);
          }
          expect(order.filter(el => el.classList.contains('other')).every(el => order.indexOf(el) > order.indexOf(toggle))).toBe(true);
          map.remove();
        }),
      { numRuns: 60 }
    );
  });
});
