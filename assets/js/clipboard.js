/**
 * Clipboard Module
 * 
 * Provides copy-to-clipboard functionality for GPS coordinates and addresses.
 * Uses the async Clipboard API unless the page's Permissions-Policy blocks
 * clipboard-write (the deployed policy does), then execCommand('copy').
 * After a copy the button's label changes for 1.5 s (data-copy-state, see
 * _includes/copy-btn-label.html) and the result is announced in #copy-status.
 * 
 * Requirements: 3.2, 3.3, 11.2
 */

(function(global) {
  'use strict';

  /**
   * Copies text to the clipboard using the modern Clipboard API
   * with fallback for older browsers.
   * 
   * @param {string} text - The text to copy to clipboard
   * @returns {Promise<boolean>} Promise resolving to true if successful
   */
  function copyToClipboard(text) {
    // Modern Clipboard API, unless the page's Permissions-Policy blocks
    // clipboard-write: the call would only log a console warning and fail (C26).
    if (clipboardWriteAllowed() && navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text)
        .then(function() {
          return true;
        })
        .catch(function(err) {
          console.warn('Clipboard API failed, trying fallback:', err);
          return fallbackCopyToClipboard(text);
        });
    }
    
    // Fallback for older browsers and policy-blocked pages
    return Promise.resolve(fallbackCopyToClipboard(text));
  }

  /**
   * Whether the Permissions-Policy allows the async Clipboard API's write.
   * Unknown (no policy object) counts as allowed, as before.
   *
   * @returns {boolean}
   */
  function clipboardWriteAllowed() {
    var policy = document.permissionsPolicy || document.featurePolicy;
    if (policy && typeof policy.allowsFeature === 'function') {
      try {
        return policy.allowsFeature('clipboard-write');
      } catch (err) {
        return true;
      }
    }
    return true;
  }

  /**
   * Fallback copy method using execCommand for older browsers
   * 
   * @param {string} text - The text to copy
   * @returns {boolean} True if successful
   */
  function fallbackCopyToClipboard(text) {
    var textArea = document.createElement('textarea');
    textArea.value = text;
    
    // Avoid scrolling to bottom
    textArea.style.top = '0';
    textArea.style.left = '0';
    textArea.style.position = 'fixed';
    textArea.style.opacity = '0';
    
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    
    var successful = false;
    try {
      successful = document.execCommand('copy');
    } catch (err) {
      console.error('Fallback copy failed:', err);
    }
    
    document.body.removeChild(textArea);
    return successful;
  }

  var FEEDBACK_MS = 1500;

  /**
   * Shows brief feedback after a copy: the button's label changes to the
   * "copied" / "failed" text (the button keeps its size, see the Sass), the
   * same text is announced through #copy-status, and after 1.5 s everything
   * is restored. A second click while the first is showing restarts the timer.
   * 
   * @param {HTMLElement} button - The button element that was clicked
   * @param {boolean} success - Whether the copy was successful
   */
  function showCopyFeedback(button, success) {
    if (!button) return;

    if (button._copyTimer) {
      clearTimeout(button._copyTimer);
    } else {
      button._copyOriginalTitle = button.getAttribute('title');
      button._copyOriginalClass = button.className;
    }

    var labelClass = success ? '.copy-btn-done' : '.copy-btn-failed';
    var label = button.querySelector(labelClass);
    // The failed label is short ('Fehler'); its data-announce is the fuller text for screen readers.
    var message = label ? (label.getAttribute('data-announce') || label.textContent.trim()) : '';

    button.classList.remove('copy-success', 'copy-error');
    button.classList.add(success ? 'copy-success' : 'copy-error');
    button.setAttribute('title', success ? '✓' : '✗');
    button.setAttribute('data-copy-state', success ? 'copied' : 'failed');
    announce(message);

    button._copyTimer = setTimeout(function() {
      button._copyTimer = null;
      button.className = button._copyOriginalClass;
      if (button._copyOriginalTitle === null) {
        button.removeAttribute('title');
      } else {
        button.setAttribute('title', button._copyOriginalTitle);
      }
      button.removeAttribute('data-copy-state');
      announce('');
    }, FEEDBACK_MS);
  }

  /**
   * Puts a message into the polite live region (#copy-status).
   * The region is emptied first so the same message is announced again.
   *
   * @param {string} message - The text to announce ('' clears the region)
   */
  function announce(message) {
    var status = document.getElementById('copy-status');
    if (!status) return;
    status.textContent = '';
    if (message) {
      // Set in a later task so the empty-then-filled change is seen.
      setTimeout(function() { status.textContent = message; }, 50);
    }
  }

  /**
   * Copies GPS coordinates to clipboard (Requirement 3.2)
   * Formats coordinates as "lat, lon"
   * 
   * @param {number|string} lat - Latitude coordinate
   * @param {number|string} lon - Longitude coordinate
   * @param {HTMLElement} [button] - Optional button element for visual feedback
   * @returns {Promise<boolean>} Promise resolving to true if successful
   */
  function copyGPS(lat, lon, button) {
    var coordinates = lat + ', ' + lon;
    
    return copyToClipboard(coordinates)
      .then(function(success) {
        if (button) {
          showCopyFeedback(button, success);
        }
        return success;
      });
  }

  /**
   * Copies an address to clipboard (Requirement 3.3)
   * 
   * @param {string} address - The address to copy
   * @param {HTMLElement} [button] - Optional button element for visual feedback
   * @returns {Promise<boolean>} Promise resolving to true if successful
   */
  function copyAddress(address, button) {
    return copyToClipboard(address)
      .then(function(success) {
        if (button) {
          showCopyFeedback(button, success);
        }
        return success;
      });
  }

  /**
   * Generic copy function that can be used for any text
   * 
   * @param {string} text - The text to copy
   * @param {HTMLElement} [button] - Optional button element for visual feedback
   * @returns {Promise<boolean>} Promise resolving to true if successful
   */
  function copy(text, button) {
    return copyToClipboard(text)
      .then(function(success) {
        if (button) {
          showCopyFeedback(button, success);
        }
        return success;
      });
  }

  // Bind event listeners for CSP-compliant clipboard buttons
  function bindClipboardListeners() {
    document.querySelectorAll('[data-copy-gps]').forEach(function(btn) {
      btn.addEventListener('click', function() {
        copyGPS(btn.dataset.lat, btn.dataset.lon, btn);
      });
    });

    document.querySelectorAll('[data-copy-address]').forEach(function(btn) {
      btn.addEventListener('click', function() {
        copyAddress(btn.dataset.address, btn);
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindClipboardListeners);
  } else {
    bindClipboardListeners();
  }

  // Export to global scope
  global.PaddelbuchClipboard = {
    copyToClipboard: copyToClipboard,
    copyGPS: copyGPS,
    copyAddress: copyAddress,
    copy: copy,
    showCopyFeedback: showCopyFeedback,
    clipboardWriteAllowed: clipboardWriteAllowed
  };

})(typeof window !== 'undefined' ? window : this);
