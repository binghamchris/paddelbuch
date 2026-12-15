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
    expect(read('_includes/rejected-spot-content.html')).toMatch(/class="alert alert-no-entry /);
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

describe('C16: portage unknown box has its own icon and its own colour scheme', () => {
  const sass = require('sass');
  const tpl = read('_includes/detail-note.html');
  // Render the include's svg class for a variant by reading the branches.
  const iconClass = (variant) => {
    const re = variant === 'warning' ? /elsif include\.variant == 'warning' %\}\s*<svg[^>]*class="bi (bi-[a-z-]+)/
      : /\{% else %\}\s*<svg[^>]*class="bi (bi-[a-z-]+)/;
    const m = re.exec(tpl);
    return m && m[1];
  };

  let css;
  beforeAll(() => {
    let src = read('assets/css/application.scss').replace(/^---\s*\n[\s\S]*?\n---\s*\n?/, '');
    css = sass.compileString(src, {
      style: 'compressed',
      quietDeps: true,
      logger: sass.Logger.silent,
      loadPaths: [path.join(ROOT, '_sass'), path.join(ROOT, 'node_modules')]
    }).css;
  });

  const parse = (v) => {
    let m = /^#([0-9a-f]{6})$/i.exec(v);
    if (m) return [0, 2, 4].map((i) => parseInt(m[1].substr(i, 2), 16));
    m = /^#([0-9a-f]{3})$/i.exec(v);
    if (m) return [0, 1, 2].map((i) => parseInt(m[1][i] + m[1][i], 16));
    m = /^rgba?\(([^)]+)\)$/.exec(v);
    const parts = m[1].split(',').map((x) => x.trim());
    return parts.slice(0, 3).map((x) => (x.endsWith('%') ? (parseFloat(x) * 255) / 100 : parseFloat(x)));
  };
  const alpha = (v) => { const m = /^rgba\(([^)]+)\)$/.exec(v); return m ? parseFloat(m[1].split(',')[3]) : 1; };
  const lum = (c) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const rule = (variant) => {
    const m = new RegExp('\\.alert-detail-note-' + variant + '\\{([^}]*)\\}').exec(css);
    const props = {};
    m[1].split(';').forEach((d) => { const i = d.indexOf(':'); if (i > 0) props[d.slice(0, i)] = d.slice(i + 1); });
    return props;
  };
  const onWhite = (v) => { const c = parse(v), a = alpha(v); return c.map((x) => 255 * (1 - a) + x * a); };

  test('the two portage boxes use different icons; danger keeps the triangle', () => {
    expect(iconClass('warning')).toBe('bi-question-circle-fill');
    expect(iconClass('danger')).toBe('bi-exclamation-triangle-fill');
    expect(iconClass('warning')).not.toBe(iconClass('danger'));
  });

  test('the question icon is decorative, same size as the others', () => {
    const m = /bi-question-circle-fill[^>]*>/.exec(tpl)[0];
    expect(tpl.match(/<svg[^>]*bi-question-circle-fill[^>]*>/)[0]).toMatch(/width="24" height="24"[^>]*aria-hidden="true"/);
    expect(m).toContain('detail-note-icon');
  });

  test('unknown box text and icon use an amber of its own hue, not navy', () => {
    const r = rule('warning');
    const [h] = parse(r.color);
    const c = parse(r.color);
    expect(r.color).not.toBe('#1b1e43');
    expect(c[0]).toBeGreaterThan(c[1]);   // amber: red > green > blue
    expect(c[1]).toBeGreaterThan(c[2]);
    expect(h).toBeLessThan(255);
  });

  test('unknown box text contrasts >= 4.5:1 with its background (WCAG AA)', () => {
    const r = rule('warning');
    expect(ratio(parse(r.color), onWhite(r['background-color']))).toBeGreaterThanOrEqual(4.5);
  });

  test('every variant: text contrasts >= 4.5:1 with its box background (WCAG AA)', () => {
    ['danger', 'warning', 'info'].forEach((v) => {
      const r = rule(v);
      expect(ratio(parse(r.color), onWhite(r['background-color']))).toBeGreaterThanOrEqual(4.5);
    });
  });

  test('the ended (info) box has the circle-i icon, decorative, and its own colours', () => {
    expect(/include\.variant == 'info' %\}\s*<svg[^>]*class="bi (bi-info-circle-fill) [^"]*detail-note-icon"[^>]*aria-hidden="true"/.test(tpl)).toBe(true);
    expect(rule('info').color).not.toBe(rule('danger').color);
    expect(rule('info').color).not.toBe(rule('warning').color);
    expect(rule('info')['border-color']).not.toBe(rule('danger')['border-color']);
  });

  test('the danger box colours are unchanged', () => {
    const r = rule('danger');
    expect(r['border-color']).toBe('#c40200');
  });
});

