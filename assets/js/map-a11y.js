/**
 * Map Accessibility Module
 *
 * Keyboard and screen-reader behaviour shared by every Leaflet map on the site
 * (home, detail pages, data-quality dashboards):
 *
 * - When a popup opens, focus moves into it (its title, which carries
 *   tabindex="-1"), so a keyboard or screen-reader user lands on the content
 *   they asked for.
 * - Escape inside an open popup closes it, and focus returns to the element
 *   that opened it (for example an entry of the markers-in-view list). Closing
 *   a popup with its close button returns focus the same way.
 *
 * Nothing here changes what a mouse or touch user sees: focus is moved with
 * preventScroll, and a programmatic focus after a pointer interaction does not
 * match :focus-visible, so no focus ring is drawn for them.
 */

(function(global) {
  'use strict';

  var FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]';

  /**
   * Focuses an element without scrolling any ancestor. Leaflet's container is
   * overflow:hidden, and a plain focus() can still scroll it, which would shift
   * the map.
   *
   * @param {HTMLElement} el
   */
  function focusWithoutScroll(el) {
    if (!el || typeof el.focus !== 'function') return;
    try {
      el.focus({ preventScroll: true });
    } catch (e) {
      el.focus();
    }
  }

  /**
   * Picks the element inside an open popup that should receive focus: the
   * popup title (tabindex="-1"), else the first focusable element that is not
   * Leaflet's close button, else the content element made focusable.
   *
   * @param {HTMLElement} popupEl - The popup's root element
   * @returns {HTMLElement|null}
   */
  function findPopupFocusTarget(popupEl) {
    if (!popupEl || typeof popupEl.querySelector !== 'function') return null;
    var title = popupEl.querySelector('.popup-title [tabindex="-1"]');
    if (title) return title;

    var candidates = popupEl.querySelectorAll(FOCUSABLE);
    for (var i = 0; i < candidates.length; i++) {
      if (!candidates[i].classList.contains('leaflet-popup-close-button')) {
        return candidates[i];
      }
    }

    var content = popupEl.querySelector('.leaflet-popup-content');
    if (content) {
      content.setAttribute('tabindex', '-1');
      return content;
    }
    return null;
  }

  /**
   * Resolves where focus should go back to when a popup closes. The opener may
   * have been re-rendered while the popup was open (the markers-in-view list
   * rebuilds itself on moveend), so an element carrying data-pb-focus-key is
   * looked up again by that key. Falls back to the map container.
   *
   * @param {Object} record - { el, key }
   * @param {HTMLElement} container - The map container
   * @returns {HTMLElement}
   */
  function resolveOpener(record, container) {
    if (record && record.el && record.el.isConnected) return record.el;
    if (record && record.key && container && typeof container.querySelector === 'function') {
      var all = container.querySelectorAll('[data-pb-focus-key]');
      for (var i = 0; i < all.length; i++) {
        if (all[i].getAttribute('data-pb-focus-key') === record.key) return all[i];
      }
    }
    return container;
  }

  /**
   * Wires popup focus management and Escape-to-close onto a Leaflet map.
   * Safe to call more than once; the second call is a no-op.
   *
   * @param {L.Map} map
   * @returns {L.Map} the same map
   */
  function attachKeyboard(map) {
    if (!map || map._pbA11yKeyboard) return map;
    map._pbA11yKeyboard = true;

    var container = map.getContainer();
    var opener = null;      // { el, key } of the element focused when the popup opened
    var focusedInto = null; // the popup we moved focus into

    map.on('popupopen', function(e) {
      var popup = e && e.popup;
      var popupEl = popup && typeof popup.getElement === 'function' ? popup.getElement() : null;
      if (!popupEl) return;

      var active = document.activeElement;
      if (active && active !== document.body && !popupEl.contains(active)) {
        opener = { el: active, key: active.getAttribute('data-pb-focus-key') };
      } else if (!opener) {
        opener = { el: container, key: null };
      }

      var target = findPopupFocusTarget(popupEl);
      if (target) {
        focusWithoutScroll(target);
        focusedInto = popup;
      }
    });

    map.on('popupclose', function(e) {
      var popup = e && e.popup;
      if (!popup || popup !== focusedInto) return;
      focusedInto = null;
      var record = opener;
      opener = null;
      // Leaflet removes the popup element before it fires popupclose, so a
      // focus that was inside the popup has already fallen back to <body>.
      // Only then is focus returned; a click elsewhere on the map has already
      // put focus where the user clicked and is left alone.
      var active = document.activeElement;
      if (!active || active === document.body) {
        focusWithoutScroll(resolveOpener(record, container));
      }
    });

    container.addEventListener('keydown', function(e) {
      if (e.key !== 'Escape' && e.key !== 'Esc') return;
      var popup = map._popup;
      if (!popup || !map.hasLayer(popup)) return;
      var popupEl = popup.getElement();
      if (!popupEl || !popupEl.contains(e.target)) return;

      var record = opener;
      opener = null;
      focusedInto = null;
      map.closePopup();
      focusWithoutScroll(resolveOpener(record, container));
      e.preventDefault();
      e.stopPropagation();
    });

    return map;
  }

  var api = {
    attachKeyboard: attachKeyboard,
    findPopupFocusTarget: findPopupFocusTarget,
    resolveOpener: resolveOpener
  };

  global.PaddelbuchMapA11y = api;

  // Dual_Export: same API object for Node/Jest.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }

})(typeof window !== 'undefined' ? window : this);
