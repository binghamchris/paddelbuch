/**
 * Home Welcome Card and Legend Chip (UX C06, option C)
 *
 * On the first home view of a tab session a card says what Paddel Buch is
 * and shows the map legend (_includes/home-welcome.html). Once it has been
 * shown, a "Legende" chip at the bottom left of the map brings it back: the
 * full card on screens 768 px and wider; on phones the legend itself, as a
 * bottom sheet like the filter sheet (the short phone card's "Legende
 * anzeigen" opens the same sheet). The legend-only mode is that phone sheet.
 * The width at the moment of the click decides, and the chip's accessible
 * name follows the width: "Einführung und Legende anzeigen" from 768 px,
 * "Legende anzeigen" below.
 *
 * - Storage: one sessionStorage key (STORAGE_KEY), written when the card is
 *   shown, so it appears once per tab session and again on the next visit.
 *   No cookie, no localStorage, nothing in the URL. Blocked storage: the card
 *   shows on every home view and can still be closed.
 * - No flash: the markup is rendered hidden and only this script shows it,
 *   so with JavaScript off nothing shows, and a visitor who has seen it never
 *   sees it appear. The card waits for the map loading notice to go (both
 *   would otherwise share the middle of a narrow map); the chip shows as soon
 *   as the map controls exist.
 * - Place: the card goes into the map's top-left control corner after the
 *   search box (or the filter button), so Tab reaches it after the search box
 *   and before the markers-in-view list and the map content; the map keyboard
 *   hint (map-a11y.js) moves below it. The chip goes into the bottom-left
 *   corner, before the zoom and locate controls in the tab order.
 * - Focus: showing the card on the first view never moves focus. "Zur
 *   Karte" moves focus to the map, "Einstiegsort suchen" to the search box,
 *   and the X (or Escape) to the map on the first view. The chip moves focus
 *   to the X of what it opened (the card or the sheet); the X or Escape then
 *   return it to the chip. "Legende anzeigen" moves focus to the sheet's X,
 *   and closing the sheet returns it to the chip (the card it came from has
 *   gone). The sheet is as tall as the search results pane on phones and
 *   its legend scrolls below the title: Tab goes from the X to that scroll
 *   area, whose arrow and page keys scroll it.
 * - Other map panels: opening the filter panel, opening a popup or typing a
 *   search closes the card or legend (they would cover each other), and the
 *   chip hides while the filter panel is open. The phone legend sheet sends
 *   'pbmapsheet' on document, so the search results pane steps aside for it
 *   as it does for the filter sheet (search-results.js).
 */
