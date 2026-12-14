/**
 * Shared checks for the owner's language rules (docs/glossary.md):
 *
 * 1. Swiss German only: no 'ß' (also not as \u00df or &szlig;).
 * 2. '.' as the decimal separator in both languages.
 * 3. Event notices are 'Gewässerereignis(se)' / 'Waterway Event Notice(s)';
 *    'Veranstaltungshinweis(e)' and a bare 'Event Notice(s)' are forbidden.
 * 4. One date format: DD MMM YYYY ('08 Mär 2026' / '08 Mar 2026').
 *
 * Also the UI strings of one locale, used to find UI text of the other
 * language on a built page (the language scan).
 */

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const ROOT = path.join(__dirname, '..', '..');

const SHARP_S = /\u00df|\\u00[dD][fF]|&szlig;|&#223;|&#x[dD][fF];/;

// 'Event Notice' not preceded by 'Waterway ' (any case).
const BARE_EVENT_NOTICE = /(?<!waterway[\s-])\bevent[\s-]notices?\b/i;
const VERANSTALTUNGSHINWEIS = /veranstaltungshinweis/i;

const MONTHS = {
  de: ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
};

// DD MMM YYYY, optionally followed by a time.
function dateFormatRegex(locale) {
  return new RegExp('^\\d{2} (' + MONTHS[locale].join('|') + ') \\d{4}( \\d{2}:\\d{2})?$');
}

// Numeric dates (08.03.2026, 08/03/2026, 2026-03-08 as display text).
const NUMERIC_DATE = /\b\d{1,2}[./]\d{1,2}[./]\d{2,4}\b/;

// A decimal comma (1,5 Jahre). Thousands groups such as 1,234 are not used.
const DECIMAL_COMMA = /\b\d+,\d+\b/;

function loadI18n(locale) {
  return yaml.load(fs.readFileSync(path.join(ROOT, '_i18n', locale + '.yml'), 'utf-8'));
}

function flatten(obj, prefix, out) {
  out = out || {};
  Object.keys(obj || {}).forEach((k) => {
    const key = prefix ? prefix + '.' + k : k;
    const v = obj[k];
    if (v && typeof v === 'object') flatten(v, key, out);
    else if (typeof v === 'string') out[key] = v;
  });
  return out;
}

// Proper names and words that are the same in both languages, or that the
// other language uses as a loanword; never reported by the language scan.
const NAME_ALLOW_LIST = [
  'Paddel Buch', 'OpenStreetMap', 'Mapbox', 'Leaflet', 'MapLibre', 'GPS', 'API',
  'Filter', 'Name', 'Portage', 'Popup', 'Swiss Canoe', 'Tinylytics', 'JSON', 'Slug',
  'Dashboard', 'Dashboards', 'SUP', 'Stand Up Paddle Board (SUP)'
];

// Strings Leaflet and its plugins write in English when they are not given
// localised options. They must never appear on a German page.
const LEAFLET_ENGLISH = [
  'Zoom in', 'Zoom out', 'Close popup', 'A JavaScript library for interactive maps',
  'Improve this map', 'Show me where I am', 'You seem located outside the boundaries of the map',
  'Toggle navigation', 'Toggle filter panel', 'The Paddel Buch Logo', 'OpenStreetMap contributors'
];

function normalise(text) {
  return String(text).replace(/\s+/g, ' ').trim();
}

/**
 * UI strings of `locale` that differ from every string of the other locale
 * and are not proper names: their presence on a page of the other language
 * means untranslated UI text.
 *
 * @param {'de'|'en'} locale
 * @returns {Set<string>}
 */
function foreignUiStrings(locale) {
  const other = locale === 'de' ? 'en' : 'de';
  const own = flatten(loadI18n(locale));
  const theirs = new Set(Object.values(flatten(loadI18n(other))).map(normalise));
  const out = new Set();
  Object.keys(own).forEach((key) => {
    if (key.indexOf('date.') === 0) return; // strftime patterns
    const v = normalise(own[key]);
    if (!v || theirs.has(v) || NAME_ALLOW_LIST.indexOf(v) !== -1) return;
    if (/%\{|\{\w+\}/.test(v)) return; // templates are checked through their rendered form
    out.add(v);
  });
  if (locale === 'en') LEAFLET_ENGLISH.forEach((s) => out.add(s));
  return out;
}

module.exports = {
  ROOT,
  SHARP_S,
  BARE_EVENT_NOTICE,
  VERANSTALTUNGSHINWEIS,
  MONTHS,
  dateFormatRegex,
  NUMERIC_DATE,
  DECIMAL_COMMA,
  loadI18n,
  flatten,
  normalise,
  foreignUiStrings,
  NAME_ALLOW_LIST,
  LEAFLET_ENGLISH
};
