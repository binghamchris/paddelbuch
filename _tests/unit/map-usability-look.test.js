/**
 * @jest-environment jsdom
 *
 * Looks that PR #187-#189 promise, resolved through the compiled stylesheet
 * with the cascade helper (jsdom has no layout), so the Amplify build guards
 * them and not only the local Playwright run:
 *
 * - C08: the results pane header is drawn like the spot details pane's type
 *   row: the count in the row's brand font, size and weight (the old count
 *   was about 10px), the same rule under the row and the same top margin;
 *   the X is the details pane's 2.5rem square.
 * - C13: the 404 page's styles reach the page from the stylesheet (they were
 *   an inline <style>, which the CSP blocked): the full-height row, the
 *   message width, and a button that does not float right like other
 *   .navigate-btn links.
 */

const fs = require('fs');
const path = require('path');
const util = require('util');
if (typeof global.TextEncoder === 'undefined') global.TextEncoder = util.TextEncoder;
if (typeof global.TextDecoder === 'undefined') global.TextDecoder = util.TextDecoder;
const { JSDOM } = require('jsdom');
const { parseCss, createResolver } = require('../helpers/css-cascade');
const { compileApplicationCss, buildDetailPage } = require('../helpers/detail-page-dom');

const ROOT = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf-8');
const resolve = createResolver(parseCss(compileApplicationCss()));
const WIDE = { width: 1280, height: 800, reducedMotion: false };
const PHONE = { width: 390, height: 844, reducedMotion: false };

function stripLiquid(html) {
  return html
    .replace(/^---\s*\n[\s\S]*?\n---\s*\n?/, '')
    .replace(/{%-?\s*comment\s*-?%}[\s\S]*?{%-?\s*endcomment\s*-?%}/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/{%-?[\s\S]*?-?%}/g, '')
    .replace(/{{-?[\s\S]*?-?}}/g, 'x');
}

function homeDocument() {
  const pane = stripLiquid(read('_includes/search-results-pane.html'));
  return new JSDOM('<body class="page-home"><div class="home-map-layout"><div id="map" class="map"></div>' + pane + '</div></body>').window.document;
}

describe('C08: results pane header looks like the details pane type row', () => {
  let home, count, header, typeRow;
  beforeAll(() => {
    home = homeDocument();
    count = home.querySelector('.search-results-count');
    header = home.querySelector('.search-results-header');
    typeRow = buildDetailPage('spot').document.querySelector('.spot-icon-div');
  });

  test.each([['wide', WIDE], ['phone', PHONE]])('%s: the count has the type row font, size and weight', (_n, env) => {
    expect(typeRow).not.toBeNull();
    for (const prop of ['font-family', 'font-size', 'font-weight']) {
      const want = resolve(typeRow, prop, env);
      expect(want).toBeDefined();
      expect([prop, resolve(count, prop, env)]).toEqual([prop, want]);
    }
    expect(resolve(count, 'font-size', env)).toBe('1.2em');
  });

  test.each([['wide', WIDE], ['phone', PHONE]])('%s: the header has the type row rule and top margin', (_n, env) => {
    expect(resolve(header, 'border-bottom', env)).toBe(resolve(typeRow, 'border-bottom', env));
    expect(resolve(header, 'margin-top', env)).toBe(resolve(typeRow, 'margin-top', env));
  });

  test('the X is the details pane X size, at the right of the header', () => {
    const x = home.querySelector('.search-results-close');
    expect(resolve(x, 'width', WIDE)).toBe('2.5rem');
    expect(resolve(x, 'height', WIDE)).toBe('2.5rem');
    expect(resolve(x, 'position', WIDE)).toBe('absolute');
    expect(resolve(x, 'right', WIDE)).toBe('0');
  });
});

describe('C13: the 404 page is styled from the stylesheet', () => {
  let doc;
  beforeAll(() => {
    doc = new JSDOM('<body class="page-error-404">' + stripLiquid(read('404.html')) + '</body>').window.document;
  });

  test('every class the page uses for its layout has a rule', () => {
    expect(resolve(doc.querySelector('.error-page-row'), 'min-height', WIDE)).toBe('75vh');
    expect(resolve(doc.querySelector('.error-message'), 'max-width', WIDE)).toBe('400px');
    expect(resolve(doc.querySelector('.error-title'), 'color', WIDE)).toBeDefined();
  });

  // `.container { padding: 0 1em !important }` (_container.scss) wins over any
  // vertical padding on the 404 container, so a rule that sets it is dead CSS
  // (the coverage audit found padding-top 2rem / padding-bottom 4rem there).
  test('no rule gives the 404 container vertical padding that cannot apply', () => {
    const rules = parseCss(compileApplicationCss());
    const own = rules.filter(r => r.selectors.some(s =>
      /\.error-page-container(?![\w-])/.test(s.split(/[\s>+~]+/).pop())));
    const padding = own.flatMap(r => r.declarations
      .filter(d => /^padding(-top|-bottom|-block(-start|-end)?)?$/.test(d.prop))
      .map(d => `${r.selectors.join(',')} { ${d.prop}: ${d.value} }`));
    expect(padding).toEqual([]);
    const container = doc.querySelector('.error-page-container');
    expect(resolve(container, 'padding-top', WIDE)).toBe('0');
    expect(resolve(container, 'padding-bottom', PHONE)).toBe('0');
  });

  test('the back-to-map button does not float right like other Navigate buttons', () => {
    const btn = doc.querySelector('a.error-page-btn');
    expect(btn.classList.contains('navigate-btn')).toBe(true);
    expect(resolve(btn, 'float', WIDE)).toBe('none');
    expect(resolve(btn, 'float', PHONE)).toBe('none');
  });
});
