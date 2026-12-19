/**
 * Paddelbuch Dashboard Line Styles
 *
 * Line patterns for the coverage and waterway freshness maps, so a line's
 * meaning does not rest on colour alone (UX finding C30, WP2 "set 1b",
 * calibrated in the WP2 dash lab):
 *
 *   solid     Abgedeckt, Aktuell
 *   dash      Nicht abgedeckt, Keine Einstiegsorte: 6/4 at zoom 7, 7/5 at
 *             zoom 8, 8/6 from zoom 9 (visible dash / gap in CSS px)
 *   long      Mittel: long dash 20/4
 *   dashdot   Veraltet: butt dash 10, gap 4, a round dot, gap 4 (two strokes)
 *
 * Every pattern is 3 px wide with butt caps and is fitted to each drawn line
 * at every zoom, so the line starts and ends with a full dash (a closed ring
 * has no seam) and its ends show the true extent. A white halo (1.5 px each
 * side) is drawn under every patterned line, in its own pane below all
 * dashboard lines, so each gap shows white instead of the basemap.
 *
 * The pattern is in screen pixels, so it is refitted on 'zoomend'. The drawn
 * length is computed the way Leaflet draws the path (projected, rounded,
 * simplified with smoothFactor 2), and noClip keeps the whole path, so the
 * fit does not change on pan.
 *
 * Legend swatches are inline SVG with presentation attributes only: the CSP
 * (style-src 'self') blocks style attributes.
 */

