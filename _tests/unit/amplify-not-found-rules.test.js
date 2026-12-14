/**
 * Amplify custom rules: missing paths get the site's own 404 page (UX C13).
 *
 * Without these rules Amplify answers a missing path with an empty 404
 * document: no title, header or link back. The rules in
 * deploy/frontend-deploy.yaml must, on every stage:
 *   - keep the production apex redirect first (production only);
 *   - serve /en/404.html for missing paths under /en/, before
 *   - serving /404.html for every other missing path,
 * both with Status "404-200", Amplify's 404 rewrite: applied only when no
 * file matches, it keeps the URL and returns the target's content with HTTP
 * 404. Status "404" is the 404 redirect (a 302 to the target, which answers
 * 200: a soft 404), seen live on dev in December 2026; "200" would rewrite
 * existing files too.
 *
 * The page itself (404.html) must work under the CSP and at any depth.
 */

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const ROOT = path.resolve(__dirname, '../..');
const TEMPLATE_PATH = path.join(ROOT, 'deploy/frontend-deploy.yaml');

const CF_TAGS = [
  'Ref', 'Sub', 'GetAtt', 'If', 'Select', 'Split', 'Join',
  'FindInMap', 'GetAZs', 'Base64', 'Cidr', 'ImportValue',
  'Condition', 'Equals', 'And', 'Or', 'Not',
].flatMap((fn) => [
  new yaml.Type(`!${fn}`, { kind: 'scalar', construct: (data) => ({ [`Fn::${fn}`]: data }) }),
  new yaml.Type(`!${fn}`, { kind: 'sequence', construct: (data) => ({ [`Fn::${fn}`]: data }) }),
  new yaml.Type(`!${fn}`, { kind: 'mapping', construct: (data) => ({ [`Fn::${fn}`]: data }) }),
]);
const CF_SCHEMA = yaml.Schema.create(CF_TAGS);

const NOT_FOUND_RULES = [
  { Source: '/en/<*>', Status: '404-200', Target: '/en/404.html' },
  { Source: '/<*>', Status: '404-200', Target: '/404.html' }
];

function rulesFor(production) {
  const template = yaml.load(fs.readFileSync(TEMPLATE_PATH, 'utf8'), { schema: CF_SCHEMA });
  const rules = template.Resources.PaddelBuchApp.Properties.CustomRules;
  expect(rules).toHaveProperty('Fn::If');
  const [condition, whenTrue, whenFalse] = rules['Fn::If'];
  expect(condition).toBe('IsProduction');
  return production ? whenTrue : whenFalse;
}

describe('Amplify custom rules (C13)', () => {
  test('production keeps the apex redirect first, then the two 404 rules', () => {
    const rules = rulesFor(true);
    expect(Array.isArray(rules)).toBe(true);
    expect(rules).toHaveLength(3);
    const apex = rules[0];
    expect(String(apex.Status)).toBe('302');
    expect(apex.Source).toEqual({ 'Fn::Join': ['', ['https://', { Ref: 'AppDomainName' }]] });
    expect(apex.Target).toEqual({ 'Fn::Join': ['.', ['https://www', { Ref: 'AppDomainName' }]] });
    expect(rules.slice(1)).toEqual(NOT_FOUND_RULES);
  });

  test('every other stage gets the same two 404 rules and no redirect', () => {
    expect(rulesFor(false)).toEqual(NOT_FOUND_RULES);
  });

  test('Status is the string "404-200" (404 rewrite), never "404" (404 redirect, a soft 404) or "200"', () => {
    const notFound = rulesFor(true).concat(rulesFor(false))
      .filter((rule) => rule.Target === '/404.html' || rule.Target === '/en/404.html');
    expect(notFound).toHaveLength(4);
    for (const rule of notFound) {
      expect(rule.Status).toBe('404-200');
      expect(rule.Status).not.toBe('404');
      expect(rule.Status).not.toBe('200');
    }
    // The raw template too: a plain "404" anywhere in CustomRules is the redirect type.
    const raw = fs.readFileSync(TEMPLATE_PATH, 'utf8');
    const block = raw.slice(raw.indexOf('      CustomRules:'), raw.indexOf('      Description:', raw.indexOf('      CustomRules:')));
    expect(block).not.toMatch(/Status: "?404"?\s*$/m);
  });

  test('the /en/ rule comes before the catch-all, which would otherwise shadow it', () => {
    const sources = rulesFor(false).map((r) => r.Source);
    expect(sources.indexOf('/en/<*>')).toBeLessThan(sources.indexOf('/<*>'));
  });

  test('the rule targets exist as pages: 404.html has permalink /404.html', () => {
    const page = fs.readFileSync(path.join(ROOT, '404.html'), 'utf8');
    expect(page).toMatch(/^permalink: \/404\.html$/m);
  });
});

describe('404 page (C13)', () => {
  const page = fs.readFileSync(path.join(ROOT, '404.html'), 'utf8');
  const layout = fs.readFileSync(path.join(ROOT, '_layouts/default.html'), 'utf8');
  const meta = fs.readFileSync(path.join(ROOT, '_includes/resolve-meta.html'), 'utf8');
  const body = page.replace(/<!--[\s\S]*?-->/g, '');

  test('no inline style or script (blocked by the CSP)', () => {
    expect(body).not.toMatch(/<style/i);
    expect(body).not.toMatch(/\sstyle=/i);
    expect(body).not.toMatch(/<script/i);
  });

  test('title, heading, message and link text are localised', () => {
    expect(page).toMatch(/^title_key: errors\.not_found_title$/m);
    expect(meta).toContain("page.title_key == 'errors.not_found_title'");
    expect(body).toContain('{% t errors.not_found_title %}');
    expect(body).toContain('{% t errors.not_found_message %}');
    expect(body).toContain('{% t actions.back_to_map %}');
    expect(body).toMatch(/<h1[^>]*>\{% t errors\.not_found_title %\}<\/h1>/);
    expect(body).not.toMatch(/Return to the map|Zur\S* zur Karte/);
  });

  test('the link goes to the map of the page locale', () => {
    expect(body).toContain('{% include locale-prefix.html %}');
    expect(body).toContain("href=\"{{ locale_prefix | append: '/' }}\"");
  });

  test('loads no map scripts or map styles', () => {
    expect(page).toMatch(/^map_scripts: false$/m);
    const gated = /\{% unless page\.map_scripts == false %\}([\s\S]*?)\{% endunless %\}/g;
    const blocks = [];
    let m;
    while ((m = gated.exec(layout)) !== null) blocks.push(m[1]);
    const inside = blocks.join('\n');
    for (const asset of ['vendor/leaflet.js', 'maplibre-loader.js', 'L.Control.Locate.min.js',
      'vendor/leaflet.css', 'vendor/maplibre-gl.css', 'L.Control.Locate.min.css']) {
      expect(inside).toContain(asset);
      // and nowhere outside the gated blocks
      expect(layout.split(asset).length).toBe(inside.split(asset).length);
    }
  });
});
