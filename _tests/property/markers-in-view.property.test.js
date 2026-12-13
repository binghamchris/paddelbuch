/**
 * @jest-environment jsdom
 */

/**
 * Property tests for the keyboard path to map markers (UX finding C01).
 *
 * P1 one marker per spot: for any set of spots (unique slugs, coordinates
 *    that may coincide), layer-control renders exactly one Leaflet marker per
 *    spot, none focusable, each with a non-empty name. No clustering.
 * P2 selection: selectEntries keeps min(cap, n) entries, all distinct, drawn
 *    from the input, ordered by distance from the centre, and every dropped
 *    entry is at least as far as every kept one; total is always n.
 * P3 labels: formatLabel never leaves a %{...} placeholder or a dangling
 *    ", " and keeps every non-empty value.
 * P4 skip links: follow() focuses any target id that exists and reports
 *    false for one that does not.
 * P6 membership: under random filter and toggle states (spot markers taken
 *    off the map as the filter engine does, the obstacles group on or off as
 *    the layer toggle and zoom manager do, any view), the listed layers are
 *    exactly the named, popup-bearing layers on the map inside the view, and
 *    the cap keeps the CAP nearest across spots and obstacles together.
 * P5 tab order: whatever controls a map has, in any corner, and whether the
 *    top-left ones are added before or after the list, the list toggle is the
 *    stop straight after the search box (case 1), else after the filter
 *    button (case 2), else after the last top-left control or first in the
 *    map (case 3); every control in another corner comes after it.
 */

const fs = require('fs');
const path = require('path');
const fc = require('fast-check');

const ROOT = path.join(__dirname, '..', '..');
const js = (name) => path.join(ROOT, 'assets', 'js', name);

const miv = require(js('markers-in-view.js'));

function setupLayerControl() {
  jest.resetModules();
  document.documentElement.lang = 'de';
  document.body.innerHTML =
    '<div id="map"></div>' +
    '<script type="application/json" id="layer-control-config">' +
    JSON.stringify({ currentLocale: 'de', localePrefix: '', protectedAreaTypeNames: {} }) +
    '</script>';
  window.L = require('leaflet');
  require(js('html-utils.js'));
  require(js('spot-popup.js'));
  require(js('marker-styles.js'));
  require(js('map-a11y.js'))._resetStrings();
  require(js('marker-registry.js'));
  require(js('filter-engine.js'));
  const map = window.L.map('map');
  map.getSize = function() { return window.L.point(800, 600); };
  map.setView([46.8, 8.2], 8);
  window.paddelbuchMap = map;
  jest.useFakeTimers();
  new Function(fs.readFileSync(js('layer-control.js'), 'utf-8'))();
  jest.advanceTimersByTime(100);
  jest.useRealTimers();
  return map;
}

const coordArb = fc.record({
  lat: fc.constantFrom(46.5, 46.8, 47.1),
  lon: fc.constantFrom(7.5, 8.2, 9.0)
});
const typeArb = fc.constantFrom('einstieg-ausstieg', 'nur-einstieg', 'nur-ausstieg', 'rasthalte', 'notauswasserungsstelle');

