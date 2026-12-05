/**
 * @fileoverview Omnia Web Clipper - sends a capture to the worker and reports the outcome.
 *
 * Loaded as a content script after extension_context.js. Attaches its class to the
 * `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});
  const {ExtensionContext} = ns;

  /** The "+" path (and the lookup panel's "Add to Anki"): one capture, one toast. */
  class CaptureSender {
    /**
     * @param {!ExtensionContext} context This content script's link to the extension.
     * @param {!Toast} toast Where the outcome is reported.
     * @param {{beforeSend: function(), onContextGone: function()}} hooks What to clear before a
     *     send (the pill), and what to do when the context turns out to be dead.
     */
    constructor(context, toast, hooks) {
      this._context = context;
      this._toast = toast;
      this._hooks = hooks;
    }

    /**
     * Send a capture to the background worker and report the result.
     *
     * The payload is passed in rather than read from the pill: the panel's "Add to Anki" runs
     * long after the pill (and the capture behind it) has been torn down.
     *
     * @param {?Object} capture The capture payload to send.
     */
    send(capture) {
      if (!capture) {
        return;
      }
      this._hooks.beforeSend();
      // The extension may have been reloaded since this script was injected — check BEFORE the
      // "Sending…" toast so a dead context shows an actionable message, not a permanent
      // "Sending…".
      if (!this._context.alive()) {
        this._toast.show(ExtensionContext.RELOAD_MESSAGE, 'error');
        this._hooks.onContextGone();
        return;
      }
      this._toast.show('Sending to Anki…', 'pending');

      try {
        chrome.runtime.sendMessage({type: 'omnia-capture', payload: capture}, (response) => {
          if (chrome.runtime.lastError) {
            this._toast.show('Extension error: ' + chrome.runtime.lastError.message, 'error');
            return;
          }
          if (!response) {
            this._toast.show('No response from background worker.', 'error');
            return;
          }
          if (response.ok) {
            this._toast.show(
              'Added to Anki: “' + CaptureSender._truncate(capture.selection) + '”', 'success'
            );
          } else {
            this._toast.show(response.error || 'Failed to add note.', 'error');
          }
        });
      } catch (_e) {
        // The context died between the check and the call (or sendMessage threw synchronously).
        this._toast.show(ExtensionContext.RELOAD_MESSAGE, 'error');
        this._hooks.onContextGone();
      }
    }

    /**
     * Truncate a string for display inside a toast.
     * @param {string} text The text to truncate.
     * @return {string} The truncated text.
     * @private
     */
    static _truncate(text) {
      return text.length > 40 ? text.slice(0, 39) + '…' : text;
    }
  }

  ns.CaptureSender = CaptureSender;
})(typeof self !== 'undefined' ? self : this);
