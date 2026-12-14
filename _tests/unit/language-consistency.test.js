/**
 * @jest-environment jsdom
 */

/**
 * The owner's language rules (docs/glossary.md), checked from the source
 * files so `npm test` (the Amplify build) catches a regression without a
 * built site:
 *
 * 1. no 'ß' in _i18n, templates, pages or script string literals;
 * 2. '.' as the decimal separator in the dashboards (no locale number
 *    formatting anywhere in assets/js);
 * 3. 'Gewässerereignis(se)' / 'Waterway Event Notice(s)': no
 *    'Veranstaltungshinweis' and no bare 'Event Notice' in UI strings;
 * 4. one date format, DD MMM YYYY, in date-utils.js, the popups and every
 *    date a template prints;
 *
 * and the client-side fallback copies of UI strings equal _i18n, so a page
 * without its i18n block shows the same words.
 */

const fs = require('fs');
const path = require('path');
const fc = require('fast-check');
const R = require('../helpers/language-rules');

const ROOT = R.ROOT;
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf-8');
const I18N = { de: R.loadI18n('de'), en: R.loadI18n('en') };
const FLAT = { de: R.flatten(I18N.de), en: R.flatten(I18N.en) };
const t = (locale, key) => FLAT[locale][key];

function listFiles(dir, ext, out) {
  out = out || [];
  const abs = path.join(ROOT, dir);
  if (!fs.existsSync(abs)) return out;
  fs.readdirSync(abs, { withFileTypes: true }).forEach((d) => {
    const rel = path.join(dir, d.name);
    if (d.isDirectory()) {
      if (d.name !== 'vendor') listFiles(rel, ext, out);
    } else if (d.name.endsWith(ext)) {
      out.push(rel);
    }
  });
  return out;
}

const TEMPLATES = []
  .concat(listFiles('_includes', '.html'))
  .concat(listFiles('_layouts', '.html'))
  .concat(listFiles('offene-daten', '.html'))
  .concat(listFiles('gewaesser', '.html'))
  .concat(['index.html', '404.html']);
const SCRIPTS = listFiles('assets/js', '.js');

// Visible text of a Liquid template: text between tags plus the alt, title,
// aria-label and placeholder values; no comments, Liquid tags, class names or
// file names.
function templateText(src) {
  const body = src
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/\{% comment %\}[\s\S]*?\{% endcomment %\}/g, ' ')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ');
  const attrs = [];
  body.replace(/\s(?:alt|title|aria-label|placeholder)="([^"]*)"/g, (m, v) => { attrs.push(v); return m; });
  return attrs.join(' ') + ' ' + body
    .replace(/<[^>]*>/g, ' ')
    .replace(/\{%[\s\S]*?%\}|\{\{[\s\S]*?\}\}/g, ' ');
}

// String literals of a script (single and double quoted), without comments
// and console messages (developer text, not UI).
function scriptStrings(src) {
  const code = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:\\])\/\/.*$/gm, '$1')
    .replace(/console\.\w+\([^;]*;/g, ' ');
  const out = [];
  const re = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"/g;
  let m;
  while ((m = re.exec(code)) !== null) out.push(m[1] !== undefined ? m[1] : m[2]);
  return out;
}

describe("rule 1: no 'ß' (Swiss German)", () => {
  test.each(['de', 'en'])('_i18n/%s.yml', (locale) => {
    const offenders = Object.keys(FLAT[locale]).filter((k) => R.SHARP_S.test(FLAT[locale][k]));
    expect(offenders).toEqual([]);
  });

  test('templates and pages', () => {
    const offenders = TEMPLATES.filter((f) => R.SHARP_S.test(read(f)));
    expect(offenders).toEqual([]);
  });

  test('script string literals, also written as \\u00df', () => {
    const offenders = [];
    SCRIPTS.forEach((f) => {
      scriptStrings(read(f)).forEach((s) => {
        if (R.SHARP_S.test(s)) offenders.push(f + ': ' + s);
      });
    });
    expect(offenders).toEqual([]);
  });

  test('the check bites: it finds ß, \\u00df and &szlig; but not "ss"', () => {
    ['schlie\u00dfen', 'schlie\\u00dfen', 'schlie&szlig;en', 'schlie\\u00DFen'].forEach((s) => {
      expect(R.SHARP_S.test(s)).toBe(true);
    });
    expect(R.SHARP_S.test('schliessen')).toBe(false);
  });
});

