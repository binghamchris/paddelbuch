/**
 * Language scan of the built site (_site/). Amplify runs `npm test` after
 * `rake build:site`, so this checks the pages that ship; locally it checks
 * the last build and is skipped when there is none.
 *
 * On every built page, for the strings a visitor reads or a screen reader
 * announces (text, alt, title, aria-label, placeholder, meta description and
 * the UI-string JSON blocks):
 *
 * - German pages carry no English UI string, English pages no German one
 *   (C37). A UI string is an _i18n value of the other locale that differs
 *   from every value of the page locale; proper names are allowed
 *   (NAME_ALLOW_LIST in _tests/helpers/language-rules.js);
 * - no 'ß' (rule 1), no 'Veranstaltungshinweis' or bare 'Event Notice'
 *   (rule 3), no numeric date and no month name of the other language
 *   (rule 4).
 *
 * Text that comes from Contentful is not the repo's to fix: a hit whose text
 * appears in the Contentful data (_data/*.yml) is counted and listed in the
 * test output, but does not fail the test. Those go to the owner's list of
 * manual Contentful edits.
 */

const fs = require('fs');
const path = require('path');
const R = require('../helpers/language-rules');
const { pageStrings } = require('../helpers/built-page-strings');

const SITE = path.join(R.ROOT, '_site');
const DATA = path.join(R.ROOT, '_data');
const hasSite = fs.existsSync(path.join(SITE, 'index.html')) && fs.existsSync(path.join(SITE, 'en', 'index.html'));
const describeBuilt = hasSite ? describe : describe.skip;

function walk(dir, out) {
  out = out || [];
  fs.readdirSync(dir, { withFileTypes: true }).forEach((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) {
      if (d.name !== 'assets' && d.name !== 'api') walk(p, out);
    } else if (d.name.endsWith('.html')) {
      out.push(p);
    }
  });
  return out;
}

// All Contentful text, whitespace-normalised, for the provenance check.
function contentfulCorpus() {
  const files = [];
  if (fs.existsSync(DATA)) {
    fs.readdirSync(DATA).forEach((f) => { if (f.endsWith('.yml')) files.push(path.join(DATA, f)); });
    const types = path.join(DATA, 'types');
    if (fs.existsSync(types)) fs.readdirSync(types).forEach((f) => { if (f.endsWith('.yml')) files.push(path.join(types, f)); });
  }
  return R.normalise(files.map((f) => fs.readFileSync(f, 'utf-8')).join(' ')
    .replace(/\\n/g, ' ').replace(/''/g, "'"));
}

const OTHER_MONTHS = {
  // Month abbreviations of the other language that the page language does not share
  de: R.MONTHS.en.filter((m) => R.MONTHS.de.indexOf(m) === -1),
  en: R.MONTHS.de.filter((m) => R.MONTHS.en.indexOf(m) === -1)
};

function wrongMonthDate(text, locale) {
  const re = new RegExp('\\b\\d{2} (' + OTHER_MONTHS[locale].join('|') + ') \\d{4}\\b');
  return re.test(text);
}

