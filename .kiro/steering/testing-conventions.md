---
inclusion: fileMatch
fileMatchPattern: ["spec/**/*.rb", "_tests/**/*.js"]
---

# Testing Conventions

Property-based testing is a core practice in this project, not an afterthought. New logic should include property-based tests alongside unit tests.

## Test Suites

| Suite | Framework | Location | Command |
|-------|-----------|----------|---------|
| Ruby | RSpec + Rantly | `spec/` | `bundle exec rspec` |
| JS unit | Jest | `_tests/unit/` | `npm test` |
| JS property | Jest + fast-check | `_tests/property/` | `npm run test:property` |
| Python | pytest | `tests/` | `python3 -m pytest tests/` |
| Browser (local only) | Playwright + axe-core | `_tests/browser/` | `npm run test:browser` (needs a built `_site/`) |
| All of the above | `scripts/pre-push-checks.sh` | | `npm run test:all` |

## Naming Conventions

- Ruby: `spec/*_spec.rb` or `spec/plugins/*_spec.rb`
- JS unit: `_tests/unit/*.test.js`
- JS property: `_tests/property/*.property.test.js`
- Browser: `_tests/browser/*.browser.spec.js`

## Property-Based Testing Patterns

Ruby (Rantly):

```ruby
property_of {
  { 'slug' => string(:alpha, 10), 'locale' => choose('de', 'en') }
}.check(100) { |data|
  expect(data['slug']).not_to be_empty
}
```

JavaScript (fast-check):

```javascript
fc.assert(
  fc.property(
    fc.array(fc.record({ slug: fc.string(), spotType: fc.string() })),
    (markers) => {
      // Assert invariant holds for all generated inputs
    }
  )
);
```

## Key Rules

- New Jekyll plugins must have RSpec tests in `spec/plugins/`, including Rantly property tests for any logic that processes variable data
- New JS modules must have Jest tests in `_tests/unit/` and fast-check property tests in `_tests/property/`
- JS DOM tests need `@jest-environment jsdom` at the top of the file
- Ruby tests are not part of the Amplify build — run them locally before pushing plugin changes
- Amplify runs only Jest. RSpec, pytest and the browser tests run locally through the pre-push check (`npm run test:all`, or the `.githooks/pre-push` hook once enabled with `git config core.hooksPath .githooks`)
- Behaviour that needs a real browser (rendered sizes, Tab order, trusted key events, painted focus rings, axe-core) goes in `_tests/browser/`; also guard it in Jest where possible, since only Jest runs in Amplify
- Jest guards of browser behaviour: resolve CSS with `_tests/helpers/css-cascade.js` (as `map-overlay-cascade.test.js` and `map-usability-look.test.js` do), and run the real modules with `require` (code run through `new Function` is not counted by coverage). Check that a new test fails on the commit before the behaviour existed and that a deliberate break of the rule makes it fail
- Any change to visitor state (what is stored, where, when) extends the privacy tests: the home-view privacy property, the source guard, the cookie scan and the Playwright storage session
- CSS changes regenerate `_tests/fixtures/application.baseline.css` deliberately (`scss-compile-parity.test.js` compiles and compares byte for byte)
- Reference `#[[file:docs/testing.md]]` for the full test structure and writing guide
