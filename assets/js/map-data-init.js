/**
 * Map Data Initialization Module
 *
 * Consolidated data bootstrap logic shared by both the home page (map-init.html)
 * and detail pages (detail-map-layers.html). Reads locale-dependent dimension
 * configs and layer labels from a <script type="application/json" id="map-data-config">
 * element, attaches matchFn functions programmatically, and bootstraps the full
 * data loading pipeline (filter engine, filter panel, tile loading, moveend
 * handler, zoom layer manager).
 *
 * Requirements: 1.6, 1.7, 2.5, 2.6, 3.2, 3.3, 3.5
 */
(function() {
  'use strict';

  // Slug-based deduplication sets to prevent duplicate markers/layers
  var loadedSlugs = {
    spots: new Set(),
    notices: new Set(),
    obstacles: new Set(),
    protected: new Set()
  };

  /**
   * Populate layer groups with data from the data loader response.
   * Skips items whose slug has already been added (deduplication).
   *
   * @param {Object} data - Data object with spots, notices, obstacles, protected arrays
   */
  function populateLayers(data) {
    if (data.spots) {
      data.spots.forEach(function(spot) {
        if (spot.slug && loadedSlugs.spots.has(spot.slug)) return;
        if (spot.slug) loadedSlugs.spots.add(spot.slug);
        window.paddelbuchAddSpotMarker(spot);
      });
    }

    if (data.notices) {
      data.notices.forEach(function(notice) {
        if (notice.slug && loadedSlugs.notices.has(notice.slug)) return;
        if (notice.slug) loadedSlugs.notices.add(notice.slug);
        window.paddelbuchAddEventNoticeMarker(notice);
      });
    }

    if (data.obstacles) {
      data.obstacles.forEach(function(obstacle) {
        if (obstacle.slug && loadedSlugs.obstacles.has(obstacle.slug)) return;
        if (obstacle.slug) loadedSlugs.obstacles.add(obstacle.slug);
        window.paddelbuchAddObstacleLayer(obstacle);
      });
    }

    if (data.protected) {
      data.protected.forEach(function(area) {
        if (area.slug && loadedSlugs.protected.has(area.slug)) return;
        if (area.slug) loadedSlugs.protected.add(area.slug);
        window.paddelbuchAddProtectedAreaLayer(area);
      });
    }
  }

  /**
   * Match function lookup by dimension key.
   * These cannot be serialized to JSON so they are attached programmatically.
   */
  var matchFunctions = {
    spotType: function(meta, selected) {
      return selected.has(meta.spotType_slug);
    },
    paddleCraftType: function(meta, selected) {
      var types = meta.paddleCraftTypes || [];
      for (var i = 0; i < types.length; i++) {
        if (selected.has(types[i])) return true;
      }
      return false;
    },
    spotTipType: function(meta, selected) {
      var tipSlugs = meta.spotTipType_slugs || [];
      if (tipSlugs.length === 0) {
        return selected.has('__no_tips__');
      }
      for (var i = 0; i < tipSlugs.length; i++) {
        if (selected.has(tipSlugs[i])) return true;
      }
      return false;
    }
  };

  /**
   * Wait for map and layer groups to be available, then bootstrap data loading.
   */
  function initMapData() {
    var map = window.paddelbuchMap;
    var layerGroups = window.paddelbuchLayerGroups;

    if (!map || !layerGroups) {
      setTimeout(initMapData, 100);
      return;
    }

    // Read configuration from JSON data element
    var configEl = document.getElementById('map-data-config');
    if (!configEl) {
      console.warn('map-data-init: #map-data-config element not found');
      return;
    }

    var config = JSON.parse(configEl.textContent);
    var locale = config.locale || window.paddelbuchCurrentLocale || 'de';
    var dimensionConfigs = config.dimensionConfigs || [];
    var layerLabels = config.layerLabels || {};

    // Attach matchFn functions programmatically (cannot be serialized in JSON)
    dimensionConfigs.forEach(function(dim) {
      if (matchFunctions[dim.key]) {
        dim.matchFn = matchFunctions[dim.key];
      }
    });

    // Build layer toggle configuration for non-spot layers
    var layerToggles = [
      { key: 'noEntry', label: layerLabels.noEntry, layerGroup: layerGroups.noEntry, defaultChecked: map.hasLayer(layerGroups.noEntry), icon: '/assets/images/icons/noentry-light.svg', colorClass: 'noentry' },
      { key: 'eventNotices', label: layerLabels.eventNotices, layerGroup: layerGroups.eventNotices, defaultChecked: true, icon: '/assets/images/icons/eventnotice-light.svg', colorClass: 'eventnotice' },
      { key: 'obstacles', label: layerLabels.obstacles, layerGroup: layerGroups.obstacles, defaultChecked: true, icon: '/assets/images/icons/obstacle-light.svg', iconOnly: true },
      { key: 'protectedAreas', label: layerLabels.protectedAreas, layerGroup: layerGroups.protectedAreas, defaultChecked: true, icon: '/assets/images/icons/protectedarea-light.svg', iconOnly: true }
    ];

    // Initialize filter engine and panel.
    //
    // The semantic-search dimension is registered with the ENGINE only, never
    // with the panel: it carries no options, so the panel would render an empty
    // fieldset for it. Appending it to the engine's dimension list is what makes
    // search AND-combine with the checkbox dimensions, since evaluateMarker
    // requires every active dimension to match.
    var engineDimensions = dimensionConfigs.slice();
    var searchEnabled = !!(window.PaddelbuchSemanticSearch
      && window.PaddelbuchSemanticSearch.isConfigured());

    // Every call into the search module is treated as failable. Nothing below
    // throws today, but the initial data load happens further down this same
    // function, so an exception here would cost the map ALL of its markers --
    // the whole map lost to a search fault. A search problem may cost the user
    // search and nothing else.
    if (searchEnabled) {
      try {
        engineDimensions.push(window.PaddelbuchSemanticSearch.getDimensionConfig());
      } catch (err) {
        console.warn('Search dimension registration failed; continuing without search:', err);
        searchEnabled = false;
        engineDimensions = dimensionConfigs.slice();
      }
    }

    PaddelbuchFilterEngine.init(engineDimensions, map);

    // The filter panel is initialised exactly as it is without this feature --
    // no extra arguments, no injected markup -- so search cannot alter its
    // design, size, or behaviour.
    PaddelbuchFilterPanel.init(map, dimensionConfigs, layerToggles);

    // The search box is its own Leaflet control, sitting beside the filter
    // button rather than inside the collapsible panel.
    //
    // If this throws, the dimension may already be registered with the engine.
    // That is safe: a dimension with an empty selection is inactive and the
    // engine skips it, so it cannot hide markers.
    if (searchEnabled) {
      try {
        window.PaddelbuchSemanticSearch.createControl(map);
      } catch (err) {
        console.warn('Search control creation failed; continuing without search:', err);
        searchEnabled = false;
      }
    }

    // The filter panel and the search box exist now: home-view-memory.js
    // restores the filters, layers and search term on this event.
    if (typeof map.fire === 'function') map.fire('pbcontrolsready');

    // Initial data load for the current viewport. The map loading notice
    // (map-loading.js, optional) waits for it; a failed data tile shows its
    // retry button, which loads the current view again.
    var loading = window.PaddelbuchMapLoading ? window.PaddelbuchMapLoading.get(map) : null;
    var initialDone = false;
    if (loading) loading.expect('data');

    function loadInitialView() {
      var bounds = PaddelbuchSpatialUtils.leafletBoundsToObject(map.getBounds());
      var zoom = map.getZoom();
      return PaddelbuchDataLoader.loadDataForBounds(bounds, zoom, locale)
        .then(function(data) {
          populateLayers(data);
          var failed = typeof PaddelbuchDataLoader.failedTileCount === 'function'
            ? PaddelbuchDataLoader.failedTileCount() : 0;
          if (!failed) initialDone = true;
          if (loading) {
            if (failed) loading.fail('data');
            else loading.complete('data');
          }
          // The first view's data is on the map (home-view-memory.js waits
          // for this to reopen a popup).
          if (typeof map.fire === 'function') map.fire('pbdataloaded');
        })
        .catch(function(err) {
          console.warn('Initial map data load failed:', err);
          if (loading) loading.fail('data');
        });
    }

    if (loading) {
      loading.onRetry(function() {
        if (initialDone) return;
        if (typeof PaddelbuchDataLoader.forgetFailedTiles === 'function') {
          PaddelbuchDataLoader.forgetFailedTiles();
        }
        loadInitialView();
      });
    }

    loadInitialView();

    // Bind moveend event for subsequent viewport changes (debounced)
    map.on('moveend', function() {
      var newBounds = PaddelbuchSpatialUtils.leafletBoundsToObject(map.getBounds());
      var newZoom = map.getZoom();

      PaddelbuchDataLoader.loadDataForBoundsDebounced(newBounds, newZoom, locale, function(err, data) {
        if (err) {
          console.warn('Map data load on move failed:', err);
          return;
        }
        populateLayers(data);
      });
    });

    // Initialize zoom-based layer manager for obstacle/protected area visibility
    PaddelbuchZoomLayerManager.initZoomLayerManager(map, layerGroups, { locale: locale });
  }

  // Start initialization
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initMapData);
  } else {
    setTimeout(initMapData, 100);
  }
})();
