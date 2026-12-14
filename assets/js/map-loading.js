/**
 * Map Loading Notice (UX C14)
 *
 * On a slow connection a map used to stay an empty grey box until its tiles
 * and data arrived. Every map now shows a notice in its centre ("Karte wird
 * geladen..." / "Loading map...") from the first paint until the first view
 * has loaded:
 *
 * - The notice is server-rendered inside the map container
 *   (_includes/map-loading.html), so it shows before any script has loaded.
 *   attach() adopts it; without the markup it builds the same element.
 * - A map waits for named parts. paddelbuch-map.js expects 'tiles' (the
 *   raster tile layer's first 'load'), map-data-init.js expects 'data' (the
 *   first viewport's data tiles), dashboard-map.js expects 'basemap' (the
 *   MapLibre style). When every expected part is complete, the notice goes.
 * - After SLOW_MS without finishing, or when a part fails, it says so and
 *   offers a retry button, which re-runs the parts' retry handlers.
 * - The text sits in a polite live region (role="status"), so screen readers
 *   hear the slow and failed states. It is not a tab stop; only the retry
 *   button is, and only while shown. It sits after the map panes in the DOM,
 *   so the map's own tab order (controls first) is unchanged.
 * - It is an overlay (absolute, centred, pointer-events: none except the
 *   button), so nothing moves when it appears or goes (_sass/components/_map.scss).
 *
 * The state logic is a pure reducer (reduce, statusOf) so it can be tested
 * without a DOM or a map.
 */

