/**
 * Paddelbuch Obstacle Portage Dashboard Module
 *
 * Renders per-obstacle portage route data as a horizontal stacked bar chart
 * and shaped, colour-coded Leaflet markers. Each obstacle is plotted on the
 * shared map with a shape and colour indicating its portage status based on
 * the isPortagePossible field:
 *
 *   - isPortagePossible = true:  green circle  (same as Spot Freshness "fresh")
 *   - isPortagePossible = false: red square    (same as Spot Freshness "stale")
 *   - isPortagePossible = null:  yellow triangle (same as Spot Freshness "aging")
 *
 * All metric computation is done at Jekyll build time by
 * statistics_metrics_generator.rb - this module only renders pre-computed data.
 */

(function(global) {
  'use strict';

  var Chart = global.Chart;
  var L = global.L;
  var colors = global.PaddelbuchColors || {};
  var chartInstances = [];
  var markerLayerGroup = null;
  // Counts, shares and chart names in text (dashboard-chart-text.js, loaded
  // first on the page; Jest loads it through require).
  var chartText = global.PaddelbuchDashboardChartText ||
    (typeof require === 'function' ? require('./dashboard-chart-text.js') : null);

  /**
   * Colour-to-key mapping for portage categories.
   */
  var PORTAGE_COLOR_MAP = {
    'withPortage': 'green1',
    'withoutPortage': 'dangerRed',
    'unknown': 'warningYellow'
  };

  /**
   * The outline of every marker and its legend shape: 1.5 px navy
   * ($dashboard-marker-outline), 14.36:1 on the map and 8.85:1 on the amber
   * fill; the 1 px white outline was 1.11:1 on the map (WP2, S-DQ-17). The
   * triangle's corners are round, so the stroke stays inside the 14 px icon.
   */
  var OUTLINE = ' stroke="' + (colors.dashboardMarkerOutline || '#1b1e43') + '" stroke-width="1.5"';

  /**
   * SVG shape templates for map markers, keyed by portage category.
   * Shapes match the Spot Freshness dashboard conventions.
   */
  var SHAPES = {
    withPortage: function(color) {
      return '<svg width="14" height="14" viewBox="0 0 14 14">' +
        '<circle cx="7" cy="7" r="6" fill="' + color + '"' + OUTLINE + '/></svg>';
    },
    withoutPortage: function(color) {
      return '<svg width="14" height="14" viewBox="0 0 14 14">' +
        '<rect x="1" y="1" width="12" height="12" fill="' + color + '"' + OUTLINE + '/></svg>';
    },
    unknown: function(color) {
      return '<svg width="14" height="14" viewBox="0 0 14 14">' +
        '<polygon points="7,1 13,13 1,13" fill="' + color + '"' + OUTLINE + ' stroke-linejoin="round"/></svg>';
    }
  };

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
   * Adds each segment's whole-percent share (summing to 100: 52, 18 and 4
   * of 74 give 70%, 24% and 6%, not 70 + 24 + 5 = 99) and its text,
   * "52 (70%)".
   *
   * @param {Array} segments - Array of { name, count, colorKey } objects
   * @returns {Array} the same segments, with share and text set
   */
  function describeSegments(segments) {
    var shares = chartText.shares(segments.map(function(seg) { return seg.count; }));
    for (var i = 0; i < segments.length; i++) {
      segments[i].share = shares[i];
      segments[i].text = chartText.countText(segments[i].count, '', shares[i]);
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
      id: 'obstaclePortagePercentageLabels',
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
          ctx.font = '400 ' + fontSize + 'px ' +
            (window.getComputedStyle(chart.canvas).fontFamily || 'Quicksand, Helvetica, Arial, sans-serif');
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
        layout: { padding: 0 },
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
   * Reads localised strings from a #obstacle-portage-i18n JSON block on the
   * page, falling back to sensible German defaults when the block is absent.
   */
  function getStrings() {
    var defaults = {
      name: 'Hindernis-Portage-Routen',
      description: 'Welche Hindernisse eine dokumentierte Portage-Route haben und welche nicht.',
      with_portage: 'Portage-Route verfügbar',
      without_portage: 'Keine Portage-Route verfügbar',
      unknown: 'Unbekannt',
      more_details: 'Weitere Details',
      marker_label: 'Hindernis: %{name}, %{status}',
      status_unknown: 'Portage unbekannt'
    };

    var el = document.getElementById('obstacle-portage-i18n');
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
   * The obstacle's portage status in words: "Portage-Route verfügbar",
   * "Keine Portage-Route verfügbar" or "Portage unbekannt".
   *
   * @param {string} category - 'withPortage', 'withoutPortage' or 'unknown'
   * @param {Object} strings - Localised string map
   * @returns {string}
   */
  function statusText(category, strings) {
    if (category === 'withPortage') return strings.with_portage;
    if (category === 'withoutPortage') return strings.without_portage;
    return strings.status_unknown;
  }

  function categoryOf(obstacle) {
    return SHAPES.hasOwnProperty(obstacle.portageCategory) ? obstacle.portageCategory : 'unknown';
  }

  /**
   * The marker's accessible name: "Hindernis: Staudamm Aare, Portage unbekannt"
   * (UX finding S-DQ-05: the name says the value the tab is about).
   */
  function buildLabel(obstacle, strings) {
    return String(strings.marker_label)
      .replace('%{name}', obstacle.name || '')
      .replace('%{status}', statusText(categoryOf(obstacle), strings));
  }

  /**
   * Builds popup HTML for an obstacle marker, matching the obstacle popup
   * structure from the home page map (popup-title + popup-btn link), with
   * the portage status and its shape above the title, as the spot freshness
   * popup shows the age.
   *
   * @param {Object} obstacle - Obstacle data object with name, slug, portageCategory
   * @param {Object} strings - Localised string map
   * @returns {string} HTML string for the popup
   */
  function buildPopupHtml(obstacle, strings) {
    var locale = document.documentElement.lang || 'de';
    var localePrefix = (locale && locale !== 'de') ? '/' + locale : '';
    var category = categoryOf(obstacle);

    var html = '<div class="popup-icon-div">';
    html += '<span class="dashboard-popup-icon">' + SHAPES[category](getColor(PORTAGE_COLOR_MAP[category])) + '</span>';
    html += escapeHtml(statusText(category, strings));
    html += '</div>';
    html += '<span class="popup-title"><h2 class="h1">' + escapeHtml(obstacle.name) + '</h2></span>';

    if (obstacle.slug) {
      html += '<a class="popup-btn popup-btn-right obstacle-details-btn" hreflang="' + escapeHtml(locale) + '" href="' +
        localePrefix + '/hindernisse/' + encodeURIComponent(obstacle.slug) + '/">';
      html += escapeHtml(strings.more_details);
      html += '</a>';
    }

    return html;
  }

  var strings = getStrings();

  var module = {
    id: 'obstacle-portage',

    // The tab's id in the URL hash: German, like every URL segment of the
    // site, the same in both languages (owner ruling, 19 Dec 2026). The id
    // above stays the analytics value and the DOM and CSS hook.
    hash: 'hindernis-portage',

    getName: function() {
      return strings.name;
    },

    usesMap: true,

    usesBoth: false,

    activate: function(context) {
      destroyCharts();

      // Refresh i18n strings on each activation
      strings = getStrings();

      var titleEl = document.getElementById('dashboard-title');
      if (titleEl) {
        titleEl.textContent = strings.name;
      }

      var descriptionEl = document.getElementById('dashboard-description');
      if (descriptionEl) {
        descriptionEl.innerHTML = strings.description;
      }

      // --- Map markers ---
      var map = context.map;
      var obstacleData = (global.PaddelbuchDashboardData &&
        global.PaddelbuchDashboardData.obstaclePortageMapData) || [];

      var withCount = 0;
      var withoutCount = 0;
      var unknownCount = 0;

      if (map && L && L.layerGroup && L.marker && L.divIcon) {
        markerLayerGroup = L.layerGroup();

        for (var j = 0; j < obstacleData.length; j++) {
          var obstacle = obstacleData[j];

          if (obstacle.lat == null || obstacle.lon == null) {
            continue;
          }

          var category = categoryOf(obstacle);
          var colorKey = PORTAGE_COLOR_MAP[category];
          var markerColor = getColor(colorKey);
          var svgHtml = SHAPES[category](markerColor);

          if (category === 'withPortage') {
            withCount++;
          } else if (category === 'withoutPortage') {
            withoutCount++;
          } else {
            unknownCount++;
          }

          var icon = L.divIcon({
            html: svgHtml,
            className: 'obstacle-portage-marker',
            iconSize: [14, 14],
            iconAnchor: [7, 7]
          });

          var zOffset = category === 'withoutPortage' ? 2000 : (category === 'unknown' ? 1000 : 0);
          // keyboard:false keeps the marker out of the tab order (the
          // markers-in-view list is the keyboard path); the name says what
          // it is (UX finding C01).
          var marker = L.marker([obstacle.lat, obstacle.lon], {
            icon: icon,
            zIndexOffset: zOffset,
            keyboard: false
          });
          if (global.PaddelbuchMapA11y) {
            global.PaddelbuchMapA11y.nameMarker(marker, buildLabel(obstacle, strings));
          }
          marker.bindPopup(buildPopupHtml(obstacle, strings));
          markerLayerGroup.addLayer(marker);
        }

        markerLayerGroup.addTo(map);
      } else {
        // Count without map
        for (var k = 0; k < obstacleData.length; k++) {
          var cat = obstacleData[k].portageCategory || 'unknown';
          if (cat === 'withPortage') {
            withCount++;
          } else if (cat === 'withoutPortage') {
            withoutCount++;
          } else {
            unknownCount++;
          }
        }
      }

      // --- Legend + chart (sorted by count descending, matching statistics dashboard) ---
      var segments = [
        { name: strings.without_portage, count: withoutCount, colorKey: PORTAGE_COLOR_MAP['withoutPortage'], catKey: 'withoutPortage' },
        { name: strings.unknown, count: unknownCount, colorKey: PORTAGE_COLOR_MAP['unknown'], catKey: 'unknown' },
        { name: strings.with_portage, count: withCount, colorKey: PORTAGE_COLOR_MAP['withPortage'], catKey: 'withPortage' }
      ];
      segments.sort(function(a, b) { return b.count - a.count; });
      describeSegments(segments);

      var legendEl = document.getElementById('dashboard-legend');
      if (legendEl) {
        var legendHtml = '';
        legendHtml += '<div class="dashboard-legend-items">';

        for (var i = 0; i < segments.length; i++) {
          var legendCat = segments[i];
          var catColorKey = PORTAGE_COLOR_MAP[legendCat.catKey];
          var catColor = getColor(catColorKey);
          var shapeSvg = SHAPES[legendCat.catKey](catColor);

          legendHtml += '<div class="dashboard-legend-item">';
          legendHtml += '<span class="dashboard-legend-shape">' + shapeSvg + '</span>';
          legendHtml += '<span>' + escapeHtml(legendCat.name) + chartText.legendCount(legendCat.text) + '</span>';
          legendHtml += '</div>';
        }

        legendHtml += '</div>';

        var chartLabel = chartText.summary(strings.name, String(withCount + withoutCount + unknownCount), segments);
        legendHtml += '<div class="statistics-chart-container">';
        legendHtml += '<canvas data-chart-section="obstacle-portage"' + chartText.canvasAttrs(chartLabel) + '></canvas>';
        legendHtml += '</div>';

        legendEl.innerHTML = legendHtml;

        var canvas = legendEl.querySelector('canvas[data-chart-section="obstacle-portage"]');
        createStackedBarChart(canvas, segments);
      }
    },

    deactivate: function() {
      destroyCharts();

      var titleEl = document.getElementById('dashboard-title');
      if (titleEl) {
        titleEl.textContent = '';
      }

      var descriptionEl = document.getElementById('dashboard-description');
      if (descriptionEl) {
        descriptionEl.innerHTML = '';
      }

      var legendEl = document.getElementById('dashboard-legend');
      if (legendEl) {
        legendEl.innerHTML = '';
      }

      if (markerLayerGroup) {
        try {
          markerLayerGroup.remove();
        } catch (e) {
          // Layer may already have been removed
        }
        markerLayerGroup = null;
      }
    }
  };

  // Expose globally for testing and direct access
  global.PaddelbuchObstaclePortageDashboard = module;

  // Expose internals for testing
  global.PaddelbuchObstaclePortageDashboard.getStrings = getStrings;
  global.PaddelbuchObstaclePortageDashboard.createStackedBarChart = createStackedBarChart;
  global.PaddelbuchObstaclePortageDashboard.destroyCharts = destroyCharts;
  global.PaddelbuchObstaclePortageDashboard.getColor = getColor;
  global.PaddelbuchObstaclePortageDashboard.PORTAGE_COLOR_MAP = PORTAGE_COLOR_MAP;
  global.PaddelbuchObstaclePortageDashboard.SHAPES = SHAPES;
  global.PaddelbuchObstaclePortageDashboard.buildPopupHtml = buildPopupHtml;
  global.PaddelbuchObstaclePortageDashboard.buildLabel = buildLabel;

  // Register on the dashboard registry
  (global.PaddelbuchDashboardRegistry = global.PaddelbuchDashboardRegistry || []).push(module);

})(typeof window !== 'undefined' ? window : this);