(function(global) {
  'use strict';

  var STORAGE_KEY = 'pbwelcome:v1:seen';
  var SHEET_EVENT = 'pbmapsheet';
  // Phones: the legend is a bottom sheet (_home-welcome.scss
  // $home-welcome-sheet-max-width, the filter sheet's breakpoint).
  var PHONE_QUERY = '(max-width: 767.98px)';

  function getStorage() {
    try {
      return global.sessionStorage || null;
    } catch (e) {
      return null;
    }
  }

  function hasSeen(store) {
    try {
      return !!store && store.getItem(STORAGE_KEY) === '1';
    } catch (e) {
      return false;
    }
  }

  function markSeen(store) {
    try {
      if (store) store.setItem(STORAGE_KEY, '1');
    } catch (e) {
      // Full or blocked storage: the card shows again next time.
    }
  }

  function focusNoScroll(el) {
    if (!el || typeof el.focus !== 'function') return;
    try {
      el.focus({ preventScroll: true });
    } catch (e) {
      el.focus();
    }
  }

  function isEscape(e) {
    return e.key === 'Escape' || e.key === 'Esc';
  }

  /**
   * Wires the card and the chip to a map whose controls exist.
   *
   * @param {L.Map} map
   * @param {Document} doc
   * @param {Object} [options] - storage: a Storage to use instead of sessionStorage
   * @returns {Object|null} the controller, or null when the markup or map is missing
   */
  function attach(map, doc, options) {
    options = options || {};
    var store = 'storage' in options ? options.storage : getStorage();
    var slot = doc.querySelector('.home-welcome-slot');
    var section = slot && slot.querySelector('.home-welcome');
    var chip = doc.querySelector('.home-welcome-chip');
    var corners = map && map._controlCorners;
    if (!slot || !section || !chip || !corners || !corners.topleft || !corners.bottomleft) return null;

    var container = map.getContainer();
    var topLeft = corners.topleft;
    var closeBtn = section.querySelector('.home-welcome-close');
    var exploreBtn = section.querySelector('.home-welcome-explore');
    var searchBtn = section.querySelector('.home-welcome-search');
    var legendBtn = section.querySelector('.home-welcome-show-legend');
    var legendArea = section.querySelector('.home-welcome-legend');
    var searchInput = doc.getElementById('spot-search-input');
    var phone = typeof global.matchMedia === 'function' ? global.matchMedia(PHONE_QUERY) : null;

    var open = false;
    var shownOnce = false;
    var mode = 'intro';
    // Where the X and Escape send focus from the intro: the map on the
    // first view, the chip when the chip opened the card.
    var returnTo = 'map';
    var filterOpen = !!(global.PaddelbuchFilterPanel && global.PaddelbuchFilterPanel.isExpanded &&
      global.PaddelbuchFilterPanel.isExpanded());

    // After the last control of the corner (search box, else filter
    // button), ahead of the keyboard hint, which is not a control.
    var controls = topLeft.querySelectorAll('.leaflet-control');
    var anchor = controls.length ? controls[controls.length - 1] : null;
    topLeft.insertBefore(slot, anchor ? anchor.nextSibling : topLeft.firstChild);
    corners.bottomleft.appendChild(chip);
    if (global.L && global.L.DomEvent) {
      global.L.DomEvent.disableClickPropagation(section);
      global.L.DomEvent.disableScrollPropagation(section);
      global.L.DomEvent.disableClickPropagation(chip);
    }
    // No search box in this build or it failed to start: no search button.
    if (searchBtn && !searchInput) searchBtn.parentNode.removeChild(searchBtn);

    function setMode(next) {
      mode = next;
      section.setAttribute('data-mode', next);
      section.setAttribute('aria-labelledby', section.getAttribute('data-label-' + next));
      var label = closeBtn.getAttribute('data-label-' + next);
      closeBtn.setAttribute('aria-label', label);
      closeBtn.setAttribute('title', label);
      // The legend sheet scrolls inside below its title and has nothing
      // focusable of its own: a tab stop, named by the sheet's title, so the
      // keyboard can scroll it. Not in the intro, where the card scrolls.
      if (legendArea) {
        if (next === 'legend') {
          legendArea.setAttribute('tabindex', '0');
          legendArea.setAttribute('role', 'group');
          legendArea.setAttribute('aria-labelledby', 'home-welcome-legend-title');
        } else {
          legendArea.removeAttribute('tabindex');
          legendArea.removeAttribute('role');
          legendArea.removeAttribute('aria-labelledby');
        }
      }
      topLeft.classList.toggle('home-welcome-legend-open', open && next === 'legend');
    }

    function sheetEvent(expanded) {
      if (typeof global.CustomEvent !== 'function') return;
      doc.dispatchEvent(new global.CustomEvent(SHEET_EVENT, { detail: { expanded: expanded } }));
    }

    function syncChip() {
      chip.hidden = open || filterOpen || !shownOnce;
    }

    function isPhone() {
      return !!phone && phone.matches;
    }

    // The chip's name says what it opens at the current width.
    function syncChipLabel() {
      var label = chip.getAttribute(isPhone() ? 'data-label-phone' : 'data-label-wide');
      if (label) chip.setAttribute('aria-label', label);
    }

    function show(next) {
      var wasLegend = open && mode === 'legend';
      open = true;
      shownOnce = true;
      slot.hidden = false;
      setMode(next);
      syncChip();
      markSeen(store);
      if ((next === 'legend') !== wasLegend) sheetEvent(next === 'legend');
    }

    /**
     * @param {string|null} target - 'map', 'search', 'chip' or null (focus
     *   stays where it is, unless it was inside the card, which is hidden now)
     */
    function close(target) {
      if (!open) return;
      var wasLegend = mode === 'legend';
      var hadFocus = section.contains(doc.activeElement);
      open = false;
      slot.hidden = true;
      topLeft.classList.remove('home-welcome-legend-open');
      syncChip();
      if (wasLegend) sheetEvent(false);
      if (!target && hadFocus) target = wasLegend ? 'chip' : returnTo;
      if (target === 'map') focusNoScroll(container);
      else if (target === 'search') focusNoScroll(searchInput);
      else if (target === 'chip') focusNoScroll(chip);
    }

    function closeFromUser() {
      close(mode === 'legend' ? 'chip' : returnTo);
    }

    function openLegend() {
      show('legend');
      focusNoScroll(closeBtn);
    }

    // The chip, from 768 px: the whole card again, as on the first view.
    // The seen flag stays set.
    function reopen() {
      returnTo = 'chip';
      show('intro');
      focusNoScroll(closeBtn);
    }

    // The chip: the legend sheet on phones, else the card; the width at the
    // click decides, so a window resized across the breakpoint gets what
    // its chip name says.
    function fromChip() {
      if (isPhone()) openLegend();
      else reopen();
    }

    closeBtn.addEventListener('click', closeFromUser);
    if (exploreBtn) exploreBtn.addEventListener('click', function() { close('map'); });
    if (searchBtn) searchBtn.addEventListener('click', function() { close('search'); });
    if (legendBtn) legendBtn.addEventListener('click', openLegend);
    chip.addEventListener('click', fromChip);
    syncChipLabel();
    if (phone && typeof phone.addEventListener === 'function') phone.addEventListener('change', syncChipLabel);

    section.addEventListener('keydown', function(e) {
      if (!isEscape(e) || !open) return;
      closeFromUser();
      e.preventDefault();
      e.stopPropagation();
    });
    // Escape with nothing focused (just after page load) closes the intro too.
    doc.addEventListener('keydown', function(e) {
      if (!isEscape(e) || !open) return;
      var active = doc.activeElement;
      if (active && active !== doc.body && active !== doc.documentElement) return;
      close(null);
    });

    doc.addEventListener('pbfilterpanel', function(e) {
      filterOpen = !!(e && e.detail && e.detail.expanded);
      if (filterOpen) close(null);
      syncChip();
    });
    if (typeof map.on === 'function') map.on('popupopen', function() { close(null); });
    if (searchInput) searchInput.addEventListener('input', function() { close(null); });

    return {
      showIntro: function() {
        if (open || filterOpen) {
          shownOnce = true;
          syncChip();
          return;
        }
        show('intro');
      },
      showChip: function() {
        shownOnce = true;
        syncChip();
      },
      openLegend: openLegend,
      reopen: reopen,
      close: close,
      isOpen: function() { return open; },
      getMode: function() { return mode; }
    };
  }

  /**
   * Calls `fn` once the map loading notice is hidden (straight away when it
   * already is, or when the map has none).
   */
  function whenLoaded(container, fn) {
    var notice = container && container.querySelector('[data-map-loading]');
    if (!notice || notice.hidden || typeof global.MutationObserver !== 'function') {
      fn();
      return;
    }
    var observer = new global.MutationObserver(function() {
      if (!notice.hidden) return;
      observer.disconnect();
      fn();
    });
    observer.observe(notice, { attributes: true, attributeFilter: ['hidden'] });
  }

  /**
   * Starts the card on the home map: the chip for a visitor who has seen the
   * card in this tab, else the card once the map has loaded.
   *
   * @param {L.Map} map
   * @param {Document} doc
   * @param {Object} [options] - as attach
   * @returns {Object|null} the controller
   */
  function start(map, doc, options) {
    var store = options && 'storage' in options ? options.storage : getStorage();
    var controller = attach(map, doc, { storage: store });
    if (!controller) return null;
    if (hasSeen(store)) {
      controller.showChip();
    } else {
      whenLoaded(map.getContainer(), controller.showIntro);
    }
    return controller;
  }

  function boot() {
    var map = global.paddelbuchMap;
    if (!map || !map._controlCorners) return;
    var corner = map._controlCorners.topleft;
    if (corner && corner.querySelector('.filter-panel')) {
      start(map, document);
    } else if (typeof map.once === 'function') {
      map.once('pbcontrolsready', function() { start(map, document); });
    }
  }

  var api = {
    attach: attach,
    start: start,
    hasSeen: hasSeen,
    STORAGE_KEY: STORAGE_KEY,
    SHEET_EVENT: SHEET_EVENT
  };
  global.PaddelbuchHomeWelcome = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', boot);
    } else {
      boot();
    }
  }
})(typeof window !== 'undefined' ? window : this);
