/**
 * Paddelbuch Dashboard Switcher Module
 *
 * Reads PaddelbuchDashboardRegistry and builds an ARIA tab list (WAI-ARIA
 * APG "Tabs" pattern) inside #dashboard-switcher: one button per dashboard,
 * each a `tab` in a `tablist` named by the switcher's data-tabs-label.
 * Manages activation/deactivation of the dashboard modules.
 *
 * Tabs and panel:
 *   - Every dashboard renders into the same title, description, legend, map
 *     and content containers, so there is one `tabpanel` (#dashboard-panel,
 *     which wraps them). All tabs aria-controls it; its aria-labelledby
 *     follows the selected tab. The map is never duplicated.
 *   - The panel has tabindex="0" (its first content, the h2, is not
 *     focusable), so Tab from the tab list goes straight to it.
 *   - Roving tabindex: only the selected tab is in the Tab order. While the
 *     arrow keys move focus inside the tab list, the Tab stop moves with it
 *     (so Tab from there goes on to the panel); when focus leaves the tab
 *     list, the stop goes back to the selected tab.
 *   - The tab list is vertical at every width (design option G: a side
 *     list beside the panel, stacked above it on narrow screens), so it has
 *     aria-orientation="vertical", and Up/Down move focus. Left/Right do the
 *     same (as before the list was vertical; harmless, nothing else on the
 *     tab list uses them).
 *   - Manual activation: Up/Down and Left/Right (wrapping), Home and End
 *     move focus between the tabs; Enter, Space or a click selects the
 *     focused tab.
 *     A map tab draws hundreds of layers (about 70 to 140 ms per tab on a
 *     fast laptop), so selecting on every arrow press would redraw the map
 *     and fire an analytics event for each tab passed on the way.
 *   - Focus stays on the tab after a switch.
 *
 * Selected tab in the URL hash (owner ruling 19 Dec 2026: a dashboard tab
 * reveals nothing about the visitor):
 *   - The hash ids are German, like every URL segment of the site, and the
 *     same in both languages: each dashboard's `hash` (#statistiken,
 *     #einstiegsort-aktualitaet, #gewaesseraktualitaet, #gewaesserabdeckung,
 *     #hindernis-portage). The module `id` stays the analytics value and
 *     the DOM id (dashboard-tab-<id>); a dashboard without `hash` uses its id.
 *   - On load, a hash naming a dashboard selects that tab; any other hash,
 *     or none, selects the first dashboard.
 *   - A user switch writes the hash with history.replaceState (no history
 *     entry; no hashchange event).
 *   - hashchange: a valid hash selects that tab, an empty hash the first
 *     dashboard; any other hash is left alone (it may be a plain anchor).
 *   - Nothing else goes in the URL; nothing is written to cookies or storage.
 *   - The header's language links follow the hash (syncLanguageLinks), so
 *     switching language opens the same tab in the other language; their
 *     hrefs always hold it, so a middle click or "open in new tab" works too.
 *     Only a valid tab id is carried, and only on this page.
 *
 * Analytics: the Tinylytics `dashboard.switch` event (value: dashboard id)
 * fires once per user switch, through PaddelbuchTinylyticsBeacon. The tab
 * buttons carry no data-tinylytics-event attribute, so clicking the
 * selected tab sends nothing, and the selection from the hash on load or on
 * hashchange sends nothing.
 *
 * First paint: the page renders the map box hidden and an invisible
 * placeholder copy of the tab list (.dashboard-switcher-placeholder, the
 * same markup as tabMarkup() below), which buildTabs() replaces (UX finding
 * N10).
 *
 * Each tab holds its name twice for the look only: the visible text, and a
 * hidden bold copy (the label's data-label, drawn by CSS with an empty
 * alternative text) that reserves the bold size, plus a chevron SVG
 * (aria-hidden) shown on the selected tab. The tab's text content and
 * accessible name are the name once.
 *
 * Container visibility logic:
 *   - usesMap true:  show #dashboard-map, hide #dashboard-content
 *   - usesMap false: hide #dashboard-map, show #dashboard-content
 *   - usesBoth true: show both #dashboard-map and #dashboard-content
 *   - #dashboard-legend is always visible (each dashboard manages its content)
 *
 * Requirements: 1.5, 1.6, 1.7, 7.2, 7.4, 7.5, 7.6
 */

