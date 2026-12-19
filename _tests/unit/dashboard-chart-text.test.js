/**
 * @jest-environment jsdom
 */

/**
 * Chart numbers as text on the data quality dashboards (UX findings C29,
 * C33, N23 and the 70 + 24 + 5 = 99 % portage bar):
 *
 * - shares() rounds by largest remainder, so the parts always add up to 100;
 * - every legend entry on all five tabs shows its count (and on the map tabs
 *   its share), zero states included;
 * - every chart canvas is role="img" with a name that lists every part;
 * - the in-bar percentage labels use the same shares as the legend;
 * - the tooltip has a 14 px font, square corners and the white/navy box
 *   from _paddelbuch_colours.scss.
 */

const fc = require('fast-check');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const chartText = require(path.join(ROOT, 'assets/js/dashboard-chart-text.js'));

// A Chart.js stand-in that records each chart's config.
let charts;
function FakeChart(canvas, config) {
  this.canvas = canvas;
  this.config = config;
  this.destroy = jest.fn();
  charts.push(this);
}

const COLORS = {
  chartTooltipBackground: '#ffffff',
  chartTooltipText: '#1b1e43',
  chartTooltipBorder: '#1b1e43'
};

function setupPage(chartI18n) {
  document.documentElement.lang = 'de';
  document.body.innerHTML =
    '<h2 id="dashboard-title"></h2><div id="dashboard-description"></div>' +
    '<div id="dashboard-legend"></div><div id="dashboard-content"></div>' +
    (chartI18n ? '<script type="application/json" id="dashboard-chart-i18n">' + JSON.stringify(chartI18n) + '</script>' : '');
  charts = [];
  window.Chart = FakeChart;
  window.PaddelbuchColors = COLORS;
  delete window.PaddelbuchDashboardRegistry;
}

function load(file, globalName) {
  delete window[globalName];
  jest.isolateModules(() => { require(path.join(ROOT, 'assets/js', file)); });
  return window[globalName];
}

function legendTexts(selector) {
  return Array.from(document.querySelectorAll(selector)).map((el) => el.textContent.replace(/\s+/g, ' ').trim());
}

// Runs a chart's percentage label plugin against a recording 2D context and
// returns the texts it draws. Each segment is wide enough for its label.
function drawnLabels(chart) {
  const texts = [];
  const ctx = {
    save() {}, restore() {}, fillText(t) { texts.push(t); }, measureText() { return { width: 10 }; },
    set fillStyle(v) {}, set font(v) {}, set textAlign(v) {}, set textBaseline(v) {}
  };
  const fake = {
    ctx,
    canvas: chart.canvas,
    chartArea: { top: 0, bottom: 40, left: 0, right: 1000 },
    scales: { x: { getPixelForValue: (v) => v * 10 } },
    data: chart.config.data
  };
  chart.config.plugins[0].afterDraw(fake);
  return texts;
}

afterEach(() => {
  document.body.innerHTML = '';
  delete window.Chart;
  delete window.PaddelbuchColors;
  delete window.PaddelbuchDashboardData;
  delete window.PaddelbuchDashboardRegistry;
});

describe('shares(): largest remainder', () => {
  test('52, 18 and 4 of 74 give 70, 24 and 6 (not 70 + 24 + 5 = 99)', () => {
    expect(chartText.shares([52, 18, 4])).toEqual([70, 24, 6]);
  });

  test('a total of zero gives zero shares', () => {
    expect(chartText.shares([0, 0, 0])).toEqual([0, 0, 0]);
    expect(chartText.shares([])).toEqual([]);
  });

  test('one part of 634 is 100, the empty parts 0', () => {
    expect(chartText.shares([634, 0, 0])).toEqual([100, 0, 0]);
  });

  test('ties go to the earlier part', () => {
    expect(chartText.shares([1, 1, 1])).toEqual([34, 33, 33]);
  });

  test('for any counts with a positive total: whole numbers, sum 100, each within 1 of the exact share', () => {
    fc.assert(fc.property(
      fc.array(fc.integer({ min: 0, max: 100000 }), { minLength: 1, maxLength: 12 }).filter((a) => a.some((v) => v > 0)),
      (values) => {
        const s = chartText.shares(values);
        const total = values.reduce((a, b) => a + b, 0);
        expect(s.reduce((a, b) => a + b, 0)).toBe(100);
        s.forEach((v, i) => {
          expect(Number.isInteger(v)).toBe(true);
          expect(Math.abs(v - values[i] / total * 100)).toBeLessThan(1);
        });
      }
    ), { numRuns: 300 });
  });
});

