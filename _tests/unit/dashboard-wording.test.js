/**
 * @jest-environment jsdom
 */

/**
 * Data quality dashboard wording (WP6: UX findings C32, S-DQ-10 to 13 and
 * the English casing), de and en. The exact strings are pinned in
 * _tests/fixtures/owner-wording.json; this file checks what they must say
 * and that the Statistics tab renders the two notes.
 */

const path = require('path');
const R = require('../helpers/language-rules');

const ROOT = path.join(__dirname, '..', '..');
const FLAT = { de: R.flatten(R.loadI18n('de')), en: R.flatten(R.loadI18n('en')) };
const dash = (l) => Object.keys(FLAT[l]).filter((k) => k.startsWith('dashboards.'));

describe.each(['de', 'en'])('dashboard strings (%s)', (l) => {
  const t = (k) => FLAT[l][k];

  test('no code-styled field name (updatedAt) or HTML in any dashboard string', () => {
    dash(l).forEach((k) => {
      expect(t(k)).not.toMatch(/updatedAt|<code>|<\/?[a-z]+[ >]/i);
    });
  });

  test('both freshness tabs say that age is the time since the last change of an entry', () => {
    const since = l === 'de' ? /Das Alter ist die Zeit seit der letzten Änderung/ : /Age is the time since .* last changed/;
    expect(t('dashboards.freshness.description')).toMatch(since);
    expect(t('dashboards.spot_freshness.description')).toMatch(since);
    expect(t('dashboards.spot_freshness.description')).toMatch(l === 'de' ? /zuletzt bearbeitet/ : /last edited/);
  });

  test('spot freshness says the no-entry spots are not on its map', () => {
    expect(t('dashboards.spot_freshness.description')).toMatch(l === 'de' ? /Orte ohne Zutritt sind nicht auf dieser Karte/ : /No Entry Spots are not on this map/);
  });

  test('coverage states the 5 km rule and that the bar is a share of length', () => {
    const d = t('dashboards.coverage.description');
    expect(d).toMatch(/5 km/);
    expect(d).toMatch(l === 'de' ? /Anteil an der Gesamtlänge/ : /share of the total length/);
  });

  test('the entries note names all five kinds of entry and takes the total', () => {
    const n = t('dashboards.statistics.entries_note');
    const kinds = l === 'de'
      ? ['Einstiegsort', 'Hindernis', 'Schutzgebiet', 'Gewässer', 'Gewässerereignis']
      : ['spot', 'obstacle', 'protected area', 'waterway', 'waterway event notice'];
    kinds.forEach((k) => expect(n).toContain(k));
    expect(n).toContain('%{total}');
  });

  test('the paddle craft note says the counts overlap, in the paddle craft terms', () => {
    expect(t('dashboards.statistics.paddle_craft_note')).toMatch(l === 'de' ? /Paddelboottypen.*überschneiden/ : /paddle craft type.*overlap/);
  });
});

test('English legend and popup labels are in sentence case', () => {
  ['dashboards.coverage.covered', 'dashboards.coverage.not_covered', 'dashboards.freshness.legend_title',
    'dashboards.freshness.fresh', 'dashboards.freshness.no_data', 'dashboards.freshness.popup_median_age',
    'dashboards.statistics.with_portage', 'dashboards.statistics.without_portage',
    'dashboards.obstacle_portage.with_portage', 'dashboards.obstacle_portage.without_portage'].forEach((k) => {
    const words = FLAT.en[k].split(/\s+/).slice(1);
    words.forEach((w) => expect(`${k}: ${w}`).not.toMatch(/: [A-Z]/));
  });
});

describe('Statistics tab notes', () => {
  function activate(i18n) {
    document.body.innerHTML = '<h2 id="dashboard-title"></h2><div id="dashboard-description"></div><div id="dashboard-content"></div>' +
      (i18n ? '<script type="application/json" id="statistics-i18n">' + JSON.stringify(i18n) + '</script>' : '');
    window.Chart = undefined;
    window.PaddelbuchDashboardData = { statisticsMetrics: {
      paddleCraftTypes: [{ slug: 'hardshell', name: 'Hartschalenboot', count: 582 }, { slug: 'klappbar-und-aufblasbar', name: 'Klappbar und aufblasbar', count: 627 }],
      dataSourceTypes: [{ slug: 'a', name: 'A', count: 1034 }, { slug: 'b', name: 'B', count: 736 }],
      dataLicenseTypes: [{ slug: 'c', name: 'C', count: 1092 }, { slug: 'd', name: 'D', count: 678 }]
    } };
    delete window.PaddelbuchStatisticsDashboard;
    jest.isolateModules(() => { require(path.join(ROOT, 'assets/js/statistics-dashboard.js')); });
    window.PaddelbuchStatisticsDashboard.activate({ contentEl: document.getElementById('dashboard-content') });
    return Array.from(document.querySelectorAll('.statistics-section')).map((sec) => ({
      title: sec.querySelector('.statistics-section-title').textContent,
      note: sec.querySelector('.statistics-section-note') ? sec.querySelector('.statistics-section-note').textContent : null
    }));
  }

  afterEach(() => {
    delete window.PaddelbuchDashboardData;
    delete window.PaddelbuchStatisticsDashboard;
    delete window.PaddelbuchDashboardRegistry;
  });

  test('the source and licence sections define "Einträge" with their total; the craft section notes the overlap', () => {
    const notes = {};
    activate(null).forEach((s) => { notes[s.title] = s.note; });
    expect(notes['Einträge nach Datenquelle']).toBe('Ein Eintrag ist ein Einstiegsort, ein Hindernis, ein Schutzgebiet, ein Gewässer oder ein Gewässerereignis; zusammen 1770 Einträge.');
    expect(notes['Einträge nach Datenlizenz']).toBe(notes['Einträge nach Datenquelle']);
    expect(notes['Verfügbare Einstiegsorte nach Paddelboottyp']).toBe(FLAT.de['dashboards.statistics.paddle_craft_note']);
    expect(notes['Einstiegsorte']).toBeNull();
  });

  test('each note sits directly under its section title, before the figures', () => {
    activate(null);
    const notes = document.querySelectorAll('.statistics-section-note');
    expect(notes.length).toBe(3);
    notes.forEach((n) => {
      expect(n.previousElementSibling.classList.contains('statistics-section-title')).toBe(true);
      expect(n.nextElementSibling.classList.contains('statistics-figures-grid')).toBe(true);
    });
  });

  test('the notes come from the page i18n block (English)', () => {
    const notes = {};
    activate({ data_source_title: 'Entries by Data Source', entries_note: FLAT.en['dashboards.statistics.entries_note'], paddle_craft_note: 'P' })
      .forEach((s) => { notes[s.title] = s.note; });
    expect(notes['Entries by Data Source']).toBe('An entry is a spot, an obstacle, a protected area, a waterway or a waterway event notice; 1770 entries in all.');
  });

  test('the page passes both notes to the module', () => {
    const page = require('fs').readFileSync(path.join(ROOT, 'offene-daten/datenqualitaet.html'), 'utf-8');
    expect(page).toContain('"entries_note": "{% t dashboards.statistics.entries_note %}"');
    expect(page).toContain('"paddle_craft_note": "{% t dashboards.statistics.paddle_craft_note %}"');
  });
});
