/**
 * Home View Memory Module
 *
 * Keeps the home map's state for the life of the browser tab, so a reload,
 * the browser's Back button and a details page's close button (X) return the
 * visitor to the map as they left it (UX C11, C12; the X first came with the
 * detail-close-button spec). The state is:
 *   - the map's centre and zoom,
 *   - the filter selections (the options switched off, per dimension),
 *   - the layer toggles,
 *   - the search term (re-run on return, from the search cache when it can),
 *   - the open popup, if any (by its layer's accessible name and position).
 *
 * Privacy contract (Swiss data protection; the user rule for this site):
 *   - The state is kept ONLY in this tab's sessionStorage. It is never put in
 *     a URL (path, query or hash), history state, a cookie, localStorage or
 *     any other storage, never sent over the network, and never written to
 *     the console.
 *   - This module has no analytics code, and nothing it restores is reported
 *     to analytics (the search is re-applied without a search.query event).
 *   - A source-guard test fails if this file starts using any API that could
 *     move the state off the device, and a property test drives the whole
 *     round trip and checks that nothing leaks.
 *
 * When it restores:
 *   - after a reload or a Back / Forward to the home page (the Navigation
 *     Timing API's navigation type: 'reload' or 'back_forward');
 *   - after a plain click on a details page's close button, which sets a
 *     one-time restore marker (the X is a plain link, so the load itself is
 *     a normal navigation).
 * A plain navigation to the home page (the logo, a typed address, the
 * language switch) starts at the default view, as before; the stored state
 * is then replaced by the new page's state.
 *
 * Saving: the whole state is written on map moves, popup open and close,
 * filter and layer changes, search input, a click on a details link, and
 * when the page is hidden or left (pagehide, visibilitychange). Nothing is
 * saved while a restore is still being applied.
 *
 * Every public function catches its own exceptions: blocked, full or tampered
 * storage degrades to "no restore", never to an error on the page.
 */

