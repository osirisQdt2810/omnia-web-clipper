/**
 * @fileoverview Omnia Web Clipper - the content script's copy of the enable switches.
 *
 * Loaded as a content script. Attaches its class to the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});

  /**
   * The master toggle, the double-click toggle and the lookup toggle, cached here so the
   * (frequent) selection handler stays synchronous. Seeded from storage on load and kept fresh
   * via chrome.storage.onChanged.
   */
  class ClipperFlags {
    /**
     * @param {!ExtensionContext} context This content script's link to the extension.
     * @param {{onContextGone: function(), onPillDisallowed: function()}} hooks What to do when
     *     the context turns out to be dead, and when the "+" pill may no longer show.
     */
    constructor(context, hooks) {
      this._context = context;
      this._hooks = hooks;
      this.enabled = true;
      this.mouseEnabled = true;
      this.lookupEnabled = true;
      // Named (bound once) so the teardown can removeListener it.
      this.onStorageChanged = (changes, area) => this._onStorageChanged(changes, area);
    }

    /** @return {boolean} Whether the "+" pill may show: BOTH the master and the mouse toggle. */
    pillAllowed() {
      return this.enabled && this.mouseEnabled;
    }

    /** Load the flags from storage into this cache. */
    refresh() {
      if (!this._context.alive()) {
        this._hooks.onContextGone();
        return;
      }
      try {
        chrome.storage.sync.get(
          {enabled: true, mouseEnabled: true, lookupEnabled: true},
          (stored) => {
            if (chrome.runtime.lastError) {
              return;
            }
            this.enabled = stored.enabled !== false;
            this.mouseEnabled = stored.mouseEnabled !== false;
            this.lookupEnabled = stored.lookupEnabled !== false;
            if (!this.enabled || !this.mouseEnabled) {
              this._hooks.onPillDisallowed();
            }
          }
        );
      } catch (_e) {
        this._hooks.onContextGone();
      }
    }

    /**
     * storage.onChanged handler.
     * @param {!Object} changes The changed keys.
     * @param {string} area Which storage area changed.
     * @private
     */
    _onStorageChanged(changes, area) {
      if (area !== 'sync') {
        return;
      }
      if (changes.enabled || changes.mouseEnabled) {
        this.refresh();
      }
    }
  }

  ns.ClipperFlags = ClipperFlags;
})(typeof self !== 'undefined' ? self : this);
