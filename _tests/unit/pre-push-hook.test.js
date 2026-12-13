/**
 * Pre-push hook structure tests.
 *
 * .githooks/pre-push and scripts/pre-push-checks.sh run the suites the Amplify
 * build does not (RSpec, pytest, Playwright) before a push. These tests pin
 * their contract: order of steps, the chruby Ruby, the dummy search endpoint
 * only when unset, no printing of .env values, the skip variable, and the
 * delete-only push shortcut.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '../..');
const HOOK = path.join(ROOT, '.githooks', 'pre-push');
const SCRIPT = path.join(ROOT, 'scripts', 'pre-push-checks.sh');
const ZERO_SHA = '0'.repeat(40);

const hook = fs.readFileSync(HOOK, 'utf8');
const script = fs.readFileSync(SCRIPT, 'utf8');

// Script text without comment lines, so a step named only in the header
// comment does not count as running it.
const code = script
  .split('\n')
  .filter((line) => !/^\s*#/.test(line))
  .join('\n');

// Environment without git's repo-local variables (GIT_DIR, GIT_INDEX_FILE...).
const CLEAN_ENV = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
);

function isExecutable(file) {
  return (fs.statSync(file).mode & 0o111) !== 0;
}

describe('.githooks/pre-push', () => {
  test('exists, is executable and has a shebang', () => {
    expect(isExecutable(HOOK)).toBe(true);
    expect(hook.startsWith('#!/bin/sh\n') || hook.startsWith('#!/usr/bin/env bash\n')).toBe(true);
  });

  test('calls scripts/pre-push-checks.sh from the repo root and exits with its status', () => {
    expect(hook).toMatch(/git rev-parse --show-toplevel/);
    expect(hook).toMatch(/^scripts\/pre-push-checks\.sh/m);
    expect(hook).toMatch(/^exit \$\?$/m);
  });

  describe('in a throwaway repo with a stub check script', () => {
    let dir;
    let marker;

    beforeEach(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pre-push-hook-'));
      // CLEAN_ENV, not process.env: when this suite runs inside the hook, git
      // has exported GIT_DIR, and `git init` would then reinitialise the real
      // repository (setting core.bare=true) instead of creating `dir`.
      execFileSync('git', ['init', '-q', dir], { env: CLEAN_ENV });
      fs.mkdirSync(path.join(dir, '.githooks'));
      fs.mkdirSync(path.join(dir, 'scripts'));
      fs.copyFileSync(HOOK, path.join(dir, '.githooks', 'pre-push'));
      fs.chmodSync(path.join(dir, '.githooks', 'pre-push'), 0o755);
      marker = path.join(dir, 'ran');
      fs.writeFileSync(
        path.join(dir, 'scripts', 'pre-push-checks.sh'),
        `#!/bin/sh\necho "\${GIT_DIR:-unset}" > "${marker}"\nexit "\${STUB_STATUS:-0}"\n`
      );
      fs.chmodSync(path.join(dir, 'scripts', 'pre-push-checks.sh'), 0o755);
    });

    afterEach(() => {
      fs.rmSync(dir, { recursive: true, force: true });
    });

    function runHook(stdin, env = {}) {
      return spawnSync(path.join(dir, '.githooks', 'pre-push'), ['origin', 'git@example.invalid:x.git'], {
        cwd: dir,
        input: stdin,
        env: { ...CLEAN_ENV, ...env }
      });
    }

    test('clears the GIT_DIR git exports to hooks before running the checks', () => {
      const res = runHook(`refs/heads/x ${'b'.repeat(40)} refs/heads/x ${ZERO_SHA}\n`, {
        GIT_DIR: path.join(dir, '.git')
      });
      expect(res.status).toBe(0);
      expect(fs.readFileSync(marker, 'utf8').trim()).toBe('unset');
    });

    test('skips the checks when the push only deletes refs', () => {
      const res = runHook(`(delete) ${ZERO_SHA} refs/heads/old ${'a'.repeat(40)}\n`);
      expect(res.status).toBe(0);
      expect(fs.existsSync(marker)).toBe(false);
    });

    test('runs the checks when a ref is updated', () => {
      const res = runHook(`refs/heads/x ${'b'.repeat(40)} refs/heads/x ${ZERO_SHA}\n`);
      expect(res.status).toBe(0);
      expect(fs.existsSync(marker)).toBe(true);
    });

    test('blocks the push when the checks fail', () => {
      const res = runHook(`refs/heads/x ${'b'.repeat(40)} refs/heads/x ${ZERO_SHA}\n`, { STUB_STATUS: '1' });
      expect(res.status).toBe(1);
    });
  });
});

describe('scripts/pre-push-checks.sh', () => {
  test('is executable and has a bash shebang', () => {
    expect(isExecutable(SCRIPT)).toBe(true);
    expect(script.startsWith('#!/usr/bin/env bash\n')).toBe(true);
  });

  test('runs the steps in the required order', () => {
    const steps = [
      'source "$CHRUBY_SH"',
      'npm test',
      'bundle exec rspec',
      'bundle exec rake build:site',
      'python3 -m pytest tests/',
      'npm run test:browser'
    ];
    const positions = steps.map((s) => code.indexOf(s));
    expect(positions).not.toContain(-1);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  test('activates Ruby 4.0.9 with chruby and fails instead of falling back', () => {
    expect(script).toMatch(/CHRUBY_SH="\/opt\/homebrew\/share\/chruby\/chruby\.sh"/);
    expect(script).toMatch(/RUBY_VERSION_WANTED="ruby-4\.0\.9"/);
    expect(code).toMatch(/if \[ ! -f "\$CHRUBY_SH" \]; then\n\s*fail ruby/);
    expect(code).toMatch(/if ! chruby "\$RUBY_VERSION_WANTED"; then\n\s*fail ruby/);
  });

  test('stops at the first failure with a message naming the step', () => {
    expect(code).toMatch(/fail\(\) \{[\s\S]*?step '\$1' failed[\s\S]*?exit 1/);
    for (const step of ['jest', 'rspec', 'build', 'pytest', 'browser']) {
      expect(code).toMatch(new RegExp(`\\|\\| fail ${step} "Rerun: `));
    }
  });

  test('sets the dummy SEARCH_API_ENDPOINT only when it is unset', () => {
    expect(script).toMatch(/DUMMY_SEARCH_ENDPOINT="https:\/\/search\.paddelbuch\.invalid"/);
    const guard = code.match(/if (.*); then\n\s*export SEARCH_API_ENDPOINT="\$DUMMY_SEARCH_ENDPOINT"/);
    expect(guard).not.toBeNull();
    expect(guard[1]).toContain('[ -z "${SEARCH_API_ENDPOINT:-}" ]');
    expect(guard[1]).toContain("grep -q '^SEARCH_API_ENDPOINT=");
  });

  test('requires .env.development and never prints its contents', () => {
    expect(code).toMatch(/if \[ ! -f \.env\.development \]; then\n\s*fail build "[^"]*\.env\.example[^"]*Working Without Contentful Access/);
    const envLines = code.split('\n').filter((l) => l.includes('.env'));
    for (const line of envLines) {
      expect(line).not.toMatch(/\b(cat|source|less|more|head|tail)\b[^|]*\.env/);
      expect(line).not.toMatch(/^\s*\.\s+\S*\.env/);
      if (/grep/.test(line)) expect(line).toMatch(/grep -q /);
    }
    expect(code).not.toMatch(/set -x/);
  });

  test('PRE_PUSH_SKIP_BROWSER=1 skips the build and browser steps with a warning', () => {
    expect(code).toMatch(/if \[ "\$\{PRE_PUSH_SKIP_BROWSER:-\}" = "1" \]; then\n\s*SKIP_BROWSER=1[\s\S]*?WARNING: PRE_PUSH_SKIP_BROWSER=1/);
    const buildGuard = code.indexOf('if [ "$SKIP_BROWSER" = "0" ]; then\n  banner "build');
    const browserGuard = code.indexOf('if [ "$SKIP_BROWSER" = "0" ]; then\n  banner "browser');
    expect(buildGuard).toBeGreaterThan(-1);
    expect(browserGuard).toBeGreaterThan(-1);
  });

  test('gives install hints for missing pytest and Playwright Chromium', () => {
    expect(code).toContain('python3 -m pip install pytest hypothesis');
    expect(code).toContain('npx playwright install --only-shell chromium');
  });

  test('prints the time of each step and the total', () => {
    expect(code).toMatch(/record \(\) \{|record\(\) \{/);
    expect(code).toMatch(/total/);
  });
});

describe('package.json', () => {
  test('has a test:all script that runs the pre-push checks', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    expect(pkg.scripts['test:all']).toBe('scripts/pre-push-checks.sh');
  });
});

describe('ASCII only', () => {
  test.each([
    ['.githooks/pre-push', HOOK],
    ['scripts/pre-push-checks.sh', SCRIPT]
  ])('%s', (_rel, file) => {
    expect(fs.readFileSync(file, 'utf8')).not.toMatch(/[^\x00-\x7F]/);
  });
});
