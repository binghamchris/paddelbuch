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

  // Switzerland's extent, for the first view on small screens (frameOnFirstShow).
  var SWITZERLAND = [[45.818, 5.956], [47.808, 10.492]];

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

  // Place names in the page language (UX finding C35). The Positron style
  // labels in English: coalesce(name_en, name). On the German page the
  // labels read the German name first (OpenMapTiles name:de / name_de, so
  // "Genfersee", "Luzern", "Mailand"), then the local name. Only expressions
  // that read name_en change; road shields (ref) stay as they are.
  // The English page keeps the style as it is.
  var GERMAN_NAME = ['coalesce', ['get', 'name:de'], ['get', 'name_de'], ['get', 'name']];

  function germanNames(expr) {
    if (!Array.isArray(expr)) return expr;
    if (expr[0] === 'coalesce' && expr.some(function(e) { return Array.isArray(e) && e[0] === 'get' && e[1] === 'name_en'; })) {
      return GERMAN_NAME.slice();
    }
    return expr.map(germanNames);
  }

  function localizeLabels(gl) {
    var lang = document.documentElement && document.documentElement.lang;
    if (lang === 'en' || gl._pbLabelsLocalized) return;
    var style = typeof gl.getStyle === 'function' ? gl.getStyle() : null;
    if (!style || !style.layers) return;
    gl._pbLabelsLocalized = true;
    style.layers.forEach(function(layer) {
      var field = layer.type === 'symbol' && layer.layout ? layer.layout['text-field'] : null;
      if (!Array.isArray(field)) return;
      var german = germanNames(field);
      if (JSON.stringify(german) !== JSON.stringify(field)) {
        gl.setLayoutProperty(layer.id, 'text-field', german);
      }
    });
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
    // As soon as the style is parsed (before its labels draw), and again at
    // 'load' in case the style was already parsed; localizeLabels runs once.
    gl.once('style.load', function() { localizeLabels(gl); });
    gl.once('load', function() { localizeLabels(gl); });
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

  /**
   * Called by dashboard-switcher.js each time a map tab is shown, after
   * invalidateSize(). The first time, and only when the first view does not
   * show all of Switzerland, it fits the view to Switzerland. Beside the
   * side list of tabs (from 992px) the map is 624px wide at 1024 and 804px
   * at 1280, so those fit too (zoom 7.5 and 7.75); at 1440 (984px) zoom 8
   * already shows Switzerland and desktop keeps that view
   * (UX finding S-DQ-15). On a 390 px phone that needs about zoom 6.75, below
   * the usual minimum of 7, so the minimum and the zoom snap follow; the
   * vector basemap draws at fractional zoom. The max bounds grow by half of
   * Switzerland's size on each side, so popups can still auto-pan. Never again after that, so a
   * visitor's own pan and zoom stay when they switch tabs.
   */
  var framed = false;
  function frameOnFirstShow() {
    if (framed) return;
    var size = map.getSize();
    if (!size || size.x === 0 || size.y === 0) return;
    framed = true;
    if (map.getBounds().contains(SWITZERLAND)) return;
    map.options.zoomSnap = 0.25;
    // getBoundsZoom clamps to the minimum zoom, so measure without it.
    var minZoom = map.getMinZoom();
    map.setMinZoom(0);
    var zoom = map.getBoundsZoom(SWITZERLAND);
    map.setMinZoom(Math.min(minZoom, zoom));
    // At the fitted zoom the view is about as large as the usual max bounds
    // (Switzerland), which would leave no room to pan: a popup near the edge
    // could not auto-pan into view and was clipped. Half of Switzerland's
    // size around it keeps the visitor near Switzerland and gives that room.
    map.setMaxBounds(L.latLngBounds(SWITZERLAND).pad(0.5));
    map.fitBounds(SWITZERLAND, { animate: false });
  }

  global.PaddelbuchDashboardMap = {
    map: map,
    getMap: function() {
      return map;
    },
    frameOnFirstShow: frameOnFirstShow,
    localizeLabels: localizeLabels,
    SWITZERLAND: SWITZERLAND
  };

})(typeof window !== 'undefined' ? window : this);
