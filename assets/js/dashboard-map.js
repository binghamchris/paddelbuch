/**
 * Paddelbuch Dashboard Map Module
 *
 * Creates a shared Leaflet map instance for the data quality dashboards,
 * using OpenFreeMap Positron vector tiles via the MapLibre GL / Leaflet bridge.
 * The map is created once and shared across all map-based dashboards.
 *
 * Expects a <div id="dashboard-map"> element in the page.
 *
 * Requirements: 2.1, 2.2, 2.3, 2.4, 2.5
 */

(function(global) {
  'use strict';

  var mapContainer = document.getElementById('dashboard-map');
  if (!mapContainer) {
    return;
  }

  var map = L.map('dashboard-map', {
    center: [46.801111, 8.226667],
    zoom: 8,
    maxBounds: [[45.8, 5.9], [47.8, 10.5]],
    maxBoundsViscosity: 1.0,
    minZoom: 7,
    zoomControl: false,
    attributionControl: false
  });

  // The basemap needs MapLibre, which loads as an ES module after the page is
  // parsed (assets/js/maplibre-loader.js). The Leaflet map itself is created
  // straight away so the dashboards can add their layers to it; the basemap
  // joins when MapLibre is ready. It draws in Leaflet's tile pane, below the
  // dashboards' overlay and marker panes, so adding it later does not change
  // the stacking order.
  //
  // The loading notice (map-loading.js, optional) waits for the basemap's
  // style. An error also ends the wait: the dashboards' own layers are drawn
  // without the basemap, so they are what the visitor came for.
  var loading = global.PaddelbuchMapLoading ? global.PaddelbuchMapLoading.attach(map) : null;
  var basemap = null;
  var basemapDone = false;
  if (loading) loading.expect('basemap');

  function basemapSettled() {
    basemapDone = true;
    if (loading) loading.complete('basemap');
  }

  function addBasemap() {
    basemap = L.maplibreGL({
      style: 'https://tiles.openfreemap.org/styles/positron'
    }).addTo(map);
    var gl = typeof basemap.getMaplibreMap === 'function' ? basemap.getMaplibreMap() : null;
    if (!gl || typeof gl.once !== 'function') {
      basemapSettled();
      return;
    }
    if (typeof gl.loaded === 'function' && gl.loaded()) {
      basemapSettled();
      return;
    }
    gl.once('load', basemapSettled);
    gl.once('error', basemapSettled);
  }

  if (loading) {
    loading.onRetry(function() {
      if (basemapDone || !basemap) return;
      map.removeLayer(basemap);
      addBasemap();
    });
  }

  if (global.PaddelbuchMaplibreReady && typeof L.maplibreGL === 'function') {
    addBasemap();
  } else {
    global.addEventListener('paddelbuch:maplibre-ready', addBasemap, { once: true });
  }

  // Control strings in the page language (map-a11y.js, listed before this module)
  var a11y = global.PaddelbuchMapA11y;
  var osmLabel = a11y ? a11y.getStrings().osmContributors : 'OpenStreetMap contributors';
  var attribution = L.control.attribution({ position: 'bottomright' })
    .addAttribution('&copy; <a href="http://www.openstreetmap.org/copyright" target="_blank" rel="noopener">' + osmLabel + '</a>');
  if (a11y) a11y.localizeAttribution(attribution);
  attribution.addTo(map);

  L.control.zoom(a11y ? a11y.zoomControlOptions('bottomright') : { position: 'bottomright' }).addTo(map);

  // Keyboard access (map-a11y.js, listed before this module): controls
  // first in the tab order, popup focus and Escape-to-close.
  if (global.PaddelbuchMapA11y) {
    global.PaddelbuchMapA11y.moveControlsFirst(map);
    global.PaddelbuchMapA11y.attachKeyboard(map);
  }
  // Keyboard path to the dashboard markers (markers-in-view.js)
  if (global.PaddelbuchMarkersInView) {
    global.PaddelbuchMarkersInView.attach(map);
  }

  global.PaddelbuchDashboardMap = {
    map: map,
    getMap: function() {
      return map;
    }
  };

})(typeof window !== 'undefined' ? window : this);