describe('rule 3: event notice terms', () => {
  test.each(['de', 'en'])('_i18n/%s.yml has no Veranstaltungshinweis and no bare Event Notice', (locale) => {
    const offenders = Object.keys(FLAT[locale]).filter((k) =>
      R.VERANSTALTUNGSHINWEIS.test(FLAT[locale][k]) || R.BARE_EVENT_NOTICE.test(FLAT[locale][k]));
    expect(offenders).toEqual([]);
  });

  test('templates (visible text) and script string literals', () => {
    const offenders = [];
    TEMPLATES.forEach((f) => {
      const text = templateText(read(f));
      if (R.VERANSTALTUNGSHINWEIS.test(text) || R.BARE_EVENT_NOTICE.test(text)) offenders.push(f);
    });
    SCRIPTS.forEach((f) => {
      scriptStrings(read(f)).forEach((s) => {
        if (R.VERANSTALTUNGSHINWEIS.test(s) || R.BARE_EVENT_NOTICE.test(s)) offenders.push(f + ': ' + s);
      });
    });
    expect(offenders).toEqual([]);
  });

  test('the owner terms are used', () => {
    expect(t('de', 'event_notices.title')).toBe('Gew\u00e4sserereignisse');
    expect(t('de', 'layers.event_notices')).toBe('Gew\u00e4sserereignisse');
    expect(t('en', 'event_notices.title')).toBe('Waterway Event Notices');
    expect(t('en', 'layers.event_notices')).toBe('Waterway Event Notices');
    expect(t('en', 'api.event_notices')).toBe('Waterway Event Notices');
  });

  test('the check bites', () => {
    expect(R.BARE_EVENT_NOTICE.test('Event Notices')).toBe(true);
    expect(R.BARE_EVENT_NOTICE.test('no event notices for this waterway')).toBe(true);
    expect(R.BARE_EVENT_NOTICE.test('Waterway Event Notices')).toBe(false);
    expect(R.BARE_EVENT_NOTICE.test('waterway event notice: X')).toBe(false);
    expect(R.VERANSTALTUNGSHINWEIS.test('keine Veranstaltungshinweise')).toBe(true);
  });
});

