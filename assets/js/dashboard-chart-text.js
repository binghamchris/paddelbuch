/**
 * Paddelbuch Dashboard Chart Text
 *
 * Shared by the five dashboard modules so every stacked bar chart says its
 * numbers in text, not only in the canvas (UX findings C29, C33, N23):
 *
 *   - shares(): whole-number percentages that add up to exactly 100
 *     (largest remainder), so a bar labelled 70% + 24% + 5% cannot happen.
 *   - legendCount(): the count (and share) after each legend entry,
 *     including zero states ("Veraltet 0").
 *   - nameCanvas(): role="img" and an accessible name summarising the chart
 *     ("Hindernisse, 74 insgesamt: Unbekannt 52, ...").
 *   - tooltip(): Chart.js tooltip options with a 14 px font and a white box
 *     with a navy border, so the box stands out from dark and light segments.
 *     The colours come from _paddelbuch_colours.scss via PaddelbuchColors.
 *
 * Load before the dashboard modules (offene-daten/datenqualitaet.html).
 * The summary pattern is read from #dashboard-chart-i18n.
 */

(function(global) {
  'use strict';

  var DEFAULT_SUMMARY = '%{title}, %{total} insgesamt: %{parts}';

  function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /**
   * Whole-number percentages of `values` that sum to exactly 100 when the
   * total is above zero (largest remainder method: floor every share, then
   * give the missing points to the largest remainders, earlier entries first
   * on a tie). All zeros when the total is zero.
   *
   * @param {number[]} values - non-negative numbers
   * @returns {number[]}
   */
  function shares(values) {
    var list = (values || []).map(function(v) { return v > 0 ? v : 0; });
    var total = list.reduce(function(sum, v) { return sum + v; }, 0);
    if (!(total > 0)) return list.map(function() { return 0; });
    var exact = list.map(function(v) { return v / total * 100; });
    var result = exact.map(Math.floor);
    var missing = 100 - result.reduce(function(sum, v) { return sum + v; }, 0);
    var order = exact
      .map(function(v, i) { return { i: i, rest: v - Math.floor(v) }; })
      .sort(function(a, b) { return (b.rest - a.rest) || (a.i - b.i); });
    for (var k = 0; k < missing; k++) {
      result[order[k % order.length].i] += 1;
    }
    return result;
  }

  /** "70%", the format the bars already use. */
  function formatShare(share) {
    return share + '%';
  }

  /**
   * Text of a count with an optional unit and share: "52", "52 (70%)",
   * "1732 km (60%)".
   *
   * @param {number} count - already rounded for display
   * @param {string} [unit] - e.g. "km"
   * @param {number} [share] - whole percent; omitted when undefined
   */
  function countText(count, unit, share) {
    var text = String(count) + (unit ? ' ' + unit : '');
    if (typeof share === 'number') text += ' (' + formatShare(share) + ')';
    return text;
  }

  /** The legend entry's count as HTML, after the entry's name. */
  function legendCount(text) {
    return ' <span class="dashboard-legend-count">' + escapeHtml(text) + '</span>';
  }

  function getStrings() {
    var result = { summary: DEFAULT_SUMMARY };
    var el = typeof document !== 'undefined' ? document.getElementById('dashboard-chart-i18n') : null;
    if (!el) return result;
    try {
      var parsed = JSON.parse(el.textContent);
      if (parsed && typeof parsed.summary === 'string' && parsed.summary !== '') {
        result.summary = parsed.summary;
      }
    } catch (e) {
      // Keep the default
    }
    return result;
  }

  /**
   * The chart's accessible name: title, total and every part with its
   * count, zero parts included.
   *
   * @param {string} title
   * @param {string} totalText - e.g. "738" or "2887 km"
   * @param {Array<{name:string, text:string}>} parts
   * @returns {string}
   */
  function summary(title, totalText, parts) {
    var list = (parts || []).map(function(p) { return p.name + ' ' + p.text; }).join(', ');
    return getStrings().summary
      .replace('%{title}', title || '')
      .replace('%{total}', totalText)
      .replace('%{parts}', list);
  }

  /** The attributes for a chart canvas in an HTML string. */
  function canvasAttrs(label) {
    return ' role="img" aria-label="' + escapeHtml(label) + '"';
  }

  /**
   * Chart.js tooltip options: readable size, square corners, and a box that
   * contrasts with every segment colour (white fill, navy border and text).
   *
   * @param {Function} labelFn - Chart.js label callback
   */
  function tooltip(labelFn) {
    var colors = global.PaddelbuchColors || {};
    var text = colors.chartTooltipText || '#1b1e43';
    return {
      enabled: true,
      backgroundColor: colors.chartTooltipBackground || '#ffffff',
      titleColor: text,
      bodyColor: text,
      borderColor: colors.chartTooltipBorder || '#1b1e43',
      borderWidth: 1,
      cornerRadius: 0,
      padding: 8,
      bodyFont: { size: 14 },
      titleFont: { size: 14 },
      callbacks: { label: labelFn }
    };
  }

  var api = {
    shares: shares,
    formatShare: formatShare,
    countText: countText,
    legendCount: legendCount,
    summary: summary,
    canvasAttrs: canvasAttrs,
    tooltip: tooltip,
    getStrings: getStrings
  };

  global.PaddelbuchDashboardChartText = api;

  // Dual_Export: same API object for Node/Jest.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }

})(typeof window !== 'undefined' ? window : this);
