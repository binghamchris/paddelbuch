/**
 * Reads the user-facing strings of a built HTML page without a DOM: visible
 * text nodes, the alt / title / aria-label / placeholder attributes and the
 * <title>, plus the string values of the UI-string JSON blocks the page's
 * scripts read (#map-a11y-config, the search i18n block, the spot freshness
 * and dashboard i18n blocks). HTML comments, scripts and styles are skipped:
 * they are not shown.
 *
 * Shortcut: a regex tokenizer, not a full HTML parser. Enough for Jekyll's
 * output, which has no unquoted attributes with spaces; switch to a real
 * parser if a page needs one.
 */

const ATTRS = ['alt', 'title', 'aria-label', 'placeholder', 'content'];
const UI_JSON_IDS = /^(map-a11y-config|semantic-search-config|[\w-]*-i18n|dashboard-strings)$/;

function decodeEntities(s) {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16)));
}

function jsonStrings(value, out) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => jsonStrings(v, out));
  else if (value && typeof value === 'object') Object.keys(value).forEach((k) => jsonStrings(value[k], out));
  return out;
}

/**
 * @param {string} html
 * @returns {Array<{where: string, text: string}>}
 */
function pageStrings(html) {
  const out = [];
  let body = html.replace(/<!--[\s\S]*?-->/g, '');

  // UI string blocks first, then drop every script and style.
  body = body.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (m, attrs, inner) => {
    const id = /\bid="([^"]+)"/.exec(attrs);
    if (/type="application\/json"/.test(attrs) && id && UI_JSON_IDS.test(id[1])) {
      try {
        const parsed = JSON.parse(inner);
        const strings = id[1] === 'semantic-search-config' ? jsonStrings(parsed.i18n || {}, []) : jsonStrings(parsed, []);
        strings.forEach((s) => out.push({ where: '#' + id[1], text: s }));
      } catch (e) {
        out.push({ where: '#' + id[1], text: '<invalid JSON>' });
      }
    }
    return ' ';
  });
  body = body.replace(/<style\b[\s\S]*?<\/style>/gi, ' ');

  const tagRe = /<([a-zA-Z][\w-]*)\b([^>]*)>/g;
  let m;
  while ((m = tagRe.exec(body)) !== null) {
    const tag = m[1].toLowerCase();
    const attrs = m[2];
    ATTRS.forEach((name) => {
      if (name === 'content' && tag !== 'meta') return;
      if (name === 'content' && !/\b(name|property)="(description|og:description|twitter:description|og:title|twitter:title)"/.test(attrs)) return;
      const am = new RegExp('(?:^|\\s)' + name + '="([^"]*)"').exec(attrs);
      if (am) out.push({ where: tag + '[' + name + ']', text: decodeEntities(am[1]) });
    });
  }

  body.replace(/>([^<]+)</g, (mm, text) => {
    const t = decodeEntities(text).replace(/\s+/g, ' ').trim();
    if (t) out.push({ where: 'text', text: t });
    return mm;
  });
  return out;
}

module.exports = { pageStrings, decodeEntities };
