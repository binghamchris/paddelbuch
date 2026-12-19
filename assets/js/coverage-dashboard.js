/**
 * Paddelbuch Coverage Dashboard Module
 *
 * Renders pre-computed coverage metrics on the shared Leaflet map. Each
 * waterway's geometry is split into covered (green, solid) and uncovered
 * (red, dashed on a white halo) runs based on proximity to spots; the
 * patterns come from dashboard-line-styles.js (WP2). Both parts of a waterway form one
 * layer group with one popup (spot count, name, covered km and share, link
 * to the waterway page) and one accessible name ("Gewässer: Reuss, 60%
 * abgedeckt"), so the keyboard items list (markers-in-view.js) lists each
 * waterway once (UX findings C34, S-DQ-05).
 *
 * A horizontal stacked bar chart below the legend shows the percentage of
 * total waterway length that is covered vs uncovered.
 *
 * All metric computation is done at Jekyll build time by
 * dashboard_metrics_generator.rb - this module only renders pre-computed data.
 *
 * Requirements: 4.1, 4.6, 4.7, 6.5, 7.1
 */

(function(global) {
  'use strict';

  var Chart = global.Chart;
  var colors = global.PaddelbuchColors || {};
  var COVERED_COLOR = colors.green1 || '#07753f';
  var UNCOVERED_COLOR = colors.dangerRed || '#c40200';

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
   * Reads localised strings from a #coverage-i18n JSON block on the page,
   * falling back to sensible German defaults when the block is absent.
   */
  function getStrings() {
    var defaults = {
      name: 'Gewässerabdeckung',
      description: '',
      legend_title: 'Abdeckung der Gewässer',
      covered: 'Abgedeckt (innerhalb 5 km)',
      not_covered: 'Nicht abgedeckt',
      popup_spots: 'Einstiegsorte',
      popup_covered: 'Abgedeckt: %{covered} von %{total} (%{share})',
      marker_label: 'Gew\u00e4sser: %{name}, %{share} abgedeckt',
      more_details: 'Weitere Details'
    };

    var el = document.getElementById('coverage-i18n');
    if (!el) {
      return defaults;
    }
    try {
      var parsed = JSON.parse(el.textContent);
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
   * "1732 km (60%)", from its length in metres.
   *
   * @param {Array} segments - Array of { name, value, color } objects
   * @returns {Array} the same segments, with share and text set
   */
  function describeSegments(segments) {
    var shares = chartText.shares(segments.map(function(seg) { return seg.value; }));
    for (var i = 0; i < segments.length; i++) {
      segments[i].share = shares[i];
      segments[i].text = chartText.countText(Math.round(segments[i].value / 1000), 'km', shares[i]);
    }
    return segments;
  }

  /**
   * Creates a horizontal stacked bar chart showing coverage percentages.
   *
   * @param {HTMLCanvasElement} canvas - The canvas element to render into
   * @param {Array} segments - Array of { name, value, color } objects
   * @returns {Object|null} The Chart instance, or null if Chart is unavailable
   */
  function createStackedBarChart(canvas, segments) {
    if (!canvas || !Chart) return null;
    describeSegments(segments);
    var total = 0;
    for (var i = 0; i < segments.length; i++) {
      total += segments[i].value;
    }

    // Inline plugin: draw percentage labels centred inside each bar segment
    var percentageLabelPlugin = {
      id: 'coveragePercentageLabels',
      afterDraw: function(chart) {
        var ctx = chart.ctx;
        var chartArea = chart.chartArea;
        var chartHeight = chartArea.bottom - chartArea.top;
        var fontSize = Math.floor(chartHeight * 0.5);
        var xScale = chart.scales.x;
        var centerY = chartArea.top + chartHeight / 2 + fontSize * 0.05;
        var cumulative = 0;

        for (var d = 0; d < chart.data.datasets.length; d++) {
          var pct = total > 0 ? (segments[d].value / total) * 100 : 0;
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
          ctx.fillStyle = '#fff';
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
            data: [total > 0 ? (seg.value / total) * 100 : 0],
            backgroundColor: seg.color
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
   * Builds popup HTML for a coverage metric entry using existing popup CSS
   * classes (popup-icon-div, popup-title, popup-btn) for visual consistency.
   *
   * @param {Object} metric - Coverage metric object
   * @param {Object} strings - Localised string map
   * @returns {string} HTML string for the popup
   */
  function buildPopupHtml(metric, strings) {
    var html = '';
    var covered = metric.coveredLength || 0;
    var total = covered + (metric.uncoveredLength || 0);

    // Header with spot count
    html += '<div class="popup-icon-div">';
    html += escapeHtml(strings.popup_spots) + ': ' + metric.spotCount;
    html += '</div>';

    // Title: waterway name
    html += '<span class="popup-title"><h2 class="h1">' + escapeHtml(metric.name) + '</h2></span>';

    // The value the tab is about: covered length and share
    html += '<div><p>' + escapeHtml(fill(strings.popup_covered, {
      covered: km(covered),
      total: km(total),
      share: chartText.formatShare(coveredShare(metric))
    })) + '</p></div>';

    if (metric.slug) {
      html += '<a class="popup-btn popup-btn-right" hreflang="' + escapeHtml(pageLocale()) + '" href="' +
        localePrefix() + '/gewaesser/' + encodeURIComponent(metric.slug) + '/">';
      html += escapeHtml(strings.more_details);
      html += '</a>';
    }

    return html;
  }

  /** Whole-percent share of the waterway's length that is covered. */
  function coveredShare(metric) {
    return chartText.shares([metric.coveredLength || 0, metric.uncoveredLength || 0])[0];
  }

  /** Metres as km with one decimal: "12.3 km" (the site's decimal point). */
  function km(metres) {
    return (metres / 1000).toFixed(1) + ' km';
  }

  function fill(template, vars) {
    return String(template).replace(/%\{(\w+)\}/g, function(m, key) {
      return vars[key] != null ? vars[key] : '';
    });
  }

  function pageLocale() {
    return document.documentElement.lang || 'de';
  }

  function localePrefix() {
    var locale = pageLocale();
    return locale !== 'de' ? '/' + locale : '';
  }

  /**
   * The waterway's accessible name for the keyboard items list:
   * "Gewässer: Reuss, 60% abgedeckt".
   */
  function buildLabel(metric, strings) {
    return fill(strings.marker_label, { name: metric.name, share: chartText.formatShare(coveredShare(metric)) });
  }

  /**
   * Renders the coverage legend and stacked bar chart into the given element.
   *
   * @param {HTMLElement} el - The legend container element
   * @param {Object} strings - Localised string map
   * @param {Object} summary - Coverage summary with coveredLength and uncoveredLength
   */
  function renderLegend(el, strings, summary) {
    var covered = summary.coveredLength || 0;
    var uncovered = summary.uncoveredLength || 0;
    var segments = describeSegments([
      { name: strings.covered, value: covered, color: COVERED_COLOR, swatch: 'covered', family: 'solid' },
      { name: strings.not_covered, value: uncovered, color: UNCOVERED_COLOR, swatch: 'uncovered', family: 'dash' }
    ]);

    var html = '';
    html += '<div class="dashboard-legend-items">';
    for (var i = 0; i < segments.length; i++) {
      html += '<div class="dashboard-legend-item">';
      html += lineStyles.swatch(segments[i].family, segments[i].color, segments[i].swatch);
      html += '<span>' + escapeHtml(segments[i].name) + chartText.legendCount(segments[i].text) + '</span>';
      html += '</div>';
    }
    html += '</div>';

    // Chart canvas below legend
    var label = chartText.summary(strings.name, Math.round((covered + uncovered) / 1000) + ' km', segments);
    html += '<div class="statistics-chart-container">';
    html += '<canvas data-chart-section="coverage"' + chartText.canvasAttrs(label) + '></canvas>';
    html += '</div>';

    el.innerHTML = html;

    // Create chart from summary data
    var canvas = el.querySelector('canvas[data-chart-section="coverage"]');
    createStackedBarChart(canvas, segments);
  }

  /**
   * Adds one line per run of a MultiLineString to the waterway's group.
   */
  function addRuns(map, group, geometry, family, color, records) {
    var lines = geometry ? lineStyles.geometryLines(geometry) : [];
    for (var i = 0; i < lines.length; i++) {
      records.push(lineStyles.addLine(map, group, lines[i], family, color));
    }
  }

  var strings = getStrings();

  var module = {
    id: 'coverage',

    // The tab's id in the URL hash: German, like every URL segment of the
    // site, the same in both languages (owner ruling, 19 Dec 2026). The id
    // above stays the analytics value and the DOM and CSS hook.
    hash: 'gewaesserabdeckung',

    getName: function() {
      return strings.name;
    },

    usesMap: true,

    activate: function(context) {
      destroyCharts();

      var map = context.map;
      legendEl = context.legendEl || document.getElementById('dashboard-legend');
      var descriptionEl = document.getElementById('dashboard-description');
      var metrics = (global.PaddelbuchDashboardData && global.PaddelbuchDashboardData.coverageMetrics) || [];
      var summary = (global.PaddelbuchDashboardData && global.PaddelbuchDashboardData.coverageSummary) || {};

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
        if (!metric.uncoveredSegments && !metric.coveredSegments) {
          continue;
        }
        // One group per waterway: one popup, one name, one list entry.
        var group = L.featureGroup();

        // Uncovered runs (red, dashed, white halo below) - added first so
        // they render below. The generator joins the segments into runs, so
        // each run is one path and its dashes run on (WP2).
        addRuns(map, group, metric.uncoveredSegments, 'dash', UNCOVERED_COLOR, records);

        // Covered runs (green, solid) - added second so they render on top
        addRuns(map, group, metric.coveredSegments, 'solid', COVERED_COLOR, records);

        group.bindPopup(buildPopupHtml(metric, strings));
        if (global.PaddelbuchMapA11y) {
          global.PaddelbuchMapA11y.nameMarker(group, buildLabel(metric, strings));
        }
        group.addTo(map);
        layers.push(group);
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
  global.PaddelbuchCoverageDashboard = module;
  global.PaddelbuchCoverageDashboard.buildPopupHtml = buildPopupHtml;
  global.PaddelbuchCoverageDashboard.buildLabel = buildLabel;

  // Register on the dashboard registry
  (global.PaddelbuchDashboardRegistry = global.PaddelbuchDashboardRegistry || []).push(module);

})(typeof window !== 'undefined' ? window : this);
