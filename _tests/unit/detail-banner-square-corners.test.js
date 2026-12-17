/**
 * Detail-page banners have square corners.
 *
 * Bootstrap's .alert is rounded, so every banner class used on a detail page
 * must set border-radius: 0 itself. Compiled CSS is checked. The home welcome
 * card, its buttons and the legend chip (UX C06) are checked the same way.
 */
const fs = require('fs');
const path = require('path');
const sass = require('sass');

const ROOT = path.join(__dirname, '..', '..');

function compile() {
  const src = fs.readFileSync(path.join(ROOT, 'assets/css/application.scss'), 'utf-8')
    .replace(/^---\s*\n[\s\S]*?\n---\s*\n?/, '');
  return sass.compileString(src, {
    style: 'expanded',
    quietDeps: true,
    logger: sass.Logger.silent,
    loadPaths: [path.join(ROOT, '_sass'), path.join(ROOT, 'node_modules')]
  }).css;
}

// border-radius values of every rule whose selector ends in `.cls` (the
// element itself, not a descendant of it), in source order.
function radii(css, cls) {
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    const hit = m[1].split(',').some((s) => s.trim().split(/\s+/).pop() === cls);
    if (!hit) continue;
    const d = /(?:^|;)\s*border-radius\s*:\s*([^;]+)/.exec(m[2]);
    if (d) out.push(d[1].trim());
  }
  return out;
}

const BANNERS = [
  '.alert-no-entry', // rejected ('Ort ohne Zutritt') spot banner
  '.alert-detail-note',
  '.alert-detail-note-danger',
  '.alert-detail-note-warning',
  '.alert-detail-note-info',
  '.alert-spot-tip'
];

describe('detail-page banners are square', () => {
  const css = compile();

  test.each(['.alert-no-entry', '.alert-detail-note', '.alert-spot-tip'])(
    '%s sets border-radius 0',
    (cls) => {
      const r = radii(css, cls);
      expect(r.length).toBeGreaterThan(0);
      expect(r[r.length - 1]).toBe('0');
    }
  );

  test.each(BANNERS)('%s never sets a non-zero radius', (cls) => {
    radii(css, cls).forEach((v) => expect(v).toBe('0'));
  });

  test('every no-entry / detail-note / spot-tip class in templates is covered', () => {
    const used = new Set();
    ['rejected-spot-content', 'detail-note', 'spot-tip-banners'].forEach((f) => {
      const html = fs.readFileSync(path.join(ROOT, '_includes', f + '.html'), 'utf-8');
      (html.match(/alert-(?:no-entry|detail-note|spot-tip)(?![\w{-])/g) || []).forEach((c) => used.add('.' + c));
    });
    used.forEach((c) => expect(BANNERS).toContain(c));
  });
});

// The home welcome card, its buttons, the legend sheet and the chip (UX C06)
// are square like the details panes. The tip Beads stay round: they copy the
// round Beads on the map markers they explain.
describe('home welcome card and legend chip are square', () => {
  const css = compile();

  test.each(['.home-welcome', '.home-welcome-close', '.home-welcome-chip', '.btn'])(
    '%s sets border-radius 0',
    (cls) => {
      const r = radii(css, cls);
      expect(r.length).toBeGreaterThan(0);
      expect(r[r.length - 1]).toBe('0');
    }
  );

  test('no home-welcome rule sets a non-zero radius, except the round tip Beads', () => {
    const re = /([^{}]+)\{([^{}]*)\}/g;
    const found = [];
    let m;
    while ((m = re.exec(css))) {
      if (!/home-welcome/.test(m[1])) continue;
      const d = /(?:^|;)\s*border-radius\s*:\s*([^;]+)/.exec(m[2]);
      if (d) found.push([m[1].trim(), d[1].trim()]);
    }
    expect(found.length).toBeGreaterThan(3);
    found.forEach(([sel, v]) => {
      if (sel === '.home-welcome-bead') expect(v).toBe('50%');
      else expect([sel, v]).toEqual([sel, '0']);
    });
  });
});
