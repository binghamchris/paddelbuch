/**
 * No-Matches Handling
 *
 * @jest-environment jsdom
 *
 * **Feature: semantic-search, Property: an empty result hides every marker and says so**
 * **Validates: Requirements 5.5, 5.6**
 *
 * The API now returns an empty array when nothing satisfies the query, rather
 * than a best-effort set. That creates a trap on the client: the filter engine
 * treats an EMPTY selection as "dimension inactive" and skips it, so passing the
 * empty result straight through would reveal EVERY spot -- the exact opposite of
 * "no matches found".
 *
 * These tests pin the distinction between the two empty-looking states:
 *   - search cleared      -> dimension inactive -> all markers visible
 *   - search found nothing -> dimension active  -> no markers visible
 */

var path = require('path');

var SemanticSearch = require(path.resolve(__dirname, '../../assets/js/semantic-search.js'));

function freshFilterEngine() {
  var engine;
  jest.isolateModules(function() {
    var mod = require('../../assets/js/filter-engine.js');
    engine = mod.PaddelbuchFilterEngine || (typeof window !== 'undefined'
      ? window.PaddelbuchFilterEngine
      : undefined);
  });
  return engine;
}

var SPOTS = [
  { slug: 'aare-thun', spotType_slug: 'einstieg-ausstieg', paddleCraftTypes: ['hardshell'] },
  { slug: 'zurichsee-nord', spotType_slug: 'rasthalte', paddleCraftTypes: ['hardshell'] },
  { slug: 'bielersee-sud', spotType_slug: 'nur-einstieg', paddleCraftTypes: ['hardshell'] }
];

function visibleCount(engine) {
  return SPOTS.filter(function(s) { return engine.evaluateMarker(s); }).length;
}

describe('An empty result set hides every marker', () => {
  var engine;

  beforeEach(() => {
    engine = freshFilterEngine();
    engine.init([SemanticSearch.getDimensionConfig()], { fake: 'map' });
  });

  test('a cleared search leaves every marker visible', () => {
    engine.setDimensionSelection('search', null);
    expect(visibleCount(engine)).toBe(SPOTS.length);
  });

  test('a search that matched nothing hides every marker', () => {
    // This is what the module does on an empty API response.
    engine.setDimensionSelection('search', [SemanticSearch.NO_MATCH_SENTINEL]);
    expect(visibleCount(engine)).toBe(0);
  });

  test('the naive approach would have revealed everything', () => {
    // Documents the trap: passing the empty array straight through deactivates
    // the dimension, so all three markers come back.
    engine.setDimensionSelection('search', []);
    expect(visibleCount(engine)).toBe(SPOTS.length);
  });

  test('the sentinel cannot collide with a real slug', () => {
    var sentinel = SemanticSearch.NO_MATCH_SENTINEL;
    expect(sentinel).toEqual(expect.stringContaining('\u0000'));
    SPOTS.forEach(function(s) {
      expect(s.slug).not.toEqual(sentinel);
      expect(/^[a-z0-9-]+$/.test(s.slug)).toBe(true);
    });
  });

  test('a real match set still shows exactly those markers', () => {
    engine.setDimensionSelection('search', ['aare-thun', 'bielersee-sud']);
    expect(visibleCount(engine)).toBe(2);
    expect(engine.evaluateMarker(SPOTS[1])).toBe(false);
  });

  test('recovering from no-matches restores the markers', () => {
    engine.setDimensionSelection('search', [SemanticSearch.NO_MATCH_SENTINEL]);
    expect(visibleCount(engine)).toBe(0);
    engine.setDimensionSelection('search', null);
    expect(visibleCount(engine)).toBe(SPOTS.length);
  });
});

describe('The notice button type treatment', () => {
  // The compiled stylesheet, so these assert what the browser actually receives
  // rather than what the SCSS source appears to say.
  const fs = require('fs');
  const path = require('path');
  const css = fs.readFileSync(
    path.join(__dirname, '..', 'fixtures', 'application.baseline.css'), 'utf-8');

  function rule(selector) {
    const m = css.match(new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\{([^}]*)\\}'));
    return m ? m[1] : null;
  }

  test('the clear button inherits its family rather than declaring its own', () => {
    const declarations = rule('.map-search-notice-clear');
    expect(declarations).not.toBeNull();
    expect(declarations).toContain('font:inherit');
    expect(declarations).not.toMatch(/font-family:/);
  });

  test('it is not bold, matching every other button on the site', () => {
    // It was font-weight: 700, which made it the only bold button in the UI.
    expect(rule('.map-search-notice-clear')).not.toMatch(/font-weight:(700|bold)/);
    expect(rule('.popup-btn')).not.toMatch(/font-weight:(700|bold)/);
  });

  test('its size ratio matches the popup button', () => {
    expect(rule('.map-search-notice-clear')).toMatch(/font-size:\.9em/);
    expect(rule('.popup-btn')).toMatch(/font-size:\.9em/);
  });

  test('the popup button still sets no family of its own, so both inherit', () => {
    // If this ever changes, the two buttons stop matching and this suite should
    // be revisited rather than the assertion above being relaxed.
    expect(rule('.popup-btn')).not.toMatch(/font-family:/);
  });

  test('the title stays bold, so the hierarchy inside the notice is preserved', () => {
    expect(rule('.map-search-notice-title')).toMatch(/font-weight:700/);
  });
});

