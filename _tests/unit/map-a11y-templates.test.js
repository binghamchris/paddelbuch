/**
 * @jest-environment jsdom
 */

/**
 * Templates and strings behind keyboard and screen-reader access to the maps
 * (UX findings C01-C03), checked from the source files, so `npm test` (the
 * Amplify build) catches a regression without a built site:
 *
 * - every map is a named region: home (map-init.html), the details pages and
 *   the data-quality dashboard map, with labels in both locales;
 * - the #map-a11y-config block (marker names, list labels, keyboard hint)
 *   is on every map page, renders to valid JSON in de and en, and its
 *   strings equal the built-in fallbacks in map-a11y.js, so a page without
 *   the block shows the same words;
 * - map-a11y.js and markers-in-view.js load before the script that creates
 *   the map (paddelbuch-map.js, dashboard-map.js), which only wires them
 *   when they are already defined;
 * - the Liquid popup includes use single a.popup-btn links (no
 *   <button><a> nesting) with their Tinylytics attributes, Details first,
 *   and an h2 styled as h1 for the title.
 */

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const ROOT = path.join(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf-8');
const I18N = { de: yaml.load(read('_i18n/de.yml')), en: yaml.load(read('_i18n/en.yml')) };
const DETAIL_LAYOUTS = ['spot', 'waterway', 'obstacle', 'notice'];

function t(locale, key) {
  return key.split('.').reduce((o, k) => (o == null ? o : o[k]), I18N[locale]);
}

// The opening tag of the element with this id.
function tagWithId(src, id) {
  const m = new RegExp('<div id="' + id.replace(/[{}]/g, '\\$&') + '"[^>]*>').exec(src);
  return m ? m[0] : null;
}

describe('maps are named regions', () => {
  test('home map (map-init.html): role=region with the home map label', () => {
    const tag = tagWithId(read('_includes/map-init.html'), '{{ map_id }}');
    expect(tag).toContain('role="region"');
    expect(tag).toContain('aria-label="{% t map.home_map_label %}"');
  });

  test('dashboard map (datenqualitaet.html): role=region with the dashboard map label', () => {
    const tag = tagWithId(read('offene-daten/datenqualitaet.html'), 'dashboard-map');
    expect(tag).toContain('role="region"');
    expect(tag).toContain('aria-label="{% t map.dashboard_map_label %}"');
  });

  test.each(DETAIL_LAYOUTS)('%s details map: role=region (not img) with its label', (type) => {
    const tag = tagWithId(read('_layouts/' + type + '.html'), type === 'notice' ? 'notice-map' : type + '-map');
    expect(tag).not.toBeNull();
    expect(tag).toContain('role="region"');
    expect(tag).toMatch(/aria-label="\{% t map\.\w+_map_label %\}"/);
  });

  test.each(['de', 'en'])('%s: every map label and skip link text exists and is not empty', (locale) => {
    const keys = ['map.home_map_label', 'map.dashboard_map_label', 'skip_links.search', 'skip_links.details'];
    DETAIL_LAYOUTS.forEach((type) => {
      const m = /aria-label="\{% t (map\.\w+_map_label) %\}"/.exec(read('_layouts/' + type + '.html'));
      keys.push(m[1]);
    });
    keys.forEach((k) => {
      expect(typeof t(locale, k)).toBe('string');
      expect(t(locale, k).trim()).not.toBe('');
    });
    expect(t('de', 'map.home_map_label')).not.toBe(t('en', 'map.home_map_label'));
  });
});

describe('#map-a11y-config strings', () => {
  function render(locale) {
    const CONFIG = read('_includes/map-a11y-config.html');
    const json = /<script type="application\/json" id="map-a11y-config">([\s\S]*?)<\/script>/.exec(CONFIG)[1]
      .replace(/\{% t ([\w.]+) %\}/g, (m, key) => {
        const v = t(locale, key);
        if (typeof v !== 'string') throw new Error('missing ' + locale + ' key ' + key);
        return v;
      });
    return JSON.parse(json);
  }

  function defaults(locale) {
    jest.resetModules();
    document.documentElement.lang = locale;
    document.body.innerHTML = '';
    const a11y = require(path.join(ROOT, 'assets/js/map-a11y.js'));
    a11y._resetStrings();
    return a11y.getStrings();
  }

  afterAll(() => { document.documentElement.lang = 'de'; });

  test.each(['de', 'en'])('%s: the block renders to valid JSON and equals the map-a11y.js fallbacks', (locale) => {
    expect(render(locale)).toEqual(defaults(locale));
  });

  test('the strings a keyboard user meets, de and en', () => {
    const de = render('de');
    const en = render('en');
    expect(de.keyboardHint).toBe('Pfeiltasten: verschieben, + / -: zoomen, Esc: Popup schliessen, Tab: Steuerung und Eintr\u00e4ge');
    expect(en.keyboardHint).toBe('Arrow keys: move, + / -: zoom, Esc: close popup, Tab: controls and items');
    expect(de.inViewToggle).toBe('Eintr\u00e4ge im Kartenausschnitt (%{count})');
    expect(en.inViewToggle).toBe('Items in map view (%{count})');
    expect(de.markerSpot).toBe('Einstiegsort: %{name}, %{type}');
    expect(en.markerSpot).toBe('Spot: %{name}, %{type}');
    expect(de.markerObstacle).toBe('Hindernis: %{name}');
    expect(en.markerObstacle).toBe('Obstacle: %{name}');
    expect(de.markerNotice).toBe('Gew\u00e4sserereignis: %{name}');
    expect(en.markerNotice).toBe('Waterway event notice: %{name}');
  });

  test('the block is on every map page: home, details pages, dashboard', () => {
    expect(read('_includes/map-init.html')).toContain('{% include map-a11y-config.html %}');
    expect(read('_includes/detail-map-layers.html')).toContain('{% include map-a11y-config.html %}');
    DETAIL_LAYOUTS.forEach((type) => {
      expect(read('_layouts/' + type + '.html')).toMatch(/\{% include detail-map-layers\.html/);
    });
    expect(read('offene-daten/datenqualitaet.html')).toContain('{% include map-a11y-config.html %}');
  });

  test('the page block wins over the fallbacks; a malformed block keeps them', () => {
    jest.resetModules();
    document.documentElement.lang = 'de';
    document.body.innerHTML = '<script type="application/json" id="map-a11y-config">' +
      JSON.stringify({ keyboardHint: 'Hinweis', inViewEmpty: '' }) + '</script>';
    let a11y = require(path.join(ROOT, 'assets/js/map-a11y.js'));
    a11y._resetStrings();
    expect(a11y.getStrings().keyboardHint).toBe('Hinweis');
    // An empty value does not blank out the fallback.
    expect(a11y.getStrings().inViewEmpty).toBe('Keine Eintr\u00e4ge im Kartenausschnitt.');

    document.body.innerHTML = '<script type="application/json" id="map-a11y-config">{not json</script>';
    a11y._resetStrings();
    expect(a11y.getStrings().keyboardHint).toBe(defaults('de').keyboardHint);
  });
});

describe('script order: map-a11y.js and markers-in-view.js before the map is created', () => {
  function order(src, names) {
    return names.map((n) => src.indexOf(n));
  }

  test.each(['_includes/map-init.html', ...DETAIL_LAYOUTS.map((type) => '_layouts/' + type + '.html')])('%s', (file) => {
    const idx = order(read(file), ["'/assets/js/map-a11y.js'", "'/assets/js/markers-in-view.js'", "'/assets/js/paddelbuch-map.js'"]);
    idx.forEach((i) => expect(i).toBeGreaterThan(-1));
    expect(idx[0]).toBeLessThan(idx[1]);
    expect(idx[1]).toBeLessThan(idx[2]);
  });

  test('datenqualitaet.html front matter: before dashboard-map.js and the dashboards', () => {
    const scripts = yaml.load(/^---\n([\s\S]*?)\n---/.exec(read('offene-daten/datenqualitaet.html'))[1]).scripts;
    const at = (n) => scripts.indexOf('/assets/js/' + n);
    expect(at('map-a11y.js')).toBeGreaterThan(-1);
    expect(at('map-a11y.js')).toBeLessThan(at('markers-in-view.js'));
    expect(at('markers-in-view.js')).toBeLessThan(at('dashboard-map.js'));
    ['spot-freshness-dashboard.js', 'obstacle-portage-dashboard.js'].forEach((d) => {
      if (at(d) > -1) expect(at('map-a11y.js')).toBeLessThan(at(d));
    });
  });
});

describe('Liquid popup includes: single action links, h2 titles', () => {
  const INCLUDES = {
    spot: { file: '_includes/spot-popup.html', events: ['popup.details', 'popup.navigate'] },
    rejected: { file: '_includes/rejected-popup.html', events: ['popup.details'] },
    obstacle: { file: '_includes/obstacle-popup.html', events: ['popup.details'] },
    notice: { file: '_includes/event-popup.html', events: ['popup.details'] }
  };
  // Opening <a ...> tags with class popup-btn (attributes may wrap lines).
  const links = (src) => src.match(/<a\s[^>]*class="popup-btn[^"]*"[^>]*>/g) || [];

  test.each(Object.keys(INCLUDES))('%s popup', (name) => {
    const { file, events } = INCLUDES[name];
    const src = read(file).replace(/<!--[\s\S]*?-->/g, '');
    expect(src).not.toMatch(/<button[\s>]/);
    expect(src).not.toMatch(/<h1[\s>]/);
    expect(src).toMatch(/<span class="popup-title"><h2 class="h1">/);

    const tags = links(src);
    expect(tags.map((tag) => /data-tinylytics-event="([^"]+)"/.exec(tag)[1])).toEqual(events);
    tags.forEach((tag) => {
      expect(tag).toMatch(/\shref="[^"]+"/);
      expect(tag).toMatch(/data-tinylytics-event-value="\{\{ \w+\.slug \}\}"/);
    });
    // Weitere Details first in the DOM (the initial focus and first Tab stop),
    // floated right so Navigate still shows on the left.
    expect(tags[0]).toMatch(/class="popup-btn popup-btn-right/);
    if (name === 'spot') {
      expect(tags[1]).toMatch(/target="_blank"/);
      expect(tags[1]).toMatch(/rel="noopener noreferrer"/);
    }
  });
});
