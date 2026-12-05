/**
 * @fileoverview Omnia Web Clipper - the reload handshake with the Omnia add-on.
 *
 * Omnia's Integrations tab has a "Reload" button. Chrome gives an outside process no way to
 * reload an unpacked extension -- chrome:// URLs are dropped from the command line, and
 * Extensions.loadUnpacked over DevTools is session-only -- but it does let one open an
 * extension's OWN page. So Omnia opens options.html with ?omnia-reload=1, that page stores a
 * flag and calls chrome.runtime.reload(), and the service worker (which starts fresh straight
 * afterwards) finds the flag and reopens Settings.
 *
 * Both halves live in different contexts (the options page asks, the worker answers), so the
 * storage key is defined ONCE, here: a typo in either copy would break the handshake silently,
 * with each half looking correct on its own. Loaded by the worker and the options page.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});

  const KEY = 'omniaReopenOptionsAfterReload';
  // How long the request stays valid. If the handoff is missed -- the reload never happened,
  // or the worker did not start -- the flag must DECAY rather than lie in wait and reopen
  // Settings out of nowhere the next time the browser happens to start the worker.
  const TTL_MS = 30000;

  /** The flag that carries "reopen Settings" across a reload, in chrome.storage.local. */
  class ReloadHandshake {
    /** @return {string} The chrome.storage.local key the flag lives under. */
    static get KEY() {
      return KEY;
    }

    /** @return {number} How long a request stays fresh, in milliseconds. */
    static get TTL_MS() {
      return TTL_MS;
    }

    /**
     * Store the request (the options page's half).
     *
     * A TIMESTAMP, not `true`: the worker uses it to tell a fresh request from one whose
     * handoff was missed, which must decay instead of reopening Settings out of nowhere.
     *
     * @param {function()} done Called once the write completes (check chrome.runtime.lastError).
     */
    ask(done) {
      chrome.storage.local.set({[KEY]: Date.now()}, done);
    }

    /**
     * Take the request, if there is one (the worker's half).
     *
     * The flag is cleared FIRST, before `found` runs: a failure to open must not leave a flag
     * that reopens Settings on every later service-worker start, which the browser does on its
     * own schedule.
     *
     * @param {function(number)} found Called with the request's timestamp once it is cleared.
     */
    take(found) {
      chrome.storage.local.get(KEY, (stored) => {
        const askedAt = stored && stored[KEY];
        if (chrome.runtime.lastError || !askedAt) return;
        chrome.storage.local.remove(KEY, () => found(askedAt));
      });
    }

    /**
     * Whether a request is still one to honour.
     * @param {number} askedAt The request's timestamp.
     * @return {boolean} False for a handoff that was MISSED.
     */
    isFresh(askedAt) {
      return !(Date.now() - askedAt > TTL_MS);
    }
  }

  ns.ReloadHandshake = ReloadHandshake;
})(typeof self !== 'undefined' ? self : this);