describe('The central map notice', () => {
  var mapContainer;
  var fakeMap;

  beforeEach(() => {
    document.body.innerHTML = '<div id="map"></div><div id="host"></div>';
    mapContainer = document.getElementById('map');
    fakeMap = { getContainer: function() { return mapContainer; }, on: function() {} };

    SemanticSearch._setConfigForTest({
      endpoint: 'https://api.example.com/prod/search',
      apiKey: 'k',
      locale: 'de',
      limit: 500,
      minScore: null,
      fields: 'slim',
      minQueryLength: 2,
      debounceMs: 350,
      dimensionKey: 'search',
      fitPadding: 40,
      fitMaxZoom: 12
    });
    SemanticSearch._setStringsForTest(SemanticSearch.I18N_DEFAULTS);
    SemanticSearch.init(null, document.getElementById('host'));
    SemanticSearch._buildNoticeForTest(fakeMap);
  });

  test('the notice is built inside the map container, not the search control', () => {
    var notice = mapContainer.querySelector('.map-search-notice');
    expect(notice).not.toBeNull();
    expect(document.getElementById('host').querySelector('.map-search-notice')).toBeNull();
  });

  test('without Leaflet controls it is a direct child of the map container, outside any pane', () => {
    var notice = mapContainer.querySelector('.map-search-notice');
    expect(notice.parentElement).toBe(mapContainer);
  });

  test('it is hidden until there is something to say', () => {
    expect(mapContainer.querySelector('.map-search-notice').hidden).toBe(true);
  });

  test('showing it reveals a title and a next step', () => {
    SemanticSearch._showNoticeForTest('Nothing found', 'Try another word.');
    var notice = mapContainer.querySelector('.map-search-notice');
    expect(notice.hidden).toBe(false);
    expect(notice.querySelector('.map-search-notice-title').textContent).toBe('Nothing found');
    expect(notice.querySelector('.map-search-notice-hint').textContent).toBe('Try another word.');
  });

  test('the hint tells the user what to do next, not just what went wrong', () => {
    // The requirement is actionable guidance, so the default must mention a
    // recovery path rather than only reporting the failure.
    var hint = SemanticSearch.I18N_DEFAULTS.noResultsHint.toLowerCase();
    expect(hint.length).toBeGreaterThan(30);
    expect(/loesch|clear|anderen|different|weniger|fewer/.test(hint)).toBe(true);
  });

  test('it offers a clear-search button', () => {
    var button = mapContainer.querySelector('button.map-search-notice-clear');
    expect(button).not.toBeNull();
    expect(button.getAttribute('type')).toBe('button');
    expect(button.textContent).toBeTruthy();
  });

  test('the clear button empties the input and hides the notice', () => {
    var input = document.querySelector('.search-box-input');
    input.value = 'zzzznotaword';
    SemanticSearch._showNoticeForTest('Nothing found', 'Try another word.');

    mapContainer.querySelector('button.map-search-notice-clear').click();

    expect(input.value).toBe('');
    expect(mapContainer.querySelector('.map-search-notice').hidden).toBe(true);
  });

  test('hiding it again works', () => {
    SemanticSearch._showNoticeForTest('x', 'y');
    SemanticSearch._hideNoticeForTest();
    expect(mapContainer.querySelector('.map-search-notice').hidden).toBe(true);
  });

  test('it is announced once, as a live region', () => {
    var inner = mapContainer.querySelector('.map-search-notice-inner');
    expect(inner.getAttribute('role')).toBe('status');
    expect(inner.getAttribute('aria-live')).toBe('polite');
  });

  test('it uses no inline styles, which the CSP would drop', () => {
    expect(mapContainer.innerHTML).not.toMatch(/style=/);
  });

  test('building twice does not duplicate the notice', () => {
    SemanticSearch._buildNoticeForTest(fakeMap);
    expect(mapContainer.querySelectorAll('.map-search-notice').length).toBe(1);
  });

  test('a map without a container is handled without throwing', () => {
    expect(function() {
      SemanticSearch._buildNoticeForTest({ getContainer: function() { return null; } });
    }).not.toThrow();
    expect(function() {
      SemanticSearch._buildNoticeForTest(null);
    }).not.toThrow();
  });
});

