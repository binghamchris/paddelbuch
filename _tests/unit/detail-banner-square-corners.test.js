/**
 * Detail-page banners have square corners.
 *
 * Bootstrap's .alert is rounded, so every banner class used on a detail page
 * must set border-radius: 0 itself. Compiled CSS is checked.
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
