---
inclusion: fileMatch
fileMatchPattern: ["_includes/**/*.html", "_layouts/**/*.html"]
---

# Internationalisation (i18n) Requirements

Paddel Buch supports German (default, `de`) and English (`en`). Every user-facing string must be translated in both locales.

## Translation Workflow

1. Add the German string to `_i18n/de.yml`
2. Add the English string to `_i18n/en.yml`
3. Use `{% t key.path %}` in Liquid templates to reference the string

Both files must have matching key structures. Missing keys in either file will cause untranslated text to appear.

## Translation File Structure

Keys are organised by domain (nav, labels, actions, etc.):

```yaml
# _i18n/de.yml
nav:
  spots: "Einstiegsorte"
labels:
  more_details: "Weitere Details"
```

```yaml
# _i18n/en.yml
nav:
  spots: "Spots"
labels:
  more_details: "More details"
```

## Date Formatting

Use the `localized_date` and `localized_datetime` Liquid filters from `locale_filter.rb`. Never hardcode date formats. The site-wide standard is `DD MMM YYYY` (e.g. "08 Mar 2026" / "08 Mär 2026") — both locales share the same numeric-day / abbreviated-month / year layout, and only the month-name spelling differs.

## Key Rules

- Never hardcode user-visible text in HTML — always use `{% t key.path %}`
- Always add keys to both `_i18n/de.yml` and `_i18n/en.yml` simultaneously
- German is the default locale — if a key is missing in English, the German value does not fall back automatically in templates
- Map accessibility labels (`map.spot_map_label`, `map.home_map_label`, `map.dashboard_map_label`, etc.), marker names (`map.marker_*`), the items-in-view list (`map.in_view_*`), the map keyboard hint (`map.keyboard_hint`) and the skip links (`skip_links.*`) must also be translated
- `map.marker_*`, `map.in_view_*`, `map.keyboard_hint`, `map.loading*` and `map.filter_*` also have fallback copies in `DEFAULT_STRINGS` in `assets/js/map-a11y.js`, reached through `_includes/map-a11y-config.html`; change both, `_tests/unit/map-a11y-templates.test.js` fails when they differ
- `search.show_on_map` and `labels.more_details` also have fallback copies in `DEFAULT_STRINGS` in `assets/js/search-results.js`; `_tests/unit/search-results.test.js` fails when they differ from `_i18n`
- Prefer rendering a script's strings into its server-side markup with `{% t %}` (`_includes/map-loading.html`, `_includes/search-results-pane.html`), so the script needs no copies
- Test changes in both locales: the site builds separately for `/` (German) and `/en/` (English)
