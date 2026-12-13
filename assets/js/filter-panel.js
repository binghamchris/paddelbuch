(function(global) {
  'use strict';

  var FilterPanelControl = null;
  var controlInstance = null;
  var panelContainer = null;
  var panelToggle = null;
  var CONTENT_ID = 'filter-panel-content';

  // Breathing room left between a popup and the controls it was moved clear of.
  var POPUP_CONTROL_GAP = 8;

  /**
   * Initialize the filter panel and add it to the map.
   *
   * @param {L.Map} map - Leaflet map instance
   * @param {Array} dimensionConfigs - Array of dimension config objects
   * @param {Array} layerToggles - Array of { key, label, layerGroup, defaultChecked }
   */
  function init(map, dimensionConfigs, layerToggles) {
    if (!map) {
      console.warn('Filter panel: map not ready, retrying...');
      setTimeout(function() { init(map, dimensionConfigs, layerToggles); }, 100);
      return;
    }

    dimensionConfigs = dimensionConfigs || [];
    layerToggles = layerToggles || [];

    FilterPanelControl = L.Control.extend({
      options: { position: 'topleft' },

      onAdd: function() {
        var container = L.DomUtil.create('div', 'filter-panel leaflet-bar');
        L.DomEvent.disableClickPropagation(container);
        L.DomEvent.disableScrollPropagation(container);

        // Toggle button
        var toggleBtn = L.DomUtil.create('button', 'filter-panel-toggle', container);
        toggleBtn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>';
        var strings = panelStrings();
        toggleBtn.setAttribute('type', 'button');
        toggleBtn.setAttribute('aria-label', strings.filterTitle);
        toggleBtn.setAttribute('aria-expanded', 'false');
        toggleBtn.setAttribute('aria-controls', CONTENT_ID);
        toggleBtn.setAttribute('data-tinylytics-event', 'filter.toggle');

        // Content area. On phones it opens as a bottom sheet
        // (_filter-panel.scss), with its own header and close button; on
        // wider screens the header is not shown and the toggle closes it.
        var content = L.DomUtil.create('div', 'filter-panel-content', container);
        content.id = CONTENT_ID;

        var sheetHeader = document.createElement('div');
        sheetHeader.className = 'filter-panel-sheet-header';
        var sheetTitle = document.createElement('p');
        sheetTitle.className = 'filter-panel-sheet-title';
        sheetTitle.textContent = strings.filterTitle;
        var closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'filter-panel-close';
        closeBtn.setAttribute('aria-label', strings.filterClose);
        closeBtn.setAttribute('title', strings.filterClose);
        closeBtn.innerHTML = '<svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 16 16" fill="currentColor"><path d="M2.146 2.854a.5.5 0 1 1 .708-.708L8 7.293l5.146-5.147a.5.5 0 0 1 .708.708L8.707 8l5.147 5.146a.5.5 0 0 1-.708.708L8 8.707l-5.146 5.147a.5.5 0 0 1-.708-.708L7.293 8z"/></svg>';
        sheetHeader.appendChild(sheetTitle);
        sheetHeader.appendChild(closeBtn);
        content.appendChild(sheetHeader);

        // Spot filter section -- one fieldset per dimension
        for (var i = 0; i < dimensionConfigs.length; i++) {
          var dim = dimensionConfigs[i];
          var fieldset = document.createElement('fieldset');
          var legend = document.createElement('legend');
          legend.textContent = dim.label;
          fieldset.appendChild(legend);

          var options = dim.options || [];
          for (var j = 0; j < options.length; j++) {
            var opt = options[j];
            var label = document.createElement('label');
            var checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.checked = true;
            checkbox.setAttribute('data-dimension', dim.key);
            checkbox.setAttribute('data-slug', opt.slug);
            checkbox.setAttribute('data-tinylytics-event', 'filter.change');
            checkbox.setAttribute('data-tinylytics-event-value', dim.key + ':' + opt.slug);

            checkbox.addEventListener('change', (function(dimKey, slug) {
              return function(e) {
                if (global.PaddelbuchFilterEngine) {
                  global.PaddelbuchFilterEngine.setOption(dimKey, slug, e.target.checked);
                  global.PaddelbuchFilterEngine.applyFilters();
                }
              };
            })(dim.key, opt.slug));

            label.appendChild(checkbox);

            // Add colored circle with icon for spot type options
            if (opt.icon && opt.colorClass) {
              var circle = document.createElement('span');
              circle.className = 'filter-icon-circle filter-icon-circle--' + opt.colorClass;
              var icon = document.createElement('img');
              icon.src = opt.icon;
              icon.alt = '';
              icon.className = 'filter-icon-circle-img';
              circle.appendChild(icon);
              label.appendChild(circle);
            } else if (opt.icon && opt.beadClass) {
              // Bead: white disc with coloured border + coloured glyph, mirroring
              // the spot tip Beads drawn on the map markers.
              var bead = document.createElement('span');
              bead.className = 'filter-icon-bead filter-icon-bead--' + opt.beadClass;
              var beadImg = document.createElement('img');
              beadImg.src = opt.icon;
              beadImg.alt = '';
              beadImg.className = 'filter-icon-bead-img';
              bead.appendChild(beadImg);
              label.appendChild(bead);
            } else if (opt.icon && opt.iconOnly) {
              var standaloneImg = document.createElement('img');
              standaloneImg.src = opt.icon;
              standaloneImg.alt = '';
              standaloneImg.className = 'filter-icon-standalone';
              label.appendChild(standaloneImg);
            }

            label.appendChild(document.createTextNode(opt.label));
            fieldset.appendChild(label);
          }

          content.appendChild(fieldset);
        }

        // Separator between spot filters and layer toggles
        if (dimensionConfigs.length > 0 && layerToggles.length > 0) {
          var separator = document.createElement('hr');
          separator.className = 'filter-panel-separator';
          content.appendChild(separator);
        }

        // Layer toggle section
        for (var k = 0; k < layerToggles.length; k++) {
          var toggle = layerToggles[k];
          var layerLabel = document.createElement('label');
          var layerCheckbox = document.createElement('input');
          layerCheckbox.type = 'checkbox';
          layerCheckbox.checked = !!toggle.defaultChecked;
          layerCheckbox.setAttribute('data-layer', toggle.key);
          layerCheckbox.setAttribute('data-tinylytics-event', 'layer.toggle');
          layerCheckbox.setAttribute('data-tinylytics-event-value', toggle.key);

          layerCheckbox.addEventListener('change', (function(tgl) {
            return function(e) {
              if (e.target.checked) {
                tgl.layerGroup.addTo(map);
              } else {
                tgl.layerGroup.remove();
              }
            };
          })(toggle));

          layerLabel.appendChild(layerCheckbox);

          // Add colored circle with icon for layer toggles that have icon metadata
          if (toggle.icon && toggle.colorClass) {
            var layerCircle = document.createElement('span');
            layerCircle.className = 'filter-icon-circle filter-icon-circle--' + toggle.colorClass;
            var layerIcon = document.createElement('img');
            layerIcon.src = toggle.icon;
            layerIcon.alt = '';
            layerIcon.className = 'filter-icon-circle-img';
            layerCircle.appendChild(layerIcon);
            layerLabel.appendChild(layerCircle);
          } else if (toggle.icon && toggle.iconOnly) {
            var standaloneIcon = document.createElement('img');
            standaloneIcon.src = toggle.icon;
            standaloneIcon.alt = '';
            standaloneIcon.className = 'filter-icon-standalone';
            layerLabel.appendChild(standaloneIcon);
          }

          layerLabel.appendChild(document.createTextNode(toggle.label));
          content.appendChild(layerLabel);
        }

        // Toggle expand/collapse
        toggleBtn.addEventListener('click', function() {
          setExpanded(!L.DomUtil.hasClass(container, 'expanded'));
        });

        // The sheet's close button (phones) closes it like the toggle and
        // returns focus to the toggle.
        closeBtn.addEventListener('click', function() {
          setExpanded(false);
          focusNoScroll(toggleBtn);
        });

        // Escape inside the open panel collapses it and returns focus to the
        // toggle button that opened it.
        container.addEventListener('keydown', function(e) {
          if (e.key !== 'Escape' && e.key !== 'Esc') return;
          if (!L.DomUtil.hasClass(container, 'expanded')) return;
          setExpanded(false);
          toggleBtn.focus();
          e.preventDefault();
          e.stopPropagation();
        });

        // Store references for popup collapse behavior
        this._container = container;
        this._toggleBtn = toggleBtn;

        return container;
      }
    });

    controlInstance = new FilterPanelControl();
    controlInstance.addTo(map);
    panelContainer = controlInstance.getContainer();
    panelToggle = controlInstance._toggleBtn;
    // Lets the corner span the map's height, so the panel's cap follows the
    // map (_filter-panel.scss).
    if (panelContainer.parentNode && panelContainer.parentNode.classList) {
      panelContainer.parentNode.classList.add('has-filter-panel');
    }

    // Collapse on popupopen so the panel does not cover popup content
    // (Requirement 5.8), then move the popup clear of the controls if it still
    // overlaps them.
    //
    // This deliberately does NOT touch the control corner's z-index. Forcing it
    // to 0 (as an earlier implementation did) drops the whole corner below
    // .leaflet-map-pane, whose stacking context sits at z-index 400 -- so every
    // marker in .leaflet-marker-pane (600) then paints OVER the filter panel and
    // the search box, and swallows clicks meant for them. That is worse than the
    // problem it solved: a popup is transient and dismissible, whereas the
    // controls are the user's only way to filter or search.
    var controlCorner = controlInstance.getContainer().parentNode;
    map.on('popupopen', function(e) {
      setExpanded(false);
      panPopupClearOfControls(map, e && e.popup, controlCorner);
    });
  }

  /**
   * Opens or closes the panel. Every open and close goes through here, so the
   * class, aria-expanded and the 'pbfilterpanel' event on document (read by
   * the search results pane, which on phones shares the screen with the
   * filter sheet) always agree.
   *
   * @param {boolean} expanded
   */
  function setExpanded(expanded) {
    if (!panelContainer) return;
    var was = L.DomUtil.hasClass(panelContainer, 'expanded');
    if (expanded) {
      L.DomUtil.addClass(panelContainer, 'expanded');
    } else {
      L.DomUtil.removeClass(panelContainer, 'expanded');
    }
    if (panelToggle) panelToggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    // The corner is a stacking context (Leaflet: z-index 1000). Raised while
    // open, so the phone sheet is drawn over the bottom-right controls.
    var corner = panelContainer.parentNode;
    if (corner && corner.classList) corner.classList.toggle('filter-panel-open', !!expanded);
    if (was !== !!expanded && typeof document !== 'undefined' && typeof CustomEvent === 'function') {
      document.dispatchEvent(new CustomEvent('pbfilterpanel', { detail: { expanded: !!expanded } }));
    }
  }

  function isExpanded() {
    return !!panelContainer && L.DomUtil.hasClass(panelContainer, 'expanded');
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
   * The panel's localised labels, from map-a11y.js when it is loaded.
   */
  function panelStrings() {
    var a11y = global.PaddelbuchMapA11y;
    var s = a11y && typeof a11y.getStrings === 'function' ? a11y.getStrings() : {};
    return {
      filterTitle: s.filterTitle || 'Filter',
      filterClose: s.filterClose || 'Filter schlie\u00dfen'
    };
  }

  /**
   * Pan the map just far enough that an open popup is not hidden behind the
   * map controls.
   *
   * The controls sit above the map's panes, which is what keeps markers from
   * covering them -- but it also means a popup opening under the control cluster
   * is clipped by it. Leaflet's own autoPan only keeps a popup inside the
   * VIEWPORT; it has no notion of a control being in the way. So once the popup
   * is placed, measure the actual overlap and shift the view by exactly that
   * much, which moves the popup out from under the controls.
   *
   * Only pans when there is a real overlap, so the common case (a popup nowhere
   * near the corner) does not move the map at all.
   *
   * @param {L.Map} map
   * @param {L.Popup} popup
   * @param {HTMLElement} corner - The Leaflet control corner holding the controls.
   */
  function panPopupClearOfControls(map, popup, corner) {
    if (!popup || typeof popup.getElement !== 'function' || !corner) {
      return;
    }
    var popupEl = popup.getElement();
    if (!popupEl || typeof popupEl.getBoundingClientRect !== 'function') {
      return;
    }
    var p = popupEl.getBoundingClientRect();
    var c = controlsRect(corner);
    if (!c.width || !c.height || !p.width || !p.height) {
      return;
    }
    var overlapX = Math.min(p.right, c.right) - Math.max(p.left, c.left);
    var overlapY = Math.min(p.bottom, c.bottom) - Math.max(p.top, c.top);
    if (overlapX <= 0 || overlapY <= 0) {
      return;
    }
    // Cap the shift so a popup taller than the map cannot fling the marker off
    // screen; a partially covered popup beats losing the spot the user clicked.
    var limit = Math.floor(map.getSize().y / 2);
    // Far enough to bring the popup's top edge below the controls. Not just
    // the overlap: a popup that starts above them (above the map, when
    // Leaflet's own autopan is still running, which this pan replaces)
    // would otherwise stay partly under them.
    var shift = Math.min(Math.ceil(c.bottom - p.top) + POPUP_CONTROL_GAP, limit);
    if (shift > 0) {
      // Negative y pans the view up, which moves the popup DOWN the screen and
      // out from under the controls.
      map.panBy([0, -shift]);
    }
  }

  /**
   * The box around the controls in a corner (its visible .leaflet-control
   * children), not the corner itself: with the filter panel the corner spans
   * the map's full height (_filter-panel.scss), so its own box would make
   * every popup below the controls look covered. Falls back to the corner's
   * box when no child has a size.
   *
   * @param {HTMLElement} corner
   * @returns {Object} left, top, right, bottom, width and height in px
   */
  function controlsRect(corner) {
    var box = null;
    var children = corner.children || [];
    for (var i = 0; i < children.length; i++) {
      var el = children[i];
      if (!el.classList || !el.classList.contains('leaflet-control')) continue;
      var r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      box = box ? {
        left: Math.min(box.left, r.left), top: Math.min(box.top, r.top),
        right: Math.max(box.right, r.right), bottom: Math.max(box.bottom, r.bottom)
      } : { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    }
    if (!box) return corner.getBoundingClientRect();
    box.width = box.right - box.left;
    box.height = box.bottom - box.top;
    return box;
  }

  global.PaddelbuchFilterPanel = {
    init: init,
    setExpanded: setExpanded,
    isExpanded: isExpanded
  };

})(typeof window !== 'undefined' ? window : this);