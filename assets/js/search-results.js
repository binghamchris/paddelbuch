/**
 * Search Results Pane (UX C08)
 *
 * Search used to filter the map and show only a tiny count. The results are
 * now also listed in a pane beside the map (below it on narrow screens),
 * drawn like the details pane of a spot page: the server-rendered skeleton is
 * in _includes/search-results-pane.html, the styles in
 * _sass/components/_search-results.scss.
 *
 * - Membership comes from the map, not from a second copy of the filters: a
 *   result is listed when its spot marker is on the map (the filter engine
 *   adds and removes markers for every dimension, search included). Results
 *   whose marker exists but is not on the map are counted as hidden by the
 *   filters. Results with no marker yet (their tile has not loaded) appear
 *   when it loads. Rejected spots are not in the marker registry and are not
 *   listed. The order is the search ranking.
 * - The results are a plain list (ul role="list"). Each entry has two
 *   actions, both real tab stops: a button "Auf der Karte anzeigen" (centres
 *   the map on the spot and opens its popup, the same path as a click on the
 *   marker; after keyboard input map-a11y.js moves focus to the popup's
 *   "Weitere Details", and Escape there returns to the button) and a link
 *   "Weitere Details" to the spot's details page. The search input stays a
 *   plain search field (no combobox or listbox semantics).
 * - Keyboard: ArrowDown in the input focuses the first result's button
 *   (ArrowUp the last's); in the pane, ArrowDown / ArrowUp move between the
 *   results' buttons, Home / End go to the first / last, ArrowUp from the
 *   first returns to the input; Escape anywhere in the pane, or in the input
 *   while the pane is shown, closes it; Enter in the input opens the first
 *   result.
 * - Closing the pane (its X, Escape in the pane, Escape in the input) clears
 *   the search: attach's options.onClose is semantic-search.js's clear
 *   button path (empty box, no search filter, no count or notice, the term
 *   dropped from the tab's state). Focus then goes to the empty input.
 *   Selecting a result never closes the pane. The phone filter sheet only
 *   suspends the pane (below) and is not a close.
 * - Tab order: the pane sits after the map in the DOM, but while it is open
 *   its stops (each result's button and link in order, then the X) come
 *   straight after the search box's stops and before the items-in-view list,
 *   so Tab walks: filter, input, clear, [notice], results, X, items list, rest
 *   (tabOrder; applied by a capture-phase Tab handler, focus with
 *   preventScroll).
 * - Phones (< 768px): the filter sheet and this pane never share the screen.
 *   While the sheet is open the pane steps aside (the map gets its height
 *   back), and showing new results closes the sheet. The same goes for the
 *   home legend sheet ('pbmapsheet' on document, home-welcome.js), which
 *   closes itself when a search is typed.
 *
 * Privacy: nothing here writes storage, URLs or analytics. The details link
 * carries data-tinylytics-event="search.details" with the spot slug, like the
 * popups' popup.details; it never carries the query.
 */

