/**
 * @jest-environment jsdom
 *
 * Search results pane (search-results.js, UX C08): combobox and listbox
 * wiring, keyboard, selection, membership from the map, and the phone rule
 * shared with the filter sheet.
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

function setup({ shown = ['a', 'b', 'c'], hidden = [], phone = false } = {}) {
  document.body.innerHTML = '<input id="spot-search-input" type="search"><p id="spot-search-status">3 Ergebnisse</p>' + renderPane('de');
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
    invalidateSize: jest.fn()
  };
  const pane = load();
  const input = document.getElementById('spot-search-input');
  pane.attach(map, input, { locale: 'de', strings: { resultsOne: '1 Ergebnis', resultsMany: '{count} Ergebnisse' } });
  return { pane, input, map, markers, onMap, handlers, el: document.getElementById('search-results-pane') };
}

function key(input, pane, k) {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
  return { handled: pane.handleKeydown(e), event: e };
}

const ITEMS = [{ slug: 'a', name: 'Alpha' }, { slug: 'b', name: 'Beta' }, { slug: 'c', name: 'Gamma' }];

afterEach(() => {
  delete window.PaddelbuchMarkerRegistry;
  delete window.PaddelbuchSpotPopup;
  delete window.PaddelbuchFilterPanel;
});

describe('pure helpers', () => {
  const { membership, nextActive } = load();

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

describe('combobox and pane', () => {
  test('the input becomes a combobox controlling the listbox; hidden until results', () => {
    const { input, el } = setup();
    expect(input.getAttribute('role')).toBe('combobox');
    expect(input.getAttribute('aria-autocomplete')).toBe('list');
    expect(input.getAttribute('aria-expanded')).toBe('false');
    const list = document.getElementById(input.getAttribute('aria-controls'));
    expect(list.getAttribute('role')).toBe('listbox');
    expect(list.getAttribute('aria-label')).toBe('Suchergebnisse');
    expect(el.hidden).toBe(true);
  });

  test('show lists the results with name, type and a details link, and a legible count', () => {
    const { pane, input, el, map } = setup();
    pane.show(ITEMS);
    expect(el.hidden).toBe(false);
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(map.invalidateSize).toHaveBeenCalled();
    expect(el.querySelector('.search-results-count').textContent).toBe('3 Ergebnisse');
    expect(el.querySelector('.search-results-scope').textContent).toBe(t('de', 'search.scope'));
    const options = el.querySelectorAll('[role="option"]');
    expect(options).toHaveLength(3);
    expect(options[0].querySelector('.search-result-name').textContent).toBe('Alpha');
    expect(options[0].querySelector('.search-result-type').textContent).toBe('Ein- und Ausstieg');
    // The link sits beside the option, not inside it (nested-interactive).
    expect(options[0].querySelector('a')).toBeNull();
    const row = options[0].parentElement;
    expect(row.getAttribute('role')).toBe('none');
    const link = row.querySelector('a.search-result-details');
    expect(link.getAttribute('href')).toBe('/einstiegsorte/a/');
    expect(link.tabIndex).toBe(-1);
    expect(link.getAttribute('aria-hidden')).toBe('true');
    expect(link.textContent).toBe('Weitere Details');
    expect(document.getElementById('spot-search-status').classList.contains('search-box-status--pane-open')).toBe(true);
  });

  test('results hidden by the filters are counted, not listed; the list follows the map', () => {
    jest.useFakeTimers();
    const { pane, el, onMap, handlers } = setup({ shown: ['a', 'c'], hidden: ['b'] });
    pane.show(ITEMS);
    expect(el.querySelectorAll('[role="option"]')).toHaveLength(2);
    expect(el.querySelector('.search-results-count').textContent).toBe('2 Ergebnisse');
    const note = el.querySelector('.search-results-hidden');
    expect(note.hidden).toBe(false);
    expect(note.textContent).toBe('1 weitere durch die Filter ausgeblendet');
    onMap.add('b');
    handlers['layeradd layerremove']();
    jest.advanceTimersByTime(200);
    expect(el.querySelectorAll('[role="option"]')).toHaveLength(3);
    expect(note.hidden).toBe(true);
    jest.useRealTimers();
  });

  test('arrows move aria-activedescendant, Enter selects, Escape closes and keeps the search', () => {
    const { pane, input, el, map, markers } = setup();
    pane.show(ITEMS);
    expect(key(input, pane, 'ArrowDown').handled).toBe(true);
    expect(input.getAttribute('aria-activedescendant')).toBe('search-result-0');
    key(input, pane, 'ArrowDown');
    const active = document.getElementById(input.getAttribute('aria-activedescendant'));
    expect(active.getAttribute('aria-selected')).toBe('true');
    expect(active.parentElement.getAttribute('data-slug')).toBe('b');
    key(input, pane, 'ArrowUp');
    key(input, pane, 'ArrowUp');
    expect(input.hasAttribute('aria-activedescendant')).toBe(false);
    key(input, pane, 'ArrowDown');
    key(input, pane, 'ArrowDown');
    expect(key(input, pane, 'Enter').handled).toBe(true);
    expect(map.setView).toHaveBeenCalled();
    expect(markers.b.marker.fire).toHaveBeenCalledWith('click', { latlng: { lat: 46, lng: 8 } });

    const esc = key(input, pane, 'Escape');
    expect(esc.handled).toBe(true);
    expect(el.hidden).toBe(true);
    expect(input.getAttribute('aria-expanded')).toBe('false');
    // A second Escape is left to the search box (which clears the search).
    expect(key(input, pane, 'Escape').handled).toBe(false);
    // ArrowDown reopens.
    expect(key(input, pane, 'ArrowDown').handled).toBe(true);
    expect(el.hidden).toBe(false);
  });

  test('Enter with no active option selects the first result', () => {
    const { pane, input, markers } = setup();
    pane.show(ITEMS);
    key(input, pane, 'Enter');
    expect(markers.a.marker.fire).toHaveBeenCalled();
  });

  test('a click on an option selects it; the close button closes and focuses the input', () => {
    const { pane, input, el, markers } = setup();
    pane.show(ITEMS);
    el.querySelectorAll('[role="option"]')[2].querySelector('.search-result-name').click();
    expect(markers.c.marker.fire).toHaveBeenCalled();
    el.querySelector('.search-results-close').click();
    expect(el.hidden).toBe(true);
    expect(document.activeElement).toBe(input);
  });

  test('clear empties and closes', () => {
    const { pane, el, input } = setup();
    pane.show(ITEMS);
    pane.clear();
    expect(el.hidden).toBe(true);
    expect(el.querySelectorAll('[role="option"]')).toHaveLength(0);
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(document.getElementById('spot-search-status').classList.contains('search-box-status--pane-open')).toBe(false);
  });

  test('phones: the filter sheet suspends the pane, and new results close the sheet', () => {
    const { pane, el, input } = setup({ phone: true });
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
    expect(input.getAttribute('aria-expanded')).toBe('false');
    window.PaddelbuchFilterPanel.setExpanded(false);
    expect(el.hidden).toBe(false);
    window.PaddelbuchFilterPanel.setExpanded(true);
    pane.show(ITEMS);
    expect(sheet).toBe(false);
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
    for (const k of ['search.results_label', 'search.results_close', 'search.scope', 'search.hidden_by_filters', 'labels.more_details']) {
      expect(typeof t(loc, k)).toBe('string');
      expect(t(loc, k).trim()).not.toBe('');
    }
    expect(t(loc, 'search.hidden_by_filters')).toContain('%{count}');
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
