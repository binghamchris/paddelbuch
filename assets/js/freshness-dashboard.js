/**
 * Paddelbuch Freshness Dashboard Module
 *
 * Renders pre-computed freshness metrics on the shared Leaflet map. Each
 * waterway's lines are drawn in its category's pattern and colour
 * (LINE_STYLES, dashboard-line-styles.js): solid green for fresh data, a
 * long dark-amber dash for aging, a red dash-dot for stale and a purple dash
 * for no data; lakes keep their light fill.
 * Popups show waterway name, spot count, median age and a link to the
 * waterway page; each waterway layer is named ("Gewässer: Reuss,
 * Median-Alter 0.2 Jahre") so the keyboard items list (markers-in-view.js)
 * includes it (UX findings C34, S-DQ-05). The popup's colour swatch is a CSS
 * class, not an inline style, which the CSP (style-src 'self') blocks
 * (NEW-1).
 *
 * All metric computation is done at Jekyll build time by
 * dashboard_metrics_generator.rb - this module only renders pre-computed data.
 *
 * Requirements: 3.1, 3.9, 3.10, 6.5, 7.1
 */

(function(global) {
  'use strict';

  var Chart = global.Chart;
  var colors = global.PaddelbuchColors || {};
  var layers = [];
  var stopRefit = null;
  var legendEl = null;
  var chartInstances = [];
  // Counts, shares and chart names in text (dashboard-chart-text.js, loaded
  // first on the page; Jest loads it through require).
  var chartText = global.PaddelbuchDashboardChartText ||
    (typeof require === 'function' ? require('./dashboard-chart-text.js') : null);
  // Line patterns, fitted per line and zoom (dashboard-line-styles.js).
  var lineStyles = global.PaddelbuchDashboardLineStyles ||
    (typeof require === 'function' ? require('./dashboard-line-styles.js') : null);

  /**
   * Colour-to-key mapping for freshness categories.
   */
  var FRESHNESS_COLOR_MAP = {
    'fresh': 'green1',
    'aging': 'warningYellow',
    'stale': 'dangerRed',
    'noData': 'purple1'
  };

  /**
   * Line pattern and colour per category on the map and in the legend
   * (WP2, set 1b): each category has its own pattern, so the lines do not
   * rest on colour alone. Mittel draws in a darker amber (3.35:1 on land;
   * the bar chart keeps warningYellow, 1.62:1).
   */
  var LINE_STYLES = {
    'fresh': { family: 'solid', colorKey: 'green1' },
    'aging': { family: 'long', colorKey: 'warningYellowDark' },
    'stale': { family: 'dashdot', colorKey: 'dangerRed' },
    'no-data': { family: 'dash', colorKey: 'purple1' }
  };

  /**
   * Returns the colour hex value for a given colour key from PaddelbuchColors.
   *
   * @param {string} colorKey - The camelCase colour key
   * @returns {string} Hex colour string or a grey fallback
   */
  function getColor(colorKey) {
    return colors[colorKey] || '#999999';
  }

  /**
   * Destroys all active Chart.js instances and clears the tracking array.
   */
  function destroyCharts() {
    for (var i = 0; i < chartInstances.length; i++) {
      try {
        chartInstances[i].destroy();
      } catch (e) {
        // Continue destroying remaining instances
      }
    }
    chartInstances = [];
  }

  /**
   * Adds each segment's whole-percent share (summing to 100) and its text,
   * "2016 km (70%)"; the counts are waterway lengths in km.
   *
   * @param {Array} segments - Array of { name, count, colorKey } objects
   * @returns {Array} the same segments, with share and text set
   */
  function describeSegments(segments) {
    var shares = chartText.shares(segments.map(function(seg) { return seg.count; }));
    for (var i = 0; i < segments.length; i++) {
      segments[i].share = shares[i];
      segments[i].text = chartText.countText(Math.round(segments[i].count), 'km', shares[i]);
    }
    return segments;
  }

  /**
   * Creates a horizontal stacked bar chart on a canvas element.
   *
   * @param {HTMLCanvasElement} canvas - The canvas element to render into
   * @param {Array} segments - Array of { name, count, colorKey } objects
   * @returns {Object|null} The Chart instance, or null if Chart is unavailable
   */
  function createStackedBarChart(canvas, segments) {
    if (!canvas || !Chart) return null;
    describeSegments(segments);
    var total = 0;
    for (var i = 0; i < segments.length; i++) {
      total += segments[i].count;
    }

    var percentageLabelPlugin = {
      id: 'freshnessDashboardPercentageLabels',
      afterDraw: function(chart) {
        var ctx = chart.ctx;
        var chartArea = chart.chartArea;
        var chartHeight = chartArea.bottom - chartArea.top;
        var fontSize = Math.floor(chartHeight * 0.5);
        var xScale = chart.scales.x;
        var centerY = chartArea.top + chartHeight / 2 + fontSize * 0.05;
        var cumulative = 0;

        for (var d = 0; d < chart.data.datasets.length; d++) {
          var pct = total > 0 ? (segments[d].count / total) * 100 : 0;
          var segStart = cumulative;
          var segEnd = cumulative + pct;
          cumulative = segEnd;

          if (segments[d].share < 1) continue;

          var leftPx = xScale.getPixelForValue(segStart);
          var rightPx = xScale.getPixelForValue(segEnd);
          var segCenterX = (leftPx + rightPx) / 2;
          var segWidth = rightPx - leftPx;

          var text = chartText.formatShare(segments[d].share);
          ctx.save();
          ctx.fillStyle = segments[d].colorKey === 'warningYellow' ? '#000' : '#fff';
          ctx.font = '400 ' + fontSize + 'px ' + (window.getComputedStyle(chart.canvas).fontFamily || 'Quicksand, Helvetica, Arial, sans-serif');
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          var textWidth = ctx.measureText(text).width;
          if (segWidth > textWidth + 4) {
            ctx.fillText(text, segCenterX, centerY);
          }
          ctx.restore();
        }
      }
    };

    var chart = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: [''],
        datasets: segments.map(function(seg) {
          return {
            label: seg.name,
            data: [total > 0 ? (seg.count / total) * 100 : 0],
            backgroundColor: getColor(seg.colorKey)
          };
        })
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        layout: {
          padding: 0
        },
        plugins: {
          legend: { display: false },
          tooltip: chartText.tooltip(function(context) {
            var seg = segments[context.datasetIndex];
            return seg ? seg.name + ': ' + seg.text : '';
          })
        },
        scales: {
          x: { stacked: true, display: false, min: 0, max: 100 },
          y: { stacked: true, display: false }
        }
      },
      plugins: [percentageLabelPlugin]
    });
    chartInstances.push(chart);
    return chart;
  }

  /**
   * Reads localised strings from a #freshness-i18n JSON block on the page,
   * falling back to sensible German defaults when the block is absent.
   */
  function getStrings() {
    var defaults = {
      name: 'Gewässeraktualität',
      description: '',
      legend_title: 'Median-Alter der Einträge',
      fresh: 'Aktuell (\u2264 2 Jahre)',
      aging: 'Mittel (2\u20135 Jahre)',
      stale: 'Veraltet (> 5 Jahre)',
      no_data: 'Keine Einstiegsorte',
      popup_spots: 'Einstiegsorte',
      popup_median_age: 'Median-Alter',
      popup_years: 'Jahre',
      popup_no_data: 'Keine Daten vorhanden',
      marker_label: 'Gew\u00e4sser: %{name}, Median-Alter %{age}',
      marker_label_no_spots: 'Gew\u00e4sser: %{name}, keine Einstiegsorte',
      more_details: 'Weitere Details'
    };

    var el = document.getElementById('freshness-i18n');
    if (!el) {
      return defaults;
    }
    try {
      var parsed = JSON.parse(el.textContent);
      // Merge parsed values over defaults so missing keys still work
      var result = {};
      for (var key in defaults) {
        if (defaults.hasOwnProperty(key)) {
          result[key] = (parsed[key] != null && parsed[key] !== '') ? parsed[key] : defaults[key];
        }
      }
      return result;
    } catch (e) {
      return defaults;
    }
  }

  /**
   * Formats the median age in days as a human-readable string.
   *
   * @param {number|null} medianAgeDays - Median age in days, or null if no data
   * @param {Object} strings - Localised string map
   * @returns {string} Human-readable age string
   */
  function formatMedianAge(medianAgeDays, strings) {
    if (medianAgeDays == null) {
      return strings.popup_no_data;
    }
    var years = (medianAgeDays / 365.25).toFixed(1);
    return years + ' ' + strings.popup_years;
  }

  /**
   * Builds popup HTML for a freshness metric entry using existing popup CSS
   * classes (popup-icon-div, popup-title, popup-btn) for visual consistency.
   *
   * @param {Object} metric - Freshness metric object
   * @param {Object} strings - Localised string map
   * @returns {string} HTML string for the popup
   */
  function buildPopupHtml(metric, strings) {
    var html = '';
    var category = swatchCategory(metric);

    // Header with colour indicator (a class: the CSP blocks inline styles)
    html += '<div class="popup-icon-div">';
    html += '<span class="dashboard-popup-icon' + (category ? ' dashboard-popup-icon--' + category : '') + '"></span>';
    html += escapeHtml(strings.popup_spots) + ': ' + metric.spotCount;
    html += '</div>';

    // Title: waterway name
    html += '<span class="popup-title"><h2 class="h1">' + escapeHtml(metric.name) + '</h2></span>';

    // Median age info
    html += '<div>';
    html += '<p>' + escapeHtml(strings.popup_median_age + ': ' + formatMedianAge(metric.medianAgeDays, strings)) + '</p>';
    html += '</div>';

    if (metric.slug) {
      var locale = document.documentElement.lang || 'de';
      var localePrefix = locale !== 'de' ? '/' + locale : '';
      html += '<a class="popup-btn popup-btn-right" hreflang="' + escapeHtml(locale) + '" href="' +
        localePrefix + '/gewaesser/' + encodeURIComponent(metric.slug) + '/">';
      html += escapeHtml(strings.more_details);
      html += '</a>';
    }

    return html;
  }

  /**
   * The freshness category of a waterway, from the colour the generator gave
   * it (the same PaddelbuchColors values as FRESHNESS_COLOR_MAP): 'fresh',
   * 'aging', 'stale' or 'no-data'. Used for the popup swatch class.
   *
   * @param {Object} metric - Freshness metric object
   * @returns {string|null}
   */
  function swatchCategory(metric) {
    var color = String(metric.color || '').toLowerCase();
    for (var key in FRESHNESS_COLOR_MAP) {
      if (FRESHNESS_COLOR_MAP.hasOwnProperty(key) && color !== '' && color === getColor(FRESHNESS_COLOR_MAP[key]).toLowerCase()) {
        return key === 'noData' ? 'no-data' : key;
      }
    }
    return metric.spotCount === 0 ? 'no-data' : null;
  }

  /**
   * The waterway's accessible name for the keyboard items list:
   * "Gewässer: Reuss, Median-Alter 0.2 Jahre", or "..., keine Einstiegsorte".
   */
  function buildLabel(metric, strings) {
    var template = metric.medianAgeDays == null ? strings.marker_label_no_spots : strings.marker_label;
    return String(template)
      .replace('%{name}', metric.name || '')
      .replace('%{age}', formatMedianAge(metric.medianAgeDays, strings));
  }

  /**
   * Minimal HTML escaping for user-facing text.
   */
  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /**
   * Renders the freshness legend and chart into the given legend element.
   *
   * @param {HTMLElement} el - The legend container element
   * @param {Object} strings - Localised string map
   * @param {Object} summary - Freshness summary counts { fresh, aging, stale, noData }
   */
  function renderLegend(el, strings, summary) {
    var data = summary || {};
    // Traffic light (green / yellow / red), then no data
    var segments = describeSegments([
      { name: strings.fresh, count: data.fresh || 0, colorKey: FRESHNESS_COLOR_MAP['fresh'], swatch: 'fresh' },
      { name: strings.aging, count: data.aging || 0, colorKey: FRESHNESS_COLOR_MAP['aging'], swatch: 'aging' },
      { name: strings.stale, count: data.stale || 0, colorKey: FRESHNESS_COLOR_MAP['stale'], swatch: 'stale' },
      { name: strings.no_data, count: data.noData || 0, colorKey: FRESHNESS_COLOR_MAP['noData'], swatch: 'no-data' }
    ]);
    var totalKm = 0;
    for (var t = 0; t < segments.length; t++) totalKm += segments[t].count;

    var html = '';
    html += '<div class="dashboard-legend-items">';
    for (var i = 0; i < segments.length; i++) {
      html += '<div class="dashboard-legend-item">';
      var lineStyle = LINE_STYLES[segments[i].swatch];
      html += lineStyles.swatch(lineStyle.family, getColor(lineStyle.colorKey), segments[i].swatch);
      html += '<span>' + escapeHtml(segments[i].name) + chartText.legendCount(segments[i].text) + '</span>';
      html += '</div>';
    }
    html += '</div>';

    // Chart canvas below legend
    var label = chartText.summary(strings.name, Math.round(totalKm) + ' km', segments);
    html += '<div class="statistics-chart-container">';
    html += '<canvas data-chart-section="waterway-freshness"' + chartText.canvasAttrs(label) + '></canvas>';
    html += '</div>';

    el.innerHTML = html;

    // Create chart from summary data
    if (summary) {
      var canvas = el.querySelector('canvas[data-chart-section="waterway-freshness"]');
      createStackedBarChart(canvas, segments);
    }
  }

  var strings = getStrings();

  var module = {
    id: 'freshness',

    // The tab's id in the URL hash: German, like every URL segment of the
    // site, the same in both languages (owner ruling, 19 Dec 2026). The id
    // above stays the analytics value and the DOM and CSS hook.
    hash: 'gewaesseraktualitaet',

    getName: function() {
      return strings.name;
    },

    usesMap: true,

    activate: function(context) {
      var map = context.map;
      legendEl = context.legendEl || document.getElementById('dashboard-legend');
      var descriptionEl = document.getElementById('dashboard-description');
      var metrics = (global.PaddelbuchDashboardData && global.PaddelbuchDashboardData.freshnessMetrics) || [];
      var summary = (global.PaddelbuchDashboardData && global.PaddelbuchDashboardData.freshnessSummary) || {};

      // Clean up any previous chart instances
      destroyCharts();

      // Refresh i18n strings on each activation (page may have changed locale)
      strings = getStrings();

      if (descriptionEl) {
        descriptionEl.innerHTML = strings.description;
      }

      var titleEl = document.getElementById('dashboard-title');
      if (titleEl) {
        titleEl.textContent = strings.name;
      }

      var records = [];
      for (var i = 0; i < metrics.length; i++) {
        var metric = metrics[i];
        if (!metric.geometry) {
          continue;
        }

        var isNoData = metric.spotCount === 0;
        var category = swatchCategory(metric);
        var lineStyle = LINE_STYLES[category] || { family: 'solid', color: metric.color };
        var lineColor = lineStyle.color || getColor(lineStyle.colorKey);
        // One group per waterway: one popup, one name, one list entry.
        var layer = L.featureGroup();
        // Lake area: the fill as before, without its outline...
        if (lineStyles.hasArea(metric.geometry)) {
          layer.addLayer(L.geoJSON(metric.geometry, {
            style: {
              stroke: false,
              fillColor: lineColor,
              fillOpacity: isNoData ? 0.55 * 0.25 : 0.25
            }
          }));
        }
        // ...which is drawn as one patterned line per river line or ring.
        var lines = lineStyles.geometryLines(metric.geometry);
        for (var j = 0; j < lines.length; j++) {
          records.push(lineStyles.addLine(map, layer, lines[j], lineStyle.family, lineColor));
        }

        layer.bindPopup(buildPopupHtml(metric, strings));
        if (global.PaddelbuchMapA11y) {
          global.PaddelbuchMapA11y.nameMarker(layer, buildLabel(metric, strings));
        }
        layer.addTo(map);
        layers.push(layer);
      }

      if (stopRefit) stopRefit();
      stopRefit = lineStyles.track(map, records);

      if (legendEl) {
        renderLegend(legendEl, strings, summary);
      }
    },

    deactivate: function() {
      destroyCharts();

      if (stopRefit) {
        stopRefit();
        stopRefit = null;
      }

      for (var i = 0; i < layers.length; i++) {
        layers[i].remove();
      }
      layers = [];

      if (legendEl) {
        legendEl.innerHTML = '';
      }

      var descriptionEl = document.getElementById('dashboard-description');
      if (descriptionEl) {
        descriptionEl.textContent = '';
      }

      var titleEl = document.getElementById('dashboard-title');
      if (titleEl) {
        titleEl.textContent = '';
      }
    }
  };

  // Expose globally for testing and direct access
  global.PaddelbuchFreshnessDashboard = module;

  // Expose internals for testing
  global.PaddelbuchFreshnessDashboard.getStrings = getStrings;
  global.PaddelbuchFreshnessDashboard.createStackedBarChart = createStackedBarChart;
  global.PaddelbuchFreshnessDashboard.destroyCharts = destroyCharts;
  global.PaddelbuchFreshnessDashboard.getColor = getColor;
  global.PaddelbuchFreshnessDashboard.FRESHNESS_COLOR_MAP = FRESHNESS_COLOR_MAP;
  global.PaddelbuchFreshnessDashboard.LINE_STYLES = LINE_STYLES;
  global.PaddelbuchFreshnessDashboard.swatchCategory = swatchCategory;
  global.PaddelbuchFreshnessDashboard.buildPopupHtml = buildPopupHtml;
  global.PaddelbuchFreshnessDashboard.buildLabel = buildLabel;

  // Register on the dashboard registry
  (global.PaddelbuchDashboardRegistry = global.PaddelbuchDashboardRegistry || []).push(module);

})(typeof window !== 'undefined' ? window : this);
