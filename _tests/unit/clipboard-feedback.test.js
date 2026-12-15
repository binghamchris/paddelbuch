/**
 * @jest-environment jsdom
 *
 * C26: copy feedback. The Permissions-Policy blocks clipboard-write, so the
 * script must not call the async Clipboard API then; the button label
 * changes to 'Copied' / 'Failed' for 1.5 s, the text is announced
 * through #copy-status, then everything is restored.
 */

const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', 'assets', 'js', 'clipboard.js'), 'utf-8');

const MARKUP =
  '<span id="copy-status" role="status" aria-live="polite" class="visually-hidden"></span>' +
  '<button type="button" class="btn btn-sm clipboard-btn copy-btn" data-copy-gps data-lat="46.8" data-lon="7.1" title="Copy GPS">' +
  '<span class="copy-btn-labels"><span class="copy-btn-rest">Copy</span>' +
  '<span class="copy-btn-done" aria-hidden="true">Copied</span>' +
  '<span class="copy-btn-failed" aria-hidden="true" data-announce="Copy failed">Failed</span></span></button>';

let writeText;
let execCommand;

const MARKUP_ADDRESS =
  '<button type="button" class="btn btn-sm clipboard-btn copy-btn" data-copy-address data-address="Bern" title="Copy address">' +
  '<span class="copy-btn-labels"><span class="copy-btn-done" aria-hidden="true">Copied</span></span></button>';

function load({ policy, clipboard = true, exec = true, extra = '' } = {}) {
  jest.resetModules();
  document.body.innerHTML = MARKUP + extra;
  delete document.permissionsPolicy;
  delete document.featurePolicy;
  if (policy !== undefined) {
    Object.defineProperty(document, 'permissionsPolicy', {
      configurable: true,
      value: { allowsFeature: jest.fn(() => policy) }
    });
  }
  writeText = jest.fn(() => Promise.resolve());
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: clipboard ? { writeText } : undefined
  });
  execCommand = jest.fn(() => exec);
  document.execCommand = execCommand;
  // eslint-disable-next-line no-eval
  (0, eval)(SRC);
  return document.querySelector('[data-copy-gps]');
}

const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
const status = () => document.getElementById('copy-status').textContent;

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('clipboard-write blocked by the Permissions-Policy', () => {
  test('goes straight to execCommand, no Clipboard API call, no console warning', async () => {
    const btn = load({ policy: false });
    btn.click();
    await flush();
    expect(writeText).not.toHaveBeenCalled();
    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(console.warn).not.toHaveBeenCalled();
    expect(btn.getAttribute('data-copy-state')).toBe('copied');
  });

  test('asks the policy about clipboard-write; featurePolicy is used when permissionsPolicy is missing', () => {
    const btn = load({ policy: false });
    expect(document.permissionsPolicy.allowsFeature).not.toHaveBeenCalled();
    window.PaddelbuchClipboard.clipboardWriteAllowed();
    expect(document.permissionsPolicy.allowsFeature).toHaveBeenCalledWith('clipboard-write');
    expect(btn).not.toBeNull();
    delete document.permissionsPolicy;
    Object.defineProperty(document, 'featurePolicy', { configurable: true, value: { allowsFeature: () => false } });
    expect(window.PaddelbuchClipboard.clipboardWriteAllowed()).toBe(false);
  });
});

describe('clipboard-write allowed', () => {
  test('uses the Clipboard API', async () => {
    const btn = load({ policy: true });
    btn.click();
    await flush();
    expect(writeText).toHaveBeenCalledWith('46.8, 7.1');
    expect(execCommand).not.toHaveBeenCalled();
  });

  test('no policy object: uses the Clipboard API as before', async () => {
    const btn = load();
    btn.click();
    await flush();
    expect(writeText).toHaveBeenCalled();
  });
});

describe('feedback', () => {
  test('success: state copied, announcement, classes and title, restored after 1.5 s', async () => {
    const btn = load({ policy: false });
    btn.click();
    await flush();
    expect(btn.getAttribute('data-copy-state')).toBe('copied');
    expect(btn.classList.contains('copy-success')).toBe(true);
    expect(btn.getAttribute('title')).toBe('✓');
    jest.advanceTimersByTime(100);
    expect(status()).toBe('Copied');

    jest.advanceTimersByTime(1399);
    expect(btn.getAttribute('data-copy-state')).toBe('copied');
    jest.advanceTimersByTime(1);
    expect(btn.hasAttribute('data-copy-state')).toBe(false);
    expect(btn.classList.contains('copy-success')).toBe(false);
    expect(btn.getAttribute('title')).toBe('Copy GPS');
    expect(status()).toBe('');
  });

  test('failure: state failed, "Copy failed" announced (label says Failed), restored', async () => {
    const btn = load({ policy: false, exec: false });
    btn.click();
    await flush();
    expect(btn.getAttribute('data-copy-state')).toBe('failed');
    expect(btn.classList.contains('copy-error')).toBe(true);
    expect(btn.getAttribute('title')).toBe('✗');
    jest.advanceTimersByTime(100);
    expect(status()).toBe('Copy failed');
    jest.advanceTimersByTime(1500);
    expect(btn.hasAttribute('data-copy-state')).toBe(false);
    expect(btn.classList.contains('copy-error')).toBe(false);
    expect(btn.getAttribute('title')).toBe('Copy GPS');
    expect(status()).toBe('');
  });

  test('a second click while the first shows restarts the 1.5 s and restores the original class once', async () => {
    const btn = load({ policy: false });
    const original = btn.className;
    btn.click();
    await flush();
    jest.advanceTimersByTime(1000);
    btn.click();
    await flush();
    jest.advanceTimersByTime(1000);
    expect(btn.getAttribute('data-copy-state')).toBe('copied');
    jest.advanceTimersByTime(500);
    expect(btn.className).toBe(original);
    expect(btn.getAttribute('title')).toBe('Copy GPS');
  });

  test('the status region is a polite live region in the markup the template writes', () => {
    const tpl = fs.readFileSync(path.join(__dirname, '..', '..', '_includes', 'spot-detail-content.html'), 'utf-8');
    expect(tpl).toMatch(/<span class="visually-hidden" id="copy-status" role="status" aria-live="polite"><\/span>/);
    expect(tpl.match(/include copy-btn-label\.html/g)).toHaveLength(2);
  });
});

