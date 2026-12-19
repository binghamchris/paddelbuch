/**
 * Map Accessibility Module
 *
 * Keyboard and screen-reader behaviour shared by every Leaflet map on the site
 * (home, detail pages, data-quality dashboards):
 *
 * - Markers get an accessible name built from their data (nameMarker) and are
 *   created with keyboard:false by their callers, so they are not tab stops;
 *   the markers-in-view list (markers-in-view.js) is the keyboard path to them.
 * - Leaflet's controls move in front of the map pane in the DOM
 *   (moveControlsFirst), so the search box and filter button are reached
 *   before any map content.
 * - When a popup opens from the keyboard, focus moves into it, onto its
 *   primary action (findPopupFocusTarget: 'Weitere Details' / 'More
 *   details'), or the close button when it has no action, never the
 *   heading. A mouse or touch open leaves focus alone.
 * - On the focused map, + and - zoom one level by the typed character, on
 *   every keyboard layout (zoomStepForKey); Leaflet's keyCode-based zoom
 *   keys are turned off, its arrow-key panning stays (disableLeafletZoomKeys).
 * - Escape inside an open popup closes it, and focus returns to the element
 *   that opened it (for example an entry of the markers-in-view list). Closing
 *   a popup with its close button returns focus the same way.
 *
 * Nothing here changes what a mouse or touch user sees: focus is only moved
 * after keyboard input, and always with preventScroll.
 */