describe('C26: copy button label include', () => {
  const inc = read('_includes/copy-btn-label.html');

  test('has the three texts from the three i18n keys, in one wrapper', () => {
    expect(inc).toMatch(/<span class="copy-btn-labels"><span class="copy-btn-rest">\{% t actions\.copy %\}<\/span><span class="copy-btn-done" aria-hidden="true">\{% t actions\.copied %\}<\/span><span class="copy-btn-failed" aria-hidden="true" data-announce="\{% t actions\.copy_failed_announce %\}">\{% t actions\.copy_failed %\}<\/span><\/span>/);
  });

  test('only the visible rest label is exposed; the button keeps its own aria-label', () => {
    const tpl = read('_includes/spot-detail-content.html');
    expect(tpl.match(/aria-label="\{% t actions\.copy_(gps|address) %\}"/g)).toHaveLength(2);
  });
});

describe('deployed Permissions-Policy helper (browser tests)', () => {
  const { deployedPermissionsPolicy } = require('../browser/site-from-disk');

  test('reads the whole policy from deploy/frontend-deploy.yaml, one line, clipboard-write blocked', () => {
    const policy = deployedPermissionsPolicy();
    expect(policy).not.toMatch(/\n/);
    expect(policy).toContain('clipboard-write=()');
    expect(policy).toContain('geolocation=(self)');
    expect(policy.split(' ').length).toBeGreaterThan(20);
  });
});

describeBuilt('C26: built spot pages', () => {
  const spots = yaml.load(read('_data/spots.yml')).filter((s) => s.locale === 'de' && s.slug);
  const page = (prefix, s) => {
    const file = path.join(SITE, prefix, 'einstiegsorte', s.slug, 'index.html');
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf-8') : null;
  };
  const LABELS = {
    '': ['Kopieren', 'Kopiert', 'Fehler', 'Kopieren fehlgeschlagen'],
    en: ['Copy', 'Copied', 'Failed', 'Copy failed']
  };

  test.each(['', 'en'])('accepted spot pages (%p) have the three labels in every copy button and one live region', (prefix) => {
    const [rest, done, failed, announce] = LABELS[prefix];
    let n = 0;
    spots.filter((s) => !s.rejected).forEach((s) => {
      const h = page(prefix, s);
      if (!h) return;
      n++;
      expect(h.match(/id="copy-status"/g)).toHaveLength(1);
      expect(h).toContain('role="status" aria-live="polite"');
      const label = '<span class="copy-btn-labels"><span class="copy-btn-rest">' + rest + '</span>' +
        '<span class="copy-btn-done" aria-hidden="true">' + done + '</span>' +
        '<span class="copy-btn-failed" aria-hidden="true" data-announce="' + announce + '">' + failed + '</span></span>';
      const buttons = (h.match(/<button[^>]*data-copy-(gps|address)/g) || []).length;
      expect(buttons).toBeGreaterThan(0);
      expect(h.split(label).length - 1).toBe(buttons);
    });
    expect(n).toBeGreaterThan(0);
  });

  test('rejected spot pages have no copy buttons, no live region and no portage rows', () => {
    let n = 0;
    spots.filter((s) => s.rejected).forEach((s) => {
      const h = page('', s);
      if (!h) return;
      n++;
      expect(h).not.toContain('copy-btn-labels');
      expect(h).not.toContain('id="copy-status"');
      expect(h).not.toContain('Portage-Ausstieg für');
      expect(h).not.toContain('Portage-Wiedereinstieg für');
    });
    expect(n).toBeGreaterThan(0);
  });
});

describeBuilt('C24: English notice pages', () => {
  test('carry the English ended text and the same end date as the German page', () => {
    const notices = yaml.load(read('_data/notices.yml')).filter((n) => n.locale === 'de' && n.slug && n.endDate);
    let n = 0;
    notices.forEach((notice) => {
      const de = path.join(SITE, 'gewaesserereignisse', notice.slug, 'index.html');
      const en = path.join(SITE, 'en', 'gewaesserereignisse', notice.slug, 'index.html');
      if (!fs.existsSync(de) || !fs.existsSync(en)) return;
      n++;
      const h = fs.readFileSync(en, 'utf-8');
      expect(h).toContain('This waterway event notice has ended.');
      expect(h).toContain('>Ended<');
      const end = /data-end-date="([^"]+)"/.exec(fs.readFileSync(de, 'utf-8'))[1];
      expect(h).toContain('data-end-date="' + end + '"');
    });
    expect(n).toBeGreaterThan(0);
  });
});
