/**
 * Detail page notes and portage links (C16, C17, C24 markup, C28).
 *
 * Template checks read the sources, so they always run. The built-site checks
 * compare _site/ with the Contentful data in _data/ (the pre-push hook builds
 * first; they are skipped when there is no build).
 *
 *   C16  obstacle page: a warning box when isPortagePossible is false or
 *        missing, none when true; no table row for it
 *   C17  spot page: 'Portage exit for' / 'Portage re-entry for' rows linking to
 *        the obstacle pages, only when there is a link
 *   C24  notice page: the ended box with its build-time default and end date
 *   C28  no role="alert" on the tip boxes, the rejected-spot box or the notes
 */

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const ROOT = path.join(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf-8');
const SITE = path.join(ROOT, '_site');
const hasSite = fs.existsSync(path.join(SITE, 'hindernisse')) && fs.existsSync(path.join(SITE, 'en', 'hindernisse'));
const describeBuilt = hasSite ? describe : describe.skip;

describe('C28: no role="alert" on static boxes', () => {
  test.each([
    '_includes/spot-tip-banners.html',
    '_includes/rejected-spot-content.html',
    '_includes/detail-note.html',
    '_includes/obstacle-detail-content.html',
    '_includes/notice-detail-content.html'
  ])('%s has no role="alert"', (file) => {
    expect(read(file)).not.toMatch(/role=["']alert["']/);
  });

  test('the tip boxes and the rejected-spot box keep their alert classes', () => {
    expect(read('_includes/spot-tip-banners.html')).toMatch(/class="alert alert-spot-tip /);
    expect(read('_includes/rejected-spot-content.html')).toMatch(/class="alert alert-warning /);
  });

  test('the detail note is a note', () => {
    expect(read('_includes/detail-note.html')).toMatch(/role="note"/);
  });
});

describe('C16: obstacle template', () => {
  const tpl = read('_includes/obstacle-detail-content.html');

  test('shows a box for false and for missing, nothing for true', () => {
    expect(tpl).toMatch(/\{% if obstacle\.isPortagePossible == false %\}[\s\S]*?variant="danger"[\s\S]*?\{% elsif obstacle\.isPortagePossible == nil %\}[\s\S]*?variant="warning"[\s\S]*?\{% endif %\}/);
    expect(tpl).not.toMatch(/isPortagePossible == true/);
  });

  test('adds no table row for it', () => {
    expect(tpl).not.toMatch(/<th>[^<]*portage_possible/);
  });
});

describeBuilt('C16: built obstacle pages follow isPortagePossible', () => {
  const obstacles = yaml.load(read('_data/obstacles.yml')).filter((o) => o.locale === 'de' && o.slug);
  const html = (o) => {
    const file = path.join(SITE, 'hindernisse', o.slug, 'index.html');
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf-8') : null;
  };
  const withPage = obstacles.map((o) => ({ o, h: html(o) })).filter((x) => x.h);
  const pick = (pred) => withPage.filter((x) => pred(x.o));

  test('there are pages of all three kinds', () => {
    expect(pick((o) => o.isPortagePossible === false).length).toBeGreaterThan(0);
    expect(pick((o) => o.isPortagePossible == null).length).toBeGreaterThan(0);
    expect(pick((o) => o.isPortagePossible === true).length).toBeGreaterThan(0);
  });

  test('false: danger box with the agreed text, role note', () => {
    pick((o) => o.isPortagePossible === false).forEach(({ h }) => {
      expect(h).toMatch(/<div class="alert alert-detail-note alert-detail-note-danger" role="note">/);
      expect(h).toContain('An diesem Hindernis ist keine Portage möglich.');
      expect(h).not.toContain('alert-detail-note-warning');
    });
  });

  test('missing: warning box with the agreed text', () => {
    pick((o) => o.isPortagePossible == null).forEach(({ h }) => {
      expect(h).toMatch(/<div class="alert alert-detail-note alert-detail-note-warning" role="note">/);
      expect(h).toContain('Ob eine Portage möglich ist, ist nicht bekannt.');
      expect(h).not.toContain('alert-detail-note-danger');
    });
  });

  test('true: no box', () => {
    pick((o) => o.isPortagePossible === true).forEach(({ h }) => {
      expect(h).not.toContain('alert-detail-note');
    });
  });

  test('English wording', () => {
    const { o } = pick((x) => x.isPortagePossible === false)[0];
    const h = fs.readFileSync(path.join(SITE, 'en', 'hindernisse', o.slug, 'index.html'), 'utf-8');
    expect(h).toContain('Portage is not possible at this obstacle.');
  });
});

describeBuilt('C17: built spot pages link to their obstacles', () => {
  const spots = yaml.load(read('_data/spots.yml')).filter((s) => s.locale === 'de' && s.slug);
  const obstacles = yaml.load(read('_data/obstacles.yml')).filter((o) => o.locale === 'de' && o.slug);
  const spotBySlug = Object.fromEntries(spots.map((s) => [s.slug, s]));
  const hasPage = (o) => fs.existsSync(path.join(SITE, 'hindernisse', o.slug, 'index.html'));

  // Expected { spotSlug: { exit: [obstacle slugs], reentry: [...] } }, same rule as the plugin
  const expected = {};
  obstacles.filter(hasPage).forEach((o) => {
    let exit; let reentry;
    (o.spots || []).forEach((slug) => {
      const s = spotBySlug[slug];
      if (!s) return;
      if (!exit && s.spotType_slug === 'nur-ausstieg') exit = s;
      if (!reentry && s.spotType_slug === 'nur-einstieg') reentry = s;
    });
    if (exit) (expected[exit.slug] = expected[exit.slug] || { exit: [], reentry: [] }).exit.push(o.slug);
    if (reentry) (expected[reentry.slug] = expected[reentry.slug] || { exit: [], reentry: [] }).reentry.push(o.slug);
  });

  const rowLinks = (h, label) => {
    const m = new RegExp('<th>' + label + '</th>\\s*<td[^>]*>([\\s\\S]*?)</td>').exec(h);
    return m ? [...m[1].matchAll(/href="\/hindernisse\/([^/]+)\/"/g)].map((x) => x[1]).sort() : null;
  };

  test('the data has exit and re-entry spots', () => {
    const roles = Object.values(expected);
    expect(roles.some((r) => r.exit.length)).toBe(true);
    expect(roles.some((r) => r.reentry.length)).toBe(true);
  });

  test('every non-rejected spot page has exactly the expected rows and links', () => {
    spots.filter((s) => !s.rejected).forEach((s) => {
      const file = path.join(SITE, 'einstiegsorte', s.slug, 'index.html');
      if (!fs.existsSync(file)) return;
      const h = fs.readFileSync(file, 'utf-8');
      const exp = expected[s.slug] || { exit: [], reentry: [] };
      expect(rowLinks(h, 'Portage-Ausstieg für')).toEqual(exp.exit.length ? exp.exit.slice().sort() : null);
      expect(rowLinks(h, 'Portage-Wiedereinstieg für')).toEqual(exp.reentry.length ? exp.reentry.slice().sort() : null);
    });
  });

  test('English pages use the English labels and the /en/ prefix', () => {
    const dir = path.join(SITE, 'en', 'einstiegsorte');
    const pages = fs.readdirSync(dir).map((d) => fs.readFileSync(path.join(dir, d, 'index.html'), 'utf-8'));
    const exit = pages.find((h) => h.includes('<th>Portage exit for</th>'));
    const reentry = pages.find((h) => h.includes('<th>Portage re-entry for</th>'));
    expect(exit).toMatch(/<th>Portage exit for<\/th>\s*<td[^>]*>\s*<a href="\/en\/hindernisse\/[^"]+\/">/);
    expect(reentry).toBeDefined();
  });
});

describe('detail note styles', () => {
  const scss = read('_sass/components/_detail-note.scss');

  test('a hidden box stays hidden (the box is display: flex on its own class)', () => {
    expect(scss).toMatch(/&\[hidden\]\s*\{\s*display:\s*none;/);
  });

  test('has a look for each variant, with colours from the palette variables', () => {
    ['danger', 'warning', 'info'].forEach((v) => expect(scss).toContain('.alert-detail-note-' + v));
    expect(scss).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});

describe('C24: notice template', () => {
  const tpl = read('_includes/notice-detail-content.html');

  test('the box carries the end date and starts hidden while the notice is active', () => {
    expect(tpl).toContain('data-notice-ended data-end-date="{{ notice_end_date }}"');
    expect(tpl).toContain('{% if notice_end_date >= build_today %} hidden{% endif %}');
  });

  test('the box is only written when there is an end date', () => {
    expect(tpl).toMatch(/\{% if notice\.endDate %\}\s*\{% assign notice_end_date/);
  });

  test('the notice layout loads notice-ended.js', () => {
    expect(read('_layouts/notice.html')).toContain('/assets/js/notice-ended.js');
  });
});

describeBuilt('C24: built notice pages', () => {
  const notices = yaml.load(read('_data/notices.yml')).filter((n) => n.locale === 'de' && n.slug);
  const today = new Date().toISOString().slice(0, 10);

  test('ended notices show the box, active ones carry it hidden, notices without end date have none', () => {
    let ended = 0; let active = 0;
    notices.forEach((n) => {
      const file = path.join(SITE, 'gewaesserereignisse', n.slug, 'index.html');
      if (!fs.existsSync(file)) return;
      const h = fs.readFileSync(file, 'utf-8');
      const box = /<div class="alert alert-detail-note alert-detail-note-info"([^>]*)>/.exec(h);
      if (!n.endDate) {
        expect(box).toBeNull();
        return;
      }
      const end = String(n.endDate).slice(0, 10);
      expect(box[1]).toContain('data-end-date="' + end + '"');
      expect(/\shidden/.test(box[1])).toBe(end >= today);
      expect(h).toContain('Dieses Gewässerereignis ist beendet.');
      if (end < today) ended++; else active++;
    });
    expect(ended).toBeGreaterThan(0);
    expect(active).toBeGreaterThan(0);
  });
});
