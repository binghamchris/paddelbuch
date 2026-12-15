/**
 * Rejected ('Ort ohne Zutritt') spot banner colours.
 *
 * The banner uses the danger-red scheme of the no-entry map marker
 * (otherspots-noentry.svg, #c40200 = $danger-red) and of the 'portage not
 * possible' note: light red background, red border, dark red icon and text.
 * Compiled CSS is checked, so a change in the colour file or the SCSS shows.
 */
const fs = require('fs');
const path = require('path');
const sass = require('sass');

const ROOT = path.join(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf-8');

function compile() {
  const src = read('assets/css/application.scss').replace(/^---\s*\n[\s\S]*?\n---\s*\n?/, '');
  return sass.compileString(src, {
    style: 'expanded',
    quietDeps: true,
    logger: sass.Logger.silent,
    loadPaths: [path.join(ROOT, '_sass'), path.join(ROOT, 'node_modules')]
  }).css;
}

// Declarations of the rule(s) whose selector list contains `selector`.
function declarations(css, selector) {
  const out = {};
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    const sels = m[1].split(',').map((s) => s.trim());
    if (!sels.includes(selector)) continue;
    m[2].split(';').forEach((d) => {
      const i = d.indexOf(':');
      if (i > 0) out[d.slice(0, i).trim()] = d.slice(i + 1).trim();
    });
  }
  return out;
}

// '#rrggbb' or Dart Sass's 'rgb(56.8%, 0.58%, 0%)' to [r, g, b] (0-255).
const hex = (c) => {
  const h = /^#([0-9a-f]{6})$/i.exec(c);
  if (h) return [0, 2, 4].map((i) => parseInt(h[1].slice(i, i + 2), 16));
  const p = /^rgb\(([\d.]+)%,\s*([\d.]+)%,\s*([\d.]+)%\)$/.exec(c);
  return p ? [1, 2, 3].map((i) => (parseFloat(p[i]) * 255) / 100) : null;
};
const lum = ([r, g, b]) => {
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const contrast = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe('rejected-spot banner colours', () => {
  const css = compile();
  const box = declarations(css, '.alert-no-entry');
  const portage = declarations(css, '.alert-detail-note-danger');
  const marker = read('assets/images/markers/otherspots-noentry.svg');

  test('the template uses alert-no-entry, not Bootstrap alert-warning', () => {
    const tpl = read('_includes/rejected-spot-content.html');
    expect(tpl).toMatch(/class="alert alert-no-entry d-flex align-items-center"/);
    expect(tpl).not.toMatch(/alert-warning/);
    expect(tpl).not.toMatch(/role=["']alert["']/);
  });

  test('border is the marker red #c40200', () => {
    expect(marker.toLowerCase()).toContain('#c40200');
    expect(box['border-color'].toLowerCase()).toBe('#c40200');
  });

  test('same colours as the portage-not-possible note', () => {
    ['background-color', 'border-color', 'color'].forEach((p) => {
      expect(box[p]).toBeDefined();
      expect(box[p]).toBe(portage[p]);
    });
  });

  test('no Bootstrap warning yellow', () => {
    const yellow = declarations(css, '.alert-warning');
    expect(Object.values(box).join(' ')).not.toMatch(/ffc107|fff3cd|664d03|ffecb5/i);
    expect(box['background-color']).not.toBe(yellow['--bs-alert-bg']);
  });

  test('text contrast on the box is at least 4.5:1', () => {
    const text = hex(box.color);
    expect(text).not.toBeNull();
    // Background is rgba(#c40200, 0.12) over the white page.
    const m = /rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/.exec(box['background-color']);
    const a = parseFloat(m[4]);
    const bg = [1, 2, 3].map((i) => Math.round(255 * (1 - a) + parseInt(m[i], 10) * a));
    const ratio = contrast(text, bg);
    console.log(`no-entry banner text ${box.color} on rgb(${bg}) = ${ratio.toFixed(2)}:1`);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });
});