(function(global) {
  'use strict';

  var SLOW_MS = 15000;

  /**
   * @returns {{pending: string[], failed: string[], slow: boolean}}
   */
  function initialState() {
    return { pending: [], failed: [], slow: false };
  }

  function without(list, item) {
    return list.filter(function(x) { return x !== item; });
  }

  function withItem(list, item) {
    return list.indexOf(item) === -1 ? list.concat([item]) : list.slice();
  }

  /**
   * The next state after an event. Never mutates its input.
   *
   * Events: { type: 'expect', part }, { type: 'complete', part },
   * { type: 'fail', part }, { type: 'timeout' }, { type: 'retry' }.
   *
   * @param {Object} state
   * @param {Object} event
   * @returns {Object}
   */
  function reduce(state, event) {
    var s = { pending: state.pending.slice(), failed: state.failed.slice(), slow: state.slow };
    var part = event && event.part;
    switch (event && event.type) {
      case 'expect':
        if (part && s.failed.indexOf(part) === -1) s.pending = withItem(s.pending, part);
        break;
      case 'complete':
        s.pending = without(s.pending, part);
        s.failed = without(s.failed, part);
        break;
      case 'fail':
        s.pending = without(s.pending, part);
        if (part) s.failed = withItem(s.failed, part);
        break;
      case 'timeout':
        if (s.pending.length || s.failed.length) s.slow = true;
        break;
      case 'retry':
        s.failed.forEach(function(p) { s.pending = withItem(s.pending, p); });
        s.failed = [];
        s.slow = false;
        break;
      default:
        break;
    }
    if (!s.pending.length && !s.failed.length) s.slow = false;
    return s;
  }

  /**
   * @param {Object} state
   * @returns {'loading'|'slow'|'failed'|'done'}
   */
  function statusOf(state) {
    if (state.failed.length) return 'failed';
    if (!state.pending.length) return 'done';
    return state.slow ? 'slow' : 'loading';
  }

  function strings() {
    var a11y = global.PaddelbuchMapA11y;
    return a11y && typeof a11y.getStrings === 'function' ? a11y.getStrings() : {
      loading: 'Karte wird geladen...',
      loadingSlow: 'Die Karte l\u00e4dt langsam',
      loadingSlowHint: 'Bitte warten Sie noch einen Moment, oder versuchen Sie es erneut.',
      loadingFailed: 'Kartendaten konnten nicht geladen werden',
      loadingFailedHint: 'Pr\u00fcfen Sie Ihre Verbindung und versuchen Sie es erneut.',
      loadingRetry: 'Erneut versuchen'
    };
  }

  function build(container) {
    var root = document.createElement('div');
    root.className = 'map-loading';
    root.setAttribute('data-map-loading', '');
    var inner = document.createElement('div');
    inner.className = 'map-loading-inner';
    inner.setAttribute('role', 'status');
    inner.setAttribute('aria-live', 'polite');
    var title = document.createElement('p');
    title.className = 'map-loading-title';
    var hint = document.createElement('p');
    hint.className = 'map-loading-hint';
    hint.hidden = true;
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'map-loading-retry';
    button.hidden = true;
    inner.appendChild(title);
    inner.appendChild(hint);
    inner.appendChild(button);
    root.appendChild(inner);
    container.appendChild(root);
    return root;
  }

  function focusNoScroll(el) {
    if (!el || typeof el.focus !== 'function') return;
    try {
      el.focus({ preventScroll: true });
    } catch (e) {
      el.focus();
    }
  }

  /**
   * Adds (or adopts) the loading notice of a Leaflet map. Safe to call more
   * than once: the second call returns the same controller.
   *
   * @param {L.Map} map
   * @param {Object} [options] - { slowMs }
   * @returns {Object|null} controller { expect, complete, fail, onRetry,
   *   retry, status, element }
   */
  function attach(map, options) {
    if (!map || typeof map.getContainer !== 'function') return null;
    if (map._pbLoading) return map._pbLoading;
    var container = map.getContainer();
    if (!container) return null;

    var slowMs = (options && typeof options.slowMs === 'number') ? options.slowMs : SLOW_MS;
    var root = container.querySelector('[data-map-loading]') || build(container);
    // After the panes and controls: the retry button, the only stop in it,
    // comes last in the map's tab order.
    container.appendChild(root);
    if (global.L && global.L.DomEvent) {
      global.L.DomEvent.disableClickPropagation(root);
      global.L.DomEvent.disableScrollPropagation(root);
    }
    var title = root.querySelector('.map-loading-title');
    var hint = root.querySelector('.map-loading-hint');
    var button = root.querySelector('.map-loading-retry');
    var text = strings();
    if (button) button.textContent = text.loadingRetry;

    var state = initialState();
    var shown = null;
    var slowTimer = null;
    var retryHandlers = [];

    function armSlowTimer() {
      if (slowTimer) clearTimeout(slowTimer);
      slowTimer = setTimeout(function() {
        slowTimer = null;
        dispatch({ type: 'timeout' });
      }, slowMs);
    }

    function render() {
      var status = statusOf(state);
      if (status === shown) return;
      var hadFocus = button && document.activeElement === button;
      shown = status;
      if (status === 'done') {
        root.hidden = true;
        if (slowTimer) { clearTimeout(slowTimer); slowTimer = null; }
        if (hadFocus) focusNoScroll(container);
        return;
      }
      root.hidden = false;
      root.classList.toggle('map-loading--problem', status !== 'loading');
      var titleText = status === 'failed' ? text.loadingFailed
        : (status === 'slow' ? text.loadingSlow : text.loading);
      var hintText = status === 'failed' ? text.loadingFailedHint
        : (status === 'slow' ? text.loadingSlowHint : '');
      if (title) title.textContent = titleText;
      if (hint) {
        hint.textContent = hintText;
        hint.hidden = !hintText;
      }
      if (button) {
        button.hidden = status === 'loading';
        if (hadFocus && button.hidden) focusNoScroll(container);
      }
    }

    function dispatch(event) {
      state = reduce(state, event);
      render();
    }

    function retry() {
      dispatch({ type: 'retry' });
      armSlowTimer();
      for (var i = 0; i < retryHandlers.length; i++) {
        try {
          retryHandlers[i]();
        } catch (e) {
          // One broken handler must not stop the others.
        }
      }
    }

    if (button) button.addEventListener('click', retry);

    var controller = {
      element: root,
      expect: function(part) {
        var wasDone = statusOf(state) === 'done';
        dispatch({ type: 'expect', part: part });
        if (wasDone || !slowTimer) armSlowTimer();
      },
      complete: function(part) { dispatch({ type: 'complete', part: part }); },
      fail: function(part) { dispatch({ type: 'fail', part: part }); },
      onRetry: function(fn) { if (typeof fn === 'function') retryHandlers.push(fn); },
      retry: retry,
      status: function() { return statusOf(state); }
    };
    map._pbLoading = controller;
    render();
    return controller;
  }

  /**
   * The controller of a map, or null when it has none (a page without this
   * module, or a map created elsewhere). Callers use it as an optional hook.
   *
   * @param {L.Map} map
   * @returns {Object|null}
   */
  function get(map) {
    return (map && map._pbLoading) || null;
  }

  /**
   * Waits for a Leaflet tile layer's first full load. Errors still end in
   * 'load' (Leaflet counts a failed tile as finished), so a missing raster
   * tile does not hold the notice; the map's own data is what matters.
   *
   * @param {L.Map} map
   * @param {L.TileLayer} layer
   */
  function trackTileLayer(map, layer) {
    var loading = get(map);
    if (!loading || !layer || typeof layer.once !== 'function') return;
    var loaded = false;
    loading.expect('tiles');
    layer.once('load', function() {
      loaded = true;
      loading.complete('tiles');
    });
    loading.onRetry(function() {
      // The first 'load' listener is still waiting; redrawing asks again.
      if (!loaded && typeof layer.redraw === 'function') layer.redraw();
    });
  }

  var api = {
    SLOW_MS: SLOW_MS,
    initialState: initialState,
    reduce: reduce,
    statusOf: statusOf,
    attach: attach,
    get: get,
    trackTileLayer: trackTileLayer
  };

  global.PaddelbuchMapLoading = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }

})(typeof window !== 'undefined' ? window : this);