(function(global) {
  'use strict';

  // The schema version lives in the key. v1 held the view only; v2 holds the
  // whole state. Old keys are removed on load (cleanupLegacy) and never read.
  var STORAGE_PREFIX = 'pbhomeview';
  var STORAGE_SCHEMA = 'v2';
  var STATE_KEY = STORAGE_PREFIX + ':' + STORAGE_SCHEMA + ':state';
  var RESTORE_KEY = STORAGE_PREFIX + ':' + STORAGE_SCHEMA + ':restore';
  var RESTORE_VALUE = '1';
  var LEGACY_KEYS = ['pbhomeview:v1:view', 'pbhomeview:v1:restore'];

  var MAX_SEARCH_LENGTH = 500;
  var MAX_LABEL_LENGTH = 300;
  var MAX_SLUGS = 200;
  var SAVE_DELAY_MS = 250;
  var RESTORE_TIMEOUT_MS = 15000;

  // Paths of the four details collections, German at the root and English under /en.
  var DETAILS_PATH = /^(\/en)?\/(einstiegsorte|gewaesser|hindernisse|gewaesserereignisse)\/[^\/]+\/?$/;

  var VIEW_KEYS = ['lat', 'lng', 'zoom'];
  var WIRED_FLAG = '_pbHomeViewWired';

  // The validated state of the last consumeRestore, applied in steps as the
  // page's controls and data become ready.
  var pending = null;
  // True while a restore is being applied: saving is paused, so the half
  // restored page cannot overwrite the state it is restoring.
  var restoring = false;
  var saveTimer = null;

  /**
   * Returns this tab's sessionStorage, or null when it is absent or blocked.
   * Merely reading window.sessionStorage throws a SecurityError when the
   * visitor has blocked site data, so the access itself is guarded.
   *
   * @returns {Storage|null}
   */
  function getStorage() {
    try {
      if (typeof window === 'undefined' || !window) return null;
      return window.sessionStorage || null;
    } catch (e) {
      return null;
    }
  }

  function resolveStorage(storage) {
    return storage === undefined ? getStorage() : storage;
  }

  function isFiniteNumber(value) {
    return typeof value === 'number' && isFinite(value);
  }

  function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function has(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  /**
   * Rounds to 5 decimal places (about 1 m): no visible change to the view,
   * and no more precision stored than the feature needs.
   */
  function round5(value) {
    return Math.round(value * 1e5) / 1e5;
  }

  /**
   * @returns {{lat: number, lng: number, zoom: number}}
   */
  function serialiseView(lat, lng, zoom) {
    return { lat: round5(lat), lng: round5(lng), zoom: zoom };
  }

  /**
   * Reads the stored state record, or null.
   *
   * @param {Storage|null} [storage]
   * @returns {Object|null}
   */
  function readState(storage) {
    try {
      var store = resolveStorage(storage);
      if (!store) return null;
      var raw = store.getItem(STATE_KEY);
      if (typeof raw !== 'string') return null;
      var parsed = JSON.parse(raw);
      return isPlainObject(parsed) ? parsed : null;
    } catch (e) {
      return null;
    }
  }

  /**
   * Merges `patch` into the stored state record.
   *
   * @param {Object} patch
   * @param {Storage|null} [storage]
   * @returns {boolean} true when written
   */
  function writeState(patch, storage) {
    try {
      var store = resolveStorage(storage);
      if (!store || !isPlainObject(patch)) return false;
      var current = readState(store) || {};
      var next = {};
      var k;
      for (k in current) if (has(current, k)) next[k] = current[k];
      for (k in patch) if (has(patch, k)) next[k] = patch[k];
      store.setItem(STATE_KEY, JSON.stringify(next));
      return true;
    } catch (e) {
      return false;
    }
  }

  /**
   * Saves the map's current centre and zoom.
   *
   * @param {L.Map} map
   * @param {Storage|null} [storage]
   * @returns {boolean} true when the record was written
   */
  function saveView(map, storage) {
    try {
      if (!map) return false;
      var center = map.getCenter();
      return writeState({ view: serialiseView(center.lat, center.lng, map.getZoom()) }, storage);
    } catch (e) {
      return false;
    }
  }

  /**
   * Reads the validation limits from the home page's map config, so bounds and
   * zoom range have a single source of truth (_includes/map-init.html).
   *
   * @param {Object} config - parsed #map-config
   * @returns {Object|null} { south, west, north, east, minZoom, maxZoom }
   */
  function limitsFromConfig(config) {
    try {
      if (!config || !Array.isArray(config.maxBounds) || config.maxBounds.length !== 2) {
        return null;
      }
      var sw = config.maxBounds[0];
      var ne = config.maxBounds[1];
      if (!Array.isArray(sw) || !Array.isArray(ne) || sw.length !== 2 || ne.length !== 2) {
        return null;
      }
      var limits = {
        south: sw[0],
        west: sw[1],
        north: ne[0],
        east: ne[1],
        minZoom: config.minZoom,
        maxZoom: config.maxZoom
      };
      for (var key in limits) {
        if (has(limits, key) && !isFiniteNumber(limits[key])) {
          return null;
        }
      }
      return limits;
    } catch (e) {
      return null;
    }
  }

  function inBounds(lat, lng, limits) {
    return lat >= limits.south && lat <= limits.north && lng >= limits.west && lng <= limits.east;
  }

  /**
   * True only for a plain object with exactly the keys lat, lng and zoom, all
   * finite numbers, inside the home map's bounds and zoom range (inclusive).
   *
   * @param {*} record
   * @param {Object|null} limits - from limitsFromConfig
   * @returns {boolean}
   */
  function isValidView(record, limits) {
    if (!limits) return false;
    if (!isPlainObject(record)) return false;

    var keys = Object.keys(record).sort();
    if (keys.length !== VIEW_KEYS.length) return false;
    for (var i = 0; i < VIEW_KEYS.length; i++) {
      if (keys[i] !== VIEW_KEYS[i]) return false;
    }

    var lat = record.lat;
    var lng = record.lng;
    var zoom = record.zoom;
    if (!isFiniteNumber(lat) || !isFiniteNumber(lng) || !isFiniteNumber(zoom)) return false;
    if (!inBounds(lat, lng, limits)) return false;
    if (zoom < limits.minZoom || zoom > limits.maxZoom) return false;
    return true;
  }

  function isSlug(value) {
    return typeof value === 'string' && value.length > 0 && value.length <= 200;
  }

  /**
   * Keeps only the parts of a stored record that are well formed; a bad part
   * is dropped on its own, so a bad view does not cost the filters. What is
   * well formed here is only the shape: which filters and layers exist is
   * checked against the page itself when they are applied.
   *
   * @param {*} raw - the parsed record
   * @param {Object|null} limits - from limitsFromConfig
   * @returns {{view: Object|null, off: Object, layers: Object, search: string,
   *            popup: Object|null}|null}
   */
  function sanitiseState(raw, limits) {
    if (!isPlainObject(raw)) return null;
    var state = { view: null, off: {}, layers: {}, search: '', popup: null };

    if (isValidView(raw.view, limits)) {
      state.view = { lat: raw.view.lat, lng: raw.view.lng, zoom: raw.view.zoom };
    }
    if (isPlainObject(raw.off)) {
      for (var dim in raw.off) {
        if (!has(raw.off, dim) || !isSlug(dim) || !Array.isArray(raw.off[dim])) continue;
        var slugs = raw.off[dim].filter(isSlug).slice(0, MAX_SLUGS);
        if (slugs.length) state.off[dim] = slugs;
      }
    }
    if (isPlainObject(raw.layers)) {
      for (var layer in raw.layers) {
        if (has(raw.layers, layer) && isSlug(layer) && typeof raw.layers[layer] === 'boolean') {
          state.layers[layer] = raw.layers[layer];
        }
      }
    }
    if (typeof raw.search === 'string') {
      state.search = raw.search.slice(0, MAX_SEARCH_LENGTH);
    }
    var p = raw.popup;
    if (isPlainObject(p) && typeof p.label === 'string' && p.label.length > 0 &&
        p.label.length <= MAX_LABEL_LENGTH && isFiniteNumber(p.lat) && isFiniteNumber(p.lng) &&
        limits && inBounds(p.lat, p.lng, limits)) {
      state.popup = { label: p.label, lat: p.lat, lng: p.lng };
    }
    return state;
  }

  /**
   * How this page was reached: 'navigate', 'reload', 'back_forward' or
   * 'prerender', from the Navigation Timing API; 'navigate' when unknown.
   *
   * @returns {string}
   */
  function navigationType() {
    try {
      var perf = global.performance;
      if (perf && typeof perf.getEntriesByType === 'function') {
        var entries = perf.getEntriesByType('navigation');
        if (entries && entries[0] && typeof entries[0].type === 'string') return entries[0].type;
      }
    } catch (e) {
      // Fall through to the default.
    }
    return 'navigate';
  }

  /**
   * Removes the keys of older schema versions.
   *
   * @param {Storage|null} [storage]
   */
  function cleanupLegacy(storage) {
    try {
      var store = resolveStorage(storage);
      if (!store) return;
      for (var i = 0; i < LEGACY_KEYS.length; i++) store.removeItem(LEGACY_KEYS[i]);
    } catch (e) {
      // Nothing more can be done; the old keys are never read.
    }
  }

  /**
   * Sets the one-time restore marker. Called by the close button.
   *
   * @param {Storage|null} [storage]
   * @returns {boolean} true when the marker was written
   */
  function requestRestore(storage) {
    try {
      var store = resolveStorage(storage);
      if (!store) return false;
      store.setItem(RESTORE_KEY, RESTORE_VALUE);
      return true;
    } catch (e) {
      return false;
    }
  }

  /**
   * Called on every home page load. Removes older schema keys and always
   * removes the restore marker. When the marker was set, or the page was
   * reloaded or reached with Back / Forward, it keeps the validated state for
   * the later steps (pendingState) and returns its view for creating the map.
   * The record itself is kept.
   *
   * @param {Object|null} limits - from limitsFromConfig
   * @param {Storage|null} [storage]
   * @param {string} [navType] - defaults to navigationType()
   * @returns {{center: number[], zoom: number}|null} the view to start at
   */
  function consumeRestore(limits, storage, navType) {
    pending = null;
    try {
      var store = resolveStorage(storage);
      if (!store) return null;
      cleanupLegacy(store);

      var marker = null;
      try {
        marker = store.getItem(RESTORE_KEY);
      } catch (e) {
        marker = null;
      }
      try {
        store.removeItem(RESTORE_KEY);
      } catch (e) {
        // Nothing more can be done; the checks below still decide.
      }
      var type = navType === undefined ? navigationType() : navType;
      if (marker !== RESTORE_VALUE && type !== 'reload' && type !== 'back_forward') return null;

      var state = sanitiseState(readState(store), limits);
      if (!state) return null;
      pending = state;
      return state.view ? { center: [state.view.lat, state.view.lng], zoom: state.view.zoom } : null;
    } catch (e) {
      pending = null;
      return null;
    }
  }

  /**
   * The state the last consumeRestore decided to restore, or null.
   *
   * @returns {Object|null}
   */
  function pendingState() {
    return pending;
  }

  /**
   * @param {HTMLAnchorElement} anchor
   * @param {string} origin - the page's own origin
   * @returns {boolean} true for a same-origin link to a details page
   */
  function isDetailsLink(anchor, origin) {
    try {
      if (!anchor || !origin || anchor.origin !== origin) return false;
      return DETAILS_PATH.test(anchor.pathname);
    } catch (e) {
      return false;
    }
  }

  /**
   * A primary-button click with no modifier key: the visitor is following the
   * link in this tab. Keyboard activation (Enter) produces the same event.
   *
   * @param {MouseEvent} event
   * @returns {boolean}
   */
  function isUnmodifiedPrimaryClick(event) {
    return !!event &&
      event.button === 0 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey &&
      !event.altKey;
  }

  function filterInputs(doc, selector) {
    try {
      return doc && typeof doc.querySelectorAll === 'function'
        ? Array.prototype.slice.call(doc.querySelectorAll(selector)) : [];
    } catch (e) {
      return [];
    }
  }

  function searchModule() {
    var s = global.PaddelbuchSemanticSearch;
    return s && typeof s.getQuery === 'function' ? s : null;
  }

  /**
   * The page's current state, as stored. Options and toggles are read from
   * the filter panel's own checkboxes (the panel is the source of truth for
   * what is selected); the popup from the map.
   *
   * @param {L.Map} map
   * @param {Document} doc
   * @returns {Object}
   */
  function snapshot(map, doc) {
    var state = { off: {}, layers: {}, search: '', popup: null };
    try {
      var center = map.getCenter();
      state.view = serialiseView(center.lat, center.lng, map.getZoom());
    } catch (e) {
      // No map: the other parts are still worth keeping.
    }
    filterInputs(doc, '.filter-panel input[data-dimension][data-slug]').forEach(function(input) {
      if (input.checked) return;
      var dim = input.getAttribute('data-dimension');
      if (!state.off[dim]) state.off[dim] = [];
      state.off[dim].push(input.getAttribute('data-slug'));
    });
    filterInputs(doc, '.filter-panel input[data-layer]').forEach(function(input) {
      state.layers[input.getAttribute('data-layer')] = !!input.checked;
    });
    var search = searchModule();
    if (search) {
      try {
        state.search = String(search.getQuery() || '').slice(0, MAX_SEARCH_LENGTH);
      } catch (e) {
        state.search = '';
      }
    }
    try {
      var popup = map && map._popup;
      if (popup && map.hasLayer(popup)) {
        var source = popup._source;
        var label = source && source.options && source.options.alt;
        var at = popup.getLatLng();
        if (label && at) state.popup = { label: String(label).slice(0, MAX_LABEL_LENGTH), lat: round5(at.lat), lng: round5(at.lng) };
      }
    } catch (e) {
      state.popup = null;
    }
    return state;
  }

  /**
   * Writes the page's current state now, unless a restore is in progress.
   *
   * @returns {boolean}
   */
  function saveSnapshot(map, doc, storage) {
    if (restoring || !map) return false;
    try {
      return writeState(snapshot(map, doc), storage);
    } catch (e) {
      return false;
    }
  }

  function scheduleSave(map, doc, storage) {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(function() {
      saveTimer = null;
      saveSnapshot(map, doc, storage);
    }, SAVE_DELAY_MS);
  }

  /**
   * Applies the filter options and layer toggles of a state through the
   * filter panel's own checkboxes, so the panel, the filter engine and the
   * layers stay in step exactly as if the visitor had clicked them. Only
   * checkboxes that exist are touched: an option that no longer exists is
   * ignored, and a new one stays at its default.
   *
   * @param {Object} state
   * @param {Document} doc
   */
  function applyFilters(state, doc) {
    function set(input, checked) {
      if (input.checked === checked) return;
      input.checked = checked;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    filterInputs(doc, '.filter-panel input[data-dimension][data-slug]').forEach(function(input) {
      var off = state.off[input.getAttribute('data-dimension')] || [];
      set(input, off.indexOf(input.getAttribute('data-slug')) === -1);
    });
    filterInputs(doc, '.filter-panel input[data-layer]').forEach(function(input) {
      var key = input.getAttribute('data-layer');
      if (has(state.layers, key)) set(input, state.layers[key]);
    });
  }

  /**
   * Reopens the popup of the layer whose accessible name and position match,
   * without moving the map (autoPan off for this one opening).
   *
   * @param {L.Map} map
   * @param {Object} popupState - { label, lat, lng }
   * @returns {boolean} true when a popup was opened
   */
  function reopenPopup(map, popupState) {
    if (!map || !popupState) return false;
    var found = null;
    try {
      map.eachLayer(function(layer) {
        if (found || !layer.options || layer.options.alt !== popupState.label) return;
        if (typeof layer.getPopup !== 'function' || !layer.getPopup()) return;
        if (typeof layer.getLatLng === 'function') {
          var ll = layer.getLatLng();
          if (Math.abs(ll.lat - popupState.lat) > 1e-4 || Math.abs(ll.lng - popupState.lng) > 1e-4) return;
        }
        found = layer;
      });
      if (!found) return false;
      var popup = found.getPopup();
      var autoPan = popup.options.autoPan;
      popup.options.autoPan = false;
      found.openPopup([popupState.lat, popupState.lng]);
      popup.options.autoPan = autoPan;
      return true;
    } catch (e) {
      return false;
    }
  }

  /**
   * Applies the pending state in steps: filters and layers once the controls
   * exist ('pbcontrolsready' on the map, from map-data-init.js), then the
   * search, then the popup once the first view's data is on the map
   * ('pbdataloaded') and the search has been applied. Saving resumes after
   * the last step, or after RESTORE_TIMEOUT_MS whatever happens.
   *
   * @param {L.Map} map
   * @param {Document} doc
   * @param {Storage|null} [storage]
   */
  function restoreInto(map, doc, storage) {
    var state = pending;
    if (!state || !map || typeof map.once !== 'function') return;
    restoring = true;
    var steps = { controls: false, data: false, search: false };
    var finished = false;

    function finish() {
      if (finished) return;
      finished = true;
      restoring = false;
      pending = null;
      saveSnapshot(map, doc, storage);
    }

    function maybePopup() {
      if (finished || !steps.controls || !steps.data || !steps.search) return;
      if (state.popup && reopenPopup(map, state.popup) && state.view && typeof map.setView === 'function') {
        // Opening a popup can move the map (filter-panel.js pans it clear of
        // the controls); the stored view already includes that move.
        try {
          map.setView([state.view.lat, state.view.lng], state.view.zoom, { animate: false });
        } catch (e) {
          // The popup is open either way.
        }
      }
      finish();
    }

    map.once('pbcontrolsready', function() {
      try {
        applyFilters(state, doc);
      } catch (e) {
        // Filters are left as they are; the rest still applies.
      }
      steps.controls = true;
      var search = searchModule();
      if (state.search && search && typeof search.restoreQuery === 'function') {
        try {
          search.restoreQuery(state.search, function() {
            steps.search = true;
            maybePopup();
          });
        } catch (e) {
          steps.search = true;
        }
      } else {
        steps.search = true;
      }
      maybePopup();
    });
    map.once('pbdataloaded', function() {
      steps.data = true;
      maybePopup();
    });
    setTimeout(finish, RESTORE_TIMEOUT_MS);
  }

  /**
   * Home page: keep the state saved, and restore it if consumeRestore decided
   * to. Saves on map moves and popups (map events), filter and layer changes
   * and search input (document events), a click or middle click on a details
   * link (capture phase, so nothing in between can swallow it), and when the
   * page is hidden or left.
   *
   * @param {Document} doc
   * @param {function(): L.Map} getMap
   * @param {Storage|null} [storage]
   * @returns {boolean} true when the listeners were added
   */
  function wireHomePage(doc, getMap, storage) {
    if (!doc || typeof doc.addEventListener !== 'function') return false;
    var mapOf = function() {
      try {
        return typeof getMap === 'function' ? getMap() : null;
      } catch (e) {
        return null;
      }
    };

    function onActivate(event) {
      try {
        if (event.type === 'auxclick' && event.button !== 1) return;
        var target = event.target;
        if (!target || typeof target.closest !== 'function') return;
        var anchor = target.closest('a[href]');
        if (!anchor) return;
        var origin = doc.location ? doc.location.origin : '';
        if (!isDetailsLink(anchor, origin)) return;
        saveSnapshot(mapOf(), doc, storage);
      } catch (e) {
        // Never interfere with the navigation the visitor asked for.
      }
    }

    function onChange(event) {
      var target = event && event.target;
      if (!target || typeof target.closest !== 'function') return;
      if (target.closest('.filter-panel') || target.id === 'spot-search-input') {
        scheduleSave(mapOf(), doc, storage);
      }
    }

    function onLeave() {
      saveSnapshot(mapOf(), doc, storage);
    }

    doc.addEventListener('click', onActivate, true);
    doc.addEventListener('auxclick', onActivate, true);
    doc.addEventListener('change', onChange, true);
    doc.addEventListener('input', onChange, true);
    doc.addEventListener('visibilitychange', function() {
      if (doc.visibilityState === 'hidden') onLeave();
    });
    if (typeof global.addEventListener === 'function') global.addEventListener('pagehide', onLeave);

    var map = mapOf();
    if (map && typeof map.on === 'function') {
      var save = function() { scheduleSave(map, doc, storage); };
      map.on('moveend popupopen popupclose', save);
      restoreInto(map, doc, storage);
    }
    return true;
  }

  /**
   * Details page: a plain click on the close button sets the restore marker.
   * Modified clicks (new tab or window) do not, because the marker would stay
   * in this tab and take over its next, unrelated visit to the home page.
   *
   * @param {Document} doc
   * @param {Storage|null} [storage]
   * @returns {number} how many buttons were wired by this call
   */
  function wireDetailsPage(doc, storage) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return 0;

    var buttons = doc.querySelectorAll('.detail-close-btn');
    var wired = 0;
    for (var i = 0; i < buttons.length; i++) {
      var button = buttons[i];
      if (button[WIRED_FLAG]) continue;
      button[WIRED_FLAG] = true;
      button.addEventListener('click', function(event) {
        if (isUnmodifiedPrimaryClick(event)) {
          requestRestore(storage);
        }
      });
      wired++;
    }
    return wired;
  }

  global.PaddelbuchHomeViewMemory = {
    STATE_KEY: STATE_KEY,
    RESTORE_KEY: RESTORE_KEY,
    RESTORE_VALUE: RESTORE_VALUE,
    LEGACY_KEYS: LEGACY_KEYS,
    DETAILS_PATH: DETAILS_PATH,
    getStorage: getStorage,
    round5: round5,
    serialiseView: serialiseView,
    readState: readState,
    writeState: writeState,
    saveView: saveView,
    limitsFromConfig: limitsFromConfig,
    isValidView: isValidView,
    sanitiseState: sanitiseState,
    navigationType: navigationType,
    cleanupLegacy: cleanupLegacy,
    requestRestore: requestRestore,
    consumeRestore: consumeRestore,
    pendingState: pendingState,
    snapshot: snapshot,
    saveSnapshot: saveSnapshot,
    applyFilters: applyFilters,
    reopenPopup: reopenPopup,
    isDetailsLink: isDetailsLink,
    isUnmodifiedPrimaryClick: isUnmodifiedPrimaryClick,
    wireHomePage: wireHomePage,
    wireDetailsPage: wireDetailsPage,
    _resetForTest: function() {
      pending = null;
      restoring = false;
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = null;
    }
  };

  // Details pages load this script from the close-button include; wire it as
  // soon as the button exists. On the home page there is no button, so this is
  // a no-op there (home-map.js calls wireHomePage itself, since it owns the map).
  if (typeof document !== 'undefined' && document) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function() {
        wireDetailsPage(document);
      });
    } else {
      wireDetailsPage(document);
    }
  }

  // Dual export: the same API for Node/Jest via module.exports.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = global.PaddelbuchHomeViewMemory;
  }

})(typeof window !== 'undefined' ? window : this);
