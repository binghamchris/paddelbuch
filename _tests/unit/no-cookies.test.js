/**
 * The site never sets a cookie (privacy rule: visitor state lives only in the
 * tab's sessionStorage; see docs/frontend.md).
 *
 * Static half: no script the site serves from assets/js (its own modules and,
 * when copied, the vendor bundles) writes document.cookie or uses the Cookie
 * Store API. The runtime half is _tests/browser/privacy-storage.browser.spec.js,
 * which drives a whole home, search and details session in Chromium and then
 * checks that no cookie exists.
 */

const fs = require('fs');
const path = require('path');

const JS_DIR = path.join(__dirname, '..', '..', 'assets', 'js');

function scripts(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...scripts(full));
    else if (/\.(m?js)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const COOKIE_WRITE = /document\s*\.\s*cookie\s*=(?!=)|\bcookieStore\b|\[\s*['"]cookie['"]\s*\]\s*=(?!=)/;

describe('no script sets a cookie', () => {
  const files = scripts(JS_DIR);

  test('the scan covers the site modules', () => {
    expect(files.some((f) => f.endsWith('home-view-memory.js'))).toBe(true);
    expect(files.some((f) => f.endsWith('semantic-search.js'))).toBe(true);
  });

  test.each(files.map((f) => [path.relative(JS_DIR, f), f]))('%s', (_name, file) => {
    expect(fs.readFileSync(file, 'utf-8')).not.toMatch(COOKIE_WRITE);
  });

  test('the pattern bites', () => {
    expect('document.cookie = "a=b"').toMatch(COOKIE_WRITE);
    expect('document.cookie="a=b"').toMatch(COOKIE_WRITE);
    expect('window.cookieStore.set("a","b")').toMatch(COOKIE_WRITE);
    expect('if (document.cookie == "")').not.toMatch(COOKIE_WRITE);
  });
});
