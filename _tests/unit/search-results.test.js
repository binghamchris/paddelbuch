/**
 * @jest-environment jsdom
 *
 * Search results pane (search-results.js, UX C08): a plain list whose
 * entries each have two tab stops ("Auf der Karte zeigen", "Weitere
 * Details"), arrow-key and Escape handling, the Tab order with the pane
 * open, selection, membership from the map, and the phone rule shared with
 * the filter sheet.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf-8');
const yaml = require('js-yaml');
const I18N = { de: yaml.load(read('_i18n/de.yml')), en: yaml.load(read('_i18n/en.yml')) };
const t = (loc, key) => key.split('.').reduce((o, k) => (o ? o[k] : undefined), I18N[loc]);

function renderPane(locale) {
  return read('_includes/search-results-pane.html')
    .replace(/\{% comment %\}[\s\S]*?\{% endcomment %\}/, '')
    .replace(/\{% t ([\w.]+) %\}/g, (m, key) => t(locale, key));
}

function load() {
  jest.resetModules();
  return require(path.join(ROOT, 'assets/js/search-results.js'));
}

function setup({ shown = ['a', 'b', 'c'], hidden = [], phone = false, onClose } = {}) {
  document.body.innerHTML = '<a href="#top" class="skip-link">skip</a>'
    + '<div id="map" tabindex="0"><button class="filter-panel-toggle">F</button>'
    + '<input id="spot-search-input" type="search"><button class="search-box-clear">x</button>'
    + '<button class="markers-in-view-toggle">list</button><a href="#zoom" class="zoom">+</a></div>'
    + '<p id="spot-search-status">3 Ergebnisse</p>' + renderPane('de');
  const onMap = new Set(shown);
  const markers = {};
  [...shown, ...hidden].forEach((slug) => {
    markers[slug] = {
      marker: { slug, getLatLng: () => ({ lat: 46, lng: 8 }), fire: jest.fn() },
      metadata: { slug, spotType_slug: 'einstieg-ausstieg' }
    };
  });
  window.PaddelbuchMarkerRegistry = { get: (s) => markers[s] || null };
  window.PaddelbuchSpotPopup = { getIconPath: () => '/i.svg', getSpotTypeName: () => 'Ein- und Ausstieg' };
  window.matchMedia = () => ({ matches: phone });
  const handlers = {};
  const map = {
    hasLayer: (m) => onMap.has(m.slug),
    on: (ev, fn) => { handlers[ev] = fn; },
    setView: jest.fn(),
    getZoom: () => 8,
    invalidateSize: jest.fn(),
    getContainer: () => document.getElementById('map')
  };
  const pane = load();
  const input = document.getElementById('spot-search-input');
  pane.attach(map, input, { locale: 'de', strings: { resultsOne: '1 Ergebnis', resultsMany: '{count} Ergebnisse' }, onClose });
  return { pane, input, map, markers, onMap, handlers, el: document.getElementById('search-results-pane') };
}

function key(input, pane, k) {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
  return { handled: pane.handleKeydown(e), event: e };
}

// A key press on the focused element, as the browser dispatches it.
function press(k, opts = {}) {
  const e = new KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, opts));
  (document.activeElement || document.body).dispatchEvent(e);
  return e;
}

// jsdom has no layout: every element reports one box unless it is hidden.
const realRects = Element.prototype.getClientRects;
beforeAll(() => {
  Element.prototype.getClientRects = function() { return [{ width: 1, height: 1 }]; };
});
afterAll(() => {
  Element.prototype.getClientRects = realRects;
});

function focusName() {
  const el = document.activeElement;
  const row = el.closest('.search-result');
  if (row) return row.getAttribute('data-slug') + ':' + (el.classList.contains('search-result-show') ? 'show' : 'details');
  return el.id || el.className.split(' ')[0];
}

const ITEMS = [{ slug: 'a', name: 'Alpha' }, { slug: 'b', name: 'Beta' }, { slug: 'c', name: 'Gamma' }];

afterEach(() => {
  delete window.PaddelbuchMarkerRegistry;
  delete window.PaddelbuchSpotPopup;
  delete window.PaddelbuchFilterPanel;
});

describe('pure helpers', () => {
  const { membership, nextActive, tabOrder } = load();

  test('tabOrder moves the pane stops to just before the anchor, or changes nothing without one', () => {
    expect(tabOrder(['f', 'i', 'c', 't', 'z', 'X', 'r1', 'd1'], ['r1', 'd1', 'X'], 't'))
      .toEqual(['f', 'i', 'c', 'r1', 'd1', 'X', 't', 'z']);
    expect(tabOrder(['f', 'i', 'X', 'r1'], ['r1', 'X'], 'missing')).toEqual(['f', 'i', 'X', 'r1']);
    expect(tabOrder(['f', 't'], [], 't')).toEqual(['f', 't']);
  });

  test('membership keeps rank order, lists shown, counts hidden, skips missing and duplicates', () => {
    const state = { a: 'shown', b: 'hidden', c: 'missing', d: 'shown' };
    const res = membership([{ slug: 'd' }, { slug: 'a' }, { slug: 'b' }, { slug: 'c' }, { slug: 'a' }, null], (s) => state[s]);
    expect(res.listed.map((r) => r.slug)).toEqual(['d', 'a']);
    expect(res.hidden).toBe(1);
  });

  test('nextActive wraps down, goes back to the input from the first option, Home/End', () => {
    expect(nextActive(-1, 3, 'ArrowDown')).toBe(0);
    expect(nextActive(2, 3, 'ArrowDown')).toBe(0);
    expect(nextActive(0, 3, 'ArrowUp')).toBe(-1);
    expect(nextActive(-1, 3, 'ArrowUp')).toBe(2);
    expect(nextActive(1, 3, 'Home')).toBe(0);
    expect(nextActive(1, 3, 'End')).toBe(2);
    expect(nextActive(1, 3, 'a')).toBeNull();
    expect(nextActive(-1, 0, 'ArrowDown')).toBe(-1);
  });
});

describe('list, keyboard and pane', () => {
  test('the input stays a plain search field; the results are a list, not a listbox; hidden until results', () => {
    const { input, el, pane } = setup();
    pane.show(ITEMS);
    for (const attr of ['role', 'aria-autocomplete', 'aria-expanded', 'aria-controls', 'aria-activedescendant']) {
      expect(input.hasAttribute(attr)).toBe(false);
    }
    const list = el.querySelector('.search-results-list');
    expect(list.tagName).toBe('UL');
    expect(list.getAttribute('role')).toBe('list');
    expect(list.getAttribute('aria-label')).toBe('Suchergebnisse');
    expect(el.querySelectorAll('[role="listbox"], [role="option"], [role="none"]')).toHaveLength(0);
    pane.clear();
    expect(el.hidden).toBe(true);
  });

  test('show lists each result with type, name and two tab stops: show on map and details', () => {
    const { pane, el, map } = setup();
    pane.show(ITEMS);
    expect(el.hidden).toBe(false);
    expect(map.invalidateSize).toHaveBeenCalled();
    expect(el.querySelector('.search-results-count').textContent).toBe('3 Ergebnisse');
    const rows = el.querySelectorAll('li.search-result');
    expect(rows).toHaveLength(3);
    const name = rows[0].querySelector('.search-result-name');
    expect(name.textContent).toBe('Alpha');
    expect(rows[0].querySelector('.search-result-type').textContent).toBe('Ein- und Ausstieg');
    const show = rows[0].querySelector('button.search-result-show');
    expect(show.type).toBe('button');
    expect(show.textContent).toBe('Auf der Karte anzeigen');
    expect(show.tabIndex).toBe(0);
    expect(show.getAttribute('aria-describedby')).toBe(name.id);
    const link = rows[0].querySelector('a.search-result-details');
    expect(link.getAttribute('href')).toBe('/einstiegsorte/a/');
    expect(link.textContent).toBe('Weitere Details');
    expect(link.tabIndex).toBe(0);
    expect(link.hasAttribute('aria-hidden')).toBe(false);
    expect(link.getAttribute('aria-describedby')).toBe(name.id);
    expect(link.getAttribute('data-tinylytics-event')).toBe('search.details');
    expect(link.getAttribute('data-tinylytics-event-value')).toBe('a');
    // Nothing in the pane is taken out of the tab order.
    expect(el.querySelectorAll('[tabindex="-1"], [aria-hidden="true"]:not(svg)')).toHaveLength(0);
    expect(document.getElementById('spot-search-status').classList.contains('search-box-status--pane-open')).toBe(true);
  });

  test('English labels and details links', () => {
    document.body.innerHTML = '<input id="spot-search-input" type="search">' + renderPane('en');
    window.matchMedia = () => ({ matches: false });
    window.PaddelbuchMarkerRegistry = { get: (s) => ({ marker: { slug: s }, metadata: {} }) };
    const pane = load();
    pane.attach({ hasLayer: () => true, on: () => {}, invalidateSize: () => {} }, document.getElementById('spot-search-input'),
      { locale: 'en', strings: { resultsOne: '1 result', resultsMany: '{count} results' } });
    pane.show(ITEMS);
    const row = document.querySelector('.search-result');
    expect(row.querySelector('.search-result-show').textContent).toBe('Show on map');
    expect(row.querySelector('.search-result-details').textContent).toBe('More details');
    expect(row.querySelector('.search-result-details').getAttribute('href')).toBe('/en/einstiegsorte/a/');
  });

  test('results hidden by the filters are counted, not listed; the list follows the map', () => {
    jest.useFakeTimers();
    const { pane, el, onMap, handlers } = setup({ shown: ['a', 'c'], hidden: ['b'] });
    pane.show(ITEMS);
    expect(el.querySelectorAll('.search-result')).toHaveLength(2);
    expect(el.querySelector('.search-results-count').textContent).toBe('2 Ergebnisse');
    const note = el.querySelector('.search-results-hidden');
    expect(note.hidden).toBe(false);
    expect(note.textContent).toBe('1 weitere durch die Filter ausgeblendet');
    onMap.add('b');
    handlers['layeradd layerremove']();
    jest.advanceTimersByTime(200);
    expect(el.querySelectorAll('.search-result')).toHaveLength(3);
    expect(note.hidden).toBe(true);
    jest.useRealTimers();
  });

  test('a refresh keeps the focused action: the same element, or the same spot after a redraw', () => {
    jest.useFakeTimers();
    const { pane, el, onMap, handlers } = setup();
    pane.show(ITEMS);
    const link = el.querySelectorAll('.search-result-details')[1];
    link.focus();
    handlers['layeradd layerremove']();
    jest.advanceTimersByTime(200);
    expect(document.activeElement).toBe(link);
    onMap.delete('a');
    handlers['layeradd layerremove']();
    jest.advanceTimersByTime(200);
    expect(focusName()).toBe('b:details');
    jest.useRealTimers();
  });

  test('ArrowDown from the input focuses the first result; arrows, Home and End move between results; ArrowUp returns to the input', () => {
    const { pane, input } = setup();
    pane.show(ITEMS);
    input.focus();
    expect(key(input, pane, 'ArrowDown').handled).toBe(true);
    expect(focusName()).toBe('a:show');
    expect(press('ArrowDown').defaultPrevented).toBe(true);
    expect(focusName()).toBe('b:show');
    // From a details link too: arrows go to the next result's first action.
    document.querySelectorAll('.search-result-details')[1].focus();
    press('ArrowDown');
    expect(focusName()).toBe('c:show');
    press('ArrowDown');
    expect(focusName()).toBe('a:show');
    press('End');
    expect(focusName()).toBe('c:show');
    press('Home');
    expect(focusName()).toBe('a:show');
    press('ArrowUp');
    expect(document.activeElement).toBe(input);
    expect(key(input, pane, 'ArrowUp').handled).toBe(true);
    expect(focusName()).toBe('c:show');
    // Home and End in the input stay with the caret.
    input.focus();
    expect(key(input, pane, 'Home').handled).toBe(false);
  });

  test('Escape anywhere in the pane closes it and focuses the input; in the input, Escape closes it; once closed, Escape is left to the search box (which clears)', () => {
    const { pane, input, el } = setup();
    pane.show(ITEMS);
    el.querySelectorAll('.search-result-details')[2].focus();
    expect(press('Escape').defaultPrevented).toBe(true);
    expect(el.hidden).toBe(true);
    expect(document.activeElement).toBe(input);
    // ArrowDown reopens and focuses the first result.
    expect(key(input, pane, 'ArrowDown').handled).toBe(true);
    expect(el.hidden).toBe(false);
    expect(focusName()).toBe('a:show');
    input.focus();
    expect(key(input, pane, 'Escape').handled).toBe(true);
    expect(el.hidden).toBe(true);
    expect(key(input, pane, 'Escape').handled).toBe(false);
  });

  test('onClose runs for every close by the visitor (X, Escape in the pane, Escape in the input), never for a selection, clear() or the phone sheet', () => {
    const onClose = jest.fn();
    const { pane, input, el } = setup({ phone: true, onClose });
    window.PaddelbuchFilterPanel = {
      isExpanded: () => false,
      setExpanded: (v) => document.dispatchEvent(new CustomEvent('pbfilterpanel', { detail: { expanded: v } }))
    };
    pane.show(ITEMS);
    el.querySelector('.search-result-show').click();
    key(input, pane, 'Enter');
    window.PaddelbuchFilterPanel.setExpanded(true);
    window.PaddelbuchFilterPanel.setExpanded(false);
    expect(onClose).not.toHaveBeenCalled();
    el.querySelector('.search-results-close').click();
    expect(onClose).toHaveBeenCalledTimes(1);
    pane.show(ITEMS);
    el.querySelector('.search-result-details').focus();
    press('Escape');
    expect(onClose).toHaveBeenCalledTimes(2);
    pane.show(ITEMS);
    input.focus();
    expect(key(input, pane, 'Escape').handled).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(3);
    expect(document.activeElement).toBe(input);
    pane.show(ITEMS);
    pane.clear();
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  test('Enter in the input opens the first result; the show button opens its own', () => {
    const { pane, input, map, markers, el } = setup();
    pane.show(ITEMS);
    key(input, pane, 'Enter');
    expect(markers.a.marker.fire).toHaveBeenCalledWith('click', { latlng: { lat: 46, lng: 8 } });
    el.querySelectorAll('.search-result-show')[1].click();
    expect(map.setView).toHaveBeenCalled();
    expect(markers.b.marker.fire).toHaveBeenCalled();
  });

  test('a click on a name selects it; a click on the details link does not; the close button closes and focuses the input', () => {
    const { pane, input, el, markers } = setup();
    pane.show(ITEMS);
    el.querySelectorAll('.search-result-name')[2].click();
    expect(markers.c.marker.fire).toHaveBeenCalled();
    const link = el.querySelectorAll('.search-result-details')[0];
    link.addEventListener('click', (e) => e.preventDefault());
    link.click();
    expect(markers.a.marker.fire).not.toHaveBeenCalled();
    el.querySelector('.search-results-close').click();
    expect(el.hidden).toBe(true);
    expect(document.activeElement).toBe(input);
  });

  test('Tab order with the pane open: search box, every result action in order, the X, then the items list; Shift+Tab reverses', () => {
    const { pane } = setup();
    pane.show(ITEMS);
    // Steps the browser takes itself are not prevented; emulate them.
    const tab = (shiftKey) => {
      const e = press('Tab', { shiftKey });
      if (!e.defaultPrevented) {
        const all = [...document.querySelectorAll('a[href], button, input, [tabindex]')].filter((x) => x.tabIndex >= 0);
        all[all.indexOf(document.activeElement) + (shiftKey ? -1 : 1)].focus();
      }
      return focusName();
    };
    document.querySelector('.search-box-clear').focus();
    const forward = [];
    for (let i = 0; i < 8; i++) forward.push(tab(false));
    expect(forward).toEqual(['a:show', 'a:details', 'b:show', 'b:details', 'c:show', 'c:details',
      'search-results-close', 'markers-in-view-toggle']);
    const back = [];
    for (let i = 0; i < 8; i++) back.push(tab(true));
    expect(back).toEqual(['search-results-close', 'c:details', 'c:show', 'b:details', 'b:show', 'a:details', 'a:show',
      'search-box-clear']);
  });

  test('Tab order: the pane is not visited again after the map; the order goes round to the first stop', () => {
    const { pane } = setup();
    pane.show(ITEMS);
    document.querySelector('.zoom').focus();
    expect(press('Tab').defaultPrevented).toBe(true);
    expect(document.activeElement.className).toBe('skip-link');
  });

  test('Tab order is native while the pane is closed', () => {
    const { pane } = setup();
    pane.show(ITEMS);
    pane.clear();
    document.querySelector('.search-box-clear').focus();
    expect(press('Tab').defaultPrevented).toBe(false);
  });

  test('clear empties and closes, and moves focus out of the pane to the input', () => {
    const { pane, el, input } = setup();
    pane.show(ITEMS);
    el.querySelector('.search-result-show').focus();
    pane.clear();
    expect(el.hidden).toBe(true);
    expect(el.querySelectorAll('.search-result')).toHaveLength(0);
    expect(document.activeElement).toBe(input);
    expect(document.getElementById('spot-search-status').classList.contains('search-box-status--pane-open')).toBe(false);
  });

  test('phones: the filter sheet suspends the pane, and new results close the sheet', () => {
    const { pane, el } = setup({ phone: true });
    let sheet = false;
    window.PaddelbuchFilterPanel = {
      isExpanded: () => sheet,
      setExpanded: jest.fn((v) => {
        sheet = v;
        document.dispatchEvent(new CustomEvent('pbfilterpanel', { detail: { expanded: v } }));
      })
    };
    pane.show(ITEMS);
    window.PaddelbuchFilterPanel.setExpanded(true);
    expect(el.hidden).toBe(true);
    expect(el.classList.contains('is-suspended')).toBe(true);
    window.PaddelbuchFilterPanel.setExpanded(false);
    expect(el.hidden).toBe(false);
    window.PaddelbuchFilterPanel.setExpanded(true);
    pane.show(ITEMS);
    expect(sheet).toBe(false);
    expect(el.hidden).toBe(false);
  });

  test('phones: the home legend sheet (pbmapsheet) suspends the pane like the filter sheet', () => {
    const { pane, el } = setup({ phone: true });
    pane.show(ITEMS);
    document.dispatchEvent(new CustomEvent('pbmapsheet', { detail: { expanded: true } }));
    expect(el.hidden).toBe(true);
    expect(el.classList.contains('is-suspended')).toBe(true);
    // The filter sheet closing does not bring the pane back while the legend is open.
    document.dispatchEvent(new CustomEvent('pbfilterpanel', { detail: { expanded: false } }));
    expect(el.hidden).toBe(true);
    document.dispatchEvent(new CustomEvent('pbmapsheet', { detail: { expanded: false } }));
    expect(el.hidden).toBe(false);
  });

  test('wide screens: the filter panel does not suspend the pane', () => {
    const { pane, el } = setup({ phone: false });
    pane.show(ITEMS);
    document.dispatchEvent(new CustomEvent('pbfilterpanel', { detail: { expanded: true } }));
    expect(el.hidden).toBe(false);
  });
});

describe('templates', () => {
  test.each(['de', 'en'])('%s: every pane string exists', (loc) => {
    for (const k of ['search.results_label', 'search.results_close', 'search.hidden_by_filters', 'search.show_on_map', 'labels.more_details']) {
      expect(typeof t(loc, k)).toBe('string');
      expect(t(loc, k).trim()).not.toBe('');
    }
    expect(t(loc, 'search.hidden_by_filters')).toContain('%{count}');
  });

  test.each(['de', 'en'])('%s: the pane has no line on what is searched, only the count and the X in its header', (loc) => {
    document.body.innerHTML = renderPane(loc);
    const el = document.getElementById('search-results-pane');
    expect(el.querySelector('.search-results-scope')).toBeNull();
    expect(t(loc, 'search.scope')).toBeUndefined();
    expect(read('_includes/search-results-pane.html')).not.toContain('search.scope');
    const header = el.querySelector('.search-results-header');
    expect([...header.children].map((c) => c.className)).toEqual(['search-results-count', 'search-results-close']);
    expect(header.nextElementSibling.className).toBe('search-results-hidden');
    for (const old of ['Gesucht wird in Name', 'Searches spot names', 'Alle Suchw\u00f6rter', 'Every search word']) {
      expect(el.outerHTML).not.toContain(old);
    }
  });

  test.each([
    ['de', 'Suche schliessen und l\u00f6schen'],
    ['en', 'Close and clear search']
  ])('%s: the X is named for what it does, closing and clearing the search', (loc, label) => {
    expect(t(loc, 'search.results_close')).toBe(label);
    document.body.innerHTML = renderPane(loc);
    const x = document.querySelector('.search-results-close');
    expect(x.getAttribute('aria-label')).toBe(label);
    expect(x.getAttribute('title')).toBe(label);
  });

  test.each(['de', 'en'])('%s: the script fallbacks equal _i18n', (loc) => {
    const { DEFAULT_STRINGS } = load();
    expect(DEFAULT_STRINGS[loc]).toEqual({ showOnMap: t(loc, 'search.show_on_map'), details: t(loc, 'labels.more_details') });
  });

  test('the pane passes both action labels to the script', () => {
    const pane = read('_includes/search-results-pane.html');
    expect(pane).toContain('data-show-label="{% t search.show_on_map %}"');
    expect(pane).toContain('data-details-label="{% t labels.more_details %}"');
    expect(pane).not.toMatch(/role="(listbox|option)"/);
  });

  test('the home map renders the pane beside the map (search on) and loads the script before semantic-search.js', () => {
    const src = read('_includes/map-init.html');
    expect(src).toMatch(/<div class="home-map-layout">\s*<div id="\{\{ map_id \}\}" class="map"/);
    expect(src).toContain('{% if site.search_enabled %}{% include search-results-pane.html %}{% endif %}');
    expect(src.indexOf('/assets/js/search-results.js')).toBeLessThan(src.indexOf('/assets/js/semantic-search.js'));
    const pane = read('_includes/search-results-pane.html');
    expect(pane).not.toMatch(/style=|<script/);
    expect(pane).not.toContain('detail-close-btn');
  });
});