describeBuilt('built site: language rules on every page', () => {
  let results;

  beforeAll(() => {
    const corpus = contentfulCorpus();
    const foreign = { de: R.foreignUiStrings('en'), en: R.foreignUiStrings('de') };
    const fromRepo = [];
    const fromContentful = new Map();
    let pages = 0;

    walk(SITE).forEach((file) => {
      const rel = path.relative(SITE, file);
      const locale = rel.split(path.sep)[0] === 'en' ? 'en' : 'de';
      pages++;
      const seen = new Set();
      pageStrings(fs.readFileSync(file, 'utf-8')).forEach(({ where, text }) => {
        const s = R.normalise(text);
        if (!s) return;
        const rules = [];
        if (foreign[locale].has(s)) rules.push('other-language UI string');
        if (locale === 'de' && R.SHARP_S.test(s)) rules.push('ß');
        if (R.VERANSTALTUNGSHINWEIS.test(s) || (locale === 'en' && R.BARE_EVENT_NOTICE.test(s))) rules.push('event notice term');
        if (R.NUMERIC_DATE.test(s) || wrongMonthDate(s, locale)) rules.push('date format');
        rules.forEach((rule) => {
          const key = rule + '|' + where + '|' + s;
          if (seen.has(key)) return;
          seen.add(key);
          // Contentful text is matched sentence by sentence: a meta description
          // joins paragraphs and is cut at 160 characters.
          const sentences = s.replace(/\.\.\.$/, '').split(/(?<=[.!?:]) /).filter((x) => x.length > 3);
          // UI attributes and the UI-string blocks never carry Contentful text.
          const contentText = where === 'text' || where === 'meta[content]';
          if (contentText && sentences.length && sentences.every((x) => corpus.indexOf(x) !== -1)) {
            const k = rule + ': ' + s.slice(0, 80);
            fromContentful.set(k, (fromContentful.get(k) || 0) + 1);
          } else {
            fromRepo.push(rel + ' [' + where + '] ' + rule + ': ' + s.slice(0, 120));
          }
        });
      });
    });

    results = { pages, fromRepo, fromContentful };
    if (fromContentful.size) {
      // eslint-disable-next-line no-console -- the list the owner fixes in Contentful
      console.log('Language scan: ' + fromContentful.size + ' Contentful strings break a language rule ' +
        '(not failing; fix in Contentful):\n' +
        Array.from(fromContentful.entries()).slice(0, 40).map(([k, n]) => '  ' + n + 'x ' + k).join('\n'));
    }
  });

  test('scans both locales', () => {
    expect(results.pages).toBeGreaterThan(20);
  });

  test('no repo-side text breaks a language rule (C37, C39, owner rules 1, 3, 4)', () => {
    expect(results.fromRepo.slice(0, 50)).toEqual([]);
  });

  test('the scan bites: the old English strings are UI strings for German pages', () => {
    const foreignOnDe = R.foreignUiStrings('en');
    ['Zoom in', 'Toggle navigation', 'The Paddel Buch Logo', 'Improve this map'].forEach((s) => {
      expect(foreignOnDe.has(s)).toBe(true);
    });
    expect(R.foreignUiStrings('de').has('Weitere Details')).toBe(true);
    expect(wrongMonthDate('Zuletzt aktualisiert: 08 Mar 2026', 'de')).toBe(true);
    expect(wrongMonthDate('Last Updated: 08 Mär 2026', 'en')).toBe(true);
    expect(wrongMonthDate('08 Mai 2026', 'de')).toBe(false);
  });
});

describeBuilt('built site: the header, titles and dates', () => {
  const page = (rel) => fs.readFileSync(path.join(SITE, rel), 'utf-8');

  test.each([
    ['index.html', 'de', 'Paddel-Buch-Logo', 'Navigation ein-/ausblenden'],
    ['en/index.html', 'en', 'Paddel Buch logo', 'Toggle navigation']
  ])('%s: logo alt and menu button name', (rel, locale, alt, label) => {
    const html = page(rel);
    expect(html).toContain('alt="' + alt + '"');
    expect(html).toContain('class="navbar-toggler"');
    expect(html).toMatch(new RegExp('navbar-toggler[^>]*aria-label="' + label.replace(/[/]/g, '\\/') + '"'));
  });

  test('the data quality page title is localised', () => {
    expect(page('offene-daten/datenqualitaet/index.html')).toContain('<title>Datenqualit\u00e4t | Paddel Buch</title>');
    expect(page('en/offene-daten/datenqualitaet/index.html')).toContain('<title>Data Quality | Paddel Buch</title>');
  });

  test.each([['offene-daten/api/index.html', 'de'], ['en/offene-daten/api/index.html', 'en']])(
    '%s: the "last updated" column is DD MMM YYYY', (rel, locale) => {
      const cells = (page(rel).match(/<td>([^<]*)<\/td>/g) || []).map((c) => c.replace(/<\/?td>/g, '').trim())
        .filter((c) => /\d{4}/.test(c));
      expect(cells.length).toBeGreaterThan(0);
      cells.forEach((c) => expect(c).toMatch(R.dateFormatRegex(locale)));
    });

  test.each([['index.html', 'de'], ['en/index.html', 'en']])('%s: the default meta description is in the page language',
    (rel, locale) => {
      const m = /<meta name="description" content="([^"]*)"/.exec(page(rel));
      expect(m[1]).toBe(R.loadI18n(locale).meta.description);
    });
});