describe('rule 4: one date format, DD MMM YYYY', () => {
  const dateUtils = require(path.join(ROOT, 'assets/js/date-utils.js')).PaddelbuchDateUtils ||
    window.PaddelbuchDateUtils;
  const arbDate = fc.date({ min: new Date('1990-01-01T00:00:00Z'), max: new Date('2040-12-31T00:00:00Z'), noInvalidDate: true });

  test.each(['de', 'en'])('%s: formatDate, formatLongDate and formatDateTime', (locale) => {
    const re = R.dateFormatRegex(locale);
    fc.assert(fc.property(arbDate, (d) => {
      expect(dateUtils.formatDate(d, locale)).toMatch(re);
      expect(dateUtils.formatLongDate(d, locale)).toMatch(re);
      expect(dateUtils.formatDateTime(d, locale)).toMatch(re);
    }), { numRuns: 200 });
  });

  test('the month abbreviations follow the project rule (Mär, Mai, Okt, Dez)', () => {
    expect(dateUtils.monthsAbbr.de).toEqual(R.MONTHS.de);
    expect(dateUtils.monthsAbbr.en).toEqual(R.MONTHS.en);
    expect(dateUtils.formatDate('2026-03-08T12:00:00', 'de')).toBe('08 M\u00e4r 2026');
    expect(dateUtils.formatDate('2026-03-08T12:00:00', 'en')).toBe('08 Mar 2026');
  });

  test('the notice popup prints its dates as DD MMM YYYY', () => {
    window.PaddelbuchDateUtils = dateUtils;
    window.PaddelbuchHtmlUtils = require(path.join(ROOT, 'assets/js/html-utils.js')).PaddelbuchHtmlUtils ||
      window.PaddelbuchHtmlUtils;
    require(path.join(ROOT, 'assets/js/event-notice-popup.js'));
    ['de', 'en'].forEach((locale) => {
      const html = window.PaddelbuchEventNoticePopup.generateEventNoticePopupContent(
        { name: 'X', slug: 'x', startDate: '2026-05-02', endDate: '2026-12-24' }, locale);
      const cells = (html.match(/<td>([^<]*)<\/td>/g) || []).map((c) => c.replace(/<\/?td>/g, ''));
      expect(cells.length).toBe(2);
      cells.forEach((c) => expect(c).toMatch(R.dateFormatRegex(locale)));
    });
  });

  test('scripts use no Intl or toLocale* date formatting', () => {
    const offenders = SCRIPTS.filter((f) => /Intl\.DateTimeFormat|toLocaleDateString|toLocaleString\(/.test(read(f)));
    expect(offenders).toEqual([]);
  });

  test('every date a template prints goes through localized_date / localized_datetime', () => {
    const offenders = [];
    TEMPLATES.forEach((f) => {
      const src = read(f);
      const re = /\{\{\s*([^}]*(?:updatedAt|createdAt|startDate|endDate|last_updates|site\.time)[^}]*)\}\}/g;
      let m;
      while ((m = re.exec(src)) !== null) {
        if (/\|\s*(jsonify|escape|url_encode|append)/.test(m[1]) && !/localized_date/.test(m[1])) continue; // data, not display
        if (!/\|\s*localized_date(time)?\b/.test(m[1])) offenders.push(f + ': ' + m[0]);
      }
    });
    expect(offenders).toEqual([]);
  });
});

