#!/usr/bin/env bash
#
# Local pre-push check: runs every test suite, including the ones the Amplify
# build does not run (RSpec, pytest, Playwright). Called by .githooks/pre-push
# and runnable by hand (`npm run test:all` or `scripts/pre-push-checks.sh`).
#
# Steps, in order, stopping at the first failure:
#   ruby     activate Ruby 4.0.9 with chruby
#   jest     npm test
#   rspec    bundle exec rspec
#   build    bundle exec rake build:site (needed by pytest and Playwright)
#   pytest   python3 -m pytest tests/
#   browser  npm run test:browser
#
# PRE_PUSH_SKIP_BROWSER=1 skips the build and browser steps (escape hatch for
# a quick push; pytest then checks whatever _site/ already holds).
# `git push --no-verify` skips the whole hook.

RUBY_VERSION_WANTED="ruby-4.0.9"
CHRUBY_SH="/opt/homebrew/share/chruby/chruby.sh"
DUMMY_SEARCH_ENDPOINT="https://search.paddelbuch.invalid"

cd "$(dirname "$0")/.." || exit 1

TOTAL_START=$(date +%s)
TIMINGS=""

fail() {
  # $1 step name, $2 how to fix or rerun
  echo ""
  echo "pre-push: step '$1' failed. $2"
  echo "pre-push: total $(( $(date +%s) - TOTAL_START ))s. Push blocked (git push --no-verify bypasses this check)."
  exit 1
}

record() {
  # $1 step name, $2 start time
  local secs=$(( $(date +%s) - $2 ))
  TIMINGS="${TIMINGS}  $(printf '%-8s %4ss' "$1" "$secs")
"
  echo "pre-push: step '$1' passed in ${secs}s"
}

banner() {
  echo ""
  echo "==> pre-push: $1"
}

# (a) Ruby via chruby. No silent fallback to another Ruby.
banner "ruby: activating $RUBY_VERSION_WANTED with chruby"
start=$(date +%s)
if [ ! -f "$CHRUBY_SH" ]; then
  fail ruby "chruby not found at $CHRUBY_SH. Install it (brew install chruby) and $RUBY_VERSION_WANTED, then rerun scripts/pre-push-checks.sh."
fi
# shellcheck disable=SC1090
source "$CHRUBY_SH"
if ! chruby "$RUBY_VERSION_WANTED"; then
  fail ruby "chruby has no $RUBY_VERSION_WANTED. Install it (ruby-install $RUBY_VERSION_WANTED), then rerun scripts/pre-push-checks.sh."
fi
record ruby "$start"

# (b) Jest
banner "jest: npm test"
start=$(date +%s)
npm test || fail jest "Rerun: npm test"
record jest "$start"

# (c) RSpec
banner "rspec: bundle exec rspec"
start=$(date +%s)
bundle exec rspec || fail rspec "Rerun: source $CHRUBY_SH && chruby $RUBY_VERSION_WANTED && bundle exec rspec"
record rspec "$start"

SKIP_BROWSER=0
if [ "${PRE_PUSH_SKIP_BROWSER:-}" = "1" ]; then
  SKIP_BROWSER=1
  echo ""
  echo "WARNING: PRE_PUSH_SKIP_BROWSER=1: skipping the site build and the browser tests."
  echo "WARNING: pytest will check the existing _site/, which may be stale or missing."
fi

# (d) Build the site for pytest and the browser tests.
if [ "$SKIP_BROWSER" = "0" ]; then
  banner "build: bundle exec rake build:site"
  start=$(date +%s)
  if [ ! -f .env.development ]; then
    fail build "No .env.development in $(pwd). Copy .env.example to .env.development and fill it in, or see 'Working Without Contentful Access' in CONTRIBUTING.md."
  fi
  # The search box only renders when an endpoint is configured; the browser
  # tests need it. Use a dummy one only when neither the environment nor
  # .env.development sets one. grep -q prints nothing, so no value is shown.
  if [ -z "${SEARCH_API_ENDPOINT:-}" ] && ! grep -q '^SEARCH_API_ENDPOINT=..*' .env.development; then
    export SEARCH_API_ENDPOINT="$DUMMY_SEARCH_ENDPOINT"
    echo "pre-push: SEARCH_API_ENDPOINT unset, using $DUMMY_SEARCH_ENDPOINT for this build"
  fi
  JEKYLL_ENV=development bundle exec rake build:site \
    || fail build "Rerun: source $CHRUBY_SH && chruby $RUBY_VERSION_WANTED && bundle exec rake build:site"
  record build "$start"
fi

# (e) pytest (checks the built _site/)
banner "pytest: python3 -m pytest tests/"
start=$(date +%s)
if ! python3 -c 'import pytest, hypothesis' >/dev/null 2>&1; then
  fail pytest "pytest or hypothesis is not installed for python3. Install: python3 -m pip install pytest hypothesis"
fi
python3 -m pytest tests/ || fail pytest "Rerun: python3 -m pytest tests/"
record pytest "$start"

# (f) Playwright browser tests against _site/
if [ "$SKIP_BROWSER" = "0" ]; then
  banner "browser: npm run test:browser"
  start=$(date +%s)
  shell_dir=$(npx --no-install playwright install --dry-run --only-shell chromium 2>/dev/null \
    | sed -n 's/^ *Install location: *//p' | head -n 1)
  if [ -z "$shell_dir" ] || [ ! -d "$shell_dir" ]; then
    fail browser "The Playwright Chromium shell is missing. Install: npx playwright install --only-shell chromium"
  fi
  npm run test:browser || fail browser "Rerun: npm run test:browser (needs a fresh build of _site/)"
  record browser "$start"
fi

echo ""
echo "pre-push: all checks passed"
printf '%s' "$TIMINGS"
echo "  total    $(( $(date +%s) - TOTAL_START ))s"
