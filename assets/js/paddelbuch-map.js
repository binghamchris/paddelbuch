/**
 * Paddelbuch Map Module
 *
 * Shared map initialization for all page layouts. Reads configuration from
 * a <script type="application/json" id="map-config"> element, creates the
 * Leaflet map, adds the tile layer, positions the zoom control, and adds the
 * locate control with locale-aware strings.
 *
 * Supports optional home-page fields (maxBounds, minZoom, zoomControl) that
 * are ignored when absent (detail pages).
 *
 * Requirements: 2.1, 3.1
 */

(function(global) {
  'use strict';

  /**
   * Initializes a Leaflet map on the given element using configuration from
   * the #map-config JSON script tag.
   *
   * @param {string} elementId - The id of the map container element
   * @param {Object} [options] - Optional overrides
   * @param {{center: number[], zoom: number}} [options.initialView] - Start the
   *   map at this centre and zoom instead of the config's. Used only by the home
   *   page to restore the view a visitor left from (detail-close-button spec).
   * @returns {L.Map} The initialized Leaflet map instance
   */
  function init(elementId, options) {
    var configEl = document.getElementById('map-config');
    if (!configEl) {
      throw new Error('PaddelbuchMap: #map-config element not found');
    }

    var config = JSON.parse(configEl.textContent);

    // Build map options -- start with required fields
    var mapOptions = {
      center: [config.center.lat, config.center.lon],
      zoom: config.zoom
    };

    // Optional: a starting view supplied by the caller replaces the config's
    if (options && options.initialView) {
      mapOptions.center = options.initialView.center;
      mapOptions.zoom = options.initialView.zoom;
    }

    // Optional: maxBounds (home page restricts panning to Switzerland)
    if (config.maxBounds) {
      var bounds = L.latLngBounds(config.maxBounds);
      mapOptions.maxBounds = bounds;
      mapOptions.maxBoundsViscosity = 1.0;
      global.switzerlandBounds = bounds;
    }

    // Optional: minZoom
    if (typeof config.minZoom === 'number') {
      mapOptions.minZoom = config.minZoom;
    }

    // The zoom control is always added below, with localised button titles
    // (Leaflet's default control would say 'Zoom in' / 'Zoom out' on German
    // pages). config.zoomControl is kept for the home page config.
    mapOptions.zoomControl = false;

    var map = L.map(elementId, mapOptions);

    // Localised control strings from _i18n (map.zoom_in, map.improve_map, ...)
    // through #map-a11y-config; map-a11y.js loads before this module.
    var a11y = global.PaddelbuchMapA11y;
    var strings = a11y ? a11y.getStrings() : {};
    var locale = config.locale || 'de';

    var tileLayer = L.tileLayer(config.mapboxUrl, {
      attribution: '&copy; <a href="https://www.mapbox.com/about/maps/" target="_blank" rel="noopener">Mapbox</a> &copy; <a href="http://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> <strong><a href="https://www.mapbox.com/map-feedback/" target="_blank" rel="noopener">' +
        (strings.improveMap || (locale === 'en' ? 'Improve this map' : 'Karte verbessern')) + '</a></strong>',
      maxZoom: config.maxZoom || 18
    });
    if (a11y && map.attributionControl) {
      a11y.localizeAttribution(map.attributionControl);
    }

    // Loading notice (map-loading.js, optional): shown until the first view's
    // tiles (here) and data (map-data-init.js) have loaded. Attached before
    // the tile layer is added, so its first 'load' cannot be missed.
    if (global.PaddelbuchMapLoading) {
      global.PaddelbuchMapLoading.attach(map);
      global.PaddelbuchMapLoading.trackTileLayer(map, tileLayer);
    }
    tileLayer.addTo(map);

    // Zoom control bottom-right, with localised titles
    L.control.zoom(a11y ? a11y.zoomControlOptions('bottomright') : { position: 'bottomright' }).addTo(map);

    // Locate control with locale-aware strings (R3)
    L.control.locate({
      position: 'bottomright',
      strings: {
        title: strings.locateTitle || (locale === 'en' ? 'Show my location' : 'Meinen Standort anzeigen'),
        outsideMapBoundsMsg: strings.locateOutside || (locale === 'en' ? 'You seem to be outside the boundaries of the map' : 'Sie befinden sich offenbar ausserhalb des Kartenbereichs')
      },
      locateOptions: {
        enableHighAccuracy: true,
        maxZoom: 14
      },
      flyTo: true,
      showCompass: true,
      showPopup: false,
      drawCircle: true,
      drawMarker: true,
      markerStyle: {
        weight: 2,
        opacity: 0.8,
        fillOpacity: 0.8
      },
      circleStyle: {
        weight: 1,
        clickable: false
      },
      icon: 'leaflet-control-locate-location-arrow',
      iconLoading: 'leaflet-control-locate-spinner',
      onLocationError: function(err) {
        console.warn('Location error:', err.message);
      }
    }).addTo(map);

    // Keyboard access (map-a11y.js, loaded before this module): controls
    // first in the tab order, popup focus and Escape-to-close.
    if (global.PaddelbuchMapA11y) {
      global.PaddelbuchMapA11y.moveControlsFirst(map);
      global.PaddelbuchMapA11y.attachKeyboard(map);
    }
    // Keyboard path to the markers (markers-in-view.js, loaded before this module)
    if (global.PaddelbuchMarkersInView) {
      global.PaddelbuchMarkersInView.attach(map);
    }

    return map;
  }

  global.PaddelbuchMap = {
    init: init
  };

})(typeof window !== 'undefined' ? window : this);
