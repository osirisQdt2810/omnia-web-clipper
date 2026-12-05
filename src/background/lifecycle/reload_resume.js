/**
 * @fileoverview Omnia Web Clipper - the worker's half of the Omnia reload handshake.
 *
 * Loaded into the service worker after reload_handshake.js. Attaches its class to the
 * `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});

  /**
   * Finishes a reload the options page started (see ReloadHandshake).
   *
   * The flag is what carries intent ACROSS the reload: the page that asked is destroyed by the
   * reload it triggers, so it cannot reopen anything itself. Neither onInstalled nor onStartup
   * fires for a plain reload, which is why this runs at every worker start rather than in a
   * listener.
   */
  class ReloadResume {
    /**
     * @param {!ReloadHandshake} handshake The flag's storage protocol.
     * @param {function()} restore Re-creates what a reload tears down (menu, content scripts).
     */
    constructor(handshake, restore) {
      this._handshake = handshake;
      this._restore = restore;
    }

    /** Act on a pending reload request, if there is one. */
    run() {
      this._handshake.take((askedAt) => {
        // RESTORE FIRST, BEFORE the freshness check. A reload tears down what a fresh install
        // sets up, and neither onInstalled nor onStartup fires for one -- which is the whole
        // reason this flag exists. Without it the extension comes back LOOKING healthy while
        // both capture paths are dead: the context-menu item is gone, and every already-open
        // tab's "+" fails with "Omnia was updated -- reload this page".
        //
        // An EXPIRED flag is not a reason to skip it; it is the case that needs it MOST. It means
        // the reload did happen and this worker merely started late, so the torn-down state is
        // real and nobody else is going to repair it. Only the Settings tab is gated on
        // freshness, because opening a window half an hour later would ambush the user; silently
        // repairing the extension never would. The restore is idempotent.
        this._restore();
        // A request older than the window is a handoff that was MISSED, not one to honour. The
        // worker can start hours later for reasons of its own, and opening Settings then would
        // ambush someone who has long forgotten pressing Reload.
        if (!this._handshake.isFresh(askedAt)) return;
        chrome.runtime.openOptionsPage();
      });
    }
  }

  ns.ReloadResume = ReloadResume;
})(typeof self !== 'undefined' ? self : this);