describe('The no-matches message', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="host"></div>';
    SemanticSearch._setConfigForTest({
      endpoint: 'https://api.example.com/prod/search',
      apiKey: 'k',
      locale: 'de',
      limit: 500,
      minScore: null,
      fields: 'slim',
      minQueryLength: 2,
      debounceMs: 350,
      dimensionKey: 'search',
      fitPadding: 40,
      fitMaxZoom: 12
    });
    SemanticSearch._setStringsForTest(SemanticSearch.I18N_DEFAULTS);
    SemanticSearch.init(null, document.getElementById('host'));
  });

  test('a localised no-results string exists to display', () => {
    expect(SemanticSearch.I18N_DEFAULTS.noResults).toBeTruthy();
  });

  test('zero results formats as the no-results message, not "0 results"', () => {
    expect(SemanticSearch._formatCount(0)).toBe(SemanticSearch.I18N_DEFAULTS.noResults);
  });

  test('the status region is a live region so the message is announced', () => {
    var status = document.querySelector('.search-box-status');
    expect(status.getAttribute('role')).toBe('status');
    expect(status.getAttribute('aria-live')).toBe('polite');
  });
});

describe('The central map notice in the tab order', () => {
  // A real Leaflet map with the home map's controls: filter button and search
  // box top-left, zoom and attribution bottom-right, the markers-in-view list.
  var L, map;

  function focusables() {
    var sel = 'a[href], button, input, select, textarea, [tabindex]';
    return Array.prototype.filter.call(map.getContainer().querySelectorAll(sel), function(el) {
      if (el.getAttribute('tabindex') === '-1' || el.disabled) return false;
      for (var n = el; n && n !== document; n = n.parentNode) {
        if (n.hidden) return false;
      }
      return true;
    }).map(function(el) {
      return el.id || el.className.split(' ')[0] || el.tagName.toLowerCase();
    });
  }

  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = '<div id="map"></div>';
    L = window.L = require('leaflet');
    require('../../assets/js/map-a11y.js');
    var miv = require('../../assets/js/markers-in-view.js');
    var search = require('../../assets/js/semantic-search.js');
    map = L.map('map').setView([46.8, 8.2], 9);
    map.zoomControl.setPosition('bottomright');
    window.PaddelbuchMapA11y.moveControlsFirst(map);
    miv.attach(map);
    var Filter = L.Control.extend({
      options: { position: 'topleft' },
      onAdd: function() {
        var d = L.DomUtil.create('div', 'leaflet-control');
        d.innerHTML = '<button type="button" class="filter-panel-toggle">F</button>';
        return d;
      }
    });
    new Filter().addTo(map);
    search._setConfigForTest({
      endpoint: 'https://api.example.com/prod/search', apiKey: 'k', locale: 'de', limit: 500,
      minScore: null, fields: 'slim', minQueryLength: 2, debounceMs: 350, dimensionKey: 'search',
      fitPadding: 40, fitMaxZoom: 12
    });
    search._setStringsForTest(search.I18N_DEFAULTS);
    search.createControl(map);
  });

  afterEach(() => { map.remove(); });

  function typeQuery(text) {
    var input = document.getElementById('spot-search-input');
    input.value = text;
    input.dispatchEvent(new Event('input'));
  }

  test('shown: filter, search input, clear button, the notice button, then the spots list', () => {
    var search = require('../../assets/js/semantic-search.js');
    typeQuery('zzzz');
    search._showNoticeForTest('Nichts gefunden', 'Anderes Wort versuchen.');
    var order = focusables();
    expect(order.slice(0, 5)).toEqual(['filter-panel-toggle', 'spot-search-input', 'search-box-clear',
      'map-search-notice-clear', 'markers-in-view-toggle']);
    // zoom and attribution after the list
    expect(order.indexOf('leaflet-control-zoom-in')).toBeGreaterThan(4);
  });

  test('hidden: the notice is not in the tab order', () => {
    var search = require('../../assets/js/semantic-search.js');
    typeQuery('zzzz');
    search._showNoticeForTest('x', 'y');
    search._hideNoticeForTest();
    expect(focusables().slice(0, 4)).toEqual(['filter-panel-toggle', 'spot-search-input', 'search-box-clear',
      'markers-in-view-toggle']);
    expect(focusables()).not.toContain('map-search-notice-clear');
  });

  test('the notice sits outside the panes, in the control container after the top-left corner', () => {
    var notice = map.getContainer().querySelector('.map-search-notice');
    expect(notice.parentNode).toBe(map._controlContainer);
    expect(notice.previousSibling).toBe(map._controlCorners.topleft);
    expect(notice.nextSibling.classList.contains('markers-in-view')).toBe(true);
    expect(notice.querySelector('.map-search-notice-inner').getAttribute('role')).toBe('status');
  });
});