describe('markers-in-view properties', () => {
  test('P1: one marker per spot, never focusable, always named', () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ coord: coordArb, type: typeArb, name: fc.string({ minLength: 1, maxLength: 20 }) }),
          { maxLength: 25 }),
        (rows) => {
          const map = setupLayerControl();
          rows.forEach((r, i) => window.paddelbuchAddSpotMarker({
            name: r.name, slug: 'spot-' + i, spotType_slug: r.type,
            location: { lat: r.coord.lat, lon: r.coord.lon }
          }));
          const markers = [];
          map.eachLayer((l) => { if (l instanceof window.L.Marker) markers.push(l); });
          expect(markers.length).toBe(rows.length);
          markers.forEach((m) => {
            expect(m.getElement().hasAttribute('tabindex')).toBe(false);
            expect(typeof m.options.alt).toBe('string');
            expect(m.options.alt.length).toBeGreaterThan(0);
          });
          map.remove();
        }
      ),
      { numRuns: 40 }
    );
  });

  test('P2: selection keeps the nearest min(cap, n), distinct, total n', () => {
    const itemArb = fc.record({
      lat: fc.double({ min: 45.8, max: 47.8, noNaN: true }),
      lng: fc.double({ min: 5.9, max: 10.5, noNaN: true }),
      label: fc.string({ maxLength: 5 })
    });
    fc.assert(
      fc.property(fc.array(itemArb, { maxLength: 80 }), fc.integer({ min: 0, max: 60 }), (raw, cap) => {
        const items = raw.map((r, i) => Object.assign({ key: 'k' + i }, r));
        const center = { lat: 46.8, lng: 8.2 };
        const out = miv.selectEntries(items, center, cap);
        expect(out.total).toBe(items.length);
        expect(out.entries.length).toBe(Math.min(cap, items.length));
        const keys = out.entries.map(e => e.key);
        expect(new Set(keys).size).toBe(keys.length);
        const cos = Math.cos(center.lat * Math.PI / 180);
        const d = (e) => Math.pow((e.lng - center.lng) * cos, 2) + Math.pow(e.lat - center.lat, 2);
        for (let i = 1; i < out.entries.length; i++) {
          expect(d(out.entries[i])).toBeGreaterThanOrEqual(d(out.entries[i - 1]));
        }
        const kept = new Set(keys);
        const maxKept = out.entries.length ? d(out.entries[out.entries.length - 1]) : -Infinity;
        items.filter(e => !kept.has(e.key)).forEach((e) => {
          expect(d(e)).toBeGreaterThanOrEqual(maxKept);
        });
      }),
      { numRuns: 200 }
    );
  });

  test('P3: formatLabel fills placeholders without leaving gaps', () => {
    const a11y = require(js('map-a11y.js'));
    const valueArb = fc.oneof(fc.constant(''), fc.constant(null), fc.stringMatching(/^[A-Za-z0-9 ]{1,12}$/));
    fc.assert(
      fc.property(valueArb, valueArb, (name, type) => {
        const out = a11y.formatLabel('Einstiegsort: %{name}, %{type}', { name: name, type: type });
        expect(out).not.toMatch(/%\{/);
        expect(out).not.toMatch(/,\s*$/);
        expect(out).not.toMatch(/,\s*,/);
        if (name && name.trim()) expect(out).toContain(name.trim().replace(/\s+/g, ' '));
        if (type && type.trim()) expect(out).toContain(type.trim().replace(/\s+/g, ' '));
      }),
      { numRuns: 200 }
    );
  });

  test('P4: skip links focus an existing target and report a missing one', () => {
    const skip = require(js('skip-links.js'));
    fc.assert(
      fc.property(fc.constantFrom('input', 'div', 'button', 'section'), fc.boolean(), (tag, present) => {
        document.body.innerHTML = '<a class="skip-link" href="#target">x</a>' +
          (present ? '<' + tag + ' id="target"></' + tag + '>' : '');
        const link = document.querySelector('a.skip-link');
        const ok = skip.follow(link, document);
        expect(ok).toBe(present);
        if (present) expect(document.activeElement.id).toBe('target');
      }),
      { numRuns: 50 }
    );
  });

  test('P5: the list follows the search box, else the filter button, else the top-left corner', () => {
    const L = require('leaflet');
    const otherArb = fc.array(fc.constantFrom('topright', 'bottomleft', 'bottomright'), { maxLength: 4 });
    fc.assert(
      fc.property(fc.boolean(), fc.boolean(), fc.integer({ min: 0, max: 2 }), otherArb, fc.boolean(),
        (withFilter, withSearch, extraTopLeft, others, attachFirst) => {
          document.body.innerHTML = '<div id="map"></div>';
          window.L = L;
          require(js('map-a11y.js'));
          const map = L.map('map', { zoomControl: false, attributionControl: false }).setView([46.8, 8.2], 9);
          const add = (pos, html, cls) => {
            const Ctl = L.Control.extend({
              options: { position: pos },
              onAdd: () => {
                const d = L.DomUtil.create('div', 'leaflet-control ' + (cls || ''));
                d.innerHTML = html;
                return d;
              }
            });
            new Ctl().addTo(map);
          };
          others.forEach((pos, i) => add(pos, '<a href="#o' + i + '">o</a>', 'other'));
          window.PaddelbuchMapA11y.moveControlsFirst(map);
          let ctl = attachFirst ? miv.attach(map) : null;
          // Only these use topleft; any other top-left control comes first.
          for (let i = 0; i < extraTopLeft; i++) add('topleft', '<button type="button">x</button>', 'extra');
          if (withFilter) add('topleft', '<button type="button" class="filter-panel-toggle">F</button>');
          if (withSearch) add('topleft', '<input id="spot-search-input">');
          if (!ctl) ctl = miv.attach(map);

          const order = Array.prototype.filter.call(
            map.getContainer().querySelectorAll('a[href], button, input'),
            el => !el.closest('[hidden]'));
          const at = order.indexOf(ctl.element.querySelector('.markers-in-view-toggle'));
          const prev = at > 0 ? order[at - 1] : null;
          if (withSearch) expect(prev && prev.id).toBe('spot-search-input');
          else if (withFilter) expect(prev && prev.className).toBe('filter-panel-toggle');
          else if (extraTopLeft > 0) expect(prev && prev.closest('.extra')).toBeTruthy();
          else expect(at).toBe(0);
          order.slice(0, at).forEach(el => expect(el.closest('.leaflet-top.leaflet-left')).toBeTruthy());
          expect(order.slice(at + 1).filter(el => el.closest('.other')).length).toBe(others.length);
          map.remove();
        }),
      { numRuns: 100 }
    );
  });

  test('P6: the list is exactly the on-map, in-view, popup-bearing layers; the cap keeps the nearest', () => {
    const placeArb = fc.record({ inside: fc.boolean(), fx: fc.double({ min: 0.1, max: 0.9, noNaN: true }),
      fy: fc.double({ min: 0.1, max: 0.9, noNaN: true }) });
    fc.assert(
      fc.property(fc.array(fc.record({ place: placeArb, shown: fc.boolean() }), { maxLength: 40 }),
        fc.array(placeArb, { maxLength: 30 }), fc.boolean(), fc.integer({ min: 9, max: 13 }),
        (spots, obstacles, obstaclesOn, zoom) => {
          const map = setupLayerControl();
          const L = window.L;
          map.setView([46.8, 8.2], zoom, { animate: false });
          const b = map.getBounds();
          const h = b.getNorth() - b.getSouth(); const w = b.getEast() - b.getWest();
          // Inside: within the view; outside: a full view height above it.
          const at = (pl) => ({ lat: b.getSouth() + pl.fy * h + (pl.inside ? 0 : 1.5 * h), lng: b.getWest() + pl.fx * w });
          const want = new Set();
          spots.forEach((sp, i) => {
            const p = at(sp.place);
            window.paddelbuchAddSpotMarker({ name: 'S' + i, slug: 's-' + i, spotType_slug: 'nur-einstieg', location: { lat: p.lat, lon: p.lng } });
            let marker = null;
            window.PaddelbuchMarkerRegistry.forEach((slug, m) => { if (slug === 's-' + i) marker = m; });
            expect(marker).not.toBeNull();
            if (!sp.shown) map.removeLayer(marker); // what the filter engine does
            if (sp.shown && sp.place.inside) want.add('Einstiegsort: S' + i + ', Nur Einstieg');
          });
          const d = Math.min(h, w) * 0.02;
          obstacles.forEach((pl, i) => {
            const p = at(pl);
            window.paddelbuchAddObstacleLayer({ name: 'O' + i, slug: 'o-' + i, geometry: { type: 'Polygon',
              coordinates: [[[p.lng - d, p.lat - d], [p.lng + d, p.lat - d], [p.lng + d, p.lat + d], [p.lng - d, p.lat + d], [p.lng - d, p.lat - d]]] } });
            if (obstaclesOn && pl.inside) want.add('Hindernis: O' + i);
          });
          if (!obstaclesOn) map.removeLayer(window.paddelbuchLayerGroups.obstacles);

          const items = miv.collect(map);
          const got = items.map(it => it.label);
          expect(new Set(got).size).toBe(got.length);
          expect(new Set(got)).toEqual(want);
          // Every listed layer really is on the map.
          items.forEach(it => expect(map.hasLayer(it.marker)).toBe(true));
          const picked = miv.selectEntries(items, map.getCenter(), miv.CAP);
          expect(picked.entries.length).toBe(Math.min(miv.CAP, want.size));
          map.remove();
        }),
      { numRuns: 60 }
    );
  });
});

