/**
 * @fileoverview Omnia Web Clipper - keeps the service worker alive through a slow request.
 *
 * Loaded into the service worker. Attaches its class to the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});

  /** How often to prove the worker is busy while it waits on the add-on. Under Chrome's 30 s. */
  const KEEPALIVE_MS = 20000;

  /**
   * Runs work without Chrome ending this worker halfway through it.
   *
   * Chrome ends an MV3 service worker after about 30 seconds without an event or an extension
   * API call, and a pending `fetch` counts as neither. A phrase check against a model that has to
   * start first — a self-hosted server that sleeps when idle takes 85-100 s to wake — outlived
   * the worker: Chrome closed the message port, and the page showed Chrome's own "The message
   * port closed before a response was received." instead of the correction. Any extension API
   * call resets the idle timer, so a cheap one runs every {@link KEEPALIVE_MS} until the work
   * settles.
   */
  class KeepAlive {
    /** @return {number} The beat interval, in milliseconds. */
    static get INTERVAL_MS() {
      return KEEPALIVE_MS;
    }

    /**
     * Run `work`, beating until it settles.
     * @param {function(): !Promise<T>} work
     * @return {!Promise<T>}
     * @template T
     */
    async during(work) {
      const beat = setInterval(() => {
        try {
          chrome.runtime.getPlatformInfo(() => void chrome.runtime.lastError);
        } catch (_e) {
          // Nothing to do: the beat is a courtesy to Chrome, never a reason to fail the request.
        }
      }, KEEPALIVE_MS);
      try {
        // `await`, not a bare return: returning the promise would run the `finally` at once and
        // stop the beat before the request it exists for had even started.
        return await work();
      } finally {
        clearInterval(beat);
      }
    }
  }

  ns.KeepAlive = KeepAlive;
})(typeof self !== 'undefined' ? self : this);