describe("rule 2: '.' as the decimal separator (dashboards and charts)", () => {
  test('no locale number formatting in assets/js', () => {
    const offenders = SCRIPTS.filter((f) => /Intl\.NumberFormat|toLocaleString\(/.test(read(f)));
    expect(offenders).toEqual([]);
  });

  test.each(['de', 'en'])('%s: the freshness popups print ages with a "."', (locale) => {
    document.documentElement.lang = locale;
    window.PaddelbuchMapA11y = undefined;
    jest.isolateModules(() => {
      require(path.join(ROOT, 'assets/js/spot-freshness-dashboard.js'));
    });
    const dash = window.PaddelbuchSpotFreshnessDashboard;
    fc.assert(fc.property(fc.integer({ min: 1, max: 20000 }), (days) => {
      const html = dash.buildPopupHtml({ name: 'S', slug: 's', category: 'fresh', ageDays: days },
        { popup_age: 'Alter', popup_years: 'Jahre', more_details: 'Weitere Details' });
      const m = /Alter: ([^ ]+) Jahre/.exec(html);
      expect(m).not.toBeNull();
      expect(m[1]).toMatch(/^\d+\.\d$/);
      expect(m[1]).not.toMatch(R.DECIMAL_COMMA);
    }), { numRuns: 100 });
    document.documentElement.lang = 'de';
  });
});

describe('client fallbacks equal _i18n', () => {
  beforeAll(() => {
    window.PaddelbuchHtmlUtils = require(path.join(ROOT, 'assets/js/html-utils.js')).PaddelbuchHtmlUtils ||
      window.PaddelbuchHtmlUtils;
  });

  test.each(['de', 'en'])('%s: spot popup labels', (locale) => {
    const popup = require(path.join(ROOT, 'assets/js/spot-popup.js'));
    const labels = popup.getLabels(locale);
    expect(labels).toEqual({
      gps: t(locale, 'labels.gps'),
      approxAddress: t(locale, 'labels.approx_address'),
      type: t(locale, 'labels.type'),
      potentiallyUsableBy: t(locale, 'labels.potentially_usable_by'),
      copy: t(locale, 'actions.copy'),
      copyGps: t(locale, 'actions.copy_gps'),
      copyAddress: t(locale, 'actions.copy_address'),
      navigate: t(locale, 'actions.navigate'),
      moreDetails: t(locale, 'labels.more_details')
    });
  });

  test.each(['de', 'en'])('%s: rejected spot popup label and icon alt', (locale) => {
    const popup = require(path.join(ROOT, 'assets/js/spot-popup.js'));
    const html = popup.generateRejectedSpotPopupContent({ name: 'X', slug: 'x' }, locale);
    expect(html).toContain('alt="' + t(locale, 'spot_icons.no_entry') + '"');
    expect(html).toContain('</span>' + t(locale, 'spot_types.no_entry') + '</div>');
  });

  test.each(['de', 'en'])('%s: obstacle popup strings', (locale) => {
    require(path.join(ROOT, 'assets/js/obstacle-popup.js'));
    expect(window.PaddelbuchObstaclePopup.strings[locale]).toEqual({
      portageLabel: t(locale, 'obstacles.portage_possible'),
      yes: t(locale, 'labels.yes'),
      no: t(locale, 'labels.no'),
      unknown: t(locale, 'labels.unknown'),
      moreDetails: t(locale, 'labels.more_details')
    });
  });

  test.each(['de', 'en'])('%s: notice popup strings', (locale) => {
    window.PaddelbuchDateUtils = require(path.join(ROOT, 'assets/js/date-utils.js')).PaddelbuchDateUtils ||
      window.PaddelbuchDateUtils;
    require(path.join(ROOT, 'assets/js/event-notice-popup.js'));
    expect(window.PaddelbuchEventNoticePopup.strings[locale]).toEqual({
      startDate: t(locale, 'event_notices.approx_start_date'),
      endDate: t(locale, 'event_notices.approx_end_date'),
      moreDetails: t(locale, 'labels.more_details')
    });
  });

  test('semantic search fallbacks are the German search.* strings', () => {
    const search = require(path.join(ROOT, 'assets/js/semantic-search.js'));
    const snake = (k) => k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
    Object.keys(search.I18N_DEFAULTS).forEach((k) => {
      expect([k, search.I18N_DEFAULTS[k]]).toEqual([k, t('de', 'search.' + snake(k))]);
    });
  });

  test.each([
    ['statistics', 'statistics'], ['freshness', 'freshness'], ['coverage', 'coverage'],
    ['spot-freshness', 'spot_freshness'], ['obstacle-portage', 'obstacle_portage']
  ])('%s dashboard fallbacks are the German dashboards.%s strings', (file, section) => {
    const src = read('assets/js/' + file + '-dashboard.js');
    const block = /function getStrings\(\) \{\s*var defaults = (\{[\s\S]*?\});/.exec(src)[1];
    // eslint-disable-next-line no-new-func -- test only: evaluates a literal object from the source
    const defaults = new Function('return ' + block)();
    Object.keys(defaults).forEach((k) => {
      if (defaults[k] === '') return; // no fallback on purpose (descriptions with markup)
      expect([k, defaults[k]]).toEqual([k, t('de', 'dashboards.' + section + '.' + k)]);
    });
  });

  test.each(['de', 'en'])('%s: spot type names come from the type data when the page has them', (locale) => {
    jest.resetModules();
    document.body.innerHTML = '<script type="application/json" id="layer-control-config">' +
      JSON.stringify({ currentLocale: locale, spotTypeNames: { rasthalte: 'From data ' + locale } }) + '</script>';
    const popup = require(path.join(ROOT, 'assets/js/spot-popup.js'));
    popup._resetConfiguredNames();
    expect(popup.getSpotTypeName('rasthalte', locale)).toBe('From data ' + locale);
    // A slug the data does not name falls back to the table.
    expect(popup.getSpotTypeName('nur-einstieg', locale)).toBe(popup.spotTypeNames['nur-einstieg'][locale]);
    document.body.innerHTML = '';
    popup._resetConfiguredNames();
  });

  test("the spot type names follow the Contentful names 'Emergency Landing' and 'Rest Stop'", () => {
    const popup = require(path.join(ROOT, 'assets/js/spot-popup.js'));
    expect(popup.spotTypeNames.notauswasserungsstelle.en).toBe('Emergency Landing');
    expect(popup.spotTypeNames.rasthalte.en).toBe('Rest Stop');
    const files = ['_i18n/en.yml', 'assets/js/spot-popup.js', '_includes/spot-icon.html',
      '_plugins/collection_generator.rb', '_plugins/precompute_generator.rb'];
    files.forEach((f) => expect(read(f)).not.toMatch(/Emergency Exit|emergency exit|Rest Spot|Rest spot|rest spot/));
    expect(t('en', 'spot_types.emergency')).toBe('Emergency Landing Spots');
    expect(t('en', 'spot_types.rest')).toBe('Rest Stops');
  });
});

describe('C37: no English UI text on German pages from templates', () => {
  test('the header takes the logo alt and the menu button name from _i18n', () => {
    const header = read('_includes/header.html');
    expect(header).toContain('alt="{% t header.logo_alt %}"');
    expect(header).toContain('aria-label="{% t header.toggle_navigation %}"');
    expect(t('de', 'header.toggle_navigation')).toBe('Navigation ein-/ausblenden');
  });

  test('the data quality page title is per locale', () => {
    const page = read('offene-daten/datenqualitaet.html');
    expect(page).toMatch(/^title_key: dashboards\.title$/m);
    expect(page).not.toMatch(/^title: /m);
    expect(read('_includes/resolve-meta.html')).toContain("page.title_key == 'dashboards.title'");
  });

  test('pages without a description get the localised meta.description', () => {
    expect(read('_layouts/default.html')).not.toMatch(/site\.description/);
    expect(read('_includes/resolve-meta.html')).toContain('{% t meta.description %}');
  });

  test('the Leaflet control strings are in #map-a11y-config and _i18n in both locales', () => {
    const cfg = read('_includes/map-a11y-config.html');
    ['zoom_in', 'zoom_out', 'popup_close', 'locate_title', 'locate_outside', 'improve_map', 'leaflet_title', 'osm_contributors']
      .forEach((key) => {
        expect(cfg).toContain('{% t map.' + key + ' %}');
        expect(t('de', 'map.' + key)).toBeTruthy();
        expect(t('en', 'map.' + key)).toBeTruthy();
      });
    expect(t('de', 'map.zoom_in')).toBe('Hineinzoomen');
    expect(t('de', 'map.improve_map')).toBe('Karte verbessern');
  });

  test('the map scripts pass the localised strings to Leaflet', () => {
    const map = read('assets/js/paddelbuch-map.js');
    expect(map).toContain('zoomControlOptions');
    expect(map).toContain('localizeAttribution');
    expect(map).toContain('strings.improveMap');
    expect(map).not.toMatch(/>Improve this map</);
    const dash = read('assets/js/dashboard-map.js');
    expect(dash).toContain('zoomControlOptions');
    expect(dash).toContain('localizeAttribution');
    expect(dash).not.toMatch(/<\/a> contributors/);
  });

  test('no template branches on the locale to print a literal (use {% t %})', () => {
    const touched = ['_includes/header.html', '_includes/spot-icon.html', '_includes/rejected-spot-content.html',
      '_includes/obstacle-popup.html', '_includes/event-popup.html'];
    touched.forEach((f) => {
      expect([f, /\{% if current_locale == 'en' %\}[^{]*[A-Za-z][^{]*\{% else %\}/.test(read(f))]).toEqual([f, false]);
    });
  });
});

describe('C39: fact tables use no colon after the label', () => {
  test.each([
    '_includes/spot-detail-content.html', '_includes/obstacle-detail-content.html',
    '_includes/notice-detail-content.html', '_includes/rejected-spot-content.html',
    '_includes/event-popup.html', '_includes/obstacle-popup.html', '_includes/event-list.html'
  ])('%s', (f) => {
    expect(read(f)).not.toMatch(/:\s*<\/th>/);
  });

  test('the JS popups', () => {
    ['assets/js/event-notice-popup.js', 'assets/js/obstacle-popup.js'].forEach((f) => {
      expect([f, /':<\/th>'/.test(read(f))]).toEqual([f, false]);
    });
  });
});
