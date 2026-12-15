/**
 * @jest-environment jsdom
 */

/**
 * spot-popup.js getSpotTypeName: the page's own spot type names
 * (spotTypeNames in #layer-control-config, from the Contentful type data)
 * win over the built-in table, which is only the fallback (PR #190).
 *
 * language-consistency.test.js checks the happy path. This file covers the
 * edges: a block for the other locale, a blank name, a malformed block, a
 * block without the key, and slugs such as "constructor".
 */

const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

function popupWith(blockText) {
  jest.resetModules();
  document.body.innerHTML = blockText === null ? '' :
    '<script type="application/json" id="layer-control-config">' + blockText + '</script>';
  const popup = require(path.join(ROOT, 'assets/js/spot-popup.js'));
  popup._resetConfiguredNames();
  return popup;
}

afterEach(() => { document.body.innerHTML = ''; });

describe('getSpotTypeName with the page config', () => {
  test('uses the table when the page has no #layer-control-config', () => {
    const popup = popupWith(null);
    expect(popup.getSpotTypeName('rasthalte', 'en')).toBe('Rest Stop');
    expect(popup.getSpotTypeName('rasthalte', 'de')).toBe('Rasthalte');
  });

  test('uses the table when the block is malformed JSON (no exception)', () => {
    const popup = popupWith('{ not json');
    expect(() => popup.getSpotTypeName('rasthalte', 'en')).not.toThrow();
    expect(popup.getSpotTypeName('rasthalte', 'en')).toBe('Rest Stop');
  });

  test('uses the table when the block has no spotTypeNames', () => {
    const popup = popupWith(JSON.stringify({ currentLocale: 'en' }));
    expect(popup.getSpotTypeName('notauswasserungsstelle', 'en')).toBe('Emergency Landing');
  });

  test('ignores names written for the other locale', () => {
    const popup = popupWith(JSON.stringify({ currentLocale: 'de', spotTypeNames: { rasthalte: 'Rasthalte (Seite)' } }));
    expect(popup.getSpotTypeName('rasthalte', 'de')).toBe('Rasthalte (Seite)');
    expect(popup.getSpotTypeName('rasthalte', 'en')).toBe('Rest Stop');
  });

  test('falls back to the table for an empty or non-string name', () => {
    const popup = popupWith(JSON.stringify({
      currentLocale: 'en', spotTypeNames: { rasthalte: '', 'nur-einstieg': 5, 'nur-ausstieg': 'Exit Only (page)' }
    }));
    expect(popup.getSpotTypeName('rasthalte', 'en')).toBe('Rest Stop');
    expect(popup.getSpotTypeName('nur-einstieg', 'en')).toBe('Entry Only');
    expect(popup.getSpotTypeName('nur-ausstieg', 'en')).toBe('Exit Only (page)');
  });

  test('does not read inherited properties for a slug like "constructor"', () => {
    const popup = popupWith(JSON.stringify({ currentLocale: 'en', spotTypeNames: {} }));
    expect(popup.getSpotTypeName('constructor', 'en')).toBe('constructor');
    expect(popup.getSpotTypeName('__proto__', 'en')).toBe('__proto__');
  });
});