(function(global) {
  'use strict';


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
   * Picks the element inside an open popup that should receive focus:
   * 1. the primary action, the 'Weitere Details' / 'More details' link
   *    (a.popup-btn.popup-btn-right: spot, rejected spot, obstacle, notice and
   *    dashboard popups);
   * 2. else the first other action link (a.popup-btn);
   * 3. else Leaflet's close button (popups with no action, such as protected
   *    areas);
   * 4. else the content element made focusable (a popup without a close
   *    button and without actions).
   * Never the heading: it has no action.
   *
   * @param {HTMLElement} popupEl - The popup's root element
   * @returns {HTMLElement|null}
   */
  function findPopupFocusTarget(popupEl) {
    if (!popupEl || typeof popupEl.querySelector !== 'function') return null;
    var target = popupEl.querySelector('.leaflet-popup-content a.popup-btn.popup-btn-right[href]') ||
      popupEl.querySelector('.leaflet-popup-content a.popup-btn[href]') ||
      popupEl.querySelector('.leaflet-popup-close-button');
    if (target) return target;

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
    // The map first, then the page: the search results pane, which can open
    // a popup, sits beside the map, outside its container.
    var scopes = [container, typeof document !== 'undefined' ? document : null];
    for (var s = 0; record && record.key && s < scopes.length; s++) {
      if (!scopes[s] || typeof scopes[s].querySelectorAll !== 'function') continue;
      var all = scopes[s].querySelectorAll('[data-pb-focus-key]');
      for (var i = 0; i < all.length; i++) {
        if (all[i].getAttribute('data-pb-focus-key') === record.key) return all[i];
      }
    }
    return container;
  }

  // Last input modality on the page. Focus moves into a popup only when the
  // popup was opened from the keyboard (an entry of the markers-in-view list,
  // or a key press on a focused control). A mouse or touch open leaves focus
  // where it was, exactly as before: browsers may draw a focus ring on a
  // programmatically focused title even after a click, and mouse and touch
  // users must see no change.
  var lastInput = 'keyboard';
  var MAP_KEYBOARD_FOCUS = 'pb-map-keyboard-focus';
  if (typeof document !== 'undefined' && document.addEventListener) {
    var setPointer = function() { lastInput = 'pointer'; };
    document.addEventListener('keydown', function() { lastInput = 'keyboard'; }, true);
    document.addEventListener('mousedown', setPointer, true);
    document.addEventListener('pointerdown', setPointer, true);
    document.addEventListener('touchstart', setPointer, true);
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
      localizePopupClose(popupEl);
      if (lastInput !== 'keyboard') return;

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
      // Where focus is now decides whether to return it. On <body>: the
      // popup element is gone already, so return it. Inside the closing
      // popup: Leaflet keeps the element in the DOM for 200 ms while it
      // fades, so a keyboard close (Enter on the x) still has focus on the
      // x and would drop to <body> when the element is removed; return it
      // now. A pointer close and a click elsewhere on the map leave focus
      // where it is, as before.
      var active = document.activeElement;
      var popupEl = typeof popup.getElement === 'function' ? popup.getElement() : null;
      var inClosingPopup = lastInput === 'keyboard' && popupEl && active && popupEl.contains(active);
      if (!active || active === document.body || inClosingPopup) {
        focusWithoutScroll(resolveOpener(record, container));
      }
    });

    // Keyboard focus on the map itself: the class drives the map's focus
    // ring and keyboard hint (_a11y.scss). :focus-visible cannot, because
    // Leaflet focuses the container from script on mousedown, and Chromium
    // counts that focus as visible. On when the container gains focus from
    // the keyboard, or takes a key press while focused; off on blur and on
    // any pointer press.
    var hint = addKeyboardHint(map);
    var setMapFocus = function(on) {
      if (on) {
        // Keep the hint below every top-left control, including ones added
        // after this ran (filter panel, search box). It is display:none until
        // the class is set, so moving it changes nothing on screen.
        var corner = map._controlCorners && map._controlCorners.topleft;
        if (hint && corner && corner.lastChild !== hint) corner.appendChild(hint);
        container.classList.add(MAP_KEYBOARD_FOCUS);
      } else {
        container.classList.remove(MAP_KEYBOARD_FOCUS);
      }
    };
    container.addEventListener('focus', function() { setMapFocus(lastInput === 'keyboard'); });
    container.addEventListener('blur', function() { setMapFocus(false); });
    container.addEventListener('mousedown', function() { setMapFocus(false); }, true);
    container.addEventListener('pointerdown', function() { setMapFocus(false); }, true);
    container.addEventListener('touchstart', function() { setMapFocus(false); }, true);
    container.addEventListener('keydown', function(e) {
      if (e.target === container && document.activeElement === container) setMapFocus(true);
    });

    disableLeafletZoomKeys(map);
    container.addEventListener('keydown', function(e) {
      // Only on the map itself: not in the search box, filter panel, item
      // list or a popup, which are all inside the container.
      if (e.target !== container) return;
      if (map.keyboard && typeof map.keyboard.enabled === 'function' && !map.keyboard.enabled()) return;
      var step = zoomStepForKey(e);
      if (!step) return;
      var next = nextZoom(map.getZoom(), step, map.getMinZoom(), map.getMaxZoom());
      if (next !== map.getZoom()) map.setZoom(next);
      e.preventDefault();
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

  /**
   * Zoom step for a key press on the focused map, read from the typed
   * character (e.key), so it works on every keyboard layout: on Swiss
   * German/French/Italian keyboards '+' is Shift+1 (keyCode 49), which
   * Leaflet's keyCode table does not know. '+' and '=' zoom in, '-' and '_'
   * zoom out, the numpad keys type the same characters. Always one level:
   * Shift does not change the step (Leaflet zoomed 3 levels with Shift, and
   * '+' needs Shift on many layouts). With Ctrl, Meta or Alt held nothing
   * happens, so browser zoom and OS shortcuts keep working.
   *
   * @param {KeyboardEvent} e
   * @returns {number} 1, -1 or 0 (not a zoom key)
   */
  function zoomStepForKey(e) {
    if (!e || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return 0;
    if (e.key === '+' || e.key === '=') return 1;
    if (e.key === '-' || e.key === '_') return -1;
    return 0;
  }

  /**
   * The zoom after one step, kept within the map's min and max zoom. A bound
   * that is not a number (Leaflet returns Infinity or undefined when unset)
   * does not limit.
   *
   * @param {number} current
   * @param {number} step - 1 or -1
   * @param {number} min
   * @param {number} max
   * @returns {number}
   */
  function nextZoom(current, step, min, max) {
    var z = current + step;
    if (typeof max === 'number' && !isNaN(max) && z > max) z = max;
    if (typeof min === 'number' && !isNaN(min) && z < min) z = min;
    return z;
  }

  /**
   * Turns off Leaflet's own +/- keys on one map and keeps its arrow-key
   * panning and Escape. Leaflet 1.9 (Map.Keyboard) matches e.keyCode against
   * keyCodes.zoomIn [187, 107, 61, 171] / zoomOut [189, 109, 54, 173]: no
   * match for Swiss '+' (Shift+1, keyCode 49), 3 levels with Shift, and 54 is
   * the '6' key. zoomStepForKey replaces it.
   *
   * How: the handler instance gets its own keyCodes with empty zoom lists
   * (the prototype and other maps are untouched), then _setZoomDelta rebuilds
   * its _zoomKeys lookup from them. That is the method Leaflet itself calls
   * in initialize, so this works whatever the script order and needs no
   * vendor edit. If a Leaflet upgrade renames it, the old zoom keys come
   * back alongside ours (the map would zoom twice): the unit test on
   * _zoomKeys and the Playwright zoom test catch that.
   *
   * @param {L.Map} map
   */
  function disableLeafletZoomKeys(map) {
    var kb = map && map.keyboard;
    if (!kb || !kb.keyCodes || typeof kb._setZoomDelta !== 'function') return;
    var codes = {};
    for (var k in kb.keyCodes) {
      if (Object.prototype.hasOwnProperty.call(kb.keyCodes, k)) codes[k] = kb.keyCodes[k];
    }
    codes.zoomIn = [];
    codes.zoomOut = [];
    kb.keyCodes = codes;
    kb._setZoomDelta(map.options.zoomDelta);
  }

  /**
   * Adds the keyboard hint to a map: a short note of the keys that work on
   * the focused map, in the top-left control corner below its controls. It
   * is hidden (_a11y.scss) except while the map has keyboard focus
   * (.pb-map-keyboard-focus), is never a tab stop and is not a live region;
   * the map container points at it with aria-describedby, so a screen
   * reader reads it once, when the map gets focus.
   *
   * @param {L.Map} map
   * @returns {HTMLElement|null} the hint element
   */
  function addKeyboardHint(map) {
    var container = map.getContainer();
    var corner = map._controlCorners && map._controlCorners.topleft;
    if (!container || !corner) return null;
    var id = 'pb-map-keyboard-hint-' + (global.L && global.L.stamp ? global.L.stamp(map) : '0');
    var hint = document.getElementById(id);
    if (hint) return hint;
    hint = document.createElement('div');
    hint.className = 'map-keyboard-hint';
    hint.id = id;
    var text = document.createElement('p');
    text.className = 'map-keyboard-hint-text';
    text.textContent = getStrings().keyboardHint;
    hint.appendChild(text);
    corner.appendChild(hint);
    var describedBy = container.getAttribute('aria-describedby');
    container.setAttribute('aria-describedby', describedBy ? describedBy + ' ' + id : id);
    return hint;
  }

  // Fallbacks for a page without the #map-a11y-config block. The block
  // (_includes/map-a11y-config.html) carries the same strings from _i18n.
  var DEFAULT_STRINGS = {
    de: {
      markerSpot: 'Einstiegsort: %{name}, %{type}',
      markerNoEntry: 'Ort ohne Zutritt: %{name}',
      markerNotice: 'Gew\u00e4sserereignis: %{name}',
      markerObstacle: 'Hindernis: %{name}',
      markerSpotAge: 'Einstiegsort: %{name}, %{age}',
      inViewToggle: 'Eintr\u00e4ge im Kartenausschnitt (%{count})',
      inViewCapped: '%{shown} von %{total} angezeigt, die der Kartenmitte n\u00e4chstgelegenen zuerst. Zoomen Sie hinein, um weitere zu sehen.',
      inViewEmpty: 'Keine Eintr\u00e4ge im Kartenausschnitt.',
      keyboardHint: 'Pfeiltasten: verschieben, + / -: zoomen, Esc: Popup schliessen, Tab: Steuerung und Eintr\u00e4ge',
      loading: 'Karte wird geladen...',
      loadingSlow: 'Die Karte l\u00e4dt langsam',
      loadingSlowHint: 'Bitte warten Sie noch einen Moment, oder versuchen Sie es erneut.',
      loadingFailed: 'Kartendaten konnten nicht geladen werden',
      loadingFailedHint: 'Pr\u00fcfen Sie Ihre Verbindung und versuchen Sie es erneut.',
      loadingRetry: 'Erneut versuchen',
      filterTitle: 'Filter',
      filterClose: 'Filter schliessen',
      zoomIn: 'Hineinzoomen',
      zoomOut: 'Herauszoomen',
      popupClose: 'Popup schliessen',
      locateTitle: 'Meinen Standort anzeigen',
      locateOutside: 'Sie befinden sich offenbar ausserhalb des Kartenbereichs',
      improveMap: 'Karte verbessern',
      leafletTitle: 'Eine JavaScript-Bibliothek f\u00fcr interaktive Karten',
      osmContributors: 'OpenStreetMap-Mitwirkende'
    },
    en: {
      markerSpot: 'Spot: %{name}, %{type}',
      markerNoEntry: 'No entry: %{name}',
      markerNotice: 'Waterway event notice: %{name}',
      markerObstacle: 'Obstacle: %{name}',
      markerSpotAge: 'Spot: %{name}, %{age}',
      inViewToggle: 'Items in map view (%{count})',
      inViewCapped: 'Showing %{shown} of %{total}, nearest to the map centre first. Zoom in to see more.',
      inViewEmpty: 'No items in map view.',
      keyboardHint: 'Arrow keys: move, + / -: zoom, Esc: close popup, Tab: controls and items',
      loading: 'Loading map...',
      loadingSlow: 'The map is loading slowly',
      loadingSlowHint: 'Please wait a moment longer, or try again.',
      loadingFailed: 'Map data could not be loaded',
      loadingFailedHint: 'Check your connection and try again.',
      loadingRetry: 'Try again',
      filterTitle: 'Filters',
      filterClose: 'Close filters',
      zoomIn: 'Zoom in',
      zoomOut: 'Zoom out',
      popupClose: 'Close popup',
      locateTitle: 'Show my location',
      locateOutside: 'You seem to be outside the boundaries of the map',
      improveMap: 'Improve this map',
      leafletTitle: 'A JavaScript library for interactive maps',
      osmContributors: 'OpenStreetMap contributors'
    }
  };

  var cachedStrings = null;

  /**
   * Returns the localised strings: the #map-a11y-config block merged over the
   * built-in defaults for the page language.
   *
   * @returns {Object}
   */
  function getStrings() {
    if (cachedStrings) return cachedStrings;
    var lang = (document.documentElement && document.documentElement.lang) === 'en' ? 'en' : 'de';
    var result = {};
    var defaults = DEFAULT_STRINGS[lang];
    for (var k in defaults) {
      if (Object.prototype.hasOwnProperty.call(defaults, k)) result[k] = defaults[k];
    }
    var el = document.getElementById('map-a11y-config');
    if (el) {
      try {
        var parsed = JSON.parse(el.textContent);
        for (var key in parsed) {
          if (Object.prototype.hasOwnProperty.call(parsed, key) &&
              typeof parsed[key] === 'string' && parsed[key] !== '') {
            result[key] = parsed[key];
          }
        }
      } catch (e) {
        // Malformed block: keep the defaults.
      }
    }
    cachedStrings = result;
    return result;
  }

  /**
   * Fills %{key} placeholders. A missing or empty value is dropped together
   * with the ", " that introduced it, so "Spot: A, %{type}" with no type
   * becomes "Spot: A" rather than "Spot: A, ".
   *
   * @param {string} template
   * @param {Object} vars
   * @returns {string}
   */
  function formatLabel(template, vars) {
    vars = vars || {};
    var out = String(template || '').replace(/(,\s*)?%\{(\w+)\}/g, function(match, sep, key) {
      var value = Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : null;
      if (value === null || value === undefined || String(value).trim() === '') return '';
      return (sep || '') + String(value).trim();
    });
    return out.replace(/\s+/g, ' ').trim();
  }

  /**
   * Gives a marker (or another layer with a popup, such as an obstacle's
   * GeoJSON layer) an accessible name. Leaflet writes options.alt onto an
   * image icon; a div icon (composite or dashboard shape) gets role="img" and
   * aria-label on its element, unless its markup already carries a name.
   * options.alt is also what the markers-in-view list shows.
   *
   * @param {L.Marker} marker
   * @param {string} label
   * @returns {L.Marker}
   */
  function nameMarker(marker, label) {
    if (!marker || !label) return marker;
    marker.options.alt = label;
    var apply = function() {
      var el = typeof marker.getElement === 'function' ? marker.getElement() : null;
      if (!el) return;
      if (el.tagName === 'IMG') {
        el.alt = label;
      } else if (!el.querySelector('[aria-label]')) {
        el.setAttribute('role', 'img');
        el.setAttribute('aria-label', label);
      }
    };
    marker.on('add', apply);
    apply();
    return marker;
  }

  /**
   * Moves Leaflet's control container in front of the map pane in the DOM, so
   * the controls (search box, filter button, zoom) come before map content in
   * the tab order. Both are absolutely positioned with their own z-index
   * (controls 1000, panes 400), so where they sit and what paints on top does
   * not change.
   *
   * @param {L.Map} map
   * @returns {L.Map}
   */
  function moveControlsFirst(map) {
    var container = map && map.getContainer && map.getContainer();
    var controls = map && map._controlContainer;
    if (!container || !controls || controls.parentNode !== container) return map;
    if (container.firstChild !== controls) {
      container.insertBefore(controls, container.firstChild);
    }
    return map;
  }

  // Leaflet's own control strings are English. These helpers give the map
  // controls the page language from getStrings() (UX finding C37).

  function escapeAttr(value) {
    return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  /**
   * Options for L.control.zoom with localised button titles.
   *
   * @param {string} position - Leaflet control position
   * @returns {Object}
   */
  function zoomControlOptions(position) {
    var s = getStrings();
    return { position: position, zoomInTitle: s.zoomIn, zoomOutTitle: s.zoomOut };
  }

  /**
   * Replaces the English title of Leaflet's attribution prefix link
   * ("A JavaScript library for interactive maps") with the localised one.
   *
   * @param {L.Control.Attribution} control
   * @returns {L.Control.Attribution}
   */
  function localizeAttribution(control) {
    if (!control || typeof control.setPrefix !== 'function') return control;
    var L = global.L;
    var prefix = L && L.Control && L.Control.Attribution && L.Control.Attribution.prototype.options.prefix;
    if (typeof prefix !== 'string' || prefix === '') return control;
    control.setPrefix(prefix.replace(/title="[^"]*"/, 'title="' + escapeAttr(getStrings().leafletTitle) + '"'));
    return control;
  }

  /**
   * Gives a popup's close button (Leaflet: aria-label "Close popup") the
   * localised name.
   *
   * @param {HTMLElement} popupEl
   */
  function localizePopupClose(popupEl) {
    var btn = popupEl && typeof popupEl.querySelector === 'function' ?
      popupEl.querySelector('.leaflet-popup-close-button') : null;
    if (btn) btn.setAttribute('aria-label', getStrings().popupClose);
  }

  var api = {
    attachKeyboard: attachKeyboard,
    zoomControlOptions: zoomControlOptions,
    localizeAttribution: localizeAttribution,
    localizePopupClose: localizePopupClose,
    getStrings: getStrings,
    formatLabel: formatLabel,
    nameMarker: nameMarker,
    moveControlsFirst: moveControlsFirst,
    _resetStrings: function() { cachedStrings = null; },
    findPopupFocusTarget: findPopupFocusTarget,
    resolveOpener: resolveOpener,
    addKeyboardHint: addKeyboardHint,
    zoomStepForKey: zoomStepForKey,
    nextZoom: nextZoom,
    disableLeafletZoomKeys: disableLeafletZoomKeys,
    MAP_KEYBOARD_FOCUS: MAP_KEYBOARD_FOCUS
  };

  global.PaddelbuchMapA11y = api;

  // Dual_Export: same API object for Node/Jest.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }

})(typeof window !== 'undefined' ? window : this);
