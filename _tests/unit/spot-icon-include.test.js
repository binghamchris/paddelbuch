/**
 * _includes/spot-icon.html, the fallback path (type= / rejected=): the alt
 * text of each icon comes from _i18n spot_icons.* with {% t %}, never from a
 * literal that branches on the locale (PR #190, language consistency).
 *
 * The collection generator computes the same alt texts in Ruby for the spot
 * pages (spec/plugins/language_consistency_spec.rb keeps those equal to
 * _i18n); this test pins the template to the same slug -> icon -> key table,
 * so the three copies cannot drift apart. Spot pages use the pre-computed
 * path, so the fallback is not exercised by the built site.
 */

const fs = require('fs');
const path = require('path');
const R = require('../helpers/language-rules');

const TEMPLATE = fs.readFileSync(path.join(R.ROOT, '_includes', 'spot-icon.html'), 'utf-8');
const WITHOUT_COMMENT = TEMPLATE.replace(/<!--[\s\S]*?-->/, '');

// [condition in the template, icon file, spot_icons key]
const BRANCHES = [
  ["is_rejected == true or is_rejected == 'true'", 'noentry', 'no_entry'],
  ["spot_type == 'einstieg-ausstieg'", 'entryexit', 'entry_exit'],
  ["spot_type == 'nur-einstieg'", 'entry', 'entry_only'],
  ["spot_type == 'nur-ausstieg'", 'exit', 'exit_only'],
  ["spot_type == 'rasthalte'", 'rest', 'rest'],
  ["spot_type == 'notauswasserungsstelle'", 'emergency', 'emergency'],
  [null, 'entryexit', 'generic']
];

// The expected wording (owner rules and glossary): British English, Swiss German.
const WORDING = {
  de: {
    no_entry: 'Symbol Ort ohne Zutritt',
    entry_exit: 'Symbol Ein-/Ausstiegsort',
    entry_only: 'Symbol Einstiegsort',
    exit_only: 'Symbol Ausstiegsort',
    rest: 'Symbol Rasthalte',
    emergency: 'Symbol Notauswasserungsstelle',
    generic: 'Symbol Einstiegsort'
  },
  en: {
    no_entry: 'No entry spot icon',
    entry_exit: 'Entry and exit spot icon',
    entry_only: 'Entry spot icon',
    exit_only: 'Exit spot icon',
    rest: 'Rest stop icon',
    emergency: 'Emergency landing spot icon',
    generic: 'Spot icon'
  }
};

describe('spot-icon.html fallback alt texts', () => {
  test('no branch prints a literal or branches on the locale', () => {
    expect(WITHOUT_COMMENT).not.toMatch(/current_locale/);
    expect(WITHOUT_COMMENT).not.toMatch(/assign icon_alt = '/);
  });

  test.each(BRANCHES)('%s -> icon %s, alt from spot_icons.%s', (condition, icon, key) => {
    const head = condition === null
      ? '{% else %}'
      : '{% ' + (condition.startsWith('is_rejected') ? 'if ' : 'elsif ') + condition + ' %}';
    const at = WITHOUT_COMMENT.lastIndexOf(head);
    expect(at).toBeGreaterThan(-1);
    const block = WITHOUT_COMMENT.slice(at + head.length).split(/\{% (?:elsif|else|endif) /)[0];
    expect(block).toContain("{% assign icon_name = '" + icon + "' %}");
    expect(block).toContain('{% capture icon_alt %}{% t spot_icons.' + key + ' %}{% endcapture %}');
  });

  test.each(['de', 'en'])('%s: _i18n spot_icons.* hold the owner wording, one per key', (locale) => {
    expect(R.loadI18n(locale).spot_icons).toEqual(WORDING[locale]);
  });

  test('every key the template uses exists in both locales', () => {
    const used = (WITHOUT_COMMENT.match(/t spot_icons\.(\w+)/g) || []).map((m) => m.replace('t spot_icons.', ''));
    expect(new Set(used)).toEqual(new Set(Object.keys(WORDING.de)));
    ['de', 'en'].forEach((locale) => {
      const icons = R.loadI18n(locale).spot_icons;
      used.forEach((k) => expect(typeof icons[k]).toBe('string'));
    });
  });
});
