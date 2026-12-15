/**
 * The language switcher in the header (UX finding C42).
 *
 * - The toggle keeps its visible text ("Sprache" / "Language") and has the
 *   accessible name nav.language_current ("Sprache: Deutsch" / "Language:
 *   English"): the name starts with the visible text (WCAG 2.5.3) and says
 *   which language is current.
 * - The active language is marked aria-current="true"; the other languages
 *   are links to the same page in that language and carry no aria-current.
 *
 * The source checks run everywhere. The built-site check reads every built
 * page of _site/ (Amplify runs `npm test` after the build) and is skipped
 * when there is no build.
 */

const fs = require('fs');
const path = require('path');
const R = require('../helpers/language-rules');

const HEADER = fs.readFileSync(path.join(R.ROOT, '_includes', 'header.html'), 'utf-8');

describe('header.html source', () => {
  test('the toggle has aria-label from nav.language_current and shows nav.language', () => {
    const toggle = /<a [^>]*id="nav-dropdown-lang"[^>]*>\s*([^<]*?)\s*<\/a>/.exec(HEADER);
    expect(toggle).not.toBeNull();
    expect(toggle[0]).toContain('aria-label="{% t nav.language_current %}"');
    expect(toggle[1]).toBe('{% t nav.language %}');
  });

  test('only the active language item has aria-current="true"', () => {
    const active = /<a class="dropdown-item active"[^>]*>/.exec(HEADER)[0];
    const other = /<a class="dropdown-item" [^>]*>/.exec(HEADER)[0];
    expect(active).toContain('aria-current="true"');
    expect(other).not.toContain('aria-current');
    expect((HEADER.match(/aria-current/g) || []).length).toBe(1);
  });
});

describe('_i18n nav.language_current', () => {
  const EXPECTED = { de: 'Sprache: Deutsch', en: 'Language: English' };

  test.each(['de', 'en'])('%s: names the current language and starts with the visible text', (locale) => {
    const nav = R.loadI18n(locale).nav;
    expect(nav.language_current).toBe(EXPECTED[locale]);
    expect(nav.language_current.startsWith(nav.language)).toBe(true);
  });
});

const SITE = path.join(R.ROOT, '_site');
const hasSite = fs.existsSync(path.join(SITE, 'index.html')) && fs.existsSync(path.join(SITE, 'en', 'index.html'));
const describeBuilt = hasSite ? describe : describe.skip;

function walk(dir, out) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) {
      if (d.name !== 'assets' && d.name !== 'api') walk(p, out);
    } else if (d.name.endsWith('.html')) out.push(p);
  });
  return out;
}

describeBuilt('built site: the language switcher on every page', () => {
  const pages = hasSite ? walk(SITE, []) : [];
  const enDir = path.join(SITE, 'en') + path.sep;

  test('every page with a header names the current language and marks only it aria-current', () => {
    const problems = [];
    let checked = 0;
    pages.forEach((file) => {
      const html = fs.readFileSync(file, 'utf-8');
      if (html.indexOf('id="nav-dropdown-lang"') === -1) return; // redirect stubs and the like
      checked++;
      const locale = file.startsWith(enDir) ? 'en' : 'de';
      const rel = path.relative(SITE, file);
      const label = /id="nav-dropdown-lang"[^>]*aria-label="([^"]*)"/.exec(html);
      const expected = locale === 'de' ? 'Sprache: Deutsch' : 'Language: English';
      if (!label || label[1] !== expected) problems.push(rel + ': toggle name ' + (label ? label[1] : 'missing'));
      const items = html.match(/<a class="dropdown-item[^"]*"[^>]*hreflang="\w+"[^>]*>/g) || [];
      const marked = items.filter((a) => a.indexOf('aria-current') !== -1);
      if (marked.length !== 1 || marked[0].indexOf('hreflang="' + locale + '"') === -1 || marked[0].indexOf('active') === -1) {
        problems.push(rel + ': aria-current on ' + marked.length + ' items');
      }
    });
    expect(checked).toBeGreaterThan(10);
    expect(problems).toEqual([]);
  });
});
