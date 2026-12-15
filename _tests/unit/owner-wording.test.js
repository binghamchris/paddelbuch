/**
 * The wording the language review (PR #190) settled on, pinned key by key.
 *
 * _tests/fixtures/owner-wording.json holds every _i18n string that PR #190
 * and PR #192 added or reworded, in both locales: spot type names from
 * Contentful ('Emergency Landing', 'Rest Stop'), British spellings
 * ('Licence', 'Ageing'), Swiss German ('schliessen'), the hyphenated
 * 'Paddel-Buch-Datenbank', 'Gewässerereignis', the language switcher name,
 * and so on. The rule tests (language-consistency.test.js) catch a forbidden
 * term; this one catches any other change of an agreed string, such as
 * 'Entry & Exit' going back to 'Entry & Exit Spots'.
 *
 * Changing one of these strings on purpose is allowed: change it in _i18n
 * and in the fixture in the same commit, and say so in the pull request.
 *
 * Also pins the unit spacing in the obstacle detail template ('280 m').
 */

const fs = require('fs');
const path = require('path');
const R = require('../helpers/language-rules');

const PINNED = require('../fixtures/owner-wording.json');
const FLAT = { de: R.flatten(R.loadI18n('de')), en: R.flatten(R.loadI18n('en')) };

describe('agreed wording in _i18n', () => {
  test('the fixture is not empty and lists both locales for every key', () => {
    expect(Object.keys(PINNED).length).toBeGreaterThan(50);
    Object.keys(PINNED).forEach((key) => {
      expect(Object.keys(PINNED[key]).sort()).toEqual(['de', 'en']);
    });
  });

  test.each(Object.keys(PINNED))('%s', (key) => {
    expect({ de: FLAT.de[key], en: FLAT.en[key] }).toEqual(PINNED[key]);
  });

  test('the pinned strings follow the owner rules themselves', () => {
    Object.keys(PINNED).forEach((key) => {
      ['de', 'en'].forEach((locale) => {
        const text = PINNED[key][locale];
        expect(text).not.toMatch(R.SHARP_S);
        expect(text).not.toMatch(R.VERANSTALTUNGSHINWEIS);
        expect(text).not.toMatch(R.BARE_EVENT_NOTICE);
        expect(text).not.toMatch(/Swiss-Canoe-/);
      });
    });
  });
});

describe('tip type names stay unhyphenated (owner ruling)', () => {
  test("no 'Swiss-Canoe-Tipp' or 'Swiss-Canoe-Öko-Tipp' in the templates, scripts, plugins, _i18n or docs", () => {
    const dirs = ['_i18n', '_includes', '_layouts', '_plugins', 'assets/js', 'docs'];
    const offenders = [];
    const visit = (dir) => {
      fs.readdirSync(path.join(R.ROOT, dir), { withFileTypes: true }).forEach((d) => {
        const rel = dir + '/' + d.name;
        if (d.isDirectory()) { if (d.name !== 'vendor' && d.name !== 'archive') visit(rel); return; }
        if (!/\.(js|rb|html|yml|md)$/.test(d.name)) return;
        if (/Swiss-Canoe-/.test(fs.readFileSync(path.join(R.ROOT, rel), 'utf-8'))) offenders.push(rel);
      });
    };
    dirs.forEach(visit);
    expect(offenders).toEqual([]);
  });
});

describe("the no-entry spot is 'Ort ohne Zutritt' (owner ruling)", () => {
  test("'Kein' plus 'Zutritt' appears nowhere in _i18n, templates, scripts or plugins", () => {
    const dirs = ['_i18n', '_includes', '_layouts', '_plugins', 'assets/js'];
    const offenders = [];
    const visit = (dir) => {
      fs.readdirSync(path.join(R.ROOT, dir), { withFileTypes: true }).forEach((d) => {
        const rel = dir + '/' + d.name;
        if (d.isDirectory()) { if (d.name !== 'vendor' && d.name !== 'archive') visit(rel); return; }
        if (!/\.(js|rb|html|yml|md)$/.test(d.name)) return;
        if (new RegExp("Kein" + " Zutritt").test(fs.readFileSync(path.join(R.ROOT, rel), 'utf-8'))) offenders.push(rel);
      });
    };
    dirs.forEach(visit);
    expect(offenders).toEqual([]);
  });
});

describe('units take a space', () => {
  test("the obstacle detail page prints the portage distance as '280 m'", () => {
    const html = fs.readFileSync(path.join(R.ROOT, '_includes', 'obstacle-detail-content.html'), 'utf-8');
    expect(html).toContain('{{ obstacle.portageDistance | escape }} m</td>');
  });
});
