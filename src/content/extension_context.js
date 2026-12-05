/**
 * @fileoverview Omnia Web Clipper - this content script's link to the extension.
 *
 * Loaded as a content script. Attaches its class to the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});

  const RELOAD_MESSAGE = 'Omnia was updated — reload this page (F5) to keep clipping.';

  /**
   * Whether this content script can still talk to the extension, and what to say when it cannot.
   *
   * When the extension is reloaded/updated/disabled, THIS content script keeps running in an
   * already-open tab but loses its extension context: any chrome.* call then throws "Extension
   * context invalidated". Without guarding, clicking "+" hangs forever on the "Sending…" toast
   * (the callback never fires) and throws an uncaught error. The content script detects the dead
   * context, tells the user to reload the page, and stops reacting.
   */
  class ExtensionContext {
    constructor() {
      /** @private {boolean} */
      this._gone = false;
    }

    /** @return {string} The remedy for a dead context: reload the page. */
    static get RELOAD_MESSAGE() {
      return RELOAD_MESSAGE;
    }

    /**
     * What to tell the reader when the extension's own messaging failed, instead of Chrome's text.
     *
     * "The message port closed before a response was received." is Chrome saying the background
     * worker ended before it answered — which a reader cannot act on, and which the worker now
     * prevents for slow requests (KeepAlive). It can still happen when the worker is restarted
     * mid-request (an update, the options page's Reload).
     *
     * A closed port says the extension stopped LISTENING, not that Omnia stopped working — so for
     * a request that writes, the answer may have been lost after the write happened. "Try again"
     * is right for a read and wrong for a write, where it turns one saved phrase into two notes.
     *
     * @param {?{message: string}} failure chrome.runtime.lastError.
     * @param {boolean=} wrote Whether the request writes to the collection.
     * @return {string}
     */
    static failureText(failure, wrote) {
      const raw = failure && failure.message ? String(failure.message) : '';
      if (!/message port closed|receiving end does not exist/i.test(raw)) {
        return raw;
      }
      if (wrote) {
        return 'The extension stopped waiting before Omnia answered. The correction may already ' +
            'have been saved — check the deck before saving it again.';
      }
      return 'The extension stopped waiting before Omnia answered. Try again — if your model ' +
          'runs on a server that sleeps when idle, the first request can take a minute or two.';
    }

    /** @return {boolean} Whether chrome.* is still usable from here. */
    alive() {
      if (this._gone) {
        return false;
      }
      try {
        return !!(chrome.runtime && chrome.runtime.id);
      } catch (_e) {
        return false;
      }
    }

    /**
     * Record that the context is dead.
     * @return {boolean} True the first time only, so the teardown runs once.
     */
    markGone() {
      if (this._gone) {
        return false;
      }
      this._gone = true;
      return true;
    }
  }

  ns.ExtensionContext = ExtensionContext;
})(typeof self !== 'undefined' ? self : this);