(function(global) {
  'use strict';

  var TAB_ID_PREFIX = 'dashboard-tab-';
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var SWITCH_EVENT = 'dashboard.switch';

  var registry = global.PaddelbuchDashboardRegistry || [];
  var switcherEl = document.getElementById('dashboard-switcher');
  var panelEl = document.getElementById('dashboard-panel');
  var mapEl = document.getElementById('dashboard-map');
  var contentEl = document.getElementById('dashboard-content');
  var legendEl = document.getElementById('dashboard-legend');

  var activeDashboard = null;

  function findDashboard(dashboardId) {
    for (var i = 0; i < registry.length; i++) {
      if (registry[i].id === dashboardId) {
        return registry[i];
      }
    }
    return null;
  }

  /** The dashboard's id in the URL hash. */
  function hashOf(dashboard) {
    return dashboard.hash || dashboard.id;
  }

  /** The dashboard whose hash id is `hash`, or null. */
  function findByHash(hash) {
    for (var i = 0; i < registry.length; i++) {
      if (hashOf(registry[i]) === hash) {
        return registry[i];
      }
    }
    return null;
  }

  function tabButtons() {
    return switcherEl
      ? Array.prototype.slice.call(switcherEl.querySelectorAll('[data-dashboard-id]'))
      : [];
  }

  /**
   * Builds the activation context object passed to each dashboard's
   * activate() method.
   *
   * @returns {Object} context with map, contentEl, legendEl, data
   */
  function buildContext() {
    var map = (global.PaddelbuchDashboardMap && global.PaddelbuchDashboardMap.getMap)
      ? global.PaddelbuchDashboardMap.getMap()
      : null;

    return {
      map: map,
      contentEl: contentEl,
      legendEl: legendEl,
      data: global.PaddelbuchDashboardData || {}
    };
  }

  /**
   * Shows or hides the map and content containers based on the dashboard's
   * usesMap and usesBoth flags.
   *
   * @param {Object} dashboard - The dashboard module object
   */
  function updateContainerVisibility(dashboard) {
    var showMap = dashboard.usesMap || dashboard.usesBoth;
    var showContent = !dashboard.usesMap || dashboard.usesBoth;

    if (mapEl) {
      // The page renders the map box hidden (the default tab, Statistics,
      // has no map; UX finding N10), so the attribute goes as well.
      mapEl.hidden = !showMap;
      mapEl.style.display = showMap ? '' : 'none';
    }
    if (contentEl) {
      contentEl.style.display = showContent ? '' : 'none';
    }
  }

  /**
   * Deactivates the currently active dashboard, if any.
   */
  function deactivateCurrent() {
    if (activeDashboard && typeof activeDashboard.deactivate === 'function') {
      activeDashboard.deactivate();
    }
    activeDashboard = null;
  }

  /**
   * Activates a dashboard by id. Deactivates the current one first,
   * updates container visibility, calls activate(), and refreshes the
   * map size if needed.
   *
   * @param {string} dashboardId - The id of the dashboard to activate
   */
  function activateDashboard(dashboardId) {
    var dashboard = findDashboard(dashboardId);
    if (!dashboard) {
      return;
    }

    deactivateCurrent();
    updateContainerVisibility(dashboard);

    var context = buildContext();
    dashboard.activate(context);
    activeDashboard = dashboard;

    // After activating a map-based dashboard, invalidate the map size so
    // Leaflet re-measures the container (it may have been hidden).
    if ((dashboard.usesMap || dashboard.usesBoth) && context.map && typeof context.map.invalidateSize === 'function') {
      context.map.invalidateSize();
      // The first time a map tab is shown, small screens get a view of all
      // of Switzerland (dashboard-map.js).
      if (global.PaddelbuchDashboardMap && typeof global.PaddelbuchDashboardMap.frameOnFirstShow === 'function') {
        global.PaddelbuchDashboardMap.frameOnFirstShow();
      }
    }
  }

  /**
   * Marks the tab of dashboardId as selected: the `active` class (its look),
   * aria-selected, the roving tabindex, and the panel's label.
   *
   * @param {string} dashboardId - The id of the newly active dashboard
   */
  function updateActiveTab(dashboardId) {
    var buttons = tabButtons();
    for (var i = 0; i < buttons.length; i++) {
      var selected = buttons[i].getAttribute('data-dashboard-id') === dashboardId;
      buttons[i].classList.toggle('active', selected);
      buttons[i].setAttribute('aria-selected', selected ? 'true' : 'false');
      buttons[i].setAttribute('tabindex', selected ? '0' : '-1');
      if (selected && panelEl) {
        panelEl.setAttribute('aria-labelledby', buttons[i].id);
      }
    }
  }

  /**
   * Selects a dashboard (tab state, then the dashboard itself) unless it is
   * unknown or already selected.
   *
   * @param {string} dashboardId
   * @returns {boolean} true when the selection changed
   */
  function select(dashboardId) {
    if (!findDashboard(dashboardId) || (activeDashboard && activeDashboard.id === dashboardId)) {
      return false;
    }
    updateActiveTab(dashboardId);
    activateDashboard(dashboardId);
    return true;
  }

  /** The URL hash without its '#'. */
  function hashId() {
    var hash = (global.location && global.location.hash) || '';
    return hash.charAt(0) === '#' ? hash.slice(1) : hash;
  }

  /**
   * Puts the dashboard's hash id in the URL hash without adding a history
   * entry.
   *
   * @param {string} dashboardId
   */
  function writeHash(dashboardId) {
    var history = global.history;
    var location = global.location;
    var dashboard = findDashboard(dashboardId);
    if (!dashboard || !history || typeof history.replaceState !== 'function' || !location) {
      return;
    }
    try {
      history.replaceState(history.state, '', location.pathname + location.search + '#' + hashOf(dashboard));
    } catch (e) {
      // Some sandboxed contexts refuse replaceState; the switch itself worked.
    }
  }

  /**
   * Sets the hash of the header's language links (`language.switch`) to the
   * URL hash when it names a dashboard (findByHash, the same check as on
   * load), and removes it otherwise. The hash ids are the same in both
   * languages, so the page in the other language opens the same tab. Their
   * analytics attributes stay as they are.
   */
  function syncLanguageLinks() {
    var links = document.querySelectorAll('a[hreflang][data-tinylytics-event="language.switch"]');
    var dashboard = findByHash(hashId());
    for (var i = 0; i < links.length; i++) {
      var base = (links[i].getAttribute('href') || '').split('#')[0];
      links[i].setAttribute('href', dashboard ? base + '#' + hashOf(dashboard) : base);
    }
  }

  function trackSwitch(dashboardId) {
    var beacon = global.PaddelbuchTinylyticsBeacon;
    if (beacon && typeof beacon.dispatch === 'function') {
      beacon.dispatch(SWITCH_EVENT, dashboardId);
    }
  }

  /**
   * A user switch (click, or Enter/Space on the focused tab): select the
   * dashboard, record it in the hash, and send one analytics event.
   *
   * @param {string} dashboardId - The id of the clicked dashboard tab
   */
  function onTabClick(dashboardId) {
    if (!select(dashboardId)) {
      return; // Already active
    }
    writeHash(dashboardId);
    // replaceState fires no hashchange, so the language links follow here.
    syncLanguageLinks();
    trackSwitch(dashboardId);
  }

  /**
   * Arrow keys (Down/Right next, Up/Left previous, wrapping), Home and End
   * move focus between the tabs (manual activation: they do not select).
   *
   * @param {KeyboardEvent} event
   */
  function onTabKeydown(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    var buttons = tabButtons();
    var index = buttons.indexOf(event.target);
    if (index === -1) {
      return;
    }
    var count = buttons.length;
    var next;
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowRight': next = (index + 1) % count; break;
      case 'ArrowUp':
      case 'ArrowLeft': next = (index - 1 + count) % count; break;
      case 'Home': next = 0; break;
      case 'End': next = count - 1; break;
      default: return;
    }
    event.preventDefault();
    // The Tab stop follows focus while it is in the tab list, so Tab from a
    // focused (not selected) tab goes to the panel, not to the selected tab
    // further along. onTabListFocusOut puts it back on the selected tab.
    setTabStop(buttons, buttons[next]);
    buttons[next].focus();
  }

  function setTabStop(buttons, stop) {
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].setAttribute('tabindex', buttons[i] === stop ? '0' : '-1');
    }
  }

  /**
   * When focus leaves the tab list, only the selected tab is in the Tab
   * order again.
   *
   * @param {FocusEvent} event
   */
  function onTabListFocusOut(event) {
    var list = event.currentTarget;
    if (event.relatedTarget && list.contains(event.relatedTarget)) {
      return;
    }
    var buttons = tabButtons();
    var selected = null;
    for (var i = 0; i < buttons.length; i++) {
      if (buttons[i].getAttribute('aria-selected') === 'true') {
        selected = buttons[i];
      }
    }
    if (selected) {
      setTabStop(buttons, selected);
    }
  }

  /**
   * Restores the tab named by the hash (Back/Forward to a #id entry, an
   * edited URL, an in-page link). Sends no analytics event and leaves focus
   * where it is.
   */
  function onHashChange() {
    var hash = hashId();
    var dashboard = hash === '' ? registry[0] : findByHash(hash);
    if (dashboard) {
      select(dashboard.id);
    }
    syncLanguageLinks();
  }

  /**
   * Fills a tab with its label and chevron: the markup the page's
   * placeholder rows repeat (offene-daten/datenqualitaet.html).
   *
   * @param {HTMLElement} btn
   * @param {string} name
   */
  function tabMarkup(btn, name) {
    var label = document.createElement('span');
    label.className = 'dashboard-switcher-label';
    label.setAttribute('data-label', name);
    var text = document.createElement('span');
    text.textContent = name;
    label.appendChild(text);
    btn.appendChild(label);

    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'dashboard-switcher-chevron');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    var chevron = document.createElementNS(SVG_NS, 'path');
    chevron.setAttribute('fill', 'none');
    chevron.setAttribute('stroke', 'currentColor');
    chevron.setAttribute('stroke-width', '2.4');
    chevron.setAttribute('stroke-linecap', 'square');
    chevron.setAttribute('d', 'M5 2l6 6-6 6');
    svg.appendChild(chevron);
    btn.appendChild(svg);
  }

  /**
   * Builds the tab list from the registry and inserts it into
   * #dashboard-switcher; makes #dashboard-panel its tab panel.
   */
  function buildTabs() {
    if (!switcherEl || registry.length === 0) {
      return;
    }

    // The page's invisible placeholder row only held the space (N10).
    var placeholder = switcherEl.querySelector('.dashboard-switcher-placeholder');
    if (placeholder) {
      placeholder.parentNode.removeChild(placeholder);
    }

    var wrapper = document.createElement('div');
    wrapper.className = 'dashboard-switcher-buttons';
    wrapper.setAttribute('role', 'tablist');
    wrapper.setAttribute('aria-orientation', 'vertical');
    var label = switcherEl.getAttribute('data-tabs-label');
    if (label) {
      wrapper.setAttribute('aria-label', label);
    }

    for (var i = 0; i < registry.length; i++) {
      var dashboard = registry[i];

      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dashboard-switcher-btn';
      btn.id = TAB_ID_PREFIX + dashboard.id;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', 'false');
      btn.setAttribute('tabindex', '-1');
      if (panelEl) {
        btn.setAttribute('aria-controls', panelEl.id);
      }
      btn.setAttribute('data-dashboard-id', dashboard.id);
      tabMarkup(btn, typeof dashboard.getName === 'function'
        ? dashboard.getName()
        : dashboard.id);

      // Closure to capture the dashboard id
      (function(id) {
        btn.addEventListener('click', function() {
          onTabClick(id);
        });
      })(dashboard.id);

      wrapper.appendChild(btn);
    }

    wrapper.addEventListener('keydown', onTabKeydown);
    wrapper.addEventListener('focusout', onTabListFocusOut);
    switcherEl.appendChild(wrapper);

    if (panelEl) {
      panelEl.setAttribute('role', 'tabpanel');
      panelEl.setAttribute('tabindex', '0');
    }
  }

  /**
   * Initialises the switcher: builds the tabs and selects the dashboard
   * named by the URL hash, or the first one.
   */
  function init() {
    buildTabs();

    if (registry.length > 0) {
      var fromHash = findByHash(hashId());
      select(fromHash ? fromHash.id : registry[0].id);
      syncLanguageLinks();
      global.addEventListener('hashchange', onHashChange);
    }
  }

  // Expose globally for testing and direct access. activateDashboard() is a
  // programmatic switch: no hash update and no analytics event.
  global.PaddelbuchDashboardSwitcher = {
    init: init,
    activateDashboard: function(id) {
      if (!findDashboard(id)) {
        return;
      }
      updateActiveTab(id);
      activateDashboard(id);
    },
    getActiveDashboard: function() {
      return activeDashboard;
    },
    hashOf: hashOf
  };

  // Auto-initialise
  init();

})(typeof window !== 'undefined' ? window : this);
