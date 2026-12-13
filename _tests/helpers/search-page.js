/**
 * A home page search box and results pane wired together in jsdom, the way
 * home-map.js wires them: semantic-search.js builds the box with
 * createControl, which attaches search-results.js to it. The filter engine is
 * a stub that records the search dimension's selection; the map stub reports
 * every result's marker as on the map. Used by the clear-on-close tests.
 *
 * Call inside a jsdom test with fake timers.
 */

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const ROOT = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf-8');
const I18N = { de: yaml.load(read('_i18n/de.yml')) };
const t = (key) => key.split('.').reduce((o, k) => (o ? o[k] : undefined), I18N.de);

const CONFIG = {
  endpoint: 'https://search.example/search',
  apiKey: 'k',
  locale: 'de',
  debounceMs: 350,
  timeoutMs: 5000,
  minQueryLength: 2,
  limit: 500,
  fields: 'slim',
  contentVersion: 'cv1',
  dimensionKey: 'search',
  fitPadding: 40,
  fitMaxZoom: 12
};

const SLUGS = ['a', 'b', 'c'];

function renderPane() {
  return read('_includes/search-results-pane.html')
    .replace(/\{% comment %\}[\s\S]*?\{% endcomment %\}/, '')
    .replace(/\{% t ([\w.]+) %\}/g, (m, key) => t(key));
}

const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

// Leaflet, only as far as createControl uses it.
function leafletStub() {
  return {
    latLngBounds: () => ({ isValid: () => true }),
    Control: {
      extend(proto) {
        return function Control() {
          this.addTo = (map) => {
            this._container = proto.onAdd.call(this, map);
            map.getContainer().querySelector('.corner').appendChild(this._container);
            return this;
          };
          this.getContainer = () => this._container;
        };
      }
    },
    DomUtil: {
      create(tag, className) {
        const el = document.createElement(tag);
        el.className = className;
        return el;
      }
    },
    DomEvent: { disableClickPropagation() {}, disableScrollPropagation() {} }
  };
}

/**
 * @param {{phone?: boolean}} [opts]
 */
function setupSearchPage({ phone = false } = {}) {
  document.body.innerHTML = '<div id="map" tabindex="0"><div class="corner">'
    + '<button class="filter-panel-toggle">F</button></div>'
    + '<button class="markers-in-view-toggle">list</button></div>' + renderPane();
  window.sessionStorage.clear();

  const markers = {};
  SLUGS.forEach((slug) => {
    markers[slug] = {
      marker: { slug, getLatLng: () => ({ lat: 46, lng: 8 }), fire: jest.fn() },
      metadata: { slug, spotType_slug: 'einstieg-ausstieg' }
    };
  });
  window.PaddelbuchMarkerRegistry = { get: (s) => markers[s] || null };
  window.PaddelbuchSpotPopup = { getIconPath: () => '/i.svg', getSpotTypeName: () => 'Ein- und Ausstieg' };
  window.matchMedia = () => ({ matches: phone });

  const engine = {
    selection: undefined,
    setDimensionSelection: jest.fn((key, slugs) => { if (key === 'search') engine.selection = slugs; }),
    applyFilters: jest.fn()
  };
  window.PaddelbuchFilterEngine = engine;

  const dispatched = [];
  window.PaddelbuchTinylyticsBeacon = { dispatch: (n, v) => dispatched.push([n, v]) };
  global.PaddelbuchTinylyticsBeacon = window.PaddelbuchTinylyticsBeacon;

  let sheet = false;
  window.PaddelbuchFilterPanel = {
    isExpanded: () => sheet,
    setExpanded: (v) => {
      sheet = !!v;
      document.dispatchEvent(new CustomEvent('pbfilterpanel', { detail: { expanded: sheet } }));
    }
  };

  global.fetch = jest.fn(() => Promise.resolve({
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: () => Promise.resolve(SLUGS.map((s) => ({ slug: s, name: 'N ' + s, location: { lat: 46, lon: 8 }, score: 0.5 })))
  }));

  const map = {
    getContainer: () => document.getElementById('map'),
    on: jest.fn(),
    once: jest.fn(),
    fitBounds: jest.fn(),
    hasLayer: () => true,
    setView: jest.fn(),
    getZoom: () => 8,
    getCenter: () => ({ lat: 46.8, lng: 8.2 }),
    invalidateSize: jest.fn()
  };
  global.L = leafletStub();
  window.L = global.L;

  let search;
  let pane;
  let memory;
  jest.isolateModules(() => {
    pane = require(path.join(ROOT, 'assets/js/search-results.js'));
    search = require(path.join(ROOT, 'assets/js/semantic-search.js'));
    memory = require(path.join(ROOT, 'assets/js/home-view-memory.js'));
  });
  search._resetCachesForTest();
  search._setConfigForTest(Object.assign({}, CONFIG));
  search._setStringsForTest(search.I18N_DEFAULTS);
  search.createControl(map);
  memory._resetForTest();
  memory.wireHomePage(document, () => map, window.sessionStorage);

  const input = document.querySelector('.search-box-input');
  const el = document.getElementById('search-results-pane');

  async function type(text) {
    input.focus();
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    jest.advanceTimersByTime(CONFIG.debounceMs + 10);
    await flush();
    await flush();
  }

  function keydown(target, key) {
    const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    target.dispatchEvent(e);
    return e;
  }

  // What a visitor sees of the search, and what the map is filtered by.
  function state() {
    const notice = document.querySelector('.map-search-notice');
    return {
      value: input.value,
      selection: engine.selection === undefined ? null : engine.selection,
      status: document.getElementById('spot-search-status').textContent,
      noticeHidden: !notice || notice.hidden,
      paneHidden: el.hidden,
      rows: el.querySelectorAll('.search-result').length,
      clearHidden: document.querySelector('.search-box-clear').hidden
    };
  }

  function storedSearch() {
    const raw = window.sessionStorage.getItem('pbhomeview:v2:state');
    return raw ? JSON.parse(raw).search : undefined;
  }

  function cleanup() {
    memory._resetForTest();
    ['PaddelbuchMarkerRegistry', 'PaddelbuchSpotPopup', 'PaddelbuchFilterEngine', 'PaddelbuchFilterPanel',
      'PaddelbuchTinylyticsBeacon', 'PaddelbuchSearchResults', 'PaddelbuchSemanticSearch',
      'PaddelbuchHomeViewMemory'].forEach((k) => { delete window[k]; });
    delete global.PaddelbuchTinylyticsBeacon;
  }

  return { search, pane, memory, map, engine, markers, input, el, dispatched, type, keydown, state, storedSearch, cleanup, flush };
}

module.exports = { setupSearchPage, CONFIG, SLUGS, flush };