describe('countText(), summary() and tooltip()', () => {
  test('count, unit and share', () => {
    expect(chartText.countText(52, '', 70)).toBe('52 (70%)');
    expect(chartText.countText(1732, 'km', 60)).toBe('1732 km (60%)');
    expect(chartText.countText(447)).toBe('447');
  });

  test('the summary pattern comes from #dashboard-chart-i18n, German by default', () => {
    setupPage(null);
    expect(chartText.summary('Hindernisse', '74', [{ name: 'Unbekannt', text: '52' }]))
      .toBe('Hindernisse, 74 insgesamt: Unbekannt 52');
    setupPage({ summary: '%{title}, %{total} in total: %{parts}' });
    expect(chartText.summary('Obstacles', '74', [{ name: 'Unknown', text: '52' }, { name: 'Stale', text: '0' }]))
      .toBe('Obstacles, 74 in total: Unknown 52, Stale 0');
  });

  test('tooltip: 14 px, square corners, white box with a navy border from PaddelbuchColors', () => {
    window.PaddelbuchColors = { chartTooltipBackground: '#fefefe', chartTooltipText: '#111111', chartTooltipBorder: '#222222' };
    const fn = () => 'x';
    const t = chartText.tooltip(fn);
    expect(t.enabled).toBe(true);
    expect(t.bodyFont.size).toBe(14);
    expect(t.cornerRadius).toBe(0);
    expect(t.borderWidth).toBeGreaterThanOrEqual(1);
    expect(t.backgroundColor).toBe('#fefefe');
    expect(t.bodyColor).toBe('#111111');
    expect(t.borderColor).toBe('#222222');
    expect(t.callbacks.label).toBe(fn);
  });

  test('the tooltip colours are defined in _paddelbuch_colours.scss', () => {
    const scss = require('fs').readFileSync(path.join(ROOT, '_sass/settings/_paddelbuch_colours.scss'), 'utf-8');
    expect(scss).toMatch(/^\$chart-tooltip-background: #ffffff;/m);
    expect(scss).toMatch(/^\$chart-tooltip-text: #1b1e43;/m);
    expect(scss).toMatch(/^\$chart-tooltip-border: #1b1e43;/m);
  });
});

describe('page wiring', () => {
  const fs = require('fs');
  const page = fs.readFileSync(path.join(ROOT, 'offene-daten/datenqualitaet.html'), 'utf-8');

  test('the helper loads after Chart.js and before every dashboard module', () => {
    const scripts = (page.match(/^ {2}- (\/assets\/js\/\S+)$/gm) || []).map((l) => l.trim().slice(2));
    const at = (name) => scripts.indexOf('/assets/js/' + name);
    expect(at('dashboard-chart-text.js')).toBeGreaterThan(at('vendor/chart.umd.js'));
    ['statistics-dashboard.js', 'spot-freshness-dashboard.js', 'freshness-dashboard.js',
      'coverage-dashboard.js', 'obstacle-portage-dashboard.js'].forEach((m) => {
      expect(at(m)).toBeGreaterThan(at('dashboard-chart-text.js'));
    });
  });

  test('the summary pattern is a JSON data block with an i18n key in both locales', () => {
    expect(page).toMatch(/<script type="application\/json" id="dashboard-chart-i18n">\s*\{\s*"summary": "\{% t dashboards\.chart_summary %\}"\s*\}\s*<\/script>/);
    const R = require('../helpers/language-rules');
    ['de', 'en'].forEach((l) => {
      const v = R.flatten(R.loadI18n(l))['dashboards.chart_summary'];
      expect(v).toContain('%{title}');
      expect(v).toContain('%{total}');
      expect(v).toContain('%{parts}');
    });
  });
});

describe('Statistics tab', () => {
  const METRICS = {
    spots: { total: 738, byType: [
      { slug: 'einstieg-ausstieg', name: 'Ein- und Ausstieg', count: 447 },
      { slug: 'no-entry', name: 'Ort ohne Zutritt', count: 104 },
      { slug: 'nur-ausstieg', name: 'Nur Ausstieg', count: 0 }
    ] },
    obstacles: { total: 74, withPortageRoute: 18, withoutPortageRoute: 4, unknownPortage: 52 },
    protectedAreas: { total: 693, byType: [
      { slug: 'schilfgebiet', name: 'Schilfgebiet', count: 304 },
      { slug: 'teleskizone', name: 'Teleskizone', count: 2 },
      { slug: 'wasserskizone', name: 'Wasserskizone', count: 1 }
    ] }
  };

  function activate() {
    setupPage(null);
    window.PaddelbuchDashboardData = { statisticsMetrics: JSON.parse(JSON.stringify(METRICS)) };
    const mod = load('statistics-dashboard.js', 'PaddelbuchStatisticsDashboard');
    mod.activate({ contentEl: document.getElementById('dashboard-content') });
    return mod;
  }

  test('every legend entry shows its count, the tiny and the zero ones too', () => {
    activate();
    const texts = legendTexts('.statistics-legend-item');
    expect(texts).toEqual(expect.arrayContaining([
      'Ein- und Ausstieg: 447', 'Ort ohne Zutritt: 104', 'Nur Ausstieg: 0',
      'Unbekannt: 52', 'Portage-Route verfügbar: 18', 'Keine Portage-Route verfügbar: 4',
      'Schilfgebiet: 304', 'Teleskizone: 2', 'Wasserskizone: 1'
    ]));
    document.querySelectorAll('.statistics-legend-item').forEach((el) => {
      expect(el.querySelector('.dashboard-legend-count')).not.toBeNull();
    });
  });

  test('each chart canvas is an image named by its title, total and every count', () => {
    activate();
    const canvases = Array.from(document.querySelectorAll('#dashboard-content canvas'));
    expect(canvases.length).toBe(3);
    canvases.forEach((c) => expect(c.getAttribute('role')).toBe('img'));
    const byId = {};
    canvases.forEach((c) => { byId[c.getAttribute('data-chart-section')] = c.getAttribute('aria-label'); });
    expect(byId.spots).toBe('Einstiegsorte, 738 insgesamt: Ein- und Ausstieg: 447, Ort ohne Zutritt: 104, Nur Ausstieg: 0');
    expect(byId.obstacles).toBe('Hindernisse, 74 insgesamt: Unbekannt: 52, Portage-Route verfügbar: 18, Keine Portage-Route verfügbar: 4');
    expect(byId['protected-areas']).toBe('Schutzgebiete, 693 insgesamt: Schilfgebiet: 304, Teleskizone: 2, Wasserskizone: 1');
  });

  test('the charts use the shared tooltip', () => {
    activate();
    expect(charts.length).toBe(3);
    const t = charts[1].config.options.plugins.tooltip;
    expect(t.bodyFont.size).toBe(14);
    expect(t.backgroundColor).toBe('#ffffff');
    expect(t.callbacks.label({ datasetIndex: 0 })).toBe('Unbekannt: 52');
  });
});

describe('map tab summary bars', () => {
  test('obstacle portage: counts and shares that add up to 100, in the legend, the name and the bar', () => {
    setupPage(null);
    window.PaddelbuchDashboardData = { obstaclePortageMapData: [].concat(
      Array(52).fill({ portageCategory: 'unknown' }),
      Array(18).fill({ portageCategory: 'withPortage' }),
      Array(4).fill({ portageCategory: 'withoutPortage' })
    ) };
    const mod = load('obstacle-portage-dashboard.js', 'PaddelbuchObstaclePortageDashboard');
    mod.activate({ map: null });
    expect(legendTexts('#dashboard-legend .dashboard-legend-item')).toEqual([
      'Unbekannt 52 (70%)', 'Portage-Route verfügbar 18 (24%)', 'Keine Portage-Route verfügbar 4 (6%)'
    ]);
    const canvas = document.querySelector('#dashboard-legend canvas');
    expect(canvas.getAttribute('role')).toBe('img');
    expect(canvas.getAttribute('aria-label')).toBe(
      'Hindernis-Portage-Routen, 74 insgesamt: Unbekannt 52 (70%), Portage-Route verfügbar 18 (24%), Keine Portage-Route verfügbar 4 (6%)');
    expect(drawnLabels(charts[0])).toEqual(['70%', '24%', '6%']);
    expect(charts[0].config.options.plugins.tooltip.callbacks.label({ datasetIndex: 2 })).toBe('Keine Portage-Route verfügbar: 4 (6%)');
  });

  test('spot freshness: zero states show "0 (0%)" and get no bar label', () => {
    setupPage(null);
    window.PaddelbuchDashboardData = { statisticsMetrics: { spots: { freshness: { fresh: 634, aging: 0, stale: 0 } } } };
    const mod = load('spot-freshness-dashboard.js', 'PaddelbuchSpotFreshnessDashboard');
    mod.activate({ map: null, contentEl: document.getElementById('dashboard-content') });
    expect(legendTexts('#dashboard-legend .dashboard-legend-item')).toEqual([
      'Aktuell (≤ 2 Jahre) 634 (100%)', 'Mittel (2–5 Jahre) 0 (0%)', 'Veraltet (> 5 Jahre) 0 (0%)'
    ]);
    const canvas = document.querySelector('#dashboard-legend canvas');
    expect(canvas.getAttribute('role')).toBe('img');
    expect(canvas.getAttribute('aria-label')).toBe(
      'Aktualität der Einstiegsorte, 634 insgesamt: Aktuell (≤ 2 Jahre) 634 (100%), Mittel (2–5 Jahre) 0 (0%), Veraltet (> 5 Jahre) 0 (0%)');
    expect(drawnLabels(charts[0])).toEqual(['100%']);
    // The tooltip says the count with its share, like the legend.
    expect(charts[0].config.options.plugins.tooltip.callbacks.label({ datasetIndex: 0 })).toBe('Aktuell (≤ 2 Jahre): 634 (100%)');
    expect(charts[0].config.options.plugins.tooltip.callbacks.label({ datasetIndex: 1 })).toBe('Mittel (2–5 Jahre): 0 (0%)');
  });

  test('waterway freshness: lengths in km with shares, zero states included', () => {
    setupPage(null);
    window.PaddelbuchDashboardData = { freshnessMetrics: [], freshnessSummary: { fresh: 2015.7, aging: 0, stale: 0, noData: 873.8 } };
    const mod = load('freshness-dashboard.js', 'PaddelbuchFreshnessDashboard');
    mod.activate({ map: null, legendEl: document.getElementById('dashboard-legend') });
    expect(legendTexts('#dashboard-legend .dashboard-legend-item')).toEqual([
      'Aktuell (≤ 2 Jahre) 2016 km (70%)', 'Mittel (2–5 Jahre) 0 km (0%)',
      'Veraltet (> 5 Jahre) 0 km (0%)', 'Keine Einstiegsorte 874 km (30%)'
    ]);
    const canvas = document.querySelector('#dashboard-legend canvas');
    expect(canvas.getAttribute('role')).toBe('img');
    expect(canvas.getAttribute('aria-label')).toMatch(/^Gewässeraktualität, 2890 km insgesamt: Aktuell \(≤ 2 Jahre\) 2016 km \(70%\), /);
    expect(drawnLabels(charts[0])).toEqual(['70%', '30%']);
    expect(charts[0].config.options.plugins.tooltip.callbacks.label({ datasetIndex: 0 })).toBe('Aktuell (≤ 2 Jahre): 2016 km (70%)');
    expect(charts[0].config.options.plugins.tooltip.callbacks.label({ datasetIndex: 3 })).toBe('Keine Einstiegsorte: 874 km (30%)');
  });

  test('coverage: metres shown as km with shares', () => {
    setupPage(null);
    window.PaddelbuchDashboardData = { coverageMetrics: [], coverageSummary: { coveredLength: 1731951.2, uncoveredLength: 1155467.4 } };
    const mod = load('coverage-dashboard.js', 'PaddelbuchCoverageDashboard');
    mod.activate({ map: null, legendEl: document.getElementById('dashboard-legend') });
    const texts = legendTexts('#dashboard-legend .dashboard-legend-item');
    expect(texts[0]).toMatch(/ 1732 km \(60%\)$/);
    expect(texts[1]).toMatch(/ 1155 km \(40%\)$/);
    const canvas = document.querySelector('#dashboard-legend canvas');
    expect(canvas.getAttribute('role')).toBe('img');
    expect(canvas.getAttribute('aria-label')).toMatch(/^Gewässerabdeckung, 2887 km insgesamt: .* 1732 km \(60%\), .* 1155 km \(40%\)$/);
    expect(drawnLabels(charts[0])).toEqual(['60%', '40%']);
    const tip = charts[0].config.options.plugins.tooltip.callbacks.label;
    expect(tip({ datasetIndex: 0 })).toMatch(/: 1732 km \(60%\)$/);
    expect(tip({ datasetIndex: 1 })).toMatch(/: 1155 km \(40%\)$/);
  });
});