(function(global) {
  'use strict';

  // Read when used: color-vars.js sets PaddelbuchColors from
  // _paddelbuch_colours.scss.
  function color(key, fallback) {
    return (global.PaddelbuchColors || {})[key] || fallback;
  }

  var WEIGHT = 3;
  var HALO = 1.5;
  var SMOOTH_FACTOR = 2;
  var HALO_PANE = 'dashboardLineHalo';
  // Below Leaflet's overlay pane (400), where the dashboard lines are drawn.
  var HALO_PANE_Z = 399;
  // A dot is a round-capped dash this short.
  var DOT = 0.01;
  // Shorter pieces than this draw solid (a run under 6 px).
  var MIN_PIECE = 2;

  /**
   * Nominal [dash, gap] in CSS px of a pattern family at a zoom level.
   * For 'dashdot', [dash, gap on each side of the dot].
   */
  function nominal(family, zoom) {
    if (family === 'long') return [20, 4];
    if (family === 'dashdot') return [10, 4];
    var z = Math.round(zoom);
    if (z <= 7) return [6, 4];
    if (z === 8) return [7, 5];
    return [8, 6];
  }

  /**
   * Fits a dash pattern to a drawn length L (px): returns [dash, gap] scaled
   * so the line starts and ends with a full dash, or, for a closed ring, so
   * a whole number of periods fills it. Lines shorter than one dash plus one
   * period draw dash, gap, dash: in equal thirds, or for the long family
   * with a narrow gap (so a short Mittel line keeps its long dashes).
   * Returns null when the line is too short for any pattern (draw solid).
   */
  function fitDash(L, dash, gap, closed, longFamily) {
    var P = dash + gap;
    if (!(L > 0)) return null;
    if (closed) {
      var n = Math.max(1, Math.round(L / P));
      var s = L / (n * P);
      return [dash * s, gap * s];
    }
    if (L >= dash + P) {
      var m = Math.max(1, Math.round((L - dash) / P));
      var t = L / (m * P + dash);
      return [dash * t, gap * t];
    }
    if (longFamily) {
      var g = Math.max(MIN_PIECE, Math.min(gap, L / 5));
      var d = (L - g) / 2;
      return d >= MIN_PIECE ? [d, g] : null;
    }
    var u = L / 3;
    return u >= MIN_PIECE ? [u, u] : null;
  }

  /**
   * Fits the two-stroke dash-dot to a drawn length L: a butt dash D with a
   * long gap of 2g + w, and a round dot (stroke w) centred in that gap, both
   * at the same scale. Returns { dash: [a, b], dot: [c, d], dotOffset } or,
   * for lines too short for one whole period, the dash family's short rule
   * without a dot ({ dash, dot: null }), or null (draw solid).
   */
  function fitDashDot(L, dash, gap, w, closed) {
    var longGap = 2 * gap + w;
    var P = dash + longGap;
    if (!(L > 0)) return null;
    var s;
    if (closed) {
      s = L / (Math.max(1, Math.round(L / P)) * P);
    } else if (L >= dash + P) {
      s = L / (Math.max(1, Math.round((L - dash) / P)) * P + dash);
    } else {
      var short = fitDash(L, dash, longGap, false, false);
      return short ? { dash: short, dot: null, dotOffset: 0 } : null;
    }
    return {
      dash: [dash * s, longGap * s],
      dot: [DOT, P * s - DOT],
      dotOffset: -(dash + gap + w / 2) * s
    };
  }

  /**
   * The drawn length in px of a polyline at a zoom, as Leaflet draws it:
   * each point projected and rounded to whole pixels, then simplified with
   * the smoothFactor tolerance (L.LineUtil.simplify).
   */
  function drawnLength(map, latlngs, zoom, smoothFactor) {
    var pts = [];
    for (var i = 0; i < latlngs.length; i++) {
      pts.push(map.project(latlngs[i], zoom).round());
    }
    if (smoothFactor && L.LineUtil && L.LineUtil.simplify) {
      pts = L.LineUtil.simplify(pts, smoothFactor);
    }
    var len = 0;
    for (var j = 1; j < pts.length; j++) {
      len += pts[j - 1].distanceTo(pts[j]);
    }
    return len;
  }

  function isClosed(latlngs) {
    if (latlngs.length < 4) return false;
    var a = L.latLng(latlngs[0]);
    var b = L.latLng(latlngs[latlngs.length - 1]);
    return a.lat === b.lat && a.lng === b.lng;
  }

  function f2(x) {
    return String(Math.round(x * 100) / 100);
  }

  function dashString(arr) {
    return arr ? f2(arr[0]) + ' ' + f2(arr[1]) : null;
  }

  function haloPane(map) {
    if (!map.getPane(HALO_PANE)) {
      // CSSOM, not a style attribute: allowed by the CSP.
      map.createPane(HALO_PANE).style.zIndex = String(HALO_PANE_Z);
    }
    return HALO_PANE;
  }

  function lineOptions(stroke, extra) {
    var opts = {
      color: stroke,
      weight: WEIGHT,
      opacity: 1,
      lineCap: 'butt',
      lineJoin: 'round',
      smoothFactor: SMOOTH_FACTOR,
      noClip: true,
      fill: false
    };
    for (var k in extra) {
      if (extra.hasOwnProperty(k)) opts[k] = extra[k];
    }
    return opts;
  }

  /**
   * Creates the layers for one line (an array of [lat, lng]) in a family and
   * adds them to the group: the halo (for patterned lines), the line and,
   * for 'dashdot', the dot stroke. Returns the line's record for refit().
   */
  function addLine(map, group, latlngs, family, stroke) {
    var rec = { latlngs: latlngs, family: family, closed: isClosed(latlngs), halo: null, line: null, dot: null };
    if (family !== 'solid') {
      rec.halo = L.polyline(latlngs, lineOptions(color('dashboardLineHalo', '#ffffff'), {
        weight: WEIGHT + 2 * HALO,
        interactive: false,
        pane: haloPane(map)
      }));
      group.addLayer(rec.halo);
    }
    rec.line = L.polyline(latlngs, lineOptions(stroke, {}));
    group.addLayer(rec.line);
    if (family === 'dashdot') {
      rec.dot = L.polyline(latlngs, lineOptions(stroke, { lineCap: 'round', dashArray: DOT + ' 99999', dashOffset: '99' }));
      group.addLayer(rec.dot);
    }
    return rec;
  }

  /**
   * Sets each patterned line's dash pattern for the map's current zoom.
   */
  function refit(map, records) {
    var zoom = map.getZoom();
    for (var i = 0; i < records.length; i++) {
      var rec = records[i];
      if (rec.family === 'solid') continue;
      var L_ = drawnLength(map, rec.latlngs, zoom, SMOOTH_FACTOR);
      var nom = nominal(rec.family, zoom);
      if (rec.family === 'dashdot') {
        var dd = fitDashDot(L_, nom[0], nom[1], WEIGHT, rec.closed);
        rec.line.setStyle({ dashArray: dd ? dashString(dd.dash) : null, dashOffset: null });
        rec.dot.setStyle(dd && dd.dot ?
          { dashArray: dashString(dd.dot), dashOffset: f2(dd.dotOffset) } :
          { dashArray: DOT + ' 99999', dashOffset: '99' });
        rec.fit = dd;
      } else {
        var fit = fitDash(L_, nom[0], nom[1], rec.closed, rec.family === 'long');
        rec.line.setStyle({ dashArray: dashString(fit), dashOffset: null });
        rec.fit = fit;
      }
      rec.length = L_;
    }
  }

  /**
   * Keeps the records fitted: fits them now and on every 'zoomend'.
   * Returns a function that stops it.
   */
  function track(map, records) {
    // Nothing to fit (no lines on this tab): no zoom listener either.
    if (!map || !records.length) return function() {};
    function onZoom() { refit(map, records); }
    refit(map, records);
    map.on('zoomend', onZoom);
    return function() { map.off('zoomend', onZoom); };
  }

  /**
   * The lines of a GeoJSON object (a geometry, a feature, a collection or
   * an array of them) as arrays of [lat, lng]: every LineString, every part
   * of a MultiLineString and every polygon ring.
   */
  function geometryLines(geometry) {
    var out = [];
    function toLatLngs(coords) {
      var ll = [];
      for (var i = 0; i < coords.length; i++) ll.push([coords[i][1], coords[i][0]]);
      return ll;
    }
    function walk(g) {
      if (!g) return;
      // An array of features or geometries, as L.geoJSON accepts
      if (Array.isArray(g)) { g.forEach(walk); return; }
      var c = g.coordinates;
      switch (g.type) {
        case 'LineString': out.push(toLatLngs(c)); break;
        case 'MultiLineString': c.forEach(function(p) { out.push(toLatLngs(p)); }); break;
        case 'Polygon': c.forEach(function(r) { out.push(toLatLngs(r)); }); break;
        case 'MultiPolygon': c.forEach(function(p) { p.forEach(function(r) { out.push(toLatLngs(r)); }); }); break;
        case 'GeometryCollection': (g.geometries || []).forEach(walk); break;
        case 'Feature': walk(g.geometry); break;
        case 'FeatureCollection': (g.features || []).forEach(walk); break;
      }
    }
    walk(geometry);
    return out.filter(function(ll) { return ll.length >= 2; });
  }

  /** True when a GeoJSON geometry has an area to fill (a polygon). */
  function hasArea(geometry) {
    if (!geometry) return false;
    if (Array.isArray(geometry)) return geometry.some(hasArea);
    if (geometry.type === 'Polygon' || geometry.type === 'MultiPolygon') return true;
    if (geometry.type === 'GeometryCollection') return (geometry.geometries || []).some(hasArea);
    if (geometry.type === 'Feature') return hasArea(geometry.geometry);
    if (geometry.type === 'FeatureCollection') return (geometry.features || []).some(hasArea);
    return false;
  }

  function svgLine(W, attrs) {
    var s = '<line x1="0" y1="7" x2="' + W + '" y2="7"';
    for (var k in attrs) {
      if (attrs.hasOwnProperty(k) && attrs[k] != null) s += ' ' + k + '="' + attrs[k] + '"';
    }
    return s + '/>';
  }

  /**
   * A legend swatch: a 50 x 14 px inline SVG drawing the line as the map
   * does from zoom 9, fitted to the swatch width. Attributes only, no style.
   */
  function swatch(family, stroke, modifier) {
    var W = 50;
    var parts = [];
    var base = { stroke: stroke, 'stroke-width': WEIGHT, 'stroke-linecap': 'butt' };
    if (family !== 'solid') {
      parts.push(svgLine(W, { stroke: color('dashboardLineHalo', '#ffffff'), 'stroke-width': WEIGHT + 2 * HALO, 'stroke-linecap': 'butt' }));
    }
    var nom = nominal(family, 9);
    if (family === 'solid') {
      parts.push(svgLine(W, base));
    } else if (family === 'dashdot') {
      var dd = fitDashDot(W, nom[0], nom[1], WEIGHT, false);
      parts.push(svgLine(W, extend(base, { 'stroke-dasharray': dashString(dd.dash) })));
      parts.push(svgLine(W, extend(base, { 'stroke-linecap': 'round', 'stroke-dasharray': dashString(dd.dot), 'stroke-dashoffset': f2(dd.dotOffset) })));
    } else {
      parts.push(svgLine(W, extend(base, { 'stroke-dasharray': dashString(fitDash(W, nom[0], nom[1], false, family === 'long')) })));
    }
    return '<svg class="dashboard-legend-swatch dashboard-legend-swatch--' + modifier + '" width="' + W +
      '" height="14" viewBox="0 0 ' + W + ' 14" aria-hidden="true" focusable="false">' + parts.join('') + '</svg>';
  }

  function extend(a, b) {
    var o = {};
    for (var k in a) if (a.hasOwnProperty(k)) o[k] = a[k];
    for (var j in b) if (b.hasOwnProperty(j)) o[j] = b[j];
    return o;
  }

  var api = {
    WEIGHT: WEIGHT,
    HALO: HALO,
    SMOOTH_FACTOR: SMOOTH_FACTOR,
    HALO_PANE: HALO_PANE,
    nominal: nominal,
    fitDash: fitDash,
    fitDashDot: fitDashDot,
    drawnLength: drawnLength,
    isClosed: isClosed,
    addLine: addLine,
    refit: refit,
    track: track,
    geometryLines: geometryLines,
    hasArea: hasArea,
    swatch: swatch
  };

  global.PaddelbuchDashboardLineStyles = api;

  // Dual_Export: same API object for Node/Jest.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }

})(typeof window !== 'undefined' ? window : this);