(function(global) {
  'use strict';

  var PHONE_QUERY = '(max-width: 767.98px)';
  var REFRESH_MS = 100;
  var TABBABLE = 'a[href], button, input, select, textarea, [tabindex]';

  // Used only when the pane markup lacks its data-*-label attributes. A test
  // requires these to equal _i18n (search.show_on_map, labels.more_details).
  var DEFAULT_STRINGS = {
    de: { showOnMap: 'Auf der Karte anzeigen', details: 'Weitere Details' },
    en: { showOnMap: 'Show on map', details: 'More details' }
  };

  /**
   * Splits ranked results by what the map shows. Pure.
   *
   * @param {Array<{slug: string, name: string}>} results - in rank order
   * @param {function(string): string} stateOf - 'shown', 'hidden' or 'missing'
   * @returns {{listed: Array, hidden: number}}
   */
  function membership(results, stateOf) {
    var listed = [];
    var hidden = 0;
    var seen = {};
    for (var i = 0; i < (results || []).length; i++) {
      var r = results[i];
      if (!r || !r.slug || seen[r.slug]) continue;
      seen[r.slug] = true;
      var state = stateOf(r.slug);
      if (state === 'shown') listed.push(r);
      else if (state === 'hidden') hidden++;
    }
    return { listed: listed, hidden: hidden };
  }

  /**
   * The result to focus for an arrow, Home or End key, or null when the key
   * is not a navigation key. -1 means the search input. Pure.
   *
   * @param {number} current - -1 for the input
   * @param {number} count
   * @param {string} key
   * @returns {number|null}
   */
  function nextActive(current, count, key) {
    if (count <= 0) return key === 'ArrowDown' || key === 'ArrowUp' ? -1 : null;
    if (key === 'ArrowDown') return current >= count - 1 ? 0 : current + 1;
    if (key === 'ArrowUp') return current <= 0 ? (current === 0 ? -1 : count - 1) : current - 1;
    if (key === 'Home') return 0;
    if (key === 'End') return count - 1;
    return null;
  }

  /**
   * The page's Tab order with the pane's stops moved to just before `anchor`
   * (the items-in-view toggle). Without an anchor, or with no pane stops, the
   * natural order is returned unchanged. Pure.
   *
   * @param {Array} natural - tab stops in document order
   * @param {Array} paneStops - the pane's stops in their own order
   * @param {*} anchor
   * @returns {Array}
   */
  function tabOrder(natural, paneStops, anchor) {
    if (!paneStops.length || natural.indexOf(anchor) < 0) return natural.slice();
    var out = [];
    for (var i = 0; i < natural.length; i++) {
      if (paneStops.indexOf(natural[i]) >= 0) continue;
      if (natural[i] === anchor) out = out.concat(paneStops);
      out.push(natural[i]);
    }
    return out;
  }

  function format(template, count) {
    return String(template || '').replace('%{count}', String(count)).replace('{count}', String(count));
  }

  var map = null;
  var pane = null;
  var input = null;
  var listEl = null;
  var countEl = null;
  var hiddenEl = null;
  var closeBtn = null;
  var statusEl = null;
  var locale = 'de';
  var strings = {};
  var labels = DEFAULT_STRINGS.de;
  var results = [];
  var listed = [];
  var open = false;
  var suspended = false;
  var refreshTimer = null;
  var onClose = null;

  function registry() {
    return global.PaddelbuchMarkerRegistry || null;
  }

  function stateOf(slug) {
    var reg = registry();
    var entry = reg && typeof reg.get === 'function' ? reg.get(slug) : null;
    if (!entry || !entry.marker) return 'missing';
    return map && map.hasLayer(entry.marker) ? 'shown' : 'hidden';
  }

  function isPhone() {
    return typeof global.matchMedia === 'function' && global.matchMedia(PHONE_QUERY).matches;
  }

  function isVisible() {
    return open && !suspended;
  }

  function focusWithoutScroll(el) {
    if (!el || typeof el.focus !== 'function') return;
    try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); }
  }

  function typeOf(slug) {
    var reg = registry();
    var entry = reg && typeof reg.get === 'function' ? reg.get(slug) : null;
    return entry && entry.metadata ? entry.metadata.spotType_slug : '';
  }

  function detailsHref(slug) {
    return (locale === 'en' ? '/en' : '') + '/einstiegsorte/' + encodeURIComponent(slug) + '/';
  }

  function rows() {
    return listEl ? listEl.children : [];
  }

  function rowOf(el) {
    var row = el && el.closest ? el.closest('.search-result') : null;
    return row && row.parentNode === listEl ? row : null;
  }

  function indexOfRow(row) {
    return Array.prototype.indexOf.call(rows(), row);
  }

  function firstAction(index) {
    var row = rows()[index];
    return row ? row.querySelector('.search-result-show') : null;
  }

  function sameSlugs(a, b) {
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (a[i].slug !== b[i].slug) return false;
    return true;
  }

  function buildRow(r, i) {
    var popup = global.PaddelbuchSpotPopup;
    var row = document.createElement('li');
    row.className = 'search-result';
    row.setAttribute('data-slug', r.slug);

    var spotType = typeOf(r.slug);
    var typeRow = document.createElement('span');
    typeRow.className = 'search-result-type';
    if (popup && typeof popup.getIconPath === 'function') {
      var icon = document.createElement('img');
      icon.src = popup.getIconPath(spotType, false, 'dark');
      icon.alt = '';
      icon.width = 16;
      icon.height = 16;
      typeRow.appendChild(icon);
    }
    var typeName = popup && typeof popup.getSpotTypeName === 'function' ? popup.getSpotTypeName(spotType, locale) : spotType;
    typeRow.appendChild(document.createTextNode(typeName || ''));

    var nameId = 'search-result-name-' + i;
    var nameRow = document.createElement('span');
    nameRow.className = 'search-result-name';
    nameRow.id = nameId;
    nameRow.textContent = r.name || r.slug;

    // Both actions name the spot through aria-describedby, so "Auf der
    // Karte anzeigen" read on its own still says which spot.
    var actions = document.createElement('div');
    actions.className = 'search-result-actions';
    var show = document.createElement('button');
    show.type = 'button';
    show.className = 'btn btn-sm search-result-show';
    show.textContent = labels.showOnMap;
    show.setAttribute('aria-describedby', nameId);
    // map-a11y.js finds the opener again by this key if the list was redrawn
    // while the popup was open.
    show.setAttribute('data-pb-focus-key', 'search-result:' + r.slug);
    var link = document.createElement('a');
    link.className = 'btn btn-sm search-result-details';
    link.href = detailsHref(r.slug);
    link.textContent = labels.details;
    link.setAttribute('aria-describedby', nameId);
    link.setAttribute('data-tinylytics-event', 'search.details');
    link.setAttribute('data-tinylytics-event-value', r.slug);
    actions.appendChild(show);
    actions.appendChild(link);

    row.appendChild(typeRow);
    row.appendChild(nameRow);
    row.appendChild(actions);
    return row;
  }

  function render() {
    if (!pane) return;
    var split = membership(results, stateOf);
    var count = split.listed.length;
    countEl.textContent = format(count === 1 ? strings.resultsOne : strings.resultsMany, count);
    if (split.hidden > 0) {
      hiddenEl.textContent = format(hiddenEl.getAttribute('data-template'), split.hidden);
      hiddenEl.hidden = false;
    } else {
      hiddenEl.textContent = '';
      hiddenEl.hidden = true;
    }

    // Redraw the entries only when the list changed, so a focused action (or
    // the popup's opener) survives the refreshes that map moves trigger.
    if (sameSlugs(split.listed, listed) && rows().length === listed.length) return;
    var active = document.activeElement;
    var focusedRow = rowOf(active);
    var keep = focusedRow ? { slug: focusedRow.getAttribute('data-slug'), details: active.classList.contains('search-result-details') } : null;
    listed = split.listed;
    while (listEl.firstChild) listEl.removeChild(listEl.firstChild);
    for (var i = 0; i < listed.length; i++) listEl.appendChild(buildRow(listed[i], i));
    if (keep) {
      var again = listEl.querySelector('.search-result[data-slug="' + cssEscape(keep.slug) + '"]');
      var target = again ? again.querySelector(keep.details ? '.search-result-details' : '.search-result-show') : null;
      focusWithoutScroll(target || firstAction(0) || closeBtn);
    }
  }

  function cssEscape(s) {
    return global.CSS && typeof global.CSS.escape === 'function' ? global.CSS.escape(s) : String(s).replace(/["\\]/g, '\\$&');
  }

  // Scrolls only the pane, never the page.
  function keepInView(el) {
    if (!el || !pane) return;
    var elTop = el.offsetTop;
    var elBottom = elTop + el.offsetHeight;
    if (elTop < pane.scrollTop) pane.scrollTop = elTop;
    else if (elBottom > pane.scrollTop + pane.clientHeight) pane.scrollTop = elBottom - pane.clientHeight;
  }

  function applyVisibility() {
    if (!pane) return;
    var visible = isVisible();
    var was = !pane.hidden;
    pane.hidden = !visible;
    pane.classList.toggle('is-suspended', open && suspended);
    if (statusEl) statusEl.classList.toggle('search-box-status--pane-open', open);
    if (was !== visible && map && typeof map.invalidateSize === 'function') {
      // The map's box changed; Leaflet must measure it again before any fit.
      // The centre stays where it was (Leaflet pans by half the change), so
      // a view restored on return (home-view-memory.js) is not shifted.
      map.invalidateSize({ animate: false });
    }
  }

  function setOpen(next) {
    open = !!next && results.length > 0;
    applyVisibility();
  }

  // Every close of the pane by the visitor goes through here.
  function closeToInput() {
    if (onClose) {
      try {
        // Clears the search, which empties and closes the pane (clear()).
        onClose();
      } catch (e) {
        // The pane still closes.
      }
    }
    setOpen(false);
    focusWithoutScroll(input);
  }

  function scheduleRefresh() {
    if (!results.length) return;
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(function() {
      refreshTimer = null;
      render();
    }, REFRESH_MS);
  }

  /**
   * Opens the spot of a listed result: centre, then the marker's own click
   * path (popup, analytics, keyboard focus into the popup).
   *
   * @param {number} index
   */
  function select(index) {
    var r = listed[index];
    if (!r || !map) return;
    var reg = registry();
    var entry = reg && typeof reg.get === 'function' ? reg.get(r.slug) : null;
    if (!entry || !entry.marker || !map.hasLayer(entry.marker)) return;
    var marker = entry.marker;
    var latlng = marker.getLatLng();
    var targetZoom = typeof global.paddelbuchHomeTargetZoom === 'number' ? global.paddelbuchHomeTargetZoom : 11;
    map.setView(latlng, Math.max(map.getZoom(), targetZoom), { animate: false });
    marker.fire('click', { latlng: latlng });
  }

  function isTabbable(el) {
    if (el.disabled || el.tabIndex < 0) return false;
    if (el.closest('[hidden], [inert]')) return false;
    if (typeof el.getClientRects === 'function' && el.getClientRects().length === 0) return false;
    var style = global.getComputedStyle ? global.getComputedStyle(el) : null;
    return !style || style.visibility !== 'hidden';
  }

  function paneStops() {
    var stops = [];
    var items = rows();
    for (var i = 0; i < items.length; i++) {
      var show = items[i].querySelector('.search-result-show');
      var link = items[i].querySelector('.search-result-details');
      if (show) stops.push(show);
      if (link) stops.push(link);
    }
    if (closeBtn) stops.push(closeBtn);
    return stops.filter(isTabbable);
  }

  function anchorStop() {
    var container = map && typeof map.getContainer === 'function' ? map.getContainer() : null;
    return container ? container.querySelector('.markers-in-view-toggle') : null;
  }

  // Tab and Shift+Tab while the pane is shown: walk tabOrder instead of the
  // DOM order. Steps that the browser would take anyway are left to it.
  function onDocumentTab(e) {
    if (e.key !== 'Tab' || e.altKey || e.ctrlKey || e.metaKey || !isVisible() || !pane.isConnected) return;
    var active = document.activeElement;
    if (!active || active === document.body) return;
    var natural = Array.prototype.filter.call(document.querySelectorAll(TABBABLE), isTabbable);
    var stops = paneStops();
    var order = tabOrder(natural, stops, anchorStop());
    var step = e.shiftKey ? -1 : 1;
    var i = order.indexOf(active);
    if (i < 0) return;
    var target = order[i + step];
    var n = natural.indexOf(active);
    var native = n >= 0 ? natural[n + step] : undefined;
    if (!target) {
      // The end of the order. The browser would step into the pane (it is
      // last in the DOM on home); go round to the page's first stop instead.
      if (!native || stops.indexOf(native) < 0) return;
      target = step > 0 ? order[0] : order[order.length - 1];
    }
    if (target === native) return;
    e.preventDefault();
    focusWithoutScroll(target);
  }

  function onPaneKeydown(e) {
    if (e.key === 'Escape' || e.key === 'Esc') {
      if (!open) return;
      closeToInput();
      e.preventDefault();
      return;
    }
    var row = rowOf(e.target);
    if (!row) return;
    var next = nextActive(indexOfRow(row), rows().length, e.key);
    if (next === null) return;
    e.preventDefault();
    if (next < 0) focusWithoutScroll(input);
    else focusWithoutScroll(firstAction(next));
  }

  function onInputKeydown(event) {
    var visible = isVisible();
    if (!visible && event.key === 'ArrowDown' && results.length) {
      // Reopen the pane; on a phone this closes the filter sheet first,
      // whose 'pbfilterpanel' event lets the pane back on screen.
      if (suspended && global.PaddelbuchFilterPanel) global.PaddelbuchFilterPanel.setExpanded(false);
      setOpen(true);
      if (isVisible()) focusWithoutScroll(firstAction(0));
      event.preventDefault();
      return true;
    }
    if (!visible) return false;
    if (event.key === 'Escape' || event.key === 'Esc') {
      closeToInput();
      event.preventDefault();
      event.stopPropagation();
      return true;
    }
    if (event.key === 'Enter') {
      if (!listed.length) return false;
      select(0);
      event.preventDefault();
      return true;
    }
    // Home and End keep moving the caret in the input.
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return false;
    var next = nextActive(-1, listed.length, event.key);
    if (next === null || next < 0) return false;
    focusWithoutScroll(firstAction(next));
    event.preventDefault();
    return true;
  }

  /**
   * Wires the pane to a map and the search input. Without the pane markup on
   * the page this is a no-op and search works as before.
   *
   * @param {L.Map} mapInstance
   * @param {HTMLInputElement} inputEl
   * @param {Object} options - { locale, strings: { resultsOne, resultsMany },
   *   onClose: called when the visitor closes the pane (clears the search) }
   * @returns {boolean} true when the pane was found and wired
   */
  function attach(mapInstance, inputEl, options) {
    pane = document.getElementById('search-results-pane');
    if (!pane || !inputEl) return false;
    map = mapInstance;
    input = inputEl;
    locale = (options && options.locale) || 'de';
    strings = (options && options.strings) || {};
    onClose = options && typeof options.onClose === 'function' ? options.onClose : null;
    var defaults = DEFAULT_STRINGS[locale] || DEFAULT_STRINGS.de;
    labels = {
      showOnMap: pane.getAttribute('data-show-label') || defaults.showOnMap,
      details: pane.getAttribute('data-details-label') || defaults.details
    };
    listEl = pane.querySelector('.search-results-list');
    countEl = pane.querySelector('.search-results-count');
    hiddenEl = pane.querySelector('.search-results-hidden');
    closeBtn = pane.querySelector('.search-results-close');
    statusEl = document.getElementById('spot-search-status');

    // A click on an entry's type or name does what its button does.
    listEl.addEventListener('click', function(e) {
      if (e.target.closest('.search-result-details')) return;
      var row = rowOf(e.target);
      if (row) select(indexOfRow(row));
    });
    if (closeBtn) closeBtn.addEventListener('click', closeToInput);
    pane.addEventListener('keydown', onPaneKeydown);
    pane.addEventListener('focusin', function(e) {
      keepInView(rowOf(e.target) || e.target);
    });
    document.addEventListener('keydown', onDocumentTab, true);

    if (map && typeof map.on === 'function') map.on('layeradd layerremove', scheduleRefresh);

    // Phones: the filter sheet and the pane take turns, and so do the
    // legend sheet (home-welcome.js, 'pbmapsheet') and the pane.
    var sheets = { filter: false, legend: false };
    var onSheet = function(key) {
      return function(e) {
        sheets[key] = !!(e && e.detail && e.detail.expanded);
        suspended = (sheets.filter || sheets.legend) && isPhone();
        applyVisibility();
      };
    };
    document.addEventListener('pbfilterpanel', onSheet('filter'));
    document.addEventListener('pbmapsheet', onSheet('legend'));
    return true;
  }

  /**
   * Shows a new result set (rank order) and opens the pane.
   *
   * @param {Array<{slug: string, name: string}>} items
   */
  function show(items) {
    if (!pane) return;
    results = (items || []).slice();
    listed = [];
    pane.scrollTop = 0;
    render();
    if (isPhone() && global.PaddelbuchFilterPanel && global.PaddelbuchFilterPanel.isExpanded()) {
      global.PaddelbuchFilterPanel.setExpanded(false);
    }
    suspended = false;
    setOpen(results.length > 0);
  }

  /**
   * Empties and closes the pane (search cleared, no matches, or a failure).
   */
  function clear() {
    results = [];
    listed = [];
    if (!pane) return;
    var hadFocus = pane.contains(document.activeElement);
    while (listEl.firstChild) listEl.removeChild(listEl.firstChild);
    setOpen(false);
    if (hadFocus) focusWithoutScroll(input);
  }

  var api = {
    attach: attach,
    show: show,
    clear: clear,
    handleKeydown: function(e) { return pane ? onInputKeydown(e) : false; },
    isOpen: function() { return open; },
    select: select,
    membership: membership,
    nextActive: nextActive,
    tabOrder: tabOrder,
    DEFAULT_STRINGS: DEFAULT_STRINGS,
    _listedForTest: function() { return listed.slice(); }
  };

  global.PaddelbuchSearchResults = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }

})(typeof window !== 'undefined' ? window : this);
