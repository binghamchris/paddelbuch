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
 * - The search input is a WAI-ARIA combobox with a listbox popup
 *   (role="combobox", aria-expanded, aria-controls, aria-activedescendant):
 *   ArrowDown / ArrowUp move through the options while focus stays in the
 *   input, Enter (or a click) selects, Escape closes the pane and leaves focus
 *   in the input (a second Escape clears the search, as before).
 * - Selecting a result centres the map on the spot and opens its popup, the
 *   same path as a click on the marker; after keyboard input map-a11y.js moves
 *   focus to the popup's "Weitere Details", and Escape there returns to the
 *   input. Each entry also has a link to the spot's details page for mouse
 *   and touch users (not a tab stop; keyboard users reach the same page
 *   through the popup).
 * - Phones (< 768px): the filter sheet and this pane never share the screen.
 *   While the sheet is open the pane steps aside (the map gets its height
 *   back), and showing new results closes the sheet.
 *
 * Privacy: nothing here writes storage, URLs or analytics.
 */

(function(global) {
  'use strict';

  var PHONE_QUERY = '(max-width: 767.98px)';
  var REFRESH_MS = 100;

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
   * The next active option index for a key, or null when the key is not a
   * navigation key. -1 means no option is active (the input text itself).
   *
   * @param {number} current - -1 for none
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
  var results = [];
  var listed = [];
  var active = -1;
  var open = false;
  var suspended = false;
  var refreshTimer = null;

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

  function optionId(index) {
    return 'search-result-' + index;
  }

  function typeOf(slug) {
    var reg = registry();
    var entry = reg && typeof reg.get === 'function' ? reg.get(slug) : null;
    return entry && entry.metadata ? entry.metadata.spotType_slug : '';
  }

  function detailsHref(slug) {
    return (locale === 'en' ? '/en' : '') + '/einstiegsorte/' + encodeURIComponent(slug) + '/';
  }

  function render() {
    if (!pane) return;
    var keep = active >= 0 && listed[active] ? listed[active].slug : null;
    var split = membership(results, stateOf);
    listed = split.listed;
    active = -1;
    for (var k = 0; keep && k < listed.length; k++) {
      if (listed[k].slug === keep) active = k;
    }

    var count = listed.length;
    countEl.textContent = format(count === 1 ? strings.resultsOne : strings.resultsMany, count);
    if (split.hidden > 0) {
      hiddenEl.textContent = format(hiddenEl.getAttribute('data-template'), split.hidden);
      hiddenEl.hidden = false;
    } else {
      hiddenEl.textContent = '';
      hiddenEl.hidden = true;
    }

    while (listEl.firstChild) listEl.removeChild(listEl.firstChild);
    var popup = global.PaddelbuchSpotPopup;
    var detailsLabel = pane.getAttribute('data-details-label') || '';
    for (var i = 0; i < listed.length; i++) {
      var r = listed[i];
      // <li role="none"> holds the option and, beside it, the details link:
      // a link inside an option would be nested-interactive (options have
      // presentational children). The link is aria-hidden and not a tab
      // stop, so the accessibility tree is listbox > option only.
      var row = document.createElement('li');
      row.className = 'search-result';
      row.setAttribute('role', 'none');
      row.setAttribute('data-slug', r.slug);
      if (i === active) row.classList.add('is-active');
      var li = document.createElement('div');
      li.className = 'search-result-option';
      li.id = optionId(i);
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', i === active ? 'true' : 'false');

      var slug = typeOf(r.slug);
      var typeRow = document.createElement('span');
      typeRow.className = 'search-result-type';
      if (popup && typeof popup.getIconPath === 'function') {
        var icon = document.createElement('img');
        icon.src = popup.getIconPath(slug, false, 'dark');
        icon.alt = '';
        icon.width = 16;
        icon.height = 16;
        typeRow.appendChild(icon);
      }
      var typeName = popup && typeof popup.getSpotTypeName === 'function' ? popup.getSpotTypeName(slug, locale) : slug;
      typeRow.appendChild(document.createTextNode(typeName || ''));

      var nameRow = document.createElement('span');
      nameRow.className = 'search-result-name';
      nameRow.textContent = r.name || r.slug;

      // For mouse and touch. Keyboard and screen-reader users reach the same
      // page through the popup's focused "Weitere Details", so the link is
      // neither a tab stop nor exposed inside the option.
      var link = document.createElement('a');
      link.className = 'btn btn-sm search-result-details';
      link.href = detailsHref(r.slug);
      link.tabIndex = -1;
      link.setAttribute('aria-hidden', 'true');
      link.textContent = detailsLabel;

      li.appendChild(typeRow);
      li.appendChild(nameRow);
      row.appendChild(li);
      row.appendChild(link);
      listEl.appendChild(row);
    }
    syncActive();
  }

  function syncActive() {
    if (!input) return;
    var items = listEl ? listEl.children : [];
    for (var i = 0; i < items.length; i++) {
      var on = i === active;
      var option = items[i].querySelector('[role="option"]');
      if (option) option.setAttribute('aria-selected', on ? 'true' : 'false');
      items[i].classList.toggle('is-active', on);
    }
    if (open && !suspended && active >= 0 && items[active]) {
      input.setAttribute('aria-activedescendant', optionId(active));
      keepInView(items[active]);
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }

  // Scrolls only the pane, never the page.
  function keepInView(el) {
    var top = el.offsetTop - listEl.offsetTop;
    var listTop = listEl.offsetTop;
    var viewTop = pane.scrollTop;
    var viewBottom = viewTop + pane.clientHeight;
    var elTop = listTop + top;
    var elBottom = elTop + el.offsetHeight;
    if (elTop < viewTop) pane.scrollTop = elTop;
    else if (elBottom > viewBottom) pane.scrollTop = elBottom - pane.clientHeight;
  }

  function applyVisibility() {
    if (!pane) return;
    var visible = open && !suspended;
    var was = !pane.hidden;
    pane.hidden = !visible;
    pane.classList.toggle('is-suspended', open && suspended);
    if (input) input.setAttribute('aria-expanded', visible ? 'true' : 'false');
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
    if (!open) active = -1;
    applyVisibility();
    syncActive();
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

  function onKeydown(event) {
    var visible = open && !suspended;
    if (!visible && event.key === 'ArrowDown' && results.length) {
      // Reopen the pane; on a phone this closes the filter sheet first,
      // whose 'pbfilterpanel' event lets the pane back on screen.
      if (suspended && global.PaddelbuchFilterPanel) global.PaddelbuchFilterPanel.setExpanded(false);
      setOpen(true);
      event.preventDefault();
      return true;
    }
    if (!visible) return false;
    if (event.key === 'Escape' || event.key === 'Esc') {
      setOpen(false);
      event.preventDefault();
      event.stopPropagation();
      return true;
    }
    if (event.key === 'Enter') {
      if (!listed.length) return false;
      select(active >= 0 ? active : 0);
      event.preventDefault();
      return true;
    }
    var next = nextActive(active, listed.length, event.key);
    if (next === null) return false;
    if (event.key === 'Home' || event.key === 'End') {
      // Home and End move the caret in the input unless an option is active.
      if (active < 0) return false;
    }
    active = next;
    syncActive();
    event.preventDefault();
    return true;
  }

  /**
   * Wires the pane to a map and the search input. Without the pane markup on
   * the page this is a no-op and search works as before.
   *
   * @param {L.Map} mapInstance
   * @param {HTMLInputElement} inputEl
   * @param {Object} options - { locale, strings: { resultsOne, resultsMany } }
   * @returns {boolean} true when the pane was found and wired
   */
  function attach(mapInstance, inputEl, options) {
    pane = document.getElementById('search-results-pane');
    if (!pane || !inputEl) return false;
    map = mapInstance;
    input = inputEl;
    locale = (options && options.locale) || 'de';
    strings = (options && options.strings) || {};
    listEl = pane.querySelector('.search-results-list');
    countEl = pane.querySelector('.search-results-count');
    hiddenEl = pane.querySelector('.search-results-hidden');
    closeBtn = pane.querySelector('.search-results-close');
    statusEl = document.getElementById('spot-search-status');

    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-controls', listEl.id);

    // Keep focus in the input when an option is pressed, so selection by
    // mouse does not drop focus on <body>.
    listEl.addEventListener('mousedown', function(e) {
      if (!e.target.closest('.search-result-details')) e.preventDefault();
    });
    listEl.addEventListener('click', function(e) {
      if (e.target.closest('.search-result-details')) return;
      var li = e.target.closest('.search-result');
      if (!li) return;
      var index = Array.prototype.indexOf.call(listEl.children, li);
      active = index;
      syncActive();
      select(index);
    });
    if (closeBtn) {
      closeBtn.addEventListener('click', function() {
        setOpen(false);
        try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
      });
    }
    pane.addEventListener('keydown', function(e) {
      if ((e.key === 'Escape' || e.key === 'Esc') && open) {
        setOpen(false);
        try { input.focus({ preventScroll: true }); } catch (err) { input.focus(); }
        e.preventDefault();
      }
    });

    if (map && typeof map.on === 'function') map.on('layeradd layerremove', scheduleRefresh);

    // Phones: the filter sheet and the pane take turns.
    document.addEventListener('pbfilterpanel', function(e) {
      var sheetOpen = !!(e && e.detail && e.detail.expanded);
      suspended = sheetOpen && isPhone();
      applyVisibility();
    });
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
    active = -1;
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
    while (listEl.firstChild) listEl.removeChild(listEl.firstChild);
    setOpen(false);
  }

  var api = {
    attach: attach,
    show: show,
    clear: clear,
    handleKeydown: function(e) { return pane ? onKeydown(e) : false; },
    isOpen: function() { return open; },
    select: select,
    membership: membership,
    nextActive: nextActive,
    _listedForTest: function() { return listed.slice(); },
    _activeForTest: function() { return active; }
  };

  global.PaddelbuchSearchResults = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }

})(typeof window !== 'undefined' ? window : this);