describe('edge cases of the policy check and the feedback', () => {
  test('a policy that throws counts as allowed (Clipboard API is used)', async () => {
    const btn = load({ policy: true });
    document.permissionsPolicy.allowsFeature = () => { throw new Error('unsupported feature'); };
    expect(window.PaddelbuchClipboard.clipboardWriteAllowed()).toBe(true);
    btn.click();
    await flush();
    expect(writeText).toHaveBeenCalled();
  });

  test('a policy object without allowsFeature counts as allowed', () => {
    load();
    Object.defineProperty(document, 'permissionsPolicy', { configurable: true, value: {} });
    expect(window.PaddelbuchClipboard.clipboardWriteAllowed()).toBe(true);
  });

  test('the Clipboard API rejecting (policy allowed) falls back to execCommand', async () => {
    const btn = load({ policy: true });
    writeText.mockImplementation(() => Promise.reject(new Error('denied')));
    btn.click();
    await flush();
    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(btn.getAttribute('data-copy-state')).toBe('copied');
  });

  test('the address button gets the same feedback', async () => {
    const saved = MARKUP_ADDRESS;
    const btn = load({ policy: false, extra: saved });
    expect(btn).not.toBeNull();
    const addr = document.querySelector('[data-copy-address]');
    addr.click();
    await flush();
    expect(addr.getAttribute('data-copy-state')).toBe('copied');
    jest.advanceTimersByTime(50);
    expect(status()).toBe('Copied');
    expect(writeText).not.toHaveBeenCalled();
    expect(execCommand).toHaveBeenCalledWith('copy');
  });

  test('without data-announce the visible label text is announced', async () => {
    const btn = load({ policy: false, exec: false });
    btn.querySelector('.copy-btn-failed').removeAttribute('data-announce');
    btn.click();
    await flush();
    jest.advanceTimersByTime(50);
    expect(status()).toBe('Failed');
  });

  test('a button that had no title gets none back after the feedback', async () => {
    const btn = load({ policy: false });
    btn.removeAttribute('title');
    btn.click();
    await flush();
    expect(btn.getAttribute('title')).toBe('✓');
    jest.advanceTimersByTime(1500);
    expect(btn.hasAttribute('title')).toBe(false);
  });

  test('a success followed by a failure shows only the failure classes and state', async () => {
    const btn = load({ policy: false });
    btn.click();
    await flush();
    expect(btn.classList.contains('copy-success')).toBe(true);
    execCommand.mockReturnValue(false);
    btn.click();
    await flush();
    expect(btn.classList.contains('copy-success')).toBe(false);
    expect(btn.classList.contains('copy-error')).toBe(true);
    expect(btn.getAttribute('data-copy-state')).toBe('failed');
    jest.advanceTimersByTime(50);
    expect(status()).toBe('Copy failed');
  });

  test('the live region is emptied at once and filled 50 ms later, so a repeat is announced again', async () => {
    const btn = load({ policy: false });
    btn.click();
    await flush();
    expect(status()).toBe('');
    jest.advanceTimersByTime(50);
    expect(status()).toBe('Copied');
    btn.click();
    await flush();
    expect(status()).toBe('');
    jest.advanceTimersByTime(50);
    expect(status()).toBe('Copied');
  });

  test('no #copy-status element and no button: no error', async () => {
    const btn = load({ policy: false });
    document.getElementById('copy-status').remove();
    btn.click();
    await flush();
    jest.advanceTimersByTime(2000);
    expect(btn.hasAttribute('data-copy-state')).toBe(false);
    expect(() => window.PaddelbuchClipboard.showCopyFeedback(null, true)).not.toThrow();
  });

  test('a button without the label spans still gets state and classes, and announces nothing', async () => {
    const btn = load({ policy: false });
    btn.innerHTML = 'Copy';
    btn.click();
    await flush();
    jest.advanceTimersByTime(50);
    expect(btn.getAttribute('data-copy-state')).toBe('copied');
    expect(status()).toBe('');
  });
});
